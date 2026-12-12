mod icon;

use pf_driver_proto::worker::WindowTarget;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetShellWindow, GetWindow, GetWindowTextW, GetWindowThreadProcessId,
    IsWindowVisible, GW_OWNER,
};

#[derive(serde::Serialize)]
pub(super) struct App {
    pub(super) id: String,
    title: String,
    #[serde(skip)]
    pub(super) target: WindowTarget,
}

struct Window {
    image: String,
    title: String,
    target: WindowTarget,
}

/// Keep one window per executable. The ID survives window and process restarts.
pub(super) fn catalog() -> Vec<App> {
    let mut apps = BTreeMap::new();
    for Window {
        image,
        title,
        target,
    } in open_windows()
    {
        let id = app_id(&image);
        apps.entry(id.clone()).or_insert(App { id, title, target });
    }
    let mut apps: Vec<_> = apps.into_values().collect();
    apps.sort_by_cached_key(|app| app.title.to_lowercase());
    apps
}

fn app_id(image: &str) -> String {
    format!(
        "win-app:{}",
        hex::encode(Sha256::digest(image.to_lowercase()))
    )
}

pub(super) fn app_icon(id: &str) -> Option<Vec<u8>> {
    let app = open_windows()
        .into_iter()
        .find(|app| app_id(&app.image) == id)?;
    icon::png(std::path::Path::new(&app.image))
}

/// A Library title identifies an executable. Refuse it if several windows match.
pub(super) fn unique_window(image: &str) -> Option<WindowTarget> {
    one_window(open_windows(), image)
}

fn one_window(windows: Vec<Window>, image: &str) -> Option<WindowTarget> {
    let mut matches = windows
        .into_iter()
        .filter(|window| window.image.eq_ignore_ascii_case(image));
    let target = matches.next()?.target;
    matches.next().is_none().then_some(target)
}

fn open_windows() -> Vec<Window> {
    let mut windows = Vec::new();
    // SAFETY: EnumWindows invokes the callback synchronously while the exclusive borrow lives.
    let result = unsafe { EnumWindows(Some(collect), LPARAM(&mut windows as *mut _ as isize)) };
    result.map_or_else(|_| Vec::new(), |()| windows)
}

unsafe extern "system" fn collect(hwnd: HWND, data: LPARAM) -> BOOL {
    // SAFETY: The callback runs synchronously with a live, exclusive pointer to the list.
    let windows = unsafe { &mut *(data.0 as *mut Vec<Window>) };
    if let Some(window) = describe(hwnd) {
        windows.push(window);
    }
    true.into()
}

fn describe(hwnd: HWND) -> Option<Window> {
    let mut pid = 0;
    let mut title = [0u16; 512];
    let mut cloaked = 0u32;
    // SAFETY: The Win32 calls read the enumerated window and write into live stack buffers.
    let len = unsafe {
        if hwnd == GetShellWindow()
            || !IsWindowVisible(hwnd).as_bool()
            || GetWindow(hwnd, GW_OWNER).is_ok()
            || GetWindowThreadProcessId(hwnd, Some(&mut pid)) == 0
            || pid == std::process::id()
        {
            return None;
        }
        let _ = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            (&mut cloaked as *mut u32).cast(),
            size_of::<u32>() as u32,
        );
        GetWindowTextW(hwnd, &mut title)
    };
    if cloaked != 0 || len <= 0 {
        return None;
    }
    let image = process_image(pid)?;
    let leaf = image.rsplit('\\').next()?;
    if ["mystream.exe", "applicationframehost.exe", "explorer.exe"]
        .iter()
        .any(|name| leaf.eq_ignore_ascii_case(name))
    {
        return None;
    }
    Some(Window {
        image,
        title: String::from_utf16_lossy(&title[..len as usize]),
        target: WindowTarget {
            hwnd: hwnd.0 as usize as u64,
            pid,
            _pad: 0,
        },
    })
}

fn process_image(pid: u32) -> Option<String> {
    let mut path = vec![0u16; 32_768];
    let mut len = path.len() as u32;
    // SAFETY: The process handle stays open across the call and the path buffer fits its size.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let result = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(path.as_mut_ptr()),
            &mut len,
        );
        let _ = CloseHandle(process);
        result.ok()?;
    }
    String::from_utf16(&path[..len as usize]).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_library_image_matches_exactly_one_open_window() {
        let app = r"D:\Apps\Paint.exe";
        let target = WindowTarget {
            hwnd: 4,
            pid: 7,
            _pad: 0,
        };
        let window = |image: &str| Window {
            image: image.into(),
            title: "Paint".into(),
            target,
        };
        let other = r"C:\Apps\Paint.exe";
        assert_eq!(one_window(vec![window(other)], app), None);
        assert_eq!(
            one_window(vec![window(other), window(app)], &app.to_lowercase()),
            Some(target)
        );
        assert_eq!(one_window(vec![window(app), window(app)], app), None);
    }
}
