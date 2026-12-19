package io.github.yor42.risutanium

// The ticket and end files of the native scheduled-run outbox, in the reply_store v1 shape. Plain Kotlin with
// no android imports.
//
// Writer: compact JSON in the member order of the Rust writer (serde_json): `"` and `\` escaped, \b \f \n \r
// \t, every other character below 0x20 as lowercase \u00xx, everything else raw (U+2028, U+2029 and `/`
// included). A lone surrogate cannot be written by serde_json, so it is written as U+FFFD. Options without a
// value are written as null; `announced` is never written.
//
// Reader: at least as strict as serde_json over the Rust structs. A file is unreadable (null) when it is not
// one JSON document, holds a duplicate member or a lone surrogate anywhere, has trailing bytes, or lacks a
// member or types it wrongly. An integer must be written without sign, fraction or exponent and fit its Rust
// type (u16 status, u32 v and pageVersion, u64 milliseconds and bodyBytes; a Long here). Unknown members are
// ignored. The format and v values are returned as read: the caller decides what an unknown one means.

const val REPLY_TICKET_FORMAT = "risu-native-reply-ticket"
const val REPLY_END_FORMAT = "risu-native-reply-end"
const val REPLY_FORMAT_VERSION = 1L

val REPLY_OUTCOMES: Set<String> = setOf("done", "failed", "stopped")
val REPLY_DETAILS: Set<String> = setOf("transport", "body-not-stored", "body-too-large")
val REPLY_VISIBILITIES: Set<String> = setOf("unknown", "visible", "hidden")

class ReplyTicket(
  val format: String,
  val v: Long,
  val key: String,
  val createdMs: Long,
  val process: String,
  val pageVersion: Long,
  val blob: String
)

class ReplyEndFile(
  val format: String,
  val v: Long,
  val outcome: String,
  val status: Int?,
  val bodyBytes: Long?,
  val visibility: String,
  val detail: String?,
  val error: String?,
  val endedMs: Long,
  val announced: Boolean
)

object ReplyJson {
  private const val HEX = "0123456789abcdef"
  private const val U32_MAX = 4294967295L
  private const val U16_MAX = 65535L

  fun writeTicket(ticket: ReplyTicket): ByteArray {
    val out = StringBuilder()
    out.append("{\"format\":")
    string(out, ticket.format)
    out.append(",\"v\":").append(ticket.v)
    out.append(",\"key\":")
    string(out, ticket.key)
    out.append(",\"createdMs\":").append(ticket.createdMs)
    out.append(",\"process\":")
    string(out, ticket.process)
    out.append(",\"pageVersion\":").append(ticket.pageVersion)
    out.append(",\"blob\":")
    string(out, ticket.blob)
    out.append('}')
    return out.toString().toByteArray(Charsets.UTF_8)
  }

  fun writeEnd(end: ReplyEndFile): ByteArray {
    val out = StringBuilder()
    out.append("{\"format\":")
    string(out, end.format)
    out.append(",\"v\":").append(end.v)
    out.append(",\"outcome\":")
    string(out, end.outcome)
    out.append(",\"status\":")
    if (end.status == null) out.append("null") else out.append(end.status)
    out.append(",\"bodyBytes\":")
    if (end.bodyBytes == null) out.append("null") else out.append(end.bodyBytes)
    out.append(",\"visibility\":")
    string(out, end.visibility)
    out.append(",\"detail\":")
    if (end.detail == null) out.append("null") else string(out, end.detail)
    out.append(",\"error\":")
    if (end.error == null) out.append("null") else string(out, end.error)
    out.append(",\"endedMs\":").append(end.endedMs)
    if (end.announced) out.append(",\"announced\":true")
    out.append('}')
    return out.toString().toByteArray(Charsets.UTF_8)
  }

  private fun string(out: StringBuilder, s: String) {
    out.append('"')
    var i = 0
    while (i < s.length) {
      val c = s[i]
      when {
        c == '"' -> out.append("\\\"")
        c == '\\' -> out.append("\\\\")
        c == '\b' -> out.append("\\b")
        c == '\u000C' -> out.append("\\f")
        c == '\n' -> out.append("\\n")
        c == '\r' -> out.append("\\r")
        c == '\t' -> out.append("\\t")
        c.code < 0x20 -> {
          out.append("\\u00").append(HEX[(c.code shr 4) and 0xf]).append(HEX[c.code and 0xf])
        }
        Character.isHighSurrogate(c) -> {
          if (i + 1 < s.length && Character.isLowSurrogate(s[i + 1])) {
            out.append(c).append(s[i + 1])
            i++
          } else {
            out.append('\uFFFD')
          }
        }
        Character.isLowSurrogate(c) -> out.append('\uFFFD')
        else -> out.append(c)
      }
      i++
    }
    out.append('"')
  }

  // The document as an object, or null when it is not readable under the rules above.
  private fun document(bytes: ByteArray): JsonObj? {
    val tree = SchedJson.parse(bytes) as? JsonObj ?: return null
    return if (hasLoneSurrogate(tree)) null else tree
  }

  private fun hasLoneSurrogate(value: JsonValue): Boolean = when (value) {
    is JsonStr -> loneSurrogate(value.value)
    is JsonArr -> value.items.any { hasLoneSurrogate(it) }
    is JsonObj -> value.members.any { (key, member) -> loneSurrogate(key) || hasLoneSurrogate(member) }
    else -> false
  }

  private fun loneSurrogate(s: String): Boolean {
    var i = 0
    while (i < s.length) {
      val c = s[i]
      if (Character.isHighSurrogate(c)) {
        if (i + 1 < s.length && Character.isLowSurrogate(s[i + 1])) i++ else return true
      } else if (Character.isLowSurrogate(c)) {
        return true
      }
      i++
    }
    return false
  }

  // An unsigned integer lexeme (digits only) within max, else null.
  private fun unsigned(value: JsonValue?, max: Long): Long? {
    val num = value as? JsonNum ?: return null
    if (num.lexeme.startsWith("-")) return null
    val n = num.toLongOrNull() ?: return null
    return if (n in 0..max) n else null
  }

  private fun requiredString(o: JsonObj, name: String): String? = (o[name] as? JsonStr)?.value

  fun readTicket(bytes: ByteArray): ReplyTicket? {
    val o = document(bytes) ?: return null
    return ReplyTicket(
      format = requiredString(o, "format") ?: return null,
      v = unsigned(o["v"], U32_MAX) ?: return null,
      key = requiredString(o, "key") ?: return null,
      createdMs = unsigned(o["createdMs"], Long.MAX_VALUE) ?: return null,
      process = requiredString(o, "process") ?: return null,
      pageVersion = unsigned(o["pageVersion"], U32_MAX) ?: return null,
      blob = requiredString(o, "blob") ?: return null
    )
  }

  fun readEnd(bytes: ByteArray): ReplyEndFile? {
    val o = document(bytes) ?: return null
    val outcome = requiredString(o, "outcome") ?: return null
    if (outcome !in REPLY_OUTCOMES) return null
    val visibility = requiredString(o, "visibility") ?: return null
    if (visibility !in REPLY_VISIBILITIES) return null
    val status: Int? = when (val member = o["status"]) {
      JsonNull -> null
      else -> (unsigned(member, U16_MAX) ?: return null).toInt()
    }
    val bodyBytes: Long? = when (val member = o["bodyBytes"]) {
      JsonNull -> null
      else -> unsigned(member, Long.MAX_VALUE) ?: return null
    }
    val detail: String? = when (val member = o["detail"]) {
      JsonNull -> null
      is JsonStr -> if (member.value in REPLY_DETAILS) member.value else return null
      else -> return null
    }
    val error: String? = when (val member = o["error"]) {
      JsonNull -> null
      is JsonStr -> member.value
      else -> return null
    }
    val announced = when (val member = o["announced"]) {
      null -> false
      is JsonBool -> member.value
      else -> return null
    }
    return ReplyEndFile(
      format = requiredString(o, "format") ?: return null,
      v = unsigned(o["v"], U32_MAX) ?: return null,
      outcome = outcome,
      status = status,
      bodyBytes = bodyBytes,
      visibility = visibility,
      detail = detail,
      error = error,
      endedMs = unsigned(o["endedMs"], Long.MAX_VALUE) ?: return null,
      announced = announced
    )
  }
}
