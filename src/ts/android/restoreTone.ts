/**
 * Keeps the inaudible keep-alive tone playing on Android while a backup restore copies files inside the page, so the
 * WebView treats the page as audible and keeps it writing while it is hidden or the screen is off. A restore whose files
 * the native job copies holds no tone, so it does not take the phone's audio focus. Holds are counted like `keepScreenOn`:
 * the tone starts with the first hold and pauses with the last release, and one element serves every restore of the page.
 * The tone only helps the restore run; a failure of any kind (autoplay refused, no audio support) is swallowed and never
 * reaches the caller, so the restore, its in-flight token and its screen hold are unaffected. The element's volume, muting
 * and source are never touched: the exemption depends on the level baked into the waveform, played at full volume. An OS
 * pause is not answered with a new `play()`, because that would take audio focus back from whatever the user started.
 * Off Android every call is a no-op.
 */
import { createKeepAliveAudio } from '../keepAliveAudio'
import { isAndroidTransport } from '../storage/tauriByteTransport'

let holds = 0
let audio: HTMLAudioElement | null = null
let lifecycleBound = false

function pauseTone(): void {
    try {
        audio?.pause()
    } catch (error) {
        console.warn('Restore tone did not pause', error)
    }
}

function releaseAll(): void {
    if (holds > 0) {
        pauseTone()
    }
    holds = 0
}

function onPlayRejected(error: unknown): void {
    // Our own pause() can abort a play() that has not settled yet; that is the normal end of a short hold.
    if (typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError') {
        return
    }
    console.warn('Restore tone did not start', error)
}

function startTone(): void {
    try {
        audio ??= createKeepAliveAudio()
        const started = audio.play()
        if (started && typeof started.catch === 'function') {
            started.catch(onPlayRejected)
        }
    } catch (error) {
        console.warn('Restore tone did not start', error)
    }
}

function isAndroid(): boolean {
    try {
        return isAndroidTransport()
    } catch {
        return false
    }
}

/** Takes one hold; the returned function gives it back, and only its first call counts. Never throws. */
export function holdRestoreTone(): () => void {
    if (!isAndroid()) {
        return () => { }
    }
    if (!lifecycleBound && typeof window !== 'undefined') {
        lifecycleBound = true
        window.addEventListener('pagehide', releaseAll)
    }
    holds += 1
    if (holds === 1) {
        startTone()
    }
    let released = false
    return () => {
        if (released) {
            return
        }
        released = true
        // A page-end release already zeroed the count; a late release must not take it below zero or pause again.
        if (holds === 0) {
            return
        }
        holds -= 1
        if (holds === 0) {
            pauseTone()
        }
    }
}

/** Test seam: forgets all holds and the element without pausing anything. */
export function resetRestoreToneForTest(): void {
    holds = 0
    audio = null
}
