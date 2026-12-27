package io.github.yor42.risutanium

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Log
import androidx.webkit.JavaScriptReplyProxy
import java.util.Locale

// The edge of the device-voice bridge: it applies the effects of TtsSession on the main thread. One
// TextToSpeech lives for the process, created on the first init. Every engine, focus and timer callback
// is posted to the main thread and handed to the session, which ignores a stale one. Logs carry neither
// the text nor the page nonce.
class TtsHost private constructor() : TtsProbe {
  private val mainHandler = Handler(Looper.getMainLooper())
  private val session = TtsSession(this)
  private var context: Context? = null
  private var tts: TextToSpeech? = null
  private var focusRequest: AudioFocusRequest? = null
  private var graceRunnable: Runnable? = null
  private var timeoutRunnable: Runnable? = null

  // Main thread only. Effects an effect produced are applied after the current ones, in order.
  private val queue = ArrayDeque<TtsEffect>()
  private var applying = false

  val generation: Long get() = session.generation

  fun attach(applicationContext: Context) {
    context = applicationContext
  }

  fun handle(listenerGeneration: Long, proxy: JavaScriptReplyProxy, command: BridgeCommand.TtsCommand) =
    applyEffects(session.handle(listenerGeneration, proxy, command))

  fun newPage() = applyEffects(session.newPage())

  fun pageStarted() {
    Log.i(TAG, "page start")
    applyEffects(session.pageStarted())
  }

  fun visible(visible: Boolean) = applyEffects(session.visible(visible))

  fun shutdown() = applyEffects(session.destroy())

  override fun maxInput(): Int = try {
    TextToSpeech.getMaxSpeechInputLength()
  } catch (error: Exception) {
    4000
  }

  // A TextToSpeech that lost its engine's connection answers no query: its voice list comes back null.
  override fun alive(): Boolean {
    val engine = tts ?: return false
    return try {
      engine.voices != null
    } catch (error: Exception) {
      false
    }
  }

  override fun verdict(voice: String?, locale: String?, online: Boolean): TtsVerdict {
    val engine = tts ?: return TtsVerdict.ENGINE_LOST
    return try {
      val all = engine.voices ?: return TtsVerdict.ENGINE_LOST
      val found = voice?.let { name -> all.firstOrNull { it.name == name } }
      if (voice == null) selectUnnamedVoice(engine, locale)
      val language = when {
        found != null -> found.locale
        locale != null -> Locale.forLanguageTag(locale)
        else -> engine.voice?.locale ?: Locale.getDefault()
      }
      val notLocal = unnamedVoiceNotLocal(voice, engine.voice?.let { toVoice(it) })
      languageVerdict(voice, found?.let { toVoice(it) }, engine.isLanguageAvailable(language), notLocal, online)
    } catch (error: Exception) {
      Log.w(TAG, "language check failed: ${error.javaClass.name}")
      TtsVerdict.LANGUAGE_UNAVAILABLE
    }
  }

  // The selection a speak with no named voice applies: the locale's own default voice, else the engine's
  // default voice. Afterwards `engine.voice` is the voice the engine will actually use, or null when the
  // engine holds none.
  @Suppress("DEPRECATION")
  private fun selectUnnamedVoice(engine: TextToSpeech, locale: String?) {
    if (locale != null) engine.setLanguage(Locale.forLanguageTag(locale)) else engine.defaultVoice?.let { engine.setVoice(it) }
  }

  private fun toVoice(voice: Voice): TtsVoice = TtsVoice(
    voice.name,
    voice.locale.toLanguageTag(),
    !voice.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED),
    voice.isNetworkConnectionRequired
  )

  private fun voiceList(): Pair<List<TtsVoice>, String?> {
    val engine = tts ?: return Pair(emptyList(), null)
    return try {
      Pair((engine.voices ?: emptySet()).map { toVoice(it) }, engine.defaultVoice?.name)
    } catch (error: Exception) {
      Log.w(TAG, "voice list failed: ${error.javaClass.name}")
      Pair(emptyList(), null)
    }
  }

  private fun applyEffects(effects: List<TtsEffect>) {
    queue.addAll(effects)
    if (applying) return
    applying = true
    try {
      while (queue.isNotEmpty()) {
        val effect = queue.removeFirst()
        try {
          perform(effect)
        } catch (error: Exception) {
          Log.w(TAG, "effect failed: ${effect.javaClass.simpleName} ${error.javaClass.name}")
        }
      }
    } finally {
      applying = false
    }
  }

  private fun perform(effect: TtsEffect) {
    when (effect) {
      is TtsEffect.Send -> send(effect.proxy, effect.json)
      is TtsEffect.ReplyVoices -> {
        val (voices, default) = voiceList()
        send(effect.proxy, encodeTtsVoicesReply(effect.id, effect.method, voices, default))
      }
      is TtsEffect.OpenSettings -> {
        val started = openFirstSettings(settingsIntents(), ::startSettings)
        send(effect.proxy, encodeTtsSettingsReply(effect.id, started))
      }
      is TtsEffect.InitEngine -> initEngine(effect.token)
      is TtsEffect.ShutdownEngine -> shutdownEngine()
      is TtsEffect.StartInitTimeout -> {
        cancelInitTimeout()
        val runnable = Runnable { applyEffects(session.initTimeout(effect.token)) }
        timeoutRunnable = runnable
        mainHandler.postDelayed(runnable, effect.ms)
      }
      is TtsEffect.CancelInitTimeout -> cancelInitTimeout()
      is TtsEffect.RequestFocus -> applyEffects(session.focusResult(requestFocus(effect.pauseWhenDucked)))
      is TtsEffect.AbandonFocus -> abandonFocus()
      is TtsEffect.StartGrace -> {
        cancelGrace()
        val runnable = Runnable { applyEffects(session.graceExpired()) }
        graceRunnable = runnable
        mainHandler.postDelayed(runnable, effect.ms)
      }
      is TtsEffect.CancelGrace -> cancelGrace()
      is TtsEffect.Speak -> speak(effect)
      is TtsEffect.EngineStop -> tts?.stop()
    }
  }

  private fun send(proxy: Any, json: String) {
    try {
      (proxy as? JavaScriptReplyProxy)?.postMessage(json)
    } catch (error: Exception) {
      Log.w(TAG, "reply failed: ${error.javaClass.name}")
    }
  }

  private fun cancelGrace() {
    graceRunnable?.let { mainHandler.removeCallbacks(it) }
    graceRunnable = null
  }

  private fun cancelInitTimeout() {
    timeoutRunnable?.let { mainHandler.removeCallbacks(it) }
    timeoutRunnable = null
  }

  private fun startSettings(action: String): Boolean {
    val app = context ?: return false
    return try {
      app.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (error: Exception) {
      false
    }
  }

  private fun initEngine(token: Long) {
    shutdownEngine()
    val app = context
    if (app == null) {
      mainHandler.post { applyEffects(session.engineInit(token, false, true)) }
      return
    }
    var created: TextToSpeech? = null
    created = TextToSpeech(app) { status ->
      mainHandler.post {
        val engine = created
        if (status == TextToSpeech.SUCCESS && engine != null && tts === engine) {
          engine.setAudioAttributes(speechAttributes())
          engine.setOnUtteranceProgressListener(progressListener())
          applyEffects(session.engineInit(token, true, false))
        } else {
          val noEngines = status != TextToSpeech.SUCCESS && !hasEngine(app)
          if (engine != null && tts === engine) {
            engine.shutdown()
            tts = null
          } else {
            engine?.shutdown()
          }
          applyEffects(session.engineInit(token, false, noEngines))
        }
      }
    }
    tts = created
  }

  private fun hasEngine(app: Context): Boolean = try {
    app.packageManager.queryIntentServices(Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE), 0).isNotEmpty()
  } catch (error: Exception) {
    true
  }

  private fun shutdownEngine() {
    val engine = tts ?: return
    tts = null
    try {
      engine.shutdown()
    } catch (error: Exception) {
      Log.w(TAG, "shutdown failed: ${error.javaClass.name}")
    }
  }

  private fun speechAttributes(): AudioAttributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_MEDIA)
    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
    .build()

  private fun progressListener() = object : UtteranceProgressListener() {
    override fun onStart(utteranceId: String?) {
      val id = utteranceId ?: return
      mainHandler.post { applyEffects(session.engineStart(id)) }
    }

    override fun onDone(utteranceId: String?) {
      val id = utteranceId ?: return
      mainHandler.post { applyEffects(session.engineDone(id)) }
    }

    @Deprecated("Replaced by onError(String, Int)")
    override fun onError(utteranceId: String?) {
      val id = utteranceId ?: return
      mainHandler.post { applyEffects(session.engineError(id, "synthesis")) }
    }

    override fun onError(utteranceId: String?, errorCode: Int) {
      val id = utteranceId ?: return
      mainHandler.post { applyEffects(session.engineError(id, engineErrorCode(errorCode))) }
    }
  }

  private fun refuseSpeak(effect: TtsEffect.Speak, code: String) =
    applyEffects(session.speakRefused(effect.utterance, code))

  @Suppress("DEPRECATION")
  private fun speak(effect: TtsEffect.Speak) {
    val engine = tts ?: return applyEffects(session.speakRefused(effect.utterance))
    val rate = ttsRate(effect.rate, systemPercent(Settings.Secure.TTS_DEFAULT_RATE))
    val pitch = ttsRate(effect.pitch, systemPercent(Settings.Secure.TTS_DEFAULT_PITCH))
    engine.setSpeechRate(rate)
    engine.setPitch(pitch)
    // Every chunk re-resolves its voice: one that vanished, or a network one the user did not allow, ends the reading.
    // The engine may refuse setVoice for a voice it lists and then keeps the voice it already holds. A held
    // network voice never speaks in place of the on-device one that was asked for.
    var network = false
    if (effect.voice != null) {
      val named = engine.voices?.firstOrNull { it.name == effect.voice }
      if (named == null || (named.isNetworkConnectionRequired && !effect.online)) return refuseSpeak(effect, "voice-unavailable")
      engine.setVoice(named)
      network = named.isNetworkConnectionRequired
      if (!network && engine.voice?.isNetworkConnectionRequired == true) return refuseSpeak(effect, "voice-unavailable")
    } else {
      selectUnnamedVoice(engine, effect.locale)
      if (unnamedVoiceNotLocal(null, engine.voice?.let { toVoice(it) })) return refuseSpeak(effect, "language-unavailable")
    }
    val params = Bundle()
    params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, effect.volume)
    // Except for an online voice the user chose, reply text never leaves the phone: the engine is asked for
    // on-device synthesis only (MC-14438).
    if (!network) params.putBoolean(TextToSpeech.Engine.KEY_FEATURE_EMBEDDED_SYNTHESIS, true)
    val mode = if (effect.queueFlush) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
    if (engine.speak(effect.text, mode, params, effect.utterance) != TextToSpeech.SUCCESS) {
      applyEffects(session.speakRefused(effect.utterance))
    }
  }

  private fun systemPercent(name: String): Int? {
    val app = context ?: return null
    return try {
      Settings.Secure.getInt(app.contentResolver, name)
    } catch (error: Exception) {
      null
    }
  }

  private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
    val mapped = when (change) {
      AudioManager.AUDIOFOCUS_GAIN -> TtsFocusChange.GAIN
      AudioManager.AUDIOFOCUS_LOSS -> TtsFocusChange.LOSS
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> TtsFocusChange.LOSS_TRANSIENT
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> TtsFocusChange.LOSS_TRANSIENT_CAN_DUCK
      else -> null
    }
    if (mapped != null) mainHandler.post { applyEffects(session.focusChange(mapped)) }
  }

  // Transient may-duck focus for the reading only. Below API 26 the legacy call has no pause-when-ducked flag.
  @Suppress("DEPRECATION")
  private fun requestFocus(pauseWhenDucked: Boolean): Boolean {
    val audio = context?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
    val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(speechAttributes())
        .setWillPauseWhenDucked(pauseWhenDucked)
        .setOnAudioFocusChangeListener(focusListener, mainHandler)
        .build()
      focusRequest = request
      audio.requestAudioFocus(request)
    } else {
      audio.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    }
    return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
  }

  @Suppress("DEPRECATION")
  private fun abandonFocus() {
    val audio = context?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest?.let { audio.abandonAudioFocusRequest(it) }
      focusRequest = null
    } else {
      audio.abandonAudioFocus(focusListener)
    }
  }

  companion object {
    private const val TAG = "TtsHost"
    val shared = TtsHost()
  }
}
