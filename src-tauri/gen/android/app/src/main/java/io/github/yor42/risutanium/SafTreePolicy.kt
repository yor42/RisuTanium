package io.github.yor42.risutanium

import java.io.FileNotFoundException
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean

// The pure rules of the saf-tree adapter: no Android type and no I/O, so a plain JVM test runs every
// one of them. The adapter carries no policy about which folders or names the app accepts; Rust builds
// every document URI and decides what is allowed. These rules only shape what crosses the plugin seam:
// failure kinds, reply text and the few strings Kotlin refuses to hand to the provider unchecked.
object SafTreePolicy {
  const val DIRECTORY_MIME = "vnd.android.document/directory"

  // A listing above this many rows is refused rather than cut short: a silently truncated listing would
  // read as a complete folder.
  const val MAX_ROWS = 100_000

  // A longer id, name or mime is reported as an unrepresentable entry instead of crossing the seam.
  const val MAX_FIELD_CHARS = 8192

  private const val MAX_URI_CHARS = 16384

  // Intent.RESULT_OK and RESULT_CANCELED, kept as literals so this file stays free of Android types.
  private const val RESULT_OK = -1
  private const val RESULT_CANCELED = 0

  // The kinds Rust receives in a rejection's message. Every Throwable has a kind.
  const val KIND_SECURITY = "security"
  const val KIND_NOT_FOUND = "not-found"
  const val KIND_IO = "io"

  fun kindFor(error: Throwable): String = when (error) {
    is SecurityException -> KIND_SECURITY
    is IllegalArgumentException -> KIND_NOT_FOUND
    is FileNotFoundException -> KIND_NOT_FOUND
    is IllegalStateException -> KIND_IO
    is IOException -> KIND_IO
    else -> KIND_IO
  }

  fun isDirectoryMime(mime: String?): Boolean = mime == DIRECTORY_MIME

  // "w" is never offered: on a provider it may or may not truncate, so a write that means to replace
  // asks for "wt" and one that means to append asks for "wa".
  private val MODES = setOf("r", "wt", "wa", "rw")

  fun isAllowedMode(mode: String?): Boolean = mode != null && mode in MODES

  // Shape only. The caller (Rust) hands over a finished string; Kotlin holds no allow set and checks
  // nothing but that the string is a content URI of the tree or document form with printable ASCII
  // segments that carry no raw query, fragment or separator inside a segment.
  fun isTreeUriShape(uri: String?): Boolean = uri != null && uri.length <= MAX_URI_CHARS && TREE.matches(uri)

  fun isDocumentUriShape(uri: String?): Boolean = uri != null && uri.length <= MAX_URI_CHARS && DOCUMENT.matches(uri)

  private const val SEGMENT = "[\\x21-\\x7E&&[^/?#]]+"
  private val TREE = Regex("content://$SEGMENT/tree/$SEGMENT")
  private val DOCUMENT = Regex("content://$SEGMENT/tree/$SEGMENT/document/$SEGMENT")

  // The text form of every string the adapter returns. Printable ASCII crosses as it is, except the
  // backslash; every other UTF-16 unit crosses as a backslash, a lower-case u and four hex digits, so a
  // reply is plain ASCII whatever the provider put in a name (line separators, emoji, any script).
  // Rust decodes the units and pairs the surrogates. A string with an unpaired surrogate, or one longer
  // than MAX_FIELD_CHARS, has no such form: null, and the caller reports an unrepresentable entry.
  fun asciiEscape(text: String): String? {
    if (text.length > MAX_FIELD_CHARS) return null
    val out = StringBuilder(text.length + 8)
    var i = 0
    while (i < text.length) {
      val c = text[i]
      if (Character.isHighSurrogate(c)) {
        if (i + 1 >= text.length || !Character.isLowSurrogate(text[i + 1])) return null
        appendUnit(out, c)
        appendUnit(out, text[i + 1])
        i += 2
        continue
      }
      if (Character.isLowSurrogate(c)) return null
      if (c.code in 0x20..0x7E && c != '\\') out.append(c) else appendUnit(out, c)
      i += 1
    }
    return out.toString()
  }

  private fun appendUnit(out: StringBuilder, c: Char) {
    out.append("\\u")
    val hex = Integer.toHexString(c.code)
    for (pad in hex.length until 4) out.append('0')
    out.append(hex)
  }

  sealed class PickOutcome {
    object Cancelled : PickOutcome()
    class Picked(val uri: String, val flags: Int) : PickOutcome()
    class Failed(val kind: String) : PickOutcome()
  }

  // What the picker's result means. Nothing here has a side effect: the grant is taken by a separate
  // command after Rust has examined the string.
  fun pickOutcome(resultCode: Int, uri: String?, flags: Int): PickOutcome = when (resultCode) {
    RESULT_CANCELED -> PickOutcome.Cancelled
    RESULT_OK -> if (uri == null) PickOutcome.Failed(KIND_IO) else PickOutcome.Picked(uri, flags)
    else -> PickOutcome.Failed(KIND_IO)
  }

  // Runs one task and settles the invoke exactly once. Every Throwable from the task becomes a
  // rejection; a settle that itself throws is contained and never retried as the other outcome. When the
  // reply could not be delivered, `lost` receives it so a descriptor inside can be closed.
  fun complete(task: () -> String, settler: Settler, lost: ((String) -> Unit)? = null) {
    val reply = try {
      task()
    } catch (error: Throwable) {
      settler.reject(kindFor(error))
      return
    }
    if (!settler.resolve(reply) && lost != null) {
      try {
        lost(reply)
      } catch (_: Throwable) {
      }
    }
  }
}

// One-shot delivery of an outcome. The first resolve or reject wins; every later call is a no-op that
// reports false. A delivery that throws still counts as the one outcome; accepted consequence: that invoke
// is left unanswered, and the bounded verbs end at Rust's CALL_WAIT as Io. The picker has no bound: its future stays pending, holding no lock.
class Settler(private val onResolve: (String) -> Unit, private val onReject: (String) -> Unit) {
  private val settled = AtomicBoolean(false)

  fun resolve(json: String): Boolean {
    if (!settled.compareAndSet(false, true)) return false
    return try {
      onResolve(json)
      true
    } catch (_: Throwable) {
      false
    }
  }

  fun reject(kind: String): Boolean {
    if (!settled.compareAndSet(false, true)) return false
    return try {
      onReject(kind)
      true
    } catch (_: Throwable) {
      false
    }
  }
}
