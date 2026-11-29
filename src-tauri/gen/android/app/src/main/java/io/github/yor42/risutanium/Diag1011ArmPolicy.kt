package io.github.yor42.risutanium

// DIAG-1011 (claude/1011-slice0 only, MC-5431): reverted with the diag code before any PR (MC-5430).
// The row c arms of the #1011 Slice 0 diagnostic: whether the keep-alive foreground service is
// requested and whether a partial wake lock is held.
data class DiagArm(val fgs: Boolean, val wakeLock: Boolean)

// An unknown name maps to null so the caller changes nothing; it never falls back to "none".
fun parseDiagArm(name: String?): DiagArm? =
  when (name) {
    "none" -> DiagArm(fgs = false, wakeLock = false)
    "fgs" -> DiagArm(fgs = true, wakeLock = false)
    "fgs-wakelock" -> DiagArm(fgs = true, wakeLock = true)
    "wakelock" -> DiagArm(fgs = false, wakeLock = true)
    else -> null
  }