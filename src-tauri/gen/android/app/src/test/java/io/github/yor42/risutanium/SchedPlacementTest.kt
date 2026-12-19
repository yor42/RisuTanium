package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// K-T8: key placement, from placement-vectors.json.
class SchedPlacementTest {
  private fun vectors(): List<JsonObj> {
    val root = SchedJson.parse(javaClass.getResourceAsStream("/sched/placement-vectors.json")!!.readBytes()) as JsonObj
    assertEquals(SCHED_KEY_PLACEHOLDER, root.str("placeholder"))
    return (root["cases"] as JsonArr).items.map { it as JsonObj }
  }

  private fun pairs(value: JsonValue?): List<Pair<String, String>> =
    (value as JsonArr).items.map { item ->
      val pair = (item as JsonArr).items
      (pair[0] as JsonStr).value to (pair[1] as JsonStr).value
    }

  @Test
  fun everyVectorPlacesOrMismatches() {
    val cases = vectors()
    assertTrue(cases.size >= 25)
    var placed = 0
    var mismatched = 0
    for (c in cases) {
      val name = c.str("name")
      val got = SchedPlacement.place(
        c.str("kind")!!, c.str("placementName")!!, c.str("url")!!, pairs(c["headers"]), c.str("body")!!, c.str("key")!!
      )
      when (c.str("result")) {
        "placed" -> {
          placed++
          val out = (got as Placement.Placed).request
          assertEquals(name, c.str("outUrl"), out.url)
          assertEquals(name, pairs(c["outHeaders"]), out.headers)
          assertEquals(name, c.str("outBody"), out.body)
        }
        "mismatch" -> {
          mismatched++
          assertTrue(name, got is Placement.Mismatch)
        }
        else -> throw AssertionError("bad vector")
      }
    }
    assertTrue(placed >= 5 && mismatched >= 15)
  }

  // The key placed anywhere is never also left as the placeholder.
  @Test
  fun aPlacedRequestHoldsNoPlaceholder() {
    for (c in vectors().filter { it.str("result") == "placed" }) {
      val out = (SchedPlacement.place(
        c.str("kind")!!, c.str("placementName")!!, c.str("url")!!, pairs(c["headers"]), c.str("body")!!, c.str("key")!!
      ) as Placement.Placed).request
      val all = out.url + out.body + out.headers.joinToString("") { it.first + it.second }
      assertTrue(!all.contains(SCHED_KEY_PLACEHOLDER))
    }
  }

  @Test
  fun percentEncodingKeepsOnlyUnreservedBytes() {
    assertEquals("AZaz09-._~", SchedPlacement.percentEncode("AZaz09-._~"))
    assertEquals("%20%2B%2F%3D%26%25", SchedPlacement.percentEncode(" +/=&%"))
    assertEquals("%C3%A9%ED%95%9C", SchedPlacement.percentEncode(233.toChar().toString() + 54620.toChar()))
  }
}
