package io.github.yor42.risutanium

import android.util.Log

// The native side of the chat's Stop (MC-1435). The Rust library (alib) is already loaded by the
// webview's own Rust object before any page exists, so there is no loadLibrary here. cancelChatStreams
// aborts the in-flight requests the page marked as the chat's and returns how many it cancelled. It
// takes one lock and does no I/O, so it is safe on the main thread.
object NativeStreams {
  @JvmStatic
  external fun cancelChatStreams(): Int

  // -1 when the library or the symbol is missing: the Stop then follows MC-1435 without a cancel.
  fun cancelChatStreamsOrNone(): Int =
    try {
      cancelChatStreams()
    } catch (error: UnsatisfiedLinkError) {
      Log.w("KeepAliveService", "Native chat cancel unavailable", error)
      -1
    }

  // The native import's progress (Rust, in memory): the bytes the running copy has written, or -1 when
  // nothing is copying. It reads two atomics and does no I/O, so it is safe on the main thread.
  @JvmStatic
  external fun nativeImportCopiedBytes(): Long

  // -1 when the library or the symbol is missing: nothing then holds the wake lock or defers a stop.
  fun nativeImportCopiedBytesOrNone(): Long =
    try {
      nativeImportCopiedBytes()
    } catch (error: UnsatisfiedLinkError) {
      Log.w("KeepAliveService", "Native import progress unavailable", error)
      -1L
    }

  // The native export's progress (Rust, in memory): the bytes the running export has written, or -1 when
  // no export writes. It reads two atomics, takes no lock and does no I/O, so it is safe on the main thread.
  @JvmStatic
  external fun nativeExportActiveBytes(): Long

  // -1 when the library or the symbol is missing: nothing then holds the wake lock or defers a stop.
  fun nativeExportActiveBytesOrNone(): Long =
    try {
      nativeExportActiveBytes()
    } catch (error: UnsatisfiedLinkError) {
      Log.w("KeepAliveService", "Native export progress unavailable", error)
      -1L
    }

  // The native .rtb restore's progress (Rust, in memory): the bytes the running copy has read and checked,
  // and the bytes it plans to copy, or -1 when no restore copies. Each reads atomics, takes no lock and does
  // no I/O, so it is safe on the main thread.
  @JvmStatic
  external fun nativeRestoreCopiedBytes(): Long

  @JvmStatic
  external fun nativeRestorePlannedBytes(): Long

  // One warning per process for the pair; every call still answers -1 when the library or the symbol is missing,
  // so nothing then holds the wake lock, defers a stop or shows the restore line.
  private var restoreProgressWarned = false

  fun nativeRestoreCopiedBytesOrNone(): Long = restoreCall("copied") { nativeRestoreCopiedBytes() }

  fun nativeRestorePlannedBytesOrNone(): Long = restoreCall("planned") { nativeRestorePlannedBytes() }

  private fun restoreCall(name: String, call: () -> Long): Long =
    try {
      call()
    } catch (error: UnsatisfiedLinkError) {
      if (!restoreProgressWarned) {
        restoreProgressWarned = true
        Log.w("KeepAliveService", "Native restore progress unavailable ($name)", error)
      }
      -1L
    }

  // The reply-notice hub (Rust, in memory). setHostVisibility takes 0 unknown, 1 visible, 2 hidden.
  // armReplyNotice takes flags >= 0 (bit 0: a notification may be posted) to arm a token and -1 to
  // disarm it; it answers the token's poll answer without consuming it. pollReplyOutcome answers
  // 1 done announced, 2 failed announced, 3 quiet (each only once), 4 armed and not yet bound, 0 pending
  // and -1 absent. Each takes one short lock and does no I/O, so it is safe on the main thread.
  @JvmStatic
  external fun setHostVisibility(state: Int): Int

  @JvmStatic
  external fun armReplyNotice(token: Int, flags: Int): Int

  @JvmStatic
  external fun pollReplyOutcome(token: Int): Int

  // -1 when the library or the symbol is missing: no native notice follows and the page posts its own.
  fun setHostVisibilityOrNone(state: Int): Int = noticeCall("setHostVisibility") { setHostVisibility(state) }

  fun armReplyNoticeOrNone(token: Int, flags: Int): Int = noticeCall("armReplyNotice") { armReplyNotice(token, flags) }

  fun pollReplyOutcomeOrNone(token: Int): Int = noticeCall("pollReplyOutcome") { pollReplyOutcome(token) }

  private fun noticeCall(name: String, call: () -> Int): Int =
    try {
      call()
    } catch (error: UnsatisfiedLinkError) {
      Log.w("NativeReplyNotices", "Native $name unavailable", error)
      -1
    }

  // The binary stage (#1696, #1709). Every Android build of the Rust library exports these two; a
  // library without them answers LinkageError. stageAvailable answers 1. stageChunk takes
  // one frame, stages it in memory and answers the sequence number in the high 32 bits and a status in
  // the low 32 (see StageBridge.kt). Neither is called except through stageAvailableOrFalse.
  @JvmStatic
  external fun stageAvailable(): Int

  @JvmStatic
  external fun stageChunk(frame: ByteArray): Long

  // One probe and at most one log line per process.
  val stageAvailableOrFalse: Boolean by lazy {
    stageProbe(::stageAvailable) { Log.w("KeepAliveService", it) }
  }
}
