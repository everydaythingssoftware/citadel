//! What the system knows about a book's files: the app that opens them, the
//! icons it shows for them, and the Quick Look panel.

use serde::Serialize;
use tauri::AppHandle;

use crate::drag_image;

/// The app a file opens in by default, with its icon as a PNG data URL.
#[derive(Clone, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DefaultApp {
    pub name: String,
    pub icon_data_url: String,
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const ICON_PIXELS: isize = 64;

fn png_data_url(png: &[u8]) -> String {
    use base64::Engine;
    format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(png)
    )
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn app_display_name(display_name: &str) -> &str {
    display_name.strip_suffix(".app").unwrap_or(display_name)
}

/// Runs AppKit work on the main thread and hands back its result.
#[cfg(target_os = "macos")]
async fn on_main_thread<T: Send + 'static>(
    app: &AppHandle,
    work: impl FnOnce() -> Option<T> + Send + 'static,
) -> Option<T> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let _ = sender.send(objc2::rc::autoreleasepool(|_| work()));
    })
    .ok()?;
    receiver.await.ok().flatten()
}

#[cfg(target_os = "macos")]
mod macos {
    use objc2::AllocAnyThread;
    use objc2_app_kit::{
        NSBitmapImageFileType, NSBitmapImageRep, NSDeviceRGBColorSpace, NSGraphicsContext, NSImage,
        NSWorkspace,
    };
    use objc2_foundation::{NSDictionary, NSFileManager, NSPoint, NSRect, NSSize, NSString, NSURL};

    use super::{app_display_name, ICON_PIXELS};

    pub fn default_app(path: &str) -> Option<(String, Vec<u8>)> {
        let workspace = NSWorkspace::sharedWorkspace();
        let file = NSURL::fileURLWithPath(&NSString::from_str(path));
        let app_path = workspace.URLForApplicationToOpenURL(&file)?.path()?;
        let display_name = NSFileManager::defaultManager()
            .displayNameAtPath(&app_path)
            .to_string();
        let icon = png(&workspace.iconForFile(&app_path))?;
        Some((app_display_name(&display_name).to_string(), icon))
    }

    pub fn file_icon(path: &str) -> Option<Vec<u8>> {
        png(&NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(path)))
    }

    /// Draws the image's best representation into a square RGBA bitmap.
    fn png(image: &NSImage) -> Option<Vec<u8>> {
        // SAFETY: null planes ask AppKit to allocate the bitmap's memory;
        // the colour space name is an AppKit constant.
        let bitmap = unsafe {
            NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
                NSBitmapImageRep::alloc(),
                std::ptr::null_mut(),
                ICON_PIXELS,
                ICON_PIXELS,
                8,
                4,
                true,
                false,
                NSDeviceRGBColorSpace,
                0,
                0,
            )
        }?;
        let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&bitmap)?;
        let side = ICON_PIXELS as f64;
        NSGraphicsContext::saveGraphicsState_class();
        NSGraphicsContext::setCurrentContext(Some(&context));
        image.drawInRect(NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(side, side)));
        context.flushGraphics();
        NSGraphicsContext::restoreGraphicsState_class();
        // SAFETY: an empty property dictionary is valid for every file type.
        let data = unsafe {
            bitmap.representationUsingType_properties(
                NSBitmapImageFileType::PNG,
                &NSDictionary::new(),
            )
        }?;
        Some(data.to_vec())
    }
}

/// The app that opens this file when it is double-clicked in the file
/// manager. None where the platform can't say (Windows, Linux) or when no
/// app claims the file.
#[tauri::command]
#[specta::specta]
pub async fn clb_query_default_app(app: AppHandle, path: String) -> Option<DefaultApp> {
    #[cfg(target_os = "macos")]
    {
        let (name, icon) = on_main_thread(&app, move || macos::default_app(&path)).await?;
        Some(DefaultApp {
            name,
            icon_data_url: png_data_url(&icon),
        })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, path);
        None
    }
}

/// The file manager's icon for a file, as a PNG data URL: the image under
/// the pointer while files are dragged out. None off macOS.
#[tauri::command]
#[specta::specta]
pub async fn clb_query_file_icon(app: AppHandle, path: String) -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let icon = on_main_thread(&app, move || macos::file_icon(&path)).await?;
        Some(png_data_url(&icon))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, path);
        None
    }
}

/// The selection as the image under the pointer while books are dragged
/// out: up to three of `covers` fanned (the first in front, `width` points
/// wide at `scale` pixels per point), with the grid's bundled placeholder
/// painting in any slot marked `placeholder:<n>` or whose cover is empty or
/// unreadable, and `count` on a badge when it is more than one (on macOS the
/// system draws its own count badge instead), as a PNG data URL. The PNG
/// says its density (72 × `scale` dpi), so macOS draws it at its size in
/// points and sharp; Windows and Linux draw its pixels as they are. None
/// when there are no slots at all.
#[tauri::command]
#[specta::specta]
pub async fn clb_query_drag_image(
    covers: Vec<String>,
    count: u32,
    width: f64,
    scale: f64,
) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        drag_image_png(&covers, count as usize, width, scale).map(|png| png_data_url(&png))
    })
    .await
    .ok()
    .flatten()
}

fn placeholder_artwork_index(path: &str) -> Option<usize> {
    let index = path.strip_prefix("placeholder:")?.parse::<usize>().ok()?;
    (index < drag_image::PLACEHOLDER_ARTWORK_COUNT).then_some(index)
}

fn drag_image_png(covers: &[String], count: usize, width: f64, scale: f64) -> Option<Vec<u8>> {
    let scale = drag_image::clamped_scale(scale);
    let (width, _) = drag_image::cover_pixel_width(width, scale);
    let slots: Vec<_> = covers
        .iter()
        .take(drag_image::MAX_FANNED_COVERS)
        .map(|path| {
            if let Some(index) = placeholder_artwork_index(path) {
                drag_image::placeholder_artwork(index, width, scale)
            } else if path.is_empty() {
                drag_image::placeholder_artwork(0, width, scale)
            } else {
                std::fs::read(path)
                    .ok()
                    .and_then(|bytes| drag_image::decode_cover(&bytes, width, scale))
                    .unwrap_or_else(|| drag_image::placeholder_artwork(0, width, scale))
            }
        })
        .collect();
    let picture = drag_image::compose_with_badge(
        &drag_image::Fan {
            covers: &slots,
            count: count.max(1),
            width,
            scale,
        },
        !cfg!(target_os = "macos"),
    )?;
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, picture.width(), picture.height());
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        // Made as a drag starts: speed matters more than a few bytes.
        encoder.set_compression(png::Compression::Fast);
        // 72 dpi is one pixel per point; pHYs counts pixels per metre.
        let per_metre = (72.0 * scale / 0.0254).round() as u32;
        encoder.set_pixel_dims(Some(png::PixelDimensions {
            xppu: per_metre,
            yppu: per_metre,
            unit: png::Unit::Meter,
        }));
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(picture.as_raw()).ok()?;
    }
    Some(out)
}

/// The system Quick Look panel (QuickLookUI's `QLPreviewPanel`), driven
/// directly: the library window can't join the responder chain the panel
/// looks for a controller in, so a data source of our own is set on the
/// shared panel. Everything here runs on the main thread.
///
/// AppKit logs that driving the panel without a controller "will raise
/// soon". Every call on the panel therefore runs inside an Objective-C
/// `@try`, and a raised exception becomes an error, on which the command
/// opens the file in its default app instead. This is deliberately not
/// gated on the macOS version: an allow-list would switch Quick Look off on
/// every new release until someone bumped it, while catching the exception
/// guards against exactly this failure on any release.
#[cfg(target_os = "macos")]
mod quick_look {
    use std::cell::RefCell;
    use std::panic::{catch_unwind, AssertUnwindSafe};

    use objc2::exception::Exception;
    use objc2::rc::Retained;
    use objc2::runtime::{NSObject, NSObjectProtocol, ProtocolObject};
    use objc2::{define_class, msg_send, DefinedClass, MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{NSEvent, NSEventModifierFlags, NSEventType, NSWindowDelegate};
    use objc2_foundation::{NSInteger, NSString, NSURL};
    use objc2_quick_look_ui::{
        QLPreviewItem, QLPreviewPanel, QLPreviewPanelDataSource, QLPreviewPanelDelegate,
    };

    pub const UNAVAILABLE: &str = "Quick Look is unavailable.";

    const KEY_SPACE: u16 = 49;
    const KEY_ESCAPE: u16 = 53;

    /// Runs calls on the panel, turning an Objective-C exception into an
    /// error.
    fn guarded<R>(work: impl FnOnce() -> R) -> Result<R, String> {
        // AssertUnwindSafe: `work` leaves nothing half done that is read
        // again; `toggle` keeps the panel's previous source alive.
        objc2::exception::catch(AssertUnwindSafe(work)).map_err(|exception| {
            log::warn!("Quick Look raised {}", describe(exception.as_deref()));
            UNAVAILABLE.to_string()
        })
    }

    fn describe(exception: Option<&Exception>) -> String {
        let Some(exception) = exception else {
            return "a nil exception".to_string();
        };
        // Reading the name and reason is itself a message send.
        objc2::exception::catch(AssertUnwindSafe(|| format!("{exception:?}")))
            .unwrap_or_else(|_| "an exception".to_string())
    }

    pub struct Ivars {
        url: Retained<NSURL>,
    }

    define_class!(
        // SAFETY: NSObject has no subclassing requirements, and
        // `PreviewSource` does not implement Drop.
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[ivars = Ivars]
        pub struct PreviewSource;

        unsafe impl NSObjectProtocol for PreviewSource {}

        // AppKit calls these: a Rust panic must not unwind into it, so each
        // one that could reach a panic path is caught and answered with a
        // harmless default.
        unsafe impl QLPreviewPanelDataSource for PreviewSource {
            #[unsafe(method(numberOfPreviewItemsInPreviewPanel:))]
            fn number_of_preview_items(&self, _panel: Option<&QLPreviewPanel>) -> NSInteger {
                1
            }

            #[unsafe(method_id(previewPanel:previewItemAtIndex:))]
            fn preview_item(
                &self,
                _panel: Option<&QLPreviewPanel>,
                _index: NSInteger,
            ) -> Option<Retained<ProtocolObject<dyn QLPreviewItem>>> {
                catch_unwind(AssertUnwindSafe(|| {
                    ProtocolObject::from_retained(self.ivars().url.clone())
                }))
                .ok()
            }
        }

        unsafe impl NSWindowDelegate for PreviewSource {}

        unsafe impl QLPreviewPanelDelegate for PreviewSource {
            /// Space closes the panel, as in Finder, if the panel itself
            /// left it unhandled; Escape too.
            #[unsafe(method(previewPanel:handleEvent:))]
            fn handle_event(
                &self,
                panel: Option<&QLPreviewPanel>,
                event: Option<&NSEvent>,
            ) -> bool {
                catch_unwind(AssertUnwindSafe(|| {
                    guarded(|| close_on_key(panel, event)).unwrap_or(false)
                }))
                .unwrap_or(false)
            }
        }
    );

    fn close_on_key(panel: Option<&QLPreviewPanel>, event: Option<&NSEvent>) -> bool {
        let (Some(panel), Some(event)) = (panel, event) else {
            return false;
        };
        // keyCode raises for anything but a key event.
        if event.r#type() != NSEventType::KeyDown {
            return false;
        }
        let modifiers = event.modifierFlags()
            & NSEventModifierFlags::DeviceIndependentFlagsMask
            & !(NSEventModifierFlags::CapsLock
                | NSEventModifierFlags::NumericPad
                | NSEventModifierFlags::Function);
        if !modifiers.is_empty() || !matches!(event.keyCode(), KEY_SPACE | KEY_ESCAPE) {
            return false;
        }
        panel.orderOut(None);
        true
    }

    impl PreviewSource {
        fn new(mtm: MainThreadMarker, url: Retained<NSURL>) -> Retained<Self> {
            let this = Self::alloc(mtm).set_ivars(Ivars { url });
            // SAFETY: NSObject's designated initializer.
            unsafe { msg_send![super(this), init] }
        }
    }

    type Shown = (String, Retained<PreviewSource>);

    thread_local! {
        /// The panel holds its data source and delegate unretained: this
        /// keeps the current one (and the path it shows) alive. Only ever
        /// touched on the main thread.
        static CURRENT: RefCell<Option<Shown>> = const { RefCell::new(None) };
    }

    /// Shows `path` in the Quick Look panel; closes the panel if it is
    /// already showing that file (Space toggles, as in Finder), and switches
    /// to `path` if it is showing another. Errs if the panel raises an
    /// Objective-C exception.
    pub fn toggle(mtm: MainThreadMarker, path: &str) -> Result<(), String> {
        let mut replaced: Option<Shown> = None;
        let result = guarded(|| show(mtm, path, &mut replaced)).and_then(|shown| shown);
        if result.is_err() {
            // The panel may still point at the source it was given before
            // the exception: keep that one alive for good.
            std::mem::forget(replaced);
        }
        result
    }

    fn show(mtm: MainThreadMarker, path: &str, replaced: &mut Option<Shown>) -> Result<(), String> {
        // SAFETY: called on the main thread (the marker).
        let panel = unsafe { QLPreviewPanel::sharedPreviewPanel(mtm) }
            .ok_or_else(|| UNAVAILABLE.to_string())?;
        let visible = panel.isVisible();
        let showing_path = CURRENT
            .try_with(|current| {
                current
                    .try_borrow()
                    .ok()
                    .and_then(|current| current.as_ref().map(|(shown, _)| shown == path))
            })
            .ok()
            .flatten()
            .unwrap_or(false);
        if visible && showing_path {
            panel.orderOut(None);
            return Ok(());
        }

        let url = NSURL::fileURLWithPath(&NSString::from_str(path));
        let source = PreviewSource::new(mtm, url);
        let stored = CURRENT
            .try_with(|current| {
                current
                    .try_borrow_mut()
                    .map(|mut current| {
                        *replaced = current.replace((path.to_string(), source.clone()));
                    })
                    .is_ok()
            })
            .unwrap_or(false);
        if !stored {
            return Err(UNAVAILABLE.to_string());
        }
        // SAFETY: `source` stays alive in CURRENT until the next file
        // replaces it, and it is set again on the panel at that point; the
        // one it replaces lives in `replaced` until the panel lets go of it.
        unsafe {
            panel.setDataSource(Some(ProtocolObject::from_ref(&*source)));
            panel.setDelegate(Some(&source));
            panel.reloadData();
        }
        if !visible {
            panel.makeKeyAndOrderFront(None);
        }
        Ok(())
    }
}

#[cfg(target_os = "macos")]
async fn preview(app: &AppHandle, path: String) -> Result<(), String> {
    on_main_thread(app, move || {
        Some(
            objc2::MainThreadMarker::new()
                .ok_or_else(|| quick_look::UNAVAILABLE.to_string())
                .and_then(|mtm| quick_look::toggle(mtm, &path)),
        )
    })
    .await
    .unwrap_or_else(|| Err(quick_look::UNAVAILABLE.to_string()))
}

#[cfg(not(target_os = "macos"))]
async fn preview(_app: &AppHandle, _path: String) -> Result<(), String> {
    Err("Quick Look is only available on macOS.".to_string())
}

/// Shows a file in the system Quick Look panel (macOS). Asked again for the
/// file it is showing, it closes the panel; for another file, it switches.
/// Where the panel fails, the file opens in its default app instead.
#[tauri::command]
#[specta::specta]
pub async fn clb_cmd_quick_look(app: AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    if !std::path::Path::new(&path).exists() {
        return Err(format!("{path} does not exist."));
    }
    if let Err(err) = preview(&app, path.clone()).await {
        log::warn!("Opening {path} in its default app: {err}");
        app.opener()
            .open_path(&path, None::<&str>)
            .map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_names_lose_their_bundle_extension() {
        assert_eq!(app_display_name("Kindle.app"), "Kindle");
        assert_eq!(app_display_name("Books"), "Books");
    }

    fn cover_file(width: u32, height: u32) -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cover.png");
        image::RgbImage::new(width, height).save(&path).unwrap();
        (dir, path.to_string_lossy().into_owned())
    }

    fn decoded(png: &[u8]) -> png::Info<'static> {
        let reader = png::Decoder::new(std::io::Cursor::new(png.to_vec()))
            .read_info()
            .unwrap();
        reader.info().clone()
    }

    #[test]
    fn drag_images_say_their_density() {
        let (_dir, path) = cover_file(600, 900);
        let png = drag_image_png(&[path], 1, 60.0, 2.0).unwrap();
        let info = decoded(&png);
        // The 120 px cover with room for its shadow.
        assert!((120..=170).contains(&info.width), "{}", info.width);
        let dims = info.pixel_dims.unwrap();
        // 144 dpi: two pixels to the point.
        assert_eq!(dims.xppu, 5669);
        assert_eq!(dims.unit, png::Unit::Meter);
    }

    #[test]
    fn drag_images_fill_unreadable_slots_with_placeholders() {
        let (_dir, path) = cover_file(40, 60);
        assert!(drag_image_png(&["".into(), path], 2, 60.0, 2.0).is_some());
        assert!(drag_image_png(&["/no/such/cover.jpg".into()], 1, 60.0, 2.0).is_some());
        assert!(drag_image_png(&[], 1, 60.0, 2.0).is_none());
    }

    #[test]
    fn bundled_placeholder_slots_fan_into_valid_pngs() {
        let mut singles = Vec::new();
        for index in 0..drag_image::PLACEHOLDER_ARTWORK_COUNT {
            let covers = [
                format!("placeholder:{index}"),
                format!("placeholder:{}", (index + 1) % 5),
                format!("placeholder:{}", (index + 2) % 5),
            ];
            let png = drag_image_png(&covers, 3, 60.0, 2.0).unwrap();
            let picture = image::load_from_memory(&png).unwrap();
            assert!(
                picture.width() > 120 && picture.height() > 180,
                "{} × {}",
                picture.width(),
                picture.height()
            );
            singles.push(drag_image_png(&[format!("placeholder:{index}")], 1, 60.0, 2.0).unwrap());
        }
        for (index, png) in singles.iter().enumerate() {
            assert!(singles.iter().skip(index + 1).all(|other| other != png));
        }
    }

    /// Times the drag image from real-size covers:
    /// `DRAG_BENCH_COVERS=a.jpg,b.jpg,c.jpg cargo test -p citadel-desktop
    /// time_drag_images -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn time_drag_images() {
        let covers: Vec<String> = std::env::var("DRAG_BENCH_COVERS")
            .expect("DRAG_BENCH_COVERS")
            .split(',')
            .map(str::to_owned)
            .collect();
        let runs = 10;
        let start = std::time::Instant::now();
        let mut decoded = Vec::new();
        for _ in 0..runs {
            decoded = covers
                .iter()
                .take(drag_image::MAX_FANNED_COVERS)
                .map(|path| {
                    std::fs::read(path)
                        .ok()
                        .and_then(|bytes| drag_image::decode_cover(&bytes, 75.0, 2.0))
                        .unwrap_or_else(|| drag_image::placeholder_artwork(0, 75.0, 2.0))
                })
                .collect();
        }
        let decode = start.elapsed().as_secs_f64() * 1000.0 / runs as f64;
        let start = std::time::Instant::now();
        for _ in 0..runs {
            drag_image::compose(&drag_image::Fan {
                covers: &decoded,
                count: 3,
                width: 75.0,
                scale: 2.0,
            });
        }
        let compose = start.elapsed().as_secs_f64() * 1000.0 / runs as f64;
        println!("3 covers: decode {decode:.1} ms, compose {compose:.1} ms");
        for count in [1, 3, 12] {
            let shown = &covers[..count.min(covers.len())];
            let start = std::time::Instant::now();
            for _ in 0..runs {
                drag_image_png(shown, count, 75.0, 2.0).unwrap();
            }
            println!(
                "{count} books: {:.1} ms",
                start.elapsed().as_secs_f64() * 1000.0 / runs as f64
            );
        }
    }

    #[test]
    fn icons_become_png_data_urls() {
        assert_eq!(png_data_url(&[1, 2, 3]), "data:image/png;base64,AQID");
    }
}
