import type { VoiceEvent } from './voiceTypes'

/**
 * The synchronous event channel of the voice profiles. `emitVoiceEvent` calls a snapshot of the listeners taken at emit time,
 * so a listener that unsubscribes or subscribes during an event changes the next event only; a listener that throws is logged
 * and never stops the others or the caller.
 */

export type VoiceEventListener = (event: VoiceEvent) => void

let listeners: VoiceEventListener[] = []

export function subscribeVoiceEvents(listener: VoiceEventListener): () => void {
    listeners = [...listeners, listener]
    return () => {
        listeners = listeners.filter((held) => held !== listener)
    }
}

export function emitVoiceEvent(event: VoiceEvent): void {
    for (const listener of listeners) {
        try {
            listener(event)
        } catch (error) {
            console.error('Voice: A voice event listener failed:', error)
        }
    }
}

/** Forgets every listener between tests. */
export function resetVoiceEventsForTests(): void {
    listeners = []
}
