# punktfunk-seats

Windows multi-seat supervisor for [Punktfunk](https://git.unom.io/unom/punktfunk). It provisions
one local Windows account per seat, mints and holds a session for it, and runs one stock
`punktfunk-host` inside that session. It is an opt-in add-on: the host never depends on it, and
nothing here is installed by default.

**Status: bootstrap.** The crate was imported from punktfunk branch `feat/windows-multiseat-addon`
(`e2943a6f7`). The supervisor, ledger, credential store, account provisioning and loopback-RDP
keeper exist; the session provider that lets a client SKU hold more than one interactive session
does not, so no seat can start yet. The design and the plan live in the planning repo:

- [`design/windows-multiseat-addon.md`](https://git.unom.io/unom/punktfunk-planning/src/branch/main/design/windows-multiseat-addon.md) — the design of record
- [`design/windows-multiseat-implementation-plan.md`](https://git.unom.io/unom/punktfunk-planning/src/branch/main/design/windows-multiseat-implementation-plan.md) — inventory, the split, phases and decisions

## Layout

| Path | What |
|---|---|
| `src/model.rs`, `persistence.rs`, `service.rs` | Validated four-seat ledger, crash-recoverable secret root, serialized command dispatch |
| `src/control.rs`, `protocol.rs`, `tls.rs` | Loopback control channel between `ctl` and the service |
| `src/windows/` | Accounts, DPAPI credentials, WTS selection, RDP keeper, job-contained host supervision, SCM service |
| `src/paths.rs` | Config-dir and secret-file helpers vendored from punktfunk's `pf-paths` |
| `tools/build-termwrap.ps1` | Pinned-hash build of DuoStream's TermWrap; not wired to anything yet |

## The seat contract

The host side of the contract is landing in punktfunk in its own PRs. A seat host is a stock
`punktfunk-host serve` launched with `PUNKTFUNK_SEAT_SESSION=1`, `PUNKTFUNK_SEAT_ID`,
`PUNKTFUNK_SEAT_DISPLAY_SLOT` (12..=15) and per-seat `PUNKTFUNK_CONFIG_DIR`, `_MGMT_BIND`,
`_NATIVE_PORT`, `_HOST_NAME`, `_NO_ISOLATE`, `_GAMESTREAM`, `_AUDIO_OUTPUT_MODE`. The machine-level
marker `HKLM\SOFTWARE\Punktfunk\Seats` reserves display connectors 12 through 15 and is written only
by the elevated seats service.

## Build and test

```
cargo build --release
cargo clippy --all-targets -- -D warnings
cargo test
scripts/ci/check-writing.sh
```

The portable core builds and tests on any platform; everything under `src/windows/` needs Windows.
CI runs both lanes on every pull request.

## Use of AI

This project uses AI for writing code.

## License

MIT OR Apache-2.0, like punktfunk.
