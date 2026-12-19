package io.github.yor42.risutanium

// The hidden-run "reply ready" notice decision (MC-13650, MC-13656, MC-13657). Plain Kotlin with no android
// imports; the platform notifier implements SchedNotice.
//
// One notice at most per run: the attempt verdict is V1, no stop cause is set, the page is hidden, and the
// platform allows it (notifications enabled, channel importance not NONE). It carries the public title
// only, is not tied to the reply opt-in, and no other notice exists. A failed post never changes the
// outcome of the run.

interface SchedNotice {
  // Notifications are enabled and the channel's importance is not NONE.
  fun allowed(): Boolean

  // Posts the notice for one record. `title` and `publicTitle` come from the entry's notice object.
  fun post(recordKey: String, title: String, publicTitle: String)
}

object SchedNoticePolicy {
  fun shouldPost(isV1: Boolean, stopSet: Boolean, visible: Boolean, allowed: Boolean): Boolean =
    isV1 && !stopSet && !visible && allowed
}
