//! Direct messages for the captured window. No desktop injection or focus changes.

use pf_driver_proto::worker::WindowTarget;
use pf_inject::scroll::{ScrollBackend, ScrollMapper, ScrollOp};
use punktfunk_core::input::{InputEvent, InputKind};
use punktfunk_core::quic::{GRANT_KEYBOARD, GRANT_POINTER};
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::UI::HiDpi::{
    SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    IsWindowEnabled, MapVirtualKeyW, MAPVK_VK_TO_VSC_EX,
};
use windows::Win32::UI::WindowsAndMessaging::*;

pub(crate) struct WindowInput {
    target: WindowTarget,
    position: Option<POINT>,
    drag: Option<HWND>,
    buttons: usize,
    keys: std::collections::HashMap<u32, HWND>,
    scroll: ScrollMapper,
}

impl WindowInput {
    pub(crate) fn new(target: WindowTarget) -> Self {
        // SAFETY: this dedicated thread uses physical pixels for its entire lifetime.
        unsafe {
            SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        }
        Self {
            target,
            position: None,
            drag: None,
            buttons: 0,
            keys: Default::default(),
            scroll: ScrollMapper::new(ScrollBackend::Windows),
        }
    }

    fn root(&self) -> HWND {
        HWND(self.target.hwnd as *mut _)
    }

    fn valid(&self, hwnd: HWND) -> bool {
        let mut pid = 0;
        let root = self.root();
        // SAFETY: Windows validates borrowed handles. The PID output is a live stack slot.
        unsafe {
            !hwnd.0.is_null()
                && !root.0.is_null()
                && GetAncestor(hwnd, GA_ROOT) == root
                && GetWindowThreadProcessId(root, Some(&mut pid)) != 0
                && pid == self.target.pid
                && GetWindowThreadProcessId(hwnd, Some(&mut pid)) != 0
                && pid == self.target.pid
                && IsWindowVisible(hwnd).as_bool()
                && IsWindowEnabled(root).as_bool()
                && IsWindowEnabled(hwnd).as_bool()
                && !IsIconic(root).as_bool()
                && !GetForegroundWindow().0.is_null()
                && !pf_win_display::secure_desktop()
        }
    }

    fn post(&self, hwnd: HWND, message: u32, value: usize, data: isize) -> bool {
        if !self.valid(hwnd) {
            return false;
        }
        // SAFETY: only fixed keyboard and mouse messages with scalar parameters are posted.
        unsafe { PostMessageW(Some(hwnd), message, WPARAM(value), LPARAM(data)).is_ok() }
    }

    fn focus(&self) -> Option<HWND> {
        let mut info = GUITHREADINFO {
            cbSize: size_of::<GUITHREADINFO>() as u32,
            ..Default::default()
        };
        // SAFETY: the thread belongs to the captured root and info is a sized output buffer.
        unsafe {
            let thread = GetWindowThreadProcessId(self.root(), None);
            if thread == 0 || GetGUIThreadInfo(thread, &mut info).is_err() {
                return None;
            }
        }
        // A GUI thread can own several top-level windows. Only its focus inside
        // this capture is meaningful. Background windows receive their own keys.
        if self.valid(info.hwndFocus) {
            Some(info.hwndFocus)
        } else {
            Some(self.root())
        }
    }

    fn key(&mut self, code: u32, down: bool) {
        if !(8..=254).contains(&code) || matches!(code, 0x5b | 0x5c) {
            return;
        }
        let held = self.keys.get(&code).copied();
        let Some(hwnd) = held.or_else(|| down.then(|| self.focus()).flatten()) else {
            return;
        };
        // SAFETY: maps a bounded virtual key to a scalar scan code.
        let scan = unsafe { MapVirtualKeyW(code, MAPVK_VK_TO_VSC_EX) };
        let mut flags = 1 | ((scan & 0xff) << 16);
        if scan & 0xff00 == 0xe000 {
            flags |= 1 << 24;
        }
        if held.is_some() {
            flags |= 1 << 30;
        }
        if !down {
            flags |= 1 << 31;
        }
        let msg = if down { WM_KEYDOWN } else { WM_KEYUP };
        let sent = self.post(hwnd, msg, code as usize, flags as i32 as isize);
        if down && sent {
            self.keys.insert(code, hwnd);
        }
        if !down {
            self.keys.remove(&code);
        }
    }

    fn bounds(&self) -> Option<RECT> {
        let mut rect = RECT::default();
        // SAFETY: the DWM attribute writes one RECT into the supplied buffer.
        unsafe {
            DwmGetWindowAttribute(
                self.root(),
                DWMWA_EXTENDED_FRAME_BOUNDS,
                (&mut rect as *mut RECT).cast(),
                size_of::<RECT>() as u32,
            )
            .ok()?;
        }
        (rect.right > rect.left && rect.bottom > rect.top).then_some(rect)
    }

    fn hit(&self, screen: POINT) -> Option<HWND> {
        let mut hwnd = self.root();
        for _ in 0..32 {
            let point = client_point(hwnd, screen)?;
            let mut rect = RECT::default();
            // SAFETY: rect is a live output buffer and point is in this parent's client space.
            unsafe {
                GetClientRect(hwnd, &mut rect).ok()?;
                if point.x < 0 || point.y < 0 || point.x >= rect.right || point.y >= rect.bottom {
                    return None;
                }
                let child = ChildWindowFromPointEx(
                    hwnd,
                    point,
                    CWP_SKIPINVISIBLE | CWP_SKIPDISABLED | CWP_SKIPTRANSPARENT,
                );
                if child == hwnd {
                    return Some(hwnd);
                }
                if !self.valid(child) {
                    return None;
                }
                hwnd = child;
            }
        }
        None
    }

    fn button(&mut self, code: u32, down: bool) {
        let (bit, press, release) = match code {
            1 => (1, WM_LBUTTONDOWN, WM_LBUTTONUP),
            2 => (16, WM_MBUTTONDOWN, WM_MBUTTONUP),
            3 => (2, WM_RBUTTONDOWN, WM_RBUTTONUP),
            _ => return,
        };
        if (self.buttons & bit != 0) == down {
            return;
        }
        let Some(screen) = self.position else { return };
        let Some(hwnd) = self.drag.or_else(|| self.hit(screen)) else {
            return;
        };
        let Some(point) = client_point(hwnd, screen) else {
            return;
        };
        let buttons = self.buttons ^ bit;
        let message = if down { press } else { release };
        if self.post(hwnd, message, buttons, packed(point)) || !down {
            self.buttons = buttons;
            self.drag = (buttons != 0).then_some(hwnd);
        }
    }

    pub(crate) fn release_lost(&mut self, mask: u32) {
        if mask & GRANT_KEYBOARD == 0 && !self.keys.is_empty() {
            for code in self.keys.keys().copied().collect::<Vec<_>>() {
                self.key(code, false);
            }
        }
        if mask & GRANT_POINTER == 0 && self.position.is_some() {
            for code in 1..=3 {
                self.button(code, false);
            }
            self.buttons = 0;
            self.drag = None;
            self.position = None;
            self.scroll = ScrollMapper::new(ScrollBackend::Windows);
        }
    }

    pub(crate) fn send(&mut self, event: InputEvent) {
        if !self.valid(self.root()) {
            return;
        }
        match event.kind {
            InputKind::KeyDown | InputKind::KeyUp => {
                self.key(event.code, event.kind == InputKind::KeyDown)
            }
            InputKind::TextInput => {
                if let (Some(ch), Some(hwnd)) = (char::from_u32(event.code), self.focus()) {
                    for unit in ch.encode_utf16(&mut [0; 2]) {
                        self.post(hwnd, WM_CHAR, *unit as usize, 1);
                    }
                }
            }
            InputKind::MouseMoveAbs | InputKind::MouseMove => {
                let Some(rect) = self.bounds() else { return };
                let Some(screen) = move_point(&event, rect, self.position) else {
                    return;
                };
                self.position = Some(screen);
                if let Some(hwnd) = self.drag.or_else(|| self.hit(screen)) {
                    if let Some(point) = client_point(hwnd, screen) {
                        self.post(hwnd, WM_MOUSEMOVE, self.buttons, packed(point));
                    }
                }
            }
            InputKind::MouseButtonDown | InputKind::MouseButtonUp => {
                self.button(event.code, event.kind == InputKind::MouseButtonDown)
            }
            InputKind::MouseScroll | InputKind::Scroll => {
                let Some(screen) = self.position else { return };
                let Some(hwnd) = self.hit(screen) else { return };
                for op in self.scroll.plan(&event) {
                    if let ScrollOp::Discrete120 { horizontal, value } = op {
                        let msg = if horizontal {
                            WM_MOUSEHWHEEL
                        } else {
                            WM_MOUSEWHEEL
                        };
                        let delta = value.clamp(i16::MIN as i32, i16::MAX as i32) as u16;
                        self.post(
                            hwnd,
                            msg,
                            self.buttons | ((delta as usize) << 16),
                            packed(screen),
                        );
                    }
                }
            }
            _ => {}
        }
    }
}

fn client_point(hwnd: HWND, mut point: POINT) -> Option<POINT> {
    // SAFETY: point is writable and Windows checks the borrowed window handle.
    unsafe { ScreenToClient(hwnd, &mut point).as_bool().then_some(point) }
}

fn packed(point: POINT) -> isize {
    ((point.x as u16 as u32) | ((point.y as u16 as u32) << 16)) as i32 as isize
}

fn move_point(event: &InputEvent, rect: RECT, previous: Option<POINT>) -> Option<POINT> {
    let axis = |value: i32, extent: u32, start: i32, end: i32, last: Option<i32>| {
        if event.kind == InputKind::MouseMove {
            return Some(
                last.unwrap_or(start.midpoint(end))
                    .saturating_add(value)
                    .clamp(start, end - 1),
            );
        }
        if value < 0 || value as u32 >= extent {
            return None;
        }
        Some(start + (i64::from(value) * i64::from(end - start) / i64::from(extent)) as i32)
    };
    Some(POINT {
        x: axis(
            event.x,
            event.flags >> 16,
            rect.left,
            rect.right,
            previous.map(|p| p.x),
        )?,
        y: axis(
            event.y,
            event.flags & 0xffff,
            rect.top,
            rect.bottom,
            previous.map(|p| p.y),
        )?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(kind: InputKind, code: u32) -> InputEvent {
        InputEvent {
            kind,
            code,
            x: 0,
            y: 0,
            flags: 0,
            _pad: [0; 3],
        }
    }

    #[test]
    fn absolute_moves_track_the_captured_frame() {
        let rect = RECT {
            left: -900,
            top: 100,
            right: -100,
            bottom: 700,
        };
        let mut ev = event(InputKind::MouseMoveAbs, 0);
        assert!(move_point(&ev, rect, None).is_none());
        ev.flags = (1600 << 16) | 1200;
        ev.x = 800;
        ev.y = 600;
        let point = move_point(&ev, rect, None).unwrap();
        assert_eq!((point.x, point.y), (-500, 400));
        ev.x = 1600;
        assert!(move_point(&ev, rect, None).is_none());
    }

    #[test]
    #[ignore = "requires an unlocked Windows desktop"]
    fn only_the_selected_window_receives_input() {
        use windows::core::w;
        // SAFETY: both offscreen test windows belong to this thread and are destroyed here.
        unsafe {
            let make = || {
                CreateWindowExW(
                    WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                    w!("EDIT"),
                    w!(""),
                    WS_POPUP | WS_VISIBLE,
                    -20000,
                    -20000,
                    320,
                    240,
                    None,
                    None,
                    None,
                    None,
                )
                .unwrap()
            };
            let root = make();
            let other = make();
            let mut input = WindowInput::new(WindowTarget {
                hwnd: root.0 as usize as u64,
                pid: std::process::id(),
                _pad: 0,
            });
            let received = |hwnd, message| {
                let mut msg = MSG::default();
                PeekMessageW(&mut msg, Some(hwnd), message, message, PM_REMOVE).as_bool()
            };
            assert!(input.valid(root));
            assert_eq!(input.focus(), Some(root));
            assert!(!input.post(other, WM_CHAR, 65, 1));
            input.send(event(InputKind::TextInput, 65));
            let mut typed = MSG::default();
            assert!(PeekMessageW(&mut typed, Some(root), WM_CHAR, WM_CHAR, PM_REMOVE).as_bool());
            DispatchMessageW(&typed);
            let mut text = [0u16; 8];
            assert_eq!(GetWindowTextW(root, &mut text), 1);
            assert_eq!(text[0], 65);
            assert_eq!(GetWindowTextW(other, &mut text), 0);
            assert!(!received(other, WM_CHAR));
            input.send(event(InputKind::KeyDown, 66));
            assert!(received(root, WM_KEYDOWN));
            let mut ev = event(InputKind::MouseMoveAbs, 0);
            ev.x = 160;
            ev.y = 120;
            ev.flags = (320 << 16) | 240;
            input.send(ev);
            let mut wheel = event(InputKind::MouseScroll, 0);
            wheel.x = 120;
            input.send(wheel);
            assert!(received(root, WM_MOUSEWHEEL));
            assert!(!received(other, WM_MOUSEWHEEL));
            input.send(event(InputKind::MouseButtonDown, 1));
            assert!(received(root, WM_LBUTTONDOWN));
            assert!(!received(other, WM_LBUTTONDOWN));
            input.release_lost(0);
            assert!(received(root, WM_KEYUP));
            assert!(received(root, WM_LBUTTONUP));
            input.target.pid = input.target.pid.wrapping_add(1);
            assert!(!input.post(root, WM_CHAR, 65, 1));
            DestroyWindow(root).unwrap();
            assert!(!input.valid(root));
            DestroyWindow(other).unwrap();
        }
    }
}
