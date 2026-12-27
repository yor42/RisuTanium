import {
    defaultProfileOf, emptyVoiceDoc, entryOf, hasOwn, isPlain, isValidId, levelRank, mapOf, readBinding, readConnection, readProfile,
} from './voiceDoc'
import type {
    AssistantLookup, VoiceAffected, VoiceBinding, VoiceConnection, VoiceLevel, VoiceProfile, VoiceRaw, VoiceRepair, VoiceResolution,
    VoiceSilentReason, VoiceSurface, VoiceTrigger,
} from './voiceTypes'
import { VOICE_LEVELS } from './voiceTypes'
import { styleInstructions } from './voiceStyles'

/**
 * Which voice, if any, speaks for one assistant: a pure function of a snapshot of the voice file and an assistant lookup.
 *
 * The assistant is found by its exact id only. There is no input for a name, a preset or a workspace, so a rename, a preset
 * change or a workspace move cannot reassign a voice, and nothing substitutes for a missing part: an unset default, a missing
 * profile or a malformed binding is silent with its own reason. A duplicate id is strict here (it never selects a copy), unlike
 * `findAssistant`, which reads the first readable copy. The function is total: a hostile snapshot or lookup answers silent.
 */

export interface VoiceSnapshot {
    /** False until the store's first read finished; `raw` is then empty. */
    loaded: boolean
    raw: VoiceRaw
}

export interface ResolveInput {
    assistantId: string | null | undefined
    trigger: VoiceTrigger
    surface: VoiceSurface
    /** The assistant the caller captured when the speech began; a different `assistantId` is stale. */
    expectedAssistantId?: string
    muted?: boolean
    snapshot: VoiceSnapshot
    lookup: AssistantLookup
}

const NONE: VoiceRepair = 'none'
const REPAIR_OF: Partial<Record<VoiceSilentReason, VoiceRepair>> = {
    'no-binding': 'set-up',
    'default-unset': 'set-up',
    'selection-missing': 'set-up',
    'malformed-binding': 'repair',
    'profile-missing': 'repair',
    'profile-malformed': 'repair',
    'connection-missing': 'repair',
    'connection-malformed': 'repair',
}

function silent(reason: VoiceSilentReason): VoiceResolution {
    return { kind: 'silent', reason, repair: REPAIR_OF[reason] ?? NONE }
}

function rawOf(snapshot: VoiceSnapshot): VoiceRaw {
    const raw: unknown = isPlain(snapshot) ? snapshot.raw : undefined
    return isPlain(raw) ? raw : emptyVoiceDoc()
}

export type ProfileResolution =
    | { ok: true, profile: VoiceProfile, connection: VoiceConnection }
    | { ok: false, reason: 'profile-missing' | 'profile-malformed' | 'connection-missing' | 'connection-malformed' }

/** The profile and its connection, or the reason one of them is not usable; also the typed preview's check. */
export function resolveProfile(profileId: string, snapshot: VoiceSnapshot): ProfileResolution {
    const raw = rawOf(snapshot)
    const storedProfile = entryOf(mapOf(raw, 'profiles'), profileId)
    if (storedProfile === undefined) {
        return { ok: false, reason: 'profile-missing' }
    }
    const profile = readProfile(storedProfile)
    if (profile === null) {
        return { ok: false, reason: 'profile-malformed' }
    }
    const storedConnection = entryOf(mapOf(raw, 'connections'), profile.connectionId)
    if (storedConnection === undefined) {
        return { ok: false, reason: 'connection-missing' }
    }
    const connection = readConnection(storedConnection)
    if (connection === null) {
        return { ok: false, reason: 'connection-malformed' }
    }
    return { ok: true, profile, connection }
}

function lookupState(lookup: AssistantLookup, id: string): 'ok' | 'unknown' | 'duplicate' | 'deleting' {
    try {
        const state = lookup.find(id)
        return state === 'ok' || state === 'duplicate' || state === 'deleting' ? state : 'unknown'
    } catch {
        return 'unknown'
    }
}

function minLevel(a: VoiceLevel, b: VoiceLevel): VoiceLevel {
    return VOICE_LEVELS[Math.min(levelRank(a), levelRank(b))]
}

/** The surfaces a chat can be heard on. */
export type ReadingSurface = Exclude<VoiceSurface, 'background'>

/** The level a surface reads at: a surface only reduces what the binding allows, never raises it. */
export function effectiveLevel(binding: Pick<VoiceBinding, 'mode' | 'quickChat'>, surface: VoiceSurface): VoiceLevel {
    return minLevel(binding.mode, surface === 'quick-chat' ? binding.quickChat : 'streaming')
}

function resolveChecked(input: ResolveInput): VoiceResolution {
    const { assistantId } = input
    if (assistantId === null || assistantId === undefined) {
        return silent('no-assistant')
    }
    if (!isValidId(assistantId)) {
        return silent('invalid-assistant-id')
    }
    if (input.expectedAssistantId !== undefined && input.expectedAssistantId !== assistantId) {
        return silent('stale-assistant')
    }
    const state = lookupState(input.lookup, assistantId)
    if (state === 'unknown') {
        return silent('unknown-assistant')
    }
    if (state === 'duplicate') {
        return silent('duplicate-assistant')
    }
    if (state === 'deleting') {
        return silent('assistant-deleting')
    }
    if (input.surface === 'background') {
        return silent('background')
    }
    const raw = rawOf(input.snapshot)
    const stored = entryOf(mapOf(raw, 'bindings'), assistantId)
    if (stored === undefined) {
        return silent('no-binding')
    }
    const binding = readBinding(stored)
    if (binding === null) {
        return silent('malformed-binding')
    }
    let profileId: string
    let via: 'profile' | 'device-default'
    if (binding.selection === 'off') {
        return silent('voice-off')
    } else if (binding.selection === 'device-default') {
        const fallback = defaultProfileOf(raw)
        if (fallback === null) {
            return silent('default-unset')
        }
        profileId = fallback
        via = 'device-default'
    } else if (binding.selection === 'profile' && typeof binding.profileId === 'string' && binding.profileId !== '') {
        profileId = binding.profileId
        via = 'profile'
    } else {
        return silent('selection-missing')
    }
    const resolved = resolveProfile(profileId, input.snapshot)
    if (resolved.ok === false) {
        return silent(resolved.reason)
    }
    const effective = effectiveLevel(binding, input.surface)
    if (input.trigger === 'manual') {
        if (levelRank(effective) < levelRank('manual')) {
            return silent(levelRank(binding.mode) >= levelRank('manual') ? 'surface-denied' : 'reading-off')
        }
    } else {
        if (levelRank(effective) < levelRank('after-reply')) {
            return silent(levelRank(binding.mode) >= levelRank('after-reply') ? 'surface-denied' : 'reading-off')
        }
        if (input.muted === true) {
            return silent('muted')
        }
    }
    const style = styleInstructions(binding)
    return {
        kind: 'speak',
        assistantId,
        profileId,
        via,
        profile: resolved.profile,
        connection: resolved.connection,
        adapter: resolved.connection.adapter,
        effective,
        content: binding.content,
        ...(style === null ? {} : { style }),
    }
}

export function resolveVoice(input: ResolveInput): VoiceResolution {
    try {
        return resolveChecked(input)
    } catch {
        return silent('malformed-binding')
    }
}

/** The assistants whose voice is this profile, directly or as the device default, in stored order. */
export function affectedAssistants(profileId: string, snapshot: VoiceSnapshot): VoiceAffected[] {
    const raw = rawOf(snapshot)
    const bindings = mapOf(raw, 'bindings')
    const fallback = defaultProfileOf(raw)
    const out: VoiceAffected[] = []
    for (const assistantId of Object.keys(bindings)) {
        const binding = bindings[assistantId]
        if (!isPlain(binding)) {
            continue
        }
        if (binding.selection === 'profile' && binding.profileId === profileId) {
            out.push({ assistantId, via: 'profile' })
        } else if (binding.selection === 'device-default' && fallback === profileId) {
            out.push({ assistantId, via: 'device-default' })
        }
    }
    return out
}

/** The ids of the profiles that use this connection, in stored order. */
export function affectedProfiles(connectionId: string, snapshot: VoiceSnapshot): string[] {
    const profiles = mapOf(rawOf(snapshot), 'profiles')
    return Object.keys(profiles).filter((id) => {
        const profile = profiles[id]
        return isPlain(profile) && hasOwn(profile, 'connectionId') && profile.connectionId === connectionId
    })
}
