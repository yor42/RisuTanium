package io.github.yor42.risutanium

// The keep-alive notification's content and display rules (contract v2). Plain Kotlin with no android
// imports, like BridgeScope.kt and ReplyNotificationsPolicy.kt, so the parse, the display machine and
// the plan run in JVM tests; KeepAliveService only applies a plan to a notification builder.
//
// The page owns what the notice says and sends every title already localised, so native holds no
// strings of its own, except the native restore line, whose three Android resources the service formats
// (restoreNoticePlan takes the title and the stalled text as given). Native owns two things: the native restore card (below) and
// the Stopping state, which begins on the Stop tap
// itself (no round trip to the page) and ends when the page reports the stoppable work gone. While the
// app is in the foreground a timeout also ends it, so a Stop that did not take never leaves a user who
// can see the app without a control; in the background Stopping has no timeout. When native itself
// cancelled the chat's in-flight request on the Stop tap (MC-1435), Stopping shows Stopped at once with
// no button and no timeout (MC-1470). That Stopped stays until the work ends: a page notice without
// stoppable work never replaces it (MC-1496). It clears when the app comes to the front, and the
// cancelled work's later Stopped outcome then shows nothing (MC-1497). Native also drops a Generating
// count line the page has not refreshed for a few seconds while the app is hidden (MC-1450).

const val KEEP_ALIVE_ACCENT_COLOR = 0xFF587BFF.toInt()

// How long the page may send no notice while the app is hidden before native drops the count line. A
// page hidden for about a minute is frozen and cannot clear the line itself (MC-1450). The page
// refreshes the count at most once a second, and only when it changed, so 5 s is five missed refreshes.
// This is a technical choice.
const val COUNT_STALE_MS = 5000L

// How long Stopping waits, while the app is in the foreground, for the stoppable work to end before the
// Stop action returns.
const val STOPPING_TIMEOUT_MS = 10000L

// The first Android with an authenticated notification action (Android 12).
private const val AUTHENTICATED_ACTION_SDK = 31

private const val MAX_TITLE_LENGTH = 256
private const val MAX_TEXT_LENGTH = 512
private const val MAX_TARGET_ID_LENGTH = 200

enum class NoticeState(val wire: String) {
  GENERATING("generating"),
  SPEAKING("speaking"),
  IMAGE("image"),
  TRANSLATING("translating"),
  WORKING("working"),
  SAVE_PENDING("savePending"),
  FINISHING("finishing"),
  STOPPED("stopped"),
  FAILED("failed");

  companion object {
    fun of(wire: String): NoticeState? = values().firstOrNull { it.wire == wire }
  }
}

data class NoticeIdentity(val key: String, val name: String)

data class NoticeTarget(val chaId: String, val chatId: String)

// One notice from the page. startedAtMs is null when no chronometer is wanted. avatar is a thumbnail
// data URL the page sends once per identity key and service; the service decodes it and keeps the
// bitmap by key for the notices that follow.
data class KeepAliveNotice(
  val state: NoticeState,
  val title: String,
  val text: String,
  val startedAtMs: Long?,
  val stopLabel: String,
  val publicTitle: String,
  val stoppingTitle: String,
  val stoppedTitle: String,
  val identity: NoticeIdentity?,
  val avatar: String?,
  val target: NoticeTarget?
) {
  // The page sends a Stop label only for the two states with stoppable work; native also checks the
  // state, so a label on any other state never shows an action.
  val stoppable: Boolean
    get() = stopLabel.isNotEmpty() && (state == NoticeState.GENERATING || state == NoticeState.SPEAKING)
}

// Cuts at a character count without splitting a surrogate pair.
private fun capped(value: String, max: Int): String {
  if (value.length <= max) return value
  val end = if (Character.isHighSurrogate(value[max - 1])) max - 1 else max
  return value.substring(0, end)
}

internal fun stringOf(value: Any?, max: Int): String = if (value is String) capped(value, max) else ""

private fun identityOf(value: Any?): NoticeIdentity? {
  if (value !is Map<*, *>) return null
  val key = value["key"] as? String ?: return null
  if (key.isEmpty()) return null
  return NoticeIdentity(capped(key, MAX_TITLE_LENGTH), stringOf(value["name"], MAX_TITLE_LENGTH))
}

// Shared with the native reply arm, so one chat reads as the same target (null included) on the card and
// in the arm.
internal fun targetOf(value: Any?): NoticeTarget? {
  if (value !is Map<*, *>) return null
  val chaId = value["chaId"] as? String ?: return null
  val chatId = value["chatId"] as? String ?: return null
  if (chaId.isEmpty() || chatId.isEmpty()) return null
  if (chaId.length > MAX_TARGET_ID_LENGTH || chatId.length > MAX_TARGET_ID_LENGTH) return null
  return NoticeTarget(chaId, chatId)
}

// A notice from the page's parsed JSON object. Null when the version is not 2 or the state is
// unknown: the caller then treats the payload as malformed. Strings are capped; a start time that is
// not a finite positive number hides the chronometer; an identity or target that does not fit is
// dropped without rejecting the rest.
fun parseKeepAliveNotice(map: Map<String, Any?>): KeepAliveNotice? {
  val version = (map["v"] as? Number)?.toDouble() ?: return null
  if (version != 2.0) return null
  val state = (map["state"] as? String)?.let { NoticeState.of(it) } ?: return null
  val startedAt = (map["startedAt"] as? Number)?.toDouble()
  return KeepAliveNotice(
    state = state,
    title = stringOf(map["title"], MAX_TITLE_LENGTH),
    text = stringOf(map["text"], MAX_TEXT_LENGTH),
    startedAtMs = if (startedAt != null && startedAt.isFinite() && startedAt > 0.0) startedAt.toLong() else null,
    stopLabel = stringOf(map["stopLabel"], MAX_TITLE_LENGTH),
    publicTitle = stringOf(map["publicTitle"], MAX_TITLE_LENGTH),
    stoppingTitle = stringOf(map["stoppingTitle"], MAX_TITLE_LENGTH),
    stoppedTitle = stringOf(map["stoppedTitle"], MAX_TITLE_LENGTH),
    identity = identityOf(map["identity"]),
    avatar = map["avatar"] as? String,
    target = targetOf(map["target"])
  )
}

// What a Stop tap did to the display.
enum class StopTap {
  // The display entered Stopping; the caller forwards the stop to the page. The timeout follows from
  // takeTimerChange.
  ENTERED,

  // Already Stopping: a stale tap, ignored.
  STALE,

  // No v2 stoppable notice is showing (a v1 notice, or no stoppable work): the stop is forwarded as
  // it always was.
  PLAIN
}

// What the service should do with its single Stopping timer.
enum class TimerChange { NONE, ARM, CANCEL }

// Where a Generating notice's count line comes from. The page's line is the only source today. A native
// count for known formats (MC-1452) would be a further case that replaces Dropped. The plan takes the
// line as a value and uses an exhaustive when, so a new source must be handled where the line is shown.
sealed class CountLine {
  object Page : CountLine()
  object Dropped : CountLine()
}

// What the Stop tap's delivery did. IGNORED: a stale tap, nothing sent. NO_PAGE: no live page could act
// on the stop. DELIVERED: the page was told and native cancelled nothing. CONFIRMED: the page was told
// and native then cancelled at least one of the chat's in-flight requests.
enum class StopDelivery { IGNORED, NO_PAGE, DELIVERED, CONFIRMED }

// The delivery of one Stop tap. The page is told first and native cancels the chat's requests after it,
// in the same main-thread turn, so the native cancel only ever follows a stop the page received. A
// failed page call cancels nothing. Only an entered tap on Generating work cancels natively: a stale
// tap, a v1 notice and speech never do.
fun deliverStopTap(
  tap: StopTap,
  display: KeepAliveDisplay,
  callPage: () -> Boolean,
  cancelChatStreams: () -> Int
): StopDelivery {
  if (tap == StopTap.STALE) return StopDelivery.IGNORED
  if (!callPage()) return StopDelivery.NO_PAGE
  if (tap != StopTap.ENTERED || !display.nativeCancelWanted()) return StopDelivery.DELIVERED
  return if (display.nativeCancelled(cancelChatStreams())) StopDelivery.CONFIRMED else StopDelivery.DELIVERED
}

// Whether a count line that is shown (null before any notification was built) no longer matches what the
// display wants, so the service must repost.
fun countLineRepostWanted(shownLine: CountLine?, display: KeepAliveDisplay): Boolean =
  shownLine != null && shownLine != display.countLine()

// What the service reposts when the app's visibility changes: the display's own change (a Stopped card
// cleared at the return, MC-1497) wins over a restored count line (MC-1450); NONE when neither applies.
enum class ForegroundRepost { NONE, STOPPED_CLEARED, COUNT_LINE }

fun foregroundRepost(cleared: Boolean, shownLine: CountLine?, display: KeepAliveDisplay): ForegroundRepost =
  when {
    cleared -> ForegroundRepost.STOPPED_CLEARED
    countLineRepostWanted(shownLine, display) -> ForegroundRepost.COUNT_LINE
    else -> ForegroundRepost.NONE
  }

// The diagnostic name of a page notice's state, only when it differs from the previous page notice's
// state; null when nothing is to be logged. It is a state name, never a title, name or text.
fun pageStateToLog(previous: NoticeState?, notice: KeepAliveNotice): String? =
  if (previous == notice.state) null else notice.state.wire

// The delay of the next count check. It is null when no check is wanted: the line is not applicable, or
// it is due and no notification shows its count (already shown dropped, or none built yet). A due line
// that is still shown with its count gets an immediate check, so a check never stalls between two
// clock readings and never repeats after the drop is shown.
fun countTimerDelayMs(shownLine: CountLine?, display: KeepAliveDisplay): Long? =
  display.countDelayMs()?.takeIf { it > 0L || shownLine == CountLine.Page }

// The notice being shown and whether native is in Stopping. foreground is whether the app is visible to
// the user. clock is a monotonic millisecond clock for the count line's staleness. Every method runs on
// the main thread.
class KeepAliveDisplay(
  foreground: Boolean = true,
  private val clock: () -> Long = { System.nanoTime() / 1_000_000L }
) {
  private var shown: KeepAliveNotice? = null
  private var timerArmed = false
  private var lastPageNoticeAtMs = 0L

  // The page's latest notice. The page sends an unchanged save-pending notice only once, so native keeps
  // it to show what remains when a confirmed Stopped clears (MC-1497).
  private var lastPage: KeepAliveNotice? = null

  // The stoppable notice native confirmed a cancel for: the work a later update is recognised against.
  private var cancelledWork: KeepAliveNotice? = null

  // A confirmed Stopped was cleared at the return: the cancelled work's leftovers (its stale updates and
  // its Stopped outcome) show nothing, until new work, an outcome or a reset (MC-1497).
  private var clearedStop = false

  // The page's closing outcome is its latest message (MC-1508). Every outcome sets it, an unreadable one
  // and every branch included; every page notice and a reset clear it, so new work never reads as closed.
  private var closed = false

  // Native cancelled the chat's request on this Stopping: the display shows Stopped with no timer until
  // the work's outcome, new stoppable work, a reset or the return to the app ends it (MC-1470, MC-1496,
  // MC-1497). A page notice without stoppable work does not end it.
  var cancelConfirmed: Boolean = false
    private set

  var foreground: Boolean = foreground
    private set

  var stopping: Boolean = false
    private set

  // Whether the last outcome call was the cancelled work's Stopped outcome, hidden after the clear. It
  // is for the service's diagnostic log only.
  var outcomeHidden: Boolean = false
    private set

  // The app became visible or hidden. Whether that changes the timer is answered by takeTimerChange.
  // Only the hidden-to-visible transition clears, and only a Stopped card: the confirmed one (the work's
  // outcome not yet in) or the closing one the outcome already showed (MC-1497). It leaves an unconfirmed
  // Stopping (MC-1435), Failed and every other state untouched. The card then shows the page's last
  // notice when that is neither stoppable nor Stopped (a pending save), else the neutral card. Returns
  // true when the display changed, so the service reposts.
  fun appForeground(visible: Boolean): Boolean {
    val becameVisible = visible && !foreground
    foreground = visible
    if (!becameVisible) return false
    val current = shown ?: return false
    if (stopping && cancelConfirmed) {
      stopping = false
      cancelConfirmed = false
      clearedStop = true
      val page = lastPage
      shown = if (page != null && !page.stoppable && page.state != NoticeState.STOPPED) page else neutralFrom(current)
      return true
    }
    if (!stopping && current.state == NoticeState.STOPPED) {
      shown = neutralFrom(current)
      return true
    }
    return false
  }

  // The service ends now (MC-1508): the app is in front, the page's closing outcome is its latest message
  // and the card is the app name only, exactly the card neutralFrom builds. In front is the process
  // lifecycle's STARTED state, which lags a real hide by up to 700 ms. A hidden app does not end early,
  // because the linger and the page's hidden-save hold keep the service for a hidden save; Stopping
  // (MC-1435), Stopped, Failed, Finishing, a pending save and every work card never end early. It tests
  // the shown card, so a clear and a swallowed Stopped outcome both qualify.
  // Limitation (MC-1508, MC-1511): a stopped reply that finishes on screen holds no hidden-save token, so
  // its pending save is covered by neither the linger nor a hold once this ends the service; a Home press
  // before that save has landed (its 500 ms debounce plus the write) runs it without a foreground service.
  fun endWanted(): Boolean {
    val current = shown ?: return false
    return foreground && !stopping && closed && current == neutralFrom(current)
  }

  // The timer is wanted exactly while Stopping, in the foreground and not confirmed cancelled by native
  // (a confirmed cancel shows Stopped, which has nothing to time out). Returns the one step that brings
  // the service's timer in line with that, and records it, so a repeated event or a stale tap while a
  // timer is pending never restarts it.
  fun takeTimerChange(): TimerChange {
    val wanted = stopping && foreground && !cancelConfirmed
    if (wanted && !timerArmed) {
      timerArmed = true
      return TimerChange.ARM
    }
    if (!wanted && timerArmed) {
      timerArmed = false
      return TimerChange.CANCEL
    }
    return TimerChange.NONE
  }

  // The v2 notice to show, or null when the service shows a v1 notice or none.
  fun current(): KeepAliveNotice? = shown

  // A v1 notice replaced the v2 one, or a v2 start could not be read.
  fun reset() {
    shown = null
    stopping = false
    cancelConfirmed = false
    lastPage = null
    cancelledWork = null
    clearedStop = false
    closed = false
    outcomeHidden = false
  }

  // A start or an update from the page. Only a page start or update refreshes the count line's clock
  // (MC-1450). The notice is always remembered as the page's latest.
  // - Confirmed Stopped: a notice without stoppable work changes nothing shown (MC-1496); a stoppable
  //   notice for the cancelled work only changes the data; a stoppable notice for other work is new work,
  //   which ends Stopped and shows.
  // - Unconfirmed Stopping (MC-1435): a stoppable notice only changes the data; a notice without
  //   stoppable work ends Stopping, in the background too.
  // - After the clear: a stoppable notice for the cancelled work is stale and shows nothing; other
  //   stoppable work is new work and ends the clear; a notice without stoppable work shows as the
  //   remaining work (MC-1497).
  // Returns true when Stopping ended.
  fun pageNotice(notice: KeepAliveNotice): Boolean {
    lastPage = notice
    closed = false
    lastPageNoticeAtMs = clock()
    if (stopping && cancelConfirmed) {
      if (!notice.stoppable) return false
      if (sameWork(notice, cancelledWork)) {
        shown = notice
        return false
      }
      shown = notice
      stopping = false
      cancelConfirmed = false
      cancelledWork = null
      return true
    }
    if (stopping) {
      shown = notice
      if (!notice.stoppable) {
        stopping = false
        return true
      }
      return false
    }
    if (clearedStop && notice.stoppable) {
      if (sameWork(notice, cancelledWork)) return false
      shown = notice
      clearedStop = false
      cancelledWork = null
      return false
    }
    shown = notice
    return false
  }

  fun stopTapped(): StopTap {
    val current = shown ?: return StopTap.PLAIN
    if (stopping) return StopTap.STALE
    if (!current.stoppable) return StopTap.PLAIN
    stopping = true
    cancelConfirmed = false
    return StopTap.ENTERED
  }

  // Native cancelling is wanted for an entered Stopping on Generating work that is not yet confirmed.
  // Speech and every other state have no native request to cancel.
  fun nativeCancelWanted(): Boolean = stopping && !cancelConfirmed && shown?.state == NoticeState.GENERATING

  // Records the count native's cancel returned. Only a positive count confirms: zero (nothing matched)
  // and a negative one (a failed call) leave Stopping as MC-1435 has it. Returns whether it confirmed.
  // A confirm records the stoppable notice it cancelled, so the work's later notices are recognised.
  fun nativeCancelled(count: Int): Boolean {
    if (!stopping || count <= 0) return false
    cancelConfirmed = true
    cancelledWork = shown
    clearedStop = false
    return true
  }

  // The count line to show. It is dropped exactly while the app is hidden, the notice is Generating with
  // a count, and the page has sent no notice for COUNT_STALE_MS. It does not look at Stopping: a Stopping
  // plan shows no numbers either way.
  fun countLine(): CountLine {
    val current = shown ?: return CountLine.Page
    if (foreground || current.state != NoticeState.GENERATING || current.text.isEmpty()) return CountLine.Page
    return if (clock() - lastPageNoticeAtMs >= COUNT_STALE_MS) CountLine.Dropped else CountLine.Page
  }

  // Milliseconds until the count line drops; 0 once it is due. Null when no drop applies: in the
  // foreground, while Stopping, when the notice is not Generating or has no count. While not Stopping,
  // for one clock value it is 0 exactly when countLine is Dropped.
  fun countDelayMs(): Long? {
    val current = shown ?: return null
    if (foreground || stopping || current.state != NoticeState.GENERATING || current.text.isEmpty()) return null
    return maxOf(0L, COUNT_STALE_MS - (clock() - lastPageNoticeAtMs))
  }

  // The timeout restores the notice the page last sent, with its Stop action. Returns true when it
  // changed the display. The timer that fired is no longer pending. It never ends Stopping while the
  // app is in the background or while native's cancel is confirmed.
  fun stopTimeout(): Boolean {
    timerArmed = false
    if (!foreground || cancelConfirmed) return false
    if (!stopping) return false
    stopping = false
    return true
  }

  // The closing notice that comes with the delayed stop; null when it could not be read. While
  // Stopping, the user's Stop decides what the work ended as: a stopped or failed notice shows as
  // sent, and a finishing one (or an unreadable one) shows Stopped, because the work ended after
  // the user's Stop. An unconfirmed Stopping that an image or a pending save ended earlier falls back to
  // its own state instead, so this rule applies only when the stoppable work is the last to end. Outside
  // Stopping the notice shows as sent, except after the clear (MC-1497): there the cancelled work's
  // Stopped outcome shows the neutral card instead, and a failed or finishing one shows as sent. Every
  // outcome after the clear ends it. Returns true when Stopping ended, in the background too.
  fun outcome(notice: KeepAliveNotice?): Boolean {
    val wasStopping = stopping
    outcomeHidden = false
    closed = true
    if (wasStopping) {
      val base = notice ?: shown
      shown = when {
        notice != null && (notice.state == NoticeState.STOPPED || notice.state == NoticeState.FAILED) -> notice
        base != null -> stoppedFrom(base)
        else -> null
      }
      stopping = false
    } else if (clearedStop) {
      if (notice != null) {
        if (notice.state == NoticeState.STOPPED) {
          shown = neutralFrom(shown ?: notice)
          outcomeHidden = true
        } else {
          shown = notice
        }
      }
      clearedStop = false
      cancelledWork = null
    } else if (notice != null) {
      shown = notice
    }
    cancelConfirmed = false
    return wasStopping
  }

  // Native ended a reply it announced while the app was hidden (the "Replied" or "Reply failed" notice
  // already posted): the Generating card of that chat becomes the closing card, with no Stop action and
  // no chronometer. It applies only to a plain Generating card of the same target, never during Stopping,
  // a confirmed Stopped or after the clear, so a Stop the user pressed keeps its own card. It is not the
  // page's outcome: it never sets closed and never replaces the page's latest notice, so the page's
  // closing outcome and the early end (MC-1508) behave as before. Returns whether the card changed.
  fun nativeOutcome(state: NoticeState, title: String, text: String, target: NoticeTarget?): Boolean {
    val current = shown ?: return false
    if (stopping || cancelConfirmed || clearedStop) return false
    if (current.state != NoticeState.GENERATING || current.target != target) return false
    shown = current.copy(
      state = state,
      title = title,
      text = text,
      startedAtMs = null,
      stopLabel = "",
      publicTitle = title
    )
    return true
  }

  // The same stoppable work as the cancelled one: same state, start and chat. The page gives each kind of
  // work its own start token, so a different start or state is new work.
  private fun sameWork(notice: KeepAliveNotice, work: KeepAliveNotice?): Boolean =
    work != null &&
      notice.state == work.state &&
      notice.startedAtMs == work.startedAtMs &&
      notice.target == work.target

  // The card after a Stopped clears with no other work to show: the app name only (the service falls
  // back to it for an empty title), with no name, avatar, target, chronometer or action. Native holds no
  // string of its own, so every text is empty.
  private fun neutralFrom(base: KeepAliveNotice): KeepAliveNotice =
    base.copy(
      state = NoticeState.FINISHING,
      title = "",
      text = "",
      startedAtMs = null,
      stopLabel = "",
      publicTitle = "",
      identity = null,
      avatar = null,
      target = null
    )

  // Keeps the base notice's identity and target, so the converted notice names the same chat a
  // stopped notice from the page would.
  private fun stoppedFrom(base: KeepAliveNotice): KeepAliveNotice {
    val title = base.stoppedTitle.ifEmpty { base.stoppingTitle }
    return base.copy(
      state = NoticeState.STOPPED,
      title = title,
      text = "",
      startedAtMs = null,
      stopLabel = "",
      publicTitle = title
    )
  }
}

// The public version a locked screen shows: the state title only, with the chronometer and the Stop
// action kept, never a name, text, icon or target.
data class PublicPlan(
  val title: String,
  val chronometer: Boolean,
  val whenMs: Long,
  val actionLabel: String?,
  val authRequired: Boolean
)

// The progress bar of a notification: determinate at value of max, or indeterminate.
data class NoticeProgress(val max: Int, val value: Int, val indeterminate: Boolean)

data class NoticePlan(
  val title: String,
  val text: String,
  val chronometer: Boolean,
  val whenMs: Long,
  val actionLabel: String?,
  // The Stop action needs the device unlocked.
  val authRequired: Boolean,
  val publicVersion: PublicPlan,
  // The key of the character whose avatar is the large icon, when the notice names one.
  val largeIconKey: String?,
  val target: NoticeTarget?,
  // The expanded text: the state line, then the live numbers line. Null when there are no numbers.
  val bigText: String?,
  // The bar the card shows; null for every page plan.
  val progress: NoticeProgress? = null
)

fun authRequiredFor(sdk: Int): Boolean = sdk >= AUTHENTICATED_ACTION_SDK

private val CHRONOMETER_STATES = setOf(
  NoticeState.GENERATING,
  NoticeState.SPEAKING,
  NoticeState.IMAGE,
  NoticeState.TRANSLATING,
  NoticeState.WORKING
)

private val REPLY_STATES = setOf(
  NoticeState.GENERATING,
  NoticeState.SPEAKING,
  NoticeState.STOPPED,
  NoticeState.FAILED
)

// What to show for a notice. Stopping shows the stopping title with no action and no chronometer. A
// reply state (and Stopping) that carries a named identity shows the name as the title and the state
// title as the text, the failed hint joined with " · ". The Stop action exists only for stoppable
// work and outside Stopping. The text of a generating notice is the live numbers line: it goes to the
// expanded text after the state line, and the collapsed view keeps the state line only. A Stopping
// whose cancel native confirmed (stopped) shows the Stopped title instead, in the public version too,
// and is otherwise the same plan. countLine decides only whether the numbers line is shown: a dropped
// line turns the expanded text to null and changes nothing else.
fun noticePlan(
  notice: KeepAliveNotice,
  stopping: Boolean,
  sdk: Int,
  stopped: Boolean = false,
  countLine: CountLine = CountLine.Page
): NoticePlan {
  val confirmedStopped = stopping && stopped
  val stateTitle = when {
    confirmedStopped -> notice.stoppedTitle.ifEmpty { notice.stoppingTitle }
    stopping -> notice.stoppingTitle
    else -> notice.title
  }
  val numbers = if (!stopping && notice.state == NoticeState.GENERATING) {
    when (countLine) {
      CountLine.Page -> notice.text
      CountLine.Dropped -> ""
    }
  } else {
    ""
  }
  val stateText = if (stopping || notice.state == NoticeState.GENERATING) "" else notice.text
  val identity = notice.identity
  val replyState = stopping || notice.state in REPLY_STATES
  val named = replyState && identity != null && identity.name.isNotEmpty()
  val title = if (named && identity != null) identity.name else stateTitle
  val text = if (!named) {
    stateText
  } else if (stateText.isEmpty()) {
    stateTitle
  } else {
    "$stateTitle · $stateText"
  }
  val chronometer = !stopping && notice.startedAtMs != null && notice.state in CHRONOMETER_STATES
  val whenMs = notice.startedAtMs ?: 0L
  val actionLabel = if (!stopping && notice.stoppable) notice.stopLabel else null
  val authRequired = authRequiredFor(sdk)
  val bigText = when {
    numbers.isEmpty() -> null
    named -> "$stateTitle\n$numbers"
    else -> numbers
  }
  return NoticePlan(
    title = title,
    text = text,
    chronometer = chronometer,
    whenMs = whenMs,
    actionLabel = actionLabel,
    authRequired = authRequired,
    publicVersion = PublicPlan(
      if (confirmedStopped) stateTitle else notice.publicTitle,
      chronometer,
      whenMs,
      actionLabel,
      authRequired
    ),
    largeIconKey = if (named && identity != null) identity.key else null,
    target = if (replyState) notice.target else null,
    bigText = bigText
  )
}

// The native restore line (MC-14440 to MC-14444): while a native .rtb restore copies, the card is this
// title-only plan whatever the page mirror holds. It is read from the restore job's own counters at every
// build and has no action, so the reply card and its Stop are hidden until the copy ends. When the counters
// stand still for RESTORE_STALL_MS the line is stalled and the card says the restore is waiting on the file.

// The delay between two checks of the restore line while one is shown.
const val RESTORE_LINE_MS = 2_000L

// The bar's range: one step per percent.
const val RESTORE_BAR_MAX = 100

// The line a restore copy shows; percent is null while the planned bytes are not known. stalled has no
// default and is part of equality, so entering or leaving a stall is a line change and reposts the card.
data class RestoreLine(val percent: Int?, val stalled: Boolean)

// How long the restore's counters may stand still before the card says the restore is waiting on the
// backup file (MC-14442 to MC-14445). A presentation state only: the copy, the wake lock and the deferred
// stop do not look at it. The bound is a technical choice. A moving copy changes the byte count at least
// once per piece, so a window this long needs every copy worker blocked at once. Known limitation: one
// large present-target read (its CRC check) or a stuck target write can also leave the count still and
// look stalled; the line then clears at the next byte change. The tests keep this at least 30 checks of
// RESTORE_LINE_MS: that factor is a floor of at least one minute, not a derived value. The line is already
// showing when the wake lock lets go
// after NATIVE_IMPORT_LOCK_TIMEOUT_MS, so the release changes nothing the card says; both rules react to
// the same change of the count: the one that takes the lock again clears the line.
const val RESTORE_STALL_MS = 300_000L

// Decides "stalled" from the restore job's counters at each feed. The window restarts whenever the pair
// (copied, planned) differs from the remembered one, including a new job whose count restarted, and a
// copy end (copied < 0) forgets the pair. The pair carries the planned bytes so a new job that starts at
// the old count still restarts; the residual is a whole new job planned to the same bytes between two
// feeds with no end seen, which shows one early line that clears at the first byte change. now must count
// deep sleep (SystemClock.elapsedRealtime on Android). A long gap between feeds, such as a sleeping
// device, counts toward the stall: the gap is not reset. Main thread only; nothing is persisted.
class RestoreStallTracker(private val now: () -> Long) {
  private var copied = -1L
  private var planned = -1L
  private var since = 0L

  fun observe(copied: Long, planned: Long): Boolean {
    if (copied < 0L) {
      this.copied = -1L
      this.planned = -1L
      return false
    }
    if (copied != this.copied || planned != this.planned) {
      this.copied = copied
      this.planned = planned
      since = now()
      return false
    }
    return now() - since >= RESTORE_STALL_MS
  }
}

// The percent of planned bytes read and checked so far, floored so the card never reads 100 while bytes
// remain unread. Evaluated in this order: no value without a read count and a positive plan; 100 once the
// copy has read the plan; the exact floor while copied * 100 cannot overflow; otherwise the quotient by
// planned / 100, which is within one of the floor and capped at 99. In that last branch planned > copied >
// Long.MAX_VALUE / 100, so planned / 100 is at least 1.
fun restorePercent(copied: Long, planned: Long): Int? {
  if (copied < 0L || planned <= 0L) return null
  if (copied >= planned) return 100
  if (copied <= Long.MAX_VALUE / 100L) return (copied * 100L / planned).toInt()
  return minOf(99L, copied / (planned / 100L)).toInt()
}

// The line for the restore job's counters; null when no restore copies (copied is -1).
fun restoreLineOf(copied: Long, planned: Long, stall: RestoreStallTracker): RestoreLine? {
  val stalled = stall.observe(copied, planned)
  return if (copied < 0L) null else RestoreLine(restorePercent(copied, planned), stalled)
}

// The whole plan of the restore card: the title is the line and everything else is absent. The public
// version has the same title, no action and no bar. The bar is determinate with a percent and
// indeterminate without one. A stalled line keeps the title and the bar at the frozen percent and adds
// stalledText as the content text; its public version carries stalledText as the title so a hidden-content
// lock screen does not show the frozen number. Neither form has an action (MC-14442, MC-14444).
fun restoreNoticePlan(line: RestoreLine, title: String, stalledText: String, sdk: Int): NoticePlan {
  val percent = line.percent
  val authRequired = authRequiredFor(sdk)
  val stalled = line.stalled
  return NoticePlan(
    title = title,
    text = if (stalled) stalledText else "",
    chronometer = false,
    whenMs = 0L,
    actionLabel = null,
    authRequired = authRequired,
    publicVersion = PublicPlan(if (stalled) stalledText else title, false, 0L, null, authRequired),
    largeIconKey = null,
    target = null,
    bigText = null,
    progress = if (percent != null) {
      NoticeProgress(RESTORE_BAR_MAX, percent, false)
    } else {
      NoticeProgress(RESTORE_BAR_MAX, 0, true)
    }
  )
}

// What the card shows: the restore plan while a line exists (MC-14444), else the page's own plan, which
// is computed only then. stalledText is read only for a stalled line.
fun shownNoticePlan(
  restore: RestoreLine?,
  restoreTitle: (RestoreLine) -> String,
  stalledText: () -> String,
  sdk: Int,
  pagePlan: () -> NoticePlan?
): NoticePlan? =
  if (restore != null) {
    restoreNoticePlan(restore, restoreTitle(restore), if (restore.stalled) stalledText() else "", sdk)
  } else {
    pagePlan()
  }

// Whether the card is reposted for the restore line: only while posting is allowed and the line the
// built card shows differs from the current one. Entering or leaving a stall changes the line.
fun restoreLineRepostWanted(allowed: Boolean, shown: RestoreLine?, now: RestoreLine?): Boolean =
  allowed && shown != now

// The delay of the next restore check: one is pending exactly while posting is allowed and the last
// built card shows a line, stalled or not, so the check that ends a stall keeps running.
fun restoreLineDelayMs(allowed: Boolean, shown: RestoreLine?): Long? =
  if (allowed && shown != null) RESTORE_LINE_MS else null

// Whether the service may post its notification: only from the successful foreground start up to the
// instance's first stop request. A stop request closes the gate for good, because the service ends after
// it, and a notify between the request and onDestroy would post a card nothing could remove. Main thread
// only.
class NoticePostGate {
  private var started = false
  private var stopped = false

  val allowed: Boolean
    get() = started && !stopped

  // Opens the gate unless a stop was already requested.
  fun foregroundStarted() {
    started = true
  }

  // Closes the gate for the rest of the instance.
  fun stopRequested() {
    stopped = true
  }
}
