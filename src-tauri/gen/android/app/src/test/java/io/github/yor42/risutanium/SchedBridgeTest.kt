package io.github.yor42.risutanium

import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// Runs every task on the caller, so a request is answered before run() returns.
private class InlineWorker : SchedWorker {
  override fun post(task: () -> Unit): Boolean {
    task()
    return true
  }
}

private class RefusingWorker : SchedWorker {
  override fun post(task: () -> Unit): Boolean = false
}

// The bridge over a real SchedState, real re-arm logic with fake ports, and recorded events.
private class BridgeKit {
  val k = RearmKit()
  val events = CopyOnWriteArrayList<String>()
  val threads = CopyOnWriteArrayList<String>()
  val logs = CopyOnWriteArrayList<String>()
  val answers = CopyOnWriteArrayList<String>()
  @Volatile var worker: SchedWorker = InlineWorker()
  @Volatile var stateProvider: () -> SchedState? = { k.kit.state }
  @Volatile var throwInRearm = false

  val bridge = SchedBridge(
    { stateProvider() },
    { worker },
    { reason ->
      threads.add(Thread.currentThread().name)
      events.add("rearm:$reason")
      if (throwInRearm) throw IllegalStateException("rearm https://canary.invalid")
      k.rearm.rearm(reason)
    },
    {
      threads.add(Thread.currentThread().name)
      val due = k.kit.state.due.read()
      events.add("afterClear:" + ((due as? DueRead.Ready)?.entries?.size ?: -1))
      k.rearm.afterClear()
    },
    { logs.add(it) },
    syncOpen = true
  )

  // The bridge as the activity builds it: no `syncOpen` argument.
  val productionBridge = SchedBridge(
    { stateProvider() },
    { worker },
    { reason -> events.add("rearm:$reason") },
    { events.add("afterClear") },
    { logs.add(it) }
  )

  fun run(command: BridgeCommand.SchedCommand): List<String> {
    val before = answers.size
    bridge.run(command) { answers.add(it) }
    return answers.drop(before)
  }

  fun entryPatch(id: String = "a"): String =
    """{"switch":{"on":true},"entries":{"$id":${k.kit.entryJson()}}}"""

  fun noFileWork(): Boolean = k.kit.fs.log.none {
    it.startsWith("write") || it.startsWith("mkdir") || it.startsWith("rename") || it.startsWith("syncDir")
  }

  fun close() = k.close()
}

class SchedBridgeTest {
  private lateinit var b: BridgeKit

  @Before
  fun setUp() {
    b = BridgeKit()
  }

  @After
  fun tearDown() {
    b.close()
  }

  // B2-T32, MB17: without a sender sync answers the fixed refusal and touches no file or directory.
  @Test
  fun syncWithoutASenderIsDormantAndTouchesNothing() {
    val out = b.run(BridgeCommand.SchedSync(1, b.entryPatch()))
    assertEquals(listOf("""{"id":1,"method":"sched.sync","ok":false,"code":"dormant"}"""), out)
    assertTrue(b.noFileWork())
    assertTrue(b.k.kit.fs.log.isEmpty())
    assertFalse(File(b.k.kit.state.store.dir).exists())
    assertTrue(b.events.isEmpty())
  }

  // K-T5: a bridge built the way the activity builds it (no `syncOpen` argument) with a sender registered
  // answers `ok`, writes the due copy and records one SYNC rearm.
  @Test
  fun aProductionBuiltBridgeWithASenderSyncsAndWritesTheDueCopy() {
    b.k.sender()
    val answered = ArrayList<String>()
    b.productionBridge.run(BridgeCommand.SchedSync(70, b.entryPatch())) { answered.add(it) }
    assertEquals(listOf("""{"id":70,"method":"sched.sync","ok":true,"gen":1}"""), answered)
    assertTrue(File(b.k.kit.path(SCHED_DUE_FILE)).isFile)
    assertEquals(listOf("rearm:SYNC"), b.events.toList())
    assertEquals(1, ((b.k.kit.state.due.read()) as DueRead.Ready).entries.size)
  }

  // K-T6: the same production-built bridge with no sender registered answers `dormant` and creates no file.
  @Test
  fun aProductionBuiltBridgeWithoutASenderAnswersDormantAndCreatesNoFile() {
    val answered = ArrayList<String>()
    b.productionBridge.run(BridgeCommand.SchedSync(71, b.entryPatch())) { answered.add(it) }
    assertEquals(listOf("""{"id":71,"method":"sched.sync","ok":false,"code":"dormant"}"""), answered)
    assertTrue(b.noFileWork())
    assertTrue(b.k.kit.fs.log.isEmpty())
    assertFalse(File(b.k.kit.state.store.dir).exists())
    assertTrue(b.events.isEmpty())
  }

  @Test
  fun syncWithASenderWritesAnswersTheGenerationAndRearms() {
    b.k.sender()
    val out = b.run(BridgeCommand.SchedSync(2, b.entryPatch()))
    assertEquals(listOf("""{"id":2,"method":"sched.sync","ok":true,"gen":1}"""), out)
    assertTrue(File(b.k.kit.path(SCHED_DUE_FILE)).isFile)
    assertEquals(listOf("rearm:SYNC"), b.events.toList())
    assertEquals(1, ((b.k.kit.state.due.read()) as DueRead.Ready).entries.size)
  }

  // B2-T28, MB12: a refusal names the entry id and a fixed code; nothing else of the page's text comes back.
  @Test
  fun aRefusedSyncAnswersTheFixedCodeAndNamesTheEntryOnly() {
    b.k.sender()
    val badEntry = b.k.kit.entryJson(slotsJson = """[{"key":"nope","at":1}]""").replace("x.invalid", "canary.invalid")
    val out = b.run(BridgeCommand.SchedSync(3, """{"entries":{"a":$badEntry}}"""))
    assertEquals(listOf("""{"id":3,"method":"sched.sync","ok":false,"code":"invalid-entry","entry":"a"}"""), out)
    assertFalse(out.single().contains("canary"))
    assertFalse(File(b.k.kit.state.store.dir).exists())
    assertTrue(b.events.isEmpty())
  }

  @Test
  fun aTextThatIsNotAPatchAnswersBadPatchWithoutEchoingIt() {
    b.k.sender()
    val out = b.run(BridgeCommand.SchedSync(4, "not json https://canary.invalid"))
    assertEquals(listOf("""{"id":4,"method":"sched.sync","ok":false,"code":"bad-patch"}"""), out)
    assertTrue(b.noFileWork())
  }

  @Test
  fun incarnationAnswersTheProcessIncarnation() {
    val out = b.run(BridgeCommand.SchedIncarnation(5))
    assertEquals(listOf("""{"id":5,"method":"sched.incarnation","ok":true,"incarnation":"INC1"}"""), out)
    assertTrue(b.k.kit.fs.log.isEmpty())
  }

  // B2-T32: clear and registerPage on an absent directory create nothing.
  @Test
  fun clearAndRegisterPageOnAnAbsentDirectoryCreateNothing() {
    assertEquals(listOf("""{"id":6,"method":"sched.clear","ok":true}"""), b.run(BridgeCommand.SchedClear(6)))
    assertEquals(listOf("""{"id":7,"method":"sched.registerPage","ok":true}"""), b.run(BridgeCommand.SchedRegisterPage(7, "page-1")))
    assertTrue(b.noFileWork())
    assertFalse(File(b.k.kit.state.store.dir).exists())
  }

  // The native copy is cleared before the live runs are aborted and the alarm dropped.
  @Test
  fun clearEmptiesTheDueCopyBeforeAfterClearRuns() {
    b.k.kit.arm()
    assertEquals(1, (b.k.kit.state.due.read() as DueRead.Ready).entries.size)
    assertEquals(listOf("""{"id":8,"method":"sched.clear","ok":true}"""), b.run(BridgeCommand.SchedClear(8)))
    assertEquals(0, (b.k.kit.state.due.read() as DueRead.Ready).entries.size)
    assertEquals("afterClear:0", b.events.first())
  }

  @Test
  fun aClearThatFailsAnswersIoAndStillDropsTheLiveRuns() {
    b.k.kit.arm()
    b.k.kit.fs.failWrite = { it.contains("due-v1") }
    assertEquals(listOf("""{"id":9,"method":"sched.clear","ok":false,"code":"io"}"""), b.run(BridgeCommand.SchedClear(9)))
    assertTrue(b.events.any { it.startsWith("afterClear") })
  }

  @Test
  fun clearAbortsEveryLiveRun() {
    val flag = java.util.concurrent.atomic.AtomicBoolean(false)
    b.k.kit.state.liveAborts.add(flag)
    b.run(BridgeCommand.SchedClear(10))
    assertTrue(flag.get())
  }

  @Test
  fun registerPageRegistersTheInstanceAndRearms() {
    b.k.kit.arm()
    val old = SchedOwner(SCHED_HOST_PAGE, "INC1", "page-old")
    val granted = b.k.kit.grant(owner = old)
    assertEquals(SCHED_STATE_CLAIMED, b.k.kit.row(granted.claimKey).str("state"))
    val out = b.run(BridgeCommand.SchedRegisterPage(11, "page-9"))
    assertEquals(listOf("""{"id":11,"method":"sched.registerPage","ok":true}"""), out)
    assertEquals(listOf("rearm:PAGE"), b.events.toList())
    // A page-owned claim of any other instance is abandoned from here on.
    assertEquals(SCHED_STATE_FAILED, b.k.kit.row(granted.claimKey).str("state"))
  }

  @Test
  fun rearmIsAnsweredWithAnIdAndSilentWithout() {
    assertEquals(listOf("""{"id":12,"method":"sched.rearm","ok":true}"""), b.run(BridgeCommand.SchedRearmNow(12)))
    assertEquals(emptyList<String>(), b.run(BridgeCommand.SchedRearmNow(null)))
    assertEquals(listOf("rearm:PAGE", "rearm:PAGE"), b.events.toList())
  }

  @Test
  fun busyReplacesTheWholeSetAndAMalformedTextChangesNothing() {
    assertEquals(listOf("""{"id":13,"method":"sched.busy","ok":true}"""), b.run(BridgeCommand.SchedBusy(13, """["c1","c2"]""")))
    assertEquals(setOf("c1", "c2"), b.k.kit.state.withStoreLock { b.k.kit.state.busy.toSet() })
    assertEquals(emptyList<String>(), b.run(BridgeCommand.SchedBusy(null, """["c3"]""")))
    assertEquals(setOf("c3"), b.k.kit.state.withStoreLock { b.k.kit.state.busy.toSet() })
    for (bad in listOf("""{"a":1}""", """["c9",1]""", "nope", """["c9",null]""")) {
      assertEquals(listOf("""{"id":14,"method":"sched.busy","ok":false,"code":"other"}"""), b.run(BridgeCommand.SchedBusy(14, bad)))
      assertEquals(setOf("c3"), b.k.kit.state.withStoreLock { b.k.kit.state.busy.toSet() })
    }
    b.run(BridgeCommand.SchedBusy(null, "[]"))
    assertTrue(b.k.kit.state.withStoreLock { b.k.kit.state.busy.isEmpty() })
  }

  // E5, B2-T33: every request with an id is answered, whatever goes wrong.
  @Test
  fun aMissingStoreAnswersOtherForEveryOp() {
    b.stateProvider = { null }
    val commands = listOf(
      BridgeCommand.SchedIncarnation(1),
      BridgeCommand.SchedSync(2, "{}"),
      BridgeCommand.SchedClear(3),
      BridgeCommand.SchedRegisterPage(4, "p"),
      BridgeCommand.SchedRearmNow(5),
      BridgeCommand.SchedBusy(6, "[]")
    )
    val names = listOf("incarnation", "sync", "clear", "registerPage", "rearm", "busy")
    for ((index, command) in commands.withIndex()) {
      assertEquals(
        listOf("""{"id":${index + 1},"method":"sched.${names[index]}","ok":false,"code":"other"}"""),
        b.run(command)
      )
    }
  }

  @Test
  fun aThrowingHandlerAnswersOtherAndLogsOnlyTheFixedCode() {
    b.stateProvider = { throw IllegalStateException("state https://canary.invalid prompt") }
    val out = b.run(BridgeCommand.SchedSync(20, "{}"))
    assertEquals(listOf("""{"id":20,"method":"sched.sync","ok":false,"code":"other"}"""), out)
    assertEquals(listOf(SCHED_LOG_BRIDGE), b.logs.toList())
    b.stateProvider = { b.k.kit.state }
    b.throwInRearm = true
    assertEquals(listOf("""{"id":21,"method":"sched.rearm","ok":false,"code":"other"}"""), b.run(BridgeCommand.SchedRearmNow(21)))
    assertTrue(b.logs.all { it == SCHED_LOG_BRIDGE })
  }

  @Test
  fun aThrowingRearmAfterASyncNeverChangesTheSyncAnswer() {
    b.k.sender()
    b.throwInRearm = true
    val out = b.run(BridgeCommand.SchedSync(22, b.entryPatch()))
    assertEquals(listOf("""{"id":22,"method":"sched.sync","ok":true,"gen":1}"""), out)
    assertEquals(listOf(SCHED_LOG_BRIDGE), b.logs.toList())
  }

  @Test
  fun aWorkerThatCannotQueueStillAnswersOther() {
    b.worker = RefusingWorker()
    assertEquals(listOf("""{"id":30,"method":"sched.clear","ok":false,"code":"other"}"""), b.run(BridgeCommand.SchedClear(30)))
    assertEquals(emptyList<String>(), b.run(BridgeCommand.SchedBusy(null, "[]")))
    assertTrue(b.k.kit.fs.log.isEmpty())
  }

  @Test
  fun aMalformedCallWithAnIdAnswersOtherAndOneWithoutIsDroppedByToCommand() {
    assertEquals(listOf("""{"id":31,"method":"sched.sync","ok":false,"code":"other"}"""), b.run(BridgeCommand.SchedMalformed(31, "sync")))
    assertEquals(null, toCommand("sched", "sync", listOf(1), null))
  }

  @Test
  fun aThrowingDeliverIsContained() {
    b.bridge.run(BridgeCommand.SchedClear(40)) { throw IllegalStateException("deliver") }
    assertEquals(listOf(SCHED_LOG_BRIDGE), b.logs.toList())
  }

  // B2-T34, MB31: sync and clear answer while a sender is blocked, and the sender is not on the worker.
  @Test
  fun syncAndClearAnswerWhileASenderIsBlocked() {
    val started = CountDownLatch(1)
    val release = CountDownLatch(1)
    val senderThread = java.util.concurrent.atomic.AtomicReference<String>()
    b.k.sender {
      senderThread.set(Thread.currentThread().name)
      started.countDown()
      release.await(10, TimeUnit.SECONDS)
      SendOutcome("done", null, 0)
    }
    b.k.kit.arm()
    b.k.kit.clock.t = T_S1 + 1000
    val job = Thread({ b.k.runJob() }, "sched-job-test").also { it.start() }
    try {
      assertTrue(started.await(5, TimeUnit.SECONDS))
      val worker = ExecutorSchedWorker.single { }
      b.worker = worker
      val replied = CountDownLatch(2)
      val answered = CopyOnWriteArrayList<String>()
      val deliver: (String) -> Unit = {
        answered.add(it)
        replied.countDown()
      }
      b.bridge.run(BridgeCommand.SchedSync(50, """{"switch":{"on":true}}"""), deliver)
      b.bridge.run(BridgeCommand.SchedClear(51), deliver)
      assertTrue(replied.await(1, TimeUnit.SECONDS))
      assertTrue(answered.any { it.contains("\"id\":50") && it.contains("\"ok\":true") })
      assertTrue(answered.any { it.contains("\"id\":51") })
      assertNotEquals("sched-worker", senderThread.get())
      // The blocking work (rearm, after-clear) ran on the sched worker, never on the calling thread.
      assertTrue(b.threads.size >= 2)
      assertTrue(b.threads.all { it == "sched-worker" })
    } finally {
      release.countDown()
      job.join(5000)
    }
  }

  // MB13602: a page creation without the message channel clears the native copy.
  @Test
  fun theLegacyPathClearsTheDueCopyAndDropsTheLiveRuns() {
    b.k.kit.arm()
    clearSchedForLegacy({ b.k.kit.state }, { InlineWorker() }, { b.events.add("afterClear"); b.k.rearm.afterClear() }) { b.logs.add(it) }
    assertEquals(0, (b.k.kit.state.due.read() as DueRead.Ready).entries.size)
    assertEquals(listOf("afterClear"), b.events.toList())
    assertTrue(b.logs.isEmpty())
  }

  @Test
  fun theLegacyPathOnAnAbsentDirectoryCreatesNothingAndContainsFailures() {
    clearSchedForLegacy({ b.k.kit.state }, { InlineWorker() }, { b.k.rearm.afterClear() }) { b.logs.add(it) }
    assertTrue(b.noFileWork())
    assertFalse(File(b.k.kit.state.store.dir).exists())
    clearSchedForLegacy({ throw IllegalStateException("x") }, { InlineWorker() }, { }) { b.logs.add(it) }
    clearSchedForLegacy({ b.k.kit.state }, { throw IllegalStateException("x") }, { }) { b.logs.add(it) }
    clearSchedForLegacy({ b.k.kit.state }, { RefusingWorker() }, { }) { b.logs.add(it) }
    assertEquals(listOf(SCHED_LOG_LEGACY, SCHED_LOG_LEGACY, SCHED_LOG_LEGACY), b.logs.toList())
  }

  // MC-13602, MB: the activity registers no sched object in legacy mode and clears there; the listener
  // branch builds the bridge and the observer.
  @Test
  fun theActivityWiresTheListenerBranchAndTheLegacyDisarm() {
    val text = File(schedMainDir(), "MainActivity.kt").readText().replace("\r\n", "\n")
    val listener = text.substringAfter("if (mode == BridgeMode.LISTENER) {").substringBefore("} else {\n      addSeparateHostObjects(webView)")
    assertTrue(listener.contains("newSchedBridge()"))
    assertTrue(listener.contains("SchedAndroid.observeVisibility(applicationContext)"))
    assertFalse(listener.contains("clearSchedForLegacy"))
    // K-T25b: the production construction relies on the default and passes no `syncOpen`.
    val construction = text.substringAfter("private fun newSchedBridge()").substringBefore("private fun newReplyNotificationsBridge")
    assertTrue(construction.contains("SchedBridge("))
    assertFalse(construction.contains("syncOpen"))
    assertFalse(construction.contains("SCHED_SYNC_OPEN"))
    val legacy = text.substringAfter("private fun addSeparateHostObjects").substringBefore("private fun newSchedBridge")
    assertTrue(legacy.contains("clearSchedForLegacy("))
    assertFalse(legacy.contains("SchedBridge"))
    for (line in text.lines().filter { it.contains("addJavascriptInterface(") }) {
      assertFalse(line, line.contains("Sched", ignoreCase = true))
    }
    assertFalse(text.contains("__risuTaniumSched"))
  }

  @Test
  fun theListenerRunsASchedRequestOnTheWorkerAndRepliesOnTheMainThread() {
    val text = File(schedMainDir(), "HostMessageListener.kt").readText().replace("\r\n", "\n")
    val branch = text.substringAfter("is BridgeCommand.SchedCommand ->").substringBefore("\n    }")
    assertTrue(branch.contains("sched.run(command)"))
    assertTrue(branch.contains("mainHandler.post"))
    assertFalse(File(schedMainDir(), "SchedBridge.kt").readText().contains("import android"))
  }

  // The claims and outbox operations as a page sends them.
  private fun opCalls(): List<Pair<String, List<Any?>>> = listOf(
    "claim" to listOf("p1", "a", T_K1, T_S1, "r1", "h"),
    "noteAttempt" to listOf("k", "p1", 1, 0),
    "claimState" to listOf("k", "p1"),
    "settle" to listOf("k", "p1", "done", null, 0),
    "recordOutcome" to listOf("p1", "a", T_K1, T_S1, "skipped", "x"),
    "snapshot" to listOf("[{\"id\":\"a\",\"armHash\":\"h\"}]"),
    "listOutcomes" to emptyList(),
    "ack" to listOf("[\"k\"]"),
    "resolveAbandoned" to emptyList(),
    "outboxList" to emptyList(),
    "outboxRead" to listOf("00000000-0000-4000-8000-000000000001", 0, 10),
    "outboxConsume" to listOf("00000000-0000-4000-8000-000000000001"),
    "resolveByYou" to listOf("p1", "a", T_K1, T_S1, "missed", null)
  )

  // K-T25 and AS-17 for the new operations: a bridge built as the activity builds it, over an absent install,
  // refuses or reads nothing and creates no file or directory. The state here wires no outbox, so the outbox
  // operations answer the fixed code `other`.
  @Test
  fun theClaimsAndOutboxOperationsOnAnAbsentInstallRefuseOrReadNothingAndCreateNoFile() {
    b.k.kit.state.registerPageInstance("p1")
    b.k.kit.fs.log.clear()
    val answered = ArrayList<String>()
    for ((index, call) in opCalls().withIndex()) {
      val command = toCommand("sched", call.first, call.second, 100 + index) as BridgeCommand.SchedCommand
      b.productionBridge.run(command) { answered.add(it) }
    }
    assertEquals(opCalls().size, answered.size)
    for ((index, call) in opCalls().withIndex()) {
      assertTrue(answered[index], answered[index].startsWith("{\"id\":${100 + index},\"method\":\"sched.${call.first}\","))
    }
    assertTrue(answered[0], answered[0].contains("\"code\":\"unarmed\""))
    assertTrue(answered[4], answered[4].contains("\"code\":\"switch-off\""))
    assertTrue(answered[5], answered[5].contains("\"switchOn\":false"))
    assertTrue(answered[9], answered[9].contains("\"code\":\"other\""))
    assertTrue(answered[12], answered[12].contains("\"code\":\"absent\""))
    assertTrue(b.noFileWork())
    assertTrue(b.k.kit.fs.log.isEmpty())
    assertFalse(File(b.k.kit.state.store.dir).exists())
    assertTrue(b.events.isEmpty())
  }

  // R7: a Throwable in the state provider answers every new operation `other` with the fixed log code and
  // never echoes the exception text.
  @Test
  fun aThrowingStateAnswersEveryNewOperationOtherWithoutEchoingTheText() {
    b.stateProvider = { throw IllegalStateException("https://canary.invalid/secret") }
    for ((index, call) in opCalls().withIndex()) {
      val command = toCommand("sched", call.first, call.second, 200 + index) as BridgeCommand.SchedCommand
      val out = b.run(command)
      assertEquals(listOf("{\"id\":${200 + index},\"method\":\"sched.${call.first}\",\"ok\":false,\"code\":\"other\"}"), out)
    }
    assertEquals(List(opCalls().size) { SCHED_LOG_BRIDGE }, b.logs.toList())
  }
}
