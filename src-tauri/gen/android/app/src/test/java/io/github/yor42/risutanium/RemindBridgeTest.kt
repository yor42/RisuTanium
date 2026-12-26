package io.github.yor42.risutanium

import java.util.concurrent.CopyOnWriteArrayList
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private class FakeWorker(var accept: Boolean = true, var throwOnPost: Boolean = false) : SchedWorker {
  var posted = 0

  override fun post(task: () -> Unit): Boolean {
    if (throwOnPost) throw IllegalStateException("worker")
    if (!accept) return false
    posted++
    task()
    return true
  }
}

class RemindBridgeTest {
  private val logs = CopyOnWriteArrayList<String>()
  private val replies = ArrayList<String>()
  private var asked = 0

  private fun command(method: String, args: List<Any?>, id: Any?): BridgeCommand? = toCommand("remind", method, args, id)

  private fun bridge(graph: () -> RemindGraph) = RemindBridge(graph, { asked++ }) { logs.add(it) }

  private fun run(bridge: RemindBridge, method: String, args: List<Any?>, id: Any?) {
    val parsed = command(method, args, id) as BridgeCommand.RemindCommand
    bridge.run(parsed) { replies.add(it) }
  }

  @Test
  fun n13EachMethodParsesItsArguments() {
    assertEquals(BridgeCommand.RemindSync(3, "{}"), command("sync", listOf("{}"), 3))
    assertEquals(BridgeCommand.RemindAck(4, "[]"), command("ack", listOf("[]"), 4))
    assertEquals(BridgeCommand.RemindClear(5), command("clear", emptyList(), 5))
    assertEquals(BridgeCommand.RemindAskPermission(null), command("askPermission", emptyList(), null))
    assertEquals(BridgeCommand.RemindAskPermission(6), command("askPermission", emptyList(), 6))
    assertNull(command("peek", emptyList(), 1))
    assertNull(command("peek", emptyList(), null))
  }

  @Test
  fun n13WrongArgumentsAreAnsweredWithAnIdAndDroppedWithout() {
    for (method in listOf("sync", "ack")) {
      for (args in listOf(emptyList<Any?>(), listOf<Any?>(1), listOf<Any?>(null), listOf<Any?>("a", "b"), listOf<Any?>(listOf("a")))) {
        assertEquals("$method $args", BridgeCommand.RemindMalformed(7, method), command(method, args, 7))
        assertNull("$method $args", command(method, args, null))
      }
      assertNull(method, command(method, listOf("{}"), null))
      assertNull(method, command(method, listOf("{}"), "7"))
      assertNull(method, command(method, listOf("{}"), 7.5))
    }
    assertEquals(BridgeCommand.RemindMalformed(7, "clear"), command("clear", listOf("a"), 7))
    assertNull(command("clear", listOf("a"), null))
    assertNull(command("clear", emptyList(), null))
    assertEquals(BridgeCommand.RemindMalformed(8, "askPermission"), command("askPermission", listOf("a"), 8))
    assertNull(command("askPermission", listOf("a"), null))
  }

  @Test
  fun n13TheArgumentTextHasABound() {
    val atLimit = "x".repeat(REMIND_ARG_MAX)
    for (method in listOf("sync", "ack")) {
      assertTrue(method, command(method, listOf(atLimit), 1) !is BridgeCommand.RemindMalformed)
      assertEquals(method, BridgeCommand.RemindMalformed(1, method), command(method, listOf(atLimit + "x"), 1))
    }
    assertEquals(SCHED_JSON_ARG_MAX, REMIND_ARG_MAX)
  }

  @Test
  fun n13EveryIdGetsOneAnswer() {
    val world = World()
    try {
      val worker = FakeWorker()
      val bridge = bridge { RemindGraph(world.core, worker) }
      run(bridge, "sync", listOf(payloadText(listOf(Spec("a", world.clock.now + HOUR)))), 1)
      run(bridge, "ack", listOf(keysText("none")), 2)
      run(bridge, "clear", emptyList(), 3)
      run(bridge, "sync", listOf("nonsense"), 4)
      run(bridge, "sync", emptyList(), 5)
      assertEquals(
        listOf(
          "{\"id\":1,\"method\":\"remind.sync\",\"ok\":true,\"pending\":[\"a\"],\"outcomes\":[],\"allowed\":true}",
          "{\"id\":2,\"method\":\"remind.ack\",\"ok\":true}",
          "{\"id\":3,\"method\":\"remind.clear\",\"ok\":true}",
          "{\"id\":4,\"method\":\"remind.sync\",\"ok\":false,\"code\":\"malformed\"}",
          "{\"id\":5,\"method\":\"remind.sync\",\"ok\":false,\"code\":\"malformed\"}"
        ),
        replies
      )
      // A malformed call never reaches the worker.
      assertEquals(4, worker.posted)
    } finally {
      world.close()
    }
  }

  @Test
  fun n13ARefusingWorkerAThrowingWorkerAndAThrowingGraphAnswerBusy() {
    val world = World()
    try {
      val refusing = FakeWorker(accept = false)
      val throwing = FakeWorker(throwOnPost = true)
      val graphs = listOf<() -> RemindGraph>(
        { RemindGraph(world.core, refusing) },
        { RemindGraph(world.core, throwing) },
        { throw IllegalStateException("graph") }
      )
      for ((index, graph) in graphs.withIndex()) {
        run(bridge(graph), "clear", emptyList(), index)
      }
      assertEquals((0..2).map { "{\"id\":$it,\"method\":\"remind.clear\",\"ok\":false,\"code\":\"busy\"}" }, replies)
      assertTrue(world.fs.log.isEmpty())
    } finally {
      world.close()
    }
  }

  @Test
  fun n13ACallThatThrowsOnTheWorkerAnswersIo() {
    val world = World()
    try {
      world.fs.failRead = { throw OutOfMemoryError("x") }
      run(bridge { RemindGraph(world.core, FakeWorker()) }, "clear", emptyList(), 9)
      assertEquals(listOf("{\"id\":9,\"method\":\"remind.clear\",\"ok\":false,\"code\":\"io\"}"), replies)
      assertEquals(listOf(REMIND_LOG_BRIDGE), logs.toList())
    } finally {
      world.close()
    }
  }

  @Test
  fun n13AskPermissionAsksOnceAndAnswersOnlyAnId() {
    val bridge = bridge { throw IllegalStateException("no graph is needed") }
    run(bridge, "askPermission", emptyList(), null)
    assertEquals(1, asked)
    assertTrue(replies.isEmpty())
    run(bridge, "askPermission", emptyList(), 2)
    assertEquals(2, asked)
    assertEquals(listOf("{\"id\":2,\"method\":\"remind.askPermission\",\"ok\":true}"), replies)
    run(RemindBridge({ throw IllegalStateException("x") }, { throw IllegalStateException("x") }) { logs.add(it) },
      "askPermission", emptyList(), 3)
    assertEquals("{\"id\":3,\"method\":\"remind.askPermission\",\"ok\":true}", replies.last())
  }

  @Test
  fun n13TheReplyCarriesOutcomesWithAndWithoutAReason() {
    val reply = RemindSyncReply.Ok(
      listOf("p\"1"),
      listOf(
        RemindOutcome("a", REMIND_STATE_NOTIFIED, null, 5, 4),
        RemindOutcome("b", REMIND_STATE_MISSED, REMIND_REASON_OFF, 7, 6)
      ),
      false
    )
    assertEquals(
      "{\"id\":1,\"method\":\"remind.sync\",\"ok\":true,\"pending\":[\"p\\\"1\"],\"outcomes\":[" +
        "{\"key\":\"a\",\"state\":\"notified\",\"at\":5,\"slotAt\":4}," +
        "{\"key\":\"b\",\"state\":\"missed\",\"reason\":\"reminders-off\",\"at\":7,\"slotAt\":6}],\"allowed\":false}",
      encodeRemindReply(1, "sync", RemindResult.Synced(reply))
    )
  }

  @Test
  fun aPageWithoutTheChannelClearsTheNativeReminders() {
    val world = World()
    try {
      world.sync(Spec("a", world.clock.now + HOUR))
      clearRemindForLegacy({ RemindGraph(world.core, FakeWorker()) }) { logs.add(it) }
      assertTrue(world.itemKeys().isEmpty())
      assertNull(world.alarm.current)
      assertTrue(logs.isEmpty())
    } finally {
      world.close()
    }
  }

  @Test
  fun aLegacyClearThatCannotRunOrFailsOnlyLogs() {
    val world = World()
    try {
      world.sync(Spec("a", world.clock.now + HOUR))
      clearRemindForLegacy({ RemindGraph(world.core, FakeWorker(accept = false)) }) { logs.add(it) }
      clearRemindForLegacy({ throw IllegalStateException("graph") }) { logs.add(it) }
      world.fs.failWrite = { true }
      clearRemindForLegacy({ RemindGraph(world.core, FakeWorker()) }) { logs.add(it) }
      assertEquals(List(3) { REMIND_LOG_LEGACY }, logs.toList())
      assertEquals(listOf("a"), world.itemKeys())
    } finally {
      world.close()
    }
  }
}
