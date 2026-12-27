/**
 * The switch that allows the online voices of the phone's speech engine, whose maker receives the text they read. It is one
 * `localStorage` value of this device, never part of the voice file, the database or a backup, so only a person here can turn it
 * on. Absent, unreadable or another value means off; where it cannot be stored it holds for the life of the page. Node-safe at
 * load: storage is looked up only inside a call.
 */
import { onlineVoicesOffered } from '../../../android/ttsBridge'

export const ONLINE_VOICES_KEY = 'risutanium.speech.onlineVoices'

const ON = '1'

/** The choice storage refused, which wins over the stored one. */
let held: boolean | null = null

export function onlineVoicesAllowed(): boolean {
    if (held !== null) return held
    try {
        return globalThis.localStorage?.getItem(ONLINE_VOICES_KEY) === ON
    } catch {
        return false
    }
}

/** The switch as the device-speech adapter needs it. Where the phone's own engine does not speak, storage is not read and the answer is no. */
export function onlineVoicesActive(): boolean {
    return onlineVoicesOffered() && onlineVoicesAllowed()
}

export function setOnlineVoicesAllowed(allowed: boolean): void {
    held = null
    try {
        if (allowed) globalThis.localStorage.setItem(ONLINE_VOICES_KEY, ON)
        else globalThis.localStorage.removeItem(ONLINE_VOICES_KEY)
    } catch {
        held = allowed
    }
}
