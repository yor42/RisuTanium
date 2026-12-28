package io.github.yor42.risutanium

// The E1 sender: one provider request per attempt, up to three, recorded in the outbox. Plain Kotlin with
// no android imports; the platform supplies the vault, the transport and the notifier.
//
// Order inside send: prepare (POST, https, sendable headers), the first poll and gate(1), one total
// fail-closed unwrap, placement, then attempts 1..3. An attempt is gate(n) (n > 1), its record key, the
// ticket (outbox.open), the transport call, the end decision, the end write and a single-key classify. The
// outcome comes only from SchedVerdict.of on that listing (INV-3). A RETRY verdict (V2, V4) is retried at
// most twice, after 20 s and 60 s, polled once a second.
//
// Stopping: SchedStop records the first cause (ABORT, MARK, BOUND) and the watchdog asks the current call
// to abort. A stopped run settles failed with the cause's reason, except that a V1 record settles done
// with no notice and a final verdict recorded before any cause keeps its own reason. Nothing waits for
// abort() to return.
//
// Confinement (INV-5): the plaintext key lives only in this function's locals and in the transport request.
// Every reason is a fixed text; no URL, header, body or exception text is written anywhere.

const val SCHED_LOG_NOTICE = "sched-notice"
const val SCHED_BOUND_EXPEDITED_MS = 150_000L
const val SCHED_BOUND_JOB_MS = 9L * 60_000L
const val SCHED_READ_BACKSTOP_MS = 15_000L
const val SCHED_RETRY_FIT_MS = 30_000L
const val SCHED_MAX_ATTEMPTS = 3

private val RETRY_WAITS_MS = longArrayOf(20_000L, 60_000L)
private val RESERVED_HEADERS = setOf("connection", "accept-encoding", "content-length", "transfer-encoding", "host")

// The one rule for a stored request header, the native twin of the page's headersAreSendable. A name must be an
// RFC 7230 token (ASCII letters, digits and !#$%&'*+.^_`|~-; an empty name is not one) and not reserved. A value
// must hold no C0 control character and no DEL; characters from 0x80 up are not refused here, as on the page.
internal object SchedHeaderRules {
  private const val TOKEN_PUNCTUATION = "!#$%&'*+.^_`|~-"
  val reserved: Set<String> get() = RESERVED_HEADERS

  fun isSendable(name: String, value: String): Boolean {
    if (name.isEmpty() || !name.all { it.code < 0x80 && (it.isLetterOrDigit() || TOKEN_PUNCTUATION.indexOf(it) >= 0) }) return false
    if (name.lowercase() in RESERVED_HEADERS) return false
    return value.none { it.code < 0x20 || it.code == 0x7f }
  }
}

// Unwraps the stored key envelope. Resolved at send time, never when the graph is built.
fun interface SchedVault {
  fun unwrap(envelope: String): VaultResult
}

class SchedSender(
  private val state: SchedState,
  private val outbox: SchedOutbox,
  private val vault: () -> SchedVault,
  private val visible: () -> Boolean,
  private val transport: SchedTransport,
  private val notice: SchedNotice,
  private val clock: () -> Long = { state.clock.now() },
  private val sleeper: (Long) -> Unit = { Thread.sleep(it) },
  private val pollMs: Long = SCHED_STOP_POLL_MS,
  private val log: (String) -> Unit = {}
) : RunSender {

  private class Prepared(
    val url: String,
    val headers: List<Pair<String, String>>,
    val body: String,
    val envelope: String,
    val kind: String,
    val name: String,
    val tokens: Long
  )

  override fun send(context: RunContext): SendOutcome {
    val started = clock()
    // The platform's bound always applies, also with the user's limit off, so a hung request cannot keep the
    // job. The minutes are cut to the bound before the product, which a very large value would overflow.
    val platformMs = if (context.expedited) SCHED_BOUND_EXPEDITED_MS else SCHED_BOUND_JOB_MS
    val minutes = context.caps.minutes
    val boundMs = if (minutes == 0L || minutes > SCHED_BOUND_JOB_MS / 60_000L) platformMs else minOf(minutes * 60_000L, platformMs)
    val deadline = started + boundMs
    val stop = SchedStop(
      { context.abort.get() },
      { state.claims.cancelCause(context.claimKey, context.owner) != null },
      { clock() >= deadline }
    )
    val watchdog = SchedWatchdog(stop, pollMs, log)
    watchdog.start()
    try {
      return run(context, stop, watchdog, deadline)
    } finally {
      watchdog.end()
    }
  }

  private fun failed(reason: String, used: Long = 0L) = SendOutcome(SCHED_STATE_FAILED, reason, used)

  private fun stopped(stop: SchedStop, used: Long) =
    SendOutcome(SCHED_STATE_FAILED, stop.cause()?.reason ?: SCHED_REASON_STOPPED, used)

  private fun prepare(context: RunContext): Prepared? {
    val raw = context.entry.raw
    val request = raw.obj("request") ?: return null
    if (request.str("method") != "POST") return null
    val headersObj = request["headers"] as? JsonObj ?: return null
    val headers = ArrayList<Pair<String, String>>()
    for ((name, value) in headersObj.members) {
      val text = (value as? JsonStr)?.value ?: return null
      if (!SchedHeaderRules.isSendable(name, text)) return null
      headers.add(name to text)
    }
    val body = (request["body"] as? JsonStr)?.value ?: return null
    val url = request.str("url") ?: return null
    val credential = raw.obj("credential") ?: return null
    val placement = credential.obj("placement") ?: return null
    val envelope = credential.str("envelope") ?: return null
    val kind = placement.str("kind") ?: return null
    val name = placement.str("name") ?: return null
    val prompt = raw.num("promptTokensEstimate")?.toFiniteDoubleOrNull() ?: 0.0
    val max = raw.num("maxTokens")?.toFiniteDoubleOrNull() ?: 0.0
    val tokens = Math.max(0.0, Math.floor(prompt + max)).toLong()
    return Prepared(url, headers, body, envelope, kind, name, tokens)
  }

  private fun isHttps(url: String): Boolean = url.length > 8 && url.regionMatches(0, "https://", 0, 8, ignoreCase = true)

  private fun run(context: RunContext, stop: SchedStop, watchdog: SchedWatchdog, deadline: Long): SendOutcome {
    // 1. Prepare.
    val prepared = prepare(context) ?: return failed("prepare (request)")
    if (!isHttps(prepared.url)) return failed("prepare (scheme)")

    // 2. Gate 1, after a poll.
    if (stop.poll() != null) return stopped(stop, 0)
    val first = context.gate(1, 0)
    if (!first.ok) {
      val code = first.code ?: SCHED_CODE_IO
      return if (code == SCHED_CODE_CANCELLED) stopped(stop, 0) else failed("gate ($code)")
    }

    // 3. Unwrap once, total and fail-closed.
    val unwrapped = try {
      vault().unwrap(prepared.envelope)
    } catch (e: Exception) {
      VaultResult.Error(VaultErrorCode.OTHER)
    }
    val key = when (unwrapped) {
      is VaultResult.Value -> unwrapped.text
      is VaultResult.Error -> return failed(
        when (unwrapped.code) {
          VaultErrorCode.INVALIDATED -> "key (invalidated)"
          VaultErrorCode.UNREADABLE -> "key (unreadable)"
          else -> "key (other)"
        }
      )
      else -> return failed("key (other)")
    }

    // 4. Place.
    val placed = when (val p = SchedPlacement.place(prepared.kind, prepared.name, prepared.url, prepared.headers, prepared.body, key)) {
      is Placement.Placed -> p.request
      is Placement.Mismatch -> return failed("prepare (placement)")
    }
    val bodyBytes = placed.body.toByteArray(Charsets.UTF_8)
    val installId = state.withStoreLock { (state.store.installState() as? InstallState.Ready)?.id } ?: ""

    // 5. Attempts.
    var carried = 0L
    var attempt = 1
    while (true) {
      if (attempt > 1) {
        if (stop.poll() != null) return stopped(stop, carried)
        val gate = context.gate(attempt.toLong(), carried)
        if (!gate.ok) {
          val code = gate.code ?: SCHED_CODE_IO
          return when (code) {
            SCHED_CODE_CANCELLED -> stopped(stop, carried)
            SCHED_CODE_CAP_TOKENS -> failed("gate ($code)", 0)
            else -> failed("gate ($code)", carried)
          }
        }
      }
      if (stop.poll() != null) return stopped(stop, 0)
      val recordKey = SchedRecordKey.of(context.id, context.slot, context.slotAt, attempt.toLong())
      val record = when (val opened = outbox.open(recordKey, blobOf(context, attempt, installId))) {
        is OutboxOpen.Opened -> opened.record
        is OutboxOpen.Refused -> return failed("record (${opened.code})")
      }
      var result: TransportResult? = null
      var causeAtEnd: StopCause? = null
      try {
        val ran: TransportResult = try {
          val sink = record.openBody().asBodySink()
          val timeout = Math.min(Int.MAX_VALUE.toLong(), Math.max(1_000L, deadline - clock() + SCHED_READ_BACKSTOP_MS)).toInt()
          val call = transport.open(TransportRequest(placed.url, placed.headers, bodyBytes, timeout), sink, stop)
          watchdog.hold(call)
          try {
            call.run()
          } finally {
            watchdog.hold(null)
          }
        } catch (e: Throwable) {
          TransportResult.NoHead("io")
        }
        result = ran
        causeAtEnd = stop.poll()
        val end = SchedAttemptEnd.of(ran, causeAtEnd != null)
        record.writeEnd(OutboxEnd(end.outcome, end.status, end.detail, end.error, if (visible()) "visible" else "hidden"))
      } finally {
        record.close()
      }
      val cost = SchedAttemptEnd.cost(result, prepared.tokens)
      val lookup: OutboxLookup = try {
        outbox.classify(recordKey)
      } catch (e: Exception) {
        OutboxLookup.IoFailure
      }
      val listing = (lookup as? OutboxLookup.Found)?.listing
      val verdict = SchedVerdict.of(listing, SCHED_CODE_IO)

      if (verdict.cls == VerdictClass.RETRY && causeAtEnd == null && attempt < SCHED_MAX_ATTEMPTS) {
        val wait = RETRY_WAITS_MS[attempt - 1]
        if (wait + SCHED_RETRY_FIT_MS < deadline - clock()) {
          var left = wait
          while (left > 0) {
            if (stop.poll() != null) return stopped(stop, cost)
            val step = Math.min(1_000L, left)
            sleeper(step)
            left -= step
          }
          if (stop.poll() != null) return stopped(stop, cost)
          carried = cost
          attempt++
          continue
        }
      }
      return settle(context, recordKey, verdict, causeAtEnd, cost, stop)
    }
  }

  // The final outcome. A V1 record settles done whatever the cause; any other verdict settles with the
  // cause that was set when the attempt ended, else with its own reason.
  private fun settle(
    context: RunContext,
    recordKey: String,
    verdict: AttemptVerdict,
    causeAtEnd: StopCause?,
    cost: Long,
    stop: SchedStop
  ): SendOutcome {
    if (verdict.cls == VerdictClass.SUCCESS) {
      postNotice(context, recordKey, stop)
      return SendOutcome(SCHED_STATE_DONE, verdict.reason, cost)
    }
    if (causeAtEnd != null) return SendOutcome(SCHED_STATE_FAILED, causeAtEnd.reason, cost)
    return SendOutcome(SCHED_STATE_FAILED, verdict.reason, cost)
  }

  private fun postNotice(context: RunContext, recordKey: String, stop: SchedStop) {
    try {
      val stopSet = stop.poll() != null
      if (SchedNoticePolicy.shouldPost(true, stopSet, visible(), notice.allowed())) {
        val text = context.entry.raw.obj("notice")
        val title = text?.str("title")
        val publicTitle = text?.str("publicTitle")
        if (title != null && publicTitle != null) notice.post(recordKey, title, publicTitle)
      }
    } catch (e: Throwable) {
      log(SCHED_LOG_NOTICE)
    }
  }

  // The ticket blob (A-1). It never holds the key, the URL or the headers.
  private fun blobOf(context: RunContext, attempt: Int, installId: String): String {
    val raw = context.entry.raw
    val request = raw.obj("request")
    val o = JsonObj()
    o["v"] = JsonNum.of(1)
    o["kind"] = JsonStr("sched")
    o["id"] = JsonStr(context.id)
    o["slot"] = JsonStr(context.slot)
    o["slotAt"] = JsonNum.of(context.slotAt)
    o["attempt"] = JsonNum.of(attempt.toLong())
    val arm = JsonObj()
    arm["hash"] = JsonStr(context.entry.arm.hash)
    arm["at"] = JsonNum.of(context.entry.arm.at)
    o["arm"] = arm
    o["stamp"] = raw["stamp"] ?: JsonNull
    o["installId"] = JsonStr(installId)
    o["conversationId"] = raw["conversationId"] ?: JsonNull
    o["preset"] = raw["preset"] ?: JsonNull
    o["startedAt"] = JsonNum.of(context.startedAt)
    o["text"] = raw["text"] ?: JsonNull
    o["format"] = request?.get("format") ?: JsonNull
    o["readRule"] = request?.get("readRule") ?: JsonNull
    return SchedJson.stringify(o)
  }
}
