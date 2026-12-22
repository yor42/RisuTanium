//! The count of folder work that may still change a file in this process: the write
//! command bodies that are running, and the mutating Kotlin calls whose caller has given up
//! waiting but whose worker call may still land. The page reads it (`folder_writes_outstanding`)
//! before it resolves a pending undo entry, because a late truncate must not be judged against
//! a state read before it.
//!
//! The count is an instance. `OUTSTANDING` is the production instance; a test builds its own,
//! so parallel tests never see one another's holds. A `Held` decrements on drop, a panic
//! included (the profile unwinds, `Cargo.toml`).

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock};

use serde_json::{json, Value};

pub(crate) struct Outstanding {
    count: AtomicUsize,
}

/// One unit of outstanding work; it ends when this value is dropped.
pub(crate) struct Held(Arc<Outstanding>);

impl Outstanding {
    pub(crate) fn new() -> Arc<Outstanding> {
        Arc::new(Outstanding { count: AtomicUsize::new(0) })
    }

    pub(crate) fn enter(self: &Arc<Self>) -> Held {
        self.count.fetch_add(1, Ordering::SeqCst);
        Held(Arc::clone(self))
    }

    pub(crate) fn count(&self) -> usize {
        self.count.load(Ordering::SeqCst)
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        self.0.count.fetch_sub(1, Ordering::SeqCst);
    }
}

/// The instance of the running process.
pub(crate) static OUTSTANDING: LazyLock<Arc<Outstanding>> = LazyLock::new(Outstanding::new);

/// The reply of `folder_writes_outstanding`.
pub(crate) fn outstanding_reply(outstanding: &Outstanding) -> Value {
    json!({ "outstanding": outstanding.count() })
}
