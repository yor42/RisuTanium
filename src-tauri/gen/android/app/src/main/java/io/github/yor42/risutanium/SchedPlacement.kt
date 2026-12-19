package io.github.yor42.risutanium

// Key placement for a scheduled request. Pure, with no android imports. Vectors: placement-vectors.json.
//
// RISU_SCHED_KEY_PLACEHOLDER_V1 must occur exactly once across the URL, the header names and values and the
// body, and in the place the credential's placement names:
//   bearer: the header `name` has the value `Bearer <placeholder>`;
//   header: the header `name` has the value `<placeholder>`;
//   query:  the URL has the parameter `name=<placeholder>`; the key is percent-encoded there.
// Any other occurrence, a doubled one, a missing one, a control character in the key or an empty key is a
// mismatch. A mismatch carries no text: the sender reports `prepare (placement)`.

const val SCHED_KEY_PLACEHOLDER = "RISU_SCHED_KEY_PLACEHOLDER_V1"

class PlacedRequest(val url: String, val headers: List<Pair<String, String>>, val body: String)

sealed class Placement {
  class Placed(val request: PlacedRequest) : Placement()
  object Mismatch : Placement()
}

object SchedPlacement {
  private fun count(text: String): Int {
    var n = 0
    var from = 0
    while (true) {
      val at = text.indexOf(SCHED_KEY_PLACEHOLDER, from)
      if (at < 0) return n
      n++
      from = at + SCHED_KEY_PLACEHOLDER.length
    }
  }

  private fun hasControl(text: String): Boolean = text.any { it.code < 0x20 || it.code == 0x7f }

  fun place(kind: String, name: String, url: String, headers: List<Pair<String, String>>, body: String, key: String): Placement {
    if (key.isEmpty() || hasControl(key)) return Placement.Mismatch
    var total = count(url) + count(body)
    for ((n, v) in headers) total += count(n) + count(v)
    if (total != 1) return Placement.Mismatch
    return when (kind) {
      "bearer", "header" -> {
        val wanted = if (kind == "bearer") "Bearer $SCHED_KEY_PLACEHOLDER" else SCHED_KEY_PLACEHOLDER
        val replacement = if (kind == "bearer") "Bearer $key" else key
        var at = -1
        for (i in headers.indices) {
          if (headers[i].first.equals(name, ignoreCase = true) && headers[i].second == wanted) {
            if (at >= 0) return Placement.Mismatch
            at = i
          }
        }
        if (at < 0) return Placement.Mismatch
        val out = headers.toMutableList()
        out[at] = out[at].first to replacement
        Placement.Placed(PlacedRequest(url, out, body))
      }
      "query" -> {
        val mark = url.indexOf('?')
        if (mark < 0) return Placement.Mismatch
        val hash = url.indexOf('#', mark).let { if (it < 0) url.length else it }
        val query = url.substring(mark + 1, hash)
        val parts = query.split('&').toMutableList()
        var at = -1
        for (i in parts.indices) {
          if (parts[i] == "$name=$SCHED_KEY_PLACEHOLDER") {
            if (at >= 0) return Placement.Mismatch
            at = i
          }
        }
        if (at < 0) return Placement.Mismatch
        parts[at] = name + "=" + percentEncode(key)
        Placement.Placed(PlacedRequest(url.substring(0, mark + 1) + parts.joinToString("&") + url.substring(hash), headers, body))
      }
      else -> Placement.Mismatch
    }
  }

  // RFC 3986 unreserved characters stay; every other UTF-8 byte is %XX.
  fun percentEncode(text: String): String {
    val out = StringBuilder()
    val digits = "0123456789ABCDEF"
    for (b in text.toByteArray(Charsets.UTF_8)) {
      val c = b.toInt() and 0xff
      val unreserved = (c in 'A'.code..'Z'.code) || (c in 'a'.code..'z'.code) || (c in '0'.code..'9'.code) ||
        c == '-'.code || c == '.'.code || c == '_'.code || c == '~'.code
      if (unreserved) out.append(c.toChar()) else out.append('%').append(digits[c shr 4]).append(digits[c and 0x0f])
    }
    return out.toString()
  }
}
