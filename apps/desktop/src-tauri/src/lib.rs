use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TranscriptLine {
    id: u64,
    start_ms: u64,
    end_ms: u64,
    text: String,
}

#[derive(Serialize)]
struct DemoDocument {
    id: String,
    label: &'static str,
    revision: u64,
    lines: Vec<TranscriptLine>,
}

#[derive(Serialize)]
struct DemoWorkspace {
    date: String,
    documents: Vec<DemoDocument>,
    source: &'static str,
}

#[derive(Serialize)]
struct RuntimeStatus {
    mode: &'static str,
    online: bool,
    host: &'static str,
}

#[tauri::command]
fn load_demo_workspace() -> Result<DemoWorkspace, &'static str> {
    let fixture = clinical_demo::demo_documents().map_err(|_| "InvalidFixture")?;
    let documents = fixture
        .iter()
        .zip(["普通文档", "特别录音"])
        .map(|(document, label)| DemoDocument {
            id: document.source().doc().into(),
            label,
            revision: document.source().revision(),
            lines: document
                .lines()
                .iter()
                .map(|line| TranscriptLine {
                    id: line.id,
                    start_ms: line.start_ms,
                    end_ms: line.end_ms,
                    text: line.text.clone(),
                })
                .collect(),
        })
        .collect();
    Ok(DemoWorkspace {
        date: fixture[0].source().date().into(),
        source: "演示数据",
        documents,
    })
}

#[tauri::command]
fn runtime_status() -> RuntimeStatus {
    RuntimeStatus {
        mode: "mock",
        online: false,
        host: "tauri",
    }
}

#[tauri::command]
async fn start_mock_transcription(document_id: String) -> Result<String, &'static str> {
    let workspace = load_demo_workspace()?;
    if !workspace.documents.iter().any(|doc| doc.id == document_id) {
        return Err("InvalidDocument");
    }
    Ok(format!("mock-{document_id}"))
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            load_demo_workspace,
            runtime_status,
            start_mock_transcription
        ])
        .run(tauri::generate_context!())
        .expect("error while running medPAstation desktop application");
}

#[cfg(test)]
mod tests {
    use super::{load_demo_workspace, runtime_status, start_mock_transcription};

    #[test]
    fn same_line_number_is_scoped_to_each_demo_document() {
        let workspace = load_demo_workspace().unwrap();
        assert_eq!(workspace.date, "2030-01-02");
        assert_eq!(workspace.documents.len(), 2);
        let main = &workspace.documents[0];
        let special = &workspace.documents[1];
        assert_eq!(main.lines[0].id, special.lines[0].id);
        assert_ne!(main.lines[0].text, special.lines[0].text);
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
        tauri::async_runtime::block_on(async {
            assert!(start_mock_transcription("main".into()).await.is_ok());
            assert_eq!(
                start_mock_transcription("other".into()).await,
                Err("InvalidDocument")
            );
        });
    }
}
