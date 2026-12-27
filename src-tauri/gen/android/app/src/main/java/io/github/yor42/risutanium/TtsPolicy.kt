package io.github.yor42.risutanium

// The pure rules of the device-voice bridge: chunking, the language verdict, the rate fallback, the
// settings intents and the wire encoders. No android imports, so the rules run in JVM tests; TtsSession
// applies them and TtsHost is the edge.

// Soft cap of one chunk, in UTF-16 units; the engine's own input limit always wins when it is lower.
const val TTS_CHUNK_SOFT_CAP = 200

// Largest text the page may send in one speak.
const val TTS_TEXT_MAX = 262144

// Rate and pitch the host accepts, after clamping.
const val TTS_RATE_MIN = 0.25
const val TTS_RATE_MAX = 4.0

// Whether the focus request asks to be paused, not ducked, by an app that may-duck over it. Kept as one
// switch so the platform premise can be flipped in one place.
const val TTS_PAUSE_WHEN_DUCKED = true

// The two settings screens tried in order; the second exists on every device.
const val TTS_SETTINGS_ACTION = "com.android.settings.TTS_SETTINGS"
const val ANDROID_SETTINGS_ACTION = "android.settings.SETTINGS"

// The voice the engine reports. A voice that is not installed has no data on the phone; a network voice
// sends the reply text off the phone and speaks only when the user allowed online voices and chose it
// (MC-17087, replacing MC-14434).
data class TtsVoice(val name: String, val lang: String, val installed: Boolean, val network: Boolean)

// ENGINE_LOST: the engine no longer answers, which is no statement about any language or voice.
enum class TtsVerdict { SPEAK, VOICE_UNAVAILABLE, LANGUAGE_UNAVAILABLE, ENGINE_LOST }

// With no voice named, the engine speaks with its effective voice (the default, or the locale's own
// default). One that needs the network, is not installed or cannot be resolved is not proven local.
fun unnamedVoiceNotLocal(voiceName: String?, effective: TtsVoice?): Boolean =
  voiceName == null && (effective == null || effective.network || !effective.installed)

// `availability` is the engine's answer for the voice's own language (a named voice) or the requested
// locale; every negative value means no data or no support. No other language is ever substituted. With no
// voice named, an effective voice that is not proven local counts as missing data: reply text never leaves
// the phone (MC-14438). A named network voice speaks only with `online`; it needs no data on the phone, so
// the engine itself reports one it cannot reach.
fun languageVerdict(
  voiceName: String?,
  voice: TtsVoice?,
  availability: Int,
  unnamedNotLocal: Boolean = false,
  online: Boolean = false
): TtsVerdict {
  if (voiceName != null) {
    if (voice == null) return TtsVerdict.VOICE_UNAVAILABLE
    if (voice.network) return if (online) TtsVerdict.SPEAK else TtsVerdict.VOICE_UNAVAILABLE
    if (!voice.installed) return TtsVerdict.LANGUAGE_UNAVAILABLE
  } else if (unnamedNotLocal) {
    return TtsVerdict.LANGUAGE_UNAVAILABLE
  }
  return if (availability < 0) TtsVerdict.LANGUAGE_UNAVAILABLE else TtsVerdict.SPEAK
}

// The engine's error codes (TextToSpeech.ERROR_*) as the wire codes of the page.
fun engineErrorCode(code: Int): String = when (code) {
  -3 -> "synthesis"
  -4 -> "service"
  -5 -> "output"
  -6, -7 -> "network"
  -8 -> "invalid"
  -9 -> "language-unavailable"
  else -> "synthesis"
}

// The profile's value, else the system default (stored in percent), else 1; always inside the bounds.
fun ttsRate(profile: Double?, systemPercent: Int?): Float {
  val base = profile ?: systemPercent?.let { it / 100.0 } ?: 1.0
  return base.coerceIn(TTS_RATE_MIN, TTS_RATE_MAX).toFloat()
}

fun settingsIntents(): List<String> = listOf(TTS_SETTINGS_ACTION, ANDROID_SETTINGS_ACTION)

// The first screen that starts wins; `start` answers false when its screen does not exist.
fun openFirstSettings(actions: List<String>, start: (String) -> Boolean): Boolean {
  for (action in actions) {
    if (start(action)) return true
  }
  return false
}

private fun isSentenceEnd(char: Char): Boolean =
  char == '.' || char == '!' || char == '?' || char == '。' || char == '！' || char == '？' || char == '\n'

private fun splitSentences(text: String): List<String> {
  val sentences = ArrayList<String>()
  var start = 0
  var index = 0
  while (index < text.length) {
    if (isSentenceEnd(text[index])) {
      while (index + 1 < text.length && isSentenceEnd(text[index + 1])) index++
      sentences.add(text.substring(start, index + 1))
      start = index + 1
    }
    index++
  }
  if (start < text.length) sentences.add(text.substring(start))
  return sentences
}

// A cut inside a surrogate pair moves before the pair.
private fun safeCut(text: String, cut: Int): Int =
  if (cut in 1 until text.length && Character.isHighSurrogate(text[cut - 1]) && Character.isLowSurrogate(text[cut])) cut - 1 else cut

private fun splitLong(sentence: String, cap: Int): List<String> {
  val parts = ArrayList<String>()
  var rest = sentence
  while (rest.length > cap) {
    var cut = -1
    for (at in cap downTo 1) {
      if (Character.isWhitespace(rest[at - 1])) {
        cut = at
        break
      }
    }
    if (cut < 1) cut = safeCut(rest, cap)
    if (cut < 1) cut = cap
    parts.add(rest.substring(0, cut))
    rest = rest.substring(cut)
  }
  if (rest.isNotEmpty()) parts.add(rest)
  return parts
}

// Whole sentences are packed up to the soft cap and never above `maxInput`. A longer sentence splits at
// whitespace, then at the cap, never inside a surrogate pair. The chunks join back to the exact text, and
// a chunk that is only whitespace is merged into its neighbour, because an engine may never answer one.
fun ttsChunks(text: String, maxInput: Int, softCap: Int = TTS_CHUNK_SOFT_CAP): List<String> {
  val cap = maxOf(2, minOf(softCap, maxInput))
  val packed = ArrayList<String>()
  val current = StringBuilder()
  for (sentence in splitSentences(text)) {
    for (piece in if (sentence.length > cap) splitLong(sentence, cap) else listOf(sentence)) {
      if (current.isNotEmpty() && current.length + piece.length > cap) {
        packed.add(current.toString())
        current.setLength(0)
      }
      current.append(piece)
    }
  }
  if (current.isNotEmpty()) packed.add(current.toString())
  val merged = ArrayList<String>()
  var carry = ""
  for (chunk in packed) {
    if (chunk.isBlank()) {
      if (merged.isEmpty()) carry += chunk else merged[merged.size - 1] = merged.last() + chunk
    } else {
      merged.add(carry + chunk)
      carry = ""
    }
  }
  if (carry.isNotEmpty() && merged.isEmpty()) merged.add(carry)
  return merged
}

private fun encodeVoice(voice: TtsVoice): String =
  "{\"name\":${jsonString(voice.name)},\"lang\":${jsonString(voice.lang)},\"installed\":${voice.installed},\"network\":${voice.network}}"

// The init and voices answer: every voice the engine reports, and the engine's default voice or null.
fun encodeTtsVoicesReply(id: Int, method: String, voices: List<TtsVoice>, defaultVoice: String?): String {
  val list = voices.joinToString(",", "[", "]") { encodeVoice(it) }
  val fallback = if (defaultVoice == null) "null" else jsonString(defaultVoice)
  return "{\"id\":$id,\"method\":${jsonString(method)},\"ok\":true,\"voices\":$list,\"defaultVoice\":$fallback}"
}

// A failed init answer: the code is one of engine-missing, init-failed and init-timeout.
fun encodeTtsFailReply(id: Int, method: String, code: String): String =
  "{\"id\":$id,\"method\":${jsonString(method)},\"ok\":false,\"code\":${jsonString(code)}}"

fun encodeTtsSettingsReply(id: Int, ok: Boolean): String =
  "{\"id\":$id,\"method\":\"tts.openSettings\",\"ok\":$ok}"

// An utterance event: type is start, done, error or stop; error and stop carry a code.
fun encodeTtsEvent(id: String, type: String, code: String?): String {
  val tail = if (code == null) "" else ",\"code\":${jsonString(code)}"
  return "{\"event\":\"tts\",\"id\":${jsonString(id)},\"type\":${jsonString(type)}$tail}"
}
