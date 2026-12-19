package io.github.yor42.risutanium

import java.io.File
import java.nio.file.Files
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

private class RegistrationWorker : SchedWorker {
  override fun post(task: () -> Unit): Boolean {
    task()
    return true
  }
}

// K-T15 and AS-17: schedStateWith registers the sender and the resolver with no I/O, resolves the vault
// only at send time, and a production-built bridge stays dormant over the registered state.
class SchedRegistrationTest {
  private lateinit var dir: File
  private val clock = TestClock(T_S1 + 1000)
  private val vaultCalls = AtomicInteger()
  private val vault = FakeVault()
  private val notice = FakeNotice()
  private val transport = FakeTransport()
  private val logs = CopyOnWriteArrayList<String>()

  @Volatile
  private var visible = false

  @Before
  fun setUp() {
    dir = Files.createTempDirectory("sched-registration").toFile()
  }

  @After
  fun tearDown() {
    dir.deleteRecursively()
  }

  private val root get() = dir.path.replace('\\', '/')

  private fun wire() = SchedWiring(
    {
      vaultCalls.incrementAndGet()
      vault
    },
    { visible },
    notice,
    transport,
    { logs.add(it) }
  )

  private fun build(): SchedState = schedStateWith(
    FileFsOps { },
    FileOutboxFs { },
    root,
    { text -> try { Base64.getDecoder().decode(text) } catch (e: IllegalArgumentException) { null } },
    wire(),
    clock,
    "INC1"
  )

  private fun entryJson(): String {
    val envelope = Base64.getEncoder().encodeToString(VaultEnvelope.seal(ByteArray(8) { 1 }, ByteArray(44) { 2 }))
    return """{"kind":"run","exec":"e1","rev":"r1","arm":{"hv":1,"hash":"h","at":$T_ARM},"stamp":"s","conversationId":"c1","text":"hi","preset":null,"slots":[{"key":"$T_K1","at":$T_S1}],"prepAt":400,"request":{"format":"openai","method":"POST","url":"https://reg.invalid/v1","headers":{"Authorization":"Bearer $SCHED_KEY_PLACEHOLDER"},"body":"{}"},"credential":{"envelope":"$envelope","placement":{"kind":"bearer","name":"Authorization"}},"maxTokens":100,"promptTokensEstimate":10,"convAllowance":0,"notice":{"title":"t","publicTitle":"p"}}"""
  }

  // K-T15, MK-12: the sender and the resolver are registered, over the one outbox of the state.
  @Test
  fun buildingTheStateRegistersTheSenderAndTheResolver() {
    val state = build()
    assertTrue(state.runSender is SchedSender)
    assertTrue(state.verdictResolver is SchedRecordResolver)
    assertNotNull(state.outbox)
    assertEquals("INC1", state.incarnation)
  }

  // K-T15, MK-30: nothing is read or written and no port is used while the state is built.
  @Test
  fun buildingTheStateTouchesNoFileAndNoPort() {
    build()
    assertEquals(0, dir.listFiles()!!.size)
    assertEquals(0, vaultCalls.get())
    assertEquals(0, vault.calls.get())
    assertTrue(notice.posts.isEmpty())
    assertTrue(transport.calls.isEmpty())
    assertTrue(logs.isEmpty())
  }

  // K-T15, MK-30: the registered sender takes the vault, the visibility, the transport and the notifier
  // from the wiring, and asks for the vault only when it sends.
  @Test
  fun theRegisteredSenderUsesTheWiredPortsAndResolvesTheVaultAtSendTime() {
    val state = build()
    assertEquals(0, vaultCalls.get())
    val (outcome, granted, owner) = sendThroughTheRegisteredSender(state)
    assertEquals(SCHED_STATE_DONE, outcome.state)
    assertEquals(1, vaultCalls.get())
    assertEquals(1, vault.calls.get())
    assertEquals(1, transport.calls.size)
    assertEquals(listOf(Triple(SchedRecordKey.of("a", T_K1, T_S1, 1), "t", "p")), notice.posts.toList())
    assertTrue(File(root + "/sched/outbox/native-reply/r").isDirectory)
    // The resolver reads the record the sender wrote: both sit over the one outbox of the state.
    val candidate = SweepCandidate(granted.claimKey, "a", T_K1, T_S1, 1, granted.recordKey, owner, "")
    assertEquals(RecordVerdict.SUCCESS, state.verdictResolver!!.verdict(candidate))
  }

  // The wired visibility decides the notice: a visible page gets none.
  @Test
  fun theRegisteredSenderReadsTheWiredVisibility() {
    val state = build()
    visible = true
    val (outcome, _, _) = sendThroughTheRegisteredSender(state)
    assertEquals(SCHED_STATE_DONE, outcome.state)
    assertTrue(notice.posts.isEmpty())
  }

  private fun sendThroughTheRegisteredSender(state: SchedState): Triple<SendOutcome, ClaimResult.Granted, SchedOwner> {
    val sync = state.due.sync("""{"switch":{"on":true},"entries":{"a":${entryJson()}}}""")
    assertTrue(sync is SyncResult.Ok)
    val owner = SchedOwner(SCHED_HOST_JOB, "INC1", "job-1")
    val granted = state.claims.claim(owner, "a", T_K1, T_S1, "r1", "h", clock.now()) as ClaimResult.Granted
    val ready = state.due.read() as DueRead.Ready
    val context = RunContext(
      granted.claimKey,
      owner,
      ready.entries["a"]!!,
      granted.recordKey,
      java.util.concurrent.atomic.AtomicBoolean(false),
      false,
      { attempt, tokens -> state.claims.noteAttempt(granted.claimKey, owner, attempt, tokens) },
      "a",
      T_K1,
      T_S1,
      clock.now(),
      ready.caps
    )
    transport.thenStatus(200, "data: ok\n\n")
    return Triple(state.runSender!!.send(context), granted, owner)
  }

  // The one outbox of the state is the one the resolver reads.
  @Test
  fun theResolverReadsTheOutboxOfTheState() {
    val state = build()
    val outbox = state.outbox!!
    assertSame(outbox, state.outbox)
    val candidate = SweepCandidate(SchedClaims.claimKeyOf("a", T_K1, T_S1), "a", T_K1, T_S1, 1, null, null, "")
    val verdict = state.verdictResolver!!.verdict(candidate)
    assertEquals(RecordVerdict.OTHER, verdict)
    assertEquals(0, dir.listFiles()!!.size)
  }

  // AS-17, INV-10: the bridge the activity builds, over a state with the sender registered, answers
  // `dormant` and leaves no file.
  @Test
  fun aProductionBuiltBridgeOverTheRegisteredStateAnswersDormantAndLeavesNoFile() {
    val state = build()
    assertNotNull(state.runSender)
    val rearms = CopyOnWriteArrayList<RearmReason>()
    val bridge = SchedBridge({ state }, { RegistrationWorker() }, { rearms.add(it) }, { }, { logs.add(it) })
    val answered = CopyOnWriteArrayList<String>()
    bridge.run(BridgeCommand.SchedSync(1, """{"switch":{"on":true},"entries":{"a":${entryJson()}}}""")) { answered.add(it) }
    assertEquals(listOf("""{"id":1,"method":"sched.sync","ok":false,"code":"dormant"}"""), answered.toList())
    assertEquals(0, dir.listFiles()!!.size)
    assertTrue(rearms.isEmpty())
    assertNull(File(root + "/sched").takeIf { it.exists() })
    assertFalse(File(root + "/sched/install.json").exists())
  }
}
