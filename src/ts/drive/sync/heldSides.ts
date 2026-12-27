import { applySideAction, defaultSideBackends, type SideBackends } from '../rtb/sideStores'
import { VECTORS_KEY_PREFIX } from '../rtb/sideStoreConfig'
import { VECTOR_SIDE } from './pullWriteSet'
import { settleBrowserSide } from './sideDurable'
import { readBase, type BaseSummary, type PendingSummary } from './baseRecord'
import { id32FromText, id32ToText, oidOf } from './objectIds'
import { SyncNativeError, type HeldSide, type HeldSides, type SyncSessionNative } from './syncNative'
import type { StoreAnswer, StoreChoice } from './syncAsk'
import { buildSide, isSyncedSide, KIND_SIDE } from './syncSides'
import type { PullDeps } from './syncPull'
import type { LocalRun } from './syncPush'
import type { SyncSession } from './syncSession'
import type { SyncView } from './syncView'

/**
 * Held stores (#410 S5): a side store that a landed pull left half written, or whose restored value the browser lost
 * (`findReverted`). The record maps such a store to `{target, at}`:
 * `target` is the oid of the whole copy it stands for, `at` the half value this PC last saw, or null when that is not known.
 * Until the store is whole again, builds, the state and roots take it at `target`, so the half value never travels.
 *
 *  - `whole`: the store is at `target`; it is built as itself and the entry goes.
 *  - `broken`: it is at `at`, or cannot be read; built as `target`, and written back only when it is at `at`.
 *  - `changed`: it holds something else; built as `target` until a person answers, and never written without an answer.
 */

export type HeldState = 'whole' | 'broken' | 'changed'

/** What a build needs about the held stores. */
export interface HeldInput {
    readonly entries: HeldSides
    /** The closure of the view's roots: what the folder already holds. */
    readonly closure: ReadonlySet<string>
    /** The stage of the pending pull, or null. */
    readonly stage: string | null
    /** Bodies already read, by oid text. A begin deletes a stage, so a later build of the same run takes them from here. */
    readonly bytes?: Map<string, Uint8Array>
}

export const NO_HELD: HeldInput = { entries: {}, closure: new Set<string>(), stage: null }

/** The build's input for a record and view: the record's entries unless `entries` replaces them. */
export function heldInput(record: BaseSummary | null, view: Pick<SyncView, 'closure'>, entries?: HeldSides): HeldInput {
    const pending = record?.pending ?? null
    return {
        entries: entries ?? record?.heldSides ?? {},
        closure: view.closure,
        stage: pending !== null && pending.kind === 'pull' ? pending.snapId : null,
    }
}

/** A side store's value now, as its oid text or `unreadable`. */
export async function sideValueOf(kId: Uint8Array, id: string, backends: SideBackends): Promise<string> {
    if (!isSyncedSide(id)) {
        return 'unreadable'
    }
    const built = await buildSide(kId, id, backends)
    return built.status === 'ok' ? id32ToText(built.oid) : 'unreadable'
}

export function heldStateOf(entry: HeldSide, now: string): HeldState {
    if (now === entry.target) {
        return 'whole'
    }
    return now === entry.at || now === 'unreadable' ? 'broken' : 'changed'
}

/**
 * The entries over a landed pull. `values` holds the value now of every side in `replacing`; `replaced` says a restore
 * happened since the landing, which may have written the store whole, so a half value then tells nothing.
 */
export function heldAfter(
    entries: HeldSides, pending: Pick<PendingSummary, 'replacing' | 'sideStarted'>, values: ReadonlyMap<string, string>, replaced: boolean,
): HeldSides {
    const next: Record<string, HeldSide> = { ...entries }
    for (const item of pending.replacing) {
        if (item.kind !== 'side') {
            continue
        }
        const now = values.get(item.ref)
        if (now === item.targetOid) {
            delete next[item.ref]
        } else if (now !== undefined && item.ref === pending.sideStarted && now !== item.preOid) {
            next[item.ref] = { target: item.targetOid, at: replaced && now !== 'unreadable' ? null : now }
        }
    }
    return next
}

/** The entries with a person's decisions: `mine` lets the store go, `synced` keeps the whole copy over what is there now. */
export function decidedEntries(entries: HeldSides, values: Readonly<Record<string, string>>, decisions: StoreAnswer): HeldSides {
    const next: Record<string, HeldSide> = { ...entries }
    for (const [id, decision] of Object.entries(decisions)) {
        const entry = next[id]
        if (entry === undefined) {
            continue
        }
        if (decision === 'mine') {
            delete next[id]
        } else {
            next[id] = { target: entry.target, at: values[id] ?? null }
        }
    }
    return next
}

/** A side of a build as the questions read it: its value now, and whether its whole copy is gone. */
export interface BuiltHeldSide {
    readonly id: string
    readonly real: string
    readonly unreadable: boolean
}

/** The value now of every held store, and the stores that changed since, which a person decides about. */
export function heldReport(sides: readonly BuiltHeldSide[], entries: HeldSides): { values: Record<string, string>, stores: StoreChoice[] } {
    const values: Record<string, string> = {}
    const stores: StoreChoice[] = []
    for (const side of sides) {
        const entry = entries[side.id]
        if (entry === undefined) {
            continue
        }
        values[side.id] = side.real
        if (heldStateOf(entry, side.real) === 'changed') {
            stores.push({ id: side.id, synced: !side.unreadable })
        }
    }
    return { values, stores }
}

// ---------------------------------------------------------------- the whole copy

/** Where the whole copy of a held store can be read, and its plaintext length. */
export interface HeldCopy {
    readonly len: number
    /** The body, checked against the oid; null when it cannot be read now. */
    load(): Promise<Uint8Array | null>
}

/** A file that cannot be read is no copy; a session code still stops the run. */
async function orNull<T>(work: () => Promise<T>): Promise<T | null> {
    try {
        return await work()
    } catch (error) {
        if (error instanceof SyncNativeError && error.code === 'io') {
            return null
        }
        throw error
    }
}

async function readStage(native: SyncSessionNative, token: number, stage: string, oid: Uint8Array, len: number): Promise<Uint8Array | null> {
    const body = new Uint8Array(len)
    let at = 0
    for (let chunk = 0; at < len; chunk++) {
        const reply = await native.stageRead(token, stage, oid, chunk, len)
        if (reply.status !== 'ok' || reply.plain.length === 0 || at + reply.plain.length > len) {
            return null
        }
        body.set(reply.plain, at)
        at += reply.plain.length
    }
    return body
}

/**
 * The whole copy `target`, from the first that has it: the folder (`need`), the pending pull's stage, then any pack the
 * folder holds, named by a root or not. Null: it is gone.
 */
export async function findHeldCopy(run: LocalRun, input: HeldInput, target: string): Promise<HeldCopy | null> {
    const oid = id32FromText(target)
    if (oid === null) {
        return null
    }
    const { native, token, kId, deps } = run
    const cache = input.bytes
    const verified = (body: Uint8Array | null): Uint8Array | null => {
        if (body === null || id32ToText(oidOf(kId, KIND_SIDE, body)) !== target) {
            return null
        }
        cache?.set(target, body)
        return body
    }
    const known = cache?.get(target)
    if (known !== undefined) {
        return { len: known.length, load: async () => known }
    }
    const located = async (): Promise<number | null> => {
        const reply = (await native.locate(token, [oid]))[0]
        return reply.status === 'ok' && reply.kind === KIND_SIDE ? reply.plainLen : null
    }
    const fromFolder = (len: number): HeldCopy => ({
        len,
        load: async () => {
            // Read once: a begin made after that may have deleted the stage.
            const kept = cache?.get(target)
            if (kept !== undefined) {
                return kept
            }
            const reply = (await orNull(() => native.readObjects(token, [oid])))?.[0]
            if (reply?.status === 'ok') {
                return verified(reply.plain)
            }
            if (reply?.status !== 'tooLarge') {
                return null
            }
            const stage = deps.newSnapId()
            const staged = (await orNull(() => native.stageObjects(token, stage, [oid])))?.[0]
            return staged?.status === 'staged' ? verified(await orNull(() => readStage(native, token, stage, oid, len))) : null
        },
    })
    const needed = (await native.need(token, [{ oid, inR: input.closure.has(target) }]))[0]
    if (!needed) {
        const len = await located()
        if (len !== null) {
            return fromFolder(len)
        }
    }
    const stage = input.stage
    if (stage !== null) {
        const reply = await orNull(() => native.stageLen(token, stage, oid))
        if (reply?.status === 'ok') {
            const len = reply.plainLen
            return { len, load: async () => cache?.get(target) ?? verified(await orNull(() => readStage(native, token, stage, oid, len))) }
        }
    }
    const len = await located()
    return len === null ? null : fromFolder(len)
}

// ---------------------------------------------------------------- the write-back

export interface HeldResult {
    readonly id: string
    readonly state: 'restored' | 'broken' | 'changed'
    /** The store was replaced beneath the running page although its entry stays, so the page must be closed. */
    readonly reload?: true
}

type WriteBackDeps = Pick<PullDeps, 'sideBackends' | 'flush' | 'newSnapId' | 'watch'>

/** The search vectors are files, so a write of them is durable only once flushed; the other stores are the browser's. */
async function durable(session: SyncSession, id: string, backends: SideBackends): Promise<boolean> {
    if (id !== VECTOR_SIDE) {
        return await settleBrowserSide(backends, id)
    }
    const answers = await session.native.pullFlush(session.token, [VECTORS_KEY_PREFIX])
    return answers.every(answer => answer !== 'failed')
}

/** One entry: released once the store is whole and durable, restored when it still holds the half value last seen. */
async function writeBackOne(session: SyncSession, deps: WriteBackDeps, id: string, entry: HeldSide): Promise<Omit<HeldResult, 'id'> | null> {
    const { native, token, kId } = session
    const backends = deps.sideBackends ?? defaultSideBackends
    const value = (): Promise<string> => sideValueOf(kId, id, backends)
    const release = async (): Promise<boolean> => {
        if (!await durable(session, id, backends)) {
            return false
        }
        await native.heldSide(token, id, null)
        return true
    }
    const now = await value()
    const state = heldStateOf(entry, now)
    if (state === 'whole') {
        return await release() ? null : { state: 'broken' }
    }
    const oid = id32FromText(entry.target)
    if (state === 'changed' || now !== entry.at || !isSyncedSide(id) || oid === null) {
        return { state }
    }
    const stage = deps.newSnapId()
    if ((await native.stageObjects(token, stage, [oid]))[0].status !== 'staged') {
        return { state: 'broken' }
    }
    const length = await native.stageLen(token, stage, oid)
    const body = length.status === 'ok' ? await readStage(native, token, stage, oid, length.plainLen) : null
    if (body === null) {
        return { state: 'broken' }
    }
    try {
        await deps.flush()
    } catch {
        return { state: 'broken' }
    }
    await deps.watch?.phase('store')
    // A write made meanwhile is not overwritten; the entry keeps the old value, so the next run asks.
    if (await value() !== now) {
        return { state: 'changed' }
    }
    const row = { id, v: 1, required: false, prefix: '', entries: 0, bytes: body.length, meta: null }
    const result = await applySideAction({ kind: 'restore', id, row }, async sink => {
        await sink(body)
        return { ok: true }
    }, backends)
    const left = await value()
    if (result.status === 'ok' && result.skipped.length === 0 && left === entry.target) {
        if (await release()) {
            return { state: 'restored' }
        }
        return id === VECTOR_SIDE ? { state: 'broken' } : { state: 'broken', reload: true }
    }
    await native.heldSide(token, id, { target: entry.target, at: left })
    return { state: 'broken' }
}

/**
 * Writes the half-written stores back at the end of a run that published or found nothing to do. No failure here changes
 * what the run did: the entry stays, and a later run tries again. A pending pull owns its stores, so nothing is touched.
 */
export async function writeBackHeld(session: SyncSession, deps: WriteBackDeps): Promise<HeldResult[]> {
    const out: HeldResult[] = []
    try {
        const read = await readBase(session.native, session.token)
        if (read.kind !== 'ok' || read.record.pending?.kind === 'pull') {
            return out
        }
        for (const [id, entry] of Object.entries(read.record.heldSides)) {
            try {
                const result = await writeBackOne(session, deps, id, entry)
                if (result !== null) {
                    out.push({ id, ...result })
                }
            } catch (error) {
                if (!(error instanceof SyncNativeError)) {
                    throw error
                }
                out.push({ id, state: 'broken' })
            }
        }
    } catch (error) {
        if (!(error instanceof SyncNativeError)) {
            throw error
        }
    }
    return out
}
