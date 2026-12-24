//! A single commit point for the demo cursor and its replayable job journal.
use clinical_app::{Event, Job, JobId, JobKey, JobQueue, State};
use clinical_core::Document;
use serde::{Deserialize, Serialize};
use std::fs::{self, File, TryLockError};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

pub type Result<T> = std::result::Result<T, &'static str>;
const MAX_BYTES: u64 = 8 * 1024 * 1024;
// Active demo documents can still finish, recover and change cursor at the limit.
const RECOVERY_RESERVE: u64 = 1024;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Selection {
    pub date: String,
    pub document_id: String,
    pub revision: u64,
    pub line_id: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Evidence {
    #[default]
    Unassessed,
    Supports,
    Against,
    Unclear,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Review {
    note: String,
    evidence: Evidence,
    confirmed: bool,
    todo: bool,
}

impl Review {
    fn valid(&self) -> bool {
        self.note.encode_utf16().count() <= 500
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    selection: Selection,
    review: Review,
}

#[derive(Serialize)]
pub struct PreviewCounts {
    confirmed: usize,
    review: usize,
}

// An import must match the immutable, versioned reference byte for byte. Persist only
// the binding, so a restart never needs to reopen a user-controlled file or path.
#[derive(Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct ToneBinding {
    date: String,
    document: String,
    revision: u64,
}

impl ToneBinding {
    fn for_document(doc: &Document) -> Self {
        let source = doc.source();
        Self {
            date: source.date().into(),
            document: source.doc().into(),
            revision: source.revision(),
        }
    }

    fn reference(&self) -> Result<&'static [u8]> {
        match self.document.as_str() {
            "main" => Ok(include_bytes!("../../../../generated/main.wav")),
            "special-demo" => Ok(include_bytes!("../../../../generated/special-demo.wav")),
            _ => Err("InvalidSelection"),
        }
    }
}

#[derive(Serialize)]
pub struct Task {
    pub id: usize,
    pub parent: Option<usize>,
    pub state: &'static str,
}

impl From<&Job> for Task {
    fn from(job: &Job) -> Self {
        Self {
            id: job.id.number(),
            parent: job.parent.map(JobId::number),
            state: match job.state {
                State::Queued => "Queued",
                State::Running => "Running",
                State::Succeeded => "Succeeded",
                State::Failed => "Failed",
                State::Cancelled => "Cancelled",
                State::Interrupted => "Interrupted",
            },
        }
    }
}

#[derive(Clone, Copy, Serialize, Deserialize)]
pub enum Outcome {
    Succeeded,
    Failed,
    Cancelled,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "event", deny_unknown_fields)]
enum Change {
    Start { id: usize, document: String, revision: u64, parent: Option<usize> },
    Finish { id: usize, outcome: Outcome },
    Recover,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    version: u8,
    selection: Selection,
    journal: Vec<Change>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    tones_v1: Vec<ToneBinding>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    reviews_v1: Vec<Entry>,
}

fn latest_job<'a>(queue: &'a JobQueue, document: &str) -> Option<&'a Job> {
    queue.history().iter().rev().find(|job| job.key.source.doc() == document)
}

impl Change {
    // Both live writes and recovery use the R02 queue to check transitions and retry links.
    fn apply(&self, queue: &mut JobQueue, docs: &[Document]) -> Result<()> {
        match self {
            Self::Start { id, document, revision, parent } => {
                let doc = docs.iter().find(|d| d.source().doc() == document && d.source().revision() == *revision)
                    .ok_or("InvalidDocument")?;
                if *id != queue.history().len() + 1 {
                    return Err("InvalidJob");
                }
                let job_id = if let Some(number) = parent {
                    let prior = latest_job(queue, document).ok_or("InvalidJob")?;
                    if prior.id.number() != *number {
                        return Err("InvalidJob");
                    }
                    queue.retry(prior.id).map_err(|_| "InvalidJob")?
                } else {
                    queue.enqueue(JobKey {
                        workspace: "demo".into(),
                        operation: "transcribe".into(),
                        source: doc.source().clone(),
                        options_fingerprint: "mock".into(),
                    })
                };
                if job_id.number() != *id {
                    return Err("InvalidJob");
                }
                queue.apply(job_id, 1, Event::Start).map_err(|_| "InvalidJob")?;
            }
            Self::Finish { id, outcome } => {
                let index = id.checked_sub(1).ok_or("InvalidJob")?;
                let job = queue.history().get(index).ok_or("InvalidJob")?;
                let event = match outcome {
                    Outcome::Succeeded => Event::Complete,
                    Outcome::Failed => Event::Fail,
                    Outcome::Cancelled => Event::Cancel,
                };
                queue.apply(job.id, 2, event).map_err(|_| "InvalidJob")?;
            }
            Self::Recover => {
                if !queue.history().iter().any(|job| job.state == State::Running) {
                    return Err("InvalidJob");
                }
                *queue = JobQueue::restore(queue.snapshot());
            }
        }
        Ok(())
    }
}

pub struct Store {
    _lock: File,
    directory: PathBuf,
    documents: [Document; 3],
    manifest: Manifest,
    queue: JobQueue,
    limit: u64,
    #[cfg(test)]
    fail_before_commit: Option<io::ErrorKind>,
}

fn storage_error(error: io::Error) -> &'static str {
    match error.kind() {
        io::ErrorKind::PermissionDenied => "PermissionDenied",
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => "StorageFull",
        _ => "StorageError",
    }
}

fn selected_document<'a>(docs: &'a [Document], selection: &Selection) -> Result<&'a Document> {
    docs.iter().find(|doc| {
        let source = doc.source();
        source.date() == selection.date && source.doc() == selection.document_id
            && source.revision() == selection.revision
            && doc.lines().iter().any(|line| line.id == selection.line_id)
    }).ok_or("InvalidSelection")
}

fn read_manifest(path: &Path) -> Result<Option<Manifest>> {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(storage_error(e)),
        Ok(meta) if !meta.is_file() || meta.len() > MAX_BYTES => return Err("InvalidManifest"),
        _ => {}
    }
    let mut bytes = Vec::new();
    File::open(path).map_err(storage_error)?.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes).map_err(storage_error)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("InvalidManifest");
    }
    serde_json::from_slice(&bytes).map(Some).map_err(|_| "InvalidManifest")
}

impl Store {
    pub fn open(directory: PathBuf) -> Result<Self> {
        fs::create_dir_all(&directory).map_err(storage_error)?;
        if !fs::symlink_metadata(&directory).map_err(storage_error)?.is_dir() {
            return Err("StorageError");
        }
        let lock_path = directory.join("writer.lock");
        if lock_path.is_symlink() {
            return Err("StorageError");
        }
        let lock = File::options().create(true).truncate(false).read(true).write(true)
            .open(lock_path).map_err(storage_error)?;
        lock.try_lock().map_err(|err| match err {
            TryLockError::WouldBlock => "Busy",
            TryLockError::Error(e) => storage_error(e),
        })?;
        // Only the lock owner may discard staging left behind by an interrupted writer.
        if let Err(e) = fs::remove_file(directory.join("manifest.next")) {
            if e.kind() != io::ErrorKind::NotFound {
                return Err(storage_error(e));
            }
        }
        let documents = clinical_demo::demo_documents().map_err(|_| "InvalidFixture")?;
        let existing = read_manifest(&directory.join("manifest.json"))?;
        let fresh = existing.is_none();
        let first = &documents[0];
        let manifest = existing.unwrap_or_else(|| Manifest {
            version: 1,
            selection: Selection {
                date: first.source().date().into(),
                document_id: first.source().doc().into(),
                revision: first.source().revision(),
                line_id: first.lines()[0].id,
            },
            journal: Vec::new(),
            tones_v1: Vec::new(),
            reviews_v1: Vec::new(),
        });
        if manifest.version != 1 || selected_document(&documents, &manifest.selection).is_err() {
            return Err("InvalidManifest");
        }
        for (i, tone) in manifest.tones_v1.iter().enumerate() {
            if manifest.tones_v1[..i].contains(tone)
                || tone.reference().is_err()
                || !documents.iter().any(|doc| ToneBinding::for_document(doc) == *tone)
            {
                return Err("InvalidManifest");
            }
        }
        for (index, entry) in manifest.reviews_v1.iter().enumerate() {
            if !entry.review.valid()
                || selected_document(&documents, &entry.selection).is_err()
                || manifest.reviews_v1[..index].iter().any(|prior| prior.selection == entry.selection)
            {
                return Err("InvalidManifest");
            }
        }
        let mut queue = JobQueue::default();
        for change in &manifest.journal {
            change.apply(&mut queue, &documents).map_err(|_| "InvalidManifest")?;
        }
        let mut store = Self {
            _lock: lock, directory, documents, manifest, queue, limit: MAX_BYTES,
            #[cfg(test)]
            fail_before_commit: None,
        };
        if fresh {
            store.persist(store.limit)?;
        } else if store.queue.history().iter().any(|job| job.state == State::Running) {
            store.record(Change::Recover)?;
        }
        Ok(store)
    }

    fn persist(&mut self, limit: u64) -> Result<()> {
        let bytes = serde_json::to_vec(&self.manifest).map_err(|_| "InvalidManifest")?;
        if bytes.len() as u64 > limit {
            return Err("JournalFull");
        }
        let staging = self.directory.join("manifest.next");
        let mut file = File::create_new(&staging).map_err(storage_error)?;
        let replace = || -> io::Result<()> {
            file.write_all(&bytes)?;
            file.sync_all()?;
            drop(file);
            #[cfg(test)]
            if let Some(kind) = self.fail_before_commit.take() {
                return Err(kind.into());
            }
            fs::rename(&staging, self.directory.join("manifest.json"))
        };
        if let Err(error) = replace() {
            let _ = fs::remove_file(&staging);
            return Err(storage_error(error));
        }
        Ok(())
    }

    pub fn documents(&self) -> &[Document] {
        &self.documents
    }

    pub fn selection(&self) -> &Selection {
        &self.manifest.selection
    }

    pub fn review(&self, selection: &Selection) -> Option<&Review> {
        self.manifest.reviews_v1.iter().find(|entry| entry.selection == *selection)
            .map(|entry| &entry.review)
    }

    pub fn save_review(&mut self, selection: Selection, review: Review) -> Result<()> {
        self.current_document(&selection)?;
        if !review.valid() {
            return Err("InvalidReview");
        }
        if self.review(&selection).cloned().unwrap_or_default() == review {
            return Ok(());
        }
        let previous = self.manifest.reviews_v1.clone();
        self.manifest.reviews_v1.retain(|entry| entry.selection != selection);
        if review != Review::default() {
            self.manifest.reviews_v1.push(Entry { selection, review });
        }
        if let Err(error) = self.persist(self.limit - RECOVERY_RESERVE) {
            self.manifest.reviews_v1 = previous;
            return Err(error);
        }
        Ok(())
    }

    pub fn select(&mut self, selection: Selection) -> Result<()> {
        selected_document(&self.documents, &selection)?;
        if self.manifest.selection == selection {
            return Ok(());
        }
        let previous = std::mem::replace(&mut self.manifest.selection, selection);
        if let Err(error) = self.persist(self.limit) {
            self.manifest.selection = previous;
            return Err(error);
        }
        Ok(())
    }

    pub(super) fn current_document(&self, selection: &Selection) -> Result<&Document> {
        if self.selection() != selection {
            return Err("InvalidSelection");
        }
        selected_document(&self.documents, selection)
    }

    pub fn import_wav(&mut self, selection: &Selection, bytes: &[u8]) -> Result<()> {
        let tone = ToneBinding::for_document(self.current_document(selection)?);
        if bytes != tone.reference()? {
            return Err("InvalidWav");
        }
        if self.manifest.tones_v1.contains(&tone) {
            return Ok(());
        }
        self.manifest.tones_v1.push(tone);
        if let Err(error) = self.persist(self.limit - RECOVERY_RESERVE) {
            self.manifest.tones_v1.pop();
            return Err(error);
        }
        Ok(())
    }

    pub fn audio(&self, selection: &Selection) -> Result<Option<&'static [u8]>> {
        let tone = ToneBinding::for_document(self.current_document(selection)?);
        if !self.manifest.tones_v1.contains(&tone) {
            return Ok(None);
        }
        Ok(Some(tone.reference()?))
    }

    pub fn preview(&self, selection: &Selection) -> Result<PreviewCounts> {
        let doc = self.current_document(selection)?;
        let result = clinical_demo::demo_preview(doc, doc.source()).map_err(|_| "InvalidSelection")?;
        Ok(PreviewCounts { confirmed: result.confirmed, review: result.review })
    }

    fn record(&mut self, change: Change) -> Result<()> {
        let mut next = self.queue.clone();
        change.apply(&mut next, &self.documents)?;
        let limit = match change {
            Change::Start { .. } => self.limit - RECOVERY_RESERVE,
            _ => self.limit,
        };
        self.manifest.journal.push(change);
        if let Err(error) = self.persist(limit) {
            self.manifest.journal.pop();
            return Err(error);
        }
        self.queue = next;
        Ok(())
    }

    pub fn latest(&self, document: &str) -> Option<Task> {
        latest_job(&self.queue, document).map(Task::from)
    }

    pub fn start(&mut self, document: &str, parent: Option<usize>) -> Result<usize> {
        let source = self.documents.iter().map(Document::source)
            .find(|s| s.doc() == document).ok_or("InvalidDocument")?;
        if let Some(job) = latest_job(&self.queue, document) {
            if job.state == State::Running {
                if parent.is_some() && parent != job.parent.map(JobId::number) {
                    return Err("InvalidJob");
                }
                return Ok(job.id.number());
            }
        }
        let id = self.queue.history().len() + 1;
        self.record(Change::Start { id, document: document.into(), revision: source.revision(), parent })?;
        Ok(id)
    }

    pub fn finish(&mut self, id: usize, outcome: Outcome) -> Result<()> {
        self.record(Change::Finish { id, outcome })
    }
}

#[cfg(test)]
#[path = "store_tests.rs"]
mod tests;
