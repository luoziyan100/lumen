/**
 * [INPUT]: the main window's WKWebView (tauri with_webview), WKSnapshotConfiguration, NSImage → NSBitmapImageRep PNG, base64 0.22
 * [OUTPUT]: visual_snapshot(x, y, width, height) → base64 PNG of that rectangle exactly as the window composites it (WebGL and sandboxed iframes included);
 *           serve: the lumenvisual:// origin — the receiver document (src/components/visual/receiver.html) and the bundled visual-kit/ files, all with Access-Control-Allow-Origin: null (only the opaque-origin page may read them as modules)
 * [POS]: the visual view's native half. The page is an opaque-origin iframe, and Tauri's own protocol only allows the window origin, so its module imports
 *        need this origin; the browser half is scripts/vite-visual-kit.ts. The page asks for the rectangle of its own iframe; the native layer never chooses
 *        what to capture and keeps no copy
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
use base64::Engine;

const MAX_SIDE: f64 = 4096.0;
const ORIGIN: &str = "lumenvisual://localhost";
const RECEIVER: &str = include_str!("../../src/components/visual/receiver.html");

/// Navigation filter: the only lumenvisual:// document a frame may load is the receiver (wry routes subframe navigations through on_navigation too).
pub fn receiver(url: &tauri::Url) -> bool {
    url.scheme() == "lumenvisual" && url.host_str() == Some("localhost") && url.port().is_none() && url.path() == "/visual-receiver.html"
}

pub fn serve<R: tauri::Runtime>(app: &tauri::AppHandle<R>, path: &str) -> tauri::http::Response<Vec<u8>> {
    let respond = |status: u16, kind: &str, body: Vec<u8>| {
        tauri::http::Response::builder()
            .status(status)
            .header("Content-Type", kind)
            .header("Cache-Control", "no-store")
            .header("Access-Control-Allow-Origin", "null")
            .body(body)
            .unwrap()
    };
    if path == "/visual-receiver.html" {
        return respond(200, "text/html; charset=utf-8", RECEIVER.replace("%ORIGIN%", ORIGIN).into_bytes());
    }
    if !path.starts_with("/visual-kit/") || path.contains("..") {
        return respond(404, "text/plain", Vec::new());
    }
    let kind = match path.rsplit('.').next().unwrap_or("") {
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        _ => "application/octet-stream",
    };
    match app.asset_resolver().get(path.to_string()) {
        Some(asset) => respond(200, kind, asset.bytes),
        None => respond(404, "text/plain", Vec::new()),
    }
}

#[tauri::command]
pub async fn visual_snapshot(window: tauri::WebviewWindow, x: f64, y: f64, width: f64, height: f64) -> Result<String, String> {
    if !(width.is_finite() && height.is_finite() && x.is_finite() && y.is_finite()) || width < 1.0 || height < 1.0 || width > MAX_SIDE || height > MAX_SIDE {
        return Err("invalid rectangle".into());
    }
    let (tx, rx) = std::sync::mpsc::channel::<Result<Vec<u8>, String>>();
    capture(&window, (x, y, width, height), tx)?;
    let png = tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(std::time::Duration::from_secs(10)))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|_| "snapshot timed out".to_string())??;
    Ok(base64::engine::general_purpose::STANDARD.encode(png))
}

#[cfg(target_os = "macos")]
fn capture(window: &tauri::WebviewWindow, rect: (f64, f64, f64, f64), tx: std::sync::mpsc::Sender<Result<Vec<u8>, String>>) -> Result<(), String> {
    use block2::RcBlock;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDictionary, NSError, NSPoint, NSRect, NSSize};
    use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};

    window
        .with_webview(move |webview| {
            let view: &WKWebView = unsafe { &*(webview.inner() as *const WKWebView) };
            let Some(mtm) = MainThreadMarker::new() else {
                let _ = tx.send(Err("not on the main thread".into()));
                return;
            };
            let config = unsafe { WKSnapshotConfiguration::init(mtm.alloc()) };
            unsafe {
                config.setRect(NSRect::new(NSPoint::new(rect.0, rect.1), NSSize::new(rect.2, rect.3)));
                config.setAfterScreenUpdates(true);
            }
            let tx = tx.clone();
            let done = RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
                let result = if image.is_null() {
                    let reason = unsafe { error.as_ref() }.map(|e| e.localizedDescription().to_string()).unwrap_or_else(|| "empty snapshot".into());
                    Err(reason)
                } else {
                    let image = unsafe { &*image };
                    image
                        .TIFFRepresentation()
                        .and_then(|tiff| NSBitmapImageRep::imageRepWithData(&tiff))
                        .and_then(|rep| unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) })
                        .map(|data| data.to_vec())
                        .ok_or_else(|| "png encoding failed".to_string())
                };
                let _ = tx.send(result);
            });
            unsafe { view.takeSnapshotWithConfiguration_completionHandler(Some(&config), &done) };
        })
        .map_err(|error| error.to_string())
}

#[cfg(not(target_os = "macos"))]
fn capture(_window: &tauri::WebviewWindow, _rect: (f64, f64, f64, f64), _tx: std::sync::mpsc::Sender<Result<Vec<u8>, String>>) -> Result<(), String> {
    Err("snapshot is only available on macOS".into())
}
