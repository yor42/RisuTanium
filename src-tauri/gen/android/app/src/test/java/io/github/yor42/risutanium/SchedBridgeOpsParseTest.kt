package io.github.yor42.risutanium

import java.util.Base64
import java.util.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// K-T18: the parse rows of the claims and outbox operations. Arguments are flat scalars; a nested value, a
// fraction, a boolean or an over-long text is a malformed call, answered `other`, and no operation takes an
// owner, a host or an incarnation.
class SchedBridgeOpsParseTest {
  private val key = "00000000-0000-4000-8000-000000000001"
  private val slot = "2027-01-15T08:00"

  private fun parse(method: String, args: List<Any?>, id: Any? = 7): BridgeCommand? = toCommand("sched", method, args, id)

  private fun malformed(method: String) = BridgeCommand.SchedMalformed(7, method)

  // One valid argument list per operation, with the command it must parse to.
  private val valid: List<Triple<String, List<Any?>, BridgeCommand>> = listOf(
    Triple("claim", listOf("p1", "a", slot, 1800000000000L, "r1", "h"), BridgeCommand.SchedClaim(7, "p1", "a", slot, 1800000000000L, "r1", "h")),
    Triple("claim", listOf("p1", "a", slot, 1800000000000L, "h"), BridgeCommand.SchedClaim(7, "p1", "a", slot, 1800000000000L, null, "h")),
    Triple("claim", listOf("p1", "a", slot, 1800000000000L, null, "h"), BridgeCommand.SchedClaim(7, "p1", "a", slot, 1800000000000L, null, "h")),
    Triple("noteAttempt", listOf("k|1", "p1", 2, 120), BridgeCommand.SchedNoteAttempt(7, "k|1", "p1", 2, 120)),
    Triple("claimState", listOf("k|1", "p1"), BridgeCommand.SchedClaimState(7, "k|1", "p1")),
    Triple("settle", listOf("k|1", "p1", "done", "why", 5), BridgeCommand.SchedSettle(7, "k|1", "p1", "done", "why", 5)),
    Triple("settle", listOf("k|1", "p1", "done", null, 0), BridgeCommand.SchedSettle(7, "k|1", "p1", "done", null, 0)),
    Triple("recordOutcome", listOf("p1", "a", slot, 1800000000000L, "skipped", "r"), BridgeCommand.SchedRecordOutcome(7, "p1", "a", slot, 1800000000000L, "skipped", "r")),
    Triple("recordOutcome", listOf("p1", "a", slot, 1800000000000L, "missed", ""), BridgeCommand.SchedRecordOutcome(7, "p1", "a", slot, 1800000000000L, "missed", "")),
    Triple("resolveByYou", listOf("p1", "a", slot, 1800000000000L, "missed", null), BridgeCommand.SchedResolveByYou(7, "p1", "a", slot, 1800000000000L, "missed", null)),
    Triple("resolveByYou", listOf("p1", "a", slot, 1800000000000L, "skipped", "paused"), BridgeCommand.SchedResolveByYou(7, "p1", "a", slot, 1800000000000L, "skipped", "paused")),
    Triple("snapshot", listOf("[]"), BridgeCommand.SchedSnapshot(7, "[]")),
    Triple("listOutcomes", emptyList(), BridgeCommand.SchedListOutcomes(7)),
    Triple("ack", listOf("[\"k\"]"), BridgeCommand.SchedAck(7, "[\"k\"]")),
    Triple("resolveAbandoned", emptyList(), BridgeCommand.SchedResolveAbandoned(7)),
    Triple("outboxList", emptyList(), BridgeCommand.SchedOutboxList(7, "", SCHED_OUTBOX_PAGE_DEFAULT)),
    Triple("outboxList", listOf(key), BridgeCommand.SchedOutboxList(7, key, SCHED_OUTBOX_PAGE_DEFAULT)),
    Triple("outboxList", listOf(null, null), BridgeCommand.SchedOutboxList(7, "", SCHED_OUTBOX_PAGE_DEFAULT)),
    Triple("outboxList", listOf("", 3), BridgeCommand.SchedOutboxList(7, "", 3)),
    Triple("outboxRead", listOf(key, 10, 20), BridgeCommand.SchedOutboxRead(7, key, 10, 20)),
    Triple("outboxConsume", listOf(key), BridgeCommand.SchedOutboxConsume(7, key))
  )

  @Test
  fun everyValidShapeParsesToItsCommand() {
    for ((method, args, expected) in valid) assertEquals("$method $args", expected, parse(method, args))
  }

  // MK-14: a list or a map in any argument position is malformed.
  @Test
  fun aNestedArgumentIsNeverAccepted() {
    for ((method, args, _) in valid) {
      for (position in args.indices) {
        for (nested in listOf<Any>(listOf("x"), mapOf("k" to "v"), arrayOf("x"))) {
          val changed = args.toMutableList().also { it[position] = nested }
          assertEquals("$method at $position with $nested", malformed(method), parse(method, changed))
        }
      }
    }
  }

  // Booleans and fractions are not scalars of any operation.
  @Test
  fun aBooleanOrAFractionIsMalformedWhereANumberOrTextIsAsked() {
    for ((method, args, _) in valid) {
      for (position in args.indices) {
        if (args[position] == null) continue
        for (odd in listOf<Any>(true, 1.5)) {
          val changed = args.toMutableList().also { it[position] = odd }
          assertEquals("$method at $position with $odd", malformed(method), parse(method, changed))
        }
      }
    }
  }

  @Test
  fun aCallWithoutAnIntegerIdIsDroppedAndAWrongArityIsMalformed() {
    for ((method, args, _) in valid) {
      assertNull(method, parse(method, args, null))
      assertNull(method, parse(method, args, "7"))
      assertNull(method, parse(method, args, 7.5))
      // A five-argument claim and an argument-less outboxList are valid with one more text.
      if ((method == "claim" && args.size == 5) || (method == "outboxList" && args.isEmpty())) continue
      assertEquals(method, malformed(method), parse(method, args + "extra"))
    }
    for (method in listOf("claim", "noteAttempt", "claimState", "settle", "recordOutcome", "resolveByYou", "snapshot", "ack", "outboxRead", "outboxConsume")) {
      assertEquals(method, malformed(method), parse(method, emptyList()))
    }
  }

  // MK-33 at the wire: no operation accepts an owner, a host or an incarnation next to its arguments.
  @Test
  fun noOperationTakesAnOwnerHostOrIncarnation() {
    assertEquals(malformed("claim"), parse("claim", listOf("p1", "a", slot, 1800000000000L, "r1", "h", "android-job")))
    assertEquals(malformed("claim"), parse("claim", listOf("android-job", "INC", "p1", "a", slot, 1800000000000L, "r1", "h")))
    assertEquals(malformed("settle"), parse("settle", listOf("k", "p1", "done", null, 0, "android-job")))
    assertEquals(malformed("claimState"), parse("claimState", listOf("k", "p1", "page")))
    assertEquals(malformed("noteAttempt"), parse("noteAttempt", listOf("k", "p1", 1, 0, "page")))
  }

  @Test
  fun numbersAreWholeAndInTheirRange() {
    val base = listOf<Any?>("p1", "a", slot, 1800000000000L, "r1", "h")
    fun withSlotAt(value: Any?) = base.toMutableList().also { it[3] = value }
    assertEquals(malformed("claim"), parse("claim", withSlotAt(-1)))
    assertEquals(malformed("claim"), parse("claim", withSlotAt(1.5)))
    assertEquals(malformed("claim"), parse("claim", withSlotAt("1")))
    assertEquals(malformed("claim"), parse("claim", withSlotAt(SCHED_MAX_AT + 1)))
    assertEquals(BridgeCommand.SchedClaim(7, "p1", "a", slot, 3000L, "r1", "h"), parse("claim", withSlotAt(3000.0)))
    assertEquals(malformed("noteAttempt"), parse("noteAttempt", listOf("k", "p1", 0, 0)))
    assertEquals(malformed("noteAttempt"), parse("noteAttempt", listOf("k", "p1", 1, -1)))
    assertEquals(malformed("settle"), parse("settle", listOf("k", "p1", "done", null, -5)))
    assertEquals(malformed("outboxRead"), parse("outboxRead", listOf(key, -1, 10)))
    assertEquals(malformed("outboxRead"), parse("outboxRead", listOf(key, 0, 0)))
    assertEquals(malformed("outboxList"), parse("outboxList", listOf("", 0)))
    assertEquals(malformed("outboxList"), parse("outboxList", listOf("", SCHED_OUTBOX_PAGE_MAX + 1)))
    assertEquals(BridgeCommand.SchedOutboxList(7, "", SCHED_OUTBOX_PAGE_MAX), parse("outboxList", listOf("", SCHED_OUTBOX_PAGE_MAX)))
  }

  @Test
  fun textsAreBoundedAndEntryNamesAreValid() {
    val long = "x".repeat(SCHED_ARG_MAX + 1)
    assertEquals(malformed("claim"), parse("claim", listOf("x".repeat(SCHED_INSTANCE_MAX + 1), "a", slot, 1L, "r1", "h")))
    assertEquals(malformed("claim"), parse("claim", listOf("", "a", slot, 1L, "r1", "h")))
    assertEquals(malformed("claim"), parse("claim", listOf("p1", "a|b", slot, 1L, "r1", "h")))
    assertEquals(malformed("claim"), parse("claim", listOf("p1", "", slot, 1L, "r1", "h")))
    assertEquals(malformed("claim"), parse("claim", listOf("p1", "a", "nope", 1L, "r1", "h")))
    assertEquals(malformed("claim"), parse("claim", listOf("p1", "a", slot, 1L, "", "h")))
    assertEquals(malformed("claim"), parse("claim", listOf("p1", "a", slot, 1L, "r1", "")))
    assertEquals(malformed("claim"), parse("claim", listOf("p1", "a", slot, 1L, long, "h")))
    assertEquals(malformed("claimState"), parse("claimState", listOf(long, "p1")))
    assertEquals(malformed("settle"), parse("settle", listOf("k", "p1", "done", "r".repeat(SCHED_REASON_MAX + 1), 0)))
    assertTrue(parse("settle", listOf("k", "p1", "done", "r".repeat(SCHED_REASON_MAX), 0)) is BridgeCommand.SchedSettle)
    assertEquals(malformed("recordOutcome"), parse("recordOutcome", listOf("p1", "a", slot, 1L, "skipped", "r".repeat(SCHED_REASON_MAX + 1))))
    assertEquals(malformed("recordOutcome"), parse("recordOutcome", listOf("p1", "a", slot, 1L, "skipped", null)))
    assertEquals(malformed("snapshot"), parse("snapshot", listOf("x".repeat(SCHED_JSON_ARG_MAX + 1))))
    assertTrue(parse("snapshot", listOf("x".repeat(SCHED_JSON_ARG_MAX))) is BridgeCommand.SchedSnapshot)
    assertEquals(malformed("outboxList"), parse("outboxList", listOf(long)))
  }

  // K10: resolveByYou takes exactly six arguments; each position has its own bound, and the reason is the one
  // optional argument. An owner, a host or an incarnation is a seventh argument, so it is malformed.
  @Test
  fun resolveByYouRowsAreBoundedPerPosition() {
    val base = listOf<Any?>("p1", "a", slot, 1800000000000L, "missed", null)
    fun changed(position: Int, value: Any?) = base.toMutableList().also { it[position] = value }
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", base.dropLast(1)))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", base + "android-job"))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", changed(0, "")))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", changed(0, "x".repeat(SCHED_INSTANCE_MAX + 1))))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", changed(1, "a|b")))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", changed(2, "nope")))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", changed(3, -1)))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", changed(3, SCHED_MAX_AT + 1)))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", changed(4, "")))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", changed(4, "x".repeat(33))))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", changed(5, "r".repeat(SCHED_REASON_MAX + 1))))
    assertEquals(malformed("resolveByYou"), parse("resolveByYou", changed(5, 5)))
    assertTrue(parse("resolveByYou", changed(5, "r".repeat(SCHED_REASON_MAX))) is BridgeCommand.SchedResolveByYou)
  }

  // The older sched methods keep their parse; unknown names are still not commands.
  @Test
  fun unknownMethodsAreStillDropped() {
    assertNull(parse("claims", emptyList()))
    assertNull(parse("owner", listOf("p1")))
    assertNull(parse("outbox", emptyList()))
    assertEquals(BridgeCommand.SchedIncarnation(7), parse("incarnation", emptyList()))
  }

  // K3: liveRuns is read-only and takes no argument; an id is required, as for incarnation.
  @Test
  fun liveRunsTakesNoArgumentsAndNeedsAnId() {
    assertEquals(BridgeCommand.SchedLiveRuns(7), parse("liveRuns", emptyList()))
    assertEquals(malformed("liveRuns"), parse("liveRuns", listOf("a")))
    assertEquals(malformed("liveRuns"), parse("liveRuns", listOf(null)))
    assertNull(parse("liveRuns", emptyList(), null))
    assertNull(parse("liveRuns", emptyList(), "7"))
  }

  @Test
  fun theNewReplyShapesAreFixed() {
    assertEquals("""{"id":3,"method":"sched.claim","ok":true,"claimKey":"k","recordKey":"r"}""", encodeSchedReply(3, "claim", SchedResult.Fields("\"claimKey\":\"k\",\"recordKey\":\"r\"")))
    assertEquals("""{"id":4,"method":"sched.noteAttempt","ok":false,"code":"cancelled","cause":"restore"}""", encodeSchedReply(4, "noteAttempt", SchedResult.Error("cancelled", null, "restore")))
    assertEquals("""{"id":5,"method":"sched.sync","ok":false,"code":"invalid-entry","entry":"e"}""", encodeSchedReply(5, "sync", SchedResult.Error("invalid-entry", "e")))
    assertEquals("""{"id":6,"method":"sched.settle","ok":false,"code":"not-owned"}""", encodeSchedReply(6, "settle", SchedResult.Error("not-owned")))
  }

  @Test
  fun theBase64EncoderMatchesTheJdkForEveryLengthAndRandomBytes() {
    val random = Random(42)
    for (length in 0..40) {
      val bytes = ByteArray(length).also { random.nextBytes(it) }
      assertEquals("length $length", Base64.getEncoder().encodeToString(bytes), encodeBase64(bytes))
    }
    val big = ByteArray(OUTBOX_RANGE_MAX).also { random.nextBytes(it) }
    assertEquals(Base64.getEncoder().encodeToString(big), encodeBase64(big))
    assertEquals("+/8=", encodeBase64(byteArrayOf(0xfb.toByte(), 0xff.toByte())))
  }
}
