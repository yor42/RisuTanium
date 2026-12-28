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

  // DocumentsContract.EXTRA_INITIAL_URI, kept as a literal so this file stays free of Android types.
  const val EXTRA_INITIAL_URI = "android.provider.extra.INITIAL_URI"

  // The app accepts Internal storage only; a picker opened on the Downloads root returns a
  // Downloads-provider tree that is refused. Every picker start is a document URI under this prefix.
  const val INTERNAL_STORAGE_DOCUMENT_PREFIX = "content://com.android.externalstorage.documents/document/primary%3A"
  const val INTERNAL_STORAGE_ROOT_URI = INTERNAL_STORAGE_DOCUMENT_PREFIX

  private const val MAX_INITIAL_URI_CHARS = 512

  // The picker's start location: the requested URI only when it is an Internal storage document URI of
  // printable ASCII without '?' or '#' and of bounded length; anything else opens at the Internal
  // storage root, so a caller can never aim the picker at another provider.
  fun initialUriFor(requested: String?): String {
    val acceptable = requested != null &&
      requested.startsWith(INTERNAL_STORAGE_DOCUMENT_PREFIX) &&
      requested.length <= MAX_INITIAL_URI_CHARS &&
      requested.all { it.code in 0x21..0x7E && it != '?' && it != '#' }
    return if (acceptable) requested!! else INTERNAL_STORAGE_ROOT_URI
  }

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

  // Refused: a mutating verb declined before it called the provider. IsDirectory: the target is a
  // directory and the delete was never issued. Uncertain: the provider call was issued and its outcome
  // is not known. Plain RuntimeException subclasses, so kindFor must match them before the general cases.
  const val KIND_REFUSED = "refused"
  const val KIND_IS_DIRECTORY = "is-directory"
  const val KIND_UNCERTAIN = "uncertain"

  // DocumentsContract.Document.FLAG_SUPPORTS_MOVE, kept as a literal so this file stays free of Android types.
  const val FLAG_SUPPORTS_MOVE = 256

  private const val UNREPRESENTABLE_REPLY = "{\"unrepresentable\":true}"

  fun kindFor(error: Throwable): String = when (error) {
    is Refused -> KIND_REFUSED
    is IsDirectory -> KIND_IS_DIRECTORY
    is Uncertain -> KIND_UNCERTAIN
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

  // openWrite takes the allowed modes except "r": a read goes through openRead.
  fun isWriteMode(mode: String?): Boolean = isAllowedMode(mode) && mode != "r"

  // An argument check of a mutating verb. A failure is raised before any provider call, so Rust may
  // treat it as "nothing changed".
  fun refuseUnless(condition: Boolean) {
    if (!condition) throw Refused()
  }

  // The strict inverse of Uri.encode as Rust sends it: printable ASCII, "%XX" escapes only, and the
  // escaped bytes must form well-formed UTF-8. "+" stays a plus. Anything else is an
  // IllegalArgumentException; a mutating verb reports it through refuseName.
  fun decodeName(encoded: String): String {
    require(encoded.isNotEmpty()) { "empty name" }
    val bytes = java.io.ByteArrayOutputStream(encoded.length)
    var i = 0
    while (i < encoded.length) {
      val c = encoded[i]
      if (c == '%') {
        require(i + 2 < encoded.length) { "truncated escape" }
        val high = Character.digit(encoded[i + 1], 16)
        val low = Character.digit(encoded[i + 2], 16)
        require(high >= 0 && low >= 0 && encoded[i + 1].code < 0x80 && encoded[i + 2].code < 0x80) { "bad escape" }
        bytes.write(high * 16 + low)
        i += 3
      } else {
        require(c.code in 0x21..0x7E) { "raw character outside printable ASCII" }
        bytes.write(c.code)
        i += 1
      }
    }
    val decoder = Charsets.UTF_8.newDecoder()
      .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
      .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
    return try {
      decoder.decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())).toString()
    } catch (_: java.nio.charset.CharacterCodingException) {
      throw IllegalArgumentException("not UTF-8")
    }
  }

  // decodeName for a mutating verb: a name that does not decode is refused, not "not found".
  fun refuseName(encoded: String): String = try {
    decodeName(encoded)
  } catch (_: IllegalArgumentException) {
    throw Refused()
  }

  // Wraps the provider call and everything that depends on its result. After the call was issued the
  // provider may have changed state, so every failure except a permission one is "uncertain", and so
  // is a null result (a provider that answers null did not say what it did). A SecurityException is
  // raised by the provider before it changes anything and keeps its own kind.
  fun <T : Any> afterCall(block: () -> T?): T {
    val result = try {
      block()
    } catch (error: SecurityException) {
      throw error
    } catch (error: Throwable) {
      throw Uncertain(error)
    }
    return result ?: throw Uncertain()
  }

  // The delete of a file only. The MIME is read first: a directory is never deleted (deleteDocument
  // removes a tree) and a document without a MIME is not there. Only the delete runs inside afterCall;
  // a false answer is "uncertain" because the provider did not say whether it removed the document.
  fun deleteChecked(mimeOf: () -> String?, delete: () -> Boolean) {
    val mime = mimeOf() ?: throw FileNotFoundException("no such document")
    if (isDirectoryMime(mime)) throw IsDirectory()
    afterCall { if (delete()) true else null }
  }

  // The row of a tree's own root, asked through a client of the provider itself. There a dead provider
  // throws from `ask`, so a null answer is the provider reporting a missing document: not-found. With no
  // client nothing was asked, which is io, never not-found. The client is closed however `ask` ends.
  fun <C : Any> rootReply(acquire: () -> C?, ask: (C) -> String?, close: (C) -> Unit): String {
    val client = acquire() ?: throw IllegalStateException("no provider")
    return try {
      ask(client) ?: throw FileNotFoundException("no such document")
    } finally {
      close(client)
    }
  }

  // The reply of createFile, rename and move: the id of the document the provider made or left. Never
  // throws: after the provider call returned, an id that cannot be read or has no ASCII form is
  // reported as the unrepresentable marker, which Rust treats as "state unknown".
  fun changedReply(idOf: () -> String?): String {
    val id = try {
      idOf()?.let { asciiEscape(it) }
    } catch (_: Throwable) {
      null
    }
    return if (id == null) UNREPRESENTABLE_REPLY else "{\"id\":\"" + jsonEscape(id) + "\"}"
  }

  // createDir: a directory is a document of the directory MIME type. The parent shape and the name are
  // refused before the provider call; once `create` is issued every failure but a permission one is
  // "uncertain" (afterCall), and the reply never throws (changedReply), so Rust compares the id it gets
  // with the name it asked for. `create` receives the decoded name and the MIME type.
  fun <T : Any> createDirReply(parentUri: String, nameEnc: String, create: (String, String) -> T?, idOf: (T) -> String?): String {
    refuseUnless(isDocumentUriShape(parentUri))
    val name = refuseName(nameEnc)
    val created = afterCall { create(name, DIRECTORY_MIME) }
    return changedReply { idOf(created) }
  }

  fun fdReply(fd: Int): String = "{\"fd\":$fd}"

  // The text is printable ASCII already (asciiEscape): only the quote and the backslash need escaping.
  private fun jsonEscape(text: String): String = text.replace("\\", "\\\\").replace("\"", "\\\"")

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

// Rejections of the mutating verbs. Each has a no-argument constructor because the shared table
// saf-tree-v1/errors.txt builds one of each by reflection.
class Refused(message: String = "refused") : RuntimeException(message)

class IsDirectory(message: String = "is a directory") : RuntimeException(message)

class Uncertain(cause: Throwable? = null) : RuntimeException("outcome unknown", cause)

// One-shot delivery of an outcome. The first resolve or reject wins; every later call is a no-op that
// reports false. A delivery that throws still counts as the one outcome; accepted consequence: that invoke
// is left unanswered, and the bounded verbs end at Rust's CALL_WAIT as Io for a read verb and as Unknown for a mutating verb. The picker has no bound: its future stays pending, holding no lock.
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
