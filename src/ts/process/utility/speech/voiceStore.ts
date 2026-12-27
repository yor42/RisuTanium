import { v4 as uuidv4 } from 'uuid'
import {
    cloneOwn, decodeVoiceDoc, emptyMap, emptyVoiceDoc, encodeVoiceDoc, entryOf, fieldsWithinBounds, hasOwn, introducedSecretLike,
    isPlain, isValidId, mapOf, readBinding, setOwn,
} from './voiceDoc'
import { emitVoiceEvent } from './voiceEvents'
import type { VoiceStyle } from './voiceStyles'
import { affectedAssistants, affectedProfiles, type VoiceSnapshot } from './voiceResolve'
import {
    VOICE_LEVELS, VOICE_LIMITS, VOICE_STORE_KEY,
    type AssistantLookup, type VoiceContent, type VoiceEvent, type VoiceJson, type VoiceLevel, type VoiceRaw, type VoiceSelection,
    type VoiceStoreStatus,
} from './voiceTypes'

/**
 * The device-local voice file (`consent/voice-profiles.json`): the store, its one write chain and its writers.
 *
 * Every step is the next link of one chain and starts with a fresh read; nothing read is memoized across steps, so another
 * page's change is not overwritten from a stale copy. The working copy `memory` is what `getVoiceSnapshot` answers.
 *
 * - A readable or absent file: the step replays the edits that could not be written before (`pending`) on the fresh document,
 *   applies its own edit, and writes only when the document changed. A change-free step writes nothing and creates no file.
 * - A read or write that fails: the edit is held in `memory` and kept pending; the status is `session-only`, and the next step
 *   that reads the file replays it.
 * - An unreadable file (not UTF-8 JSON, another shape, a newer `v`): its bytes are never written (MC-350). The edit is held in
 *   `memory` only; a later step reads again and leaves this state when the file turns readable.
 *
 * A write is refused with a reason, never thrown. A write keeps every member it does not name, at every level, and the entry
 * it touches; it sets only the named fields. A new file or entry is bounded, and a newly added member whose name looks like a
 * secret is refused. Nothing here touches the database, a `.bin`, a `.rtb` or an assistant record.
 */

export type VoiceWriteReason = 'limit' | 'invalid' | 'absent' | 'exists' | 'malformed-entry' | 'secret-like' | 'still-present'
export type VoiceWriteResult = { ok: true, status: VoiceStoreStatus } | { ok: false, reason: VoiceWriteReason }

export type ConnectionPatch = { adapter?: string, label?: string | null, credentialRef?: string | null, settings?: VoiceJson | null }
export type ProfilePatch = { connectionId?: string, voice?: string | null, language?: string | null, label?: string | null, settings?: VoiceJson | null }
export type BindingPatch = { selection?: VoiceSelection | null, profileId?: string | null, mode?: VoiceLevel, quickChat?: VoiceLevel, content?: VoiceContent, style?: VoiceStyle | null, styleText?: string | null, speakingMotion?: boolean | null }

export interface VoiceStoreSnapshot extends VoiceSnapshot {
    status: VoiceStoreStatus
}

type Mutator = (doc: VoiceRaw) => VoiceWriteReason | null
type Fresh = { kind: 'failed' } | ReturnType<typeof decodeVoiceDoc>

/** The page's byte store module, loaded on demand so loading this module reads no store and needs no window. */
async function appStoreModule(): Promise<typeof import('src/ts/storage/store/appStore')> {
    return await import('src/ts/storage/store/appStore')
}

let chain: Promise<void> = Promise.resolve()
let memory: VoiceRaw = emptyVoiceDoc()
let loaded = false
let status: VoiceStoreStatus = 'persisted'
/** Edits that could not be written, in order; replayed on the next fresh read. */
let pending: Mutator[] = []

function inChain<T>(run: () => Promise<T>, onThrow: T): Promise<T> {
    const step = chain.then(async (): Promise<T> => {
        try {
            return await run()
        } catch (error) {
            console.error('Voice: Failed to use the voice file:', error)
            return onThrow
        }
    })
    chain = step.then(() => undefined)
    return step
}

function setStatus(next: VoiceStoreStatus): void {
    if (status !== next) {
        status = next
        emitVoiceEvent({ type: 'status-changed', status })
    }
}

function serialize(doc: VoiceRaw): string {
    return JSON.stringify(doc)
}

async function readFresh(): Promise<Fresh> {
    try {
        const store = await (await appStoreModule()).getAppStore()
        return decodeVoiceDoc((await store.read(VOICE_STORE_KEY)).bytes)
    } catch {
        return { kind: 'failed' }
    }
}

function replay(doc: VoiceRaw): void {
    for (const mutator of pending) {
        mutator(doc)
    }
}

/** The refusal an edited document earns beyond the entry checks: over the file bound, or a secret-like member `stored` lacks. */
function fileRefusal(stored: VoiceRaw | null, edited: VoiceRaw): VoiceWriteReason | null {
    if (encodeVoiceDoc(edited).length > VOICE_LIMITS.fileBytes) {
        return 'limit'
    }
    return introducedSecretLike(stored, edited).length > 0 ? 'secret-like' : null
}

/**
 * Replays the held edits one at a time onto a copy of `base`, the fresh document read from `stored`. An edit the fresh document
 * refuses, or that would pass the file bound or add a secret-like member `stored` lacks, is dropped for good, so no held edit
 * reaches the disk unguarded and none blocks the edits after it. `pending` keeps the survivors; the result carries them.
 */
function replayGuarded(base: VoiceRaw, stored: VoiceRaw | null): VoiceRaw {
    let doc = base
    const kept: Mutator[] = []
    for (const mutator of pending) {
        const trial = cloneOwn(doc) as VoiceRaw
        if (mutator(trial) === null && fileRefusal(stored, trial) === null) {
            kept.push(mutator)
            doc = trial
        }
    }
    pending = kept
    return doc
}

/** The page's working copy and how it relates to the disk. `loaded` is false until a step has read or tried to read the file. */
export function getVoiceSnapshot(): VoiceStoreSnapshot {
    return { loaded, raw: memory, status }
}

/** One chain step: a fresh read that updates the working copy and the status. Never writes, never rejects. */
export async function refreshVoiceSnapshot(): Promise<VoiceStoreSnapshot> {
    await inChain(async (): Promise<void> => {
        const fresh = await readFresh()
        loaded = true
        if (fresh.kind === 'failed') {
            setStatus('session-only')
            return
        }
        if (fresh.kind === 'unreadable') {
            if (status !== 'unreadable-kept') {
                const base = emptyVoiceDoc()
                replay(base)
                memory = base
                pending = []
            }
            setStatus('unreadable-kept')
            return
        }
        const fileDoc = fresh.kind === 'loaded' ? cloneOwn(fresh.raw) as VoiceRaw : emptyVoiceDoc()
        memory = replayGuarded(fileDoc, fresh.kind === 'loaded' ? fresh.raw : null)
        setStatus(pending.length === 0 ? 'persisted' : 'session-only')
    }, undefined)
    return getVoiceSnapshot()
}

function fail(reason: VoiceWriteReason): VoiceWriteResult {
    return { ok: false, reason }
}

function done(): VoiceWriteResult {
    return { ok: true, status }
}

/** Runs `mutator` as one write step. `events` is read after the working copy is updated, and only when the step changed it. */
function runStep(mutator: Mutator, events: () => VoiceEvent[]): Promise<VoiceWriteResult> {
    return inChain(async (): Promise<VoiceWriteResult> => {
        const fresh = await readFresh()
        loaded = true
        if (fresh.kind === 'failed') {
            const next = cloneOwn(memory) as VoiceRaw
            const before = serialize(next)
            const refusal = mutator(next)
            if (refusal !== null) {
                return fail(refusal)
            }
            const changed = serialize(next) !== before
            if (changed) {
                const heldRefusal = fileRefusal(memory, next)
                if (heldRefusal !== null) {
                    return fail(heldRefusal)
                }
                if (pending.length >= VOICE_LIMITS.pending) {
                    return fail('limit')
                }
                pending.push(mutator)
                memory = next
            }
            setStatus('session-only')
            if (changed) {
                events().forEach(emitVoiceEvent)
            }
            return done()
        }
        if (fresh.kind === 'unreadable') {
            const held = status === 'unreadable-kept'
            const next = held ? cloneOwn(memory) as VoiceRaw : emptyVoiceDoc()
            if (!held) {
                replay(next)
                pending = []
            }
            const before = serialize(next)
            const refusal = mutator(next)
            if (refusal !== null) {
                return fail(refusal)
            }
            memory = next
            setStatus('unreadable-kept')
            if (serialize(next) !== before) {
                events().forEach(emitVoiceEvent)
            }
            return done()
        }
        const stored = fresh.kind === 'loaded' ? fresh.raw : null
        const fileDoc = stored === null ? emptyVoiceDoc() : cloneOwn(stored) as VoiceRaw
        const fileForm = serialize(fileDoc)
        const base = replayGuarded(fileDoc, stored)
        const replayed = serialize(base) !== fileForm
        const next = cloneOwn(base) as VoiceRaw
        const baseForm = serialize(base)
        const refusal = mutator(next)
        if (refusal !== null) {
            memory = base
            return fail(refusal)
        }
        const changed = serialize(next) !== baseForm
        if (!replayed && !changed) {
            memory = next
            pending = []
            setStatus('persisted')
            return done()
        }
        const bytes = encodeVoiceDoc(next)
        const writeRefusal = fileRefusal(stored, next)
        if (writeRefusal !== null) {
            memory = base
            return fail(writeRefusal)
        }
        try {
            const store = await (await appStoreModule()).getAppStore()
            const result = await store.write(VOICE_STORE_KEY, bytes, 'unconditional')
            if (result.flushed === false) {
                console.warn('Voice: The voice file was written without a confirmed flush')
            }
        } catch (error) {
            console.error('Voice: Failed to write the voice file:', error)
            if (changed && pending.length >= VOICE_LIMITS.pending) {
                memory = base
                return fail('limit')
            }
            if (changed) {
                pending.push(mutator)
            }
            memory = next
            setStatus('session-only')
            if (changed) {
                events().forEach(emitVoiceEvent)
            }
            return done()
        }
        memory = next
        pending = []
        setStatus('persisted')
        if (changed) {
            events().forEach(emitVoiceEvent)
        }
        return done()
    }, fail('invalid'))
}

function ensureMap(doc: VoiceRaw, member: 'connections' | 'profiles' | 'bindings'): Record<string, unknown> {
    const held = hasOwn(doc, member) ? doc[member] : undefined
    if (isPlain(held)) {
        return held
    }
    const created = emptyMap()
    setOwn(doc, member, created)
    return created
}

function applyFields(entry: Record<string, unknown>, patch: Record<string, unknown>): void {
    for (const name of Object.keys(patch)) {
        const value = patch[name]
        if (value === null) {
            delete entry[name]
        } else if (value !== undefined) {
            setOwn(entry, name, cloneOwn(value))
        }
    }
}

const CONNECTION_FIELDS: readonly string[] = ['adapter', 'label', 'credentialRef', 'settings']
const PROFILE_FIELDS: readonly string[] = ['connectionId', 'voice', 'language', 'label', 'settings']
const BINDING_FIELDS: readonly string[] = [
    'selection', 'profileId', 'mode', 'quickChat', 'content', 'style', 'styleText', 'speakingMotion',
]

function upsertMutator(
    member: 'connections' | 'profiles' | 'bindings', kind: 'connection' | 'profile' | 'binding', id: string,
    patch: Record<string, unknown>, allowed: readonly string[], required: string | null, limit: number,
    defaults: Record<string, unknown>,
): Mutator {
    return (doc) => {
        if (!isValidId(id) || !isPlain(patch) || !Object.keys(patch).every((name) => allowed.includes(name))
            || !fieldsWithinBounds(kind, patch) || (required !== null && patch[required] === null)) {
            return 'invalid'
        }
        const map = ensureMap(doc, member)
        const stored = entryOf(map, id)
        let entry: Record<string, unknown>
        if (stored === undefined) {
            if (Object.keys(map).length >= limit) {
                return 'limit'
            }
            if (required !== null && (patch[required] === undefined)) {
                return 'invalid'
            }
            entry = emptyMap()
            applyFields(entry, defaults)
            setOwn(map, id, entry)
        } else if (isPlain(stored)) {
            entry = stored
        } else {
            return 'malformed-entry'
        }
        applyFields(entry, patch)
        return null
    }
}

function affectedBy(profileId: string) {
    return affectedAssistants(profileId, getVoiceSnapshot())
}

export function upsertConnection(id: string, patch: ConnectionPatch): Promise<VoiceWriteResult> {
    return runStep(
        upsertMutator('connections', 'connection', id, patch, CONNECTION_FIELDS, 'adapter', VOICE_LIMITS.connections, {}),
        () => [{ type: 'connection-changed', connectionId: id, profileIds: affectedProfiles(id, getVoiceSnapshot()) }],
    )
}

export function upsertProfile(id: string, patch: ProfilePatch): Promise<VoiceWriteResult> {
    return runStep(
        upsertMutator('profiles', 'profile', id, patch, PROFILE_FIELDS, 'connectionId', VOICE_LIMITS.profiles, {}),
        () => [{ type: 'profile-changed', profileId: id, affectedAssistants: affectedBy(id) }],
    )
}

function removeMutator(member: 'connections' | 'profiles' | 'bindings', id: string): Mutator {
    return (doc) => {
        if (typeof id !== 'string') {
            return 'invalid'
        }
        const map = ensureMap(doc, member)
        if (hasOwn(map, id)) {
            delete map[id]
        }
        return null
    }
}

function storedEntryExists(member: 'connections' | 'profiles' | 'bindings', id: string): boolean {
    return typeof id === 'string' && hasOwn(mapOf(memory, member), id)
}

/** A profile that names the connection reads `connection-missing` afterwards; nothing cascades. The revoke event fires at call time. */
export function removeConnection(id: string): Promise<VoiceWriteResult> {
    const snapshot = getVoiceSnapshot()
    if (storedEntryExists('connections', id)) {
        const profileIds = affectedProfiles(id, snapshot)
        const seen = new Set<string>()
        const affected = profileIds.flatMap((profileId) => affectedAssistants(profileId, snapshot)).filter((entry) => {
            const first = !seen.has(entry.assistantId)
            seen.add(entry.assistantId)
            return first
        })
        emitVoiceEvent({ type: 'connection-revoked', connectionId: id, profileIds, affectedAssistants: affected })
    }
    return runStep(
        removeMutator('connections', id),
        () => [{ type: 'connection-changed', connectionId: id, profileIds: affectedProfiles(id, getVoiceSnapshot()) }],
    )
}

/** The bindings that name the profile read `profile-missing` afterwards; nothing cascades. The revoke event fires at call time. */
export function removeProfile(id: string): Promise<VoiceWriteResult> {
    if (storedEntryExists('profiles', id)) {
        emitVoiceEvent({ type: 'profile-revoked', profileId: id, affectedAssistants: affectedBy(id) })
    }
    return runStep(
        removeMutator('profiles', id),
        () => [{ type: 'profile-changed', profileId: id, affectedAssistants: affectedBy(id) }],
    )
}

/** Sets the device default profile, or clears it with `null`. The assistants that inherit it are announced revoked when it changes. */
export function setDefaultProfile(id: string | null): Promise<VoiceWriteResult> {
    const before = getVoiceSnapshot()
    const old = hasOwn(before.raw, 'defaultProfileId') && typeof before.raw.defaultProfileId === 'string' ? before.raw.defaultProfileId : null
    if (old !== null && old !== id) {
        emitVoiceEvent({
            type: 'profile-revoked', profileId: old,
            affectedAssistants: affectedBy(old).filter((entry) => entry.via === 'device-default'),
        })
    }
    return runStep(
        (doc) => {
            if (id !== null && !isValidId(id)) {
                return 'invalid'
            }
            if (id === null) {
                delete doc.defaultProfileId
            } else {
                setOwn(doc, 'defaultProfileId', id)
            }
            return null
        },
        () => {
            const events: VoiceEvent[] = []
            for (const profileId of [old, id]) {
                if (profileId !== null && !events.some((event) => event.type === 'profile-changed' && event.profileId === profileId)) {
                    events.push({ type: 'profile-changed', profileId, affectedAssistants: affectedBy(profileId) })
                }
            }
            return events
        },
    )
}

/** Sets only the named fields of the binding of `assistantId`; a new binding starts silent-safe: manual, manual, conversation. */
export function setBinding(assistantId: string, patch: BindingPatch): Promise<VoiceWriteResult> {
    const base: Record<string, unknown> = emptyMap()
    setOwn(base, 'mode', 'manual')
    setOwn(base, 'quickChat', 'manual')
    setOwn(base, 'content', 'conversation')
    // Judged before the write: a binding that the write creates is a change of the voice too.
    const motionOnly = storedEntryExists('bindings', assistantId) && isPlain(patch)
        && Object.keys(patch).every((name) => name === 'speakingMotion')
    return runStep(
        upsertMutator('bindings', 'binding', assistantId, patch, BINDING_FIELDS, null, VOICE_LIMITS.bindings, base),
        () => [motionOnly ? { type: 'binding-changed', assistantId, motionOnly } : { type: 'binding-changed', assistantId }],
    )
}

export function removeBinding(assistantId: string): Promise<VoiceWriteResult> {
    return runStep(removeMutator('bindings', assistantId), () => [{ type: 'binding-changed', assistantId }])
}

/** Save as copy: a deep copy of the profile, unknown members included, under a new id. Bindings are untouched. */
export function copyProfile(profileId: string, options: { newId?: string, label?: string } = {}): Promise<VoiceWriteResult & { id?: string }> {
    const newId = options.newId ?? uuidv4()
    const result = runStep(
        (doc) => {
            if (!isValidId(profileId) || !isValidId(newId) || (options.label !== undefined && !fieldsWithinBounds('profile', { label: options.label }))) {
                return 'invalid'
            }
            const map = ensureMap(doc, 'profiles')
            const source = entryOf(map, profileId)
            if (source === undefined) {
                return 'absent'
            }
            if (!isPlain(source)) {
                return 'malformed-entry'
            }
            if (hasOwn(map, newId)) {
                return 'exists'
            }
            if (Object.keys(map).length >= VOICE_LIMITS.profiles) {
                return 'limit'
            }
            const copy = cloneOwn(source) as Record<string, unknown>
            if (options.label !== undefined) {
                setOwn(copy, 'label', options.label)
            }
            setOwn(map, newId, copy)
            return null
        },
        () => [{ type: 'profile-changed', profileId: newId, affectedAssistants: [] }],
    )
    return result.then((answer) => answer.ok ? { ...answer, id: newId } : answer)
}

async function defaultLookup(): Promise<AssistantLookup> {
    return (await import('./voiceAssistantLookup')).liveAssistantLookup()
}

/**
 * Copies the voice choice of `fromId` to `toId`: selection, profile, content, the speaking style and the mark's movement. The
 * copy never reads automatically (mode `manual`, quick chat at most `manual`) and carries no unknown member, so no consent
 * travels with it. `toId` must be a
 * live assistant that is not being deleted and has no binding yet.
 */
export async function copyBinding(fromId: string, toId: string, lookup?: AssistantLookup): Promise<VoiceWriteResult> {
    try {
        if (!isValidId(fromId) || !isValidId(toId) || fromId === toId) {
            return fail(fromId === toId ? 'exists' : 'invalid')
        }
        const live = lookup ?? await defaultLookup()
        if (live.find(toId) !== 'ok') {
            return fail('absent')
        }
    } catch {
        return fail('invalid')
    }
    return await runStep(
        (doc) => {
            const map = ensureMap(doc, 'bindings')
            const source = entryOf(map, fromId)
            if (source === undefined) {
                return 'absent'
            }
            const binding = readBinding(source)
            if (binding === null) {
                return 'malformed-entry'
            }
            if (hasOwn(map, toId)) {
                return 'exists'
            }
            if (Object.keys(map).length >= VOICE_LIMITS.bindings) {
                return 'limit'
            }
            const copy = emptyMap()
            if (binding.selection === 'off' || binding.selection === 'device-default' || binding.selection === 'profile') {
                setOwn(copy, 'selection', binding.selection)
            }
            if (typeof binding.profileId === 'string') {
                setOwn(copy, 'profileId', binding.profileId)
            }
            setOwn(copy, 'mode', 'manual')
            const quick = Math.min(VOICE_LEVELS.indexOf(binding.quickChat), VOICE_LEVELS.indexOf('manual'))
            setOwn(copy, 'quickChat', VOICE_LEVELS[quick])
            setOwn(copy, 'content', binding.content)
            if (typeof binding.style === 'string') {
                setOwn(copy, 'style', binding.style)
            }
            if (typeof binding.styleText === 'string') {
                setOwn(copy, 'styleText', binding.styleText)
            }
            if (typeof binding.speakingMotion === 'boolean') {
                setOwn(copy, 'speakingMotion', binding.speakingMotion)
            }
            setOwn(map, toId, copy)
            return null
        },
        () => [{ type: 'binding-changed', assistantId: toId }],
    )
}

/** Announces that the deletion of `assistantId` began, so active speech can stop first. Never throws. */
export function notifyAssistantDeleting(assistantId: string): void {
    try {
        emitVoiceEvent({ type: 'assistant-deleting', assistantId })
    } catch (error) {
        console.error('Voice: The assistant-deleting notice failed:', error)
    }
}

/**
 * Removes the binding of a deleted assistant, and only that key. Called after the record is gone and never awaited by the
 * delete: it never rejects. It refuses with `still-present` while the assistant is live when it is called (`exists` overrides
 * the live lookup, for tests), and a delete of an assistant with no binding writes nothing here.
 */
export async function removeBindingAfterDelete(assistantId: string, options: { exists?: (id: string) => boolean } = {}): Promise<VoiceWriteResult> {
    try {
        const present = options.exists !== undefined
            ? options.exists(assistantId)
            : (await defaultLookup()).find(assistantId) !== 'unknown'
        if (present) {
            return fail('still-present')
        }
        return await runStep(removeMutator('bindings', assistantId), () => [{ type: 'assistant-removed', assistantId }])
    } catch {
        return fail('invalid')
    }
}

/** Forgets the working copy, the pending edits and the chain between tests. */
export function resetVoiceStoreForTests(): void {
    chain = Promise.resolve()
    memory = emptyVoiceDoc()
    loaded = false
    status = 'persisted'
    pending = []
}
