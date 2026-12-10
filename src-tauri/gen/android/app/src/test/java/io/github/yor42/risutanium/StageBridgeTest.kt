package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

// Guards for the pure seams of the measurement-only binary stage (#1696). The packed values are the
// literal table the Rust `pack_result` test asserts too, so both sides agree on one set of numbers.
class StageBridgeTest {
  private fun ack(seq: Long, status: Int, holdUs: Long) =
    "{\"bridge\":\"chunkStage\",\"method\":\"put\",\"seq\":$seq,\"status\":$status,\"holdUs\":$holdUs}"

  private fun clock(vararg ticks: Long): () -> Long {
    val remaining = ticks.toMutableList()
    return { remaining.removeAt(0) }
  }

  @Test
  fun packStageResultFollowsTheLiteralTable() {
    assertEquals(0L, packStageResult(0, 0))
    assertEquals(4294967296L, packStageResult(1, 0))
    assertEquals(34359738367L, packStageResult(7, -1))
    assertEquals(-4294967299L, packStageResult(0xFFFFFFFEL, -3))
  }

  @Test
  fun theAckUnpacksTheSeqUnsignedAndTheStatusSigned() {
    assertEquals(ack(0, 0, 5), encodeStageAck(0L, 5))
    assertEquals(ack(1, 0, 5), encodeStageAck(4294967296L, 5))
    assertEquals(ack(7, -1, 5), encodeStageAck(34359738367L, 5))
    assertEquals(ack(4294967294L, -3, 5), encodeStageAck(-4294967299L, 5))
  }

  @Test
  fun theAckCarriesNoNumericId() {
    assertFalse(encodeStageAck(4294967296L, 5).contains("\"id\""))
  }

  @Test
  fun stageOnceHandsTheBytesToTheNativeCallAndAnswersItsPackedResult() {
    val bytes = byteArrayOf(1, 2, 3)
    var received: ByteArray? = null
    val answer =
      stageOnce(
        { bytes },
        {
          received = it
          packStageResult(5, 0)
        },
        clock(1_000_000L, 3_500_000L),
      )
    assertSame(bytes, received)
    assertEquals(ack(5, 0, 2500), answer)
  }

  @Test
  fun anOutOfMemoryWhileReadingTheBytesAnswersMinus21WithSeqZero() {
    var called = false
    val answer =
      stageOnce(
        { throw OutOfMemoryError("copy") },
        {
          called = true
          0L
        },
        clock(0L, 4_000L),
      )
    assertFalse(called)
    assertEquals(ack(0, STAGE_STATUS_OUT_OF_MEMORY, 4), answer)
    assertEquals(-21, STAGE_STATUS_OUT_OF_MEMORY)
  }

  @Test
  fun anOutOfMemoryInTheNativeCallAnswersMinus21() {
    val answer = stageOnce({ byteArrayOf() }, { throw OutOfMemoryError("jni") }, clock(0L, 1_000L))
    assertEquals(ack(0, -21, 1), answer)
  }

  @Test
  fun aMissingNativeExportAnswersMinus20WithSeqZero() {
    val answer = stageOnce({ byteArrayOf(1) }, { throw UnsatisfiedLinkError("stageChunk") }, clock(0L, 9_000L))
    assertEquals(ack(0, STAGE_STATUS_NATIVE_UNAVAILABLE, 9), answer)
    assertEquals(-20, STAGE_STATUS_NATIVE_UNAVAILABLE)
  }

  @Test
  fun aMissingNativeClassAnswersMinus20Too() {
    val answer = stageOnce({ byteArrayOf(1) }, { throw NoClassDefFoundError("NativeStreams") }, clock(0L, 2_000L))
    assertEquals(ack(0, -20, 2), answer)
  }

  @Test
  fun stageOnceCatchesNothingElse() {
    val failure = assertThrows(IllegalStateException::class.java) {
      stageOnce({ byteArrayOf() }, { throw IllegalStateException("not a stage error") }, clock(0L, 1L))
    }
    assertEquals("not a stage error", failure.message)
  }

  @Test
  fun theProbeIsTrueOnlyWhenTheNativeExportAnswersOne() {
    val warnings = mutableListOf<String>()
    assertTrue(stageProbe({ 1 }, { warnings.add(it) }))
    assertFalse(stageProbe({ 0 }, { warnings.add(it) }))
    assertFalse(stageProbe({ 2 }, { warnings.add(it) }))
    assertTrue(warnings.isEmpty())
  }

  @Test
  fun aMissingLibraryOrSymbolGivesFalseAndOneWarningNamingTheClassOnly() {
    val warnings = mutableListOf<String>()
    assertFalse(stageProbe({ throw UnsatisfiedLinkError("libalib.so: undefined symbol stageAvailable") }, { warnings.add(it) }))
    assertEquals(listOf("stage unavailable: UnsatisfiedLinkError"), warnings)
  }

  @Test
  fun aMissingClassGivesFalseAndOneWarning() {
    val warnings = mutableListOf<String>()
    assertFalse(stageProbe({ throw NoClassDefFoundError("NativeStreams") }, { warnings.add(it) }))
    assertEquals(listOf("stage unavailable: NoClassDefFoundError"), warnings)
  }

  @Test
  fun theProbeCatchesNothingButLinkageErrors() {
    val failure = assertThrows(IllegalStateException::class.java) {
      stageProbe({ throw IllegalStateException("not a link error") }, {})
    }
    assertEquals("not a link error", failure.message)
  }
}
