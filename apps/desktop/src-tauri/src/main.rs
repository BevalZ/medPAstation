fn main() {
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
