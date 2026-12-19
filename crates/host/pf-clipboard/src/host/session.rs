//! Host clipboard coordinator (`design/clipboard-and-file-transfer.md`).
//!
//! One task per streaming session: the platform [`super::HostClipboard`] on one
//! side, the QUIC clipboard plane on the other. Host copy becomes a [`ClipOffer`]
//! on `offer_tx`; inbound `accept_bi` fetches read the host selection while
//! [`crate::sync_permitted`];
//! [`ClipCoordCmd::RemoteOffer`] installs a lazy host source; [`ClipEvent::Paste`]
//! opens an outbound fetch and fills the [`PasteResponder`].
//!
//! Backend-agnostic. The control loop talks [`ClipCoordCmd`] so it compiles on
//! every host platform.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender};
use tokio::sync::Mutex;

use punktfunk_core::clipboard::CLIP_FETCH_CAP;
use punktfunk_core::quic::{
    clipstream, ClipFetch, ClipFetchHdr, ClipKind, ClipOffer, CLIP_FETCH_OK, CLIP_FETCH_STALE,
    CLIP_FETCH_UNAVAILABLE, CLIP_FILE_INDEX_NONE,
};

use super::{file_bundle, ClipEvent, HostClipboard, PasteResponder, FILE_URLS};
use crate::{ClipCoordCmd, FILE_BUNDLE};

/// 60 s: a silent client must not hang the host app's paste pipe; the paste then goes empty.
const FETCH_TIMEOUT: Duration = Duration::from_secs(60);

/// `true` when a backend is bound. `false` drops the channels; the caller reports
/// `CLIP_REASON_BACKEND_UNAVAILABLE` and declines fetches.
pub async fn start(
    conn: quinn::Connection,
    clip_enabled: Arc<AtomicBool>,
    grants: Arc<AtomicU32>,
    target: crate::ClipTarget,
    cmd_rx: UnboundedReceiver<ClipCoordCmd>,
    offer_tx: UnboundedSender<ClipOffer>,
) -> bool {
    match HostClipboard::open(target).await {
        Ok((backend, clip_rx)) => {
            tokio::spawn(run(
                conn,
                Arc::new(backend),
                clip_rx,
                clip_enabled,
                grants,
                cmd_rx,
                offer_tx,
            ));
            true
        }
        Err(e) => {
            tracing::info!(error = %format!("{e:#}"), "clipboard backend unavailable — fetches will be declined");
            false
        }
    }
}

async fn run(
    conn: quinn::Connection,
    backend: Arc<HostClipboard>,
    mut clip_rx: UnboundedReceiver<ClipEvent>,
    clip_enabled: Arc<AtomicBool>,
    grants: Arc<AtomicU32>,
    mut cmd_rx: UnboundedReceiver<ClipCoordCmd>,
    offer_tx: UnboundedSender<ClipOffer>,
) {
    // Last announced host offer. A fetch naming another seq is stale.
    let host_seq = Arc::new(AtomicU32::new(0));
    let mut next_seq: u32 = 1;
    // Client offer seq, echoed on the outbound fetch when a host app pastes.
    let mut client_seq: u32 = 0;
    let file_seq = Arc::new(AtomicU32::new(0));
    let file_cache = Arc::new(Mutex::new(file_bundle::Cache::default()));

    loop {
        tokio::select! {
            cmd = cmd_rx.recv() => {
                let Some(cmd) = cmd else { break };
                match cmd {
                    ClipCoordCmd::SetEnabled(true) => {
                        // Push the current host selection so enable is not a silent empty clipboard.
                        let mimes = backend.current_wire_mimes();
                        if !mimes.is_empty() {
                            let _ = offer_tx.send(build_offer(&mut next_seq, &host_seq, mimes));
                        }
                    }
                    ClipCoordCmd::SetEnabled(false) => {
                        file_seq.store(0, Ordering::SeqCst);
                        if let Err(e) = backend.clear_offer() {
                            tracing::debug!(error = %e, "clipboard clear_offer failed");
                        }
                    }
                    ClipCoordCmd::RemoteOffer { seq, mimes } => {
                        // Re-check here: a revoke can land after this offer was queued.
                        if crate::sync_permitted(&grants, &clip_enabled) {
                            client_seq = seq;
                            let files = mimes.iter().any(|mime| mime == FILE_BUNDLE);
                            file_seq.store(if files { seq } else { 0 }, Ordering::SeqCst);
                            let res = if mimes.is_empty() {
                                backend.clear_offer()
                            } else {
                                backend.set_offer(&mimes)
                            };
                            if let Err(e) = res {
                                tracing::debug!(error = %e, "clipboard apply remote offer failed");
                            }
                        }
                    }
                }
            }
            ev = clip_rx.recv() => {
                let Some(ev) = ev else { break };
                match ev {
                    ClipEvent::Selection { mimes } => {
                        if crate::sync_permitted(&grants, &clip_enabled) {
                            let _ = offer_tx.send(build_offer(&mut next_seq, &host_seq, mimes));
                        }
                    }
                    ClipEvent::Paste { mime, responder } => {
                        if file_paste_mime(&mime) {
                            let conn = conn.clone();
                            let cache = Arc::clone(&file_cache);
                            let selected = Arc::clone(&file_seq);
                            let enabled = Arc::clone(&clip_enabled);
                            let grants = Arc::clone(&grants);
                            tokio::spawn(async move {
                                let bytes = fetch_files(
                                    &conn, client_seq, &mime, &cache, &selected, &enabled, &grants,
                                ).await;
                                responder.respond(bytes).await;
                            });
                            continue;
                        }
                        // Off-task: the loop must keep serving. A paste fetches from the client
                        // only if sync is permitted when the host app asks.
                        tokio::spawn(fetch_into_pipe(
                            conn.clone(),
                            client_seq,
                            mime,
                            responder,
                            crate::sync_permitted(&grants, &clip_enabled),
                        ));
                    }
                    ClipEvent::Closed => break,
                }
            }
            accepted = conn.accept_bi() => {
                let Ok((send, recv)) = accepted else { break };
                // Handshake already took the control stream; every accept here is a fetch.
                // Off-task: `read_current` blocks on the source app's pipe.
                tokio::spawn(serve_fetch(
                    send,
                    recv,
                    Arc::clone(&backend),
                    Arc::clone(&host_seq),
                    Arc::clone(&grants),
                    Arc::clone(&clip_enabled),
                ));
            }
        }
    }
    // Do not leave our lazy source as the compositor's selection after the session ends.
    file_seq.store(0, Ordering::SeqCst);
    let _ = backend.clear_offer();
}

/// Seq 0 is "never offered"; wrap skips it. Published on `host_seq` for staleness checks.
fn build_offer(next_seq: &mut u32, host_seq: &AtomicU32, mimes: Vec<String>) -> ClipOffer {
    let seq = *next_seq;
    *next_seq = next_seq.wrapping_add(1);
    if *next_seq == 0 {
        *next_seq = 1;
    }
    host_seq.store(seq, Ordering::SeqCst);
    let kinds = mimes
        .into_iter()
        .map(|mime| ClipKind { mime, size_hint: 0 })
        .collect();
    ClipOffer { seq, kinds }
}

/// One device fetch of the host selection. Sync is read at use: a stream opened before a revoke
/// is refused after it, and a read in flight when the revoke lands is not sent.
async fn serve_fetch(
    mut send: quinn::SendStream,
    mut recv: quinn::RecvStream,
    backend: Arc<HostClipboard>,
    host_seq: Arc<AtomicU32>,
    grants: Arc<AtomicU32>,
    enabled: Arc<AtomicBool>,
) {
    let _ = send.set_priority(-1);
    if clipstream::read_stream_header(&mut recv).await.is_err() {
        let _ = send.reset(clipstream::cancelled_code());
        return;
    }
    let req = match clipstream::read_fetch(&mut recv).await {
        Ok(r) => r,
        Err(_) => return,
    };

    let decline = |status: u8| ClipFetchHdr {
        status,
        total_size: 0,
    };
    if !crate::sync_permitted(&grants, &enabled) {
        let _ = clipstream::write_fetch_hdr(&mut send, &decline(CLIP_FETCH_UNAVAILABLE)).await;
        return;
    }
    if req.seq != host_seq.load(Ordering::SeqCst) {
        let _ = clipstream::write_fetch_hdr(&mut send, &decline(CLIP_FETCH_STALE)).await;
        return;
    }

    match backend.read_current(&req.mime).await {
        Ok(_) if !crate::sync_permitted(&grants, &enabled) => {
            let _ = clipstream::write_fetch_hdr(&mut send, &decline(CLIP_FETCH_UNAVAILABLE)).await;
        }
        Ok(data) => {
            let hdr = ClipFetchHdr {
                status: CLIP_FETCH_OK,
                total_size: data.len() as u64,
            };
            if clipstream::write_fetch_hdr(&mut send, &hdr).await.is_ok() {
                let _ = clipstream::write_data(&mut send, &data).await;
            }
        }
        // Clipboard moved or the read failed: decline UNAVAILABLE, not STALE (seq still matched).
        Err(_) => {
            let _ = clipstream::write_fetch_hdr(&mut send, &decline(CLIP_FETCH_UNAVAILABLE)).await;
        }
    }
}

/// Any failure or `enabled == false` responds empty so the host paste pipe does not hang.
async fn fetch_into_pipe(
    conn: quinn::Connection,
    seq: u32,
    mime: String,
    responder: PasteResponder,
    enabled: bool,
) {
    if !enabled {
        responder.respond(Vec::new()).await;
        return;
    }
    responder
        .respond(fetch_bytes(&conn, seq, mime).await.unwrap_or_default())
        .await;
}

fn file_paste_mime(mime: &str) -> bool {
    if mime == FILE_BUNDLE || mime == FILE_URLS {
        return true;
    }
    #[cfg(not(target_os = "windows"))]
    if mime == super::GNOME_FILES {
        return true;
    }
    false
}

fn file_selection_live(
    seq: u32,
    selected: &AtomicU32,
    grants: &AtomicU32,
    enabled: &AtomicBool,
) -> bool {
    seq != 0 && selected.load(Ordering::SeqCst) == seq && crate::sync_permitted(grants, enabled)
}

#[test]
fn file_bundle_requires_the_current_selection_and_grant() {
    let selected = AtomicU32::new(7);
    let grants = AtomicU32::new(punktfunk_core::quic::GRANT_CLIPBOARD);
    let enabled = AtomicBool::new(true);
    let live = || file_selection_live(7, &selected, &grants, &enabled);
    assert!(live());
    grants.store(0, Ordering::SeqCst);
    assert!(!live());
    grants.store(punktfunk_core::quic::GRANT_CLIPBOARD, Ordering::SeqCst);
    selected.store(8, Ordering::SeqCst);
    assert!(!live());
    selected.store(7, Ordering::SeqCst);
    enabled.store(false, Ordering::SeqCst);
    assert!(!live());
}

/// A revoked clipboard grant invalidates an in-flight file paste, including cached paths.
async fn fetch_files(
    conn: &quinn::Connection,
    seq: u32,
    mime: &str,
    cache: &Mutex<file_bundle::Cache>,
    selected: &AtomicU32,
    enabled: &AtomicBool,
    grants: &AtomicU32,
) -> Vec<u8> {
    let live = || file_selection_live(seq, selected, grants, enabled);
    if !live() {
        return Vec::new();
    }
    let mut cache = cache.lock().await;
    if !live() {
        return Vec::new();
    }
    if let Some(paths) = cache.paths(seq) {
        return file_bundle::native_bytes(paths, mime);
    }
    if !cache.has_capacity() {
        return Vec::new();
    }
    let Some(bytes) = fetch_bytes(conn, seq, FILE_BUNDLE.to_string()).await else {
        return Vec::new();
    };
    if !live() {
        return Vec::new();
    }
    match tokio::task::spawn_blocking(move || file_bundle::stage(&bytes)).await {
        Ok(Ok(files)) if live() => file_bundle::native_bytes(cache.insert(seq, files), mime),
        Ok(Err(e)) => {
            tracing::debug!(error = %e, "file clipboard offer not staged");
            Vec::new()
        }
        _ => Vec::new(),
    }
}

async fn fetch_bytes(conn: &quinn::Connection, seq: u32, mime: String) -> Option<Vec<u8>> {
    let req = ClipFetch {
        seq,
        file_index: CLIP_FILE_INDEX_NONE,
        mime,
    };
    tokio::time::timeout(FETCH_TIMEOUT, async {
        let (send, mut recv) = clipstream::open_fetch(conn, &req).await.ok()?;
        let hdr = clipstream::read_fetch_hdr(&mut recv).await.ok()?;
        if hdr.status != CLIP_FETCH_OK {
            return None;
        }
        let data = clipstream::read_data(&mut recv, CLIP_FETCH_CAP)
            .await
            .ok()?;
        drop(send); // Finish our send half; do not `reset`.
        Some(data)
    })
    .await
    .ok()
    .flatten()
}
