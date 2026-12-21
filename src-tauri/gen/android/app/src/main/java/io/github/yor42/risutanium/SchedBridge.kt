package io.github.yor42.risutanium

// The channel half of the scheduled-run host: the page's `sched` requests (incarnation, sync, clear,
// registerPage, rearm, busy, the claims operations and the outbox reads). Plain Kotlin with no android
// imports; the activity supplies the process state, the worker and the re-arm entry points.
//
//   - Every request runs on the sched worker, never on the main thread, so the page's calls never wait on a
//     file or on a lock. A reply is handed to `deliver` from the worker; the caller posts it to the main thread.
//   - Every request that carries an id gets exactly one answer: a Throwable on the worker, a missing store, a
//     worker that cannot queue, and a malformed call all answer the fixed code `other`.
//   - `sync` answers the fixed refusal `dormant` and touches no file while no RunSender is registered, so a
//     state without a sender never creates a file under the sched directory (B1). The production bridge
//     relies on the default `syncOpen` (SCHED_SYNC_OPEN, open); a test passes `syncOpen = false` to close it.
//   - The sender never runs on the worker (it has its own job thread), so `sync` and `clear` answer while a
//     sender is blocked (B7).
//   - Replies and logs carry fixed codes only: never an entry's text, a URL, a header or a prompt.
//   - The claims operations (claim, noteAttempt, claimState, settle, recordOutcome, resolveByYou) build the owner here:
//     host `page`, this incarnation and the instance the page registered. An instance that is not the
//     registered one is refused `not-owned`, and a page can name no host or incarnation. Each runs in one
//     store-lock hold with the owner check, so a registration cannot slip between the check and the write.
//     Without an install (no sync ever ran) they refuse or read nothing and create no file.
//   - The outbox operations use the state's one SchedOutbox and never take the store lock; the outbox mutex
//     is never held while the store lock is taken. Reading and consuming are the page's: the job never
//     consumes.

const val SCHED_CODE_DORMANT = "dormant"
const val SCHED_CODE_OTHER = "other"
const val SCHED_LOG_BRIDGE = "sched-bridge"
const val SCHED_LOG_LEGACY = "sched-legacy"

// Compile-time switch for `sync`. It is open: the page side can claim and read back its runs, so an entry may
// reach the store once a RunSender is registered. `sync` still answers `dormant` while none is, and the
// `syncOpen` constructor parameter lets a test close it.
const val SCHED_SYNC_OPEN = true

// The most items one snapshot asks about.
private const val SNAPSHOT_MAX_ITEMS = 256

class SchedBridge(
  private val state: () -> SchedState?,
  private val worker: () -> SchedWorker,
  // Both run on the sched worker.
  private val rearm: (RearmReason) -> Unit,
  private val afterClear: () -> Unit,
  private val log: (String) -> Unit,
  // A test seam that can close sync. The production bridge uses the default.
  private val syncOpen: Boolean = SCHED_SYNC_OPEN
) {
  // Never throws. `deliver` is called once for a request with an id, from the worker (or from this thread when
  // the request cannot be queued); a call without an id never calls it.
  fun run(command: BridgeCommand.SchedCommand, deliver: (String) -> Unit) {
    when (command) {
      is BridgeCommand.SchedIncarnation -> request(command.id, "incarnation", deliver) { SchedResult.Incarnation(it.incarnation) }
      is BridgeCommand.SchedLiveRuns -> request(command.id, "liveRuns", deliver) { liveRuns(it) }
      is BridgeCommand.SchedSync -> request(command.id, "sync", deliver) { sync(it, command.json) }
      is BridgeCommand.SchedClear -> request(command.id, "clear", deliver) { clear(it) }
      is BridgeCommand.SchedRegisterPage -> request(command.id, "registerPage", deliver) { registerPage(it, command.instance) }
      is BridgeCommand.SchedRearmNow -> request(command.id, "rearm", deliver) {
        rearm(RearmReason.PAGE)
        SchedResult.Ok
      }
      is BridgeCommand.SchedBusy -> request(command.id, "busy", deliver) { busy(it, command.json) }
      is BridgeCommand.SchedClaim -> request(command.id, "claim", deliver) { claim(it, command) }
      is BridgeCommand.SchedNoteAttempt -> request(command.id, "noteAttempt", deliver) { noteAttempt(it, command) }
      is BridgeCommand.SchedClaimState -> request(command.id, "claimState", deliver) { claimState(it, command) }
      is BridgeCommand.SchedSettle -> request(command.id, "settle", deliver) { settle(it, command) }
      is BridgeCommand.SchedRecordOutcome -> request(command.id, "recordOutcome", deliver) { recordOutcome(it, command) }
      is BridgeCommand.SchedResolveByYou -> request(command.id, "resolveByYou", deliver) { resolveByYou(it, command) }
      is BridgeCommand.SchedSnapshot -> request(command.id, "snapshot", deliver) { snapshot(it, command.json) }
      is BridgeCommand.SchedListOutcomes -> request(command.id, "listOutcomes", deliver) { listOutcomes(it) }
      is BridgeCommand.SchedAck -> request(command.id, "ack", deliver) { ack(it, command.json) }
      is BridgeCommand.SchedResolveAbandoned -> request(command.id, "resolveAbandoned", deliver) { resolveAbandoned(it) }
      is BridgeCommand.SchedOutboxList -> request(command.id, "outboxList", deliver) { outboxList(it, command) }
      is BridgeCommand.SchedOutboxRead -> request(command.id, "outboxRead", deliver) { outboxRead(it, command) }
      is BridgeCommand.SchedOutboxConsume -> request(command.id, "outboxConsume", deliver) { outboxConsume(it, command.key) }
      is BridgeCommand.SchedMalformed -> answer(command.id, command.method, SchedResult.Error(SCHED_CODE_OTHER), deliver)
    }
  }

  private fun request(id: Int?, method: String, deliver: (String) -> Unit, body: (SchedState) -> SchedResult) {
    val task = {
      val result = try {
        val current = state()
        if (current == null) SchedResult.Error(SCHED_CODE_OTHER) else body(current)
      } catch (e: Throwable) {
        log(SCHED_LOG_BRIDGE)
        SchedResult.Error(SCHED_CODE_OTHER)
      }
      if (id != null) answer(id, method, result, deliver)
    }
    val queued = try {
      worker().post(task)
    } catch (e: Throwable) {
      false
    }
    if (!queued) {
      log(SCHED_LOG_BRIDGE)
      if (id != null) answer(id, method, SchedResult.Error(SCHED_CODE_OTHER), deliver)
    }
  }

  private fun answer(id: Int, method: String, result: SchedResult, deliver: (String) -> Unit) {
    try {
      deliver(encodeSchedReply(id, method, result))
    } catch (e: Throwable) {
      log(SCHED_LOG_BRIDGE)
    }
  }

  // The distinct schedule ids of the live claims, read from the in-memory live set under the store lock. A claim
  // key is `<id>|<slotKey>|<slotAt>` and an id never contains `|`. Creates no file and needs no install.
  private fun liveRuns(current: SchedState): SchedResult {
    val ids = current.claims.liveKeys().map { it.substringBefore('|') }.distinct().sorted()
    return SchedResult.Fields("\"ids\":" + ids.joinToString(",", "[", "]") { jsonString(it) })
  }

  private fun sync(current: SchedState, json: String): SchedResult {
    if (current.runSender == null || !syncOpen) return SchedResult.Error(SCHED_CODE_DORMANT)
    return when (val result = current.due.sync(json)) {
      is SyncResult.Refused -> SchedResult.Error(result.code, result.id)
      is SyncResult.Ok -> {
        containedRearm(RearmReason.SYNC)
        SchedResult.Gen(result.gen)
      }
    }
  }

  // The native due copy is cleared first; the live runs are then aborted and the alarm and pending job
  // dropped, whether or not the clear fully succeeded (page arms are already cleared).
  private fun clear(current: SchedState): SchedResult {
    val cleared = current.due.clear()
    try {
      afterClear()
    } catch (e: Throwable) {
      log(SCHED_LOG_BRIDGE)
    }
    return if (cleared == ClearResult.OK) SchedResult.Ok else SchedResult.Error(SCHED_CODE_IO)
  }

  private fun registerPage(current: SchedState, instance: String): SchedResult {
    current.registerPageInstance(instance)
    containedRearm(RearmReason.PAGE)
    return SchedResult.Ok
  }

  // The page's whole busy set replaces the previous one. A text that is not a JSON array of strings changes
  // nothing and answers `other`.
  private fun busy(current: SchedState, json: String): SchedResult {
    val ids = (SchedJson.parseText(json) as? JsonArr)?.items?.map { (it as? JsonStr)?.value ?: return SchedResult.Error(SCHED_CODE_OTHER) }
      ?: return SchedResult.Error(SCHED_CODE_OTHER)
    current.withStoreLock {
      current.busy.clear()
      current.busy.addAll(ids)
    }
    return SchedResult.Ok
  }

  private fun notOwned(): SchedResult = SchedResult.Error(SCHED_CODE_NOT_OWNED)

  private fun gateReply(result: GateResult): SchedResult =
    if (result.ok) SchedResult.Ok else SchedResult.Error(result.code ?: SCHED_CODE_OTHER, null, result.cause)

  private fun claim(current: SchedState, c: BridgeCommand.SchedClaim): SchedResult = current.withStoreLock {
    val owner = current.claims.pageOwner(c.instance) ?: return@withStoreLock notOwned()
    when (val result = current.claims.claim(owner, c.entryId, c.slot, c.slotAt, c.rev, c.armHash, current.clock.now())) {
      is ClaimResult.Granted -> SchedResult.Fields("\"claimKey\":${jsonString(result.claimKey)},\"recordKey\":${jsonString(result.recordKey)}")
      is ClaimResult.Refused -> SchedResult.Error(result.code)
    }
  }

  private fun noteAttempt(current: SchedState, c: BridgeCommand.SchedNoteAttempt): SchedResult = current.withStoreLock {
    val owner = current.claims.pageOwner(c.instance) ?: return@withStoreLock notOwned()
    gateReply(current.claims.noteAttempt(c.claimKey, owner, c.n, c.tokens))
  }

  // Advisory: the page polls it, and every decision is made again inside settle.
  private fun claimState(current: SchedState, c: BridgeCommand.SchedClaimState): SchedResult = current.withStoreLock {
    val owner = current.claims.pageOwner(c.instance)
    if (owner == null) return@withStoreLock SchedResult.Fields("\"owned\":false,\"state\":null,\"cancel\":null")
    when (val read = current.claims.claimState(c.claimKey, owner)) {
      is ClaimStateRead.Refused -> SchedResult.Error(read.code)
      is ClaimStateRead.Ok ->
        SchedResult.Fields("\"owned\":${read.owned},\"state\":${jsonOrNull(read.state)},\"cancel\":${jsonOrNull(read.cancel)}")
    }
  }

  private fun settle(current: SchedState, c: BridgeCommand.SchedSettle): SchedResult = current.withStoreLock {
    val owner = current.claims.pageOwner(c.instance) ?: return@withStoreLock notOwned()
    gateReply(current.claims.settle(c.claimKey, owner, c.state, c.reason, c.tokens))
  }

  private fun recordOutcome(current: SchedState, c: BridgeCommand.SchedRecordOutcome): SchedResult = current.withStoreLock {
    val owner = current.claims.pageOwner(c.instance) ?: return@withStoreLock notOwned()
    gateReply(current.claims.recordOutcome(owner, c.entryId, c.slot, c.slotAt, c.state, c.reason, current.clock.now()))
  }

  // Run now's marker: the registered page instance only (not-owned otherwise), then one claims op in the same
  // store-lock hold. Answers `already` for a row done by you before, or the op's refusal code.
  private fun resolveByYou(current: SchedState, c: BridgeCommand.SchedResolveByYou): SchedResult = current.withStoreLock {
    current.claims.pageOwner(c.instance) ?: return@withStoreLock notOwned()
    when (val result = current.claims.resolveByYou(c.entryId, c.slot, c.slotAt, c.state, c.reason, current.clock.now())) {
      is ResolveByYouResult.Resolved -> SchedResult.Fields("\"already\":false")
      is ResolveByYouResult.Already -> SchedResult.Fields("\"already\":true")
      is ResolveByYouResult.Refused -> SchedResult.Error(result.code)
    }
  }

  // The asked items are a JSON array of {id, armHash}; a text that is not one answers `other`.
  private fun snapshot(current: SchedState, json: String): SchedResult {
    val array = SchedJson.parseText(json) as? JsonArr ?: return SchedResult.Error(SCHED_CODE_OTHER)
    if (array.items.size > SNAPSHOT_MAX_ITEMS) return SchedResult.Error(SCHED_CODE_OTHER)
    val items = ArrayList<SnapshotItem>()
    for (raw in array.items) {
      val item = raw as? JsonObj ?: return SchedResult.Error(SCHED_CODE_OTHER)
      val id = item.str("id")?.takeIf { SchedDue.isValidId(it) } ?: return SchedResult.Error(SCHED_CODE_OTHER)
      val hash = when (val value = item["armHash"]) {
        null, is JsonNull -> null
        is JsonStr -> value.value
        else -> return SchedResult.Error(SCHED_CODE_OTHER)
      }
      items.add(SnapshotItem(id, hash))
    }
    return when (val read = current.claims.snapshot(items)) {
      is SnapshotRead.Refused -> SchedResult.Error(read.code)
      is SnapshotRead.Ok -> {
        val caps = read.caps
        val capsJson = "{\"replyTokens\":${caps.replyTokens},\"minutes\":${caps.minutes},\"runsPerDay\":${caps.runsPerDay}," +
          "\"tokensPerDay\":${caps.tokensPerDay},\"maxSchedules\":${caps.maxSchedules}}"
        SchedResult.Fields("\"switchOn\":${read.switchOn},\"caps\":$capsJson,\"views\":" + read.views.joinToString(",", "[", "]") { viewJson(it) })
      }
    }
  }

  private fun viewJson(view: SnapshotView): String {
    val arm = if (view.armAt != null) "{\"at\":${view.armAt}}" else "null"
    val entry = when {
      view.opaque -> "\"opaque\""
      view.entry == null -> "null"
      else -> entryJson(view.entry)
    }
    return "{\"id\":${jsonString(view.id)},\"arm\":$arm,\"entry\":$entry}"
  }

  private fun entryJson(entry: SnapshotEntry): String {
    val reason = if (entry.reason != null) ",\"reason\":${jsonString(entry.reason)}" else ""
    val owner = entry.owner
    val ownerJson = if (owner == null) {
      "null"
    } else {
      "{\"host\":${jsonString(owner.host)},\"incarnation\":${jsonString(owner.incarnation)},\"instance\":${jsonString(owner.instance)}}"
    }
    val attempts = if (entry.attempts != null) ",\"attempts\":${entry.attempts}" else ""
    return "{\"slot\":${jsonString(entry.slot)},\"slotAt\":${entry.slotAt},\"state\":${jsonString(entry.state)}$reason," +
      "\"at\":${entry.at},\"owner\":$ownerJson$attempts}"
  }

  private fun outcomesReply(rows: List<SchedOutcome>): SchedResult = SchedResult.Fields(
    "\"rows\":" + rows.joinToString(",", "[", "]") { row ->
      val reason = if (row.reason != null) ",\"reason\":${jsonString(row.reason)}" else ""
      "{\"claimKey\":${jsonString(row.claimKey)},\"id\":${jsonString(row.id)},\"slot\":${jsonString(row.slot)}," +
        "\"slotAt\":${row.slotAt},\"state\":${jsonString(row.state)}$reason,\"at\":${row.at}}"
    }
  )

  private fun listOutcomes(current: SchedState): SchedResult = outcomesReply(current.claims.listOutcomes())

  private fun ack(current: SchedState, json: String): SchedResult {
    val keys = (SchedJson.parseText(json) as? JsonArr)?.items?.map { (it as? JsonStr)?.value ?: return SchedResult.Error(SCHED_CODE_OTHER) }
      ?: return SchedResult.Error(SCHED_CODE_OTHER)
    return if (current.claims.ackOutcomes(keys) == AckResult.OK) SchedResult.Ok else SchedResult.Error(SCHED_CODE_IO)
  }

  // A sweep with the registered resolver, then the unreported terminal rows. The sweep is called without
  // the store lock, as it requires.
  private fun resolveAbandoned(current: SchedState): SchedResult {
    if (current.claims.sweep(current.clock.now()).io) return SchedResult.Error(SCHED_CODE_IO)
    return outcomesReply(current.claims.listOutcomes())
  }

  // One page of the outbox: records in key order after the cursor, at most `limit`, and the
  // key to continue from or null at the end. An absent outbox lists nothing and creates nothing. A record's
  // `error` and `visibility` are never listed, and `problem` is a fixed code.
  private fun outboxList(current: SchedState, c: BridgeCommand.SchedOutboxList): SchedResult {
    val outbox = current.outbox ?: return SchedResult.Error(SCHED_CODE_OTHER)
    if (c.cursor.isNotEmpty() && !isOutboxKey(c.cursor)) return SchedResult.Error("invalid-key")
    val all = outbox.list() ?: return SchedResult.Error(SCHED_CODE_IO)
    val rest = if (c.cursor.isEmpty()) all else all.filter { it.key > c.cursor }
    val page = rest.take(c.limit)
    val next = if (rest.size > page.size) page.last().key else null
    return SchedResult.Fields("\"items\":" + page.joinToString(",", "[", "]") { listingJson(it) } + ",\"next\":${jsonOrNull(next)}")
  }

  private fun listingJson(l: OutboxListing): String =
    "{\"key\":${jsonString(l.key)},\"state\":${jsonString(l.state.name.lowercase())},\"createdMs\":${l.createdMs ?: "null"}," +
      "\"pageVersion\":${l.pageVersion ?: "null"},\"blob\":${jsonOrNull(l.blob)},\"outcome\":${jsonOrNull(l.outcome)}," +
      "\"status\":${l.status ?: "null"},\"bodyBytes\":${l.bodyBytes ?: "null"},\"detail\":${jsonOrNull(l.detail)}," +
      "\"announced\":${l.announced ?: "null"},\"problem\":${jsonOrNull(l.problem)}}"

  // A piece of the body of a finished V1 reply; the outbox clamps the length and refuses anything else.
  private fun outboxRead(current: SchedState, c: BridgeCommand.SchedOutboxRead): SchedResult {
    val outbox = current.outbox ?: return SchedResult.Error(SCHED_CODE_OTHER)
    return when (val range = outbox.readRange(c.key, c.offset, c.len)) {
      is OutboxRange.Bytes -> SchedResult.Fields("\"b64\":${jsonString(encodeBase64(range.bytes))},\"total\":${range.total}")
      is OutboxRange.Refused -> SchedResult.Error(range.code)
    }
  }

  private fun outboxConsume(current: SchedState, key: String): SchedResult {
    val outbox = current.outbox ?: return SchedResult.Error(SCHED_CODE_OTHER)
    return when (val result = outbox.consume(key)) {
      is OutboxConsume.Removed -> SchedResult.Fields("\"result\":\"removed\",\"flushed\":${result.flushed}")
      is OutboxConsume.Absent -> SchedResult.Fields("\"result\":\"absent\"")
      is OutboxConsume.Refused -> SchedResult.Error(result.code)
    }
  }

  private fun jsonOrNull(text: String?): String = if (text == null) "null" else jsonString(text)

  private fun containedRearm(reason: RearmReason) {
    try {
      rearm(reason)
    } catch (e: Throwable) {
      log(SCHED_LOG_BRIDGE)
    }
  }
}

// MC-13602: on a WebView without message-listener support the page cannot reach the sched ops, so a page
// creation there clears the native due copy and drops every live run, alarm and pending job. The work runs on
// the sched worker; this function never throws and never blocks.
fun clearSchedForLegacy(
  state: () -> SchedState?,
  worker: () -> SchedWorker,
  afterClear: () -> Unit,
  log: (String) -> Unit
) {
  try {
    val queued = worker().post {
      try {
        state()?.due?.clear()
        afterClear()
      } catch (e: Throwable) {
        log(SCHED_LOG_LEGACY)
      }
    }
    if (!queued) log(SCHED_LOG_LEGACY)
  } catch (e: Throwable) {
    log(SCHED_LOG_LEGACY)
  }
}
