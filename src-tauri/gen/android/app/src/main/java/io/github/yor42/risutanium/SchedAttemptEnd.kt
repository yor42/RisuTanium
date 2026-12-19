package io.github.yor42.risutanium

// The attempt-end decision and the token cost of an attempt. Pure, with no android imports. The vectors are
// attempt-end-vectors.json and token-carry-vectors.json.
//
// SchedAttemptEnd.of(result, stopSet) maps every TransportResult value to exactly one end record, by the
// result's own variant and framing, never by a bare -1 or an exception alone:
//   E1 NotConnected           failed transport, no status (V4)            | stopped
//   E2 NoHead                 failed, no detail (V7)                      | stopped
//   E3 SelfStopped (any)      stopped in both columns (the no-cause cell is unreachable)
//   E4 MINUS_ONE, LENGTH(n), bytes == n   done                            | done
//   E5 MINUS_ONE, LENGTH(n), bytes != n   failed transport `short` (V5)   | stopped
//   E6 MINUS_ONE, CHUNKED     done                                        | done
//   E7 MINUS_ONE, CLOSE       done                                        | stopped
//   E8 ERROR                  failed transport, status kept (V5)          | stopped
//   E9 CAP                    failed body-too-large (V6)                  | stopped
//   E10 STORE_FAIL            failed body-not-stored (V6)                 | stopped
// A complete body under a cause is done (INV-7d); a bare -1 counts as complete only for CLOSE framing and
// only without a cause.

class AttemptEnd(val outcome: String, val status: Int?, val detail: String?, val error: String?)

object SchedAttemptEnd {
  private fun stopped() = AttemptEnd("stopped", null, null, null)

  fun of(result: TransportResult, stopSet: Boolean): AttemptEnd = when (result) {
    is TransportResult.NotConnected ->
      if (stopSet) stopped() else AttemptEnd("failed", null, "transport", result.code)
    is TransportResult.NoHead ->
      if (stopSet) stopped() else AttemptEnd("failed", null, null, result.code)
    is TransportResult.SelfStopped -> stopped()
    is TransportResult.Body -> body(result, stopSet)
  }

  private fun body(result: TransportResult.Body, stopSet: Boolean): AttemptEnd = when (result.end) {
    BodyEnd.MINUS_ONE -> when (val framing = result.framing) {
      is Framing.Length ->
        if (result.bytes == framing.n) done(result)
        else if (stopSet) stopped() else AttemptEnd("failed", result.status, "transport", "short")
      is Framing.Chunked -> done(result)
      is Framing.Close -> if (stopSet) stopped() else done(result)
    }
    BodyEnd.ERROR ->
      if (stopSet) stopped() else AttemptEnd("failed", result.status, "transport", result.code ?: "io")
    BodyEnd.CAP ->
      if (stopSet) stopped() else AttemptEnd("failed", result.status, "body-too-large", null)
    BodyEnd.STORE_FAIL ->
      if (stopSet) stopped() else AttemptEnd("failed", result.status, "body-not-stored", null)
  }

  private fun done(result: TransportResult.Body) = AttemptEnd("done", result.status, null, null)

  // An attempt costs 0 when it never reached the transport (null), or its result is NotConnected or
  // SelfStopped at BEFORE_CONNECT or BEFORE_WRITE; every other result costs `tokens` (promptTokensEstimate
  // plus maxTokens). The cost comes from the result variant alone.
  fun cost(result: TransportResult?, tokens: Long): Long = when (result) {
    null -> 0L
    is TransportResult.NotConnected -> 0L
    is TransportResult.SelfStopped ->
      if (result.point == StopPoint.BEFORE_CONNECT || result.point == StopPoint.BEFORE_WRITE) 0L else tokens
    is TransportResult.NoHead, is TransportResult.Body -> tokens
  }
}
