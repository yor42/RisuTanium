package io.github.yor42.risutanium

import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

// The process-wide state of the native scheduled-run store: the one lock, the stores, the incarnation and
// the in-memory sets. Plain Kotlin with no android imports; the platform shell supplies the file system,
// the base64 decoder and the clock through SchedProcess.configure.
//
//   - One ReentrantLock guards the files and every in-memory set below (I-L1). The main thread never takes
//     it, no port, resolver or sender is called while it is held, and runLive is an atomic outside it.
//   - The incarnation is one random 32-hex id per process, created when the state is first touched.
//   - The run sender and the record-verdict resolver are registered through the same lazy initialisation
//     (schedStateWith), never from an activity. Registering them touches no file and no Keystore: the
//     vault is resolved when a send needs it. Whether the page may sync is a separate switch
//     (SCHED_SYNC_OPEN, open): `sync` answers `dormant` while no sender is registered, and a bridge built
//     with `syncOpen = false` also keeps every entry out of the store, so no claim is granted and nothing
//     is written, and an abandoned claim reads OTHER.

// What a send reads and reports. `gate` is noteAttempt for this claim: it is called immediately before
// each attempt's record is opened, attempt 1 included.
class RunContext(
  val claimKey: String,
  val owner: SchedOwner,
  val entry: DueEntry,
  val recordKey: String,
  val abort: AtomicBoolean,
  val expedited: Boolean,
  val gate: (attempt: Long, usedTokens: Long) -> GateResult,
  // The occurrence and its entry's facts, from the claim the executor just won. The defaults are inert
  // values for a caller that does not supply them.
  val id: String = entry.id,
  val slot: String = "",
  val slotAt: Long = 0L,
  val startedAt: Long = 0L,
  val caps: SchedCaps = SchedCapsReader.of(null)
)

// The result of one send: the terminal state and reason to settle with and the tokens it used.
class SendOutcome(val state: String, val reason: String?, val usedTokens: Long)

// Runs on the job thread only (never the sched worker). A throw settles the claim `failed: interrupted`.
fun interface RunSender {
  fun send(context: RunContext): SendOutcome
}

class SchedState(
  fs: FsOps,
  noBackupDir: String,
  base64: (String) -> ByteArray?,
  val clock: SchedClock = SystemSchedClock,
  val incarnation: String = randomInstallId(),
  val lock: ReentrantLock = ReentrantLock(),
  // The one per-process outbox; null only where no outbox is wired. The outbox mutex is never held while
  // taking `lock`.
  val outbox: SchedOutbox? = null
) {
  val store = SchedStore(fs, noBackupDir, lock)

  // Guarded by `lock`.
  val examined = HashSet<String>()
  val deferredUntil = HashMap<String, Long>()
  val busy = HashSet<String>()
  var enqueueBackoffUntil: Long = 0L

  // Outside the lock: true from the job's start until its end.
  val runLive = AtomicBoolean(false)

  // The abort flag of every live run; a clear sets them all. Outside the lock.
  val liveAborts: MutableSet<AtomicBoolean> = CopyOnWriteArraySet()

  @Volatile
  var runSender: RunSender? = null
    private set

  @Volatile
  var verdictResolver: RecordVerdictResolver? = null
    private set

  val claims: SchedClaims = SchedClaims(store, { due.read() }, clock, incarnation, { verdictResolver })
  val due: SchedDue = SchedDue(store, claims, base64, { clock.now() })

  fun registerRunSender(sender: RunSender?) {
    runSender = sender
  }

  fun registerVerdictResolver(resolver: RecordVerdictResolver?) {
    verdictResolver = resolver
  }

  // The page's instance id; page-owned claims of any other instance of this incarnation are abandoned
  // from here on.
  fun registerPageInstance(instance: String): SweepResult = claims.registerPageInstance(instance, clock.now())

  fun <T> withStoreLock(block: () -> T): T = lock.withLock { block() }
}

// The platform pieces the sender needs, handed over as lazy ports so that building the state reads no
// Keystore and creates no channel. `vault` is called for each send; `visible` is read at send time.
class SchedWiring(
  val vault: () -> SchedVault,
  val visible: () -> Boolean,
  val notice: SchedNotice,
  val transport: SchedTransport,
  val log: (String) -> Unit
)

// Builds the process state and registers the run sender and the record-verdict resolver. Pure: no file is
// read or written, no Keystore is touched and no notification channel is created here. The incarnation is
// also the outbox nonce.
fun schedStateWith(
  fs: FsOps,
  outboxFs: OutboxFs,
  dir: String,
  base64: (String) -> ByteArray?,
  wire: SchedWiring,
  clock: SchedClock = SystemSchedClock,
  incarnation: String = randomInstallId(),
  lock: ReentrantLock = ReentrantLock()
): SchedState {
  val outbox = SchedOutbox(outboxFs, SchedOutbox.rootUnder(dir), incarnation, { clock.now() })
  val state = SchedState(fs, dir, base64, clock, incarnation, lock, outbox)
  state.registerRunSender(SchedSender(state, outbox, wire.vault, wire.visible, wire.transport, wire.notice, log = wire.log))
  state.registerVerdictResolver(SchedRecordResolver(outbox))
  return state
}

// The lazy process-wide holder. The platform shell configures a factory once; the state is built on the
// first touch and kept for the life of the process.
object SchedProcess {
  private var factory: (() -> SchedState)? = null
  private var instance: SchedState? = null

  @Synchronized
  fun configure(factory: () -> SchedState) {
    if (instance == null) this.factory = factory
  }

  // The state, or null when no factory is configured.
  @Synchronized
  fun state(): SchedState? {
    instance?.let { return it }
    val build = factory ?: return null
    return build().also { instance = it }
  }

  @Synchronized
  fun resetForTest() {
    factory = null
    instance = null
  }
}
