use serde::Serialize;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TranscriptLine {
    id: u64,
    start_ms: u64,
    end_ms: u64,
    text: String,
    speaker: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DemoDocument {
    id: String,
    label: String,
    kind: String,
    revision: u64,
    lines: Vec<TranscriptLine>,
}

#[derive(Clone, Serialize)]
struct DemoWorkspace {
    date: String,
    documents: Vec<DemoDocument>,
    source: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeStatus {
    mode: String,
    online: bool,
    webview2_ready: bool,
    host: String,
}

#[tauri::command]
fn load_demo_workspace() -> DemoWorkspace {
    DemoWorkspace {
        date: "2030-01-02".into(),
        source: "演示数据".into(),
        documents: vec![
            DemoDocument {
                id: "main".into(),
                label: "普通文档".into(),
                kind: "普通文档".into(),
                revision: 1,
                lines: vec![
                    TranscriptLine { id: 1, start_ms: 0, end_ms: 800, text: "演示甲：稍后复核。".into(), speaker: "医生".into() },
                    TranscriptLine { id: 2, start_ms: 800, end_ms: 1600, text: "演示甲：保留问题。".into(), speaker: "医生".into() },
                ],
            },
            DemoDocument {
                id: "special-demo".into(),
                label: "特别录音".into(),
                kind: "特别录音".into(),
                revision: 1,
                lines: vec![TranscriptLine { id: 1, start_ms: 0, end_ms: 900, text: "演示乙：记录完成。".into(), speaker: "医生".into() }],
            },
        ],
    }
}

#[tauri::command]
fn runtime_status() -> RuntimeStatus {
    RuntimeStatus { mode: "mock".into(), online: false, webview2_ready: true, host: "tauri".into() }
}

#[tauri::command]
fn start_mock_transcription(document_id: String) -> Result<String, String> {
    if document_id != "main" && document_id != "special-demo" {
        return Err("InvalidDocument".into());
    }
    Ok(format!("mock-{document_id}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![load_demo_workspace, runtime_status, start_mock_transcription])
        .run(tauri::generate_context!())
        .expect("error while running medPAstation desktop application");
}

#[cfg(test)]
mod tests {
    use super::{load_demo_workspace, runtime_status, start_mock_transcription};

    #[test]
    fn same_line_number_is_scoped_to_each_demo_document() {
        let workspace = load_demo_workspace();
        assert_eq!(workspace.documents.len(), 2);
        assert_eq!(workspace.documents[0].lines[0].id, workspace.documents[1].lines[0].id);
        assert_ne!(workspace.documents[0].lines[0].text, workspace.documents[1].lines[0].text);
    }

    #[test]
    fn runtime_status_is_local_mock_mode() {
        let status = runtime_status();
        assert_eq!(status.mode, "mock");
        assert!(!status.online);
        assert_eq!(status.host, "tauri");
    }

    #[test]
    fn mock_task_rejects_unknown_document_ids() {
        assert!(start_mock_transcription("main".into()).is_ok());
        assert_eq!(start_mock_transcription("other".into()), Err("InvalidDocument".into()));
    }
}
