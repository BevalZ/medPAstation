use super::*;
use std::sync::atomic::{AtomicUsize, Ordering};

struct Sandbox(PathBuf);

impl Sandbox {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("演示-{}-{id}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        Self(dir)
    }

    fn open(&self) -> Store {
        Store::open(self.0.clone()).unwrap()
    }
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

fn bookmark() -> Selection {
    Selection { date: "2030-01-02".into(), document_id: "main".into(), revision: 1, line_id: 2 }
}

#[test]
fn task_commands_reject_unsaved_or_stale_selections_before_touching_jobs() {
    let dir = Sandbox::new();
    let mut store = dir.open();
    let current = store.selection().clone();
    let id = store.start("main", None).unwrap();
    let path = dir.0.join("manifest.json");
    let before = fs::read(&path).unwrap();
    let mut session = crate::Session { store, workers: Default::default() };
    for stale in [
        bookmark(),
        Selection { document_id: "special-demo".into(), ..current.clone() },
        Selection { revision: 2, ..current.clone() },
        Selection { date: "2030-01-03".into(), ..current.clone() },
    ] {
        assert!(matches!(session.current(&stale), Err("InvalidSelection")));
        assert!(matches!(session.start(&stale, None), Err("InvalidSelection")));
        assert!(matches!(session.start(&stale, Some(id)), Err("InvalidSelection")));
        assert!(matches!(session.cancel(&stale, id), Err("InvalidSelection")));
    }
    assert!(session.workers.is_empty());
    assert_eq!(fs::read(path).unwrap(), before);
    session.store.select(bookmark()).unwrap();
    assert_eq!(session.current(&bookmark()).unwrap().unwrap().id, id);
}

#[test]
fn active_task_only_deduplicates_a_retry_with_the_same_parent() {
    let dir = Sandbox::new();
    let mut store = dir.open();
    let id = store.start("main", None).unwrap();
    assert_eq!(store.start("main", Some(id)), Err("InvalidJob"));
    store.finish(id, Outcome::Cancelled).unwrap();
    let retry = store.start("main", Some(id)).unwrap();
    assert_eq!(store.start("main", Some(id)), Ok(retry));
    assert_eq!(store.start("main", Some(retry)), Err("InvalidJob"));
    assert_eq!(store.start("main", None), Ok(retry));
}

#[test]
fn second_writer_is_excluded_until_close_and_selection_survives_restart() {
    let dir = Sandbox::new();
    let mut store = dir.open();
    assert!(matches!(Store::open(dir.0.clone()), Err("Busy")));
    store.select(bookmark()).unwrap();
    drop(store);
    fs::write(dir.0.join("manifest.next"), b"partial").unwrap();
    let store = dir.open();
    assert_eq!(store.selection(), &bookmark());
    assert!(!dir.0.join("manifest.next").exists());
}

#[test]
fn invalid_bookmark_and_corrupt_manifest_are_never_substituted() {
    let dir = Sandbox::new();
    let mut store = dir.open();
    for selection in [
        Selection { document_id: "../other".into(), ..bookmark() },
        Selection { document_id: "special-demo".into(), ..bookmark() },
        Selection { revision: 2, ..bookmark() },
        Selection { date: "2030-01-03".into(), ..bookmark() },
    ] {
        assert_eq!(store.select(selection), Err("InvalidSelection"));
    }
    assert!(serde_json::from_str::<Selection>(r#"{"date":"2030-01-02","documentId":"main","revision":1,"lineId":1,"path":"other"}"#).is_err());
    drop(store);
    let path = dir.0.join("manifest.json");
    fs::write(&path, b"partial").unwrap();
    assert!(matches!(Store::open(dir.0.clone()), Err("InvalidManifest")));
    assert_eq!(fs::read(&path).unwrap(), b"partial");
}

#[test]
fn restart_interrupts_running_once_and_preserves_terminal_and_retry_parent() {
    let dir = Sandbox::new();
    let mut store = dir.open();
    let id = store.start("main", None).unwrap();
    assert_eq!(store.start("main", None), Ok(id));
    let other = store.start("special-demo", None).unwrap();
    assert_ne!(id, other);
    store.finish(other, Outcome::Succeeded).unwrap();
    drop(store);
    let mut restored = dir.open();
    assert_eq!(restored.latest("main").unwrap().state, "Interrupted");
    assert_eq!(restored.latest("special-demo").unwrap().state, "Succeeded");
    assert!(restored.finish(id, Outcome::Succeeded).is_err());
    assert!(restored.start("main", Some(other)).is_err());
    let retry = restored.start("main", Some(id)).unwrap();
    restored.finish(retry, Outcome::Cancelled).unwrap();
    assert!(restored.finish(retry, Outcome::Succeeded).is_err());
    drop(restored);
    let reopened = dir.open();
    let job = reopened.latest("main").unwrap();
    assert_eq!(job.state, "Cancelled");
    assert_eq!(job.parent, Some(id));
    assert_eq!(job.id, retry);
    let log = fs::read_to_string(dir.0.join("manifest.json")).unwrap();
    assert!(!log.contains("演示甲"));
    assert!(!log.contains("普通文档"));
}

#[test]
fn failed_atomic_writes_leave_memory_and_disk_at_last_commit() {
    let dir = Sandbox::new();
    let mut store = dir.open();
    let path = dir.0.join("manifest.json");
    let original = fs::read(&path).unwrap();
    for (kind, expected) in [
        (io::ErrorKind::StorageFull, "StorageFull"),
        (io::ErrorKind::PermissionDenied, "PermissionDenied"),
    ] {
        store.fail_before_commit = Some(kind);
        assert_eq!(store.select(bookmark()), Err(expected));
        assert_ne!(store.selection(), &bookmark());
        assert_eq!(fs::read(&path).unwrap(), original);
        assert!(!dir.0.join("manifest.next").exists());
    }
    let id = store.start("main", None).unwrap();
    store.fail_before_commit = Some(io::ErrorKind::StorageFull);
    assert_eq!(store.finish(id, Outcome::Succeeded), Err("StorageFull"));
    assert_eq!(store.latest("main").unwrap().state, "Running");
    store.finish(id, Outcome::Failed).unwrap();
    drop(store);
    assert_eq!(dir.open().latest("main").unwrap().state, "Failed");
}

#[test]
fn journal_limit_reserves_room_for_terminal_events_and_recovery() {
    let dir = Sandbox::new();
    let mut store = dir.open();
    let id = store.start("main", None).unwrap();
    let used = fs::metadata(dir.0.join("manifest.json")).unwrap().len();
    store.limit = used + RECOVERY_RESERVE;
    assert_eq!(store.start("special-demo", None), Err("JournalFull"));
    assert!(store.latest("special-demo").is_none());
    store.finish(id, Outcome::Cancelled).unwrap();
    drop(store);
    assert_eq!(dir.open().latest("main").unwrap().state, "Cancelled");
}

const MAIN: &[u8] = include_bytes!("../../../../generated/main.wav");
const SPECIAL: &[u8] = include_bytes!("../../../../generated/special-demo.wav");

#[test]
fn imported_wav_is_immutable_idempotent_and_scoped_after_restart() {
    let dir = Sandbox::new();
    let mut store = dir.open();
    let main = store.selection().clone();
    let special = Selection { document_id: "special-demo".into(), ..main.clone() };
    let original = MAIN.to_vec();
    let manifest = dir.0.join("manifest.json");
    assert_eq!(store.audio(&main), Ok(None));
    assert_eq!(store.import_wav(&main, &original), Ok(()));
    let committed = fs::read(&manifest).unwrap();
    assert_eq!(store.import_wav(&main, &original), Ok(()));
    assert_eq!(fs::read(&manifest).unwrap(), committed);
    assert_eq!(original, MAIN);
    assert_eq!(store.audio(&main), Ok(Some(MAIN)));
    store.select(special.clone()).unwrap();
    assert_eq!(store.audio(&special), Ok(None));
    assert_eq!(store.audio(&main), Err("InvalidSelection"));
    assert_eq!(store.import_wav(&special, MAIN), Err("InvalidWav"));
    store.import_wav(&special, SPECIAL).unwrap();
    drop(store);
    let mut store = dir.open();
    assert_eq!(store.audio(&special), Ok(Some(SPECIAL)));
    store.select(bookmark()).unwrap();
    assert_eq!(store.audio(&bookmark()), Ok(Some(MAIN)));
}

#[test]
fn invalid_or_failed_import_leaves_the_old_workspace_intact() {
    let dir = Sandbox::new();
    let mut store = dir.open();
    let main = store.selection().clone();
    let path = dir.0.join("manifest.json");
    let original = fs::read(&path).unwrap();
    let mut altered = MAIN.to_vec();
    altered[50] ^= 1;
    for invalid in [&MAIN[..40], &altered, SPECIAL] {
        assert_eq!(store.import_wav(&main, invalid), Err("InvalidWav"));
    }
    let stale = Selection { revision: 2, ..main.clone() };
    assert_eq!(store.import_wav(&stale, MAIN), Err("InvalidSelection"));
    store.fail_before_commit = Some(io::ErrorKind::StorageFull);
    assert_eq!(store.import_wav(&main, MAIN), Err("StorageFull"));
    assert_eq!(store.audio(&main), Ok(None));
    assert_eq!(fs::read(path).unwrap(), original);
    drop(store);
    assert_eq!(dir.open().audio(&main), Ok(None));
}

#[test]
fn preview_requires_the_current_scope_and_serializes_only_counts() {
    let dir = Sandbox::new();
    let mut store = dir.open();
    let main = store.selection().clone();
    let special = Selection { document_id: "special-demo".into(), ..main.clone() };
    assert_eq!(serde_json::to_value(store.preview(&main).unwrap()).unwrap(),
        serde_json::json!({"confirmed": 1, "review": 1}));
    assert!(store.preview(&special).is_err());
    assert!(store.preview(&Selection { revision: 2, ..main.clone() }).is_err());
    store.select(special.clone()).unwrap();
    assert!(store.preview(&main).is_err());
    assert_eq!(serde_json::to_value(store.preview(&special).unwrap()).unwrap(),
        serde_json::json!({"confirmed": 1, "review": 0}));
}
