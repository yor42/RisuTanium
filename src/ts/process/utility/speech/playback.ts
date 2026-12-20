/**
 * Plays a clip an adapter returned. It follows the clip's own playback era, the one captured when its
 * request began, never the era current at play time, so a Stop that came while the clip was held
 * keeps it silent. It uses the shared clip registry, so a later Stop also reaches a clip that is
 * decoding or playing. It runs no TTS hook: a clip from an approved connection is not rewritten.
 *
 * Success means audio started. A clip silenced before it started is a failure, not a success.
 */
import { linkedAbort } from '../../abortRace'
import { beginClip, releaseClip, startClip } from '../../ttsPlayback'
import { failure } from './clipPolicy'
import type { SpeechClipOutput, SpeechFailure, SpeechPlayResult } from './types'

export async function playSpeechClip(clip: SpeechClipOutput, signal?: AbortSignal): Promise<SpeechPlayResult> {
    const linked = linkedAbort(clip.era, signal)
    const silenced = (): SpeechFailure => (signal?.aborted ? failure('aborted') : failure('stopped'))
    try {
        if (linked.signal.aborted) return { ok: false, failure: silenced() }
        if (typeof AudioContext === 'undefined') return { ok: false, failure: failure('unavailable') }
        let context: AudioContext
        try {
            context = new AudioContext()
        } catch {
            return { ok: false, failure: failure('unavailable') }
        }
        const playing = beginClip(context)
        try {
            // decodeAudioData detaches its input; a copy keeps the held clip replayable
            const decoded = await context.decodeAudioData(clip.bytes.slice(0))
            if (!startClip(playing, decoded, linked.signal)) return { ok: false, failure: silenced() }
            return { ok: true }
        } catch {
            releaseClip(playing)
            if (linked.signal.aborted) return { ok: false, failure: silenced() }
            return { ok: false, failure: failure('malformed') }
        }
    } finally {
        linked.dispose()
    }
}
