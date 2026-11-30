package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ImportPickCaptureTest {
  private var clock = 100_000L
  private val capture = ImportPickCapture { clock }
  private val token = "0123456789abcdef0123456789abcdef"
  private val other = "fedcba9876543210fedcba9876543210"
  private val get = "android.intent.action.GET_CONTENT"
  private val uri = "content://com.example.docs/document/17"

  private fun result(request: Int = 5, code: Int = -1, data: String? = uri, clip: List<String> = emptyList()) =
    capture.onResult(request, code, data, clip)

  @Test
  fun unarmedCapturesNothing() {
    capture.onLaunch(get, 5)
    result()
    assertNull(capture.take(token))
  }

  @Test
  fun aMalformedTokenDoesNotArm() {
    assertFalse(capture.arm("ABCDEF0123456789ABCDEF0123456789"))
    assertFalse(capture.arm("0123"))
    assertFalse(capture.arm(token + "0"))
    assertFalse(capture.arm(""))
    capture.onLaunch(get, 5)
    result()
    assertNull(capture.take(token))
  }

  @Test
  fun aLaunchInsideTheWindowBindsAndTheResultIsTakenOnce() {
    assertTrue(capture.arm(token))
    clock += 9_900
    capture.onLaunch(get, 5)
    result()
    assertEquals(uri, capture.take(token))
    assertNull(capture.take(token))
  }

  @Test
  fun aLaunchAfterTheWindowDoesNotBind() {
    capture.arm(token)
    clock += 10_100
    capture.onLaunch(get, 5)
    result()
    assertNull(capture.take(token))
  }

  @Test
  fun aLaunchOneSecondBeforeTheArmBinds() {
    capture.onLaunch(get, 5)
    clock += 1_000
    capture.arm(token)
    result()
    assertEquals(uri, capture.take(token))
  }

  @Test
  fun aLaunchThreeSecondsBeforeTheArmDoesNotBind() {
    capture.onLaunch(get, 5)
    clock += 3_000
    capture.arm(token)
    result()
    assertNull(capture.take(token))
  }

  @Test
  fun onlyTheLatestEarlierLaunchIsRemembered() {
    capture.onLaunch(get, 5)
    clock += 500
    capture.onLaunch(get, 6)
    clock += 500
    capture.arm(token)
    result(request = 5)
    assertNull(capture.take(token))
    result(request = 6)
    assertEquals(uri, capture.take(token))
  }

  @Test
  fun anEarlierLaunchBindsOnlyOneArm() {
    capture.onLaunch(get, 5)
    clock += 500
    capture.arm(token)
    clock += 500
    capture.arm(other)
    result()
    assertNull(capture.take(other))
  }

  @Test
  fun aSecondLaunchAfterTheBindingDoesNotRebind() {
    capture.arm(token)
    capture.onLaunch(get, 5)
    capture.onLaunch(get, 6)
    result(request = 6)
    assertNull(capture.take(token))
    result(request = 5)
    assertEquals(uri, capture.take(token))
  }

  @Test
  fun createDocumentNeverBindsBeforeOrAfterTheArm() {
    capture.onLaunch("android.intent.action.CREATE_DOCUMENT", 4)
    clock += 500
    capture.arm(token)
    capture.onLaunch("android.intent.action.CREATE_DOCUMENT", 4)
    result(request = 4)
    assertNull(capture.take(token))
    capture.onLaunch(get, 5)
    result(request = 5)
    assertEquals(uri, capture.take(token))
  }

  @Test
  fun anotherRequestCodeCapturesNothing() {
    capture.arm(token)
    capture.onLaunch(get, 5)
    result(request = 6)
    assertNull(capture.take(token))
  }

  @Test
  fun oneClipItemIsCapturedWhenThereIsNoDataLink() {
    capture.arm(token)
    capture.onLaunch(get, 5)
    result(data = null, clip = listOf(uri))
    assertEquals(uri, capture.take(token))
  }

  @Test
  fun severalClipItemsOrACancelCaptureNothing() {
    capture.arm(token)
    capture.onLaunch(get, 5)
    result(data = null, clip = listOf(uri, uri + "1"))
    assertNull(capture.take(token))
    capture.arm(token)
    capture.onLaunch(get, 5)
    result(code = 0)
    assertNull(capture.take(token))
  }

  @Test
  fun aWrongTokenTakesNothingAndLeavesTheCapture() {
    capture.arm(token)
    capture.onLaunch(get, 5)
    result()
    assertNull(capture.take(other))
    assertEquals(uri, capture.take(token))
  }

  @Test
  fun aNewPageAndANewArmClearTheCapture() {
    capture.arm(token)
    capture.onLaunch(get, 5)
    result()
    capture.newPage()
    assertNull(capture.take(token))
    capture.arm(token)
    capture.onLaunch(get, 5)
    result()
    capture.arm(other)
    assertNull(capture.take(token))
    assertNull(capture.take(other))
  }
}
