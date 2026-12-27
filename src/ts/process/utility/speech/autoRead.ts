/**
 * Automatic reading of one reply, finished or still being written: the pure orchestration between the voice file, the adapter registry, the segmenter
 * and the ordered player. It decides whether the reply is read at all, builds one request per spoken sentence (never a request
 * with the whole reply) and hands back a starter for the player session; the caller owns the session, the bar and the notice.
 *
 * Fail closed: nothing is spoken unless the assistant's binding opted in to After reply (early speech: to Streaming) for the surface that reads, and no other voice is substituted. A
 * result that carries `notify` or a notifying kind is only reached after the opt-in is known; before that, a throw rejects and the
 * caller stays silent. The player and the segmenter are imported statically here, and this module is loaded lazily by its caller,
 * so the eager graph carries none of them. Node-safe at load.
 */
import { buildVoiceAdapter, requestOptions, type BuildEnv, type BuildSeams, type BuiltVoice } from './voiceAdapters'
import { emptyVoiceDoc, entryOf, isPlain, levelRank, mapOf, readBinding } from './voiceDoc'
import { openSpeechSession, startSpeechSession, type OpenSpeechSession, type SpeechSession, type SpeechSessionOptions } from './player'
import type { ReadAloudLimit } from './readAloudText'
import type { ReadingSource, UnusableVoice } from './readAloud'
import { prepareSpeechPayloads, segmentSpeech, type SpeechLimit } from './segmenter'
import { effectiveLevel, resolveVoice, type ReadingSurface, type VoiceSnapshot } from './voiceResolve'
import type { AssistantLookup, VoiceLevel, VoiceRepair, VoiceSilentReason } from './voiceTypes'
import type { SpeechAdapter, SpeechFailure, SpeechRequest } from './types'

export interface AutoReadInput {
    assistantId: string
    /** Where the chat shows; its level decides whether the reply is read. */
    surface: ReadingSurface
    /** The final reply text, copied when the reply finished. */
    text: string
    /** Whether the reply is still the one the page shows; asked again after every awaited step. */
    isCurrent: () => boolean
}

export interface AutoReadEnv extends BuildEnv {
    /** A fresh read of the voice file; a failure leaves the held copy. */
    refresh: () => Promise<unknown>
    snapshot: () => VoiceSnapshot
    lookup: AssistantLookup
    seams?: BuildSeams
    /** Replaces the adapter registry's build; for tests that need capabilities no stored adapter has. */
    build?: (...args: Parameters<typeof buildVoiceAdapter>) => BuiltVoice
}

export type AutoReadResult =
    | { kind: 'ready', items: SpeechRequest[], source: ReadingSource, start: (options?: SpeechSessionOptions) => SpeechSession }
    /** Not opted in, or content other than the conversation: nothing is read and nothing is said. */
    | { kind: 'off' }
    | { kind: 'silent', reason: VoiceSilentReason, repair: VoiceRepair, notify: boolean }
    | { kind: 'unusable', reason: UnusableVoice, failure?: SpeechFailure }
    | { kind: 'unavailable' }
    /** Nothing speakable in the reply. */
    | { kind: 'empty' }
    /** The reply is no longer the one the page shows. */
    | { kind: 'dropped' }
    /** An unexpected throw after the opt-in was known. */
    | { kind: 'error' }

export type EarlyReadInput = Pick<AutoReadInput, 'assistantId' | 'surface' | 'isCurrent'>

export type EarlyReadResult =
    | {
        kind: 'ready'
        source: ReadingSource
        /** The requests that speak one sentence. */
        requestsOf: (sentence: string) => SpeechRequest[]
        open: (items: readonly SpeechRequest[], options?: SpeechSessionOptions) => OpenSpeechSession
    }
    | Exclude<AutoReadResult, { kind: 'ready' | 'empty' }>

/** A voice that is ready to speak for the assistant. */
interface PreparedVoice {
    kind: 'voice'
    adapter: SpeechAdapter
    source: ReadingSource
    requestsOf: (sentence: string) => SpeechRequest[]
}

// An opted-in assistant whose voice was removed or damaged hears about it; every other silent cause stays quiet.
const NOTIFYING: ReadonlySet<VoiceSilentReason> = new Set<VoiceSilentReason>([
    'default-unset', 'selection-missing', 'malformed-binding',
    'profile-missing', 'profile-malformed', 'connection-missing', 'connection-malformed',
])

/** The adapter's declared limit in the segmenter's units; a provider token is counted as one code point. */
function speechLimitOf(limit: ReadAloudLimit | undefined): SpeechLimit | undefined {
    if (limit === undefined) return undefined
    return { unit: limit.unit === 'utf8Bytes' ? 'utf8-bytes' : 'codepoints', max: limit.value }
}

async function refreshed(env: AutoReadEnv): Promise<void> {
    try {
        await env.refresh()
    } catch {
        // the held copy is used
    }
}

/** The steps both kinds of automatic reading share, up to a voice that can speak; `admits` is the opt-in of the caller's kind. */
async function prepareVoice(
    input: EarlyReadInput,
    env: AutoReadEnv,
    admits: (level: VoiceLevel) => boolean,
): Promise<PreparedVoice | Exclude<AutoReadResult, { kind: 'ready' | 'empty' }>> {
    await refreshed(env)
    if (!input.isCurrent()) return { kind: 'dropped' }
    const snapshot = env.snapshot()
    const raw = isPlain(snapshot.raw) ? snapshot.raw : emptyVoiceDoc()
    const binding = readBinding(entryOf(mapOf(raw, 'bindings'), input.assistantId))
    if (binding === null || !admits(effectiveLevel(binding, input.surface))) return { kind: 'off' }
    try {
        const resolution = resolveVoice({
            assistantId: input.assistantId,
            expectedAssistantId: input.assistantId,
            trigger: 'auto',
            surface: input.surface,
            snapshot,
            lookup: env.lookup,
        })
        if (resolution.kind === 'silent') {
            return { kind: 'silent', reason: resolution.reason, repair: resolution.repair, notify: NOTIFYING.has(resolution.reason) }
        }
        if (resolution.content !== 'conversation') return { kind: 'off' }
        const built = (env.build ?? buildVoiceAdapter)(resolution.profile, resolution.connection, env, env.seams)
        if (built.ok === false) {
            return built.failure === undefined ? { kind: 'unusable', reason: built.reason } : { kind: 'unusable', reason: built.reason, failure: built.failure }
        }
        if (built.caps.availability === 'unavailable') return { kind: 'unavailable' }
        const limit = speechLimitOf(built.caps.maxInput)
        const language = resolution.profile.language
        const locale = typeof language === 'string' && language !== '' ? language : undefined
        return {
            kind: 'voice',
            adapter: built.adapter,
            source: { assistantId: input.assistantId, profileId: resolution.profileId, connectionId: resolution.profile.connectionId },
            requestsOf: (sentence) => prepareSpeechPayloads(sentence, { limit, locale }).payloads
                .map((payload) => ({ text: payload, options: requestOptions(resolution.profile, built.caps, resolution.style) })),
        }
    } catch (error) {
        console.error('Automatic reading could not be prepared:', error)
        return { kind: 'error' }
    }
}

export async function prepareAutoReading(input: AutoReadInput, env: AutoReadEnv): Promise<AutoReadResult> {
    const voice = await prepareVoice(input, env, (level) => levelRank(level) >= levelRank('after-reply'))
    if (voice.kind !== 'voice') return voice
    try {
        const items = segmentSpeech(input.text).flatMap((segment) => voice.requestsOf(segment.text))
        if (items.length === 0) return { kind: 'empty' }
        if (!input.isCurrent()) return { kind: 'dropped' }
        const adapter = voice.adapter
        return {
            kind: 'ready',
            items,
            source: voice.source,
            start: (options) => startSpeechSession(adapter, items, options),
        }
    } catch (error) {
        console.error('Automatic reading could not be prepared:', error)
        return { kind: 'error' }
    }
}

/**
 * The voice for a reply that is still being written. Ready only for the Streaming level; every other result leaves the reply
 * to the reading after it finishes, and the caller shows nothing.
 */
export async function prepareEarlyReading(input: EarlyReadInput, env: AutoReadEnv): Promise<EarlyReadResult> {
    const voice = await prepareVoice(input, env, (level) => level === 'streaming')
    if (voice.kind !== 'voice') return voice
    try {
        if (!input.isCurrent()) return { kind: 'dropped' }
        const adapter = voice.adapter
        return {
            kind: 'ready',
            source: voice.source,
            requestsOf: voice.requestsOf,
            open: (items, options) => openSpeechSession(adapter, items, options),
        }
    } catch (error) {
        console.error('Early reading could not be prepared:', error)
        return { kind: 'error' }
    }
}
