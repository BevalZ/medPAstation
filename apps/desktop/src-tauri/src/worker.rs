//! Only the bundled executable can be spawned. Its input is a validated synthetic job.
use crate::store::{Outcome, Result, Selection};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::io::{self, BufRead, Read, Write};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

const ARGUMENT: &str = "--demo-worker";
const VERSION: u8 = 2;
const MAX_FRAME: usize = 1024;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    version: u8,
    job: usize,
    date: String,
    document: String,
    revision: u64,
}

impl Request {
    fn new(job: usize, selection: &Selection) -> Self {
        Self {
            version: VERSION,
            job,
            date: selection.date.clone(),
            document: selection.document_id.clone(),
            revision: selection.revision,
        }
    }
}

fn valid_request(request: &Request) -> bool {
    if request.version != VERSION || request.job == 0 {
        return false;
    }
    clinical_demo::demo_documents().is_ok_and(|docs| {
        docs.iter().any(|doc| {
            let source = doc.source();
            source.date() == request.date
                && source.doc() == request.document
                && source.revision() == request.revision
                && doc.lines().iter().any(|line| !line.text.trim().is_empty())
        })
    })
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Completion {
    version: u8,
    job: usize,
    date: String,
    document: String,
    revision: u64,
    sequence: u8,
    event: String,
}

fn completion(request: &Request) -> Completion {
    Completion {
        version: VERSION,
        job: request.job,
        date: request.date.clone(),
        document: request.document.clone(),
        revision: request.revision,
        sequence: 2,
        event: "completed".into(),
    }
}

fn parse_frame<T: DeserializeOwned>(bytes: &[u8]) -> Option<T> {
    let line = bytes.strip_suffix(b"\n")?;
    if bytes.len() > MAX_FRAME || !line.starts_with(b"{") || line.contains(&b'\n') {
        return None;
    }
    // Deserialize directly into a strict struct so duplicate fields cannot be overwritten.
    serde_json::from_slice(line).ok()
}

fn valid_response(bytes: &[u8], request: &Request) -> bool {
    parse_frame::<Completion>(bytes).is_some_and(|response| response == completion(request))
}

// The pipe stays open for the lifetime of the parent. EOF also covers an abrupt parent exit.
fn run_child() -> io::Result<()> {
    let mut line = Vec::new();
    io::stdin().lock().take(MAX_FRAME as u64).read_until(b'\n', &mut line)?;
    let request: Request = parse_frame(&line).ok_or(io::ErrorKind::InvalidInput)?;
    if !valid_request(&request) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let (closed, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = io::stdin().read(&mut [0]);
        let _ = closed.send(());
    });
    // Simulate processing time without claiming any speech recognition or progress.
    match receiver.recv_timeout(Duration::from_secs(6)) {
        Err(mpsc::RecvTimeoutError::Timeout) => {
            let mut output = io::stdout().lock();
            serde_json::to_writer(&mut output, &completion(&request))?;
            output.write_all(b"\n")
        }
        _ => Err(io::ErrorKind::BrokenPipe.into()),
    }
}

pub fn run_worker_if_requested() {
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new(ARGUMENT)) {
        std::process::exit(if run_child().is_ok() { 0 } else { 1 });
    }
}

pub struct Worker {
    child: Child,
    request: Request,
    outcome: Option<Outcome>,
}

impl Worker {
    pub fn launch(job: usize, selection: &Selection) -> Result<Self> {
        let request = Request::new(job, selection);
        if !valid_request(&request) {
            return Err("InvalidSelection");
        }
        let exe = std::env::current_exe().map_err(|_| "WorkerUnavailable")?;
        let child = Command::new(exe)
            .arg(ARGUMENT)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn().map_err(|_| "WorkerUnavailable")?;
        let mut worker = Self { child, request, outcome: None };
        let pipe = worker.child.stdin.as_mut().ok_or("WorkerUnavailable")?;
        serde_json::to_writer(&mut *pipe, &worker.request).map_err(|_| "WorkerUnavailable")?;
        pipe.write_all(b"\n").map_err(|_| "WorkerUnavailable")?;
        Ok(worker)
    }

    pub fn poll(&mut self) -> Option<Outcome> {
        // Keep the verified outcome until the corresponding manifest commit succeeds.
        if self.outcome.is_none() {
            let mut bytes = Vec::new();
            let ok = match self.child.try_wait() {
                Ok(None) => return None,
                Ok(Some(status)) if status.success() => self.child.stdout.take().is_some_and(|pipe| {
                    // Read one extra byte to distinguish an oversized frame from a valid prefix.
                    pipe.take(MAX_FRAME as u64 + 1).read_to_end(&mut bytes).is_ok()
                        && valid_response(&bytes, &self.request)
                }),
                _ => false,
            };
            self.outcome = Some(if ok { Outcome::Succeeded } else { Outcome::Failed });
        }
        self.outcome
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        drop(self.child.stdin.take());
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn selection() -> Selection {
        Selection {
            date: "2030-01-02".into(),
            document_id: "main".into(),
            revision: 1,
            line_id: 1,
        }
    }

    #[test]
    fn worker_scope_tracks_the_document_revision_but_not_the_cursor() {
        let mut selected = selection();
        let request = Request::new(3, &selected);
        selected.line_id = 2;
        let expected = json!({
            "version": 2, "job": 3, "date": "2030-01-02", "document": "main", "revision": 1
        });
        assert_eq!(serde_json::to_value(&request).unwrap(), expected);
        assert_eq!(serde_json::to_value(Request::new(3, &selected)).unwrap(), expected);
        selected.document_id = "special-demo".into();
        selected.line_id = 1;
        assert!(valid_request(&Request::new(3, &selected)));
        assert_eq!(serde_json::to_value(&request).unwrap(), expected);
    }

    #[test]
    fn accepts_only_the_expected_completion() {
        let request = Request::new(3, &selection());
        let expected = json!({
            "version": 2, "job": 3, "date": "2030-01-02", "document": "main",
            "revision": 1, "sequence": 2, "event": "completed"
        });
        assert_eq!(serde_json::to_value(completion(&request)).unwrap(), expected);
        assert!(valid_response(format!("{expected}\n").as_bytes(), &request));
        for (field, value) in [
            ("version", json!(1)),
            ("job", json!(4)),
            ("date", json!("2030-01-03")),
            ("document", json!("special-demo")),
            ("revision", json!(2)),
            ("sequence", json!(1)),
            ("event", json!("failed")),
            ("extra", json!(null)),
        ] {
            let mut changed = expected.clone();
            changed[field] = value;
            assert!(!valid_response(format!("{changed}\n").as_bytes(), &request), "{field}");
        }
    }

    #[test]
    fn completion_requires_one_complete_bounded_json_line() {
        let request = Request::new(3, &selection());
        let message = serde_json::to_string(&completion(&request)).unwrap();
        for invalid in [
            String::new(),
            message.clone(),
            format!("{message}\n\n"),
            format!("{message}\n{message}\n"),
            message.replacen('{', "{\"job\":4,", 1) + "\n",
            "[2,3,\"2030-01-02\",\"main\",1,2,\"completed\"]\n".into(),
            format!("{message}{}\n", " ".repeat(1024)),
            format!("{message}\n{}", " ".repeat(1024)),
        ] {
            assert!(!valid_response(invalid.as_bytes(), &request));
        }
    }

    #[test]
    fn worker_rejects_untrusted_and_out_of_scope_requests() {
        let request = Request::new(3, &selection());
        assert!(valid_request(&request));
        for (field, value) in [
            ("version", json!(1)),
            ("job", json!(0)),
            ("date", json!("2030-01-03")),
            ("document", json!("../x")),
            ("revision", json!(2)),
            ("path", json!("other")),
        ] {
            let mut changed = serde_json::to_value(&request).unwrap();
            changed[field] = value;
            assert!(!serde_json::from_value::<Request>(changed).is_ok_and(|r| valid_request(&r)), "{field}");
        }
        let old = json!({"version": 1, "job": 3, "document": "main"});
        assert!(serde_json::from_value::<Request>(old).is_err());
        let message = serde_json::to_string(&request).unwrap();
        let repeated = message.replacen('{', "{\"revision\":2,", 1) + "\n";
        assert!(parse_frame::<Request>(repeated.as_bytes()).is_none());
        assert!(parse_frame::<Request>(message.as_bytes()).is_none());
        assert!(parse_frame::<Request>(format!("{message}\n").as_bytes()).is_some());
    }
}
