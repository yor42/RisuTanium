package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Test

class BatteryBridgeTest {
  private val answers = mutableListOf<String>()
  private val logged = mutableListOf<String>()
  private var opened = 0

  private fun bridge(exempt: () -> Boolean?, open: () -> Unit = { opened++ }) =
    BatteryBridge(exempt, open) { logged.add(it) }

  private fun ask(bridge: BatteryBridge, id: Int) = bridge.run(BridgeCommand.BatteryState(id)) { answers.add(it) }

  @Test
  fun theStateIsAnsweredWithTheRequestsIdAndTheReadValue() {
    ask(bridge({ true }), 4)
    ask(bridge({ false }), 5)
    assertEquals(
      listOf(
        "{\"id\":4,\"method\":\"battery.state\",\"ok\":true,\"exempt\":true}",
        "{\"id\":5,\"method\":\"battery.state\",\"ok\":true,\"exempt\":false}"
      ),
      answers
    )
  }

  @Test
  fun aStateThatCannotBeReadIsNeverAnsweredAsNotExempt() {
    ask(bridge({ null }), 6)
    ask(bridge({ throw SecurityException("no") }), 7)
    assertEquals(
      listOf(
        "{\"id\":6,\"method\":\"battery.state\",\"ok\":false}",
        "{\"id\":7,\"method\":\"battery.state\",\"ok\":false}"
      ),
      answers
    )
    assertEquals(1, logged.size)
  }

  @Test
  fun openingTheSettingsAnswersNothingAndAFailureIsContained() {
    bridge({ false }).run(BridgeCommand.BatteryOpenSettings) { answers.add(it) }
    bridge({ false }, { throw IllegalStateException("no screen") }).run(BridgeCommand.BatteryOpenSettings) { answers.add(it) }
    assertEquals(1, opened)
    assertEquals(emptyList<String>(), answers)
    assertEquals(1, logged.size)
  }
}
