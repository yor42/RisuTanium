import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolGrantsClear } from '../../mcp/toolGrants'
import { ScheduleRecordGuardError, introducedForbidden } from './scheduleRecordGuard'

/**
 * The device-local schedule state file (`consent/schedule-state.json`), never in the database, a `.bin` or a `.rtb`.
 *
 * File v1: `{v:1, arms:{id:{hv:1, hash, at}}}` plus members later features add (a ledger, a day, caps, reminder data). This
 * module reads and writes only `arms` and keeps every other member as an opaque value, apart from the members a caller's step
 * (`updateScheduleState`) changes: the scheduled-run claim port sets only the ledger entry and the day counters it owns. An arm
 * is the person's confirmation of one definition, identified by the hash of that definition (`scheduleArmHash.ts`).
 *
 * A file this build cannot read (the read threw, bytes that are not UTF-8 JSON, another shape, a newer `v`) is kept byte for
 * byte and honours no arm; only the restore clear replaces it. Every step reads fresh bytes: nothing is memoized, so another
 * page's change is never overwritten from a stale copy. Every write is a step of one chain, and a seal set by the restore clear
 * refuses arm writes until it is released.
 *
 * The file is created by `writeScheduleArm`, or by the first ledger entry `recordOutcome` writes. The restore clear never creates it: a clear that finds no file reads only and
 * writes nothing.
 */
export const SCHEDULE_STATE_KEY = 'consent/schedule-state.json'

const FORMAT_VERSION = 1
const ARM_HASH_VERSION = 1

export type ScheduleArm = { hv: 1, hash: string, at: number }
export type ScheduleArmsRead = { mode: 'absent' | 'loaded' | 'unreadable', arms: ReadonlyMap<string, ScheduleArm> }
export type ScheduleArmWrite = { ok: true } | { ok: false, reason: 'sealed' | 'unreadable' | 'unsupported' | 'failed' }

type StateObject = Record<string, unknown>
type Decoded = { kind: 'absent' } | { kind: 'loaded', raw: StateObject } | { kind: 'unreadable', raw: StateObject | null }

/** The page's byte store module, loaded on demand; the store and the unavailable-store check come from one module instance. */
async function appStoreModule(): Promise<typeof import('src/ts/storage/store/appStore')> {
    return await import('src/ts/storage/store/appStore')
}

/** Every step is the next link of this one chain, so a clear and an arm write never interleave their read and write. */
let chain: Promise<void> = Promise.resolve()
/** While a restore holds the clear, no arm is written. */
let sealed = false

function isRecord(value: unknown): value is StateObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A map without a prototype, so an id such as `__proto__` is an ordinary key. */
function emptyArms(): Record<string, unknown> {
    return Object.create(null) as Record<string, unknown>
}

function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

/** A parsed object copied with own data properties, so a parsed `__proto__` member stays a plain key. */
function copyOwn(source: StateObject): StateObject {
    const out = emptyArms()
    for (const key of Object.keys(source)) {
        setOwn(out, key, source[key])
    }
    return out
}

function decode(bytes: Uint8Array | null): Decoded {
    if (bytes === null) {
        return { kind: 'absent' }
    }
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return { kind: 'unreadable', raw: null }
    }
    if (!isRecord(data)) {
        return { kind: 'unreadable', raw: null }
    }
    if (data.v !== FORMAT_VERSION || (data.arms !== undefined && !isRecord(data.arms))) {
        return { kind: 'unreadable', raw: data }
    }
    return { kind: 'loaded', raw: data }
}

function encode(state: StateObject): Uint8Array {
    return new TextEncoder().encode(JSON.stringify(state))
}

function isArm(value: unknown): value is ScheduleArm {
    return isRecord(value) && value.hv === ARM_HASH_VERSION && typeof value.hash === 'string'
        && typeof value.at === 'number' && Number.isFinite(value.at)
}

/** The arms of a loaded file; an entry that is not a well-formed arm reads unarmed and is left as stored. */
function armsOf(raw: StateObject): Map<string, ScheduleArm> {
    const out = new Map<string, ScheduleArm>()
    if (isRecord(raw.arms)) {
        for (const id of Object.keys(raw.arms)) {
            const arm = raw.arms[id]
            if (isArm(arm)) {
                out.set(id, { hv: 1, hash: arm.hash, at: arm.at })
            }
        }
    }
    return out
}

/** Runs `run` as the next step of the chain; the result of a throwing step is `onThrow`. */
function inChain<T>(run: () => Promise<T>, onThrow: T): Promise<T> {
    const step = chain.then(async (): Promise<T> => {
        try {
            return await run()
        } catch (error) {
            console.error('Schedules: Failed to use the schedule state:', error)
            return onThrow
        }
    })
    chain = step.then(() => undefined)
    return step
}

/** The arms the file holds now. An unreadable file and a store this page cannot reach honour nothing. */
export async function readScheduleArms(): Promise<ScheduleArmsRead> {
    return await inChain(async (): Promise<ScheduleArmsRead> => {
        const none = new Map<string, ScheduleArm>()
        try {
            const store = await (await appStoreModule()).getAppStore()
            const decoded = decode((await store.read(SCHEDULE_STATE_KEY)).bytes)
            if (decoded.kind === 'absent') {
                return { mode: 'absent', arms: none }
            }
            return decoded.kind === 'loaded' ? { mode: 'loaded', arms: armsOf(decoded.raw) } : { mode: 'unreadable', arms: none }
        } catch {
            return { mode: 'unreadable', arms: none }
        }
    }, { mode: 'unreadable', arms: new Map<string, ScheduleArm>() })
}

/** The members of the file keyed by schedule id; the record-shape guard judges their values, not their keys. */
const ID_KEYED_MEMBERS: readonly string[] = ['arms', 'ledger']

/**
 * Writes the file. `stored` is the file as read for this step (`null` when there was none). A write that adds a grant, handle,
 * alias or approval member anywhere is refused by throwing before any byte is written (MC-13207); one that keeps such a member
 * a newer build stored is written as is (MC-350).
 */
async function putState(store: ByteStore, state: StateObject, stored: StateObject | null): Promise<void> {
    const introduced = introducedForbidden(stored, state, ID_KEYED_MEMBERS)
    if (introduced.length > 0) {
        throw new ScheduleRecordGuardError(introduced)
    }
    // A directory flush that did not happen counts as written, with a warning (the undo journal's rule).
    const result = await store.write(SCHEDULE_STATE_KEY, encode(state), 'unconditional')
    if (result.flushed === false) {
        console.warn('Schedules: The schedule state was written without a confirmed flush')
    }
}

/**
 * Sets or removes (`null`) the arm of `id`, keeping every other member of the file. Only on Tauri: the Node server store
 * writes nothing here (MC-13206). An unreadable file is refused with its bytes untouched; an absent one is created.
 */
export async function writeScheduleArm(id: string, arm: ScheduleArm | null): Promise<ScheduleArmWrite> {
    if (sealed) {
        return { ok: false, reason: 'sealed' }
    }
    return await inChain(async (): Promise<ScheduleArmWrite> => {
        if (sealed) {
            return { ok: false, reason: 'sealed' }
        }
        const module = await appStoreModule()
        if (await module.getAppStoreKind() !== 'tauri') {
            return { ok: false, reason: 'unsupported' }
        }
        const store = await module.getAppStore()
        const decoded = decode((await store.read(SCHEDULE_STATE_KEY)).bytes)
        if (decoded.kind === 'unreadable') {
            return { ok: false, reason: 'unreadable' }
        }
        const next = decoded.kind === 'loaded' ? copyOwn(decoded.raw) : copyOwn({ v: FORMAT_VERSION })
        const arms = isRecord(next.arms) ? copyOwn(next.arms) : emptyArms()
        if (arm === null) {
            delete arms[id]
        } else {
            setOwn(arms, id, arm)
        }
        setOwn(next, 'arms', arms)
        await putState(store, next, decoded.kind === 'loaded' ? decoded.raw : null)
        return { ok: true }
    }, { ok: false, reason: 'failed' })
}

export interface ScheduleStateRefusals<T> { sealed: T, unsupported: T, unreadable: T, failed: T }
export interface ScheduleStateDecision<T> { next: Record<string, unknown> | null, result: T }

/**
 * One locked step over the state file for a feature that keeps its own members in it. The step answers `refusals.sealed` while
 * a restore holds the seal, `refusals.unsupported` unless the store is the Tauri one (MC-13206) and `refusals.unreadable` for a
 * file this build cannot read, which is kept as stored. Otherwise `decide` runs synchronously right after the fresh read, with a
 * shallow copy of the file and whether the seal stands at that moment. Its `next` is written only when it is not null and no
 * seal stands; its `result` goes through `after` synchronously after the write, inside the step, with whether a seal stands then.
 * `onEnd` runs at the end of every step, whatever the answer. A throw anywhere is `refusals.failed`. Never rejects.
 */
export async function updateScheduleState<T>(
    decide: (view: Record<string, unknown>, sealedNow: boolean) => ScheduleStateDecision<T>,
    refusals: ScheduleStateRefusals<T>,
    after?: (result: T, sealedAfterWrite: boolean) => T,
    onEnd?: () => void,
): Promise<T> {
    return await inChain(async (): Promise<T> => {
        try {
            if (sealed) {
                return refusals.sealed
            }
            const module = await appStoreModule()
            if (await module.getAppStoreKind() !== 'tauri') {
                return refusals.unsupported
            }
            const store = await module.getAppStore()
            const decoded = decode((await store.read(SCHEDULE_STATE_KEY)).bytes)
            if (decoded.kind === 'unreadable') {
                return refusals.unreadable
            }
            const view = decoded.kind === 'loaded' ? copyOwn(decoded.raw) : copyOwn({ v: FORMAT_VERSION })
            // `view` is shallow: a step that changes a nested member in place must not change what the guard compares against.
            const stored = decoded.kind === 'loaded' ? structuredClone(decoded.raw) : null
            const step = decide(view, sealed)
            if (step.next !== null && !sealed) {
                await putState(store, step.next, stored)
            }
            return after === undefined ? step.result : after(step.result, sealed)
        } finally {
            try {
                onEnd?.()
            } catch (error) {
                console.error('Schedules: A schedule state step end hook failed:', error)
            }
        }
    }, refusals.failed)
}

/**
 * The restore's clear. Seals the arms first, so no arm is written from this moment, then on the chain empties `arms` and keeps
 * everything else as a value. It never creates the file: no file means nothing is read into a write. A file that cannot be
 * read as v1 (damaged, another shape, a newer `v`) is replaced by an empty v1, which keeps a `remind` member that is a plain
 * object. `ok:true` keeps the seal until `release()`; `ok:false` releases it itself. A read that throws is a failure, never
 * an absent file; a page with no store holds no arms and clears nothing. Never rejects.
 */
export async function clearScheduleArmsForRestore(): Promise<ToolGrantsClear> {
    sealed = true
    const release = () => {
        sealed = false
    }
    const step = chain.then(async (): Promise<ToolGrantsClear> => {
        try {
            const module = await appStoreModule()
            let store: ByteStore
            try {
                store = await module.getAppStore()
            } catch (error) {
                if (error instanceof module.AppStoreUnavailableError) {
                    return { ok: true, release }
                }
                throw error
            }
            const decoded = decode((await store.read(SCHEDULE_STATE_KEY)).bytes)
            if (decoded.kind === 'absent') {
                return { ok: true, release }
            }
            const next = decoded.kind === 'loaded' ? copyOwn(decoded.raw) : copyOwn({ v: FORMAT_VERSION })
            if (decoded.kind === 'unreadable' && decoded.raw !== null && isRecord(decoded.raw.remind)) {
                setOwn(next, 'remind', decoded.raw.remind)
            }
            setOwn(next, 'arms', emptyArms())
            await putState(store, next, decoded.raw)
            return { ok: true, release }
        } catch (error) {
            console.error('Schedules: Failed to clear the schedule arms:', error)
            return { ok: false, detail: error instanceof Error ? error.message : String(error) }
        }
    })
    chain = step.then(() => undefined)
    const result = await step
    if (!result.ok) {
        release()
    }
    return result
}

/** Whether a restore holds the clear now (for the features that arm). */
export function scheduleStateSealed(): boolean {
    return sealed
}

/** Forgets the chain and the seal between tests. */
export function resetScheduleStateForTests(): void {
    chain = Promise.resolve()
    sealed = false
}
