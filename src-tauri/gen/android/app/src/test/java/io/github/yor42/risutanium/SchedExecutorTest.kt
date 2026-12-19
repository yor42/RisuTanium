package io.github.yor42.risutanium

import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class SchedExecutorTest {
  private lateinit var k: RearmKit

  @Before
  fun setUp() {
    k = RearmKit()
  }

  @After
  fun tearDown() {
    k.close()
  }

  private val keyA get() = SchedClaims.claimKeyOf("a", T_K1, T_S1)

  private fun claimsExist() = File(k.kit.path(SCHED_CLAIMS_FILE)).exists()

  // B2-T20, MB1, MB9: without a sender the job claims and writes nothing, examines the occurrence and
  // the next target is the next slot.
  @Test
  fun withoutASenderTheJobNeverClaimsNorWritesAndTheOccurrenceIsExamined() {
    k.kit.arm(slots = listOf(T_K1 to T_S1, T_K2 to T_S2))
    k.kit.clock.t = T_S1 + 1000
    val before = k.kit.fs.log.size
    k.runJob()
    assertFalse(claimsExist())
    assertEquals(0, k.kit.fs.log.drop(before).count { it.startsWith("write") || it.startsWith("rename") })
    assertTrue(k.kit.state.examined.contains(keyA))
    assertEquals(listOf(T_S2), k.alarm.sets.toList())
    assertTrue(k.jobs.attempts.isEmpty())
    assertFalse(k.kit.state.runLive.get())
    k.runJob()
    assertFalse(claimsExist())
  }

  // B2-T14, MS21: visible or busy defers by five minutes and claims nothing; hide clears the deferral.
  @Test
  fun aVisibleAppDefersWithoutAClaim() {
    k.kit.arm()
    k.sender()
    k.kit.clock.t = T_S1 + 1000
    k.visible = true
    k.runJob()
    assertTrue(k.sent.isEmpty())
    assertFalse(claimsExist())
    assertEquals(T_S1 + 1000 + SCHED_DEFER_MS, k.kit.state.deferredUntil[keyA])
    assertFalse(k.kit.state.examined.contains(keyA))
    assertEquals(listOf(T_S1 + 1000 + SCHED_DEFER_MS), k.alarm.sets.toList())
    k.visible = false
    k.rearm.rearm(RearmReason.HIDE)
    assertTrue(k.kit.state.deferredUntil.isEmpty())
    k.runJob()
    assertEquals(listOf("a"), k.sent.toList())
  }

  @Test
  fun aBusyConversationDefersTheSameWay() {
    k.kit.arm()
    k.sender()
    k.kit.clock.t = T_S1 + 1000
    k.kit.state.withStoreLock { k.kit.state.busy.add("c1") }
    k.runJob()
    assertTrue(k.sent.isEmpty())
    assertFalse(claimsExist())
    assertEquals(T_S1 + 1000 + SCHED_DEFER_MS, k.kit.state.deferredUntil[keyA])
  }

  // The visible flag flipping after the read does not undo the one grant.
  @Test
  fun aVisibilityFlipAfterTheReadStillGrantsExactlyOnce() {
    k.kit.arm()
    k.sender()
    k.kit.clock.t = T_S1 + 1000
    val reads = AtomicInteger(0)
    val flipping = SchedExecutor(k.kit.state, { reads.incrementAndGet() > 1 }, 31) { k.logs.add(it) }
    val host = SchedJobHost(k.kit.state, flipping, { }) { k.logs.add(it) }
    assertTrue(host.begin())
    host.body(false) { }
    assertEquals(1, reads.get())
    assertEquals(listOf("a"), k.sent.toList())
    assertEquals(1, k.kit.rows().members.size)
  }

  // B2-T3, MS1: the sender sees the grant on disk and live, outside every lock.
  @Test
  fun theSenderStartsOnlyAfterTheGrantIsOnDiskAndLive() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    var rowState: String? = null
    var live = false
    var recordKey: String? = null
    k.sender { ctx ->
      rowState = k.kit.row(ctx.claimKey).str("state")
      live = k.kit.claims.isLive(ctx.claimKey)
      recordKey = ctx.recordKey
      SendOutcome("done", null, 0)
    }
    k.runJob()
    assertEquals("claimed", rowState)
    assertTrue(live)
    assertEquals(SchedRecordKey.of("a", T_K1, T_S1, 1), recordKey)
    assertEquals("done", k.kit.row(keyA).str("state"))
    assertTrue(k.kit.claims.liveKeys().isEmpty())
  }

  @Test
  fun aRefusedClaimIsExaminedAndNeverSends() {
    k.armTwo()
    k.kit.sync("""{"caps":{"runsPerDay":1}}""")
    k.sender()
    k.kit.clock.t = T_S1B + 1000
    k.runJob()
    assertEquals(listOf("a"), k.sent.toList())
    k.runJob()
    assertEquals(listOf("a"), k.sent.toList())
    assertTrue(k.kit.state.examined.contains(SchedClaims.claimKeyOf("b", T_K1B, T_S1B)))
    assertEquals(1, k.kit.rows().members.size)
  }

  // B2-T24: a normal return settles with the sender's own outcome and tokens.
  @Test
  fun aNormalReturnSettlesWithTheSendersOutcome() {
    k.kit.arm()
    k.sender { SendOutcome("failed", "http 500", 7) }
    k.kit.clock.t = T_S1 + 1000
    k.runJob()
    val row = k.kit.row(keyA)
    assertEquals("failed", row.str("state"))
    assertEquals("http 500", row.str("reason"))
    assertEquals(7L, k.kit.claimsTree().obj("day")!!.num("tokens")!!.toLongOrNull())
    assertFalse(k.kit.state.runLive.get())
    assertTrue(k.kit.state.liveAborts.isEmpty())
  }

  @Test
  fun aSenderThatThrowsSettlesInterruptedErrorAndTheLiveSetIsEmpty() {
    k.kit.arm()
    k.sender { throw IllegalStateException("send https://canary.invalid") }
    k.kit.clock.t = T_S1 + 1000
    k.runJob()
    val row = k.kit.row(keyA)
    assertEquals("failed", row.str("state"))
    assertEquals(SCHED_REASON_INTERRUPTED_ERROR, row.str("reason"))
    assertTrue(k.kit.claims.liveKeys().isEmpty())
    assertFalse(k.kit.state.runLive.get())
    assertTrue(k.logs.all { it == SCHED_LOG_JOB_BODY })
    assertEquals(listOf("a"), k.sent.toList())
  }

  @Test
  fun aNonTerminalOutcomeSettlesAsAnError() {
    k.kit.arm()
    k.sender { SendOutcome("claimed", null, 0) }
    k.kit.clock.t = T_S1 + 1000
    k.runJob()
    assertEquals(SCHED_REASON_INTERRUPTED_ERROR, k.kit.row(keyA).str("reason"))
  }

  // B2-T24: onStopJob aborts the run, which settles interrupted (system) with no second send.
  @Test
  fun onStopJobSettlesInterruptedSystemWithNoSecondSend() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    val started = CountDownLatch(1)
    k.sender { ctx ->
      started.countDown()
      while (!ctx.abort.get()) Thread.sleep(5)
      throw IllegalStateException("aborted")
    }
    assertTrue(k.host.begin())
    val job = Thread { k.host.body(false) { } }
    job.start()
    assertTrue(started.await(5, TimeUnit.SECONDS))
    k.host.onStop()
    job.join(5000)
    assertFalse(job.isAlive)
    val row = k.kit.row(keyA)
    assertEquals("failed", row.str("state"))
    assertEquals(SCHED_REASON_INTERRUPTED_SYSTEM, row.str("reason"))
    assertEquals(listOf("a"), k.sent.toList())
    assertFalse(k.kit.state.runLive.get())
    assertTrue(k.kit.claims.liveKeys().isEmpty())
  }

  // E6, MB6: a clear aborts the live run (settles failed: stopped) and never cancels a running job.
  @Test
  fun aClearAbortsALiveRunWithoutCancellingTheRunningJob() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    val started = CountDownLatch(1)
    k.sender { ctx ->
      started.countDown()
      while (!ctx.abort.get()) Thread.sleep(5)
      throw IllegalStateException("aborted")
    }
    assertTrue(k.host.begin())
    val job = Thread { k.host.body(false) { } }
    job.start()
    assertTrue(started.await(5, TimeUnit.SECONDS))
    k.rearm.afterClear()
    job.join(5000)
    assertFalse(job.isAlive)
    assertTrue(k.jobs.cancelled.isEmpty())
    assertEquals(SCHED_REASON_STOPPED, k.kit.row(keyA).str("reason"))
    assertEquals("failed", k.kit.row(keyA).str("state"))
  }

  @Test
  fun aClearCancelsAPendingJobAndTheAlarmAndDropsTheDecisions() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.rearm.rearm(RearmReason.SYNC)
    k.kit.state.withStoreLock {
      k.kit.state.examined.add("x")
      k.kit.state.deferredUntil["x"] = 1L
    }
    k.kit.state.due.clear()
    k.rearm.afterClear()
    assertEquals(listOf(HostJobIds.SCHED_RUN), k.jobs.cancelled.toList())
    assertTrue(k.kit.state.examined.isEmpty())
    assertTrue(k.kit.state.deferredUntil.isEmpty())
    assertTrue(k.alarm.cancels >= 1)
    assertEquals(0, k.portViolations())
  }

  // MB34: RunContext.expedited follows what the platform reported, and only from the expedited level.
  @Test
  fun theContextsExpeditedFlagFollowsTheJobAndTheLevel() {
    val seen = CopyOnWriteArrayList<Boolean>()
    for ((sdk, reported) in listOf(31 to true, 31 to false, 30 to true, 36 to true)) {
      val kit = RearmKit(sdk)
      try {
        kit.kit.arm()
        kit.kit.clock.t = T_S1 + 1000
        kit.sender { ctx ->
          seen.add(ctx.expedited)
          SendOutcome("done", null, 0)
        }
        kit.runJob(reported)
      } finally {
        kit.close()
      }
    }
    assertEquals(listOf(true, false, false, true), seen.toList())
  }

  @Test
  fun theGateIsNoteAttemptForThisClaim() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    val answers = CopyOnWriteArrayList<GateResult>()
    k.sender { ctx ->
      answers.add(ctx.gate(1, 0))
      answers.add(ctx.gate(3, 0))
      SendOutcome("done", null, 0)
    }
    k.runJob()
    assertTrue(answers[0].ok)
    assertEquals(SCHED_CODE_STALE, answers[1].code)
  }

  // B2-T34: a blocked sender holds up neither a sync nor a clear, and it never runs on the worker.
  @Test
  fun aBlockedSenderBlocksNeitherSyncNorClearAndRunsOffTheWorker() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    val started = CountDownLatch(1)
    val release = CountDownLatch(1)
    val senderThread = CopyOnWriteArrayList<String>()
    k.sender {
      senderThread.add(Thread.currentThread().name)
      started.countDown()
      release.await(10, TimeUnit.SECONDS)
      SendOutcome("done", null, 0)
    }
    val job = Thread({ k.runJob() }, "test-job-thread")
    job.start()
    assertTrue(started.await(5, TimeUnit.SECONDS))
    val begin = System.nanoTime()
    val worker = ExecutorSchedWorker.single { k.logs.add(it) }
    val replies = CountDownLatch(2)
    assertTrue(worker.post {
      assertTrue(k.kit.state.due.sync("""{"switch":{"on":true}}""") is SyncResult.Ok)
      replies.countDown()
    })
    assertTrue(worker.post {
      k.kit.state.due.clear()
      replies.countDown()
    })
    assertTrue(replies.await(1, TimeUnit.SECONDS))
    assertTrue(System.nanoTime() - begin < TimeUnit.SECONDS.toNanos(1))
    release.countDown()
    job.join(5000)
    assertEquals(listOf("test-job-thread"), senderThread.toList())
    assertNotEquals("sched-worker", senderThread[0])
  }

  // K-T14: a normal return with the reason `stopped` settles `interrupted (system)` only when onStopJob
  // set the system flag. The tokens of the outcome are kept.
  @Test
  fun aStoppedReplyAfterOnStopJobSettlesInterruptedSystem() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.sender {
      k.host.onStop()
      SendOutcome("failed", SCHED_REASON_STOPPED, 5)
    }
    k.runJob()
    val row = k.kit.row(keyA)
    assertEquals("failed", row.str("state"))
    assertEquals(SCHED_REASON_INTERRUPTED_SYSTEM, row.str("reason"))
    assertEquals(5L, k.kit.claimsTree().obj("day")!!.num("tokens")!!.toLongOrNull())
  }

  // K-T14, MK-11: a clear sets the abort flag alone, so `stopped` stays `stopped`.
  @Test
  fun aStoppedReplyAfterAClearKeepsStopped() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.sender {
      k.rearm.afterClear()
      SendOutcome("failed", SCHED_REASON_STOPPED, 0)
    }
    k.runJob()
    assertEquals(SCHED_REASON_STOPPED, k.kit.row(keyA).str("reason"))
  }

  // K-T14, MK-54, AS-11b: no other reason is rewritten by onStopJob.
  @Test
  fun everyOtherOutcomeIsKeptWhenOnStopJobArrivesAfterIt() {
    val cases = listOf(
      SendOutcome("failed", "http 402", 3) to "http 402",
      SendOutcome("failed", "interrupted (bound)", 0) to "interrupted (bound)",
      SendOutcome("failed", "key (invalidated)", 0) to "key (invalidated)",
      SendOutcome("done", "done", 3) to "done"
    )
    for ((outcome, reason) in cases) {
      val kit = RearmKit()
      try {
        kit.kit.arm()
        kit.kit.clock.t = T_S1 + 1000
        kit.sender {
          kit.host.onStop()
          outcome
        }
        kit.runJob()
        assertEquals(reason, kit.kit.row(keyA).str("reason"))
        assertEquals(outcome.state, kit.kit.row(keyA).str("state"))
      } finally {
        kit.close()
      }
    }
  }

  // The sender gets the occurrence the executor just claimed: its slot, the claim time and the caps of the
  // same read.
  @Test
  fun theContextCarriesTheClaimedOccurrenceAndTheCaps() {
    k.kit.arm(caps = """{"minutes":3,"runsPerDay":7,"replyTokens":300}""")
    k.kit.clock.t = T_S1 + 1000
    var seen: RunContext? = null
    k.sender { ctx ->
      seen = ctx
      SendOutcome("done", null, 0)
    }
    k.runJob()
    val ctx = seen!!
    assertEquals("a", ctx.id)
    assertEquals(T_K1, ctx.slot)
    assertEquals(T_S1, ctx.slotAt)
    assertEquals(T_S1 + 1000, ctx.startedAt)
    assertEquals(T_S1 + 1000, k.kit.row(keyA).num("at")!!.toLongOrNull())
    assertEquals(3L, ctx.caps.minutes)
    assertEquals(7L, ctx.caps.runsPerDay)
    assertEquals(300L, ctx.caps.replyTokens)
  }

  @Test
  fun aRunSenderIsNeverRegisteredByDefault() {
    assertNull(k.kit.state.runSender)
    assertNull(k.kit.state.verdictResolver)
  }
}
