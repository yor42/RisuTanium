package io.github.yor42.risutanium

// The channel half of the battery setting: whether Android leaves the app out of battery
// optimization, and the way to the app's page in the system settings. Nothing here throws.
class BatteryBridge(
  private val readExempt: () -> Boolean?,
  private val openAppSettings: () -> Unit,
  private val log: (String) -> Unit
) {
  fun run(command: BridgeCommand.BatteryCommand, deliver: (String) -> Unit) {
    when (command) {
      is BridgeCommand.BatteryState -> deliver(encodeBatteryState(command.id, exemptOrNull()))
      is BridgeCommand.BatteryOpenSettings -> try {
        openAppSettings()
      } catch (error: Exception) {
        log("app settings not opened: ${error.javaClass.name}")
      }
    }
  }

  private fun exemptOrNull(): Boolean? = try {
    readExempt()
  } catch (error: Exception) {
    log("battery state unreadable: ${error.javaClass.name}")
    null
  }
}

// An unreadable state answers ok false, so the page never takes it for "not exempt".
fun encodeBatteryState(id: Int, exempt: Boolean?): String {
  val head = "{\"id\":$id,\"method\":\"battery.state\""
  return if (exempt == null) "$head,\"ok\":false}" else "$head,\"ok\":true,\"exempt\":$exempt}"
}
