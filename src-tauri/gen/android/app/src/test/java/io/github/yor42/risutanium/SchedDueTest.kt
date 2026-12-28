package io.github.yor42.risutanium

import java.io.File
import java.nio.file.Files
import java.util.Base64
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class FakeMarks : ClaimMarks {
  val calls = ArrayList<ClaimMarkRequest>()
  var result = MarkResult.OK
  var onCall: (() -> Unit)? = null

  override fun mark(request: ClaimMarkRequest, now: Long): MarkResult {
    onCall?.invoke()
    calls.add(request)
    return result
  }
}

class SchedDueTest {
  private lateinit var root: File
  private lateinit var fs: FaultFsOps
  private lateinit var store: SchedStore
  private lateinit var marks: FakeMarks
  private lateinit var due: SchedDue

  private val good: String = Base64.getEncoder().encodeToString(VaultEnvelope.seal(ByteArray(8) { 1 }, ByteArray(44) { 2 }))

  @Before
  fun setUp() {
    root = Files.createTempDirectory("sched-due").toFile()
    fs = FaultFsOps(TempFsOps(root))
    store = SchedStore(fs, root.path.replace('\\', '/'))
    marks = FakeMarks()
    due = SchedDue(store, marks, { text -> try { Base64.getDecoder().decode(text) } catch (e: IllegalArgumentException) { null } }, { 77L }, { "inst-1" })
  }

  @After
  fun tearDown() {
    root.deleteRecursively()
  }

  private fun entry(
    rev: String = "r1",
    slots: String = """[{"key":"2026-12-20T09:00","at":1000},{"key":"2026-12-21T09:00","at":2000}]""",
    envelope: String = good,
    extra: String = ""
  ): String =
    """{"kind":"run","exec":"e1","rev":"$rev","arm":{"hv":1,"hash":"h","at":500},"stamp":"s","conversationId":"c1","text":"hi","preset":{"id":"p","name":"n"},"slots":$slots,"prepAt":400,"request":{"format":"openai","method":"POST","url":"https://x.invalid/v1","headers":{"a":"b"},"body":"{}"},"credential":{"envelope":"$envelope","placement":{"kind":"bearer","name":"Authorization"}},"maxTokens":100,"promptTokensEstimate":10,"convAllowance":0,"notice":{"title":"t","publicTitle":"p"}$extra}"""

  private fun key(id: String) = SchedJson.stringify(JsonStr(id))

  private fun patch(
    vararg entries: Pair<String, String?>,
    switchOn: Boolean? = null,
    cancel: List<String>? = null,
    caps: String? = null,
    extra: String = ""
  ): String {
    val parts = ArrayList<String>()
    if (switchOn != null) parts.add("\"switch\":{\"on\":$switchOn}")
    if (caps != null) parts.add("\"caps\":$caps")
    if (entries.isNotEmpty()) parts.add("\"entries\":{" + entries.joinToString(",") { key(it.first) + ":" + (it.second ?: "null") } + "}")
    if (cancel != null) parts.add("\"cancel\":[" + cancel.joinToString(",") { key(it) } + "]")
    if (extra.isNotEmpty()) parts.add(extra)
    return "{" + parts.joinToString(",") + "}"
  }

  private fun dueBytes(): ByteArray? = File(store.path(SCHED_DUE_FILE)).takeIf { it.isFile }?.readBytes()
  private fun dueText(): String = String(dueBytes()!!, Charsets.UTF_8)
  private fun dueTree(): JsonObj = SchedJson.parseText(dueText()) as JsonObj
  private fun refused(r: SyncResult): SyncResult.Refused = r as SyncResult.Refused
  private fun plantDue(text: String) {
    File(store.path(SCHED_DUE_FILE)).writeBytes(text.toByteArray(Charsets.UTF_8))
  }

  private fun assertRefusedUntouched(code: String, run: () -> SyncResult) {
    val before = dueBytes()
    val result = run()
    assertEquals(code, refused(result).code)
    assertArrayEquals(before, dueBytes())
  }

  // B2-T21
  @Test
  fun firstSyncCreatesInstallThenDueWithTheSameId() {
    val result = due.sync(patch("a" to entry(), switchOn = true))
    assertTrue(result is SyncResult.Ok)
    val install = SchedJson.parseText(File(store.path(SCHED_INSTALL_FILE)).readText()) as JsonObj
    assertEquals("inst-1", install.str("installId"))
    val tree = dueTree()
    assertEquals(listOf("v", "installId", "gen", "switch", "caps", "entries"), tree.keys())
    assertEquals("inst-1", tree.str("installId"))
    assertEquals(1L, tree.num("gen")!!.toLongOrNull())
    assertEquals(listOf("a"), tree.obj("entries")!!.keys())
    val installWrite = fs.log.indexOf("rename:install.json")
    assertTrue(installWrite in 0 until fs.log.indexOf("rename:due-v1.json"))
    assertTrue(marks.calls.isEmpty())
  }

  @Test
  fun installIsCreatedOnceAndNeverRegenerated() {
    due.sync(patch("a" to entry()))
    val install = File(store.path(SCHED_INSTALL_FILE)).readBytes()
    val other = SchedDue(store, marks, { Base64.getDecoder().decode(it) }, { 1L }, { "inst-2" })
    assertTrue(other.sync(patch("b" to entry())) is SyncResult.Ok)
    assertArrayEquals(install, File(store.path(SCHED_INSTALL_FILE)).readBytes())
    assertEquals("inst-1", dueTree().str("installId"))
  }

  // B2-T21: present-unreadable, or absent while another sched file exists.
  @Test
  fun installLostRefusesAndCreatesOrOverwritesNothing() {
    due.sync(patch("a" to entry()))
    val dueBefore = dueBytes()
    // Unreadable install.json.
    File(store.path(SCHED_INSTALL_FILE)).writeText("{")
    assertEquals(SCHED_CODE_INSTALL_LOST, refused(due.sync(patch("b" to entry()))).code)
    assertEquals("{", File(store.path(SCHED_INSTALL_FILE)).readText())
    assertArrayEquals(dueBefore, dueBytes())
    // Absent install.json with a due file.
    File(store.path(SCHED_INSTALL_FILE)).delete()
    assertEquals(SCHED_CODE_INSTALL_LOST, refused(due.sync(patch("b" to entry()))).code)
    assertFalse(File(store.path(SCHED_INSTALL_FILE)).exists())
    assertArrayEquals(dueBefore, dueBytes())
    assertTrue(due.read() is DueRead.InstallLost)
  }

  // B2-T1: unknown members at depth 1-3, order and lexemes.
  @Test
  fun unknownMembersOrderAndNumberLexemesRoundTripByteForByte() {
    val extra = ""","unk1":{"a":[1e400,0.10,12345678901234567890,-0,1E+2],"b":{"c":{"d":"한😀"}}},"unk2":[{"x":1},[null,true]]"""
    val e = entry(extra = extra)
    assertTrue(due.sync(patch("a" to e)) is SyncResult.Ok)
    val stored = dueTree().obj("entries")!!["a"]!!
    assertEquals(SchedJson.stringify(SchedJson.parseText(e)!!), SchedJson.stringify(stored))
    assertTrue(SchedJson.stringify(stored).contains(""""unk1":{"a":[1e400,0.10,12345678901234567890,-0,1E+2],"b":{"c":{"d":"한😀"}}},"unk2":[{"x":1},[null,true]]"""))

    // Top-level unknown members a later build wrote survive a sync of another id.
    val text = dueText()
    plantDue(text.dropLast(1) + ""","future":{"n":[0.10,1e400],"o":{"p":"q"}}}""")
    assertTrue(due.sync(patch("b" to entry())) is SyncResult.Ok)
    val after = dueText()
    assertTrue(after.contains(""""future":{"n":[0.10,1e400],"o":{"p":"q"}}"""))
    assertEquals(listOf("v", "installId", "gen", "switch", "caps", "entries", "future"), dueTree().keys())
    assertEquals(listOf("a", "b"), dueTree().obj("entries")!!.keys())
    assertEquals(SchedJson.stringify(stored), SchedJson.stringify(dueTree().obj("entries")!!["a"]!!))
  }

  @Test
  fun unmentionedEntriesAreKeptAndAReplacedEntryKeepsItsPosition() {
    due.sync(patch("a" to entry(rev = "r1"), "b" to entry(), "c" to entry()))
    assertTrue(due.sync(patch("b" to entry(rev = "r2"))) is SyncResult.Ok)
    assertEquals(listOf("a", "b", "c"), dueTree().obj("entries")!!.keys())
    assertEquals("r2", dueTree().obj("entries")!!.obj("b")!!.str("rev"))
    assertTrue(due.sync(patch("a" to null)) is SyncResult.Ok)
    assertEquals(listOf("b", "c"), dueTree().obj("entries")!!.keys())
  }

  // B2-T1: unknown v, kind or exec stored: inert, kept.
  @Test
  fun storedEntriesWithAnUnknownKindExecOrVersionAreInertAndKept() {
    due.sync(patch("a" to entry(), "b" to entry(), "c" to entry(), "d" to entry()))
    var text = dueText()
    text = text.replace(""""b":{"kind":"run"""", """"b":{"kind":"run2"""")
    text = text.replace(""""c":{"kind":"run","exec":"e1"""", """"c":{"kind":"run","exec":"e2"""")
    text = text.replace(""""d":{"kind":"run"""", """"d":{"v":2,"kind":"run"""")
    assertEquals(3, Regex(""""kind":"run2"|"exec":"e2"|"v":2""").findAll(text).count())
    plantDue(text)
    val read = due.read() as DueRead.Ready
    assertEquals(setOf("b", "c", "d"), read.inert)
    assertEquals(listOf("a"), read.entries.keys.toList())
    val before = dueTree().obj("entries")!!
    assertTrue(due.sync(patch("e" to entry())) is SyncResult.Ok)
    val after = dueTree().obj("entries")!!
    for (id in listOf("a", "b", "c", "d")) assertEquals(SchedJson.stringify(before[id]!!), SchedJson.stringify(after[id]!!))
  }

  @Test
  fun anIncomingEntryOfAnotherKindOrExecIsInvalid() {
    assertEquals("a", refused(due.sync(patch("a" to entry().replace(""""exec":"e1"""", """"exec":"e2"""")))).id)
    assertEquals("a", refused(due.sync(patch("a" to entry().replace(""""kind":"run"""", """"kind":"tool"""")))).id)
  }

  @Test
  fun anUnreadableNewerOrMismatchedDueFileIsRefusedAndKeptByteIdentical() {
    due.sync(patch("a" to entry()))
    val good = dueText()
    val cases = listOf(
      "{" to SCHED_CODE_DUE_UNREADABLE,
      good.replaceFirst(""""v":1""", """"v":2""") to SCHED_CODE_DUE_NEWER,
      good.replace("inst-1", "other") to SCHED_CODE_DUE_MISMATCHED,
      good.replace(""""entries":{""", """"entries":[""").replaceFirst("}}}", "}]}") to SCHED_CODE_DUE_UNREADABLE
    )
    for ((text, code) in cases) {
      plantDue(text)
      val before = dueBytes()
      assertEquals(code, refused(due.sync(patch("z" to entry()))).code)
      assertArrayEquals(before, dueBytes())
    }
    assertEquals(0, marks.calls.size)
  }

  @Test
  fun clearReplacesAnUnreadableNewerOrMismatchedDueFile() {
    due.sync(patch("a" to entry()))
    val good = dueText()
    for (text in listOf("{", good.replaceFirst(""""v":1""", """"v":2"""), good.replace("inst-1", "other"))) {
      plantDue(text)
      assertEquals(ClearResult.OK, due.clear())
      val tree = dueTree()
      assertEquals("inst-1", tree.str("installId"))
      assertEquals(0, tree.obj("entries")!!.members.size)
      assertTrue(due.read() is DueRead.Ready)
    }
  }

  // B2-T1: an invalid entry refuses the whole patch, the reason names the id only.
  @Test
  fun anInvalidEntryRefusesTheWholePatchNamingOnlyTheId() {
    due.sync(patch("a" to entry(rev = "r1")))
    val before = dueBytes()
    val bad = entry(extra = ""","canary":"SECRET-BODY"""").replace(""""url":"https://x.invalid/v1"""", """"url":""""")
    val result = refused(due.sync(patch("a" to entry(rev = "r2"), "b" to bad, switchOn = true)))
    assertEquals(SCHED_CODE_INVALID_ENTRY, result.code)
    assertEquals("b", result.id)
    assertFalse(result.code.contains("SECRET"))
    assertArrayEquals(before, dueBytes())
    assertEquals(0, marks.calls.size)
  }

  @Test
  fun aRefusedFirstSyncCreatesNothing() {
    assertEquals(SCHED_CODE_INVALID_ENTRY, refused(due.sync(patch("a" to entry(slots = "[]")))).code)
    assertEquals(SCHED_CODE_BAD_PATCH, refused(due.sync("{")).code)
    assertFalse(File(store.dir).exists())
    assertEquals(emptyList<String>(), fs.log)
  }

  @Test
  fun malformedPatchesAreRefused() {
    for (text in listOf("[]", """{"entries":[]}""", """{"entries":{"a":5}}""", """{"switch":{"on":1}}""", """{"switch":true}""", """{"caps":3}""",
      """{"cancel":"a"}""", """{"cancel":[1]}""", "null", "")) {
      assertEquals(text, SCHED_CODE_BAD_PATCH, refused(due.sync(text)).code)
    }
    assertFalse(File(store.dir).exists())
  }

  // B2-T1: a bad envelope is refused; it is never unwrapped or rewritten.
  @Test
  fun aBadEnvelopeIsRefused() {
    val wrongVersion = Base64.getEncoder().encodeToString(ByteArray(60) { 2 })
    val tooShort = Base64.getEncoder().encodeToString(VaultEnvelope.seal(ByteArray(8) { 1 }, ByteArray(44) { 2 }).copyOf(20))
    val bad = listOf(
      "", "not base64!!", wrongVersion, tooShort,
      good.trimEnd('='),
      good.take(8) + "\\n" + good.drop(8),
      good.take(8) + " " + good.drop(8),
      good.replace('+', '-').replace('/', '_') + "A"
    )
    for (envelope in bad) {
      assertEquals(envelope, SCHED_CODE_INVALID_ENTRY, refused(due.sync(patch("a" to entry(envelope = envelope)))).code)
    }
    assertFalse(File(store.dir).exists())
  }

  @Test
  fun theEnvelopeStaysByteIdenticalInTheFile() {
    due.sync(patch("a" to entry()))
    assertEquals(good, dueTree().obj("entries")!!.obj("a")!!.obj("credential")!!.str("envelope"))
  }

  // B2-T3o: ids.
  @Test
  fun idRules() {
    val bad = listOf("", "a|b", "|", "a\u0000b", "a\u001fb", "a\u007fb", "a\u0085b", "a\u009fb", "\ud800", "x\udc00", "a\ud83db", "a\u0001")
    for (id in bad) assertFalse("id " + id.map { it.code }, SchedDue.isValidId(id))
    for (id in bad) {
      assertEquals(SCHED_CODE_INVALID_ENTRY, refused(due.sync(patch(id to entry()))).code)
    }
    for (id in listOf("a", "한국어", "😀", "a b", "a/b", "A-1_z", " x", "é")) {
      assertTrue("id $id", SchedDue.isValidId(id))
    }
    assertTrue(due.sync(patch("한국어" to entry(), "😀" to entry())) is SyncResult.Ok)
    assertEquals(listOf("한국어", "😀"), dueTree().obj("entries")!!.keys())
  }

  // B2-T3o: slots.
  @Test
  fun slotRules() {
    fun slots(vararg s: String) = "[" + s.joinToString(",") + "]"
    fun slot(key: String, at: String) = """{"key":"$key","at":$at}"""
    val ok = slot("2026-12-20T09:00", "1000")
    val bad = listOf(
      "[]",
      "{}",
      slots(ok, slot("2026-12-20T09:00", "2000")),
      slots(ok, slot("2026-12-21T09:00", "1000")),
      slots(slot("2026-12-20T09:00", "2000"), slot("2026-12-21T09:00", "1000")),
      slots(slot("2026-12-20T9:00", "1")),
      slots(slot("2026-12-20 09:00", "1")),
      slots(slot("2026-12-20T09:00:00", "1")),
      slots(slot("٢٠٢٦-12-20T09:00", "1")),
      slots(slot("2026-12-20T09:00", "-1")),
      slots(slot("2026-12-20T09:00", "1.5")),
      slots(slot("2026-12-20T09:00", "1.0")),
      slots(slot("2026-12-20T09:00", "1e3")),
      slots(slot("2026-12-20T09:00", "9007199254740992")),
      slots(slot("2026-12-20T09:00", """"1"""")),
      slots("""{"key":"2026-12-20T09:00"}"""),
      slots("""{"at":1}"""),
      slots("1")
    )
    for (s in bad) assertEquals(s, SCHED_CODE_INVALID_ENTRY, refused(due.sync(patch("a" to entry(slots = s)))).code)
    // A leading zero is not JSON, so only the lexeme rule can see it.
    assertNull(SchedDue.integerAt(JsonNum("01")))
    assertNull(SchedDue.integerAt(JsonNum("-0")))
    assertEquals(0L, SchedDue.integerAt(JsonNum("0")))
    for (s in listOf(slots(ok), slots(slot("2026-12-20T09:00", "0")), slots(slot("2026-12-20T09:00", "9007199254740991")),
      slots(ok, slot("2026-12-20T09:00".replace("20T", "21T"), "1001")))) {
      assertTrue(s, due.sync(patch("a" to entry(slots = s))) is SyncResult.Ok)
    }
  }

  // The same slot key at a later instant is a different occurrence; the validator accepts both entries.
  @Test
  fun theSameSlotKeyAtALaterInstantIsAcceptedAcrossRevisions() {
    assertTrue(due.sync(patch("a" to entry(slots = """[{"key":"2026-12-20T09:00","at":1000}]"""))) is SyncResult.Ok)
    assertTrue(due.sync(patch("a" to entry(rev = "r2", slots = """[{"key":"2026-12-20T09:00","at":4600000}]"""))) is SyncResult.Ok)
    val slots = (due.read() as DueRead.Ready).entries["a"]!!.slots
    assertEquals(listOf(SchedSlot("2026-12-20T09:00", 4600000L)), slots)
  }

  @Test
  fun armAndOtherMembersAreChecked() {
    val broken = listOf(
      entry().replace(""""arm":{"hv":1,"hash":"h","at":500}""", """"arm":{"hv":2,"hash":"h","at":500}"""),
      entry().replace(""""arm":{"hv":1,"hash":"h","at":500}""", """"arm":{"hv":1,"hash":"","at":500}"""),
      entry().replace(""""arm":{"hv":1,"hash":"h","at":500}""", """"arm":{"hv":1,"hash":"h","at":-5}"""),
      entry().replace(""""arm":{"hv":1,"hash":"h","at":500}""", """"arm":{"hv":1,"hash":"h"}"""),
      entry().replace("\"rev\":\"r1\"", "\"rev\":\"\""),
      entry().replace(""""rev":"r1"""", """"rev":null"""),
      entry().replace(""""conversationId":"c1",""", ""),
      entry().replace(""""prepAt":400,""", ""),
      entry().replace(""""placement":{"kind":"bearer"""", """"placement":{"kind":"cookie""""),
      entry().replace(""""notice":{"title":"t","publicTitle":"p"}""", """"notice":{"title":"t"}"""),
      entry().replace(""""maxTokens":100,""", ""),
      entry().replace(""""request":{"format":"openai","method":"POST",""", """"request":{"format":"openai","""),
      entry(extra = ""","v":2""")
    )
    for (text in broken) assertEquals(text, SCHED_CODE_INVALID_ENTRY, refused(due.sync(patch("a" to text))).code)
  }

  // B2-T6: caps clamp mirrors CAP_RANGES.
  @Test
  fun capsClampVectors() {
    fun caps(text: String?) = SchedCapsReader.of(text?.let { SchedJson.parseText(it) })
    val defaults = SchedCaps(1000, 5, 10, 100000, 20, 15)
    assertEquals(defaults, caps(null))
    assertEquals(defaults, caps("{}"))
    assertEquals(defaults, caps("3"))
    assertEquals(defaults, caps("""{"replyTokens":"900","minutes":null,"runsPerDay":true,"tokensPerDay":[],"maxSchedules":{}}"""))
    assertEquals(defaults, caps("""{"replyTokens":1e400,"minutes":-1e400}"""))
    assertEquals(SchedCaps(9000, 99, 51, 99999999, 51, 15), caps("""{"replyTokens":9000,"minutes":99,"runsPerDay":51,"tokensPerDay":99999999,"maxSchedules":51}"""))
    assertEquals(SchedCaps(0, 1, 1, 1000, 1, 15), caps("""{"replyTokens":0,"minutes":-5,"runsPerDay":0.5,"tokensPerDay":999,"maxSchedules":-1}"""))
    assertEquals(SchedCaps(1234, 7, 12, 5000, 33, 15), caps("""{"replyTokens":1234.9,"minutes":7.99,"runsPerDay":12,"tokensPerDay":5000.5,"maxSchedules":33}"""))
    assertEquals(SchedCaps(100, 15, 1, 2000000, 50, 15), caps("""{"replyTokens":100,"minutes":15,"runsPerDay":1,"tokensPerDay":2000000,"maxSchedules":50}"""))
  }

  @Test
  fun readReturnsSwitchGenCapsAndEntries() {
    assertTrue(due.read() is DueRead.Absent)
    due.sync(patch("a" to entry(), switchOn = true, caps = """{"minutes":9,"x":1}"""))
    val read = due.read() as DueRead.Ready
    assertEquals("inst-1", read.installId)
    assertEquals(1L, read.gen)
    assertTrue(read.switchOn)
    assertEquals(9L, read.caps.minutes)
    assertEquals("r1", read.entries["a"]!!.rev)
    assertEquals(DueArm(1, "h", 500), read.entries["a"]!!.arm)
    assertEquals(2, read.entries["a"]!!.slots.size)
    assertTrue(dueText().contains(""""caps":{"minutes":9,"x":1}"""))
    due.sync(patch(switchOn = true, caps = """{"minutes":3}"""))
    assertTrue(dueText().contains(""""caps":{"minutes":3,"x":1}"""))
    assertEquals(2L, (due.read() as DueRead.Ready).gen)
  }

  // B2-T1 / E1: the cap is on the resulting file, not on the patch.
  @Test
  fun tooLargeIsMeasuredOnTheResultingFile() {
    val big = "a".repeat(5 * 1024 * 1024)
    assertTrue(due.sync(patch("a" to entry(extra = ""","pad":"$big""""))) is SyncResult.Ok)
    val before = dueBytes()
    assertEquals(SCHED_CODE_TOO_LARGE, refused(due.sync(patch("b" to entry(extra = ""","pad":"$big"""")))).code)
    assertArrayEquals(before, dueBytes())
    assertEquals(0, marks.calls.size)
    // A patch above 8 MiB whose result stays small is accepted: only the resulting file counts.
    val padding = "\"zz\":\"" + "b".repeat(9 * 1024 * 1024) + "\""
    assertTrue(due.sync(patch("a" to null, "c" to entry(), extra = padding)) is SyncResult.Ok)
    assertTrue(dueBytes()!!.size < SCHED_MAX_DUE_BYTES)
  }

  // B2-T5n (d): switch-off, delete and cancel set marks; a rev-only set none.
  @Test
  fun marksAreSetForDeleteSwitchOffAndCancelOnly() {
    due.sync(patch("a" to entry(), "b" to entry(), "c" to entry(), switchOn = true))
    assertEquals(0, marks.calls.size)

    // Rev-only and key-swap replace set no mark.
    due.sync(patch("a" to entry(rev = "r2", envelope = Base64.getEncoder().encodeToString(VaultEnvelope.seal(ByteArray(8) { 9 }, ByteArray(44) { 3 })))))
    assertEquals(0, marks.calls.size)
    assertEquals("r2", dueTree().obj("entries")!!.obj("a")!!.str("rev"))
    due.sync(patch(switchOn = true))
    assertEquals(0, marks.calls.size)

    due.sync(patch("b" to null))
    assertEquals(mapOf("b" to SCHED_MARK_DELETE), marks.calls.last().byId)
    assertNull(marks.calls.last().all)

    due.sync(patch(cancel = listOf("c")))
    assertEquals(mapOf("c" to SCHED_MARK_STOP), marks.calls.last().byId)
    assertEquals(2, marks.calls.size)

    due.sync(patch(switchOn = false))
    assertEquals(SCHED_MARK_SWITCH_OFF, marks.calls.last().all)
    assertEquals(3, marks.calls.size)

    // Already off: no new mark.
    due.sync(patch(switchOn = false))
    assertEquals(3, marks.calls.size)
  }

  // B2-T5n (c): marks are written before the due file, and the reply follows both.
  @Test
  fun marksAreWrittenBeforeTheDueFile() {
    due.sync(patch("a" to entry(), switchOn = true))
    val dueWritesBefore = fs.log.count { it == "rename:due-v1.json" }
    var dueWritesAtMark = -1
    marks.onCall = { dueWritesAtMark = fs.log.count { it == "rename:due-v1.json" } }
    due.sync(patch("a" to null))
    assertEquals(dueWritesBefore, dueWritesAtMark)
    assertEquals(dueWritesBefore + 1, fs.log.count { it == "rename:due-v1.json" })
  }

  @Test
  fun aFailedMarkWriteRefusesWithIoAndWritesNoDueFile() {
    due.sync(patch("a" to entry(), switchOn = true))
    val before = dueBytes()
    marks.result = MarkResult.IO
    assertEquals(SCHED_CODE_IO, refused(due.sync(patch("a" to null))).code)
    assertArrayEquals(before, dueBytes())
  }

  // B2-T5n (a), (b): the due write.
  @Test
  fun dueWriteFailuresAnswerIoAndKeepOrReplaceTheFileAsSpecified() {
    due.sync(patch("a" to entry(rev = "r1")))
    val before = dueBytes()
    fs.failRename = { it.endsWith("due-v1.json") }
    assertEquals(SCHED_CODE_IO, refused(due.sync(patch("a" to entry(rev = "r2")))).code)
    assertArrayEquals(before, dueBytes())
    fs.failRename = null
    fs.failWrite = { it.endsWith("due-v1.json.tmp") }
    assertEquals(SCHED_CODE_IO, refused(due.sync(patch("a" to entry(rev = "r2")))).code)
    assertArrayEquals(before, dueBytes())
    fs.failWrite = null

    // Post-rename: the sync answers io, the new bytes are in place, and a mark was written first.
    fs.failSyncDir = { it.endsWith("/sched") }
    assertEquals(SCHED_CODE_IO, refused(due.sync(patch("a" to null))).code)
    assertEquals(0, dueTree().obj("entries")!!.members.size)
    assertEquals(mapOf("a" to SCHED_MARK_DELETE), marks.calls.last().byId)
  }

  // B2-T5n (b): install.json after a post-rename failure.
  @Test
  fun aPostRenameFailureOnInstallCreationFailsTheSyncAndTheNextSyncReadsTheFile() {
    fs.failSyncDir = { it.endsWith("/sched") }
    assertEquals(SCHED_CODE_IO, refused(due.sync(patch("a" to entry()))).code)
    assertTrue(File(store.path(SCHED_INSTALL_FILE)).isFile)
    assertNull(dueBytes())
    fs.failSyncDir = null
    val other = SchedDue(store, marks, { Base64.getDecoder().decode(it) }, { 1L }, { "inst-2" })
    assertTrue(other.sync(patch("a" to entry())) is SyncResult.Ok)
    assertEquals("inst-1", dueTree().str("installId"))
  }

  @Test
  fun aPreRenameFailureOnInstallCreationCreatesNoInstallFile() {
    fs.failRename = { it.endsWith("install.json") }
    assertEquals(SCHED_CODE_IO, refused(due.sync(patch("a" to entry()))).code)
    assertFalse(File(store.path(SCHED_INSTALL_FILE)).exists())
    assertNull(dueBytes())
  }

  @Test
  fun aDueFileWithoutASwitchMemberReadsAsOff() {
    due.sync(patch("a" to entry(), switchOn = true))
    plantDue(dueText().replace(""","switch":{"on":true}""", ""))
    assertFalse(dueText().contains("switch"))
    assertFalse((due.read() as DueRead.Ready).switchOn)
    due.sync(patch("b" to entry()))
    assertFalse((due.read() as DueRead.Ready).switchOn)
    assertTrue(marks.calls.isEmpty())
  }

  @Test
  fun genGrowsByOnePerSync() {
    due.sync(patch("a" to entry()))
    due.sync(patch("a" to entry(rev = "r2")))
    due.sync(patch(switchOn = true))
    assertEquals(3L, dueTree().num("gen")!!.toLongOrNull())
  }

  // I-D2: clear on an absent directory creates nothing.
  @Test
  fun clearOnAnAbsentDirectoryCreatesNothing() {
    assertEquals(ClearResult.OK, due.clear())
    assertFalse(File(store.dir).exists())
    assertEquals(emptyList<String>(), fs.log)
    assertEquals(0, marks.calls.size)
  }

  @Test
  fun clearKeepsUnknownMembersSwitchAndCapsAndEmptiesTheEntries() {
    due.sync(patch("a" to entry(), "b" to entry(), switchOn = true, caps = """{"minutes":9}"""))
    plantDue(dueText().dropLast(1) + ""","future":{"n":[0.10]}}""")
    assertEquals(ClearResult.OK, due.clear())
    val tree = dueTree()
    assertEquals(listOf("v", "installId", "gen", "switch", "caps", "entries", "future"), tree.keys())
    assertEquals(0, tree.obj("entries")!!.members.size)
    assertEquals("""{"on":true}""", SchedJson.stringify(tree.obj("switch")!!))
    assertEquals("""{"minutes":9}""", SchedJson.stringify(tree.obj("caps")!!))
    assertEquals("""{"n":[0.10]}""", SchedJson.stringify(tree.obj("future")!!))
    assertEquals(2L, tree.num("gen")!!.toLongOrNull())
    assertEquals(0, marks.calls.size)
  }

  @Test
  fun clearMarksClaimsOnlyWhenAClaimsFileExistsAndNeverCreatesDue() {
    assertEquals(ClearResult.OK, due.clear())
    assertEquals(0, marks.calls.size)
    File(store.dir).mkdirs()
    File(store.path(SCHED_CLAIMS_FILE)).writeText("""{"v":1}""")
    assertEquals(ClearResult.OK, due.clear())
    assertEquals(1, marks.calls.size)
    assertEquals(SCHED_MARK_RESTORE, marks.calls[0].all)
    assertTrue(marks.calls[0].byId.isEmpty())
    assertNull(dueBytes())
  }

  @Test
  fun clearWritesTheMarksBeforeTheDueFileAndStopsWhenTheyFail() {
    due.sync(patch("a" to entry()))
    File(store.path(SCHED_CLAIMS_FILE)).writeText("""{"v":1}""")
    val before = dueBytes()
    marks.result = MarkResult.IO
    assertEquals(ClearResult.IO, due.clear())
    assertArrayEquals(before, dueBytes())
    marks.result = MarkResult.OK
    var dueWritesAtMark = -1
    marks.onCall = { dueWritesAtMark = fs.log.count { it == "rename:due-v1.json" } }
    val writes = fs.log.count { it == "rename:due-v1.json" }
    assertEquals(ClearResult.OK, due.clear())
    assertEquals(writes, dueWritesAtMark)
  }

  @Test
  fun clearWithAPostRenameFailureAnswersIoWithTheEmptyFileInPlace() {
    due.sync(patch("a" to entry()))
    fs.failSyncDir = { it.endsWith("/sched") }
    assertEquals(ClearResult.IO, due.clear())
    assertEquals(0, dueTree().obj("entries")!!.members.size)
  }

  @Test
  fun clearWithTheInstallLostWritesAnEmptyFileWithoutAnInstallId() {
    due.sync(patch("a" to entry()))
    File(store.path(SCHED_INSTALL_FILE)).delete()
    assertEquals(ClearResult.OK, due.clear())
    val tree = dueTree()
    assertNotNull(tree)
    assertFalse(tree.members.containsKey("installId"))
    assertEquals(0, tree.obj("entries")!!.members.size)
    assertFalse(File(store.path(SCHED_INSTALL_FILE)).exists())
    assertTrue(due.read() is DueRead.InstallLost)
  }
}
