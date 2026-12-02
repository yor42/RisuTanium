package io.github.yor42.risutanium

// Plain Kotlin with no android imports, so the rules run in JVM tests. It binds the page's armed token to the one
// GET_CONTENT chooser launch the page's own click opens, and keeps the links that launch returns until the page takes them
// once. The page hands them only to native commands that re-check each link before opening it.

const val IMPORT_PICK_ACTION_GET_CONTENT = "android.intent.action.GET_CONTENT"
const val IMPORT_PICK_RESULT_OK = -1

// A launch counts for an arm up to this long after it, and a launch counts for the next arm up to this long before it.
const val IMPORT_PICK_ARM_WINDOW_MS = 10_000L
const val IMPORT_PICK_LOOK_BACK_MS = 2_000L

// A pick of more links than this, or with a link longer than this many UTF-16 characters, is answered as no links by
// takeAll, so its reply stays bounded. The native target check uses the same number but counts UTF-8 bytes, so a long
// non-ASCII link can pass here and still be refused there.
const val IMPORT_PICK_MAX_URIS = 64
const val IMPORT_PICK_MAX_URI_CHARS = 4096

private val TOKEN_SHAPE = Regex("^[0-9a-f]{32}$")

// The capture is process-wide state behind one lock. The page arms and clicks in one turn, but the launch reaches the
// activity on its own timing, so a launch just before the arm is bound too (latest only, at most the look-back).
class ImportPickCapture(private val now: () -> Long) {
  private var armedToken: String? = null
  private var armAt = 0L
  private var armOpen = false
  private var boundRequest: Int? = null
  private var captured = false
  private var capturedData: String? = null
  private var capturedClip: List<String> = emptyList()
  private var launchedRequest: Int? = null
  private var launchedAt = 0L

  // Only a 128-bit token as 32 lowercase hex characters arms. An arm replaces any earlier arm, binding and capture. A
  // launch remembered from just before binds this arm at once, and one arm has one binding.
  @Synchronized
  fun arm(token: String): Boolean {
    if (!TOKEN_SHAPE.matches(token)) return false
    val at = now()
    armedToken = token
    armAt = at
    boundRequest = null
    forget()
    armOpen = true
    val earlier = launchedRequest
    if (earlier != null && at - launchedAt in 0..IMPORT_PICK_LOOK_BACK_MS) {
      boundRequest = earlier
      armOpen = false
    }
    launchedRequest = null
    return true
  }

  // Every chooser launch passes here. Only GET_CONTENT counts: any other action neither binds nor closes an arm.
  @Synchronized
  fun onLaunch(action: String?, requestCode: Int) {
    if (action != IMPORT_PICK_ACTION_GET_CONTENT) return
    val at = now()
    if (armOpen) {
      armOpen = false
      if (at - armAt in 0..IMPORT_PICK_ARM_WINDOW_MS) {
        boundRequest = requestCode
        return
      }
    }
    launchedRequest = requestCode
    launchedAt = at
  }

  // The result of the bound launch only. A cancel or any other request code captures nothing. The data link and the clip
  // links are kept in the order the result lists them; take and takeAll each read them their own way.
  @Synchronized
  fun onResult(requestCode: Int, resultCode: Int, dataUri: String?, clipUris: List<String>) {
    val bound = boundRequest ?: return
    if (bound != requestCode) return
    boundRequest = null
    if (resultCode != IMPORT_PICK_RESULT_OK) return
    captured = true
    capturedData = dataUri
    capturedClip = clipUris.toList()
  }

  // Returns the captured URI once, and only for the armed token: the data link, else a single clip link; several clip
  // links with no data link answer null.
  @Synchronized
  fun take(token: String): String? {
    if (armedToken == null || token != armedToken) return null
    val uri = if (captured) capturedData ?: capturedClip.singleOrNull() else null
    forget()
    return uri
  }

  // Returns every captured URI once, and only for the armed token: the clip links in order, else the data link, else
  // none. It shares the one-shot capture with take, so either call clears it. A pick over either cap answers none.
  @Synchronized
  fun takeAll(token: String): List<String> {
    if (armedToken == null || token != armedToken) return emptyList()
    if (!captured) return emptyList()
    val uris = if (capturedClip.isNotEmpty()) capturedClip else listOfNotNull(capturedData)
    forget()
    if (uris.size > IMPORT_PICK_MAX_URIS || uris.any { it.length > IMPORT_PICK_MAX_URI_CHARS }) return emptyList()
    return uris
  }

  private fun forget() {
    captured = false
    capturedData = null
    capturedClip = emptyList()
  }

  // A new page forgets the arm, the binding, the capture and any remembered launch.
  @Synchronized
  fun newPage() {
    armedToken = null
    armOpen = false
    boundRequest = null
    forget()
    launchedRequest = null
  }
}
