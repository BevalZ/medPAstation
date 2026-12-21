//! In-memory job history for a single application instance.
#![forbid(unsafe_code)]

use clinical_core::Source;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct JobKey {
    pub workspace: String,
    pub operation: String,
    pub source: Source,
    pub options_fingerprint: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct JobId(usize);

impl JobId {
    /// Stable, one-based position in this queue's append-only history.
    pub fn number(self) -> usize {
        self.0 + 1
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Queued,
    Running,
    Succeeded,
    Failed,
    Cancelled,
    Interrupted,
}

#[derive(Clone, Debug)]
pub struct Job {
    pub id: JobId,
    pub key: JobKey,
    pub parent: Option<JobId>,
    pub state: State,
    pub progress: Option<(u64, u64)>,
    pub last_seq: u64,
}

#[derive(Debug)]
pub enum Event {
    Start,
    Progress { done: u64, total: u64 },
    Complete,
    Fail,
    Cancel,
}

#[derive(Debug, PartialEq, Eq)]
pub enum JobError {
    UnknownJob,
    OutOfOrder,
    InvalidTransition,
    InvalidProgress,
    AlreadyActive,
}

pub struct Snapshot(Vec<Job>);

#[derive(Clone, Default)]
pub struct JobQueue {
    // Append-only history keeps IDs stable across snapshot restoration.
    jobs: Vec<Job>,
}

impl JobQueue {
    pub fn history(&self) -> &[Job] {
        &self.jobs
    }

    pub fn get(&self, id: JobId) -> Option<&Job> {
        self.jobs.get(id.0)
    }

    fn active(&self, key: &JobKey) -> Option<JobId> {
        self.jobs.iter()
            .find(|job| matches!(job.state, State::Queued | State::Running) && &job.key == key)
            .map(|job| job.id)
    }

    fn insert(&mut self, key: JobKey, parent: Option<JobId>) -> JobId {
        let id = JobId(self.jobs.len());
        self.jobs.push(Job {
            id,
            key,
            parent,
            state: State::Queued,
            progress: None,
            last_seq: 0,
        });
        id
    }

    pub fn enqueue(&mut self, key: JobKey) -> JobId {
        self.active(&key).unwrap_or_else(|| self.insert(key, None))
    }

    pub fn retry(&mut self, parent: JobId) -> Result<JobId, JobError> {
        let job = self.get(parent).ok_or(JobError::UnknownJob)?;
        if !matches!(job.state, State::Failed | State::Cancelled | State::Interrupted) {
            return Err(JobError::InvalidTransition);
        }
        if self.active(&job.key).is_some() {
            return Err(JobError::AlreadyActive);
        }
        Ok(self.insert(job.key.clone(), Some(parent)))
    }

    pub fn apply(&mut self, id: JobId, seq: u64, event: Event) -> Result<(), JobError> {
        let job = self.jobs.get_mut(id.0).ok_or(JobError::UnknownJob)?;
        if seq <= job.last_seq {
            return Err(JobError::OutOfOrder);
        }
        job.state = match (job.state, event) {
            (State::Queued, Event::Start) => State::Running,
            (State::Queued | State::Running, Event::Cancel) => State::Cancelled,
            (State::Running, Event::Progress { done, total }) => {
                if total == 0 || done > total {
                    return Err(JobError::InvalidProgress);
                }
                job.progress = Some((done, total));
                State::Running
            }
            (State::Running, Event::Complete) => State::Succeeded,
            (State::Running, Event::Fail) => State::Failed,
            _ => return Err(JobError::InvalidTransition),
        };
        job.last_seq = seq;
        Ok(())
    }

    pub fn snapshot(&self) -> Snapshot {
        Snapshot(self.jobs.clone())
    }

    pub fn restore(snapshot: Snapshot) -> Self {
        let mut jobs = snapshot.0;
        for job in &mut jobs {
            if job.state == State::Running {
                job.state = State::Interrupted;
            }
        }
        Self { jobs }
    }
}
