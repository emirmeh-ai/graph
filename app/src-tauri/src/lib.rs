// Plain webview shell around the built web app. No plugins and no custom commands on purpose (no telemetry, no network).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Graph");
}
