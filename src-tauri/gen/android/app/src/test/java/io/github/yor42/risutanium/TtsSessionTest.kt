package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// K1 to K7, K9 (lazy chunks), K12 and K13 (session half): the device-voice reducer, driven through fake
// proxies and a fake engine probe.
class TtsSessionTest {
  private class Proxy(val name: String)

  private class Rig {
    var verdict = TtsVerdict.SPEAK
    var alive = true
    val session = TtsSession(object : TtsProbe {
      override fun verdict(voice: String?, locale: String?, online: Boolean) = this@Rig.verdict
      override fun alive() = this@Rig.alive
      override fun maxInput() = 4000
    })
    val proxyA = Proxy("A")
    val proxyB = Proxy("B")
    val gen: Long get() = session.generation
  }

  private val pageA = "aaaaaaaaaaaaaaaa"
  private val pageB = "bbbbbbbbbbbbbbbb"
  private val idA1 = "$pageA-1"
  private val idA2 = "$pageA-2"
  private val idB1 = "$pageB-1"

  private fun speak(page: String, id: String, text: String = "Hello there.") =
    BridgeCommand.TtsSpeak(page, id, text, null, null, null, null)

  private fun ev(id: String, type: String, code: String? = null) = encodeTtsEvent(id, type, code)

  private fun speakEffect(utterance: String, text: String, flush: Boolean, volume: Float = 1.0f) =
    TtsEffect.Speak(utterance, text, flush, volume, null, null, null, null)

  // The engine is started and ready for the page, answered to the proxy.
  private fun ready(rig: Rig, page: String = pageA, proxy: Any = rig.proxyA) {
    rig.session.handle(rig.gen, proxy, BridgeCommand.TtsInit(page, 1))
    rig.session.engineInit(1, true, false)
  }

  // A speak whose focus is granted: returns the effects that follow the grant.
  private fun speaking(rig: Rig, page: String, id: String, text: String = "Hello there.", proxy: Any = rig.proxyA): List<TtsEffect> {
    val asked = rig.session.handle(rig.gen, proxy, speak(page, id, text))
    assertEquals(listOf<TtsEffect>(TtsEffect.RequestFocus(true)), asked)
    return rig.session.focusResult(true)
  }

  private val threeChunks = "a".repeat(150) + ". " + "b".repeat(150) + ". " + "c".repeat(150) + "."

  // K1
  @Test
  fun hidingWhileSpeakingStopsReleasesFocusAndRefusesLaterSpeaks() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "stop", "hidden")), TtsEffect.EngineStop, TtsEffect.AbandonFocus),
      rig.session.visible(false)
    )
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA2, "error", "hidden"))),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    )
    rig.session.visible(true)
    assertEquals(
      listOf<TtsEffect>(TtsEffect.RequestFocus(true)),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    )
  }

  @Test
  fun hidingWhileIdleInTheGraceReleasesTheFocus() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    rig.session.engineDone("$idA1#0")
    assertEquals(listOf<TtsEffect>(TtsEffect.CancelGrace, TtsEffect.AbandonFocus), rig.session.visible(false))
  }

  // K2
  @Test
  fun focusIsRequestedMayDuckBeforeTheFirstChunkAndADenialIsAnError() {
    val rig = Rig()
    ready(rig)
    assertEquals(
      listOf<TtsEffect>(TtsEffect.RequestFocus(true)),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA1))
    )
    assertEquals(listOf<TtsEffect>(speakEffect("$idA1#0", "Hello there.", true)), rig.session.focusResult(true))
    rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsStop(pageA, idA1))
    rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA2, "error", "focus-denied"))),
      rig.session.focusResult(false)
    )
    assertEquals(
      listOf<TtsEffect>(TtsEffect.RequestFocus(true)),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    )
  }

  // K3
  @Test
  fun focusIsKeptThroughTheGraceAndReleasedWhenItExpires() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    assertEquals(listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA1, "start"))), rig.session.engineStart("$idA1#0"))
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA1, "done")), TtsEffect.StartGrace(TTS_GRACE_MS)),
      rig.session.engineDone("$idA1#0")
    )
    // A speak inside the grace reuses the focus: no request, and the grace timer is cancelled.
    assertEquals(
      listOf(TtsEffect.CancelGrace, speakEffect("$idA2#0", "Hello there.", true)),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    )
    assertTrue(rig.session.graceExpired().isEmpty())
  }

  @Test
  fun anExpiredGraceAbandonsAndAStopAbandonsAtOnce() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    rig.session.engineDone("$idA1#0")
    assertEquals(listOf<TtsEffect>(TtsEffect.AbandonFocus), rig.session.graceExpired())
    assertTrue(rig.session.graceExpired().isEmpty())
    speaking(rig, pageA, idA2)
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA2, "stop", "stopped")), TtsEffect.EngineStop, TtsEffect.AbandonFocus),
      rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsStop(pageA, idA2))
    )
  }

  @Test
  fun anErrorAbandonsTheFocusAtOnce() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "error", "network")), TtsEffect.AbandonFocus),
      rig.session.engineError("$idA1#0", "network")
    )
  }

  // K4
  @Test
  fun aFullOrTransientFocusLossStopsTheReading() {
    for (change in listOf(TtsFocusChange.LOSS, TtsFocusChange.LOSS_TRANSIENT)) {
      val rig = Rig()
      ready(rig)
      speaking(rig, pageA, idA1)
      assertEquals(
        listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "stop", "focus-lost")), TtsEffect.EngineStop, TtsEffect.AbandonFocus),
        rig.session.focusChange(change)
      )
    }
  }

  @Test
  fun aMayDuckLossLowersTheNextChunkOnlyAndAGainRestoresIt() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1, threeChunks)
    assertTrue(rig.session.focusChange(TtsFocusChange.LOSS_TRANSIENT_CAN_DUCK).isEmpty())
    val next = rig.session.engineDone("$idA1#0").single() as TtsEffect.Speak
    assertEquals("$idA1#1", next.utterance)
    assertEquals(TTS_DUCK_VOLUME, next.volume, 0f)
    assertTrue(rig.session.focusChange(TtsFocusChange.GAIN).isEmpty())
    val restored = rig.session.engineDone("$idA1#1").single() as TtsEffect.Speak
    assertEquals(1.0f, restored.volume, 0f)
  }

  @Test
  fun abandoningTheFocusClearsTheDuck() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    rig.session.focusChange(TtsFocusChange.LOSS_TRANSIENT_CAN_DUCK)
    rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsStop(pageA, idA1))
    rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    val first = rig.session.focusResult(true).single() as TtsEffect.Speak
    assertEquals(1.0f, first.volume, 0f)
  }

  @Test
  fun aDuckedUtteranceStartsAtTheReducedVolume() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    rig.session.focusChange(TtsFocusChange.LOSS_TRANSIENT_CAN_DUCK)
    rig.session.engineDone("$idA1#0")
    val second = rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    assertEquals(TTS_DUCK_VOLUME, (second.last() as TtsEffect.Speak).volume, 0f)
  }

  // K5
  @Test
  fun staleCallbacksAreIgnoredAndEachSpeakHasOneTerminalEvent() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    assertTrue(rig.session.engineDone("$pageA-9#0").isEmpty())
    assertTrue(rig.session.engineDone("$idA1#4").isEmpty())
    assertTrue(rig.session.engineError("garbage", "network").isEmpty())
    assertTrue(rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsStop(pageA, idA2)).isEmpty())
    rig.session.engineStart("$idA1#0")
    assertEquals(2, rig.session.engineDone("$idA1#0").size)
    assertTrue(rig.session.engineDone("$idA1#0").isEmpty())
    assertTrue(rig.session.engineError("$idA1#0", "network").isEmpty())
  }

  @Test
  fun aNewIdSupersedesTheOldOneAndKeepsTheFocus() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    assertEquals(
      listOf(
        TtsEffect.Send(rig.proxyA, ev(idA1, "stop", "superseded")),
        TtsEffect.EngineStop,
        speakEffect("$idA2#0", "Hello there.", true)
      ),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    )
    assertTrue(rig.session.engineDone("$idA1#0").isEmpty())
  }

  @Test
  fun aVerdictRefusalIsOneErrorForThatId() {
    val rig = Rig()
    ready(rig)
    rig.verdict = TtsVerdict.LANGUAGE_UNAVAILABLE
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA1, "error", "language-unavailable"))),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA1))
    )
    rig.verdict = TtsVerdict.VOICE_UNAVAILABLE
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA2, "error", "voice-unavailable"))),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    )
    assertTrue(rig.session.engineDone("$idA1#0").isEmpty())
  }

  // K6
  @Test
  fun initStartsTheEngineWithAFiveSecondTimeoutAndRepliesWhenReady() {
    val rig = Rig()
    assertEquals(
      listOf(TtsEffect.InitEngine(1), TtsEffect.StartInitTimeout(1, 5000)),
      rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsInit(pageA, 11))
    )
    assertTrue(rig.session.handle(rig.gen, rig.proxyB, BridgeCommand.TtsVoices(pageA, 12)).isEmpty())
    assertEquals(
      listOf(
        TtsEffect.CancelInitTimeout,
        TtsEffect.ReplyVoices(rig.proxyA, 11, "tts.init"),
        TtsEffect.ReplyVoices(rig.proxyB, 12, "tts.voices")
      ),
      rig.session.engineInit(1, true, false)
    )
    assertEquals(
      listOf<TtsEffect>(TtsEffect.ReplyVoices(rig.proxyA, 13, "tts.init")),
      rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsInit(pageA, 13))
    )
  }

  @Test
  fun anInitThatNeverAnswersFailsAtTheTimeoutAndALateAnswerIsIgnored() {
    val rig = Rig()
    rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsInit(pageA, 11))
    assertEquals(
      listOf(
        TtsEffect.ShutdownEngine,
        TtsEffect.Send(rig.proxyA, encodeTtsFailReply(11, "tts.init", "init-timeout"))
      ),
      rig.session.initTimeout(1)
    )
    assertTrue(rig.session.engineInit(1, true, false).isEmpty())
    assertEquals(
      listOf(TtsEffect.InitEngine(2), TtsEffect.StartInitTimeout(2, 5000)),
      rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsInit(pageA, 12))
    )
  }

  @Test
  fun aMissingEngineAndAFailedInitAreDistinctCodes() {
    val missing = Rig()
    missing.session.handle(missing.gen, missing.proxyA, BridgeCommand.TtsInit(pageA, 11))
    assertEquals(
      listOf(TtsEffect.CancelInitTimeout, TtsEffect.Send(missing.proxyA, encodeTtsFailReply(11, "tts.init", "engine-missing"))),
      missing.session.engineInit(1, false, true)
    )
    val broken = Rig()
    broken.session.handle(broken.gen, broken.proxyA, BridgeCommand.TtsInit(pageA, 11))
    assertEquals(
      listOf(TtsEffect.CancelInitTimeout, TtsEffect.Send(broken.proxyA, encodeTtsFailReply(11, "tts.init", "init-failed"))),
      broken.session.engineInit(1, false, false)
    )
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(broken.proxyA, encodeTtsFailReply(12, "tts.voices", "init-failed"))),
      broken.session.handle(broken.gen, broken.proxyA, BridgeCommand.TtsVoices(pageA, 12))
    )
  }

  @Test
  fun aSpeakBeforeTheEngineIsReadyIsNotReady() {
    val rig = Rig()
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA1, "error", "not-ready"))),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA1))
    )
    rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsInit(pageA, 11))
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA1, "error", "not-ready"))),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA1))
    )
  }

  @Test
  fun openSettingsIsHandedToTheEdgeWithTheSendersProxy() {
    val rig = Rig()
    assertEquals(
      listOf<TtsEffect>(TtsEffect.OpenSettings(rig.proxyB, 5)),
      rig.session.handle(rig.gen, rig.proxyB, BridgeCommand.TtsOpenSettings(pageA, 5))
    )
  }

  // K7
  @Test
  fun aNewWebViewStopsForgetsTheIdAndRetiresTheOldListener() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    val oldGeneration = rig.gen
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "stop", "page")), TtsEffect.EngineStop, TtsEffect.AbandonFocus),
      rig.session.newPage()
    )
    assertEquals(oldGeneration + 1, rig.gen)
    assertTrue(rig.session.handle(oldGeneration, rig.proxyA, speak(pageA, idA2)).isEmpty())
    assertTrue(rig.session.handle(oldGeneration, rig.proxyA, BridgeCommand.TtsInit(pageA, 3)).isEmpty())
    assertTrue(rig.session.engineDone("$idA1#0").isEmpty())
  }

  // F3: the generation check alone drops a command from an old listener that carries a nonce nobody retired.
  @Test
  fun anOldListenersCommandWithAFreshNonceHasNoEffectOnTheLiveUtterance() {
    val rig = Rig()
    ready(rig)
    rig.session.newPage()
    val oldGeneration = rig.gen - 1
    val pageC = "cccccccccccccccc"
    val idC1 = "$pageC-1"
    speaking(rig, pageC, idC1)
    assertTrue(rig.session.handle(oldGeneration, rig.proxyB, speak(pageB, idB1)).isEmpty())
    assertTrue(rig.session.handle(oldGeneration, rig.proxyB, BridgeCommand.TtsPage(pageB)).isEmpty())
    assertTrue(rig.session.handle(oldGeneration, rig.proxyB, BridgeCommand.TtsStop(pageB, idB1)).isEmpty())
    assertEquals(
      listOf(
        TtsEffect.Send(rig.proxyA, ev(idC1, "start")),
        TtsEffect.Send(rig.proxyA, ev(idC1, "done")),
        TtsEffect.StartGrace(TTS_GRACE_MS)
      ),
      rig.session.engineDone("$idC1#0")
    )
  }

  @Test
  fun eventsGoToTheProxyThatSpokeEvenAfterAnotherProxyOfTheSamePageInits() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1, proxy = rig.proxyA)
    rig.session.handle(rig.gen, rig.proxyB, BridgeCommand.TtsInit(pageA, 9))
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "start"))),
      rig.session.engineStart("$idA1#0")
    )
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "stop", "stopped")), TtsEffect.EngineStop, TtsEffect.AbandonFocus),
      rig.session.handle(rig.gen, rig.proxyB, BridgeCommand.TtsStop(pageA, idA1))
    )
  }

  // K9 (session half)
  @Test
  fun chunksAreSpokenLazilyAtTheCurrentVolumeAndOneDoneFollowsTheLast() {
    val rig = Rig()
    ready(rig)
    val first = speaking(rig, pageA, idA1, threeChunks).single() as TtsEffect.Speak
    assertEquals("$idA1#0", first.utterance)
    assertTrue(first.queueFlush)
    val second = rig.session.engineDone("$idA1#0").single() as TtsEffect.Speak
    assertEquals("$idA1#1", second.utterance)
    assertEquals(false, second.queueFlush)
    assertEquals(threeChunks, first.text + second.text + (rig.session.engineDone("$idA1#1").single() as TtsEffect.Speak).text)
    val last = rig.session.engineDone("$idA1#2")
    assertEquals(
      listOf(
        TtsEffect.Send(rig.proxyA, ev(idA1, "start")),
        TtsEffect.Send(rig.proxyA, ev(idA1, "done")),
        TtsEffect.StartGrace(TTS_GRACE_MS)
      ),
      last
    )
  }

  // The mark of an online voice reaches the engine with every chunk; without it the host refuses the voice.
  @Test
  fun everyChunkOfAnOnlineVoiceCarriesTheMark() {
    val rig = Rig()
    ready(rig)
    rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsSpeak(pageA, idA1, threeChunks, "cloud", null, null, null, true))
    val first = rig.session.focusResult(true).single() as TtsEffect.Speak
    val second = rig.session.engineDone("$idA1#0").single() as TtsEffect.Speak
    assertEquals(listOf(true, true), listOf(first.online, second.online))
    assertEquals(listOf("cloud", "cloud"), listOf(first.voice, second.voice))
  }

  @Test
  fun anErrorOnAnyChunkDropsTheRest() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1, threeChunks)
    rig.session.engineDone("$idA1#0")
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "error", "synthesis")), TtsEffect.AbandonFocus),
      rig.session.engineError("$idA1#1", "synthesis")
    )
    assertTrue(rig.session.engineDone("$idA1#1").isEmpty())
    assertTrue(rig.session.engineDone("$idA1#2").isEmpty())
  }

  @Test
  fun aRefusedSpeakCallIsAServiceError() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "error", "service")), TtsEffect.AbandonFocus, TtsEffect.ShutdownEngine),
      rig.session.speakRefused("$idA1#0")
    )
  }

  // F1: an engine lost after READY leaves READY, so the next init creates a new one.
  private fun assertNextInitCreatesAnEngine(rig: Rig, token: Long) {
    assertEquals(
      listOf(TtsEffect.InitEngine(token), TtsEffect.StartInitTimeout(token, TTS_INIT_TIMEOUT_MS)),
      rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsInit(pageA, 21))
    )
  }

  @Test
  fun aLateInitFailureOfTheReadyEngineLeavesReady() {
    val rig = Rig()
    ready(rig)
    assertEquals(listOf<TtsEffect>(TtsEffect.ShutdownEngine), rig.session.engineInit(1, false, false))
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA1, "error", "not-ready"))),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA1))
    )
    assertNextInitCreatesAnEngine(rig, 2)
  }

  @Test
  fun aSpeakTheEngineRefusesLeavesReady() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    rig.session.speakRefused("$idA1#0")
    assertNextInitCreatesAnEngine(rig, 2)
  }

  @Test
  fun aServiceErrorMidUtteranceLeavesReady() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "error", "service")), TtsEffect.AbandonFocus, TtsEffect.ShutdownEngine),
      rig.session.engineError("$idA1#0", "service")
    )
    assertNextInitCreatesAnEngine(rig, 2)
  }

  @Test
  fun anEngineTheQueryFindsLostIsNotALanguageOrVoiceRefusal() {
    val rig = Rig()
    ready(rig)
    rig.verdict = TtsVerdict.ENGINE_LOST
    assertEquals(
      listOf(TtsEffect.ShutdownEngine, TtsEffect.Send(rig.proxyA, ev(idA1, "error", "not-ready"))),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA1))
    )
    assertNextInitCreatesAnEngine(rig, 2)
  }

  @Test
  fun anEngineLostAfterASupersedeReleasesTheFocusToo() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    rig.verdict = TtsVerdict.ENGINE_LOST
    val effects = rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    assertTrue(TtsEffect.AbandonFocus in effects)
    assertTrue(TtsEffect.StartGrace(TTS_GRACE_MS) !in effects)
    assertTrue(rig.session.graceExpired().isEmpty())
  }

  @Test
  fun aReadyEngineThatIsNoLongerAliveIsCreatedAgainByTheNextInit() {
    val rig = Rig()
    ready(rig)
    rig.alive = false
    assertEquals(
      listOf(TtsEffect.ShutdownEngine, TtsEffect.InitEngine(2), TtsEffect.StartInitTimeout(2, TTS_INIT_TIMEOUT_MS)),
      rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsInit(pageA, 21))
    )
  }

  // I1: an engine the init finds dead ends the utterance in flight with one terminal event.
  @Test
  fun anEngineTheInitFindsDeadEndsTheCurrentUtteranceWithOneServiceError() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    rig.alive = false
    assertEquals(
      listOf(
        TtsEffect.Send(rig.proxyA, ev(idA1, "error", "service")),
        TtsEffect.AbandonFocus,
        TtsEffect.ShutdownEngine,
        TtsEffect.InitEngine(2),
        TtsEffect.StartInitTimeout(2, TTS_INIT_TIMEOUT_MS)
      ),
      rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsInit(pageA, 21))
    )
    assertTrue(rig.session.engineDone("$idA1#0").isEmpty())
  }

  // A chunk after the first whose voice the host no longer allows ends the reading with that code and
  // keeps the engine: nothing falls back to an unchecked voice.
  @Test
  fun aLaterChunkTheHostRefusesForItsVoiceEndsTheReadingWithThatCode() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1, threeChunks)
    rig.session.engineDone("$idA1#0")
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "error", "voice-unavailable")), TtsEffect.AbandonFocus),
      rig.session.speakRefused("$idA1#1", "voice-unavailable")
    )
    assertTrue(rig.session.engineDone("$idA1#1").isEmpty())
    assertEquals(
      listOf<TtsEffect>(TtsEffect.ReplyVoices(rig.proxyA, 21, "tts.init")),
      rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsInit(pageA, 21))
    )
  }

  // F2: a speak refused after it superseded the playing utterance leaves no focus held while idle.
  @Test
  fun aRefusalAfterASupersedeStartsTheGraceAndTheFocusIsReleased() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    rig.verdict = TtsVerdict.LANGUAGE_UNAVAILABLE
    assertEquals(
      listOf(
        TtsEffect.Send(rig.proxyA, ev(idA1, "stop", "superseded")),
        TtsEffect.EngineStop,
        TtsEffect.Send(rig.proxyA, ev(idA2, "error", "language-unavailable")),
        TtsEffect.StartGrace(TTS_GRACE_MS)
      ),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2))
    )
    assertEquals(listOf<TtsEffect>(TtsEffect.AbandonFocus), rig.session.graceExpired())
  }

  // K12
  @Test
  fun aNewPageNonceEndsTheOldPageAndTheOldNonceIsDeadForGood() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1, threeChunks)
    // (a)
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "stop", "page")), TtsEffect.EngineStop, TtsEffect.AbandonFocus),
      rig.session.handle(rig.gen, rig.proxyB, BridgeCommand.TtsPage(pageB))
    )
    // (b)
    assertTrue(rig.session.engineDone("$idA1#0").isEmpty())
    // (c)
    assertTrue(rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2)).isEmpty())
    assertTrue(rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsPage(pageA)).isEmpty())
    // (d)
    assertEquals(
      listOf<TtsEffect>(TtsEffect.RequestFocus(true)),
      rig.session.handle(rig.gen, rig.proxyB, speak(pageB, idB1))
    )
    // (f)
    assertTrue(rig.session.handle(rig.gen, rig.proxyB, BridgeCommand.TtsPage(pageB)).isEmpty())
  }

  @Test
  fun aFirstInitOrSpeakFromANewNonceEndsTheOldPageToo() {
    for (first in listOf<BridgeCommand.TtsCommand>(BridgeCommand.TtsInit(pageB, 5), speak(pageB, idB1))) {
      val rig = Rig()
      ready(rig)
      speaking(rig, pageA, idA1, threeChunks)
      val effects = rig.session.handle(rig.gen, rig.proxyB, first)
      assertEquals(
        listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "stop", "page")), TtsEffect.EngineStop, TtsEffect.AbandonFocus),
        effects.take(3)
      )
      assertTrue(rig.session.engineDone("$idA1#0").isEmpty())
    }
  }

  @Test
  fun onlyTheLastEightEndedNoncesStayRetired() {
    val rig = Rig()
    for (n in 0..9) rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsPage("page%012d".format(n)))
    // Pages 0 to 8 ended; the oldest one fell out of the window and acts as a new page again.
    assertTrue(rig.session.handle(rig.gen, rig.proxyA, speak("page%012d".format(8), idA1)).isEmpty())
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA1, "error", "not-ready"))),
      rig.session.handle(rig.gen, rig.proxyA, speak("page%012d".format(0), idA1))
    )
  }

  // K13 (session half)
  @Test
  fun aPageStartEndsTheOldSpeechWithoutRetiringTheListener() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1, threeChunks)
    val generation = rig.gen
    assertEquals(
      listOf(TtsEffect.Send(rig.proxyA, ev(idA1, "stop", "page")), TtsEffect.EngineStop, TtsEffect.AbandonFocus),
      rig.session.pageStarted()
    )
    assertEquals(generation, rig.gen)
    assertTrue(rig.session.engineDone("$idA1#0").isEmpty())
    assertTrue(rig.session.handle(rig.gen, rig.proxyA, speak(pageA, idA2)).isEmpty())
    assertTrue(rig.session.handle(rig.gen, rig.proxyA, BridgeCommand.TtsPage(pageB)).isEmpty())
    assertEquals(
      listOf<TtsEffect>(TtsEffect.RequestFocus(true)),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageB, idB1))
    )
  }

  @Test
  fun destroyingEndsTheSpeechAndReleasesTheEngine() {
    val rig = Rig()
    ready(rig)
    speaking(rig, pageA, idA1)
    val effects = rig.session.destroy()
    assertTrue(TtsEffect.ShutdownEngine in effects)
    assertTrue(TtsEffect.EngineStop in effects)
    assertEquals(
      listOf<TtsEffect>(TtsEffect.Send(rig.proxyA, ev(idA2, "error", "not-ready"))),
      rig.session.handle(rig.gen, rig.proxyA, speak(pageB, idA2))
    )
  }
}
