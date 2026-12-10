package io.github.yor42.risutanium

// The pure seams of the measurement-only binary stage (#1696): no android imports, so a JVM
// test runs them. The frame is never parsed here; Rust owns the layout and the size caps.
// A build without the Rust export answers LinkageError, which both seams turn into a plain
// status, so no Error leaves onPostMessage from the binary branch.

const val STAGE_STATUS_NATIVE_UNAVAILABLE = -20
const val STAGE_STATUS_OUT_OF_MEMORY = -21

// The same packing as the Rust `pack_result`: the page's sequence number in the high 32 bits,
// the status in the low 32 bits.
fun packStageResult(seq: Long, status: Int): Long = (seq shl 32) or (status.toLong() and 0xFFFFFFFFL)

// True when the native export answers 1. A missing library, symbol or class gives false and one
// warning that names the error class only; nothing else is caught.
fun stageProbe(native: () -> Int, warn: (String) -> Unit): Boolean =
  try {
    native() == 1
  } catch (error: LinkageError) {
    warn("stage unavailable: " + error.javaClass.simpleName)
    false
  }

// Reads the message bytes, hands them to the native stage and answers the ack the page waits
// for. An OutOfMemoryError while copying the bytes or a LinkageError from the export becomes a
// status with sequence 0. holdUs is the main-thread time of the read and the native call.
fun stageOnce(read: () -> ByteArray, native: (ByteArray) -> Long, nanoTime: () -> Long): String {
  val started = nanoTime()
  val packed =
    try {
      native(read())
    } catch (error: OutOfMemoryError) {
      packStageResult(0L, STAGE_STATUS_OUT_OF_MEMORY)
    } catch (error: LinkageError) {
      packStageResult(0L, STAGE_STATUS_NATIVE_UNAVAILABLE)
    }
  return encodeStageAck(packed, (nanoTime() - started) / 1000)
}

// No numeric id, so the page's request tracking ignores the ack; the bench reads it by seq.
fun encodeStageAck(packed: Long, holdUs: Long): String {
  val seq = packed ushr 32
  val status = packed.toInt()
  return "{\"bridge\":\"chunkStage\",\"method\":\"put\",\"seq\":$seq,\"status\":$status,\"holdUs\":$holdUs}"
}
