import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolGrantsClear } from '../../mcp/toolGrants'
import type { ScheduleOutcomeReport } from './scheduleLedger'
import type { NodeStateKit, NodeStopMark } from './scheduleStateNode'
import type { ScheduleRunEvent } from './scheduleRunEvents'
import { ScheduleRecordGuardError, introducedForbidden } from './scheduleRecordGuard'

/**
 * The device-local schedule state file (`consent/schedule-state.json`), never in the database, a `.bin` or a `.rtb`.
 *
 * File v1: `{v:1, arms:{id:{hv:1, hash, at, auth?}}}` (`auth` = `{tools:true, files, services?, appData?, deletes?}`, the device-local tool authority of a run; `appData: true` lets a run change characters and settings; `deletes: true` lets it delete files where `files` lets it change them; `services` = `[{id, hash}]`, the picked servers, online or local programs; the hash fixes the kind) plus members later features add (a ledger, a day, caps, reminder data). This
 * module reads and writes `arms` itself; every other member is an opaque value that only a caller's step may change: the
 * scheduled-run claim port through `updateScheduleState` (the ledger entry and the day counters it owns) and the reminders
 * through `patchScheduleState` (one patch at a time); every other write keeps them. An arm is the person's confirmation of one
 * definition, identified by the hash of that definition (`scheduleArmHash.ts`).
 *
 * A file this build cannot read (the read threw, bytes that are not UTF-8 JSON, another shape, a newer `v`) is kept byte for
 * byte and honours no arm; only the restore clear replaces it. Every step reads fresh bytes: nothing is memoized, so another
 * page's change is never overwritten from a stale copy. Every write is a step of one chain, and a seal set by the restore clear
 * refuses arm writes until it is released.
 *
 * The file is created only by `writeScheduleArm`, `patchScheduleState` (reminders), the later switch writer and
 * `recordHostFailureInStateFile`, which needs neither the switch nor a ledger entry. No other claim-port step creates it,
 * because each needs one of the two. The restore clear never creates it: a clear that finds no file reads only and writes
 * nothing.
 */
export const SCHEDULE_STATE_KEY = 'consent/schedule-state.json'

const FORMAT_VERSION = 1
const ARM_HASH_VERSION = 1

/** One HTTP server a run may use: the library record's id and the definition hash the person ticked. */
export type ScheduleServicePick = { id: string, hash: string }
/** What the person allowed a tool-using run on this device; never part of the hash and never in the schedule record. */
export type ScheduleArmAuth = { tools: boolean, files: boolean, services?: ScheduleServicePick[], appData?: true, deletes?: true }
export const ARM_AUTH_OFF: ScheduleArmAuth = { tools: false, files: false }
export type ScheduleArm = { hv: 1, hash: string, at: number, auth?: ScheduleArmAuth }
export type ScheduleArmsRead = { mode: 'absent' | 'loaded' | 'unreadable', arms: ReadonlyMap<string, ScheduleArm> }
export type ScheduleArmWrite = { ok: true } | { ok: false, reason: 'sealed' | 'unreadable' | 'unsupported' | 'failed' }

type StateObject = Record<string, unknown>
export type ScheduleStateObject = StateObject
/** The change a step asks for: members to set and members to remove. `v` and `arms` can never be named. */
export type ScheduleStatePatch = { set?: Record<string, unknown>, remove?: string[] }
export type ScheduleStateUpdate<T> = { ok: true, result: T } | { ok: false, reason: 'sealed' | 'unreadable' | 'unsupported' | 'failed' }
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
    return decodeValue(data)
}

/** Judges a parsed file: a v1 object whose `arms`, when present, is an object is loaded; anything else is unreadable. */
function decodeValue(data: unknown): Decoded {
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

const PICK_HASH_PATTERN = /^[0-9a-f]{64}$/
/** The library's record limit and server-id rule, repeated here: this module takes no run-time import of the library. */
const PICKS_MAX = 64
const isPickId = (value: unknown): value is string => typeof value === 'string' && value.length >= 1 && value.length <= 128 && !value.includes(':')

/**
 * The picked servers of a stored `auth`: null for an empty list and for any list that is not exactly the writer's shape (more
 * than the library holds, an entry without a server id or a definition hash, an id held twice). A list is never used in part.
 */
function servicePicksOf(value: unknown): ScheduleServicePick[] | null {
    if (!Array.isArray(value) || value.length === 0 || value.length > PICKS_MAX) {
        return null
    }
    const picks: ScheduleServicePick[] = []
    const seen = new Set<string>()
    for (const item of value as unknown[]) {
        if (!isRecord(item)) {
            return null
        }
        const { id, hash } = item
        if (!isPickId(id) || typeof hash !== 'string' || !PICK_HASH_PATTERN.test(hash) || seen.has(id)) {
            return null
        }
        seen.add(id)
        picks.push({ id, hash })
    }
    return picks
}

/**
 * The tool authority an arm carries: on only when `auth` is a plain object with `tools === true` and `files` absent or a boolean.
 * `files` alone, a non-boolean `files` and every other shape read off. `services` is carried only while the tools are on and
 * the stored list is well formed; anything else reads as no picked server and leaves `tools` and `files` as they are. `appData`
 * is carried only for exactly `true` while the tools are on, and `deletes` only for exactly `true` while `files` is on too.
 */
export function armAuthOf(arm: unknown): ScheduleArmAuth {
    if (!isRecord(arm) || !isRecord(arm.auth)) {
        return ARM_AUTH_OFF
    }
    const { tools, files } = arm.auth
    if (tools !== true || (files !== undefined && typeof files !== 'boolean')) {
        return ARM_AUTH_OFF
    }
    const services = servicePicksOf(arm.auth.services)
    const appData = arm.auth.appData === true ? { appData: true as const } : {}
    const deletes = files === true && arm.auth.deletes === true ? { deletes: true as const } : {}
    return { tools: true, files: files === true, ...(services === null ? {} : { services }), ...appData, ...deletes }
}

/** The arms of a loaded file; an entry that is not a well-formed arm reads unarmed and is left as stored. */
function armsOf(raw: StateObject): Map<string, ScheduleArm> {
    const out = new Map<string, ScheduleArm>()
    if (isRecord(raw.arms)) {
        for (const id of Object.keys(raw.arms)) {
            const arm = raw.arms[id]
            if (isArm(arm)) {
                const auth = armAuthOf(arm)
                out.set(id, auth.tools ? { hv: 1, hash: arm.hash, at: arm.at, auth } : { hv: 1, hash: arm.hash, at: arm.at })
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
const ID_KEYED_MEMBERS: readonly string[] = ['arms', 'ledger', 'cancels', 'notices']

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
 * Whether the page's store is the Node server's. The restore clear asks only after `getAppStore()` has succeeded, so a kind that
 * cannot be told is a store injected without one: the clear then takes the byte-store path, and a restore never fails because the
 * kind is unknown.
 */
async function isNodeStore(module: typeof import('src/ts/storage/store/appStore')): Promise<boolean> {
    try {
        return await module.getAppStoreKind() === 'node' && await nodeAuthUsable(module)
    } catch {
        return false
    }
}

/**
 * Whether the Node backend can reach the schedule route: the page's store carries a request-auth producer. A Node-kind store
 * injected without one answers as it did before the backend existed (`unsupported`; the restore clear takes the byte-store
 * path). A store module that cannot answer is taken as having one.
 */
async function nodeAuthUsable(module: typeof import('src/ts/storage/store/appStore')): Promise<boolean> {
    try {
        return await module.nodeAuthAvailable()
    } catch {
        return true
    }
}

/**
 * Removes the stop mark of `id` from `view` when it names this slot and instant; a mark of another slot stays, and a doc without
 * a `cancels` member is left untouched, so a Tauri file never gains or loses a byte. An emptied `cancels` is dropped.
 */
export function removeMatchingStopMark(view: Record<string, unknown>, id: string, slot: string, slotAt: number): void {
    if (!isRecord(view.cancels) || !Object.hasOwn(view.cancels, id)) {
        return
    }
    const mark = view.cancels[id]
    if (!isRecord(mark) || mark.slot !== slot || mark.slotAt !== slotAt) {
        return
    }
    const next = copyOwn(view.cancels)
    delete next[id]
    if (Object.keys(next).length === 0) {
        delete view.cancels
    } else {
        setOwn(view, 'cancels', next)
    }
}

/** The Node server backend, loaded on demand so the recovery screen's module graph never reaches its transport. */
async function nodeBackendModule(): Promise<typeof import('./scheduleStateNode')> {
    return await import('./scheduleStateNode')
}

/** What the Node backend needs from this module: the doc rules, the record guard (same rule as `putState`), the seal and the chain. */
function nodeKit(): NodeStateKit {
    return {
        decodeValue,
        guardWrite(stored, next) {
            const introduced = introducedForbidden(stored, next, ID_KEYED_MEMBERS)
            if (introduced.length > 0) {
                throw new ScheduleRecordGuardError(introduced)
            }
        },
        isSealed: () => sealed,
        inChain,
    }
}

/**
 * Sets or removes (`null`) the arm of `id`, keeping every other member of the file. On a Node page the byte store writes
 * nothing here (MC-13206); the arm goes to the server's file through the Node backend, behind its command gate. An unreadable
 * file is refused with its bytes untouched; an absent one is created.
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
            return await nodeAuthUsable(module) ? await writeArmOnNode(id, arm) : { ok: false, reason: 'unsupported' }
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

/** The arm write on the Node server's file; a command, so it stays refused while the Node command gate is closed. */
async function writeArmOnNode(id: string, arm: ScheduleArm | null): Promise<ScheduleArmWrite> {
    const node = await nodeBackendModule()
    const open = await node.openNodeBackend('command')
    if (open !== 'open') {
        return { ok: false, reason: open === 'unsupported' ? 'unsupported' : 'failed' }
    }
    const outcome = await node.commitNodeStep<ScheduleArmWrite>(nodeKit(), {
        kind: 'change',
        decide: (view, sealedNow) => {
            if (sealedNow) {
                return { next: null, result: { ok: false, reason: 'sealed' } }
            }
            const arms = isRecord(view.arms) ? copyOwn(view.arms) : emptyArms()
            if (arm === null) {
                delete arms[id]
            } else {
                setOwn(arms, id, arm)
            }
            setOwn(view, 'arms', arms)
            return { next: view, result: { ok: true } }
        },
    })
    return outcome.kind === 'done' ? outcome.result : { ok: false, reason: outcome.reason }
}

/** The patch step on the Node server's file, under the same gate as the arm write. */
async function patchOnNode<T>(
    step: (state: Readonly<ScheduleStateObject>) => { patch: ScheduleStatePatch | null, result: T },
): Promise<ScheduleStateUpdate<T>> {
    const node = await nodeBackendModule()
    const open = await node.openNodeBackend('command')
    if (open !== 'open') {
        return { ok: false, reason: open === 'unsupported' ? 'unsupported' : 'failed' }
    }
    type Verdict = { kind: 'ok', result: T } | { kind: 'sealed' | 'failed' }
    const outcome = await node.commitNodeStep<Verdict>(nodeKit(), {
        kind: 'change',
        decide: (view, sealedNow) => {
            if (sealedNow) {
                return { next: null, result: { kind: 'sealed' } }
            }
            const answer = step(copyOwn(view))
            if (answer.patch === null) {
                return { next: null, result: { kind: 'ok', result: answer.result } }
            }
            if (patchNamesReserved(answer.patch)) {
                return { next: null, result: { kind: 'failed' } }
            }
            const next = copyOwn(view)
            for (const key of Object.keys(answer.patch.set ?? {})) {
                setOwn(next, key, (answer.patch.set ?? {})[key])
            }
            for (const key of answer.patch.remove ?? []) {
                delete next[key]
            }
            return { next, result: { kind: 'ok', result: answer.result } }
        },
    })
    if (outcome.kind === 'refused') {
        return { ok: false, reason: outcome.reason }
    }
    return outcome.result.kind === 'ok' ? { ok: true, result: outcome.result.result } : { ok: false, reason: outcome.result.kind }
}

/** Whether a patch names a member only this module may write. */
function patchNamesReserved(patch: ScheduleStatePatch): boolean {
    const names = [...Object.keys(patch.set ?? {}), ...(patch.remove ?? [])]
    return names.some((name) => name === 'v' || name === 'arms')
}

/**
 * One patch-shaped read-modify-write step on every member besides `arms`, as a link of the same chain and under the same seal. The step is
 * synchronous and gets a copy of the freshly read state (an empty v1 when the file is absent); nothing is awaited between that
 * read and the write. It answers a patch: the module applies it to its own copy, so every member the patch does not name,
 * `arms` and members of a newer build included, is kept by the module and never by the step. A patch of `null` writes nothing.
 *
 * Refused with nothing written: a sealed page (checked before the chain, first in the step and again right before the step
 * runs), a Node page whose command gate is closed, an unreadable file (its bytes stay and the step never runs), a step that throws, a patch
 * naming `v` or `arms`, and a patched state that would not read back as a loaded file. A write that fails answers `failed`
 * after the step's own effects (a post) have happened, so a caller that posts keeps its own record of it. Never rejects.
 */
export async function patchScheduleState<T>(
    step: (state: Readonly<ScheduleStateObject>) => { patch: ScheduleStatePatch | null, result: T },
): Promise<ScheduleStateUpdate<T>> {
    if (sealed) {
        return { ok: false, reason: 'sealed' }
    }
    return await inChain(async (): Promise<ScheduleStateUpdate<T>> => {
        if (sealed) {
            return { ok: false, reason: 'sealed' }
        }
        const module = await appStoreModule()
        if (await module.getAppStoreKind() !== 'tauri') {
            return await nodeAuthUsable(module) ? await patchOnNode(step) : { ok: false, reason: 'unsupported' }
        }
        const store = await module.getAppStore()
        const decoded = decode((await store.read(SCHEDULE_STATE_KEY)).bytes)
        if (decoded.kind === 'unreadable') {
            return { ok: false, reason: 'unreadable' }
        }
        const start = decoded.kind === 'loaded' ? decoded.raw : { v: FORMAT_VERSION }
        if (sealed) {
            return { ok: false, reason: 'sealed' }
        }
        const answer = step(copyOwn(start))
        if (answer.patch === null) {
            return { ok: true, result: answer.result }
        }
        if (patchNamesReserved(answer.patch)) {
            return { ok: false, reason: 'failed' }
        }
        const next = copyOwn(start)
        for (const key of Object.keys(answer.patch.set ?? {})) {
            setOwn(next, key, (answer.patch.set ?? {})[key])
        }
        for (const key of answer.patch.remove ?? []) {
            delete next[key]
        }
        const bytes = encode(next)
        if (decode(bytes).kind !== 'loaded') {
            return { ok: false, reason: 'failed' }
        }
        await putState(store, next, decoded.kind === 'loaded' ? decoded.raw : null)
        return { ok: true, result: answer.result }
    }, { ok: false, reason: 'failed' })
}

export interface ScheduleStateRefusals<T> { sealed: T, unsupported: T, unreadable: T, failed: T }
export interface ScheduleStateDecision<T> { next: Record<string, unknown> | null, result: T }

/**
 * One locked step over the state file for a feature that keeps its own members in it. The step answers `refusals.sealed` while
 * a restore holds the seal, `refusals.unsupported` on a Node page whose server lacks the schedule state (MC-13206) and
 * `refusals.unreadable` for a file this build cannot read, which is kept as stored. Otherwise `decide` runs synchronously right after the fresh read, with a
 * shallow copy of the file and whether the seal stands at that moment. Its `next` is written only when it is not null and no
 * seal stands; its `result` goes through `after` synchronously after the write, inside the step, with whether a seal stands then.
 * `onEnd` runs at the end of every step, whatever the answer. A throw anywhere is `refusals.failed`. Never rejects.
 */
export async function updateScheduleState<T>(
    decide: (view: Record<string, unknown>, sealedNow: boolean) => ScheduleStateDecision<T>,
    refusals: ScheduleStateRefusals<T>,
    after?: (result: T, sealedAfterWrite: boolean) => T,
    onEnd?: () => void,
    displacedOf?: (result: T) => readonly ScheduleOutcomeReport[],
): Promise<T> {
    return await inChain(async (): Promise<T> => {
        try {
            if (sealed) {
                return refusals.sealed
            }
            const module = await appStoreModule()
            if (await module.getAppStoreKind() !== 'tauri') {
                if (!await nodeAuthUsable(module)) {
                    return refusals.unsupported
                }
                // On the Node server the step is an attempt loop: `decide` may run again on a fresh read, so it must start
                // with every accumulator it keeps outside its return value empty. `after` runs once, and only on a confirmed
                // or unneeded write; `displacedOf` names the reports whose notices join the same write.
                const node = await nodeBackendModule()
                const open = await node.openNodeBackend('run')
                if (open !== 'open') {
                    return open === 'unsupported' ? refusals.unsupported : refusals.failed
                }
                const outcome = await node.commitNodeStep<T>(nodeKit(), { kind: 'change', decide, displacedOf })
                if (outcome.kind === 'refused') {
                    return refusals[outcome.reason]
                }
                return after === undefined ? outcome.result : after(outcome.result, outcome.sealed)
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
 * an absent file; a page with no store holds no arms and clears nothing. On a Node page the clear goes to the server's file
 * through the Node backend (the byte-store key is never read there). Never rejects.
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
            if (await isNodeStore(module)) {
                const node = await nodeBackendModule()
                const cleared = await node.nodeClear(nodeKit())
                return cleared.ok === false ? { ok: false, detail: cleared.detail } : { ok: true, release }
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

export type ScheduleStopMark = { ok: true, marked: boolean } | { ok: false, reason: 'sealed' | 'unreadable' | 'unsupported' | 'failed' }

/**
 * Marks `id` for Stop in the Node server's file, only while its ledger entry is `claimed` (`marked:false` otherwise, nothing
 * written), or for the slot `named` without asking the ledger. A command: refused as `unsupported` on a Tauri page, which has no such member, and while the Node command gate is
 * closed. A sealed page writes nothing. Never rejects.
 */
export async function markScheduleStop(id: string, named?: { slot: string, slotAt: number }): Promise<ScheduleStopMark> {
    if (sealed) {
        return { ok: false, reason: 'sealed' }
    }
    return await inChain(async (): Promise<ScheduleStopMark> => {
        if (sealed) {
            return { ok: false, reason: 'sealed' }
        }
        const module = await appStoreModule()
        if (await module.getAppStoreKind() === 'tauri') {
            return { ok: false, reason: 'unsupported' }
        }
        const node = await nodeBackendModule()
        const open = await node.openNodeBackend('command')
        if (open !== 'open') {
            return { ok: false, reason: open === 'unsupported' ? 'unsupported' : 'failed' }
        }
        const mark: NodeStopMark = await node.nodeMarkStop(nodeKit(), id, named)
        return mark.kind === 'refused' ? { ok: false, reason: mark.reason } : { ok: true, marked: mark.kind === 'marked' }
    }, { ok: false, reason: 'failed' })
}

/**
 * The runner's `notify` seam over the Node server's file: it answers true for a `clock-changed` event only once its notice is
 * confirmed written, so the caller never records a notice as sent early. Loads the backend on demand.
 */
export async function createNodeNoticeNotifier(): Promise<(event: ScheduleRunEvent) => boolean> {
    return (await nodeBackendModule()).createNoticeNotifier(nodeKit())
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
