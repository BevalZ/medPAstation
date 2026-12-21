use clinical_app::{Event, JobError, JobKey, JobQueue, State};
use clinical_core::Source;

fn key() -> JobKey {
    JobKey {
        workspace: "demo".into(),
        operation: "transcribe".into(),
        source: Source::new("2030-01-02", "main", 1).unwrap(),
        options_fingerprint: "cpu".into(),
    }
}

#[test]
fn only_identical_active_jobs_merge() {
    let mut queue = JobQueue::default();
    let id = queue.enqueue(key());
    assert_eq!(queue.enqueue(key()), id);
    queue.apply(id, 1, Event::Start).unwrap();
    assert_eq!(queue.enqueue(key()), id);
    for other in [
        JobKey { workspace: "elsewhere".into(), ..key() },
        JobKey { operation: "preview".into(), ..key() },
        JobKey { options_fingerprint: "gpu".into(), ..key() },
        JobKey { source: Source::new("2030-01-02", "special-demo", 1).unwrap(), ..key() },
        JobKey { source: Source::new("2030-01-03", "main", 1).unwrap(), ..key() },
        JobKey { source: Source::new("2030-01-02", "main", 2).unwrap(), ..key() },
    ] {
        assert_ne!(queue.enqueue(other), id);
    }
    queue.apply(id, 2, Event::Complete).unwrap();
    assert_eq!(queue.get(id).unwrap().state, State::Succeeded);
    assert_ne!(queue.enqueue(key()), id);
}

#[test]
fn cancellation_blocks_late_completion_before_and_after_start() {
    let mut queue = JobQueue::default();
    for running in [false, true] {
        let id = queue.enqueue(key());
        if running {
            queue.apply(id, 1, Event::Start).unwrap();
        }
        queue.apply(id, 2, Event::Cancel).unwrap();
        assert_eq!(queue.apply(id, 3, Event::Complete), Err(JobError::InvalidTransition));
        assert_eq!(queue.get(id).unwrap().state, State::Cancelled);
    }
}

#[test]
fn rejects_invalid_or_reordered_events_without_changing_progress() {
    let mut queue = JobQueue::default();
    let id = queue.enqueue(key());
    assert_eq!(queue.apply(id, 1, Event::Complete), Err(JobError::InvalidTransition));
    queue.apply(id, 1, Event::Start).unwrap();
    queue.apply(id, 4, Event::Progress { done: 1, total: 2 }).unwrap();
    for seq in [3, 4] {
        assert_eq!(queue.apply(id, seq, Event::Complete), Err(JobError::OutOfOrder));
    }
    for total in [0, 1] {
        let event = Event::Progress { done: 2, total };
        assert_eq!(queue.apply(id, 5, event), Err(JobError::InvalidProgress));
    }
    assert_eq!(queue.get(id).unwrap().progress, Some((1, 2)));
    queue.apply(id, 5, Event::Fail).unwrap();
    assert_eq!(queue.get(id).unwrap().state, State::Failed);
    let retry = queue.retry(id).unwrap();
    assert_eq!(queue.get(retry).unwrap().parent, Some(id));
    assert_eq!(queue.retry(id), Err(JobError::AlreadyActive));
}

#[test]
fn restores_queue_without_restarting_work() {
    let mut queue = JobQueue::default();
    let running = queue.enqueue(key());
    let other = JobKey { operation: "preview".into(), ..key() };
    let waiting = queue.enqueue(other.clone());
    queue.apply(running, 1, Event::Start).unwrap();
    let mut restored = JobQueue::restore(queue.snapshot());
    assert_eq!(restored.get(running).unwrap().state, State::Interrupted);
    assert_eq!(restored.get(waiting).unwrap().state, State::Queued);
    assert_eq!(restored.enqueue(other), waiting);
    assert_eq!(restored.apply(running, 2, Event::Complete), Err(JobError::InvalidTransition));
    let retry = restored.retry(running).unwrap();
    assert_ne!(retry, running);
    assert_ne!(retry, waiting);
    let job = restored.get(retry).unwrap();
    assert_eq!(job.parent, Some(running));
    assert_eq!(job.key, key());
    assert_eq!(job.state, State::Queued);
    assert_eq!(job.progress, None);
    restored.apply(retry, 1, Event::Start).unwrap();
}
