/**
 * Read aloud on one finished reply: the orchestration between the voice file, the adapter registry, the interim text and the
 * manual reader. No UI. It starts speech only when called (the caller is a deliberate click), re-checks that the reply's
 * conversation, assistant and mode are still current before and after the awaited work, and creates no chat, conversation,
 * memory item, run or turn. Node-safe at load.
 */
import { buildVoiceAdapter, requestOptions, type BuildEnv, type BuildSeams } from './voiceAdapters'
import { entryOf, mapOf, readBinding } from './voiceDoc'
import { limitText, projectReadAloudText } from './readAloudText'
import { styleInstructions } from './voiceStyles'
import {
    sameReadingContext, startManualReading, type ManualReading, type ReadingContext,
} from './manualReader'
import { resolveProfile, resolveVoice, type ReadingSurface, type VoiceSnapshot } from './voiceResolve'
import type { AssistantLookup, VoiceEvent, VoiceRepair, VoiceSilentReason } from './voiceTypes'
import type { SpeechFailure } from './types'

/** What a reading was built from; the events that revoke it are judged against this. */
export interface ReadingSource {
    assistantId: string | null
    profileId: string
    connectionId: string
}

export type UnusableVoice = 'unknown-adapter' | 'needs-key' | 'settings' | 'endpoint'

export type ReadAloudResult =
    | { kind: 'reading', reading: ManualReading, source: ReadingSource, cut: boolean, skipped: boolean }
    | { kind: 'silent', reason: VoiceSilentReason, repair: VoiceRepair }
    | { kind: 'unusable', reason: UnusableVoice, failure?: SpeechFailure }
    | { kind: 'unavailable' }
    | { kind: 'empty' }
    | { kind: 'dropped' }

export interface ReadAloudEnv extends BuildEnv {
    /** A fresh read of the voice file; a failure leaves the held copy. */
    refresh: () => Promise<unknown>
    snapshot: () => VoiceSnapshot
    lookup: AssistantLookup
    /** The conversation, assistant and mode the page shows now. */
    currentContext: () => ReadingContext
    seams?: BuildSeams
}

export interface ReadAloudInput {
    assistantId: string
    /** Where the button was tapped; its level decides whether it may read. */
    surface: ReadingSurface
    content: string
    context: ReadingContext
}

async function refreshed(env: ReadAloudEnv): Promise<void> {
    try {
        await env.refresh()
    } catch {
        // the held copy is used
    }
}

export async function readAloudTurn(input: ReadAloudInput, env: ReadAloudEnv): Promise<ReadAloudResult> {
    await refreshed(env)
    if (!sameReadingContext(input.context, env.currentContext())) return { kind: 'dropped' }
    const resolution = resolveVoice({
        assistantId: input.assistantId,
        expectedAssistantId: input.assistantId,
        trigger: 'manual',
        surface: input.surface,
        snapshot: env.snapshot(),
        lookup: env.lookup,
    })
    if (resolution.kind === 'silent') return { kind: 'silent', reason: resolution.reason, repair: resolution.repair }
    const built = buildVoiceAdapter(resolution.profile, resolution.connection, env, env.seams)
    if (built.ok === false) {
        return built.failure === undefined ? { kind: 'unusable', reason: built.reason } : { kind: 'unusable', reason: built.reason, failure: built.failure }
    }
    if (built.caps.availability === 'unavailable') return { kind: 'unavailable' }
    const projected = projectReadAloudText(input.content, built.caps.maxInput)
    if (projected.text === '') return { kind: 'empty' }
    if (!sameReadingContext(input.context, env.currentContext())) return { kind: 'dropped' }
    const reading = startManualReading(
        built.adapter,
        { text: projected.text, options: requestOptions(resolution.profile, built.caps, resolution.style) },
        input.context,
    )
    return {
        kind: 'reading',
        reading,
        source: { assistantId: input.assistantId, profileId: resolution.profileId, connectionId: resolution.profile.connectionId },
        cut: projected.cut,
        skipped: projected.skipped,
    }
}

export interface PreviewInput {
    profileId: string
    text: string
    assistantId?: string | null
}

export type PreviewResult =
    | { kind: 'reading', reading: ManualReading, source: ReadingSource, cut: boolean }
    | { kind: 'missing', reason: 'profile-missing' | 'profile-malformed' | 'connection-missing' | 'connection-malformed' }
    | { kind: 'unusable', reason: UnusableVoice, failure?: SpeechFailure }
    | { kind: 'unavailable' }
    | { kind: 'empty' }

/**
 * Speaks a typed test text through one profile. It ignores the assistant's Read replies level, so a voice can be tested while
 * reading is off, and it touches no conversation, memory, run or chat.
 */
export async function previewVoice(input: PreviewInput, env: ReadAloudEnv): Promise<PreviewResult> {
    await refreshed(env)
    const resolved = resolveProfile(input.profileId, env.snapshot())
    if (resolved.ok === false) return { kind: 'missing', reason: resolved.reason }
    const built = buildVoiceAdapter(resolved.profile, resolved.connection, env, env.seams)
    if (built.ok === false) {
        return built.failure === undefined ? { kind: 'unusable', reason: built.reason } : { kind: 'unusable', reason: built.reason, failure: built.failure }
    }
    if (built.caps.availability === 'unavailable') return { kind: 'unavailable' }
    const limited = limitText(input.text.trim(), built.caps.maxInput)
    if (limited.text === '') return { kind: 'empty' }
    const assistantId = input.assistantId ?? null
    // The test speaks as the assistant it is run for does: with that binding's speaking style.
    const binding = assistantId === null ? null : readBinding(entryOf(mapOf(env.snapshot().raw, 'bindings'), assistantId))
    const style = binding === null ? null : styleInstructions(binding)
    const reading = startManualReading(
        built.adapter,
        { text: limited.text, options: requestOptions(resolved.profile, built.caps, style ?? undefined) },
        { conversationId: null, assistantId, mode: 'preview' },
    )
    return {
        kind: 'reading',
        reading,
        source: { assistantId, profileId: input.profileId, connectionId: resolved.profile.connectionId },
        cut: limited.cut,
    }
}

/**
 * Whether a voice event ends a reading made from `source`: its profile or connection was changed or revoked, its assistant's
 * binding changed, or the assistant is being deleted. The speech must not go on with a route the user just edited away.
 */
export function readingShouldStop(event: VoiceEvent, source: ReadingSource): boolean {
    switch (event.type) {
        case 'profile-changed':
        case 'profile-revoked':
            return event.profileId === source.profileId
                || (source.assistantId !== null && event.affectedAssistants.some((entry) => entry.assistantId === source.assistantId))
        case 'connection-changed':
            return event.connectionId === source.connectionId || event.profileIds.includes(source.profileId)
        case 'connection-revoked':
            return event.connectionId === source.connectionId || event.profileIds.includes(source.profileId)
                || (source.assistantId !== null && event.affectedAssistants.some((entry) => entry.assistantId === source.assistantId))
        case 'binding-changed':
            return !event.motionOnly && source.assistantId !== null && event.assistantId === source.assistantId
        case 'assistant-deleting':
        case 'assistant-removed':
            return source.assistantId !== null && event.assistantId === source.assistantId
        case 'status-changed':
            return false
    }
}
