//! The per-process record of the write commands (#1269, T6-3a). Tauri's IPC may
//! deliver one message twice when the reply is lost on the custom-protocol path, so
//! a second execution of a committed write would answer a definite `changed`. Every
//! write call carries a token chosen by the page; the record keys its reply by that
//! token and answers a repeat with the first reply without running it again.
//!
//! The lock is never held during I/O or during the body. In-flight entries are never
//! evicted; at most `cap` settled entries are kept, oldest first.

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard};

use serde::Serialize;

use super::{Code, FResult};

/// Settled entries the production record keeps.
pub(crate) const RECORD_MAX: usize = 256;

/// The reply of a call whose outcome the page cannot know: the body panicked, or
/// the entry it waited for was gone. Never one of the wire codes.
pub(crate) const OUTCOME_UNKNOWN: &str = "outcome-unknown";

/// The fingerprint of one call: sha256 of the command name, the decoded arguments
/// and, for a write, the body bytes.
pub(crate) type Fingerprint = [u8; 32];

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub(crate) enum WriteReply {
    Flushed { flushed: bool },
    Removed { removed: bool, flushed: bool },
    /// The file verb returned Ok but the bytes could not be confirmed as written (Android only).
    #[cfg_attr(not(target_os = "android"), allow(dead_code))]
    Written { flushed: bool, verified: bool },
}

/// How a write body fails: with a definite code, or with an outcome the page cannot know
/// (stored as `OUTCOME_UNKNOWN`, never one of the wire codes).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum WriteFail {
    Code(Code),
    #[cfg_attr(not(target_os = "android"), allow(dead_code))]
    Unknown,
}

impl From<Code> for WriteFail {
    fn from(code: Code) -> WriteFail {
        WriteFail::Code(code)
    }
}

type Reply = Result<WriteReply, String>;

enum Entry {
    InFlight { fp: Fingerprint },
    Settled { fp: Fingerprint, reply: Reply },
}

#[derive(Default)]
struct RecordState {
    map: HashMap<String, Entry>,
    /// The settled tokens, oldest first.
    order: VecDeque<String>,
}

pub(crate) struct WriteRecord {
    state: Mutex<RecordState>,
    settled: Condvar,
    cap: usize,
}

/// The one record of the process.
pub(crate) static WRITE_RECORD: LazyLock<Arc<WriteRecord>> =
    LazyLock::new(|| Arc::new(WriteRecord::with_capacity(RECORD_MAX)));

/// Settles the entry as `outcome-unknown` when the body unwinds, so a waiter never
/// hangs and a later repeat answers without running.
struct UnwindGuard<'a> {
    record: &'a WriteRecord,
    token: &'a str,
    fp: Fingerprint,
    armed: bool,
}

impl Drop for UnwindGuard<'_> {
    fn drop(&mut self) {
        if self.armed {
            self.record.finish(self.token, self.fp, Err(OUTCOME_UNKNOWN.to_owned()));
        }
    }
}

impl WriteRecord {
    pub(crate) fn with_capacity(cap: usize) -> WriteRecord {
        WriteRecord { state: Mutex::new(RecordState::default()), settled: Condvar::new(), cap }
    }

    /// The state stays consistent at every unlock, so a poisoned lock is recovered.
    fn lock(&self) -> MutexGuard<'_, RecordState> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Settled entries held now.
    #[cfg(test)]
    pub(crate) fn settled_len(&self) -> usize {
        self.lock().order.len()
    }

    /// Entries of any state held now.
    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.lock().map.len()
    }

    fn finish(&self, token: &str, fp: Fingerprint, reply: Reply) {
        {
            let mut state = self.lock();
            state.map.insert(token.to_owned(), Entry::Settled { fp, reply });
            state.order.push_back(token.to_owned());
            while state.order.len() > self.cap {
                if let Some(oldest) = state.order.pop_front() {
                    state.map.remove(&oldest);
                }
            }
        }
        self.settled.notify_all();
    }

    /// Runs `body` once per token. A settled entry with the same fingerprint answers
    /// its reply; an in-flight one is waited for; a different fingerprint is
    /// `invalid` with no run and no change. A waiter that finds its entry gone
    /// answers `outcome-unknown` and never claims the token.
    #[cfg_attr(not(test), allow(dead_code))]
    pub(crate) fn settle(&self, token: &str, fp: Fingerprint, body: impl FnOnce() -> FResult<WriteReply>) -> Reply {
        self.settle_with(token, fp, body)
    }

    /// `settle` for a body that may also fail with an unknown outcome.
    pub(crate) fn settle_with<E: Into<WriteFail>>(
        &self,
        token: &str,
        fp: Fingerprint,
        body: impl FnOnce() -> Result<WriteReply, E>,
    ) -> Reply {
        {
            let mut state = self.lock();
            match state.map.get(token) {
                Some(Entry::Settled { fp: have, reply }) => {
                    return if *have == fp { reply.clone() } else { Err(super::Code::Invalid.as_str().to_owned()) };
                }
                Some(Entry::InFlight { fp: have }) => {
                    if *have != fp {
                        return Err(super::Code::Invalid.as_str().to_owned());
                    }
                    loop {
                        state = self.settled.wait(state).unwrap_or_else(|poisoned| poisoned.into_inner());
                        match state.map.get(token) {
                            Some(Entry::Settled { reply, .. }) => return reply.clone(),
                            Some(Entry::InFlight { .. }) => continue,
                            None => return Err(OUTCOME_UNKNOWN.to_owned()),
                        }
                    }
                }
                None => {
                    state.map.insert(token.to_owned(), Entry::InFlight { fp });
                }
            }
        }
        let mut guard = UnwindGuard { record: self, token, fp, armed: true };
        let reply: Reply = body().map_err(|fail| match fail.into() {
            WriteFail::Code(code) => code.as_str().to_owned(),
            WriteFail::Unknown => OUTCOME_UNKNOWN.to_owned(),
        });
        guard.armed = false;
        self.finish(token, fp, reply.clone());
        reply
    }
}
