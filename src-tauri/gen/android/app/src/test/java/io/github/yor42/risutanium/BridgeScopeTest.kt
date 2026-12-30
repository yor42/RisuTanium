package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class BridgeScopeTest {
  private val app = "http://tauri.localhost"
  private val pickToken = "0123456789abcdef0123456789abcdef"

  @Test
  fun importPickArmNeedsOneStringAndNoId() {
    assertEquals(BridgeCommand.ImportPickArm(pickToken), toCommand("importPick", "arm", listOf(pickToken), null))
    assertEquals(BridgeCommand.ImportPickArm(pickToken), toCommand("importPick", "arm", listOf(pickToken), 3))
    assertNull(toCommand("importPick", "arm", emptyList(), null))
    assertNull(toCommand("importPick", "arm", listOf(pickToken, pickToken), null))
    assertNull(toCommand("importPick", "arm", listOf(5), null))
  }

  @Test
  fun importPickTakeNeedsAnIdAndAnUnmalformedTakeIsAnswered() {
    assertEquals(BridgeCommand.ImportPickTake(7, pickToken), toCommand("importPick", "take", listOf(pickToken), 7))
    assertNull(toCommand("importPick", "take", listOf(pickToken), null))
    assertNull(toCommand("importPick", "take", listOf(pickToken), "7"))
    assertEquals(BridgeCommand.ImportPickMalformedTake(4), toCommand("importPick", "take", emptyList(), 4))
    assertEquals(BridgeCommand.ImportPickMalformedTake(4), toCommand("importPick", "take", listOf(1), 4))
    assertNull(toCommand("importPick", "peek", listOf(pickToken), 4))
  }

  @Test
  fun importPickReplyNamesIdAndMethodAndEscapesTheLink() {
    assertEquals(
      "{\"id\":9,\"method\":\"importPick.take\",\"uri\":\"content://a.b/doc/1\"}",
      encodeImportPickReply(9, "content://a.b/doc/1")
    )
    assertEquals("{\"id\":9,\"method\":\"importPick.take\",\"uri\":null}", encodeImportPickReply(9, null))
    assertEquals(
      "{\"id\":2,\"method\":\"importPick.take\",\"uri\":\"content://x/a\\\"b\\\\c\"}",
      encodeImportPickReply(2, "content://x/a\"b\\c")
    )
  }

  @Test
  fun aRemindCallIsItsOwnBridgeAndAnUnknownMethodIsDropped() {
    assertEquals(BridgeCommand.RemindClear(2), toCommand("remind", "clear", emptyList(), 2))
    assertNull(toCommand("remind", "rearm", emptyList(), 2))
    assertNull(toCommand("reminders", "clear", emptyList(), 2))
  }

  @Test
  fun theBatteryBridgeTakesExactlyStateWithAnIdAndOpenSettings() {
    assertEquals(BridgeCommand.BatteryState(3), toCommand("battery", "state", emptyList(), 3))
    assertEquals(BridgeCommand.BatteryOpenSettings, toCommand("battery", "openSettings", emptyList(), null))
    assertNull(toCommand("battery", "state", emptyList(), null))
    assertNull(toCommand("battery", "state", emptyList(), "3"))
    assertNull(toCommand("battery", "state", listOf(1), 3))
    assertNull(toCommand("battery", "openSettings", listOf("x"), null))
    assertNull(toCommand("battery", "exempt", emptyList(), 3))
  }

  // BS1
  @Test
  fun importPickTakeAllNeedsAnIdAndAMalformedOneIsAnswered() {
    assertEquals(BridgeCommand.ImportPickTakeAll(7, pickToken), toCommand("importPick", "takeAll", listOf(pickToken), 7))
    assertNull(toCommand("importPick", "takeAll", listOf(pickToken), null))
    assertNull(toCommand("importPick", "takeAll", listOf(pickToken), "7"))
    assertNull(toCommand("importPick", "takeAll", listOf(pickToken), 7.5))
    assertEquals(BridgeCommand.ImportPickMalformedTakeAll(4), toCommand("importPick", "takeAll", emptyList(), 4))
    assertEquals(BridgeCommand.ImportPickMalformedTakeAll(4), toCommand("importPick", "takeAll", listOf(1), 4))
    assertEquals(BridgeCommand.ImportPickMalformedTakeAll(4), toCommand("importPick", "takeAll", listOf(pickToken, pickToken), 4))
  }

  // BS1: the channel reply carries the encoded array; ImportPickBridgeTest checks the legacy text against it.
  @Test
  fun importPickTakeAllReplyNamesIdAndMethodAndEscapesEachLink() {
    val uris = listOf("content://a.b/doc/1", "content://x/a\"b\\c", "content://x/ ")
    val array = "[\"content://a.b/doc/1\",\"content://x/a\\\"b\\\\c\",\"content://x/\\u2028\"]"
    assertEquals(array, encodeImportPickUris(uris))
    assertEquals("{\"id\":9,\"method\":\"importPick.takeAll\",\"uris\":$array}", encodeImportPickAllReply(9, uris))
    assertEquals("[]", encodeImportPickUris(emptyList()))
    assertEquals("{\"id\":3,\"method\":\"importPick.takeAll\",\"uris\":[]}", encodeImportPickAllReply(3, emptyList()))
  }

  @Test
  fun mainFrameOfTheAppOriginIsAccepted() {
    assertTrue(acceptsBridgeMessage(true, app, app))
    assertTrue(acceptsBridgeMessage(true, "$app/", app))
    assertTrue(acceptsBridgeMessage(true, app, "$app/"))
  }

  @Test
  fun aMainFrameOfAnotherOriginIsRejected() {
    assertFalse(acceptsBridgeMessage(true, "http://127.0.0.1:6301", app))
    assertFalse(acceptsBridgeMessage(true, "https://tauri.localhost", app))
    assertFalse(acceptsBridgeMessage(true, "http://tauri.localhost.example", app))
  }

  @Test
  fun aSubFrameOfTheAppOriginIsRejected() {
    assertFalse(acceptsBridgeMessage(false, app, app))
    assertFalse(acceptsBridgeMessage(false, "$app/", app))
  }

  @Test
  fun anOpaqueOriginIsRejected() {
    assertFalse(acceptsBridgeMessage(true, "null", app))
    assertFalse(acceptsBridgeMessage(false, "null", app))
    assertFalse(acceptsBridgeMessage(true, "", app))
  }

  @Test
  fun modeFollowsSupportAndTheDebugOnlyForceRequest() {
    // supported, debug, force
    assertEquals(BridgeMode.LISTENER, chooseBridgeMode(true, false, false))
    assertEquals(BridgeMode.LISTENER, chooseBridgeMode(true, true, false))
    assertEquals(BridgeMode.LEGACY, chooseBridgeMode(true, true, true))
    assertEquals(BridgeMode.LISTENER, chooseBridgeMode(true, false, true))
    assertEquals(BridgeMode.LEGACY, chooseBridgeMode(false, false, false))
    assertEquals(BridgeMode.LEGACY, chooseBridgeMode(false, true, false))
    assertEquals(BridgeMode.LEGACY, chooseBridgeMode(false, true, true))
    assertEquals(BridgeMode.LEGACY, chooseBridgeMode(false, false, true))
  }

  @Test
  fun everyBridgeCommandIsRecognised() {
    assertSame(BridgeCommand.SubscribeGestureInset, toCommand("gestureInset", "subscribe", emptyList(), null))
    assertEquals(BridgeCommand.SetBackground(255, 0, 17), toCommand("systemBars", "setBackground", listOf(255, 0, 17), null))
    assertEquals(BridgeCommand.SetKeepScreenOn(true), toCommand("keepScreenOn", "set", listOf(true), null))
    assertEquals(BridgeCommand.SetKeepScreenOn(false), toCommand("keepScreenOn", "set", listOf(false), null))
    assertNull(toCommand("keepScreenOn", "set", listOf(1), null))
    assertNull(toCommand("keepScreenOn", "set", listOf("true"), null))
    assertNull(toCommand("keepScreenOn", "set", emptyList(), null))
    assertNull(toCommand("keepScreenOn", "other", listOf(true), null))
    assertEquals(BridgeCommand.KeepAliveStart("t", "s"), toCommand("keepAlive", "start", listOf("t", "s"), null))
    assertEquals(BridgeCommand.KeepAliveUpdate("t", "s"), toCommand("keepAlive", "update", listOf("t", "s"), null))
    assertSame(BridgeCommand.KeepAliveStop, toCommand("keepAlive", "stop", emptyList(), null))
    assertEquals(BridgeCommand.KeepAliveStopAfter(2500), toCommand("keepAlive", "stopAfter", listOf(2500), null))
    assertSame(
      BridgeCommand.KeepAliveRequestNotificationPermissionOnce,
      toCommand("keepAlive", "requestNotificationPermissionOnce", emptyList(), null)
    )
    assertEquals(BridgeCommand.OpenedFilesTake(7), toCommand("openedFiles", "take", emptyList(), 7))
    assertEquals(BridgeCommand.OpenedFilesConfirm(12L), toCommand("openedFiles", "confirm", listOf(12), null))
  }

  @Test
  fun anUnknownBridgeOrMethodIsDropped() {
    assertNull(toCommand("other", "subscribe", emptyList(), null))
    assertNull(toCommand("gestureInset", "left", emptyList(), null))
    assertNull(toCommand("systemBars", "start", listOf(1, 2, 3), null))
    assertNull(toCommand("keepAlive", "restart", emptyList(), null))
    assertNull(toCommand("openedFiles", "peek", emptyList(), 1))
  }

  @Test
  fun aWrongArityIsDropped() {
    assertNull(toCommand("systemBars", "setBackground", listOf(1, 2), null))
    assertNull(toCommand("systemBars", "setBackground", listOf(1, 2, 3, 4), null))
    assertNull(toCommand("systemBars", "setBackground", emptyList(), null))
    assertNull(toCommand("gestureInset", "subscribe", listOf(1), null))
    assertNull(toCommand("keepAlive", "start", listOf("t"), null))
    assertNull(toCommand("keepAlive", "update", listOf("t", "s", "u"), null))
    assertNull(toCommand("keepAlive", "stop", listOf(1), null))
    assertNull(toCommand("keepAlive", "stopAfter", emptyList(), null))
    assertNull(toCommand("keepAlive", "stopAfter", listOf(1, 2), null))
    assertNull(toCommand("openedFiles", "confirm", emptyList(), null))
    assertNull(toCommand("openedFiles", "confirm", listOf(1, 2), null))
  }

  @Test
  fun aWrongTypeIsDropped() {
    assertNull(toCommand("systemBars", "setBackground", listOf("1", 2, 3), null))
    assertNull(toCommand("systemBars", "setBackground", listOf(1, null, 3), null))
    assertNull(toCommand("keepAlive", "start", listOf("t", 5), null))
    assertNull(toCommand("keepAlive", "start", listOf(null, "s"), null))
    assertNull(toCommand("keepAlive", "stopAfter", listOf("100"), null))
    assertNull(toCommand("openedFiles", "confirm", listOf("3"), null))
    assertNull(toCommand("openedFiles", "confirm", listOf(-1), null))
  }

  @Test
  fun everyReplyNotificationsFormIsRecognised() {
    assertNotNull(toCommand("replyNotifications", "refresh", emptyList(), null))
    assertNotNull(toCommand("replyNotifications", "enable", emptyList(), null))
    assertNotNull(toCommand("replyNotifications", "disable", emptyList(), null))
    assertNotNull(toCommand("replyNotifications", "openNotificationSettings", emptyList(), null))
    assertNotNull(toCommand("replyNotifications", "notify", listOf("cha/chat", "Title", "Body", true), null))
    assertNotNull(toCommand("replyNotifications", "notify", listOf("cha/chat", "", "", false), null))
    assertNotNull(toCommand("replyNotifications", "cancel", listOf("cha/chat"), null))
  }

  // New-API test: it names the command types this stage adds.
  @Test
  fun theReplyNotificationsCommandsCarryTheirArguments() {
    assertSame(BridgeCommand.ReplyNotificationsRefresh, toCommand("replyNotifications", "refresh", emptyList(), null))
    assertSame(BridgeCommand.ReplyNotificationsEnable, toCommand("replyNotifications", "enable", emptyList(), null))
    assertSame(BridgeCommand.ReplyNotificationsDisable, toCommand("replyNotifications", "disable", emptyList(), null))
    assertEquals(
      BridgeCommand.ReplyNotificationsNotify("a/b", "T", "B", true),
      toCommand("replyNotifications", "notify", listOf("a/b", "T", "B", true), null)
    )
    assertEquals(
      BridgeCommand.ReplyNotificationsNotify("a/b", "T", "B", false),
      toCommand("replyNotifications", "notify", listOf("a/b", "T", "B", false), null)
    )
    assertEquals(BridgeCommand.ReplyNotificationsCancel("a/b"), toCommand("replyNotifications", "cancel", listOf("a/b"), null))
  }

  // The notification-settings shortcut takes no argument and never maps to enable.
  @Test
  fun theOpenNotificationSettingsCallIsItsOwnCommandAndTakesNoArguments() {
    assertSame(
      BridgeCommand.ReplyNotificationsOpenSettings,
      toCommand("replyNotifications", "openNotificationSettings", emptyList(), null)
    )
    assertNull(toCommand("replyNotifications", "openNotificationSettings", listOf(1), null))
    assertNull(toCommand("replyNotifications", "openNotificationSettings", listOf("x"), null))
    assertNull(toCommand("replyNotifications", "openNotificationSettings", listOf(null), null))
    assertNull(toCommand("keepAlive", "openNotificationSettings", emptyList(), null))
  }

  // Contract v2: the notice travels as one JSON string.
  @Test
  fun theReplyNotificationsStateCallCarriesItsJson() {
    assertNotNull(toCommand("replyNotifications", "notifyState", listOf("{}"), null))
    assertEquals(
      BridgeCommand.ReplyNotificationsNotifyState("{\"v\":2,\"key\":\"a/b\"}"),
      toCommand("replyNotifications", "notifyState", listOf("{\"v\":2,\"key\":\"a/b\"}"), null)
    )
  }

  @Test
  fun aReplyNotificationsStateCallWithTheWrongArgumentsIsDropped() {
    assertNull(toCommand("replyNotifications", "notifyState", emptyList(), null))
    assertNull(toCommand("replyNotifications", "notifyState", listOf("{}", "{}"), null))
    assertNull(toCommand("replyNotifications", "notifyState", listOf(5), null))
    assertNull(toCommand("replyNotifications", "notifyState", listOf(null), null))
    assertNull(toCommand("replyNotifications", "notifyState", listOf(true), null))
  }

  // The native arm: a positive int token and the arm as one JSON string.
  @Test
  fun theNativeArmCallCarriesItsTokenAndJson() {
    assertEquals(
      BridgeCommand.ReplyNotificationsArmNative(7, "{\"v\":1}"),
      toCommand("replyNotifications", "armNative", listOf(7, "{\"v\":1}"), null)
    )
    assertEquals(
      BridgeCommand.ReplyNotificationsArmNative(7, "{}"),
      toCommand("replyNotifications", "armNative", listOf(7.0, "{}"), null)
    )
    assertNotNull(toCommand("replyNotifications", "armNative", listOf(Int.MAX_VALUE, "{}"), null))
  }

  @Test
  fun aNativeArmCallWithTheWrongArgumentsIsDropped() {
    assertNull(toCommand("replyNotifications", "armNative", emptyList(), null))
    assertNull(toCommand("replyNotifications", "armNative", listOf(7), null))
    assertNull(toCommand("replyNotifications", "armNative", listOf(7, "{}", "{}"), null))
    assertNull(toCommand("replyNotifications", "armNative", listOf("7", "{}"), null))
    assertNull(toCommand("replyNotifications", "armNative", listOf(7.5, "{}"), null))
    assertNull(toCommand("replyNotifications", "armNative", listOf(null, "{}"), null))
    assertNull(toCommand("replyNotifications", "armNative", listOf(0, "{}"), null))
    assertNull(toCommand("replyNotifications", "armNative", listOf(-3, "{}"), null))
    assertNull(toCommand("replyNotifications", "armNative", listOf(Int.MAX_VALUE.toLong() + 1, "{}"), null))
    assertNull(toCommand("replyNotifications", "armNative", listOf(7, 5), null))
    assertNull(toCommand("replyNotifications", "armNative", listOf(7, null), null))
  }

  @Test
  fun aReplyNotificationsKeyIsOneToTwoHundredCharacters() {
    val longest = "k".repeat(200)
    assertNotNull(toCommand("replyNotifications", "notify", listOf(longest, "T", "B", true), null))
    assertNotNull(toCommand("replyNotifications", "cancel", listOf(longest), null))
    assertNull(toCommand("replyNotifications", "notify", listOf("k".repeat(201), "T", "B", true), null))
    assertNull(toCommand("replyNotifications", "notify", listOf("", "T", "B", true), null))
    assertNull(toCommand("replyNotifications", "cancel", listOf("k".repeat(201)), null))
    assertNull(toCommand("replyNotifications", "cancel", listOf(""), null))
  }

  @Test
  fun aReplyNotificationsWrongArityIsDropped() {
    assertNull(toCommand("replyNotifications", "refresh", listOf(1), null))
    assertNull(toCommand("replyNotifications", "enable", listOf("x"), null))
    assertNull(toCommand("replyNotifications", "disable", listOf(true), null))
    assertNull(toCommand("replyNotifications", "notify", listOf("k", "T", "B"), null))
    assertNull(toCommand("replyNotifications", "notify", listOf("k", "T", "B", true, 1), null))
    assertNull(toCommand("replyNotifications", "notify", emptyList(), null))
    assertNull(toCommand("replyNotifications", "cancel", emptyList(), null))
    assertNull(toCommand("replyNotifications", "cancel", listOf("k", "j"), null))
    assertNull(toCommand("replyNotifications", "restart", emptyList(), null))
  }

  @Test
  fun aReplyNotificationsWrongTypeIsDropped() {
    assertNull(toCommand("replyNotifications", "notify", listOf("k", "T", "B", "true"), null))
    assertNull(toCommand("replyNotifications", "notify", listOf("k", "T", "B", 1), null))
    assertNull(toCommand("replyNotifications", "notify", listOf("k", "T", "B", null), null))
    assertNull(toCommand("replyNotifications", "notify", listOf(5, "T", "B", true), null))
    assertNull(toCommand("replyNotifications", "notify", listOf("k", null, "B", true), null))
    assertNull(toCommand("replyNotifications", "notify", listOf("k", "T", 3, true), null))
    assertNull(toCommand("replyNotifications", "cancel", listOf(7), null))
    assertNull(toCommand("replyNotifications", "cancel", listOf(null), null))
  }

  @Test
  fun aTakeNeedsAnIntegerId() {
    assertNull(toCommand("openedFiles", "take", emptyList(), null))
    assertNull(toCommand("openedFiles", "take", emptyList(), "3"))
    assertNull(toCommand("openedFiles", "take", emptyList(), 1.5))
    assertNull(toCommand("openedFiles", "take", listOf(1), null))
  }

  @Test
  fun aTakeWithAnIdButBadArgumentsIsAnsweredEmpty() {
    assertEquals(BridgeCommand.OpenedFilesMalformedTake(4), toCommand("openedFiles", "take", listOf(1), 4))
    assertEquals(
      "{\"id\":4,\"result\":[],\"through\":0}",
      encodeTakeReply(4, "[]", 0)
    )
  }

  @Test
  fun wholeNumbersOfAnyKindAreAcceptedAsColourChannels() {
    assertEquals(BridgeCommand.SetBackground(255, 1, 2), toCommand("systemBars", "setBackground", listOf(255, 1L, 2.0), null))
    assertEquals(BridgeCommand.SetBackground(255, 0, 0), toCommand("systemBars", "setBackground", listOf(255.0, 0.0f, 0), null))
    assertEquals(BridgeCommand.SetBackground(-5, 300, 0), toCommand("systemBars", "setBackground", listOf(-5, 300, 0), null))
  }

  @Test
  fun aFractionalOrNonFiniteOrOversizedNumberIsNotAColour() {
    assertNull(toCommand("systemBars", "setBackground", listOf(2.5, 0, 0), null))
    assertNull(toCommand("systemBars", "setBackground", listOf(0, Double.NaN, 0), null))
    assertNull(toCommand("systemBars", "setBackground", listOf(0, 0, Double.POSITIVE_INFINITY), null))
    assertNull(toCommand("systemBars", "setBackground", listOf(0, 0, 4294967296L), null))
    assertNull(toCommand("keepAlive", "stopAfter", listOf(0.5), null))
  }

  @Test
  fun theInsetEventHasTheAgreedShape() {
    assertEquals("{\"event\":\"gestureInset\",\"value\":40.0}", encodeInsetEvent(40.0))
    assertEquals("{\"event\":\"gestureInset\",\"value\":0.0}", encodeInsetEvent(0.0))
    assertEquals("{\"event\":\"gestureInset\",\"value\":24.5}", encodeInsetEvent(24.5))
  }

  @Test
  fun aNonFiniteInsetIsSentAsZero() {
    assertEquals("{\"event\":\"gestureInset\",\"value\":0.0}", encodeInsetEvent(Double.NaN))
    assertEquals("{\"event\":\"gestureInset\",\"value\":0.0}", encodeInsetEvent(Double.POSITIVE_INFINITY))
    assertEquals("{\"event\":\"gestureInset\",\"value\":0.0}", encodeInsetEvent(Double.NEGATIVE_INFINITY))
  }

  @Test
  fun theImeSubscribeTakesNoArguments() {
    assertSame(BridgeCommand.SubscribeIme, toCommand("ime", "subscribe", emptyList(), null))
    assertNull(toCommand("ime", "subscribe", listOf(1), null))
    assertNull(toCommand("ime", "subscribe", listOf(null), null))
    assertNull(toCommand("ime", "visible", emptyList(), null))
  }

  @Test
  fun theImeEventHasTheAgreedShape() {
    assertEquals("{\"event\":\"ime\",\"visible\":true,\"height\":288.0}", encodeImeEvent(true, 288.0))
    assertEquals("{\"event\":\"ime\",\"visible\":false,\"height\":0.0}", encodeImeEvent(false, 0.0))
  }

  @Test
  fun aNonFiniteImeHeightIsSentAsZeroAndNeverVisible() {
    assertEquals("{\"event\":\"ime\",\"visible\":false,\"height\":0.0}", encodeImeEvent(true, Double.NaN))
    assertEquals("{\"event\":\"ime\",\"visible\":false,\"height\":0.0}", encodeImeEvent(true, Double.POSITIVE_INFINITY))
    assertEquals("{\"event\":\"ime\",\"visible\":false,\"height\":0.0}", encodeImeEvent(true, -5.0))
  }

  @Test
  fun theImeSpaceIsWhatLiesAboveTheBars() {
    assertEquals(0, imeSpacePx(0, 0))
    assertEquals(0, imeSpacePx(120, 120))
    assertEquals(0, imeSpacePx(50, 120))
    assertEquals(600, imeSpacePx(768, 168))
  }

  @Test
  fun theImeHolderIsVisibleOnlyWithAPositiveHeight() {
    val holder = ImeStateHolder()
    assertFalse(holder.visible)
    holder.heightDp = 288.0
    assertTrue(holder.visible)
    holder.heightDp = 0.0
    assertFalse(holder.visible)
  }

  @Test
  fun theTouchExplorationSubscribeTakesNoArguments() {
    assertSame(BridgeCommand.SubscribeTouchExploration, toCommand("accessibility", "subscribe", emptyList(), null))
    assertNull(toCommand("accessibility", "subscribe", listOf(true), null))
    assertNull(toCommand("accessibility", "subscribe", listOf(null), null))
    assertNull(toCommand("accessibility", "touchExploration", emptyList(), null))
  }

  @Test
  fun theTouchExplorationEventHasTheAgreedShape() {
    assertEquals("{\"event\":\"touchExploration\",\"enabled\":true}", encodeTouchExplorationEvent(true))
    assertEquals("{\"event\":\"touchExploration\",\"enabled\":false}", encodeTouchExplorationEvent(false))
  }

  @Test
  fun theTouchExplorationHolderStartsOffAndFollowsTheSystem() {
    val holder = TouchExplorationHolder()
    assertFalse(holder.enabled)
    holder.enabled = true
    assertTrue(holder.enabled)
  }

  @Test
  fun theTakeReplyEmbedsTheResultAndCarriesTheSequence() {
    val result = "[[{\"uri\":\"content://x/1\",\"name\":\"a.charx\"}]]"
    assertEquals(
      "{\"id\":9,\"result\":$result,\"through\":3}",
      encodeTakeReply(9, result, 3)
    )
  }

  @Test
  fun aSnapshotKeepsItsBatches() {
    val queue = PendingBatches<String>()
    queue.enqueue("a")
    queue.enqueue("b")
    val first = queue.snapshot()
    assertEquals(listOf("a", "b"), first.batches)
    assertEquals(2L, first.through)
    val again = queue.snapshot()
    assertEquals(listOf("a", "b"), again.batches)
    assertEquals(2L, again.through)
  }

  @Test
  fun anEmptyQueueSnapshotsAsNothing() {
    val snapshot = PendingBatches<String>().snapshot()
    assertTrue(snapshot.batches.isEmpty())
    assertEquals(0L, snapshot.through)
  }

  @Test
  fun confirmRemovesOnlyUpToItsSequence() {
    val queue = PendingBatches<String>()
    val a = queue.enqueue("a")
    val b = queue.enqueue("b")
    val c = queue.enqueue("c")
    assertTrue(a < b && b < c)
    queue.confirm(b)
    assertEquals(listOf("c"), queue.snapshot().batches)
    assertEquals(c, queue.snapshot().through)
  }

  @Test
  fun aBatchQueuedAfterASnapshotSurvivesItsConfirm() {
    val queue = PendingBatches<String>()
    queue.enqueue("a")
    val taken = queue.snapshot()
    queue.enqueue("b")
    queue.confirm(taken.through)
    assertEquals(listOf("b"), queue.snapshot().batches)
  }

  @Test
  fun confirmingTwiceIsHarmless() {
    val queue = PendingBatches<String>()
    queue.enqueue("a")
    val taken = queue.snapshot()
    queue.confirm(taken.through)
    queue.enqueue("b")
    queue.confirm(taken.through)
    assertEquals(listOf("b"), queue.snapshot().batches)
  }

  @Test
  fun takeAllEmptiesTheQueueInOneStep() {
    val queue = PendingBatches<String>()
    queue.enqueue("a")
    queue.enqueue("b")
    assertEquals(listOf("a", "b"), queue.takeAll())
    assertTrue(queue.snapshot().batches.isEmpty())
    assertTrue(queue.takeAll().isEmpty())
    queue.enqueue("c")
    assertEquals(listOf("c"), queue.takeAll())
  }

  // Contract v2: each keep-alive call carries its notice as one JSON string.

  @Test
  fun keepAliveStateCommandsCarryTheirJsonString() {
    assertNotNull(toCommand("keepAlive", "startState", listOf("{}"), null))
    assertEquals(BridgeCommand.KeepAliveStartState("{\"v\":2}"), toCommand("keepAlive", "startState", listOf("{\"v\":2}"), null))
    assertEquals(BridgeCommand.KeepAliveUpdateState("{\"v\":2}"), toCommand("keepAlive", "updateState", listOf("{\"v\":2}"), null))
    assertEquals(
      BridgeCommand.KeepAliveStopAfterWithOutcome(10000, "{\"v\":2}"),
      toCommand("keepAlive", "stopAfterWithOutcome", listOf(10000, "{\"v\":2}"), null)
    )
  }

  @Test
  fun keepAliveStateCommandsWithTheWrongShapeAreDropped() {
    assertNull(toCommand("keepAlive", "startState", emptyList(), null))
    assertNull(toCommand("keepAlive", "startState", listOf("{}", "{}"), null))
    assertNull(toCommand("keepAlive", "startState", listOf(5), null))
    assertNull(toCommand("keepAlive", "startState", listOf(null), null))
    assertNull(toCommand("keepAlive", "updateState", listOf(mapOf("v" to 2)), null))
    assertNull(toCommand("keepAlive", "updateState", emptyList(), null))
    assertNull(toCommand("keepAlive", "stopAfterWithOutcome", listOf("{}"), null))
    assertNull(toCommand("keepAlive", "stopAfterWithOutcome", listOf("100", "{}"), null))
    assertNull(toCommand("keepAlive", "stopAfterWithOutcome", listOf(0.5, "{}"), null))
    assertNull(toCommand("keepAlive", "stopAfterWithOutcome", listOf(1, "{}", "x"), null))
  }

  @Test
  fun anOutcomeThatIsNotAStringStillStopsAfterTheDelay() {
    assertEquals(BridgeCommand.KeepAliveStopAfter(10000), toCommand("keepAlive", "stopAfterWithOutcome", listOf(10000, null), null))
    assertEquals(BridgeCommand.KeepAliveStopAfter(10000), toCommand("keepAlive", "stopAfterWithOutcome", listOf(10000, 7), null))
    assertEquals(BridgeCommand.KeepAliveStopAfter(10000), toCommand("keepAlive", "stopAfterWithOutcome", listOf(10000, mapOf("v" to 2)), null))
  }

  @Test
  fun theV1KeepAliveCommandsStayRecognisedBesideTheV2Ones() {
    assertEquals(BridgeCommand.KeepAliveStart("t", "s"), toCommand("keepAlive", "start", listOf("t", "s"), null))
    assertEquals(BridgeCommand.KeepAliveUpdate("t", "s"), toCommand("keepAlive", "update", listOf("t", "s"), null))
    assertEquals(BridgeCommand.KeepAliveStopAfter(2500), toCommand("keepAlive", "stopAfter", listOf(2500), null))
    assertNull(toCommand("keepAlive", "startState", listOf("t", "s"), null))
  }

  // The page asks for the chat a notification tap named; the answer goes back through the page's hook.

  @Test
  fun theOpenTargetRequestTakesNoArguments() {
    assertSame(BridgeCommand.KeepAliveRequestOpenTarget, toCommand("keepAlive", "requestOpenTarget", emptyList(), null))
    assertNull(toCommand("keepAlive", "requestOpenTarget", listOf("g1"), null))
    assertNull(toCommand("keepAlive", "requestOpenTarget", listOf(null), null))
    assertNull(toCommand("keepAlive", "openTarget", emptyList(), null))
  }

  // The page asks for the launch options (the shortcut's pack-safe request and the touch-exploration state).

  @Test
  fun theLaunchOptionsRequestTakesNoArguments() {
    assertSame(BridgeCommand.KeepAliveRequestLaunchOptions, toCommand("keepAlive", "requestLaunchOptions", emptyList(), null))
    assertNull(toCommand("keepAlive", "requestLaunchOptions", listOf(true), null))
    assertNull(toCommand("keepAlive", "requestLaunchOptions", listOf(null), null))
    assertNull(toCommand("keepAlive", "launchOptions", emptyList(), null))
    assertNull(toCommand("ime", "requestLaunchOptions", emptyList(), null))
  }

  @Test
  fun aKeyVaultCallBecomesACommandAndABadArgumentListWithAnIdIsAnsweredNotDropped() {
    assertEquals(BridgeCommand.VaultWrap(1, "SYNTH-KEY-1234"), toCommand("keyVault", "wrap", listOf("SYNTH-KEY-1234"), 1))
    assertEquals(BridgeCommand.VaultUnwrap(2, "AAAA"), toCommand("keyVault", "unwrap", listOf("AAAA"), 2))
    assertEquals(BridgeCommand.VaultAvailable(3), toCommand("keyVault", "available", emptyList(), 3))
    assertEquals(BridgeCommand.KeyVaultMalformed(4, "wrap"), toCommand("keyVault", "wrap", emptyList(), 4))
    assertEquals(BridgeCommand.KeyVaultMalformed(4, "wrap"), toCommand("keyVault", "wrap", listOf(5), 4))
    assertEquals(BridgeCommand.KeyVaultMalformed(5, "unwrap"), toCommand("keyVault", "unwrap", listOf("a", "b"), 5))
    assertEquals(BridgeCommand.KeyVaultMalformed(6, "available"), toCommand("keyVault", "available", listOf("a"), 6))
  }

  @Test
  fun aKeyVaultCallWithoutAnIntegerIdOrWithAnUnknownMethodIsDropped() {
    assertNull(toCommand("keyVault", "wrap", listOf("SYNTH-KEY-1234"), null))
    assertNull(toCommand("keyVault", "wrap", emptyList(), null))
    assertNull(toCommand("keyVault", "unwrap", listOf("AAAA"), "3"))
    assertNull(toCommand("keyVault", "unwrap", listOf("AAAA"), 1.5))
    assertNull(toCommand("keyVault", "delete", emptyList(), 1))
  }

  @Test
  fun aVaultReplyNamesItsMethodAndEscapesWhatTheHostMustNotMisread() {
    assertEquals(
      "{\"id\":7,\"method\":\"keyVault.wrap\",\"vault\":\"ok\",\"value\":\"QUJD\"}",
      encodeVaultReply(7, "keyVault.wrap", VaultResult.Value("QUJD"))
    )
    assertEquals(
      "{\"id\":7,\"method\":\"keyVault.available\",\"vault\":\"ok\",\"value\":false}",
      encodeVaultReply(7, "keyVault.available", VaultResult.Flag(false))
    )
    assertEquals(
      "{\"id\":8,\"method\":\"keyVault.unwrap\",\"vault\":\"error\",\"code\":\"invalidated\"}",
      encodeVaultReply(8, "keyVault.unwrap", VaultResult.Error(VaultErrorCode.INVALIDATED))
    )
    val text = "q\"b\\n\nl\u2028\u2029t\tc\u0001\uD83D\uDD11\uD55C"
    assertEquals(
      "{\"id\":1,\"method\":\"keyVault.unwrap\",\"vault\":\"ok\",\"value\":\"q\\\"b\\\\n\\u000al\\u2028\\u2029t\\u0009c\\u0001\uD83D\uDD11\uD55C\"}",
      encodeVaultReply(1, "keyVault.unwrap", VaultResult.Value(text))
    )
  }

  @Test
  fun onlyADebugBuildThatWasAskedDeletesTheVaultKeys() {
    assertTrue(shouldDeleteVaultKeys(true, true))
    assertFalse(shouldDeleteVaultKeys(true, false))
    assertFalse(shouldDeleteVaultKeys(false, true))
    assertFalse(shouldDeleteVaultKeys(false, false))
  }

  @Test
  fun aDroppedMessageIsLoggedByClassNameOnly() {
    val line = droppedMessageLog(IllegalArgumentException("Unterminated string at character 40 of {\"args\":[\"SYNTH-KEY-1234"))
    assertFalse(line.contains("SYNTH-KEY"))
    assertFalse(line.contains("Unterminated"))
    assertTrue(line.contains("IllegalArgumentException"))
  }

  private val updateUrl = "https://github.com/yor42/RisuTanium/releases/download/v0.2.0/RisuTanium_0.2.0_android-universal.apk"

  @Test
  fun anUpdateRequestWithAnIdBecomesItsCommand() {
    assertEquals(BridgeCommand.AppUpdateCheck(1), toCommand("appUpdate", "check", emptyList(), 1))
    assertEquals(BridgeCommand.AppUpdateInstallPermission(2), toCommand("appUpdate", "installPermission", emptyList(), 2))
    assertEquals(BridgeCommand.AppUpdateOpenInstallSettings(3), toCommand("appUpdate", "openInstallSettings", emptyList(), 3))
    assertEquals(
      BridgeCommand.AppUpdateInstall(4, updateUrl, 280000000L, 2000L),
      toCommand("appUpdate", "install", listOf(updateUrl, 280000000, 2000), 4)
    )
    // A whole number sent as a double is still a whole number.
    assertEquals(
      BridgeCommand.AppUpdateInstall(4, updateUrl, 280000000L, 2000L),
      toCommand("appUpdate", "install", listOf(updateUrl, 280000000.0, 2000.0), 4)
    )
  }

  @Test
  fun anUpdateRequestWithABadArgumentListAndAnIdIsAnsweredNotDropped() {
    assertEquals(BridgeCommand.AppUpdateMalformed(5, "check"), toCommand("appUpdate", "check", listOf("x"), 5))
    assertEquals(BridgeCommand.AppUpdateMalformed(5, "installPermission"), toCommand("appUpdate", "installPermission", listOf(1), 5))
    assertEquals(BridgeCommand.AppUpdateMalformed(5, "openInstallSettings"), toCommand("appUpdate", "openInstallSettings", listOf(true), 5))
    assertEquals(BridgeCommand.AppUpdateMalformed(6, "install"), toCommand("appUpdate", "install", emptyList(), 6))
    assertEquals(BridgeCommand.AppUpdateMalformed(6, "install"), toCommand("appUpdate", "install", listOf(updateUrl, 280000000), 6))
    assertEquals(BridgeCommand.AppUpdateMalformed(6, "install"), toCommand("appUpdate", "install", listOf(updateUrl, 280000000, 2000, 1), 6))
  }

  @Test
  fun anInstallRequestChecksTheTypeAndRangeOfEveryArgument() {
    val bad = BridgeCommand.AppUpdateMalformed(7, "install")
    assertEquals(bad, toCommand("appUpdate", "install", listOf(5, 280000000, 2000), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(null, 280000000, 2000), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf("a".repeat(2049), 280000000, 2000), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(updateUrl, 1.5, 2000), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(updateUrl, 280000000, 2000.5), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(updateUrl, "280000000", 2000), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(updateUrl, 280000000, "2000"), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(updateUrl, true, 2000), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(updateUrl, 0, 2000), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(updateUrl, 2000000001L, 2000), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(updateUrl, 280000000, 0), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(updateUrl, 280000000, 2100000001L), 7))
    assertEquals(bad, toCommand("appUpdate", "install", listOf(updateUrl, Double.NaN, 2000), 7))
  }

  @Test
  fun theBoundsOfAnInstallRequestAreInclusive() {
    assertEquals(
      BridgeCommand.AppUpdateInstall(8, "a".repeat(2048), 1L, 1L),
      toCommand("appUpdate", "install", listOf("a".repeat(2048), 1, 1), 8)
    )
    assertEquals(
      BridgeCommand.AppUpdateInstall(8, updateUrl, 2000000000L, 2100000000L),
      toCommand("appUpdate", "install", listOf(updateUrl, 2000000000L, 2100000000L), 8)
    )
  }

  @Test
  fun anUpdateRequestWithoutAnIntegerIdOrWithAnUnknownMethodIsDropped() {
    assertNull(toCommand("appUpdate", "check", emptyList(), null))
    assertNull(toCommand("appUpdate", "check", emptyList(), "1"))
    assertNull(toCommand("appUpdate", "check", emptyList(), 1.5))
    assertNull(toCommand("appUpdate", "install", listOf(updateUrl, 280000000, 2000), null))
    assertNull(toCommand("appUpdate", "install", emptyList(), null))
    assertNull(toCommand("appUpdate", "installPermission", emptyList(), null))
    assertNull(toCommand("appUpdate", "openInstallSettings", emptyList(), null))
    assertNull(toCommand("appUpdate", "download", emptyList(), 1))
    assertNull(toCommand("appUpdate", "", emptyList(), 1))
  }

  @Test
  fun anUpdateCancelTakesNoArgumentsAndNeedsNoId() {
    assertSame(BridgeCommand.AppUpdateCancel, toCommand("appUpdate", "cancel", emptyList(), null))
    assertSame(BridgeCommand.AppUpdateCancel, toCommand("appUpdate", "cancel", emptyList(), 9))
    assertSame(BridgeCommand.AppUpdateCancel, toCommand("appUpdate", "cancel", emptyList(), "not an id"))
    assertNull(toCommand("appUpdate", "cancel", listOf(1), null))
    assertNull(toCommand("appUpdate", "cancel", listOf(1), 9))
    assertNull(toCommand("appUpdate", "cancel", listOf("x"), 9))
  }

  // B2-T28: the sched bridge. A request that needs an id and has none is dropped; with an id and a wrong
  // argument list it is answered `other`.
  @Test
  fun schedRequestsNeedAnIdAndAMalformedOneIsAnswered() {
    assertEquals(BridgeCommand.SchedIncarnation(3), toCommand("sched", "incarnation", emptyList(), 3))
    assertEquals(BridgeCommand.SchedClear(4), toCommand("sched", "clear", emptyList(), 4))
    assertEquals(BridgeCommand.SchedSync(5, "{}"), toCommand("sched", "sync", listOf("{}"), 5))
    assertEquals(BridgeCommand.SchedRegisterPage(6, "page-1"), toCommand("sched", "registerPage", listOf("page-1"), 6))
    for (method in listOf("incarnation", "clear", "sync", "registerPage")) {
      assertNull(method, toCommand("sched", method, listOf("x"), null))
      assertNull(method, toCommand("sched", method, listOf("x"), "7"))
      assertNull(method, toCommand("sched", method, listOf("x"), 7.5))
    }
    assertEquals(BridgeCommand.SchedMalformed(8, "incarnation"), toCommand("sched", "incarnation", listOf("x"), 8))
    assertEquals(BridgeCommand.SchedMalformed(8, "clear"), toCommand("sched", "clear", listOf(1), 8))
    assertEquals(BridgeCommand.SchedMalformed(8, "sync"), toCommand("sched", "sync", emptyList(), 8))
    assertEquals(BridgeCommand.SchedMalformed(8, "sync"), toCommand("sched", "sync", listOf(1), 8))
    assertEquals(BridgeCommand.SchedMalformed(8, "sync"), toCommand("sched", "sync", listOf("{}", "{}"), 8))
    assertEquals(BridgeCommand.SchedMalformed(8, "registerPage"), toCommand("sched", "registerPage", listOf(""), 8))
    assertEquals(BridgeCommand.SchedMalformed(8, "registerPage"), toCommand("sched", "registerPage", listOf("x".repeat(SCHED_INSTANCE_MAX + 1)), 8))
    assertEquals(BridgeCommand.SchedRegisterPage(8, "x".repeat(SCHED_INSTANCE_MAX)), toCommand("sched", "registerPage", listOf("x".repeat(SCHED_INSTANCE_MAX)), 8))
    assertNull(toCommand("sched", "register", listOf("p"), 8))
    assertNull(toCommand("sched", "", emptyList(), 8))
    assertNull(toCommand("schedule", "clear", emptyList(), 8))
  }

  @Test
  fun schedRearmAndBusyWorkWithOrWithoutAnId() {
    assertEquals(BridgeCommand.SchedRearmNow(null), toCommand("sched", "rearm", emptyList(), null))
    assertEquals(BridgeCommand.SchedRearmNow(9), toCommand("sched", "rearm", emptyList(), 9))
    assertEquals(BridgeCommand.SchedBusy(null, "[\"c\"]"), toCommand("sched", "busy", listOf("[\"c\"]"), null))
    assertEquals(BridgeCommand.SchedBusy(9, "[]"), toCommand("sched", "busy", listOf("[]"), 9))
    assertNull(toCommand("sched", "rearm", emptyList(), "9"))
    assertNull(toCommand("sched", "busy", listOf("[]"), 9.5))
    assertNull(toCommand("sched", "rearm", listOf(1), null))
    assertNull(toCommand("sched", "busy", listOf(listOf("c")), null))
    assertEquals(BridgeCommand.SchedMalformed(9, "rearm"), toCommand("sched", "rearm", listOf(1), 9))
    assertEquals(BridgeCommand.SchedMalformed(9, "busy"), toCommand("sched", "busy", emptyList(), 9))
    assertEquals(BridgeCommand.SchedMalformed(9, "busy"), toCommand("sched", "busy", listOf(5), 9))
  }

  @Test
  fun schedRepliesNameTheIdAndMethodAndCarryFixedCodes() {
    assertEquals("{\"id\":1,\"method\":\"sched.clear\",\"ok\":true}", encodeSchedReply(1, "clear", SchedResult.Ok))
    assertEquals("{\"id\":2,\"method\":\"sched.sync\",\"ok\":true,\"gen\":7}", encodeSchedReply(2, "sync", SchedResult.Gen(7)))
    assertEquals(
      "{\"id\":3,\"method\":\"sched.incarnation\",\"ok\":true,\"incarnation\":\"ab12\"}",
      encodeSchedReply(3, "incarnation", SchedResult.Incarnation("ab12"))
    )
    assertEquals(
      "{\"id\":4,\"method\":\"sched.sync\",\"ok\":false,\"code\":\"dormant\"}",
      encodeSchedReply(4, "sync", SchedResult.Error("dormant"))
    )
    assertEquals(
      "{\"id\":5,\"method\":\"sched.sync\",\"ok\":false,\"code\":\"invalid-entry\",\"entry\":\"a\\\"b\"}",
      encodeSchedReply(5, "sync", SchedResult.Error("invalid-entry", "a\"b"))
    )
  }

  // K10: the device-voice parser against the frozen page messages.
  private val ttsPage = "0123456789abcdef0123456789abcdef"
  private val ttsUtterance = "$ttsPage-1"

  private fun ttsFixture(): JsonObj =
    SchedJson.parse(javaClass.getResourceAsStream("/tts-host-messages.json")!!.readBytes()) as JsonObj

  private fun ttsEntries(section: String): Map<String, String> =
    (ttsFixture()[section] as JsonArr).items.map { it as JsonObj }.associate { it.str("name")!! to it.str("message")!! }

  private fun plain(value: JsonValue?): Any? = when (value) {
    is JsonStr -> value.value
    is JsonNum -> value.toLongOrNull() ?: value.toFiniteDoubleOrNull()
    is JsonArr -> value.items.map { plain(it) }
    else -> null
  }

  // The message as the listener reads it: bridge, method, argument list and id.
  private fun parsed(message: String): BridgeCommand? {
    val request = SchedJson.parseText(message) as JsonObj
    @Suppress("UNCHECKED_CAST")
    val args = plain(request["args"]) as List<Any?>
    return toCommand(request.str("bridge")!!, request.str("method")!!, args, plain(request["id"]))
  }

  @Test
  fun everyFrozenPageMessageParsesToItsCommand() {
    val messages = ttsEntries("pageToHost")
    assertEquals(7, messages.size)
    assertEquals(BridgeCommand.TtsPage(ttsPage), parsed(messages["page"]!!))
    assertEquals(BridgeCommand.TtsInit(ttsPage, 7), parsed(messages["init"]!!))
    assertEquals(BridgeCommand.TtsVoices(ttsPage, 8), parsed(messages["voices"]!!))
    assertEquals(BridgeCommand.TtsOpenSettings(ttsPage, 9), parsed(messages["openSettings"]!!))
    assertEquals(
      BridgeCommand.TtsSpeak(ttsPage, ttsUtterance, "Hello. 안녕하세요。", "en-us-x-sfg-local", null, 1.0, 1.5),
      parsed(messages["speakNamedVoice"]!!)
    )
    assertEquals(
      BridgeCommand.TtsSpeak(ttsPage, "$ttsPage-2", "안녕", null, "ko-KR", null, null),
      parsed(messages["speakLocale"]!!)
    )
    assertEquals(BridgeCommand.TtsStop(ttsPage, ttsUtterance), parsed(messages["stop"]!!))
  }

  @Test
  fun everyFrozenBadPageMessageIsDropped() {
    val dropped = ttsEntries("dropped")
    assertEquals(9, dropped.size)
    for ((name, message) in dropped) assertNull(name, parsed(message))
  }

  @Test
  fun aPageNonceIsSixteenToSixtyFourLettersAndDigits() {
    fun page(value: String) = toCommand("tts", "page", listOf(value), null)
    assertNull(page("a".repeat(15)))
    assertEquals(BridgeCommand.TtsPage("a".repeat(16)), page("a".repeat(16)))
    assertEquals(BridgeCommand.TtsPage("Z9".repeat(32)), page("Z9".repeat(32)))
    assertNull(page("a".repeat(65)))
    assertNull(page("a".repeat(15) + "-"))
    assertNull(page("a".repeat(15) + " "))
    assertNull(toCommand("tts", "page", listOf(5), null))
    assertNull(toCommand("tts", "page", emptyList(), null))
  }

  @Test
  fun anUtteranceIdIsOneToSixtyFourLettersDigitsAndHyphens() {
    fun stop(id: Any?) = toCommand("tts", "stop", listOf(ttsPage, id), null)
    assertEquals(BridgeCommand.TtsStop(ttsPage, "a"), stop("a"))
    assertEquals(BridgeCommand.TtsStop(ttsPage, "-".repeat(64)), stop("-".repeat(64)))
    assertNull(stop(""))
    assertNull(stop("a".repeat(65)))
    assertNull(stop("a#0"))
    assertNull(stop(null))
    assertNull(toCommand("tts", "stop", listOf(ttsPage), null))
  }

  private fun speakArgs(text: Any? = "hi", voice: Any? = null, locale: Any? = null, rate: Any? = null, pitch: Any? = null) =
    listOf(ttsPage, ttsUtterance, text, voice, locale, rate, pitch)

  @Test
  fun textIsBoundedAndNonBlank() {
    assertNull(toCommand("tts", "speak", speakArgs(text = ""), null))
    assertNull(toCommand("tts", "speak", speakArgs(text = " \n\t"), null))
    assertNull(toCommand("tts", "speak", speakArgs(text = 5), null))
    assertNotNull(toCommand("tts", "speak", speakArgs(text = "x".repeat(TTS_TEXT_MAX)), null))
    assertNull(toCommand("tts", "speak", speakArgs(text = "x".repeat(TTS_TEXT_MAX + 1)), null))
  }

  @Test
  fun theOnlineMarkIsAbsentOrTrue() {
    val plain = toCommand("tts", "speak", speakArgs(voice = "v"), null) as BridgeCommand.TtsSpeak
    assertEquals(false, plain.online)
    val online = toCommand("tts", "speak", speakArgs(voice = "v") + true, null) as BridgeCommand.TtsSpeak
    assertEquals(true, online.online)
    assertNull(toCommand("tts", "speak", speakArgs(voice = "v") + false, null))
    assertNull(toCommand("tts", "speak", speakArgs(voice = "v") + "true", null))
    assertNull(toCommand("tts", "speak", speakArgs(voice = "v") + true + true, null))
  }

  @Test
  fun rateAndPitchAreFiniteAndClamped() {
    val low = toCommand("tts", "speak", speakArgs(rate = 0.01, pitch = -3), null) as BridgeCommand.TtsSpeak
    assertEquals(0.25, low.rate!!, 0.0)
    assertEquals(0.25, low.pitch!!, 0.0)
    val high = toCommand("tts", "speak", speakArgs(rate = 99, pitch = 4.5), null) as BridgeCommand.TtsSpeak
    assertEquals(4.0, high.rate!!, 0.0)
    assertEquals(4.0, high.pitch!!, 0.0)
    assertNull(toCommand("tts", "speak", speakArgs(rate = Double.NaN), null))
    assertNull(toCommand("tts", "speak", speakArgs(pitch = Double.POSITIVE_INFINITY), null))
    assertNull(toCommand("tts", "speak", speakArgs(rate = "1"), null))
    assertNull(toCommand("tts", "speak", speakArgs(rate = true), null))
  }

  @Test
  fun voiceAndLocaleAreNullOrBoundedNonEmptyText() {
    assertNull(toCommand("tts", "speak", speakArgs(voice = ""), null))
    assertNull(toCommand("tts", "speak", speakArgs(voice = "v".repeat(257)), null))
    assertNull(toCommand("tts", "speak", speakArgs(voice = 3), null))
    assertNull(toCommand("tts", "speak", speakArgs(locale = "l".repeat(65)), null))
    assertNotNull(toCommand("tts", "speak", speakArgs(voice = "v".repeat(256), locale = "l".repeat(64)), null))
  }

  @Test
  fun aRequestNeedsAnIntegerIdAndExactlyThePageArgument() {
    for (method in listOf("init", "voices", "openSettings")) {
      assertNotNull(method, toCommand("tts", method, listOf(ttsPage), 1))
      assertNull(method, toCommand("tts", method, listOf(ttsPage), null))
      assertNull(method, toCommand("tts", method, listOf(ttsPage), "1"))
      assertNull(method, toCommand("tts", method, listOf(ttsPage, 1), 1))
      assertNull(method, toCommand("tts", method, emptyList(), 1))
    }
    assertNull(toCommand("tts", "speak", listOf(ttsPage, ttsUtterance, "hi"), null))
  }
}
