//! Only the bundled executable can be spawned. Its input is a validated synthetic job.
use crate::store::{Outcome, Result};
use serde::{Deserialize, Serialize};
use std::io::{self, BufRead, Read, Write};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

const ARGUMENT: &str = "--demo-worker";

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    version: u8,
    job: usize,
    document: String,
}

fn valid_request(request: &Request) -> bool {
    request.version == 1 && request.job > 0 && clinical_demo::demo_documents().is_ok_and(|docs| {
        docs.iter().any(|doc| doc.source().doc() == request.document && !doc.lines().is_empty())
    })
}

fn completion(job: usize) -> serde_json::Value {
    serde_json::json!({"version": 1, "job": job, "sequence": 2, "event": "completed"})
}

fn valid_response(bytes: &[u8], job: usize) -> bool {
    serde_json::from_slice::<serde_json::Value>(bytes).is_ok_and(|value| value == completion(job))
}

// The pipe stays open for the lifetime of the parent. EOF also covers an abrupt parent exit.
fn run_child() -> io::Result<()> {
    let mut input = io::stdin().lock().take(1024);
    let mut line = String::new();
    input.read_line(&mut line)?;
    drop(input);
    let request: Request = serde_json::from_str(&line)?;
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
        Err(mpsc::RecvTimeoutError::Timeout) => writeln!(io::stdout(), "{}", completion(request.job)),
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
    outcome: Option<Outcome>,
}

impl Worker {
    pub fn launch(job: usize, document: &str) -> Result<Self> {
        let exe = std::env::current_exe().map_err(|_| "WorkerUnavailable")?;
        let child = Command::new(exe)
            .arg(ARGUMENT)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn().map_err(|_| "WorkerUnavailable")?;
        let mut worker = Self { child, outcome: None };
        let request = Request { version: 1, job, document: document.into() };
        let pipe = worker.child.stdin.as_mut().ok_or("WorkerUnavailable")?;
        serde_json::to_writer(&mut *pipe, &request).map_err(|_| "WorkerUnavailable")?;
        pipe.write_all(b"\n").map_err(|_| "WorkerUnavailable")?;
        Ok(worker)
    }

    pub fn poll(&mut self, job: usize) -> Option<Outcome> {
        // Keep the verified outcome until the corresponding manifest commit succeeds.
        if self.outcome.is_none() {
            let mut bytes = Vec::new();
            let ok = match self.child.try_wait() {
                Ok(None) => return None,
                Ok(Some(status)) if status.success() => self.child.stdout.take().is_some_and(|pipe| {
                    pipe.take(1024).read_to_end(&mut bytes).is_ok() && valid_response(&bytes, job)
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
    use crate::store::Selection;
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
    }
}
