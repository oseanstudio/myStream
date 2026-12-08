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

/// Keep one window per executable. The ID survives window and process restarts.
pub(super) fn catalog() -> Vec<App> {
    let mut apps: BTreeMap<String, App> = BTreeMap::new();
    // SAFETY: EnumWindows invokes the callback synchronously while the exclusive borrow lives.
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&mut apps as *mut _ as isize));
    }
    let mut apps: Vec<_> = apps.into_values().collect();
    apps.sort_by_cached_key(|app| app.title.to_lowercase());
    apps
}

unsafe extern "system" fn collect(hwnd: HWND, data: LPARAM) -> BOOL {
    // SAFETY: The callback runs synchronously with a live, exclusive catalog pointer.
    let apps = unsafe { &mut *(data.0 as *mut BTreeMap<String, App>) };
    if let Some(app) = app_of(hwnd) {
        apps.entry(app.id.clone()).or_insert(app);
    }
    true.into()
}

fn app_of(hwnd: HWND) -> Option<App> {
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
    if matches!(
        leaf,
        "mystream.exe" | "applicationframehost.exe" | "explorer.exe"
    ) {
        return None;
    }
    let id = format!("win-app:{}", hex::encode(Sha256::digest(image.as_bytes())));
    Some(App {
        id,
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
    Some(String::from_utf16_lossy(&path[..len as usize]).to_lowercase())
}
