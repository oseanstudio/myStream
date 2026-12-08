//! Operator selection of a Windows app window for a view-only stream.

const ENV: &str = "PUNKTFUNK_SINGLE_WINDOW";

pub(crate) fn enabled() -> bool {
    cfg!(windows) && std::env::var_os(ENV).is_some()
}

#[cfg(windows)]
pub(crate) fn target() -> anyhow::Result<pf_driver_proto::worker::WindowTarget> {
    use anyhow::Context;
    selection()?.context("no window selected for capture")
}

#[cfg(windows)]
pub(crate) fn selection() -> anyhow::Result<Option<pf_driver_proto::worker::WindowTarget>> {
    use anyhow::Context;
    let value = std::env::var(ENV).context("read the window capture target")?;
    if value == "waiting" {
        return Ok(None);
    }
    parse_target(&value)
        .map(Some)
        .context("window capture target must be a decimal pid:hwnd pair")
}

#[cfg(any(windows, test))]
fn numbers(value: &str) -> Option<(u32, u64)> {
    let (pid, hwnd) = value.split_once(':')?;
    let (pid, hwnd) = (pid.parse::<u32>().ok()?, hwnd.parse::<u64>().ok()?);
    (pid != 0 && hwnd != 0 && usize::try_from(hwnd).is_ok()).then_some((pid, hwnd))
}

#[cfg(windows)]
fn parse_target(value: &str) -> Option<pf_driver_proto::worker::WindowTarget> {
    let (pid, hwnd) = numbers(value)?;
    Some(pf_driver_proto::worker::WindowTarget { hwnd, pid, _pad: 0 })
}

#[cfg(test)]
mod tests {
    use super::numbers;

    #[test]
    fn a_window_requires_a_process_and_handle() {
        assert_eq!(numbers("542:65552"), Some((542, 65_552)));
        for invalid in [
            "",
            "542",
            "542:0",
            "0:65552",
            "-1:4",
            "1:4:9",
            "notepad.exe",
        ] {
            assert_eq!(numbers(invalid), None, "{invalid}");
        }
    }
}
