package io.github.yor42.risutanium

import java.io.File
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// K-T6 (AS-12 to AS-14, MK-38): the W2 resolver reads the outbox records of attempts 1..n of a claim.
class SchedRecordResolverTest {
  private lateinit var kit: OutboxKit
  private lateinit var resolver: SchedRecordResolver

  private val id = "a"
  private val slot = "2026-12-19T09:00"
  private val slotAt = 1_800_000_000_000L

  @Before
  fun setUp() {
    kit = OutboxKit()
    resolver = SchedRecordResolver(kit.outbox)
  }

  @After
  fun tearDown() {
    kit.close()
  }

  private fun key(n: Long) = SchedRecordKey.of(id, slot, slotAt, n)

  private fun candidate(attempt: Long) = SweepCandidate(
    claimKey = "$id|$slot|$slotAt", id = id, slot = slot, slotAt = slotAt, attempt = attempt,
    recordKey = key(attempt), owner = null, ownerText = "null"
  )

  private fun done(n: Long, status: Int = 200) = kit.finishDone(key(n), "body".toByteArray(), status)

  private fun died(n: Long) = kit.open(key(n)).close()

  // AS-12: death after the ticket, no end anywhere.
  @Test
  fun recordsWithoutAnEndAreOther() {
    assertEquals(RecordVerdict.OTHER, resolver.verdict(candidate(1)))
    died(1)
    assertEquals(RecordVerdict.OTHER, resolver.verdict(candidate(1)))
    assertEquals(RecordVerdict.OTHER, kit.otherProcessResolver().verdict(candidate(1)))
  }

  // AS-13: death after a V1 end.
  @Test
  fun aFinishedReplyIsSuccess() {
    done(1)
    assertEquals(RecordVerdict.SUCCESS, resolver.verdict(candidate(1)))
    assertEquals(RecordVerdict.SUCCESS, kit.otherProcessResolver().verdict(candidate(1)))
  }

  // MK-38: an earlier attempt's success counts when the last attempt has nothing, a failure or a 503.
  @Test
  fun anEarlierSuccessCountsWhateverTheLastAttemptIs() {
    done(1)
    died(2)
    assertEquals(RecordVerdict.SUCCESS, resolver.verdict(candidate(2)))
    kit.finishFailed(key(3))
    assertEquals(RecordVerdict.SUCCESS, resolver.verdict(candidate(3)))
  }

  // AS-14: k1 V1 with k2 unreadable is SUCCESS, and k2 is held, never deleted.
  @Test
  fun anUnreadableLaterRecordIsHeldAndTheSuccessStands() {
    done(1)
    val held = File(kit.root, "r/${key(2)}")
    held.mkdirs()
    File(held, "ticket.json").writeText("garbage")
    assertEquals(RecordVerdict.SUCCESS, resolver.verdict(candidate(2)))
    assertTrue(File(held, "ticket.json").exists())
  }

  @Test
  fun anUnreadableRecordAloneIsOtherAndStaysOnDisk() {
    val held = File(kit.root, "r/${key(1)}")
    held.mkdirs()
    File(held, "ticket.json").writeText("garbage")
    assertEquals(RecordVerdict.OTHER, resolver.verdict(candidate(1)))
    assertTrue(File(held, "ticket.json").exists())
  }

  // Only a V1 record is a success: a 503, a 402 or a failed attempt is not.
  @Test
  fun noneButAV1RecordIsASuccess() {
    done(1, status = 503)
    done(2, status = 402)
    kit.finishFailed(key(3))
    assertEquals(RecordVerdict.OTHER, resolver.verdict(candidate(3)))
  }

  // Attempts above the claim's attempt count are not read.
  @Test
  fun recordsOfLaterAttemptsAreNotRead() {
    died(1)
    done(2)
    assertEquals(RecordVerdict.OTHER, resolver.verdict(candidate(1)))
    assertEquals(RecordVerdict.SUCCESS, resolver.verdict(candidate(2)))
  }

  // A record a send still writes is not known: UNKNOWN, unless a success is already found.
  @Test
  fun aLiveRecordIsUnknownUnlessASuccessIsFound() {
    done(1, status = 503)
    val live = kit.open(key(2))
    assertEquals(RecordVerdict.UNKNOWN, resolver.verdict(candidate(2)))
    live.close()
    assertEquals(RecordVerdict.OTHER, resolver.verdict(candidate(2)))
  }

  @Test
  fun aSuccessBeatsALiveRecord() {
    val kit2 = OutboxKit()
    try {
      kit2.finishDone(key(1), "b".toByteArray())
      val live = kit2.open(key(2))
      assertEquals(RecordVerdict.SUCCESS, SchedRecordResolver(kit2.outbox).verdict(candidate(2)))
      live.close()
    } finally {
      kit2.close()
    }
  }

  // An IO failure or an exception while reading is UNKNOWN, never OTHER (which would fail the claim).
  @Test
  fun aReadFailureOrAnExceptionIsUnknown() {
    died(1)
    kit.fs.fail = { op, _ -> op == "listNames" }
    assertEquals(RecordVerdict.UNKNOWN, resolver.verdict(candidate(1)))
    kit.fs.fail = null
    val throwing = SchedOutbox(object : OutboxFs by FileOutboxFs(::testDirSync) {
      override fun listNames(dir: String): List<String>? = throw IllegalStateException("boom")
    }, kit.root, OB_NONCE, { OB_MS })
    assertEquals(RecordVerdict.UNKNOWN, SchedRecordResolver(throwing).verdict(candidate(1)))
  }
}

fun OutboxKit.otherProcessResolver(): SchedRecordResolver = SchedRecordResolver(otherProcess())
