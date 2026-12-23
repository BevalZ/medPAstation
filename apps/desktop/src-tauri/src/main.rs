#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
fn webview_error(version: Option<&str>) -> Option<&'static str> {
    match version {
        None | Some("" | "0.0.0.0") => Some(
            "未检测到可用的 Microsoft Edge WebView2 Runtime。请重新运行 medPAstation 安装包，使用随附的离线安装器修复后再启动。",
        ),
        Some(_) => None,
    }
}

fn main() {
    medpastation_desktop_lib::run_worker_if_requested();
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        // WebKitGTK can leave a blank window when the host GPU rejects its GBM buffer.
        unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") };
    }
    #[cfg(windows)]
    if let Some(message) = webview_error(tauri::webview_version().ok().as_deref()) {
        use windows_sys::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MessageBoxW};
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<_>>();
        let title = wide("medPAstation");
        let body = wide(message);
        // Both buffers are NUL-terminated and live until the modal dialog closes.
        unsafe { MessageBoxW(std::ptr::null_mut(), body.as_ptr(), title.as_ptr(), MB_ICONERROR) };
        std::process::exit(1);
    }
    medpastation_desktop_lib::run();
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn missing_webview_has_native_recovery_instructions() {
        for version in [None, Some(""), Some("0.0.0.0")] {
            let message = super::webview_error(version).unwrap();
            assert!(message.contains("WebView2"));
            assert!(message.contains("安装包"));
        }
        assert_eq!(super::webview_error(Some("135.0.1.0")), None);
    }
}
