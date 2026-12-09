//! Windows taskbar identity and relaunch metadata for a paired host's Library title.

use std::mem::ManuallyDrop;

use sha2::{Digest, Sha256};
use windows::core::{Interface, HSTRING, PWSTR};
use windows::Win32::combaseapi::{CoInitializeEx, CoUninitialize};
use windows::Win32::objbase::COINIT_APARTMENTTHREADED;
use windows::Win32::propidlbase::{
    tagPROPVARIANT, tagPROPVARIANT_0, tagPROPVARIANT_0_0, tagPROPVARIANT_0_0_0,
};
use windows::Win32::propkey::{
    PKEY_AppUserModel_ID, PKEY_AppUserModel_RelaunchCommand,
    PKEY_AppUserModel_RelaunchDisplayNameResource, PKEY_AppUserModel_RelaunchIconResource,
};
use windows::Win32::propsys::IPropertyStore;
use windows::Win32::shellapi::SHGetPropertyStoreForWindow;
use windows::Win32::windef::HWND;
use windows::Win32::winerror::RPC_E_CHANGED_MODE;
use windows::Win32::wtypes::VT_LPWSTR;
use windows::Win32::PROPERTYKEY;

use crate::deeplink::{self, Route};

pub const SWITCH: &str = "--app-window";
pub const SESSION_ENV: &str = "PUNKTFUNK_APP_WINDOW";

#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct Launch {
    title: String,
    link: String,
    executable: String,
}

impl Launch {
    pub fn new(title: &str, link: String, executable: String) -> Option<Self> {
        let selected = deeplink::parse(&link).ok()?;
        if selected.route != Route::Connect || selected.fp.is_none() || selected.launch.is_none() {
            return None;
        }
        let title = title.trim();
        if title.is_empty()
            || title.chars().any(char::is_control)
            || executable.is_empty()
            || executable.contains(['"', '\0'])
        {
            return None;
        }
        Some(Self {
            title: title.chars().take(150).collect(),
            link: selected.to_url(),
            executable,
        })
    }

    pub fn from_args(args: &[String], executable: String) -> Option<Self> {
        let at = args.iter().skip(1).position(|arg| arg == SWITCH)? + 1;
        let title = deeplink::decode(args.get(at + 1)?).ok()?;
        Self::new(&title, args.get(at + 2)?.clone(), executable)
    }

    pub fn for_target(&self, pin: &str, id: &str) -> Option<String> {
        let parsed = deeplink::parse(&self.link).ok()?;
        (parsed.fp.as_deref() == Some(pin) && parsed.launch.as_deref() == Some(id))
            .then(|| app_id(pin, id))
    }

    pub fn title(&self) -> &str {
        &self.title
    }

    pub fn link(&self) -> &str {
        &self.link
    }

    pub fn arguments(&self) -> [String; 3] {
        [
            SWITCH.to_owned(),
            deeplink::encode(&self.title),
            self.link.clone(),
        ]
    }

    pub fn executable(&self) -> &str {
        &self.executable
    }

    pub fn session_payload(&self) -> serde_json::Result<String> {
        serde_json::to_string(self)
    }

    /// Persist the same grouping key on the shortcut and the stream window.
    pub fn set_shortcut_id(&self, store: &IPropertyStore) -> windows::core::Result<()> {
        let selected = deeplink::parse(&self.link).ok();
        if let Some((pin, id)) = selected.and_then(|link| link.fp.zip(link.launch)) {
            set_text(store, &PKEY_AppUserModel_ID, &app_id(&pin, &id))?;
            // SAFETY: the shortcut owns this live store for the duration of the call.
            unsafe { store.Commit().ok()? };
        }
        Ok(())
    }

    /// Stamp relaunch metadata before the grouping key makes the window pin-able.
    pub fn stamp(&self, store: &IPropertyStore, id: &str) -> windows::core::Result<()> {
        let args = self.arguments().join(" ");
        let command = format!("\"{}\" {args}", self.executable);
        set_text(store, &PKEY_AppUserModel_RelaunchCommand, &command)?;
        set_text(
            store,
            &PKEY_AppUserModel_RelaunchDisplayNameResource,
            &self.title,
        )?;
        set_text(
            store,
            &PKEY_AppUserModel_RelaunchIconResource,
            &format!("{},0", self.executable),
        )?;
        set_text(store, &PKEY_AppUserModel_ID, id)
    }
}

pub fn session_launch(pin: &str, id: &str) -> Option<(Launch, String)> {
    let payload = std::env::var(SESSION_ENV).ok()?;
    let launch: Launch = serde_json::from_str(&payload).ok()?;
    let launch = Launch::new(&launch.title, launch.link, launch.executable)?;
    let group = launch.for_target(pin, id)?;
    Some((launch, group))
}

pub struct WindowProperties {
    store: Option<IPropertyStore>,
    uninitialize: bool,
}

impl WindowProperties {
    /// The store must drop before its window and on the thread that installs it.
    ///
    /// # Safety
    /// `hwnd` names the caller's own live window, which outlives this store.
    pub unsafe fn stamp(hwnd: HWND, app: &Launch, id: &str) -> windows::core::Result<Self> {
        // SAFETY: no reserved pointer is passed, and the guard balances a successful COM init.
        let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED as u32) };
        if initialized != RPC_E_CHANGED_MODE {
            initialized.ok()?;
        }
        let mut props = Self {
            store: None,
            uninitialize: initialized.is_ok(),
        };
        let mut value = std::ptr::null_mut();
        // SAFETY: the caller supplies the live HWND; the correctly typed out pointer is local.
        unsafe { SHGetPropertyStoreForWindow(hwnd, &IPropertyStore::IID, &mut value).ok()? };
        // SAFETY: a successful call returns the requested, owned IPropertyStore interface.
        let store = props
            .store
            .insert(unsafe { IPropertyStore::from_raw(value) });
        app.stamp(store, id)?;
        Ok(props)
    }
}

impl Drop for WindowProperties {
    fn drop(&mut self) {
        if let Some(store) = self.store.take() {
            clear(&store);
        }
        if self.uninitialize {
            // SAFETY: this balances this guard's successful initialization on the same thread.
            unsafe { CoUninitialize() };
        }
    }
}

fn clear(store: &IPropertyStore) {
    for key in [
        PKEY_AppUserModel_ID,
        PKEY_AppUserModel_RelaunchCommand,
        PKEY_AppUserModel_RelaunchDisplayNameResource,
        PKEY_AppUserModel_RelaunchIconResource,
    ] {
        // SAFETY: the live store removes a property when given an empty variant.
        let _ = unsafe { store.SetValue(&key, &tagPROPVARIANT::default()) };
    }
}

fn app_id(pin: &str, id: &str) -> String {
    let mut hash = Sha256::new();
    hash.update(pin.as_bytes());
    hash.update(id.as_bytes());
    format!(
        "io.unom.punktfunk.app.{}",
        crate::trust::hex(&hash.finalize().into())
    )
}

fn set_text(store: &IPropertyStore, key: &PROPERTYKEY, text: &str) -> windows::core::Result<()> {
    let text = HSTRING::from(text);
    let variant = tagPROPVARIANT {
        Anonymous: tagPROPVARIANT_0 {
            Anonymous: ManuallyDrop::new(tagPROPVARIANT_0_0 {
                vt: VT_LPWSTR as _,
                Anonymous: tagPROPVARIANT_0_0_0 {
                    pwszVal: PWSTR(text.as_ptr().cast_mut()),
                },
                ..Default::default()
            }),
        },
    };
    // SAFETY: SetValue copies the string before its backing buffer goes out of scope.
    unsafe { store.SetValue(key, &variant).ok() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn launcher(pin: &str, game: &str, title: &str) -> Launch {
        let link = deeplink::DeepLink {
            route: Route::Connect,
            host_ref: "Desk".into(),
            fp: Some(pin.into()),
            launch: Some(game.into()),
            ..Default::default()
        };
        Launch::new(
            title,
            link.to_url(),
            r"C:\Program Files\myStream\punktfunk-client.exe".into(),
        )
        .unwrap()
    }

    #[test]
    fn desktop_shortcut_round_trips_the_target_and_title() {
        let pin = "12".repeat(32);
        let app = launcher(&pin, "app:notes", "Notes & \"Café\"");
        let args = [vec![app.executable().into()], app.arguments().to_vec()].concat();
        assert!(args[2]
            .chars()
            .all(|c| c.is_ascii() && !c.is_ascii_whitespace() && c != '"'));
        let reopened = Launch::from_args(&args, args[0].clone()).unwrap();
        assert_eq!(reopened.title(), app.title());
        assert_eq!(
            reopened.for_target(&pin, "app:notes"),
            app.for_target(&pin, "app:notes")
        );
    }

    #[test]
    fn taskbar_group_follows_the_paired_host_and_application() {
        let first = "12".repeat(32);
        let second = "ab".repeat(32);
        let notes = launcher(&first, "app:notes", "Notes");
        let id = notes.for_target(&first, "app:notes").unwrap();
        assert_eq!(
            id,
            launcher(&first, "app:notes", "New label")
                .for_target(&first, "app:notes")
                .unwrap()
        );
        assert_ne!(
            id,
            launcher(&second, "app:notes", "Notes")
                .for_target(&second, "app:notes")
                .unwrap()
        );
        assert_ne!(
            id,
            launcher(&first, "app:paint", "Notes")
                .for_target(&first, "app:paint")
                .unwrap()
        );
        assert!(notes.for_target(&second, "app:notes").is_none());
        assert!(notes.for_target(&first, "app:paint").is_none());
    }

    #[test]
    fn windows_store_carries_the_relaunch_command() {
        use windows::core::w;
        use windows::Win32::shared::PropVariantClear;
        use windows::Win32::winuser::{CreateWindowExW, DestroyWindow, WS_OVERLAPPED};

        let pin = "12".repeat(32);
        let app = launcher(&pin, "app:notes", "Notes");
        let id = app.for_target(&pin, "app:notes").unwrap();
        // SAFETY: STATIC is a system class. These parameters create a hidden window on this thread.
        let hwnd = unsafe {
            CreateWindowExW(
                0,
                w!("STATIC"),
                w!(""),
                WS_OVERLAPPED as u32,
                0,
                0,
                1,
                1,
                None,
                None,
                None,
                None,
            )
        };
        assert!(!hwnd.is_null());
        // SAFETY: this thread destroys the hidden window after the property guard drops.
        let installed = unsafe { WindowProperties::stamp(hwnd, &app, &id) };
        let values = installed.map(|properties| {
            let store = properties.store.as_ref().unwrap();
            [PKEY_AppUserModel_ID, PKEY_AppUserModel_RelaunchCommand].map(|key| {
                // SAFETY: these properties return owned string variants. Copy before clearing.
                unsafe {
                    let mut value = store.GetValue(&key).ok()?;
                    let text = (value.Anonymous.Anonymous.vt == VT_LPWSTR as u16)
                        .then(|| value.Anonymous.Anonymous.Anonymous.pwszVal.to_string());
                    let _ = PropVariantClear(&mut value);
                    text.and_then(Result::ok)
                }
            })
        });
        // SAFETY: this thread created the window and owns its destruction.
        let _ = unsafe { DestroyWindow(hwnd) };
        let [group, command] = values.unwrap();
        assert_eq!(group.as_deref(), Some(id.as_str()));
        assert_eq!(
            command.unwrap(),
            format!("\"{}\" {}", app.executable(), app.arguments().join(" "))
        );
    }
}
