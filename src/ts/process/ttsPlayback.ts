import { beginInFlight } from './inFlightWork'

export interface Clip {
    context: AudioContext
    node: AudioBufferSourceNode | null
    gainNode: GainNode | null
    /** Ends the in-flight token of a playing clip; set by `startClip`, called once by `releaseClip`. */
    endInFlight: (() => void) | null
    /** A clip owns its context unless it plays through a shared output, which outlives it. */
    ownsContext: boolean
    /** Called once when the clip is released, whatever released it. */
    onRelease: (() => void) | null
}

/** One AudioContext shared by the clips of a player session; closed once, by `releaseSharedOutput` or a cancel. */
export interface SharedOutput {
    context: AudioContext
}

// A clip that never reports `onended` is released from the in-flight registry
// this long after its audio should have finished.
const CLIP_MAX_AGE_SLACK_MS = 10_000

// Every clip whose AudioContext is open. A clip is registered before its audio
// is decoded and released when it ends or is stopped, so a Stop reaches clips
// that have not started yet and every audio context is closed exactly once.
const clips = new Set<Clip>()
const sharedOutputs = new Set<SharedOutput>()
let controller = new AbortController()

/** The cancellation signal of the current playback era; `cancelTTSPlayback` aborts it and starts a new one. */
export function currentTTSSignal(): AbortSignal {
    return controller.signal
}

export function beginClip(context: AudioContext): Clip {
    const clip: Clip = { context, node: null, gainNode: null, endInFlight: null, ownsContext: true, onRelease: null }
    clips.add(clip)
    return clip
}

function closeContext(context: AudioContext): void {
    try {
        const closing = context.close()
        if (closing && typeof closing.catch === 'function') {
            closing.catch(() => {})
        }
    } catch {
        // closing an already-closed context is harmless
    }
}

export function beginSharedOutput(context: AudioContext): SharedOutput {
    const output: SharedOutput = { context }
    sharedOutputs.add(output)
    return output
}

/** Closes the shared context once; a second call, or a call after a cancel, does nothing. */
export function releaseSharedOutput(output: SharedOutput): void {
    if (!sharedOutputs.delete(output)) return
    closeContext(output.context)
}

/** A clip that plays through `output` and leaves its context open; null once the output is released. */
export function beginOutputClip(output: SharedOutput, onRelease: () => void): Clip | null {
    if (!sharedOutputs.has(output)) return null
    const clip: Clip = { context: output.context, node: null, gainNode: null, endInFlight: null, ownsContext: false, onRelease }
    clips.add(clip)
    return clip
}

export function releaseClip(clip: Clip): void {
    if (!clips.delete(clip)) return
    clip.endInFlight?.()
    clip.endInFlight = null
    if (clip.ownsContext) {
        closeContext(clip.context)
    } else {
        for (const node of [clip.node, clip.gainNode]) {
            try {
                node?.disconnect()
            } catch {
                // a node that is already disconnected needs nothing more
            }
        }
    }
    const onRelease = clip.onRelease
    clip.onRelease = null
    try {
        onRelease?.()
    } catch {
        // a failing release callback must not stop the release of the other clips
    }
}

/** Stops a started clip's node, then releases the clip. */
export function stopClip(clip: Clip): void {
    if (clip.node) {
        try {
            clip.node.stop()
        } catch {
            // a node that never started cannot be stopped
        }
    }
    releaseClip(clip)
}

/**
 * Starts the decoded buffer unless the clip was cancelled. Returns whether
 * audio started. A cancelled or stopped clip is released.
 */
export function startClip(clip: Clip, buffer: AudioBuffer, signal: AbortSignal, gain?: number): boolean {
    if (signal.aborted || !clips.has(clip)) {
        releaseClip(clip)
        return false
    }
    const node = clip.context.createBufferSource()
    node.buffer = buffer
    if (gain === undefined) {
        node.connect(clip.context.destination)
    } else {
        const gainNode = clip.context.createGain()
        gainNode.gain.value = gain
        clip.gainNode = gainNode
        node.connect(gainNode)
        gainNode.connect(clip.context.destination)
    }
    node.onended = () => releaseClip(clip)
    clip.node = node
    const durationMs = Number.isFinite(buffer.duration) ? buffer.duration * 1000 : 0
    clip.endInFlight = beginInFlight('tts', { maxAgeMs: durationMs + CLIP_MAX_AGE_SLACK_MS })
    node.start()
    return true
}

/**
 * Whether the sound of a started clip can be heard: true while its context is `running`, so a context that leaves it is not
 * heard and one that comes back is. `report` is called at once and then at each change, until the returned function runs.
 */
export function watchAudible(context: AudioContext, report: (audible: boolean) => void): () => void {
    let last: boolean | null = null
    const read = (): void => {
        const audible = context.state === 'running'
        if (audible === last) return
        last = audible
        report(audible)
    }
    if (typeof context.addEventListener === 'function') context.addEventListener('statechange', read)
    read()
    return () => {
        if (typeof context.removeEventListener === 'function') context.removeEventListener('statechange', read)
    }
}

export async function playEncodedAudio(audio: ArrayBuffer, signal: AbortSignal, gain?: number): Promise<void> {
    if (signal.aborted) return
    const clip = beginClip(new AudioContext())
    try {
        const decoded = await clip.context.decodeAudioData(audio)
        startClip(clip, decoded, signal, gain)
    } catch (error) {
        releaseClip(clip)
        throw error
    }
}

/** Aborts the current playback era, stops every clip and closes its context. */
export function cancelTTSPlayback(): void {
    const old = controller
    controller = new AbortController()
    old.abort()
    for (const clip of [...clips]) stopClip(clip)
    for (const output of [...sharedOutputs]) releaseSharedOutput(output)
}
