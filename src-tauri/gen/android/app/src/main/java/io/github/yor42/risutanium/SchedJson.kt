package io.github.yor42.risutanium

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction

// The JSON tree codec of the native scheduled-run store. Plain Kotlin with no android imports, so the
// JVM tests run it and no dependency is needed.
//
// The tree keeps what a caller does not own: object members stay in insertion order, a number keeps its
// original lexeme (no float round trip), and unknown members at any depth survive a parse and a write.
// The decoder reads RFC 8259 text as strict UTF-8 without a BOM and accepts everything JSON.stringify
// can emit: raw U+2028 and U+2029, and every \uXXXX escape, including lone surrogates and \u0000. A
// duplicate key, a nesting depth above MAX_DEPTH, a size above MAX_BYTES, malformed UTF-8 or trailing
// text makes the document unreadable (null). The writer is compact, writes numbers by lexeme and
// escapes control characters and lone surrogates as lowercase \uXXXX, the way JSON.stringify does.

sealed class JsonValue

object JsonNull : JsonValue() {
  override fun toString(): String = "null"
}

class JsonBool(val value: Boolean) : JsonValue() {
  override fun equals(other: Any?): Boolean = other is JsonBool && other.value == value
  override fun hashCode(): Int = value.hashCode()
  override fun toString(): String = value.toString()
}

// A number held as its source text. Only a lexeme that SchedJson.parse accepted, or one built by of(),
// is a valid number.
class JsonNum(val lexeme: String) : JsonValue() {
  // The value when the lexeme is an integer without fraction or exponent that fits in a Long, else null.
  fun toLongOrNull(): Long? {
    val body = if (lexeme.startsWith("-")) lexeme.substring(1) else lexeme
    if (body.isEmpty() || body.length > 18) return null
    for (c in body) if (c !in '0'..'9') return null
    return lexeme.toLongOrNull()
  }

  // The value as a double, or null when it is not finite (for example 1e400).
  fun toFiniteDoubleOrNull(): Double? {
    val d = lexeme.toDoubleOrNull() ?: return null
    return if (d.isNaN() || d.isInfinite()) null else d
  }

  override fun equals(other: Any?): Boolean = other is JsonNum && other.lexeme == lexeme
  override fun hashCode(): Int = lexeme.hashCode()
  override fun toString(): String = lexeme

  companion object {
    fun of(value: Long): JsonNum = JsonNum(value.toString())
  }
}

class JsonStr(val value: String) : JsonValue() {
  override fun equals(other: Any?): Boolean = other is JsonStr && other.value == value
  override fun hashCode(): Int = value.hashCode()
  override fun toString(): String = "\"" + value + "\""
}

class JsonArr(val items: MutableList<JsonValue> = ArrayList()) : JsonValue() {
  override fun equals(other: Any?): Boolean = other is JsonArr && other.items == items
  override fun hashCode(): Int = items.hashCode()
}

// Members keep insertion order; putting an existing key replaces its value in place.
class JsonObj(val members: LinkedHashMap<String, JsonValue> = LinkedHashMap()) : JsonValue() {
  operator fun get(key: String): JsonValue? = members[key]

  operator fun set(key: String, value: JsonValue) {
    members[key] = value
  }

  fun str(key: String): String? = (members[key] as? JsonStr)?.value
  fun obj(key: String): JsonObj? = members[key] as? JsonObj
  fun num(key: String): JsonNum? = members[key] as? JsonNum
  fun keys(): List<String> = members.keys.toList()

  // Equal members in equal order.
  override fun equals(other: Any?): Boolean =
    other is JsonObj && other.members.keys.toList() == members.keys.toList() && other.members == members

  override fun hashCode(): Int = members.hashCode()
}

object SchedJson {
  const val MAX_BYTES = 16 * 1024 * 1024
  const val MAX_DEPTH = 64

  // The tree of a document, or null when the bytes are not a readable document.
  fun parse(bytes: ByteArray): JsonValue? {
    if (bytes.size > MAX_BYTES) return null
    if (bytes.size >= 3 && bytes[0] == 0xEF.toByte() && bytes[1] == 0xBB.toByte() && bytes[2] == 0xBF.toByte()) return null
    val text = try {
      Charsets.UTF_8.newDecoder()
        .onMalformedInput(CodingErrorAction.REPORT)
        .onUnmappableCharacter(CodingErrorAction.REPORT)
        .decode(ByteBuffer.wrap(bytes))
        .toString()
    } catch (e: CharacterCodingException) {
      return null
    }
    return parseText(text)
  }

  fun parseText(text: String): JsonValue? {
    if (text.length > MAX_BYTES) return null
    return try {
      val parser = Parser(text)
      parser.skipWhitespace()
      val value = parser.value(0)
      parser.skipWhitespace()
      if (parser.atEnd()) value else null
    } catch (e: JsonFail) {
      null
    }
  }

  fun stringify(value: JsonValue): String {
    val out = StringBuilder()
    write(out, value)
    return out.toString()
  }

  fun toBytes(value: JsonValue): ByteArray = stringify(value).toByteArray(Charsets.UTF_8)

  private fun write(out: StringBuilder, value: JsonValue) {
    when (value) {
      is JsonNull -> out.append("null")
      is JsonBool -> out.append(if (value.value) "true" else "false")
      is JsonNum -> out.append(value.lexeme)
      is JsonStr -> writeString(out, value.value)
      is JsonArr -> {
        out.append('[')
        var first = true
        for (item in value.items) {
          if (!first) out.append(',')
          first = false
          write(out, item)
        }
        out.append(']')
      }
      is JsonObj -> {
        out.append('{')
        var first = true
        for ((key, member) in value.members) {
          if (!first) out.append(',')
          first = false
          writeString(out, key)
          out.append(':')
          write(out, member)
        }
        out.append('}')
      }
    }
  }

  private const val HEX = "0123456789abcdef"

  private fun writeUnit(out: StringBuilder, unit: Int) {
    out.append("\\u")
    out.append(HEX[(unit shr 12) and 0xf]).append(HEX[(unit shr 8) and 0xf])
    out.append(HEX[(unit shr 4) and 0xf]).append(HEX[unit and 0xf])
  }

  private fun writeString(out: StringBuilder, s: String) {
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
        c.code < 0x20 -> writeUnit(out, c.code)
        Character.isHighSurrogate(c) -> {
          if (i + 1 < s.length && Character.isLowSurrogate(s[i + 1])) {
            out.append(c).append(s[i + 1])
            i++
          } else {
            writeUnit(out, c.code)
          }
        }
        Character.isLowSurrogate(c) -> writeUnit(out, c.code)
        else -> out.append(c)
      }
      i++
    }
    out.append('"')
  }

  // Unwinds the recursive descent without a stack trace.
  private class JsonFail : RuntimeException(null, null, false, false)

  private class Parser(private val s: String) {
    private var i = 0

    fun atEnd(): Boolean = i >= s.length

    fun skipWhitespace() {
      while (i < s.length) {
        val c = s[i]
        if (c == ' ' || c == '\t' || c == '\n' || c == '\r') i++ else break
      }
    }

    private fun fail(): Nothing = throw JsonFail()

    fun value(depth: Int): JsonValue {
      if (i >= s.length) fail()
      return when (val c = s[i]) {
        '{' -> obj(depth + 1)
        '[' -> arr(depth + 1)
        '"' -> JsonStr(string())
        't' -> literal("true", JsonBool(true))
        'f' -> literal("false", JsonBool(false))
        'n' -> literal("null", JsonNull)
        else -> if (c == '-' || c in '0'..'9') number() else fail()
      }
    }

    private fun literal(word: String, result: JsonValue): JsonValue {
      if (!s.startsWith(word, i)) fail()
      i += word.length
      return result
    }

    private fun digits(): Int {
      val start = i
      while (i < s.length && s[i] in '0'..'9') i++
      return i - start
    }

    private fun number(): JsonValue {
      val start = i
      if (s[i] == '-') i++
      if (i >= s.length) fail()
      if (s[i] == '0') {
        i++
      } else if (s[i] in '1'..'9') {
        digits()
      } else {
        fail()
      }
      if (i < s.length && s[i] == '.') {
        i++
        if (digits() == 0) fail()
      }
      if (i < s.length && (s[i] == 'e' || s[i] == 'E')) {
        i++
        if (i < s.length && (s[i] == '+' || s[i] == '-')) i++
        if (digits() == 0) fail()
      }
      return JsonNum(s.substring(start, i))
    }

    private fun hex4(): Int {
      if (i + 4 > s.length) fail()
      var v = 0
      for (k in 0 until 4) {
        val c = s[i + k]
        val d = when (c) {
          in '0'..'9' -> c - '0'
          in 'a'..'f' -> c - 'a' + 10
          in 'A'..'F' -> c - 'A' + 10
          else -> fail()
        }
        v = v * 16 + d
      }
      i += 4
      return v
    }

    private fun string(): String {
      i++ // opening quote
      val out = StringBuilder()
      while (true) {
        if (i >= s.length) fail()
        val c = s[i++]
        when {
          c == '"' -> return out.toString()
          c == '\\' -> {
            if (i >= s.length) fail()
            when (s[i++]) {
              '"' -> out.append('"')
              '\\' -> out.append('\\')
              '/' -> out.append('/')
              'b' -> out.append('\b')
              'f' -> out.append('\u000C')
              'n' -> out.append('\n')
              'r' -> out.append('\r')
              't' -> out.append('\t')
              'u' -> out.append(hex4().toChar())
              else -> fail()
            }
          }
          c.code < 0x20 -> fail()
          else -> out.append(c)
        }
      }
    }

    private fun arr(depth: Int): JsonValue {
      if (depth > MAX_DEPTH) fail()
      i++ // [
      val items = ArrayList<JsonValue>()
      skipWhitespace()
      if (i < s.length && s[i] == ']') {
        i++
        return JsonArr(items)
      }
      while (true) {
        skipWhitespace()
        items.add(value(depth))
        skipWhitespace()
        if (i >= s.length) fail()
        when (s[i++]) {
          ',' -> continue
          ']' -> return JsonArr(items)
          else -> fail()
        }
      }
    }

    private fun obj(depth: Int): JsonValue {
      if (depth > MAX_DEPTH) fail()
      i++ // {
      val members = LinkedHashMap<String, JsonValue>()
      skipWhitespace()
      if (i < s.length && s[i] == '}') {
        i++
        return JsonObj(members)
      }
      while (true) {
        skipWhitespace()
        if (i >= s.length || s[i] != '"') fail()
        val key = string()
        skipWhitespace()
        if (i >= s.length || s[i] != ':') fail()
        i++
        skipWhitespace()
        val member = value(depth)
        if (members.containsKey(key)) fail()
        members[key] = member
        skipWhitespace()
        if (i >= s.length) fail()
        when (s[i++]) {
          ',' -> continue
          '}' -> return JsonObj(members)
          else -> fail()
        }
      }
    }
  }
}
