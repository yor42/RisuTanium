package io.github.yor42.risutanium

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SchedJsonTest {
  private fun parse(text: String): JsonValue? = SchedJson.parse(text.toByteArray(Charsets.UTF_8))

  private fun nested(depth: Int): String = "[".repeat(depth) + "]".repeat(depth)

  // B2-T1j
  @Test
  fun everyValueKindRoundTripsByLexeme() {
    val text = """{"a":null,"b":true,"c":false,"d":[1,-0,0.10,1e400,12345678901234567890,1E+2],"e":{"x":"y","":""},"f":[]}"""
    val tree = parse(text)
    assertNotNull(tree)
    assertEquals(text, SchedJson.stringify(tree!!))
  }

  @Test
  fun whitespaceIsReadAndNotKept() {
    assertEquals("""{"a":[1,2]}""", SchedJson.stringify(parse(" {\n\t\"a\" : [ 1 ,\r\n 2 ] } ")!!))
  }

  @Test
  fun memberOrderIsKeptAndReplacementKeepsPosition() {
    val tree = parse("""{"z":1,"a":2,"m":3}""") as JsonObj
    assertEquals(listOf("z", "a", "m"), tree.keys())
    tree["a"] = JsonNum.of(9)
    tree["n"] = JsonNull
    assertEquals("""{"z":1,"a":9,"m":3,"n":null}""", SchedJson.stringify(tree))
  }

  @Test
  fun duplicateKeyIsUnreadable() {
    assertNull(parse("""{"a":1,"a":2}"""))
    assertNull(parse("""{"a":{"b":1,"b":1}}"""))
  }

  @Test
  fun bomIsUnreadable() {
    val bom = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte())
    assertNull(SchedJson.parse(bom + "{}".toByteArray()))
  }

  @Test
  fun depthSixtyFourReadsAndSixtyFiveDoesNot() {
    assertNotNull(parse(nested(64)))
    assertNull(parse(nested(65)))
    assertNull(parse("{\"a\":".repeat(65) + "1" + "}".repeat(65)))
  }

  @Test
  fun malformedUtf8IsUnreadable() {
    assertNull(SchedJson.parse(byteArrayOf('"'.code.toByte(), 0xC3.toByte(), '"'.code.toByte())))
    assertNull(SchedJson.parse(byteArrayOf('"'.code.toByte(), 0xFF.toByte(), '"'.code.toByte())))
    // An encoded lone surrogate (CESU) is not UTF-8.
    assertNull(SchedJson.parse(byteArrayOf('"'.code.toByte(), 0xED.toByte(), 0xA0.toByte(), 0x80.toByte(), '"'.code.toByte())))
  }

  @Test
  fun trailingAndBrokenTextIsUnreadable() {
    for (text in listOf("{} x", "{}{}", "", "   ", "{", "[1,]", "{\"a\":1,}", "{\"a\"}", "01", "1.", ".5", "+1", "1e", "-", "nul", "\"abc",
      "\"\\x\"", "\"\\u12\"", "\"\\uZZZZ\"", "'a'", "[1 2]", "{\"a\" 1}", "{1:2}", "tru")) {
      assertNull("must not read: $text", parse(text))
    }
  }

  @Test
  fun rawControlCharacterInStringIsUnreadable() {
    assertNull(parse("\"a\u0001b\""))
    assertNull(parse("\"a\nb\""))
    assertNull(parse("\"a\u0000b\""))
  }

  @Test
  fun sizeAboveTheCapIsUnreadable() {
    val big = ByteArray(SchedJson.MAX_BYTES + 1) { ' '.code.toByte() }
    assertNull(SchedJson.parse(big))
  }

  @Test
  fun escapesDecodeAndLoneSurrogatesSurvive() {
    val tree = parse("\"\\ud800\\u0000\\\"\\\\\\/\\b\\f\\n\\r\\t\\u00e9\"") as JsonStr
    assertEquals("\ud800\u0000\"\\/\b\u000C\n\r\t\u00e9", tree.value)
    assertEquals("\"\\ud800\\u0000\\\"\\\\/\\b\\f\\n\\r\\t\u00e9\"", SchedJson.stringify(tree))
  }

  @Test
  fun rawLineSeparatorsAreReadAndWrittenRaw() {
    val tree = parse("\"a\u2028b\u2029c\"") as JsonStr
    assertEquals("a\u2028b\u2029c", tree.value)
    assertEquals("\"a\u2028b\u2029c\"", SchedJson.stringify(tree))
  }

  @Test
  fun toBytesIsUtf8() {
    assertArrayEquals("\"한😀\"".toByteArray(Charsets.UTF_8), SchedJson.toBytes(JsonStr("한😀")))
  }

  @Test
  fun numberHelpers() {
    assertEquals(12L, JsonNum("12").toLongOrNull())
    assertEquals(-3L, JsonNum("-3").toLongOrNull())
    assertNull(JsonNum("1.0").toLongOrNull())
    assertNull(JsonNum("1e3").toLongOrNull())
    assertNull(JsonNum("12345678901234567890").toLongOrNull())
    assertNull(JsonNum("1e400").toFiniteDoubleOrNull())
    assertEquals(0.1, JsonNum("0.10").toFiniteDoubleOrNull()!!, 0.0)
  }

  // B2-T1v: the vectors come from Node's JSON.stringify (gen-json-vectors.mjs).
  @Test
  fun nodeVectorsDecodeToTheListedUnitsAndRewriteIdentically() {
    val stream = javaClass.getResourceAsStream("/sched/json-vectors.json")
    assertNotNull("json-vectors.json is a test resource", stream)
    val file = SchedJson.parse(stream!!.readBytes()) as JsonObj
    val cases = (file["cases"] as JsonArr).items
    assertTrue(cases.size >= 12)
    for (item in cases) {
      val case = item as JsonObj
      val name = case.str("name")
      val text = case.str("text")!!
      val tree = SchedJson.parseText(text)
      assertNotNull("vector $name reads", tree)
      assertEquals("vector $name rewrites byte for byte", text, SchedJson.stringify(tree!!))
      assertEquals("vector $name survives a second parse", tree, SchedJson.parseText(SchedJson.stringify(tree)))
      val units = case["units"]
      if (units is JsonArr) {
        val expected = units.items.map { (it as JsonNum).toLongOrNull()!!.toInt() }
        val actual = ((tree as JsonObj).str("k")!!).map { it.code }
        assertEquals("vector $name units", expected, actual)
      }
    }
  }
}
