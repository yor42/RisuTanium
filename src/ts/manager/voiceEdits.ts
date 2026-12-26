/**
 * The edit rules of the Manager's voice UI that are not markup: which route switches ask first, what the confirm says, the
 * Save as copy sequence and the one guarded device-default change. Every function takes the lazily loaded voice API as an
 * argument, so this module imports only types and copy and a component can load it eagerly.
 */
import { language } from 'src/lang'
import { assistantLabel } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
import type { AdapterChangePreview, AdapterSnapshot } from 'src/ts/process/utility/speech/capabilityPreview'
import type { ProfilePatch, SpeechSender, VoiceSnapshot, VoiceWriteReason, VoiceWriteResult } from 'src/ts/process/utility/speech/voiceUiEntry'
import { VOICE_LIMITS, type VoiceAffected, type VoiceJson } from 'src/ts/process/utility/speech/voiceTypes'

export type VoiceApi = typeof import('src/ts/process/utility/speech/voiceUiEntry')

export interface RouteEnv {
    /** True in the app, where the private-network block is enforced natively. */
    inApp: boolean
    /** True on a page served by the Node server. */
    nodePage: boolean
}

/** A switch that needs the user's answer first: the preview and the snapshot the route lands on. */
export interface RouteConfirm {
    preview: AdapterChangePreview
    to: AdapterSnapshot
    /** Who sends the text after the switch when a speech server is the target. */
    sender?: SpeechSender
}

/** A target sender that is new, or differs in machine or address, asks even when no voice can speak yet. */
function senderChanges(from: SpeechSender | null, to: SpeechSender | null): boolean {
    return to !== null && (from === null || from.by !== to.by || from.origin !== to.origin)
}

function confirmFor(
    api: VoiceApi, from: AdapterSnapshot, to: AdapterSnapshot, kind: 'route' | 'adapter',
    fromSender: SpeechSender | null, toSender: SpeechSender | null,
): RouteConfirm | null {
    const preview = api.previewAdapterChange(from, to)
    if (!api.needsConfirm(preview, kind) && !senderChanges(fromSender, toSender)) return null
    return toSender === null ? { preview, to } : { preview, to, sender: toSender }
}

type Refused = Extract<VoiceWriteResult, { ok: false }>

export function isRefused(result: VoiceWriteResult): result is Refused {
    return result.ok === false
}

/** The copy key a refused write shows: the limit has its own line, every other refusal reads as a failed change. */
export function refusalKey(reason: VoiceWriteReason): 'writeLimit' | 'writeFailed' {
    return reason === 'limit' ? 'writeLimit' : 'writeFailed'
}

function recordOf(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

/** The stored `settings` of one connection or profile as the writers keep it (opaque JSON), or undefined. */
export function storedSettings(snapshot: VoiceSnapshot, member: 'connections' | 'profiles', id: string): VoiceJson | undefined {
    const map = recordOf(snapshot.raw[member])
    const entry = map === null || !Object.prototype.hasOwnProperty.call(map, id) ? null : recordOf(map[id])
    if (entry === null || !Object.prototype.hasOwnProperty.call(entry, 'settings')) return undefined
    return entry.settings as VoiceJson
}

/** The label of an assistant for a list, or the removed-assistant line when the list no longer has it. */
export function assistantName(assistantId: string): string {
    const view = findAssistant(assistantId)
    return view === undefined ? language.utility.voice.usedByRemoved : assistantLabel(view)
}

export function nameList(affected: ReadonlyArray<Pick<VoiceAffected, 'assistantId'>>): string {
    const names = affected.map((entry) => assistantName(entry.assistantId))
    try {
        return new Intl.ListFormat(undefined, { style: 'long', type: 'conjunction' }).format(names)
    } catch {
        return names.join(', ')
    }
}

/** The label of a copy: the source label is cut on a code point boundary first, so the whole label stays within the stored bound. */
export function copyLabelFor(label: string): string {
    const points = Array.from(label)
    while (points.length > 0 && language.utility.voice.copyLabel(points.join('')).length > VOICE_LIMITS.label) points.pop()
    return language.utility.voice.copyLabel(points.join(''))
}

function patchedRaw(raw: Record<string, unknown>, member: 'connections' | 'profiles', id: string, patch: Record<string, unknown>): Record<string, unknown> {
    const clone = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>
    const map = recordOf(clone[member]) ?? {}
    clone[member] = map
    const entry = recordOf(map[id]) ?? {}
    for (const name of Object.keys(patch)) {
        const value = patch[name]
        if (value === null) delete entry[name]
        else if (value !== undefined) entry[name] = value
    }
    map[id] = entry
    return clone
}

/** The snapshot as it would read after a connection or profile edit; nothing is written. */
export function snapshotAfter(snapshot: VoiceSnapshot, member: 'connections' | 'profiles', id: string, patch: Record<string, unknown>): VoiceSnapshot {
    return { ...snapshot, raw: patchedRaw(snapshot.raw, member, id, patch) }
}

/** A switch of one route to another (an assistant's pick or the device default): the confirm when it lands on a network or another destination. */
export function routeConfirm(api: VoiceApi, snapshot: VoiceSnapshot, fromId: string | null, toId: string | null, env: RouteEnv): RouteConfirm | null {
    return confirmFor(
        api, api.routeSnapshot(snapshot, fromId, env), api.routeSnapshot(snapshot, toId, env), 'route',
        api.profileSender(snapshot, fromId, env), api.profileSender(snapshot, toId, env),
    )
}

/** One profile before and after an edit that changes its connection. Null for an edit that keeps the connection. */
export function profileEditConfirm(
    api: VoiceApi, snapshot: VoiceSnapshot, profileId: string, patch: ProfilePatch, env: RouteEnv,
): RouteConfirm | null {
    if (patch.connectionId === undefined) return null
    const after = snapshotAfter(snapshot, 'profiles', profileId, { ...patch })
    return confirmFor(
        api, api.routeSnapshot(snapshot, profileId, env), api.routeSnapshot(after, profileId, env), 'adapter',
        api.profileSender(snapshot, profileId, env), api.profileSender(after, profileId, env),
    )
}

/** Every profile of a connection, before and after an edit of its kind, address or route, that needs the user's answer. */
export function connectionEditConfirms(
    api: VoiceApi, snapshot: VoiceSnapshot, connectionId: string, patch: Record<string, unknown>, env: RouteEnv,
): RouteConfirm[] {
    const after = snapshotAfter(snapshot, 'connections', connectionId, patch)
    const fromSender = api.connectionSender(snapshot, connectionId, env)
    const toSender = api.connectionSender(after, connectionId, env)
    const found: RouteConfirm[] = []
    for (const profileId of api.affectedProfiles(connectionId, snapshot)) {
        const confirm = confirmFor(
            api, api.routeSnapshot(snapshot, profileId, env), api.routeSnapshot(after, profileId, env), 'adapter',
            fromSender, toSender,
        )
        if (confirm !== null) found.push(confirm)
    }
    return found
}

const OPTION_NAME = {
    rate: () => language.utility.voice.optionRate,
    locale: () => language.utility.voice.optionLocale,
    pitch: () => language.utility.voice.optionPitch,
    style: () => language.utility.voice.optionStyle,
}

function placeName(destination: string | null): string {
    return destination === null ? language.utility.voice.placeDevice : destination
}

/** The lines a confirm shows. A route switch states only where speech goes; a profile or connection edit also states what would be lost. */
export function confirmLines(confirms: readonly RouteConfirm[], kind: 'route' | 'adapter'): string[] {
    const text = language.utility.voice
    const lines: string[] = []
    const add = (line: string): void => {
        if (!lines.includes(line)) lines.push(line)
    }
    for (const { preview, to, sender } of confirms) {
        const { confirm } = preview
        if (sender !== undefined && sender.by !== 'app') {
            add(sender.by === 'server' ? text.confirmViaServer(sender.origin) : text.confirmViaBrowser(sender.origin))
            if (sender.loopback) add(sender.by === 'server' ? text.loopbackServer : text.loopbackBrowser)
        } else if (to.destination === null) {
            // A target that cannot speak yet has no destination, so the sender names the server.
            if (sender !== undefined) add(text.confirmNetwork(sender.origin))
        } else if (confirm.network === true) {
            add(text.confirmNetwork(to.destination))
        }
        if (confirm.destination !== undefined && (kind === 'adapter' || confirm.destination.to !== null)) {
            add(text.confirmDestination(placeName(confirm.destination.from), placeName(confirm.destination.to)))
        }
        // A loopback server that this app sends to stays on the device, whether or not its voice can speak yet.
        const staysHere = sender?.by === 'app' && sender.loopback
        if (!staysHere && confirm.locality !== undefined && confirm.locality.from === 'device' && confirm.locality.to !== 'device') add(text.confirmOffDevice)
        if (kind === 'adapter') {
            if (preview.dropped.length > 0) add(text.confirmDropped(preview.dropped.map((entry) => OPTION_NAME[entry.option]()).join(', ')))
            if (confirm.locale !== undefined) add(text.confirmLocale(confirm.locale.from ?? text.defaultNone, confirm.locale.to ?? text.defaultNone))
            if (preview.voiceReset) add(text.confirmVoiceReset)
        }
    }
    return lines
}

export type CopyResult = { ok: true, copyId: string } | { ok: false, reason: VoiceWriteReason }

/**
 * Save as copy. The editing assistant moves to a copy that carries the edit; the original, every other assistant and the device
 * default stay as they were. The order leaves the editing assistant on its working original if any step is refused.
 */
export async function saveAsCopy(
    api: VoiceApi,
    input: { profileId: string, editingAssistantId: string, edit: ProfilePatch, label: string },
): Promise<CopyResult> {
    const copied = await api.copyProfile(input.profileId, { label: copyLabelFor(input.label) })
    if (isRefused(copied) || copied.id === undefined) return { ok: false, reason: isRefused(copied) ? copied.reason : 'invalid' }
    const copyId = copied.id
    const { label: _label, ...edit } = input.edit
    if (Object.keys(edit).length > 0) {
        const edited = await api.upsertProfile(copyId, edit)
        if (isRefused(edited)) return { ok: false, reason: edited.reason }
    }
    const moved = await api.setBinding(input.editingAssistantId, { selection: 'profile', profileId: copyId })
    if (isRefused(moved)) return { ok: false, reason: moved.reason }
    return { ok: true, copyId }
}

export type DefaultChange = { kind: 'confirm', confirm: RouteConfirm } | { kind: 'done', result: VoiceWriteResult }

/**
 * The only place the device default is written. It asks first (kind 'confirm') when the new default lands on a network or another
 * destination, whether or not an assistant uses the default now, and writes only when called again with `confirmed`.
 */
export async function changeDefault(api: VoiceApi, nextId: string | null, env: RouteEnv, confirmed: boolean): Promise<DefaultChange> {
    if (!confirmed) {
        const snapshot = api.getVoiceSnapshot()
        const confirm = routeConfirm(api, snapshot, api.dialogView(snapshot).defaultProfileId, nextId, env)
        if (confirm !== null) return { kind: 'confirm', confirm }
    }
    return { kind: 'done', result: await api.setDefaultProfile(nextId) }
}
