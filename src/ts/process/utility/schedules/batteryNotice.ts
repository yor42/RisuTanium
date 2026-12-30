/**
 * The one question about the battery setting that holds reminders and scheduled runs back in the Android app. It is asked at
 * most once per device, only while the app is not exempt and one of the two is in use. The mark is device-local and written
 * before the question shows, so nothing that happens to the question can make it come again.
 */
import { get } from 'svelte/store'
import { language } from 'src/lang'
import { openBatterySettings, readBatteryExempt } from 'src/ts/android/batteryHost'
import { isAndroidPage } from 'src/ts/android/remindHost'

export const BATTERY_ASKED_KEY = 'risu-battery-asked'

/** A mark that cannot be read counts as set. */
function alreadyAsked(): boolean {
    try {
        return localStorage.getItem(BATTERY_ASKED_KEY) !== null
    } catch {
        return true
    }
}

/** True only when the mark reads back, so a question that could come again is never asked. */
function markAsked(): boolean {
    try {
        localStorage.setItem(BATTERY_ASKED_KEY, '1')
        return localStorage.getItem(BATTERY_ASKED_KEY) !== null
    } catch {
        return false
    }
}

/** Reminders are on with a coming one, or scheduled runs are on with one that is armed and not paused. */
async function inUse(): Promise<boolean> {
    const { listRemind } = await import('./remindCommands')
    const reminders = await listRemind()
    if (reminders.switchOn && reminders.entries.some((entry) => entry.derived.kind === 'upcoming')) {
        return true
    }
    const { listRuns } = await import('./runCommands')
    const runs = await listRuns()
    return runs.state.ok && runs.state.switchOn && runs.entries.some((entry) => entry.group === 'active')
}

let asking = false

/**
 * Asks when it is due, and opens the app settings on yes. Never rejects. Nothing is asked or marked while a dialog is open;
 * a later call asks then.
 */
export async function askAboutBattery(): Promise<void> {
    if (asking || !isAndroidPage() || alreadyAsked()) {
        return
    }
    asking = true
    try {
        if (await readBatteryExempt() !== false || !(await inUse())) {
            return
        }
        // The dialog modules are loaded here, so importing this module stays light for the components that call it.
        const [{ alertConfirm }, { alertIdle }] = await Promise.all([import('src/ts/alert'), import('src/ts/alertPrompts')])
        // No await from the dialog check to the question, so no dialog can open in between.
        if (!get(alertIdle) || !markAsked()) {
            return
        }
        if (await alertConfirm(language.reminders.batteryAsk)) {
            openBatterySettings()
        }
    } catch (error) {
        console.error('Battery notice: The question could not be asked:', error)
    } finally {
        asking = false
    }
}
