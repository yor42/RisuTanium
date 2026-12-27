package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// K8 (the language verdict), K9 (chunks), K11 (the settings screens) and the host-to-page encoders against
// the frozen fixture the page reads.
class TtsPolicyTest {
  private fun fixture(): JsonObj =
    SchedJson.parse(javaClass.getResourceAsStream("/tts-host-messages.json")!!.readBytes()) as JsonObj

  private fun hostToPage(name: String): String =
    (fixture()["hostToPage"] as JsonArr).items.map { it as JsonObj }.first { it.str("name") == name }.str("json")!!

  private val installed = TtsVoice("en-a", "en-US", installed = true, network = false)

  @Test
  fun aNamedVoiceThatIsMissingOrNeedsTheNetworkIsUnavailable() {
    assertEquals(TtsVerdict.VOICE_UNAVAILABLE, languageVerdict("en-a", null, 0))
    assertEquals(TtsVerdict.VOICE_UNAVAILABLE, languageVerdict("en-a", installed.copy(network = true), 0))
  }

  // MC-17087: an online voice speaks only when the command carries the user's permission; its data is not on the phone.
  @Test
  fun aNamedNetworkVoiceSpeaksOnlyWithTheUsersPermission() {
    val cloud = TtsVoice("en-c", "en-US", installed = false, network = true)
    assertEquals(TtsVerdict.SPEAK, languageVerdict("en-c", cloud, -1, online = true))
    assertEquals(TtsVerdict.VOICE_UNAVAILABLE, languageVerdict("en-c", cloud, 0))
    assertEquals(TtsVerdict.VOICE_UNAVAILABLE, languageVerdict("en-c", null, 0, online = true))
    assertEquals(TtsVerdict.LANGUAGE_UNAVAILABLE, languageVerdict(null, null, 0, unnamedNotLocal = true, online = true))
  }

  @Test
  fun anUninstalledVoiceOrALanguageWithoutDataIsLanguageUnavailable() {
    assertEquals(TtsVerdict.LANGUAGE_UNAVAILABLE, languageVerdict("en-a", installed.copy(installed = false), 0))
    assertEquals(TtsVerdict.LANGUAGE_UNAVAILABLE, languageVerdict("en-a", installed, -1))
    assertEquals(TtsVerdict.LANGUAGE_UNAVAILABLE, languageVerdict("en-a", installed, -2))
    assertEquals(TtsVerdict.LANGUAGE_UNAVAILABLE, languageVerdict(null, null, -1))
  }

  @Test
  fun anAvailableLanguageSpeaksWithoutANamedVoiceOrWithAnInstalledOne() {
    assertEquals(TtsVerdict.SPEAK, languageVerdict(null, null, 0))
    assertEquals(TtsVerdict.SPEAK, languageVerdict(null, null, 2))
    assertEquals(TtsVerdict.SPEAK, languageVerdict("en-a", installed, 1))
  }

  // MC-14438: with no voice chosen, the voice the engine will actually use (the default, or the locale's
  // own default) that is not proven local is language data that is missing.
  @Test
  fun anUnnamedVoiceThatIsNotLocalIsLanguageUnavailable() {
    assertEquals(TtsVerdict.LANGUAGE_UNAVAILABLE, languageVerdict(null, null, 0, unnamedNotLocal = true))
    assertEquals(TtsVerdict.LANGUAGE_UNAVAILABLE, languageVerdict(null, null, 2, unnamedNotLocal = true))
    assertEquals(TtsVerdict.SPEAK, languageVerdict(null, null, 0, unnamedNotLocal = false))
    assertEquals(TtsVerdict.SPEAK, languageVerdict("en-a", installed, 0, unnamedNotLocal = false))
  }

  @Test
  fun anUnnamedRequestIsNotLocalWhenTheEffectiveVoiceNeedsTheNetworkOrIsUnknown() {
    assertTrue(unnamedVoiceNotLocal(null, installed.copy(network = true)))
    assertTrue(unnamedVoiceNotLocal(null, installed.copy(installed = false)))
    assertTrue(unnamedVoiceNotLocal(null, null))
    assertFalse(unnamedVoiceNotLocal(null, installed))
    assertFalse(unnamedVoiceNotLocal("en-a", installed.copy(network = true)))
    assertFalse(unnamedVoiceNotLocal("en-a", null))
  }

  // The locale-only path: the verdict is the pure rule fed with the locale's effective voice.
  @Test
  fun aLocaleOnlyRequestWithANetworkEffectiveVoiceIsLanguageUnavailable() {
    val effective = installed.copy(network = true)
    assertEquals(TtsVerdict.LANGUAGE_UNAVAILABLE, languageVerdict(null, null, 0, unnamedVoiceNotLocal(null, effective)))
    assertEquals(TtsVerdict.SPEAK, languageVerdict(null, null, 0, unnamedVoiceNotLocal(null, installed)))
  }

  @Test
  fun engineErrorCodesMapToTheWireCodes() {
    assertEquals("synthesis", engineErrorCode(-3))
    assertEquals("service", engineErrorCode(-4))
    assertEquals("output", engineErrorCode(-5))
    assertEquals("network", engineErrorCode(-6))
    assertEquals("network", engineErrorCode(-7))
    assertEquals("invalid", engineErrorCode(-8))
    assertEquals("language-unavailable", engineErrorCode(-9))
    assertEquals("synthesis", engineErrorCode(-1))
  }

  @Test
  fun everyEngineCodeIsOneOfTheFixtureErrorCodes() {
    val errors = ((fixture().obj("codes")!!["error"]) as JsonArr).items.map { (it as JsonStr).value }
    for (code in -12..0) assertTrue("$code", engineErrorCode(code) in errors)
  }

  @Test
  fun theRateIsTheProfileValueThenTheSystemDefaultThenOneAndAlwaysBounded() {
    assertEquals(1.5f, ttsRate(1.5, 200), 0f)
    assertEquals(2.0f, ttsRate(null, 200), 0f)
    assertEquals(1.0f, ttsRate(null, null), 0f)
    assertEquals(0.25f, ttsRate(0.01, null), 0f)
    assertEquals(4.0f, ttsRate(null, 900), 0f)
  }

  @Test
  fun theTtsSettingsScreenIsTriedBeforeTheGeneralSettings() {
    assertEquals(listOf("com.android.settings.TTS_SETTINGS", "android.settings.SETTINGS"), settingsIntents())
  }

  @Test
  fun settingsFallBackToTheNextScreenAndReportWhetherAnyStarted() {
    val tried = ArrayList<String>()
    assertTrue(openFirstSettings(settingsIntents()) { tried.add(it); it == ANDROID_SETTINGS_ACTION })
    assertEquals(settingsIntents(), tried)
    tried.clear()
    assertTrue(openFirstSettings(settingsIntents()) { tried.add(it); true })
    assertEquals(listOf(TTS_SETTINGS_ACTION), tried)
    assertFalse(openFirstSettings(settingsIntents()) { false })
  }

  @Test
  fun shortTextIsOneChunkAndChunksJoinBackToTheText() {
    assertEquals(listOf("Hello there."), ttsChunks("Hello there.", 4000))
    val text = "First sentence. Second one! Third? 넷째 문장입니다。다섯째！여섯째？\nlast line"
    assertEquals(text, ttsChunks(text, 4000, softCap = 20).joinToString(""))
  }

  @Test
  fun wholeSentencesArePackedUpToTheSoftCap() {
    val sentence = "Twelve chars"
    val text = "$sentence. $sentence. $sentence."
    val chunks = ttsChunks(text, 4000, softCap = 30)
    assertEquals(text, chunks.joinToString(""))
    assertEquals(listOf("$sentence. $sentence.", " $sentence."), chunks)
  }

  @Test
  fun aChunkNeverExceedsTheEnginesInputLimit() {
    val text = "word ".repeat(200)
    val chunks = ttsChunks(text, 50, softCap = 200)
    assertEquals(text, chunks.joinToString(""))
    assertTrue(chunks.all { it.length <= 50 })
    assertTrue(chunks.size > 1)
  }

  @Test
  fun aLongSentenceSplitsAtWhitespaceThenAtTheCap() {
    val spaced = "alpha beta gamma delta epsilon zeta eta theta"
    val parts = ttsChunks(spaced, 4000, softCap = 16)
    assertEquals(spaced, parts.joinToString(""))
    assertTrue(parts.all { it.length <= 16 })
    assertTrue(parts.dropLast(1).all { it.endsWith(" ") })
    val solid = "x".repeat(50)
    val hard = ttsChunks(solid, 4000, softCap = 16)
    assertEquals(solid, hard.joinToString(""))
    assertEquals(listOf(16, 16, 16, 2), hard.map { it.length })
  }

  @Test
  fun aCutNeverFallsInsideASurrogatePair() {
    val pair = "😀"
    val text = "a".repeat(15) + pair.repeat(10)
    val chunks = ttsChunks(text, 4000, softCap = 16)
    assertEquals(text, chunks.joinToString(""))
    for (chunk in chunks) {
      assertFalse(Character.isLowSurrogate(chunk.first()))
      assertFalse(Character.isHighSurrogate(chunk.last()))
    }
  }

  @Test
  fun koreanAndMixedTextSurviveChunkingWhole() {
    val text = "안녕하세요. Hello world! 오늘은 날씨가 좋네요。\n" + "가나다라마바사 ".repeat(40)
    val chunks = ttsChunks(text, 4000)
    assertEquals(text, chunks.joinToString(""))
    assertTrue(chunks.all { it.length <= 200 })
  }

  @Test
  fun aBlankChunkIsMergedIntoItsNeighbour() {
    val chunks = ttsChunks("\n\n" + "Hello there." + " ".repeat(6) + "Bye.", 4000, softCap = 12)
    assertTrue(chunks.none { it.isBlank() })
    assertEquals("\n\nHello there." + " ".repeat(6) + "Bye.", chunks.joinToString(""))
  }

  @Test
  fun theEncodersAreTheFixtureBytes() {
    val voices = listOf(
      TtsVoice("en-us-x-sfg-local", "en-US", installed = true, network = false),
      TtsVoice("ko-kr-x-ism-network", "ko-KR", installed = false, network = true)
    )
    assertEquals(hostToPage("initOk"), encodeTtsVoicesReply(7, "tts.init", voices, "en-us-x-sfg-local"))
    assertEquals(hostToPage("voicesNone"), encodeTtsVoicesReply(8, "tts.voices", emptyList(), null))
    assertEquals(hostToPage("initEngineMissing"), encodeTtsFailReply(7, "tts.init", "engine-missing"))
    assertEquals(hostToPage("initTimeout"), encodeTtsFailReply(7, "tts.init", "init-timeout"))
    assertEquals(hostToPage("settingsOk"), encodeTtsSettingsReply(9, true))
    assertEquals(hostToPage("settingsNone"), encodeTtsSettingsReply(9, false))
    val id = fixture().str("utterance")!!
    assertEquals(hostToPage("eventStart"), encodeTtsEvent(id, "start", null))
    assertEquals(hostToPage("eventDone"), encodeTtsEvent(id, "done", null))
    assertEquals(hostToPage("eventErrorLanguage"), encodeTtsEvent(id, "error", "language-unavailable"))
    assertEquals(hostToPage("eventStopHidden"), encodeTtsEvent(id, "stop", "hidden"))
  }
}
