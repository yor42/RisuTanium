/**
 * The voice picked in this browser for a shared device voice that this device lacks, keyed by the missing voice id. It is kept in
 * this browser's `localStorage` only, never in the voice file, the database or a backup. Text this build cannot read (not JSON,
 * another shape, a newer version) is kept byte for byte, counts as no choice and is never written over; where the choice cannot
 * be stored, it is held for the life of the page. Node-safe at load: storage is looked up only inside a call.
 */
import { VOICE_LIMITS } from './voiceTypes'

const STORAGE_KEY = 'risutanium.speech.browserVoices.v1'

export interface BrowserVoiceChoice {
    /** The voice id to speak with, or null for the device's default voice. */
    voice: string | null
}

/** Choices that could not be stored. They win over the stored text, which is older. */
const held = new Map<string, string | null>()

/** The stored document, unknown members and malformed entries included, so a write keeps them. */
interface Stored {
    [member: string]: unknown
    v: 1
    voices: unknown[]
}

interface Entry {
    [member: string]: unknown
    for: string
    use: string | null
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isEntry(value: unknown): value is Entry {
    return isObject(value) && typeof value.for === 'string' && (value.use === null || typeof value.use === 'string')
}

function isStored(value: unknown): value is Stored {
    return isObject(value) && value.v === 1 && Array.isArray(value.voices)
}

interface Read {
    storage: Storage
    /** Null when the stored text must not be written over. */
    stored: Stored | null
}

/** A fresh read of the stored text, so another tab's choice is seen; null without a storage that reads. */
function read(): Read | null {
    let storage: Storage
    let text: string | null
    try {
        storage = (globalThis as { localStorage?: Storage }).localStorage as Storage
        if (!storage) return null
        text = storage.getItem(STORAGE_KEY)
    } catch {
        return null
    }
    if (text === null) return { storage, stored: { v: 1, voices: [] } }
    try {
        const parsed: unknown = JSON.parse(text)
        return { storage, stored: isStored(parsed) ? parsed : null }
    } catch {
        return { storage, stored: null }
    }
}

/** The choice for a missing voice, or null when none was made. */
export function browserVoiceFor(sharedId: string): BrowserVoiceChoice | null {
    const unsaved = held.get(sharedId)
    if (unsaved !== undefined) return { voice: unsaved }
    const entries = read()?.stored?.voices ?? []
    const found = entries.filter(isEntry).reverse().find((entry) => entry.for === sharedId)
    return found === undefined ? null : { voice: found.use }
}

/** Whether the choice for a missing voice is only held for this page. */
export function browserVoiceUnsaved(sharedId: string): boolean {
    return held.has(sharedId)
}

/**
 * Records the choice for a missing voice (`null`: the device's default). The newest goes last and the oldest is dropped past
 * the limit of saved voices. False when it is only held for this page.
 */
export function chooseBrowserVoice(sharedId: string, voice: string | null): boolean {
    const found = read()
    if (found !== null && found.stored !== null) {
        const entries = found.stored.voices
        const previous = entries.filter(isEntry).reverse().find((entry) => entry.for === sharedId)
        const voices = entries.filter((entry) => !(isEntry(entry) && entry.for === sharedId))
        voices.push({ ...previous, for: sharedId, use: voice })
        try {
            found.storage.setItem(STORAGE_KEY, JSON.stringify({ ...found.stored, voices: voices.slice(-VOICE_LIMITS.profiles) }))
            held.delete(sharedId)
            return true
        } catch {
            // the storage refused the write
        }
    }
    held.set(sharedId, voice)
    return false
}
