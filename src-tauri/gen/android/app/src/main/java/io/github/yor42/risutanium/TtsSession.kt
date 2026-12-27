package io.github.yor42.risutanium

// The device-voice session as a reducer: every input returns the effects TtsHost applies on the main
// thread, and nothing here touches the platform, so the rules run in JVM tests. A proxy is an opaque
// handle the effects hand back; events for an utterance go only to the proxy that spoke it.
//
// One utterance is current at a time. Its text is spoken as lazy chunks `<id>#<k>`: chunk k+1 is spoken
// when the engine reports chunk k done, at the volume of that moment. A callback for any other id or
// chunk is stale and has no effect. Exactly one terminal event (done, error or stop) follows each speak.

const val TTS_INIT_TIMEOUT_MS = 5000L

// Focus is held a short while after the last chunk, so back-to-back sentences share one request.
const val TTS_GRACE_MS = 400L

// The volume of a chunk spoken while another app asked the app to duck.
const val TTS_DUCK_VOLUME = 0.2f

const val TTS_RETIRED_MAX = 8

enum class TtsFocusChange { GAIN, LOSS, LOSS_TRANSIENT, LOSS_TRANSIENT_CAN_DUCK }

// The two questions the session asks of the engine: whether a speak can be done in its language, and the
// engine's input limit.
interface TtsProbe {
  fun verdict(voice: String?, locale: String?, online: Boolean): TtsVerdict
  fun maxInput(): Int

  // Whether the engine still answers. A host that cannot tell reports true.
  fun alive(): Boolean = true
}

sealed class TtsEffect {
  data class Send(val proxy: Any, val json: String) : TtsEffect()

  // Answers init or voices with the engine's current voice list.
  data class ReplyVoices(val proxy: Any, val id: Int, val method: String) : TtsEffect()
  data class OpenSettings(val proxy: Any, val id: Int) : TtsEffect()
  data class InitEngine(val token: Long) : TtsEffect()
  object ShutdownEngine : TtsEffect()
  data class StartInitTimeout(val token: Long, val ms: Long) : TtsEffect()
  object CancelInitTimeout : TtsEffect()
  data class RequestFocus(val pauseWhenDucked: Boolean) : TtsEffect()
  object AbandonFocus : TtsEffect()
  data class StartGrace(val ms: Long) : TtsEffect()
  object CancelGrace : TtsEffect()
  data class Speak(
    val utterance: String,
    val text: String,
    val queueFlush: Boolean,
    val volume: Float,
    val voice: String?,
    val locale: String?,
    val rate: Double?,
    val pitch: Double?,
    val online: Boolean = false
  ) : TtsEffect()
  object EngineStop : TtsEffect()
}

class TtsSession(private val probe: TtsProbe) {
  private enum class Engine { NONE, STARTING, READY, FAILED }

  private class Waiter(val proxy: Any, val id: Int, val method: String)

  private class Utterance(
    val id: String,
    val proxy: Any,
    val chunks: List<String>,
    val voice: String?,
    val locale: String?,
    val rate: Double?,
    val pitch: Double?,
    val online: Boolean
  ) {
    var index = 0
    var started = false
  }

  // Bumped only when a new WebView is created: a listener captures it, and a command from an older
  // listener is dropped.
  var generation = 0L
    private set

  private var page: String? = null
  private val retired = ArrayDeque<String>()
  private var hidden = false
  private var engine = Engine.NONE
  private var engineFailure = "init-failed"
  private var initToken = 0L
  private val waiters = ArrayList<Waiter>()
  private var focusHeld = false
  private var focusPending = false
  private var graceActive = false
  private var ducked = false
  private var current: Utterance? = null

  // A command of the page. The order is fixed: an old listener's command is dropped, then a retired page's,
  // then a new page nonce ends the old page before the command is handled.
  fun handle(listenerGeneration: Long, proxy: Any, command: BridgeCommand.TtsCommand): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    if (listenerGeneration != generation) return out
    if (retired.contains(command.page)) return out
    if (command.page != page) {
      if (page != null) endPage(out)
      page = command.page
    }
    when (command) {
      is BridgeCommand.TtsPage -> Unit
      is BridgeCommand.TtsInit -> init(proxy, command.id, "tts.init", out)
      is BridgeCommand.TtsVoices -> voices(proxy, command.id, out)
      is BridgeCommand.TtsOpenSettings -> out.add(TtsEffect.OpenSettings(proxy, command.id))
      is BridgeCommand.TtsSpeak -> speak(proxy, command, out)
      is BridgeCommand.TtsStop -> if (current?.id == command.utterance) {
        finish("stop", "stopped", out)
      }
    }
    return out
  }

  // A new WebView: the old page's speech ends and its listener is retired.
  fun newPage(): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    endPage(out)
    generation++
    return out
  }

  // A new document in the live WebView: the old page's speech ends, and the same listener serves the new
  // document.
  fun pageStarted(): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    endPage(out)
    return out
  }

  // The activity is gone: the page's speech ends and the engine is released.
  fun destroy(): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    endPage(out)
    waiters.clear()
    if (engine != Engine.NONE) out.add(TtsEffect.ShutdownEngine)
    if (engine == Engine.STARTING) out.add(TtsEffect.CancelInitTimeout)
    engine = Engine.NONE
    initToken++
    return out
  }

  // The app left the screen or came back. While hidden nothing is spoken.
  fun visible(visible: Boolean): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    hidden = !visible
    if (hidden) {
      if (current != null) finish("stop", "hidden", out) else abandonFocus(out)
    }
    return out
  }

  fun engineInit(token: Long, ok: Boolean, noEngines: Boolean): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    if (token != initToken) return out
    if (engine == Engine.READY) {
      // A late failure of the engine in use: it is gone, and the next init creates a new one.
      if (!ok) {
        finish("error", "service", out, stopEngine = false)
        loseEngine(out)
      }
      return out
    }
    if (engine != Engine.STARTING) return out
    out.add(TtsEffect.CancelInitTimeout)
    if (ok) {
      engine = Engine.READY
      for (waiter in waiters) out.add(TtsEffect.ReplyVoices(waiter.proxy, waiter.id, waiter.method))
      waiters.clear()
    } else {
      fail(if (noEngines) "engine-missing" else "init-failed", out)
    }
    return out
  }

  fun initTimeout(token: Long): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    if (token != initToken || engine != Engine.STARTING) return out
    out.add(TtsEffect.ShutdownEngine)
    fail("init-timeout", out)
    return out
  }

  // The answer to a RequestFocus.
  fun focusResult(granted: Boolean): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    val utterance = current
    if (!focusPending || utterance == null) {
      focusPending = false
      if (granted) out.add(TtsEffect.AbandonFocus)
      return out
    }
    focusPending = false
    if (!granted) {
      current = null
      out.add(TtsEffect.Send(utterance.proxy, encodeTtsEvent(utterance.id, "error", "focus-denied")))
      return out
    }
    focusHeld = true
    speakChunk(utterance, out)
    return out
  }

  fun focusChange(change: TtsFocusChange): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    when (change) {
      TtsFocusChange.GAIN -> ducked = false
      TtsFocusChange.LOSS_TRANSIENT_CAN_DUCK -> ducked = true
      TtsFocusChange.LOSS, TtsFocusChange.LOSS_TRANSIENT -> {
        if (current != null) finish("stop", "focus-lost", out) else abandonFocus(out)
      }
    }
    return out
  }

  fun graceExpired(): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    if (!graceActive) return out
    graceActive = false
    if (current == null) abandonFocus(out)
    return out
  }

  fun engineStart(utteranceId: String): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    val utterance = playing(utteranceId) ?: return out
    startOnce(utterance, out)
    return out
  }

  fun engineDone(utteranceId: String): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    val utterance = playing(utteranceId) ?: return out
    if (utterance.index + 1 < utterance.chunks.size) {
      utterance.index++
      speakChunk(utterance, out)
      return out
    }
    startOnce(utterance, out)
    current = null
    out.add(TtsEffect.Send(utterance.proxy, encodeTtsEvent(utterance.id, "done", null)))
    if (focusHeld) {
      graceActive = true
      out.add(TtsEffect.StartGrace(TTS_GRACE_MS))
    }
    return out
  }

  fun engineError(utteranceId: String, code: String): List<TtsEffect> {
    val out = ArrayList<TtsEffect>()
    playing(utteranceId) ?: return out
    finish("error", code, out, stopEngine = false)
    if (code == "service") loseEngine(out)
    return out
  }

  // The engine refused the speak call itself, or the host found the chunk's voice no longer allowed.
  fun speakRefused(utteranceId: String, code: String = "service"): List<TtsEffect> = engineError(utteranceId, code)

  private fun playing(utteranceId: String): Utterance? {
    val utterance = current ?: return null
    val cut = utteranceId.lastIndexOf('#')
    if (cut < 0 || utteranceId.substring(0, cut) != utterance.id) return null
    val chunk = utteranceId.substring(cut + 1).toIntOrNull() ?: return null
    return if (chunk == utterance.index) utterance else null
  }

  private fun startOnce(utterance: Utterance, out: MutableList<TtsEffect>) {
    if (utterance.started) return
    utterance.started = true
    out.add(TtsEffect.Send(utterance.proxy, encodeTtsEvent(utterance.id, "start", null)))
  }

  private fun init(proxy: Any, id: Int, method: String, out: MutableList<TtsEffect>) {
    if (engine == Engine.READY && !probe.alive()) {
      finish("error", "service", out, stopEngine = false)
      loseEngine(out)
    }
    when (engine) {
      Engine.READY -> out.add(TtsEffect.ReplyVoices(proxy, id, method))
      Engine.STARTING -> waiters.add(Waiter(proxy, id, method))
      Engine.NONE, Engine.FAILED -> {
        engine = Engine.STARTING
        initToken++
        waiters.add(Waiter(proxy, id, method))
        out.add(TtsEffect.InitEngine(initToken))
        out.add(TtsEffect.StartInitTimeout(initToken, TTS_INIT_TIMEOUT_MS))
      }
    }
  }

  // The engine in use no longer answers: it leaves READY, so the page's next init creates a new one, and
  // the focus is released.
  private fun loseEngine(out: MutableList<TtsEffect>) {
    abandonFocus(out)
    engine = Engine.NONE
    out.add(TtsEffect.ShutdownEngine)
  }

  // A voices request starts the engine like init; a failed engine answers with its failure and waits for
  // the page's next init to start again.
  private fun voices(proxy: Any, id: Int, out: MutableList<TtsEffect>) {
    if (engine == Engine.FAILED) {
      out.add(TtsEffect.Send(proxy, encodeTtsFailReply(id, "tts.voices", engineFailure)))
    } else {
      init(proxy, id, "tts.voices", out)
    }
  }

  private fun fail(code: String, out: MutableList<TtsEffect>) {
    engine = Engine.FAILED
    engineFailure = code
    for (waiter in waiters) out.add(TtsEffect.Send(waiter.proxy, encodeTtsFailReply(waiter.id, waiter.method, code)))
    waiters.clear()
  }

  private fun speak(proxy: Any, command: BridgeCommand.TtsSpeak, out: MutableList<TtsEffect>) {
    fun refuse(code: String) {
      out.add(TtsEffect.Send(proxy, encodeTtsEvent(command.utterance, "error", code)))
      // A refusal that follows a supersede leaves focus held with nothing playing: the grace releases it.
      if (current == null && focusHeld && !graceActive) {
        graceActive = true
        out.add(TtsEffect.StartGrace(TTS_GRACE_MS))
      }
    }
    if (hidden) return refuse("hidden")
    if (engine != Engine.READY) return refuse("not-ready")
    if (current != null) finish("stop", "superseded", out, abandon = false)
    when (probe.verdict(command.voice, command.locale, command.online)) {
      TtsVerdict.VOICE_UNAVAILABLE -> return refuse("voice-unavailable")
      TtsVerdict.LANGUAGE_UNAVAILABLE -> return refuse("language-unavailable")
      TtsVerdict.ENGINE_LOST -> {
        loseEngine(out)
        return refuse("not-ready")
      }
      TtsVerdict.SPEAK -> Unit
    }
    val chunks = ttsChunks(command.text, probe.maxInput())
    if (chunks.isEmpty()) return refuse("invalid")
    val utterance = Utterance(
      command.utterance, proxy, chunks, command.voice, command.locale, command.rate, command.pitch, command.online
    )
    current = utterance
    if (graceActive) {
      graceActive = false
      out.add(TtsEffect.CancelGrace)
    }
    if (focusHeld) {
      speakChunk(utterance, out)
    } else {
      focusPending = true
      out.add(TtsEffect.RequestFocus(TTS_PAUSE_WHEN_DUCKED))
    }
  }

  private fun speakChunk(utterance: Utterance, out: MutableList<TtsEffect>) {
    out.add(
      TtsEffect.Speak(
        "${utterance.id}#${utterance.index}",
        utterance.chunks[utterance.index],
        utterance.index == 0,
        if (ducked) TTS_DUCK_VOLUME else 1.0f,
        utterance.voice,
        utterance.locale,
        utterance.rate,
        utterance.pitch,
        utterance.online
      )
    )
  }

  // Ends the current utterance with one terminal event and drops its remaining chunks. A superseded
  // utterance keeps the focus for the next one.
  private fun finish(type: String, code: String, out: MutableList<TtsEffect>, abandon: Boolean = true, stopEngine: Boolean = true) {
    val utterance = current ?: return
    current = null
    out.add(TtsEffect.Send(utterance.proxy, encodeTtsEvent(utterance.id, type, code)))
    if (stopEngine) out.add(TtsEffect.EngineStop)
    if (abandon) abandonFocus(out)
  }

  private fun abandonFocus(out: MutableList<TtsEffect>) {
    if (graceActive) {
      graceActive = false
      out.add(TtsEffect.CancelGrace)
    }
    if (focusHeld || focusPending) out.add(TtsEffect.AbandonFocus)
    focusHeld = false
    focusPending = false
    ducked = false
  }

  // The page is gone: its speech stops, its pending chunks are dropped, its focus is released, and its
  // nonce can never act again.
  private fun endPage(out: MutableList<TtsEffect>) {
    finish("stop", "page", out)
    abandonFocus(out)
    val ended = page ?: return
    page = null
    retired.addLast(ended)
    while (retired.size > TTS_RETIRED_MAX) retired.removeFirst()
  }
}
