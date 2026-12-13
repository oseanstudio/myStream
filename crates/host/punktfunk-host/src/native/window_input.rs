//! Dispatch only permitted input events to the negotiated app window.

use super::input::{reframe_input, ClientInput, FrameMap};
use crate::windows::window_input::WindowInput;
use pf_driver_proto::worker::WindowTarget;
use punktfunk_core::quic::classify;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::Arc;
use std::time::Duration;

pub(super) fn run(
    target: WindowTarget,
    rx: Receiver<ClientInput>,
    grants: Arc<AtomicU32>,
    frame: FrameMap,
    stop: Arc<AtomicBool>,
) {
    let mut input = WindowInput::new(target);
    while !stop.load(Ordering::Acquire) {
        let next = rx.recv_timeout(Duration::from_millis(20));
        let mask = grants.load(Ordering::Acquire);
        input.release_lost(mask);
        if stop.load(Ordering::Acquire) {
            break;
        }
        match next {
            Ok(ClientInput::Event(mut event)) if classify(event.kind).bit() & mask != 0 => {
                reframe_input(&mut event, &frame.lock().unwrap_or_else(|e| e.into_inner()));
                input.send(event);
            }
            Err(RecvTimeoutError::Disconnected) => break,
            _ => {}
        }
    }
    input.release_lost(0);
}
