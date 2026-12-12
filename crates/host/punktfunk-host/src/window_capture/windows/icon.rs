use std::{os::windows::ffi::OsStrExt, path::Path};
use windows::core::PCWSTR;
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_WICPixelFormat32bppRGBA, IWICImagingFactory,
    WICBitmapDitherTypeNone, WICBitmapPaletteTypeCustom,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};
use windows::Win32::UI::Shell::SHDefExtractIconW;
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, HICON};

const EDGE: u32 = 128;

pub(super) fn png(image: &Path) -> Option<Vec<u8>> {
    let path: Vec<u16> = image.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: This blocking thread owns the initialization until icon_png releases its COM objects.
    unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }
        .ok()
        .ok()?;
    let result = icon_png(&path);
    // SAFETY: This balances the successful CoInitializeEx.
    unsafe { CoUninitialize() };
    result
}

struct OwnedIcon(HICON);

impl Drop for OwnedIcon {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            // SAFETY: SHDefExtractIconW transfers ownership of the returned icon.
            let _ = unsafe { DestroyIcon(self.0) };
        }
    }
}

fn icon_png(path: &[u16]) -> Option<Vec<u8>> {
    let mut icon = OwnedIcon(HICON::default());
    // SAFETY: The path is NUL-terminated and the output handle is writable.
    unsafe { SHDefExtractIconW(PCWSTR(path.as_ptr()), 0, 0, Some(&mut icon.0), None, EDGE) }
        .ok()
        .ok()?;
    if icon.0.is_invalid() {
        return None;
    }
    // SAFETY: The calling thread owns a COM initialization and retains icon through conversion.
    let factory: IWICImagingFactory =
        unsafe { CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER) }.ok()?;
    let (mut width, mut height) = (0, 0);
    let converter = unsafe {
        let bitmap = factory.CreateBitmapFromHICON(icon.0).ok()?;
        bitmap.GetSize(&mut width, &mut height).ok()?;
        if width != EDGE || height != EDGE {
            return None;
        }
        let converter = factory.CreateFormatConverter().ok()?;
        converter
            .Initialize(
                &bitmap,
                &GUID_WICPixelFormat32bppRGBA,
                WICBitmapDitherTypeNone,
                None,
                0.0,
                WICBitmapPaletteTypeCustom,
            )
            .ok()?;
        converter
    };
    let mut rgba = vec![0; (width * height * 4) as usize];
    // SAFETY: A null rectangle reads the full image and the buffer holds every row.
    unsafe { converter.CopyPixels(std::ptr::null(), width * 4, &mut rgba) }.ok()?;
    let mut bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut bytes, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.write_header().ok()?.write_image_data(&rgba).ok()?;
    }
    Some(bytes)
}
