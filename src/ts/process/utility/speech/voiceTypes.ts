/**
 * The shared types and constants of the voice profiles and the exact assistant bindings. This file has no runtime import, so
 * the adapters, the segmenter and the playback code can import it from plain Node.
 *
 * The device-local file `consent/voice-profiles.json` (never the database, a `.bin` or a `.rtb`) holds:
 * `{v:1, defaultProfileId?, connections:{id:{adapter, ...}}, profiles:{id:{connectionId, ...}}, bindings:{assistantId:{...}}}`.
 * Every level is open: a member this build does not know is kept as stored. Adapter-specific options live only in the opaque
 * `settings` member; a secret never lives in the file, `credentialRef` names one kept elsewhere.
 */

export const VOICE_STORE_KEY = 'consent/voice-profiles.json'
export const VOICE_FORMAT_VERSION = 1

/** Opaque to this layer: the adapter registry (a later ticket) owns the meaning of an id. */
export type VoiceAdapterId = string

export type VoiceJson = null | boolean | number | string | VoiceJson[] | { [key: string]: VoiceJson }

export interface VoiceConnection {
    adapter: VoiceAdapterId
    label?: string
    /** Names a secret kept elsewhere; never the secret itself. */
    credentialRef?: string
    settings?: VoiceJson
    [extra: string]: unknown
}

export interface VoiceProfile {
    connectionId: string
    voice?: string
    language?: string
    label?: string
    settings?: VoiceJson
    [extra: string]: unknown
}

/** `off` is a choice, `device-default` an explicit inherit, `profile` names `profileId`; anything else reads as missing. */
export type VoiceSelection = 'off' | 'device-default' | 'profile'

/** Ordered: a lower level never reads more than a higher one. */
export type VoiceLevel = 'off' | 'manual' | 'after-reply' | 'streaming'
export const VOICE_LEVELS: readonly VoiceLevel[] = ['off', 'manual', 'after-reply', 'streaming']

export type VoiceContent = 'conversation' | 'headings-lists' | 'selection'
export const VOICE_CONTENTS: readonly VoiceContent[] = ['conversation', 'headings-lists', 'selection']

export interface VoiceBinding {
    selection?: VoiceSelection
    profileId?: string
    mode: VoiceLevel
    quickChat: VoiceLevel
    content: VoiceContent
    /** A speaking style: a preset id of `voiceStyles` or `custom`. Another value reads as no style and is kept. */
    style?: string
    /** The user's own instruction, used while `style` is `custom`. */
    styleText?: string
    /** Only `false` turns the movement of the speaking mark off. */
    speakingMotion?: boolean
    [extra: string]: unknown
}

export type VoiceRaw = Record<string, unknown>

export interface VoiceDoc {
    v: 1
    defaultProfileId?: string
    connections: Record<string, unknown>
    profiles: Record<string, unknown>
    bindings: Record<string, unknown>
    [extra: string]: unknown
}

/** `persisted`: the last step wrote or found the file. `session-only`: edits are held in memory only. `unreadable-kept`: the file is kept untouched. */
export type VoiceStoreStatus = 'persisted' | 'session-only' | 'unreadable-kept'

export type VoiceSurface = 'hybrid' | 'quick-chat' | 'background'
export type VoiceTrigger = 'auto' | 'manual'

export type VoiceSilentReason =
    | 'no-assistant' | 'invalid-assistant-id' | 'stale-assistant'
    | 'unknown-assistant' | 'duplicate-assistant' | 'assistant-deleting'
    | 'background' | 'no-binding' | 'malformed-binding'
    | 'voice-off' | 'default-unset' | 'selection-missing'
    | 'profile-missing' | 'profile-malformed' | 'connection-missing' | 'connection-malformed'
    | 'reading-off' | 'surface-denied' | 'muted'

export type VoiceRepair = 'set-up' | 'repair' | 'none'

export interface VoiceAffected {
    assistantId: string
    via: 'profile' | 'device-default'
}

export interface VoiceRoute {
    assistantId: string
    profileId: string
    via: 'profile' | 'device-default'
    profile: VoiceProfile
    connection: VoiceConnection
    adapter: VoiceAdapterId
    effective: VoiceLevel
    content: VoiceContent
    /** The instruction of the binding's speaking style; absent without one. */
    style?: string
}

export type VoiceResolution =
    | ({ kind: 'speak' } & VoiceRoute)
    | { kind: 'silent', reason: VoiceSilentReason, repair: VoiceRepair }

export type VoiceEvent =
    | { type: 'profile-changed', profileId: string, affectedAssistants: VoiceAffected[] }
    | { type: 'profile-revoked', profileId: string, affectedAssistants: VoiceAffected[] }
    | { type: 'connection-changed', connectionId: string, profileIds: string[] }
    | { type: 'connection-revoked', connectionId: string, profileIds: string[], affectedAssistants: VoiceAffected[] }
    /** `motionOnly`: only `speakingMotion` changed, so no speech is affected. */
    | { type: 'binding-changed', assistantId: string, motionOnly?: true }
    | { type: 'assistant-deleting', assistantId: string }
    | { type: 'assistant-removed', assistantId: string }
    | { type: 'status-changed', status: VoiceStoreStatus }

/** How the lookup judges an assistant id; `duplicate` is an id repeated in the list, which the assistant reader marks unreadable. */
export type VoiceAssistantState = 'ok' | 'unknown' | 'duplicate' | 'deleting'

export interface AssistantLookup {
    find(id: string): VoiceAssistantState
}

/** The bounds of what a write may add; a stored file beyond them still reads and is kept. */
export const VOICE_LIMITS = {
    connections: 32,
    profiles: 64,
    bindings: 256,
    pending: 256,
    idUnits: 128,
    label: 80,
    voice: 200,
    language: 35,
    styleText: 500,
    credentialRef: 64,
    settingsBytes: 4096,
    fileBytes: 256 * 1024,
} as const
