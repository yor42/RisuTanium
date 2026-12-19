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
//   - The run sender and the record-verdict resolver are registered through the same lazy initialisation,
//     never from an activity. No production build registers either: without a sender no claim is granted
//     and nothing is written, and an abandoned claim reads OTHER.

// What a send reads and reports. `gate` is noteAttempt for this claim: it is called immediately before
// each attempt's record is opened, attempt 1 included.
class RunContext(
  val claimKey: String,
  val owner: SchedOwner,
  val entry: DueEntry,
  val recordKey: String,
  val abort: AtomicBoolean,
  val expedited: Boolean,
  val gate: (attempt: Long, usedTokens: Long) -> GateResult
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
  val lock: ReentrantLock = ReentrantLock()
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
