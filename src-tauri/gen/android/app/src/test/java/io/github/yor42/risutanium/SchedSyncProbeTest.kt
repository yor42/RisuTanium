package io.github.yor42.risutanium

import java.io.File
import java.nio.file.Files
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

private class ProbeInlineWorker : SchedWorker {
  override fun post(task: () -> Unit): Boolean {
    task()
    return true
  }
}

// The page's probe reads the host's answer to `sync` with the text `probe`, which is not a JSON patch. An open host (a sender
// registered and sync open, as in production) rejects it as `bad-patch` before it takes the lock and touches no file; a
// closed one (no sender, or the `syncOpen = false` seam) answers `dormant` before any file access. The page opens its claims on `bad-patch` only, so these answers are its whole premise.
class SchedSyncProbeTest {
  private lateinit var dir: File
  private val clock = TestClock(T_S1 + 1000)
  private val logs = CopyOnWriteArrayList<String>()
  private val events = CopyOnWriteArrayList<String>()
  private val answers = CopyOnWriteArrayList<String>()

  @Before
  fun setUp() {
    dir = Files.createTempDirectory("sched-probe").toFile()
  }

  @After
  fun tearDown() {
    dir.deleteRecursively()
  }

  private val root get() = dir.path.replace('\\', '/')

  // The state as the activity builds it: the sender and the resolver are registered with no I/O.
  private fun state(): SchedState = schedStateWith(
    FileFsOps { },
    FileOutboxFs { },
    root,
    { text -> try { Base64.getDecoder().decode(text) } catch (e: IllegalArgumentException) { null } },
    SchedWiring({ FakeVault() }, { false }, FakeNotice(), FakeTransport(), { logs.add(it) }),
    clock,
    "INC1"
  )

  private fun bridge(current: SchedState, syncOpen: Boolean): SchedBridge =
    if (syncOpen) {
      SchedBridge({ current }, { ProbeInlineWorker() }, { events.add("rearm:$it") }, { events.add("afterClear") }, { logs.add(it) }, syncOpen = true)
    } else {
      SchedBridge({ current }, { ProbeInlineWorker() }, { events.add("rearm:$it") }, { events.add("afterClear") }, { logs.add(it) }, syncOpen = false)
    }

  private fun probe(bridge: SchedBridge, id: Int): String {
    bridge.run(BridgeCommand.SchedSync(id, "probe")) { answers.add(it) }
    return answers.last()
  }

  private fun nothingTouched() {
    assertEquals(0, dir.listFiles()!!.size)
    assertTrue(events.isEmpty())
    assertTrue(logs.isEmpty())
  }

  // An open host answers bad-patch and writes no file, takes no re-arm and logs nothing.
  @Test
  fun anOpenHostAnswersBadPatchAndWritesNothing() {
    val state = state()
    assertTrue(state.runSender != null)
    assertEquals("""{"id":1,"method":"sched.sync","ok":false,"code":"bad-patch"}""", probe(bridge(state, true), 1))
    nothingTouched()
  }

  // K-T7: the bridge the activity builds (default `syncOpen`) over the registered state answers bad-patch, so the
  // page's probe opens its claims on the production host; no file is written.
  @Test
  fun theProductionBuiltBridgeAnswersBadPatchAndWritesNothing() {
    val state = state()
    assertTrue(state.runSender != null)
    val production = SchedBridge({ state }, { ProbeInlineWorker() }, { events.add("rearm:$it") }, { events.add("afterClear") }, { logs.add(it) })
    assertEquals("""{"id":6,"method":"sched.sync","ok":false,"code":"bad-patch"}""", probe(production, 6))
    nothingTouched()
  }

  // The test seam closes sync explicitly: the same state answers dormant, whatever is registered.
  @Test
  fun aClosedHostAnswersDormantAndWritesNothing() {
    val state = state()
    assertTrue(state.runSender != null)
    assertEquals("""{"id":2,"method":"sched.sync","ok":false,"code":"dormant"}""", probe(bridge(state, false), 2))
    nothingTouched()
  }

  // An open bridge over a state with no sender is dormant as well: the page never opens on `bad-patch` without a sender.
  @Test
  fun anOpenBridgeWithoutASenderAnswersDormant() {
    val bare = SchedState(FileFsOps { }, root, { null }, clock, "INC1", java.util.concurrent.locks.ReentrantLock(), null)
    assertEquals("""{"id":3,"method":"sched.sync","ok":false,"code":"dormant"}""", probe(bridge(bare, true), 3))
    nothingTouched()
  }

  // The probe text is not echoed, and a second probe answers the same: it has no effect to repeat.
  @Test
  fun theProbeIsRepeatableAndEchoesNothing() {
    val bridge = bridge(state(), true)
    val first = probe(bridge, 4)
    val second = probe(bridge, 5)
    assertFalse(first.contains("probe"))
    assertEquals(first.replace("\"id\":4", "\"id\":5"), second)
    nothingTouched()
  }
}
