//! Source selection and input limits for Windows streams.

const ENV: &str = "PUNKTFUNK_SINGLE_WINDOW";

pub(crate) fn enabled() -> bool {
    cfg!(windows) && std::env::var_os(ENV).is_some()
}

pub(crate) fn remote() -> bool {
    cfg!(windows) && std::env::var_os(ENV).is_some_and(|value| value == "remote")
}

/// A desktop viewed through the app host has no input route.
pub(crate) fn session_grants(grants: u32, selected: bool) -> u32 {
    if !enabled() {
        return grants;
    }
    window_grants(grants, selected)
}

fn window_grants(grants: u32, selected: bool) -> u32 {
    use punktfunk_core::quic::{GRANT_KEYBOARD, GRANT_POINTER};
    if selected {
        grants & (GRANT_POINTER | GRANT_KEYBOARD)
    } else {
        0
    }
}

fn preview_source(id: &str) -> bool {
    id.starts_with("win-app:")
}

pub(crate) fn requires_launch(id: Option<&str>) -> bool {
    remote() && id.is_some_and(|id| !preview_source(id))
}

#[cfg(windows)]
pub(crate) fn selection() -> anyhow::Result<Option<pf_driver_proto::worker::WindowTarget>> {
    use anyhow::Context;
    let value = std::env::var(ENV).context("read the window capture target")?;
    if matches!(value.as_str(), "waiting" | "remote") {
        return Ok(None);
    }
    parse_target(&value)
        .map(Some)
        .context("window capture target must be a decimal pid:hwnd pair")
}

#[cfg(windows)]
pub(crate) fn select(
    id: Option<&str>,
    library: &crate::library::View,
) -> anyhow::Result<Option<pf_driver_proto::worker::WindowTarget>> {
    use anyhow::Context;
    match (remote(), id) {
        (true, None) => Ok(None),
        (true, Some(id)) if preview_source(id) => windows::catalog()
            .into_iter()
            .find(|app| app.id == id)
            .map(|app| Some(app.target))
            .context("find the requested Windows app window"),
        (true, Some(id)) => {
            let image = crate::library::window_capture_image(library, id)
                .context("resolve the Library app's executable")?;
            windows::unique_window(&image)
                .map(Some)
                .context("find one open window for the Library app")
        }
        (false, None) => selection()?
            .map(Some)
            .context("no window selected for capture"),
        (false, Some(_)) => anyhow::bail!("the host selects the window"),
    }
}

/// Return only source names and stable IDs to an authenticated preview client.
pub(crate) async fn list(
    axum::Extension(lane): axum::Extension<crate::mgmt::auth::AuthLane>,
) -> axum::response::Response {
    use axum::{http::StatusCode, response::IntoResponse};
    if !remote() {
        return StatusCode::NOT_FOUND.into_response();
    }
    if !matches!(lane, crate::mgmt::auth::AuthLane::Cert) {
        return StatusCode::FORBIDDEN.into_response();
    }
    #[cfg(windows)]
    if let Ok(apps) = tokio::task::spawn_blocking(windows::catalog).await {
        return axum::Json(apps).into_response();
    }
    StatusCode::SERVICE_UNAVAILABLE.into_response()
}

/// Serve the selected app icon on the paired source-selection lane.
pub(crate) async fn icon(
    axum::Extension(lane): axum::Extension<crate::mgmt::auth::AuthLane>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    use axum::{
        http::{header, StatusCode},
        response::IntoResponse,
    };
    if !remote() {
        return StatusCode::NOT_FOUND.into_response();
    }
    if !matches!(lane, crate::mgmt::auth::AuthLane::Cert) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if !preview_source(&id) || id.len() != 72 {
        return StatusCode::NOT_FOUND.into_response();
    }
    #[cfg(windows)]
    if let Ok(Some(png)) = tokio::task::spawn_blocking(move || windows::app_icon(&id)).await {
        return ([(header::CONTENT_TYPE, "image/png")], png).into_response();
    }
    StatusCode::NOT_FOUND.into_response()
}

#[cfg(windows)]
mod windows;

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
    use super::{numbers, window_grants};

    #[test]
    fn input_requires_a_selected_window_and_a_matching_device_grant() {
        use punktfunk_core::quic::{GRANT_ALL, GRANT_KEYBOARD, GRANT_POINTER};
        assert_eq!(window_grants(GRANT_ALL, false), 0);
        assert_eq!(window_grants(0, true), 0);
        assert_eq!(window_grants(GRANT_POINTER, true), GRANT_POINTER);
        assert_eq!(
            window_grants(GRANT_ALL, true),
            GRANT_POINTER | GRANT_KEYBOARD
        );
    }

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
