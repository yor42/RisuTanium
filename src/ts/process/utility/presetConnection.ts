import { LLMFormat } from '../../model/types'
import { connectionById, storedConnections, type Connection } from '../../connections/connections'
import type { KeyFieldId } from '../request/secretKey'

/**
 * The connection pin of a Utility task preset, resolved without touching any global state: every function here reads only
 * its `db` argument, awaits nothing and writes nothing, so the request gate, the screen's derived state and a scheduled-run
 * host all judge a pin by the same rules. The module imports no store, model list or language table.
 */

/** The formats a pinned request may be sent in: the ones whose builders take the key and URL the gate sets and nothing else. */
export const PINNABLE_FORMATS: readonly number[] = [LLMFormat.OpenAICompatible, LLMFormat.Anthropic, LLMFormat.GoogleCloud]

/** The pin values of a preset as a request carries them, copied raw so the gate judges what was stored. */
export type ConnectionPin = {
    /** The preset the pin was read from; the live preset must still hold the same `connectionId`. */
    presetId: string
    id: unknown
    proxyRequestModel?: unknown
    proxyFormat?: unknown
}

/** What the pin judgement reads of the database. `Database` satisfies it. */
export type PinDb = {
    connections?: Connection[]
    proxyConnectionId?: string
    customAPIFormat?: number
    customProxyRequestModel?: string
    customModels?: { id: string, internalId: string, format: number }[]
    taskPresets?: { id: string, connectionId?: unknown }[]
}

export type PinRefusalReason = 'malformed' | 'missing' | 'replaced' | 'mismatch'

/** The destination a pinned request is sent to: exactly what the gate applies, and nothing a host may hash beyond it. */
export type PinnedTarget = { url: string, requestModel: string, format: number }

export type PinnedEntry =
    | {
        ok: true
        /** Only for the gate's key read. Never serialised, hashed or given to a host: it holds the stored key. */
        conn: Connection
        field: KeyFieldId
        target: PinnedTarget
    }
    | { ok: false, reason: PinRefusalReason }

/**
 * The pin of `preset`, or null (the global setting) exactly when `connectionId === undefined`. A key that holds
 * `undefined` is read as absent because a save drops it. `''` and every non-string value give a pin that refuses.
 */
export function pinOf(preset: { id: string }): ConnectionPin | null {
    const record = preset as { id: string, connectionId?: unknown, proxyRequestModel?: unknown, proxyFormat?: unknown }
    if (record.connectionId === undefined) {
        return null
    }
    const pin: ConnectionPin = { presetId: record.id, id: record.connectionId }
    if (record.proxyRequestModel !== undefined) {
        pin.proxyRequestModel = record.proxyRequestModel
    }
    if (record.proxyFormat !== undefined) {
        pin.proxyFormat = record.proxyFormat
    }
    return pin
}

/**
 * The format a `reverse_proxy` preset sends in: its own `proxyFormat` when it has a pin on a connection, else the global
 * `customAPIFormat`. A removed (`''`) or malformed pin carries no format of its own.
 */
export function effectiveProxyFormat(pin: ConnectionPin | null, db: { customAPIFormat?: number }): number | undefined {
    return pin !== null && typeof pin.id === 'string' && pin.id !== '' && typeof pin.proxyFormat === 'number' ? pin.proxyFormat : db.customAPIFormat
}

type PinJudgement =
    | { ok: true, conn: Connection, field: KeyFieldId, target: PinnedTarget }
    | { ok: false, reason: PinRefusalReason }

/** Rules 1 to 3 and 5 of the entry gate; rule 4 (the live preset) is applied only when `live` is true. */
function judgePin(db: PinDb, aiModel: string | undefined, pin: ConnectionPin, live: boolean): PinJudgement {
    const id = pin.id
    if (typeof id !== 'string'
        || (pin.proxyRequestModel !== undefined && typeof pin.proxyRequestModel !== 'string')
        || (pin.proxyFormat !== undefined && !Number.isInteger(pin.proxyFormat))) {
        return { ok: false, reason: 'malformed' }
    }
    if (id === '') {
        return { ok: false, reason: 'missing' }
    }
    let field: KeyFieldId
    let provider: 'reverse_proxy' | 'custom'
    let format: number | undefined
    let requestModel: string
    if (aiModel === 'reverse_proxy') {
        field = 'proxyKey'
        provider = 'reverse_proxy'
        format = effectiveProxyFormat(pin, db)
        requestModel = typeof pin.proxyRequestModel === 'string' && pin.proxyRequestModel !== '' ? pin.proxyRequestModel : db.customProxyRequestModel ?? ''
    }
    else if (aiModel !== undefined && aiModel.startsWith('xcustom:::')) {
        const found = db.customModels?.find((model) => model.id === aiModel)
        if (found === undefined) {
            return { ok: false, reason: 'mismatch' }
        }
        field = `customModels:${aiModel}`
        provider = 'custom'
        format = found.format
        requestModel = found.internalId
    }
    else {
        return { ok: false, reason: 'mismatch' }
    }
    if (format === undefined || !PINNABLE_FORMATS.includes(format)) {
        return { ok: false, reason: 'mismatch' }
    }
    if (live && db.taskPresets?.find((candidate) => candidate.id === pin.presetId)?.connectionId !== id) {
        return { ok: false, reason: 'replaced' }
    }
    const conn = connectionById(storedConnections(db), id, provider)
    if (conn === undefined) {
        return { ok: false, reason: 'missing' }
    }
    return { ok: true, conn, field, target: { url: conn.url ?? '', requestModel, format } }
}

/**
 * The entry gate's judgement of a pinned request: the connection to read the key from and the target to send to, or why it
 * is refused. Checks in order: malformed or removed, model kind, effective format, live preset, connection exists.
 */
export function pinnedEntry(db: PinDb, arg: { aiModel: string | undefined, connectionPin: ConnectionPin }): PinnedEntry {
    return judgePin(db, arg.aiModel, arg.connectionPin, true)
}

/** How a preset's pin reads against `db`, without the live-preset rule (the preset is the live one). */
export type PresetConnectionState = 'global' | 'pinned' | 'malformed' | 'missing' | 'mismatch'

export function presetConnectionState(preset: { id: string, model: string }, db: PinDb): PresetConnectionState {
    const pin = pinOf(preset)
    if (pin === null) {
        return 'global'
    }
    const judged = judgePin(db, preset.model, pin, false)
    return judged.ok === false ? (judged.reason === 'replaced' ? 'missing' : judged.reason) : 'pinned'
}

/** The key-free identity of a preset's destination, for a host that keys on where a run goes. */
export type PinnedTargetIdentity =
    | { kind: 'global' }
    | { kind: 'refused', reason: PinRefusalReason }
    | { kind: 'pinned', connectionId: string, target: PinnedTarget }

/**
 * What a host may hash or store about where `preset` sends on `aiModel`: `global` when it has no pin (the host uses its own
 * unpinned identity), a refusal reason, or the pinned connection id with the resolved target. It never carries the
 * connection, its key or the key field.
 */
export function pinnedTargetIdentity(db: PinDb, aiModel: string | undefined, preset: { id: string }): PinnedTargetIdentity {
    const pin = pinOf(preset)
    if (pin === null) {
        return { kind: 'global' }
    }
    const entry = pinnedEntry(db, { aiModel, connectionPin: pin })
    if (entry.ok === false) {
        return { kind: 'refused', reason: entry.reason }
    }
    return { kind: 'pinned', connectionId: entry.conn.id, target: { url: entry.target.url, requestModel: entry.target.requestModel, format: entry.target.format } }
}
