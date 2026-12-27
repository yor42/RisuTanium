package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ChatTargetTest {
  private val open = ACTION_OPEN_CHAT

  @Test
  fun aTargetNeedsTheOpenChatActionAndTwoFittingStrings() {
    assertEquals(NoticeTarget("g1", "c1"), chatTargetOf(open, "g1", "c1"))
    assertNull(chatTargetOf(null, "g1", "c1"))
    assertNull(chatTargetOf("android.intent.action.VIEW", "g1", "c1"))
    assertNull(chatTargetOf("android.intent.action.MAIN", "g1", "c1"))
    assertNull(chatTargetOf("$open ", "g1", "c1"))
    assertNull(chatTargetOf(open, null, "c1"))
    assertNull(chatTargetOf(open, "g1", null))
  }

  @Test
  fun anEmptyStringOrOneOverTheLimitIsRefused() {
    assertNull(chatTargetOf(open, "", "c1"))
    assertNull(chatTargetOf(open, "g1", ""))
    assertEquals(NoticeTarget("a".repeat(200), "c".repeat(200)), chatTargetOf(open, "a".repeat(200), "c".repeat(200)))
    assertNull(chatTargetOf(open, "a".repeat(201), "c1"))
    assertNull(chatTargetOf(open, "g1", "c".repeat(201)))
  }

  @Test
  fun aControlCharacterIsRefusedInEitherString() {
    for (control in listOf("\u0000", "\n", "\r", "\t", "\u001b", "\u007f", "\u0085", "\u009f")) {
      assertNull("char ${control.codePointAt(0)} in chaId", chatTargetOf(open, "g${control}1", "c1"))
      assertNull("char ${control.codePointAt(0)} in chatId", chatTargetOf(open, "g1", "c${control}1"))
    }
    assertEquals(NoticeTarget("g 1", "c-1_é"), chatTargetOf(open, "g 1", "c-1_é"))
  }

  @Test
  fun aReadThatThrowsGivesNoTarget() {
    val fine = { name: String -> if (name == EXTRA_TARGET_CHA_ID) "g1" else "c1" }
    assertEquals(NoticeTarget("g1", "c1"), targetFromIntent({ open }, fine))
    assertNull(targetFromIntent({ throw IllegalStateException("action") }, fine))
    assertNull(targetFromIntent({ open }, { throw RuntimeException("bad parcel") }))
    assertNull(targetFromIntent({ open }, { name -> if (name == EXTRA_TARGET_CHAT_ID) throw RuntimeException("bad parcel") else "g1" }))
    assertNull(targetFromIntent({ null }, fine))
    assertNull(targetFromIntent({ open }, { null }))
  }

  private val safeLiteral = Regex("^\\{\"chaId\":\"(\\\\u[0-9a-f]{4}|[A-Za-z0-9_-])*\",\"chatId\":\"(\\\\u[0-9a-f]{4}|[A-Za-z0-9_-])*\"\\}$")

  private fun decodedStrings(literal: String): List<String> {
    val values = Regex("\"(chaId|chatId)\":\"([^\"]*)\"").findAll(literal).map { it.groupValues[2] }.toList()
    return values.map { raw ->
      Regex("\\\\u([0-9a-f]{4})").replace(raw) { match -> match.groupValues[1].toInt(16).toChar().toString() }
    }
  }

  @Test
  fun theLiteralForThePageEscapesEverythingOutsideTheSafeSet() {
    val hostile = "\"</script> ');x//  \\"
    val literal = encodeChatTarget(NoticeTarget(hostile, "c1"))

    assertTrue(literal, safeLiteral.matches(literal))
    assertFalse(literal.contains("<"))
    assertFalse(literal.contains("'"))
    assertFalse(literal.contains(" "))
    assertFalse(literal.contains(" "))
    assertFalse(literal.contains(";"))
    assertFalse(literal.contains("\\\\"))
    assertEquals(listOf(hostile, "c1"), decodedStrings(literal))
  }

  @Test
  fun theLiteralKeepsNonAsciiAndSurrogatePairsIntact() {
    val chaId = "캐릭터-😀"
    val literal = encodeChatTarget(NoticeTarget(chaId, "c_1"))

    assertTrue(literal, safeLiteral.matches(literal))
    assertEquals(listOf(chaId, "c_1"), decodedStrings(literal))
  }

  @Test
  fun noTargetIsTheLiteralNull() {
    assertEquals("null", encodeChatTarget(null))
    assertEquals("null", encodeLaunchTap(null))
  }

  private fun tap(action: String?, extras: Map<String, String?>) = launchTapFromIntent({ action }, { extras[it] })

  private val conversation = ACTION_OPEN_CONVERSATION
  private val bothKinds = mapOf(EXTRA_TARGET_CHA_ID to "g1", EXTRA_TARGET_CHAT_ID to "c1", EXTRA_CONVERSATION_ID to "v1")

  @Test
  fun aConversationTapNeedsItsActionAndOneFittingString() {
    assertEquals(LaunchTap.Conversation("v1"), tap(conversation, mapOf(EXTRA_CONVERSATION_ID to "v1")))
    assertEquals(LaunchTap.Conversation("a".repeat(200)), tap(conversation, mapOf(EXTRA_CONVERSATION_ID to "a".repeat(200))))
    assertNull(tap(conversation, mapOf(EXTRA_CONVERSATION_ID to "a".repeat(201))))
    assertNull(tap(conversation, mapOf(EXTRA_CONVERSATION_ID to "")))
    assertNull(tap(conversation, emptyMap()))
    for (control in listOf("\u0000", "\n", "\u007f", "\u0085", "\u009f")) {
      assertNull(tap(conversation, mapOf(EXTRA_CONVERSATION_ID to "v${control}1")))
    }
    for (action in listOf(null, "android.intent.action.VIEW", "$conversation ")) {
      assertNull(action, tap(action, mapOf(EXTRA_CONVERSATION_ID to "v1")))
    }
  }

  @Test
  fun theActionDecidesWhichExtrasCount() {
    assertEquals(LaunchTap.Conversation("v1"), tap(conversation, bothKinds))
    assertEquals(LaunchTap.Chat(NoticeTarget("g1", "c1")), tap(open, bothKinds))
    assertNull(tap(open, mapOf(EXTRA_CONVERSATION_ID to "v1")))
    assertNull(tap(conversation, mapOf(EXTRA_TARGET_CHA_ID to "g1", EXTRA_TARGET_CHAT_ID to "c1")))
  }

  // The reply tap keeps an action of its own, so the page can tell it from a reminder's.
  @Test
  fun aReplyConversationTapIsItsOwnKind() {
    val reply = ACTION_OPEN_REPLY_CONVERSATION
    assertNotEquals(ACTION_OPEN_CONVERSATION, reply)
    assertEquals(LaunchTap.ReplyConversation("v1"), tap(reply, bothKinds))
    assertNull(tap(reply, mapOf(EXTRA_CONVERSATION_ID to "a".repeat(201))))
    assertNull(tap(reply, mapOf(EXTRA_CONVERSATION_ID to "v\n1")))
    assertNull(tap(reply, emptyMap()))
    assertEquals("{\"replyConversationId\":\"v\\u00221\"}", encodeLaunchTap(LaunchTap.ReplyConversation("v\"1")))
  }

  @Test
  fun aConversationReadThatThrowsIsNoTap() {
    assertNull(launchTapFromIntent({ throw IllegalStateException("action") }, { "v1" }))
    assertNull(launchTapFromIntent({ conversation }, { throw RuntimeException("bad parcel") }))
    assertNull(launchTapFromIntent({ open }, { throw RuntimeException("bad parcel") }))
  }

  @Test
  fun theTapLiteralKeepsTheChatBytesAndEscapesAConversation() {
    val target = NoticeTarget("g 1", "c\"1")
    assertEquals(encodeChatTarget(target), encodeLaunchTap(LaunchTap.Chat(target)))
    assertEquals("{\"conversationId\":\"v-1_a\"}", encodeLaunchTap(LaunchTap.Conversation("v-1_a")))
    val hostile = "\"</script> ');x//  \\"
    val literal = encodeLaunchTap(LaunchTap.Conversation(hostile))
    val safe = Regex("^\\{\"conversationId\":\"(\\\\u[0-9a-f]{4}|[A-Za-z0-9_-])*\"\\}$")
    assertTrue(literal, safe.matches(literal))
    val raw = literal.substringAfter(":\"").substringBeforeLast("\"")
    assertEquals(hostile, Regex("\\\\u([0-9a-f]{4})").replace(raw) { it.groupValues[1].toInt(16).toChar().toString() })
  }

  @Test
  fun eachConversationHasADataUriOfItsOwnApartFromTheChats() {
    assertEquals(conversationDataUri("v1"), conversationDataUri("v1"))
    assertNotEquals(conversationDataUri("v1"), conversationDataUri("v2"))
    assertNotEquals(conversationDataUri("a/b"), conversationDataUri("a%2Fb"))
    assertTrue(conversationDataUri("a b/?#").startsWith("risutanium-notice://conversation/a%20b%2F%3F%23"))
    assertNotEquals(conversationDataUri("g1/c1"), targetDataUri(NoticeTarget("g1", "c1")))
  }

  @Test
  fun differentTargetsGetDifferentDataUris() {
    val first = targetDataUri(NoticeTarget("g1", "c1"))
    assertEquals(first, targetDataUri(NoticeTarget("g1", "c1")))
    assertNotEquals(first, targetDataUri(NoticeTarget("g1", "c2")))
    assertNotEquals(first, targetDataUri(NoticeTarget("g2", "c1")))
    assertNotEquals(targetDataUri(NoticeTarget("a/b", "c")), targetDataUri(NoticeTarget("a", "b/c")))
    assertNotEquals(targetDataUri(NoticeTarget("a%2Fb", "c")), targetDataUri(NoticeTarget("a/b", "c")))
    assertTrue(first, first.startsWith("risutanium-notice://chat/"))
  }

  @Test
  fun aDataUriHoldsNoRawSeparatorFromTheIds() {
    val uri = targetDataUri(NoticeTarget("a b/c?d#e", "é"))
    val path = uri.removePrefix("risutanium-notice://chat/")

    assertEquals(1, path.count { it == '/' })
    assertFalse(path.contains(" "))
    assertFalse(path.contains("?"))
    assertFalse(path.contains("#"))
    assertTrue(path, path.contains("%C3%A9"))
  }
}
