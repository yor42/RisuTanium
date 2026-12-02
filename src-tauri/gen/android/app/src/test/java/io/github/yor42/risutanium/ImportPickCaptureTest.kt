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
  fun takeAnswersNullForSeveralClipItemsOrACancel() {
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

  private fun bound() {
    capture.arm(token)
    capture.onLaunch(get, 5)
  }

  // KC1
  @Test
  fun takeAllAnswersTheClipLinksInOrderElseTheDataLink() {
    val clip = listOf(uri + "a", uri + "b", uri + "c")
    bound()
    result(data = null, clip = clip)
    assertEquals(clip, capture.takeAll(token))
    bound()
    result(data = uri, clip = clip)
    assertEquals(clip, capture.takeAll(token))
    bound()
    result(data = uri)
    assertEquals(listOf(uri), capture.takeAll(token))
    bound()
    result(data = uri, clip = clip)
    assertEquals(uri, capture.take(token))
    bound()
    result(data = null)
    assertEquals(emptyList<String>(), capture.takeAll(token))
    bound()
    result(code = 0, data = null, clip = clip)
    assertEquals(emptyList<String>(), capture.takeAll(token))
  }

  // KC2
  @Test
  fun aPickOverEitherCapAnswersNoLinks() {
    bound()
    result(data = null, clip = (1..IMPORT_PICK_MAX_URIS).map { "$uri/$it" })
    assertEquals(IMPORT_PICK_MAX_URIS, capture.takeAll(token).size)
    bound()
    result(data = uri, clip = (1..IMPORT_PICK_MAX_URIS + 1).map { "$uri/$it" })
    assertEquals(emptyList<String>(), capture.takeAll(token))
    assertNull(capture.take(token))
    val longest = "content://a/" + "x".repeat(IMPORT_PICK_MAX_URI_CHARS - 12)
    bound()
    result(data = null, clip = listOf(uri, longest))
    assertEquals(listOf(uri, longest), capture.takeAll(token))
    bound()
    result(data = null, clip = listOf(uri, longest + "x"))
    assertEquals(emptyList<String>(), capture.takeAll(token))
    bound()
    result(data = longest + "x")
    assertEquals(emptyList<String>(), capture.takeAll(token))
  }

  // KC3
  @Test
  fun takeAndTakeAllShareOneOneShotCapture() {
    val clip = listOf(uri + "a", uri + "b")
    bound()
    result(data = null, clip = clip)
    assertEquals(clip, capture.takeAll(token))
    assertEquals(emptyList<String>(), capture.takeAll(token))
    bound()
    result()
    assertEquals(listOf(uri), capture.takeAll(token))
    assertNull(capture.take(token))
    bound()
    result()
    assertEquals(uri, capture.take(token))
    assertEquals(emptyList<String>(), capture.takeAll(token))
    bound()
    result(data = null, clip = clip)
    assertNull(capture.take(token))
    assertEquals(emptyList<String>(), capture.takeAll(token))
  }

  // KC3
  @Test
  fun takeAllForAWrongTokenTakesNothingAndLeavesTheCapture() {
    val clip = listOf(uri + "a", uri + "b")
    bound()
    result(data = null, clip = clip)
    assertEquals(emptyList<String>(), capture.takeAll(other))
    assertEquals(clip, capture.takeAll(token))
  }

  // KC3
  @Test
  fun takeAllIsClearedByANewPageOrANewArmAndNeedsABinding() {
    val clip = listOf(uri + "a", uri + "b")
    bound()
    result(data = null, clip = clip)
    capture.newPage()
    assertEquals(emptyList<String>(), capture.takeAll(token))
    bound()
    result(data = null, clip = clip)
    capture.arm(token)
    assertEquals(emptyList<String>(), capture.takeAll(token))
    capture.arm(token)
    result(data = null, clip = clip)
    assertEquals(emptyList<String>(), capture.takeAll(token))
    capture.newPage()
    assertEquals(emptyList<String>(), capture.takeAll(""))
  }

  // KC3: a later change to the caller's list does not change the capture.
  @Test
  fun theCaptureKeepsItsOwnCopyOfTheClipList() {
    val clip = mutableListOf(uri + "a", uri + "b")
    bound()
    result(data = null, clip = clip)
    clip.add(uri + "c")
    assertEquals(listOf(uri + "a", uri + "b"), capture.takeAll(token))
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
