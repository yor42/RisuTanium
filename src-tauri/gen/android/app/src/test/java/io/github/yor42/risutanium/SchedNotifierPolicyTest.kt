package io.github.yor42.risutanium

import java.io.File
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// K-T13: the notice decision, the notice a post builds and the sender's use of both.
class SchedNotifierPolicyTest {
  private lateinit var k: SenderKit

  @Before
  fun setUp() {
    k = SenderKit()
  }

  @After
  fun tearDown() {
    k.close()
  }

  // MK-62, MK-50, MK-52: only a V1 verdict with no stop cause on a hidden page that the platform allows
  // posts; every other combination of the four inputs does not.
  @Test
  fun shouldPostIsTrueForExactlyOneCombination() {
    var posts = 0
    for (v1 in listOf(false, true)) for (stop in listOf(false, true)) for (visible in listOf(false, true)) for (allowed in listOf(false, true)) {
      val post = SchedNoticePolicy.shouldPost(v1, stop, visible, allowed)
      val expected = v1 && !stop && !visible && allowed
      assertEquals("v1=$v1 stop=$stop visible=$visible allowed=$allowed", expected, post)
      if (post) posts++
    }
    assertEquals(1, posts)
  }

  // MK-10: a channel the user switched off, or notifications off for the app, never allow a notice.
  @Test
  fun aSwitchedOffChannelOrAppNeverAllowsANotice() {
    assertFalse(schedNoticeAllowed(true, 34, CHANNEL_IMPORTANCE_NONE))
    assertFalse(schedNoticeAllowed(true, 26, 0))
    assertFalse(schedNoticeAllowed(false, 34, 3))
    assertFalse(schedNoticeAllowed(false, 25, null))
    assertTrue(schedNoticeAllowed(true, 34, 3))
    assertTrue(schedNoticeAllowed(true, 34, null))
    assertTrue(schedNoticeAllowed(true, 25, null))
    assertTrue(schedNoticeAllowed(true, 25, CHANNEL_IMPORTANCE_NONE))
    assertTrue(schedNoticeAllowed(true, 34, 1))
  }

  // MK-51: the public version names only the public title; the title stays in the private version.
  @Test
  fun thePlanKeepsTheTitleOutOfThePublicVersion() {
    val plan = schedNoticePlan("rec-1", "Private title", "Public title", "RisuTanium")
    assertEquals("Private title", plan.title)
    assertEquals("Public title", plan.publicTitle)
    assertNotEquals(plan.title, plan.publicTitle)
    assertEquals("rec-1", plan.tag)
  }

  @Test
  fun anEmptyTitleFallsBackToTheAppName() {
    val plan = schedNoticePlan("rec-2", "", "", "RisuTanium")
    assertEquals("RisuTanium", plan.title)
    assertEquals("RisuTanium", plan.publicTitle)
    val partial = schedNoticePlan("rec-3", "Title", "", "RisuTanium")
    assertEquals("Title", partial.title)
    assertEquals("RisuTanium", partial.publicTitle)
  }

  // The channel and the id are the notice's own: neither is the reply channel or one of the ids the
  // keep-alive and reply notifications use.
  @Test
  fun theNoticeHasItsOwnChannelAndId() {
    val plan = schedNoticePlan("rec-4", "t", "p", "a")
    assertEquals("scheduled_runs_v1", plan.channel)
    assertEquals(7423, plan.id)
    assertNotEquals("reply_chime_v1", plan.channel)
    assertTrue(plan.id != 7421 && plan.id != 7422)
  }

  // The notifier is not gated on the reply opt-in, posts no body, and is private with a public version.
  // It runs on a device only, so its calls are pinned by source.
  @Test
  fun theNotifierIsPrivateHasNoBodyAndIsNotGatedOnTheReplyOptIn() {
    val text = File(schedMainDir(), "SchedNotifier.kt").readText().replace("\r\n", "\n")
    val code = text.lines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
    assertTrue(code.contains("setVisibility(NotificationCompat.VISIBILITY_PRIVATE)"))
    assertTrue(code.contains("setPublicVersion("))
    assertTrue(code.contains("NotificationManager.IMPORTANCE_DEFAULT"))
    assertTrue(code.contains("SCHED_CHANNEL_ID"))
    assertFalse(code.contains("optedIn"))
    assertFalse(code.contains("ReplyNotifier"))
    assertFalse(code.contains("setContentText"))
    assertFalse(code.contains("setStyle"))
    val strings = File("src/main/res/values/strings.xml").readText()
    assertTrue(strings.contains("name=\"sched_channel_name\""))
    assertTrue(strings.contains("name=\"sched_channel_description\""))
  }

  // MK-62 at the sender: a MARK set after the V1 end and before the notice check suppresses the notice
  // and the run is still done.
  @Test
  fun aMarkAfterTheV1EndSuppressesTheNoticeButStaysDone() {
    k.transport.thenStatus(200)
    k.afterClassify = { k.mark() }
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertTrue(k.notice.posts.isEmpty())
  }

  // MK-24: the bound reached after the V1 end suppresses the notice the same way.
  @Test
  fun theBoundReachedAfterTheV1EndSuppressesTheNotice() {
    k.transport.thenStatus(200)
    k.afterClassify = { k.now.addAndGet(SCHED_BOUND_JOB_MS + 1) }
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertTrue(k.notice.posts.isEmpty())
  }

  // MK-50: no verdict other than V1 posts, however hidden the page is.
  @Test
  fun noVerdictOtherThanV1Posts() {
    for (status in listOf(400, 401, 402, 403, 404, 422)) {
      val one = SenderKit()
      try {
        one.transport.thenStatus(status)
        val out = one.send()
        assertEquals("status $status", SCHED_STATE_FAILED, out.state)
        assertTrue("status $status", one.notice.posts.isEmpty())
      } finally {
        one.close()
      }
    }
    val short = SenderKit()
    try {
      short.abort.set(true)
      assertEquals(SCHED_STATE_FAILED, short.send().state)
      assertTrue(short.notice.posts.isEmpty())
    } finally {
      short.close()
    }
  }

  // MK-52: a visible page gets no notice, even for a V1 record.
  @Test
  fun aVisiblePageGetsNoNotice() {
    k.visible = true
    k.transport.thenStatus(200)
    assertEquals(SCHED_STATE_DONE, k.send().state)
    assertTrue(k.notice.posts.isEmpty())
  }

  // MC-13657: the notice does not look at any reply opt-in; a hidden V1 posts with the entry's own titles.
  @Test
  fun aHiddenV1PostsTheEntrysTitlesOnce() {
    k.transport.thenStatus(200)
    assertEquals(SCHED_STATE_DONE, k.send().state)
    assertEquals(listOf(Triple(k.key(1), "t", "p")), k.notice.posts.toList())
  }

  // MK-53: a post that throws is logged with a fixed code and the run is still done.
  @Test
  fun aThrowingPostNeverChangesTheOutcome() {
    k.notice.failing = true
    k.transport.thenStatus(200)
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertEquals(listOf(SCHED_LOG_NOTICE), k.logs.toList())
  }
}
