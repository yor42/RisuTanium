/**
 * The pure view model of the voice UI. It reads a snapshot of the voice file and returns what a component shows, as data and
 * copy key names (never the strings), so every state is testable without a window. Total: a hostile file reads as an
 * empty, repairable state.
 */
import { adapterFeatures, DEVICE_SPEECH_ADAPTER, profileRate, readServerSettings, SPEECH_SERVER_ADAPTER, type SpeechServerSettings } from './voiceAdapters'
import { styleChoiceOf, type VoiceStyle } from './voiceStyles'
import { affectedAssistants, affectedProfiles, type VoiceSnapshot } from './voiceResolve'
import { defaultProfileOf, entryOf, isPlain, levelRank, mapOf, readBinding, readConnection, readProfile } from './voiceDoc'
import type {
    VoiceAffected, VoiceConnection, VoiceLevel, VoiceProfile, VoiceRepair, VoiceSilentReason, VoiceStoreStatus,
} from './voiceTypes'
import type { SpeechFailure, SpeechFailureKind, VoiceChoice } from './types'

export type UnusableReason = 'unknown-adapter' | 'needs-key' | 'settings' | 'endpoint'

export type SilentKey = 'silentSetUp' | 'silentRepair' | 'silentOff' | 'silentReadingOff' | 'silentQuickChatOff' | 'silentAssistant'
export type ActionKey = 'setUpVoice' | 'fixVoice'
export type FailureKey =
    | 'failDevice' | 'failPlayback' | 'failVoiceMissing' | 'failServer' | 'failPrivate' | 'failUnplayable' | 'failGeneric'
    | 'failNoDeviceSpeech' | 'failLanguageData' | 'failServerPrivate' | 'failServerUnreachable' | 'failBrowserRoute' | 'failRedirect'
    | 'failVoiceNotHere'
export type UnusableKey = 'unknownKind' | 'needsKey' | 'invalidAddress' | 'silentRepair'

const SILENT: Record<VoiceSilentReason, SilentKey> = {
    'no-binding': 'silentSetUp',
    'default-unset': 'silentSetUp',
    'selection-missing': 'silentSetUp',
    'malformed-binding': 'silentRepair',
    'profile-missing': 'silentRepair',
    'profile-malformed': 'silentRepair',
    'connection-missing': 'silentRepair',
    'connection-malformed': 'silentRepair',
    'voice-off': 'silentOff',
    'reading-off': 'silentReadingOff',
    'surface-denied': 'silentQuickChatOff',
    'muted': 'silentReadingOff',
    'background': 'silentReadingOff',
    'no-assistant': 'silentAssistant',
    'invalid-assistant-id': 'silentAssistant',
    'stale-assistant': 'silentAssistant',
    'unknown-assistant': 'silentAssistant',
    'duplicate-assistant': 'silentAssistant',
    'assistant-deleting': 'silentAssistant',
}

/** Why a reply cannot be read aloud right now, and the one action that names the next step (null: nothing to fix). */
export function silentCopy(reason: VoiceSilentReason, repair: VoiceRepair): { key: SilentKey, action: 'set-up' | 'repair' | null } {
    return { key: SILENT[reason], action: repair === 'none' ? null : repair }
}

export function actionLabel(action: 'set-up' | 'repair'): ActionKey {
    return action === 'set-up' ? 'setUpVoice' : 'fixVoice'
}

const UNUSABLE: Record<UnusableReason, UnusableKey> = {
    'unknown-adapter': 'unknownKind',
    'needs-key': 'needsKey',
    'endpoint': 'invalidAddress',
    'settings': 'silentRepair',
}

export function unusableCopy(reason: UnusableReason): { key: UnusableKey, action: 'repair' } {
    return { key: UNUSABLE[reason], action: 'repair' }
}

const FAILURE: Record<SpeechFailureKind, FailureKey> = {
    'aborted': 'failGeneric',
    'stopped': 'failGeneric',
    'timeout': 'failServer',
    'unauthorized': 'failServer',
    'rejected': 'failServer',
    'not-found': 'failServer',
    'rate-limited': 'failServer',
    'server': 'failServer',
    'http': 'failServer',
    'wrong-content-type': 'failServer',
    'oversized': 'failServer',
    'malformed': 'failUnplayable',
    'redirect-refused': 'failRedirect',
    'blocked-private': 'failPrivate',
    'server-blocked-private': 'failServerPrivate',
    'server-unreachable': 'failServerUnreachable',
    'browser-unreachable': 'failBrowserRoute',
    'insecure-transport': 'failGeneric',
    'network': 'failServer',
    'credential-unavailable': 'failServer',
    'invalid-input': 'failGeneric',
    'input-too-long': 'failGeneric',
    'unavailable': 'failPlayback',
    'voice-unavailable': 'failVoiceMissing',
    'voice-not-here': 'failVoiceNotHere',
    'synthesis-error': 'failDevice',
    'language-unavailable': 'failLanguageData',
    'engine-unavailable': 'failNoDeviceSpeech',
    // A hidden reading ends stopped and shows no notice; the key only keeps the table total.
    'hidden': 'failGeneric',
}

export function failureCopy(reason: SpeechFailure): FailureKey {
    return FAILURE[reason.kind] ?? 'failGeneric'
}

export interface DeviceVoiceGroup {
    /** The language code the voices share, or null for the voices that name none (listed last). */
    language: string | null
    voices: VoiceChoice[]
}

/** The device voices grouped by language: groups in code order, the voices of a group by name, those with no language last. */
export function deviceVoiceGroups(choices: readonly VoiceChoice[]): DeviceVoiceGroup[] {
    const byLanguage = new Map<string | null, VoiceChoice[]>()
    for (const choice of choices) {
        const language = choice.lang ? choice.lang : null
        const group = byLanguage.get(language)
        if (group) group.push(choice)
        else byLanguage.set(language, [choice])
    }
    const groups: DeviceVoiceGroup[] = []
    for (const [language, voices] of byLanguage) {
        groups.push({ language, voices: voices.slice().sort((a, b) => a.label.localeCompare(b.label)) })
    }
    return groups.sort((a, b) => {
        if (a.language === null || b.language === null) return a.language === b.language ? 0 : a.language === null ? 1 : -1
        return a.language.localeCompare(b.language)
    })
}

export interface StoreNotice {
    place: 'deviceOnly' | 'serverOnly'
    status: 'statusSessionOnly' | 'statusUnreadable' | null
}

/** Where the voices are kept (the device, or the server a hosted page uses) and any state that needs a line of its own. */
export function storeNotice(status: VoiceStoreStatus, hosted: boolean): StoreNotice {
    return {
        place: hosted ? 'serverOnly' : 'deviceOnly',
        status: status === 'session-only' ? 'statusSessionOnly' : status === 'unreadable-kept' ? 'statusUnreadable' : null,
    }
}

export type ConnectionKind = 'device' | 'server' | 'unknown'

export function connectionKindOf(connection: VoiceConnection): ConnectionKind {
    if (connection.adapter === DEVICE_SPEECH_ADAPTER) return 'device'
    if (connection.adapter === SPEECH_SERVER_ADAPTER) return 'server'
    return 'unknown'
}

export interface ProfileEntry {
    id: string
    label: string
    connectionId: string | null
    /** Null when the profile or its connection is missing or malformed. */
    kind: ConnectionKind | null
    voice: string | null
    language: string | null
    /** The assistants that use this profile, directly or as the device default. */
    usedBy: VoiceAffected[]
    isDefault: boolean
}

export interface ConnectionEntry {
    id: string
    label: string
    adapter: string | null
    kind: ConnectionKind | null
    /** The typed server settings; null for a device or unknown connection, or settings that do not read. */
    server: SpeechServerSettings | null
    /** An unknown kind is shown read-only and can only be removed. */
    readOnly: boolean
    /** Ids of the profiles that use this connection. */
    profileIds: string[]
}

export interface DialogView {
    defaultProfileId: string | null
    connections: ConnectionEntry[]
    profiles: ProfileEntry[]
}

function labelOf(value: { label?: unknown } | null, fallback: string): string {
    return value !== null && typeof value.label === 'string' && value.label !== '' ? value.label : fallback
}

export function dialogView(snapshot: VoiceSnapshot): DialogView {
    const raw = snapshot.raw
    const defaultProfileId = defaultProfileOf(raw)
    const storedConnections = mapOf(raw, 'connections')
    const storedProfiles = mapOf(raw, 'profiles')
    const connections: ConnectionEntry[] = Object.keys(storedConnections).map((id) => {
        const connection = readConnection(storedConnections[id])
        const kind = connection === null ? null : connectionKindOf(connection)
        return {
            id,
            label: labelOf(connection, id),
            adapter: connection === null ? null : connection.adapter,
            kind,
            server: connection !== null && kind === 'server' ? readServerSettings(connection.settings) : null,
            readOnly: kind !== 'device' && kind !== 'server',
            profileIds: affectedProfiles(id, snapshot),
        }
    })
    const profiles: ProfileEntry[] = Object.keys(storedProfiles).map((id) => {
        const profile = readProfile(storedProfiles[id])
        const connection = profile === null ? null : readConnection(entryOf(storedConnections, profile.connectionId))
        return {
            id,
            label: labelOf(profile, id),
            connectionId: profile === null ? null : profile.connectionId,
            kind: connection === null ? null : connectionKindOf(connection),
            voice: profile !== null && typeof profile.voice === 'string' && profile.voice !== '' ? profile.voice : null,
            language: profile !== null && typeof profile.language === 'string' && profile.language !== '' ? profile.language : null,
            usedBy: affectedAssistants(id, snapshot),
            isDefault: defaultProfileId === id,
        }
    })
    return { defaultProfileId, connections, profiles }
}

/** What the Read replies select shows: it offers every level. */
export type ReadRepliesChoice = VoiceLevel

export function readRepliesChoice(level: VoiceLevel): ReadRepliesChoice {
    return level
}

export type SelectionState = 'unset' | 'off' | 'device-default' | 'profile' | 'missing'

export interface SectionView {
    /** The stored selection; 'missing' is a selection that names nothing usable. */
    selection: SelectionState
    /** The profile this assistant reaches (directly or through the device default), or null. */
    profileId: string | null
    /** The profile that is reached but not readable (missing profile or connection). */
    broken: boolean
    readReplies: ReadRepliesChoice
    quickChat: VoiceLevel
    /** Quick Chat is set higher than Read replies, so it reads no more than Read replies allows. */
    quickChatAboveReplies: boolean
    showLanguage: boolean
    language: string | null
    showRate: boolean
    rate: number | null
    showStyle: boolean
    /** The chosen speaking style, or null for none. */
    style: VoiceStyle | null
    styleText: string
    /** A voice is chosen, so the movement of its speaking mark can be set. */
    showMotion: boolean
    speakingMotion: boolean
    /** The other assistants that reach the same profile; a change to it changes their voice too. */
    sharedWith: VoiceAffected[]
}

function profileOf(snapshot: VoiceSnapshot, profileId: string): { profile: VoiceProfile, connection: VoiceConnection } | null {
    const raw = snapshot.raw
    const profile = readProfile(entryOf(mapOf(raw, 'profiles'), profileId))
    if (profile === null) return null
    const connection = readConnection(entryOf(mapOf(raw, 'connections'), profile.connectionId))
    return connection === null ? null : { profile, connection }
}

/** Whether the speaking mark of an assistant moves: only a stored `false` turns it off. */
export function speakingMoves(snapshot: VoiceSnapshot, assistantId: string): boolean {
    const stored = entryOf(mapOf(snapshot.raw, 'bindings'), assistantId)
    return !(isPlain(stored) && stored.speakingMotion === false)
}

/** The Voice section of one assistant. The language control hides for a voice that has no locale feature (its stored language is kept). */
export function sectionView(snapshot: VoiceSnapshot, assistantId: string): SectionView {
    const raw = snapshot.raw
    const binding = readBinding(entryOf(mapOf(raw, 'bindings'), assistantId))
    const blank: SectionView = {
        selection: 'unset', profileId: null, broken: false, readReplies: 'off', quickChat: 'off', quickChatAboveReplies: false,
        showLanguage: false, language: null, showRate: false, rate: null, sharedWith: [],
        showStyle: false, style: null, styleText: '', showMotion: false, speakingMotion: true,
    }
    if (binding === null) return blank
    let selection: SelectionState
    let profileId: string | null = null
    if (binding.selection === 'off') {
        selection = 'off'
    } else if (binding.selection === 'device-default') {
        selection = 'device-default'
        profileId = defaultProfileOf(raw)
    } else if (binding.selection === 'profile' && typeof binding.profileId === 'string' && binding.profileId !== '') {
        selection = 'profile'
        profileId = binding.profileId
    } else {
        selection = 'missing'
    }
    const view: SectionView = { ...blank, selection, profileId, readReplies: readRepliesChoice(binding.mode),
        quickChat: binding.quickChat, quickChatAboveReplies: levelRank(binding.quickChat) > levelRank(binding.mode),
        style: styleChoiceOf(binding.style), styleText: typeof binding.styleText === 'string' ? binding.styleText : '',
        showMotion: profileId !== null, speakingMotion: binding.speakingMotion !== false }
    if (profileId === null) return view
    const found = profileOf(snapshot, profileId)
    if (found === null) return { ...view, broken: true }
    const features = adapterFeatures(found.connection.adapter)
    return {
        ...view,
        showLanguage: features.has('locale'),
        language: typeof found.profile.language === 'string' && found.profile.language !== '' ? found.profile.language : null,
        showRate: features.has('rate'),
        rate: profileRate(found.profile),
        showStyle: features.has('style'),
        sharedWith: affectedAssistants(profileId, snapshot).filter((entry) => entry.assistantId !== assistantId),
    }
}
