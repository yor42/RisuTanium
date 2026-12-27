/**
 * The switch that lets ChroMemory and LoreBook+ run a local embedding model on a phone, where loading one freezes the page and
 * takes much memory. It is one `localStorage` value of this device, never part of the database, a preset or a backup, so only a
 * person here can turn it on. Absent, unreadable or another value means off; where it cannot be stored it holds for the session.
 */
import { isMobile } from 'src/ts/platform'

export const LOCAL_MODELS_ON_PHONE_KEY = 'risutanium.localEmbeddingOnPhone'

const ON = '1'

function readAllowed(): boolean {
    try {
        return localStorage.getItem(LOCAL_MODELS_ON_PHONE_KEY) === ON
    } catch {
        return false
    }
}

const state = $state({ allowed: readAllowed() })

/** Whether the user allows local embedding models on this phone. Reactive. */
export function localModelsOnPhoneAllowed(): boolean {
    return state.allowed
}

/** True on a phone whose user has not allowed local embedding models; false on every other device. Reactive. */
export function localModelsBlocked(): boolean {
    return isMobile && !state.allowed
}

export function setLocalModelsOnPhoneAllowed(allowed: boolean): void {
    state.allowed = allowed
    try {
        if (allowed) localStorage.setItem(LOCAL_MODELS_ON_PHONE_KEY, ON)
        else localStorage.removeItem(LOCAL_MODELS_ON_PHONE_KEY)
    } catch {
        // The choice holds for this session only.
    }
}

/** Re-reads the stored switch; tests call it after changing storage behind the module's back. */
export function reloadLocalModelsOnPhone(): void {
    state.allowed = readAllowed()
}
