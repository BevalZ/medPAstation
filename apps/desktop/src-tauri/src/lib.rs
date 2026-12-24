mod store;
mod worker;

pub use worker::run_worker_if_requested;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use store::{Outcome, Result, Review, Selection, Store, Task};
use tauri::Manager;
use worker::Worker;

struct Session {
    store: Store,
    workers: HashMap<usize, Result<Worker>>,
}

impl Session {
    fn current(&mut self, selection: &Selection) -> Result<Option<Task>> {
        self.store.current_document(selection)?;
        let document = &selection.document_id;
        if let Some(job) = self.store.latest(document) {
            self.poll(job.id)?;
        }
        Ok(self.store.latest(document))
    }

    fn poll(&mut self, id: usize) -> Result<()> {
        let outcome = match self.workers.get_mut(&id) {
            Some(Ok(worker)) => worker.poll(),
            Some(Err(_)) => Some(Outcome::Failed),
            None => return Ok(()),
        };
        if let Some(outcome) = outcome {
            self.store.finish(id, outcome)?;
            self.workers.remove(&id);
        }
        Ok(())
    }

    fn start(&mut self, selection: &Selection, parent: Option<usize>) -> Result<Task> {
        self.store.current_document(selection)?;
        let id = self.store.start(&selection.document_id, parent)?;
        self.workers.entry(id).or_insert_with(|| Worker::launch(id, selection));
        self.current(selection)?.ok_or("InvalidJob")
    }

    fn cancel(&mut self, selection: &Selection, id: usize) -> Result<Task> {
        let task = self.current(selection)?.ok_or("InvalidJob")?;
        if task.id != id {
            return Err("InvalidJob");
        }
        if self.workers.contains_key(&id) {
            self.store.finish(id, Outcome::Cancelled)?;
            self.workers.remove(&id);
        }
        self.store.latest(&selection.document_id).ok_or("InvalidJob")
    }
}

struct Desktop(Arc<Mutex<Result<Session>>>);

impl Desktop {
    fn new(store: Result<Store>) -> Self {
        let session = store.map(|store| Session { store, workers: HashMap::new() });
        let state = Arc::new(Mutex::new(session));
        let weak = Arc::downgrade(&state);
        // Reap and commit even when the user has switched documents or reloaded the UI.
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_millis(250));
            let Some(state) = weak.upgrade() else { break };
            let Ok(mut lock) = state.lock() else { break };
            let Ok(session) = lock.as_mut() else { break };
            for id in session.workers.keys().copied().collect::<Vec<_>>() {
                // A failed write keeps the result pending. The UI also polls and reports the error.
                let _ = session.poll(id);
            }
        });
        Self(state)
    }

    fn with<T>(&self, action: impl FnOnce(&mut Session) -> Result<T>) -> Result<T> {
        let mut lock = self.0.lock().map_err(|_| "StorageError")?;
        action(lock.as_mut().map_err(|e| *e)?)
    }

    fn shutdown(&self) {
        let mut lock = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Ok(session) = lock.as_mut() {
            for id in session.workers.keys().copied().collect::<Vec<_>>() {
                let _ = session.poll(id);
            }
            // Drop and wait for children before releasing the single-writer lock. Unfinished
            // jobs stay Running on disk so R02 recovery records Interrupted on next startup.
            session.workers.clear();
        }
        *lock = Err("Closed");
    }
}

#[derive(Serialize)]
struct QuoteCheck {
    quote: String,
    matched: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TranscriptLine {
    id: u64,
    start_ms: u64,
    end_ms: u64,
    text: String,
    citations: Vec<QuoteCheck>,
    review: Review,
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
    selection: Selection,
}

#[derive(Serialize)]
struct RuntimeStatus {
    mode: &'static str,
    online: bool,
    host: &'static str,
}

#[tauri::command]
fn load_demo_workspace(desktop: tauri::State<'_, Desktop>) -> Result<DemoWorkspace> {
    desktop.with(|session| workspace(session.store.documents(), session.store.selection().clone(),
        |position| session.store.review(position).cloned().unwrap_or_default()))
}

fn workspace(
    fixture: &[clinical_core::Document],
    selection: Selection,
    review: impl Fn(&Selection) -> Review,
) -> Result<DemoWorkspace> {
    let mut documents = Vec::new();
    for document in fixture {
        let source = document.source();
        let label = match source.doc() {
            "main" => "普通文档",
            "special-demo" => "特别录音",
            "follow-up" => "门诊复诊 · 血压随访",
            _ => return Err("InvalidFixture"),
        };
        let quotes = clinical_demo::demo_citations(document).map_err(|_| "InvalidFixture")?;
        let mut lines = Vec::new();
        for line in document.lines() {
            let citations = quotes.iter().filter(|quote| quote.line_id == line.id)
                .map(|citation| QuoteCheck {
                    quote: citation.quote.into(),
                    matched: matches!(document.check(citation), clinical_core::Check::Matched { .. }),
                }).collect();
            lines.push(TranscriptLine {
                id: line.id,
                start_ms: line.start_ms,
                end_ms: line.end_ms,
                text: line.text.clone(),
                citations,
                review: review(&Selection {
                    date: source.date().into(),
                    document_id: source.doc().into(),
                    revision: source.revision(),
                    line_id: line.id,
                }),
            });
        }
        documents.push(DemoDocument {
            id: source.doc().into(), label, revision: source.revision(), lines,
        });
    }
    Ok(DemoWorkspace {
        date: fixture[0].source().date().into(),
        source: "演示数据",
        documents,
        selection,
    })
}

#[tauri::command]
fn runtime_status() -> RuntimeStatus {
    RuntimeStatus { mode: "mock", online: false, host: "tauri" }
}

#[tauri::command]
fn save_selection(desktop: tauri::State<'_, Desktop>, selection: Selection) -> Result<()> {
    desktop.with(|session| session.store.select(selection))
}

#[tauri::command]
fn save_review(desktop: tauri::State<'_, Desktop>, selection: Selection, review: Review) -> Result<()> {
    desktop.with(|session| session.store.save_review(selection, review))
}

#[tauri::command]
fn import_demo_wav(
    desktop: tauri::State<'_, Desktop>,
    selection: Selection,
    bytes: Vec<u8>,
) -> Result<()> {
    desktop.with(|session| session.store.import_wav(&selection, &bytes))
}

#[tauri::command]
fn load_demo_audio(
    desktop: tauri::State<'_, Desktop>,
    selection: Selection,
) -> Result<Option<&'static [u8]>> {
    desktop.with(|session| session.store.audio(&selection))
}

#[tauri::command]
fn preview_document(
    desktop: tauri::State<'_, Desktop>,
    selection: Selection,
) -> Result<store::PreviewCounts> {
    desktop.with(|session| session.store.preview(&selection))
}

#[tauri::command]
fn start_mock_transcription(
    desktop: tauri::State<'_, Desktop>,
    selection: Selection,
    parent: Option<usize>,
) -> Result<Task> {
    desktop.with(|session| session.start(&selection, parent))
}

#[tauri::command]
fn current_job(desktop: tauri::State<'_, Desktop>, selection: Selection) -> Result<Option<Task>> {
    desktop.with(|session| session.current(&selection))
}

#[tauri::command]
fn cancel_mock_transcription(
    desktop: tauri::State<'_, Desktop>,
    selection: Selection,
    id: usize,
) -> Result<Task> {
    desktop.with(|session| session.cancel(&selection, id))
}

pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let store = app.path().app_local_data_dir().map_err(|_| "StorageError")
                .and_then(|directory| Store::open(directory.join("demo-v1")));
            app.manage(Desktop::new(store));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_demo_workspace,
            runtime_status,
            save_selection,
            save_review,
            import_demo_wav,
            load_demo_audio,
            preview_document,
            start_mock_transcription,
            current_job,
            cancel_mock_transcription
        ])
        .build(tauri::generate_context!())
        .expect("error while starting medPAstation desktop application");
    app.run(|handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            handle.state::<Desktop>().shutdown();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_line_number_is_scoped_to_each_demo_document() {
        let docs = clinical_demo::demo_documents().unwrap();
        let selection = Selection {
            date: "2030-01-02".into(), document_id: "main".into(), revision: 1, line_id: 1,
        };
        let workspace = workspace(&docs, selection, |_| Review::default()).unwrap();
        assert_eq!(workspace.date, "2030-01-02");
        assert_eq!(workspace.documents.len(), 3);
        let follow_up = &workspace.documents[2];
        assert!(!follow_up.lines[5].citations[0].matched);
        assert!(follow_up.lines[3].citations[0].matched);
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
}
