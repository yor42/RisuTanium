import { SettingsMenuIndex, settingsOpen } from '../../ts/stores.svelte'

/** The Settings page of reminders, by its menu index. */
const REMINDERS_SETTINGS_INDEX = 21

/** Opens Settings > Reminders over whatever is on screen. */
export function openRemindersSettings(): void {
    SettingsMenuIndex.set(REMINDERS_SETTINGS_INDEX)
    settingsOpen.set(true)
}
