package io.github.yor42.risutanium

// The attempt verdict (V1 to V12) and the abandoned-claim resolver (W2). Plain Kotlin with no android
// imports.
//
// SchedVerdict.of is a pure, total function of the outbox listing: state, outcome, status and detail
// decide the row, and nothing else (INV-3). The vectors are attempt-verdict-vectors.json, shared with the
// page's TypeScript copy.

enum class VerdictClass { SUCCESS, RETRY, FINAL, INTERRUPTED, HELD }

// `row` is "V1".."V12". `reason` is the settle reason the row implies; a retry row's reason is the one used
// once no retry is left. V8's reason is the default `stopped`: the sender replaces it from the stop cause.
class AttemptVerdict(val row: String, val cls: VerdictClass, val reason: String)

object SchedVerdict {
  private val RETRY_STATUSES = setOf(429, 503, 529)

  fun of(listing: OutboxListing?, reason: String?): AttemptVerdict =
    of(listing?.state, listing?.outcome, listing?.status, listing?.detail, reason)

  // state null: there is no listing (V12); reason is the refusal code, or null for a prepare failure.
  fun of(state: OutboxState?, outcome: String?, status: Int?, detail: String?, reason: String?): AttemptVerdict {
    if (state == null) {
      return AttemptVerdict("V12", VerdictClass.FINAL, if (reason == null) "prepare" else "record ($reason)")
    }
    return when (state) {
      OutboxState.LIVE -> AttemptVerdict("V10", VerdictClass.INTERRUPTED, "record (no end)")
      OutboxState.INCOMPLETE, OutboxState.DEAD -> AttemptVerdict("V9", VerdictClass.INTERRUPTED, "record (no end)")
      OutboxState.UNREADABLE -> held()
      OutboxState.TERMINAL -> terminal(outcome, status, detail)
    }
  }

  private fun held() = AttemptVerdict("V11", VerdictClass.HELD, "record (unreadable)")

  private fun terminal(outcome: String?, status: Int?, detail: String?): AttemptVerdict = when (outcome) {
    "done" -> when {
      status != null && status in 200..299 -> AttemptVerdict("V1", VerdictClass.SUCCESS, "done")
      status != null && status in RETRY_STATUSES -> AttemptVerdict("V2", VerdictClass.RETRY, "http $status")
      status != null -> AttemptVerdict("V3", VerdictClass.FINAL, "http $status")
      else -> AttemptVerdict("V3", VerdictClass.FINAL, "http")
    }
    "failed" -> when (detail) {
      "transport" ->
        if (status == null) AttemptVerdict("V4", VerdictClass.RETRY, "network")
        else AttemptVerdict("V5", VerdictClass.FINAL, "network")
      "body-too-large" -> AttemptVerdict("V6", VerdictClass.FINAL, "body too large")
      "body-not-stored" -> AttemptVerdict("V6", VerdictClass.FINAL, "body not stored")
      null -> AttemptVerdict("V7", VerdictClass.FINAL, "network")
      else -> held()
    }
    "stopped" -> AttemptVerdict("V8", VerdictClass.FINAL, "stopped")
    else -> held()
  }
}

// The W2 resolver over the outbox: the records of attempts 1..n of a claim. Any V1 is SUCCESS; otherwise a
// live record, an IO failure or an exception is UNKNOWN; otherwise OTHER (an unreadable record is held,
// never deleted). Called without the store lock.
class SchedRecordResolver(private val outbox: SchedOutbox) : RecordVerdictResolver {
  override fun verdict(candidate: SweepCandidate): RecordVerdict {
    var unknown = false
    var attempt = 1L
    while (attempt <= candidate.attempt) {
      val key = SchedRecordKey.of(candidate.id, candidate.slot, candidate.slotAt, attempt)
      val lookup = try {
        outbox.classify(key)
      } catch (e: Exception) {
        OutboxLookup.IoFailure
      }
      when (lookup) {
        is OutboxLookup.Found -> {
          val listing = lookup.listing
          if (listing.state == OutboxState.LIVE) {
            unknown = true
          } else if (SchedVerdict.of(listing, null).cls == VerdictClass.SUCCESS) {
            return RecordVerdict.SUCCESS
          }
        }
        is OutboxLookup.IoFailure -> unknown = true
        is OutboxLookup.Absent, is OutboxLookup.Invalid -> {}
      }
      attempt++
    }
    return if (unknown) RecordVerdict.UNKNOWN else RecordVerdict.OTHER
  }
}
