package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// DIAG-1011 (claude/1011-slice0 only, MC-5431): reverted with the diag code before any PR (MC-5430).
class Diag1011ArmPolicyTest {
  @Test
  fun knownArmsMapToTheirFlags() {
    assertEquals(DiagArm(fgs = false, wakeLock = false), parseDiagArm("none"))
    assertEquals(DiagArm(fgs = true, wakeLock = false), parseDiagArm("fgs"))
    assertEquals(DiagArm(fgs = true, wakeLock = true), parseDiagArm("fgs-wakelock"))
    assertEquals(DiagArm(fgs = false, wakeLock = true), parseDiagArm("wakelock"))
  }

  @Test
  fun unknownNamesAreNotAnArm() {
    assertNull(parseDiagArm(""))
    assertNull(parseDiagArm("FGS"))
    assertNull(parseDiagArm("wake"))
    assertNull(parseDiagArm(null))
  }
}