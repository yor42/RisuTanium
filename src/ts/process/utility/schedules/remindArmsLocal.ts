import { currentBaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import { readRemindLedger, readRemindSwitch, transitionLedger, type RemindRecord } from './remindLedger'
import { scheduleStateSealed, type ScheduleArm, type ScheduleStatePatch } from './scheduleState'

/**
 * The Node page's arm store: the reminder members of the schedule state file, kept in this browser's `localStorage` because a
 * Node page cannot write the device-local state file. The members have the state file's shapes (`arms`, `ledger`,
 * `remind:{notify}`, unknown members kept), with one addition: every arm records `stamp`, the store2 baseline stamp it was made
 * under, and counts only while that equals the page's current baseline stamp. An import, a restore or an install changes the
 * stamp, so every arm made before one is void; this browser's own saves keep it.
 *
 * Every write is one read-modify-write inside `navigator.locks.request(REMIND_NODE_LOCK)`, so two tabs never interleave their
 * read and write, and it is refused while a restore holds the schedule seal. A store this build cannot read is kept byte for
 * byte: nothing in it is honoured and every arm write is refused. Where no Node store exists (Tauri, a page without Web Locks
 * or `localStorage`) every call is a no-op or an `unsupported` refusal and none throws.
 *
 * The static graph stays light: the page's byte store module is loaded on demand, so the recovery screens that load this module
 * lazily gain nothing else.
 */
export const REMIND_NODE_KEY = 'risutanium.remind.v1'
export const REMIND_NODE_LOCK = 'risutanium.remind.store'

const FORMAT_VERSION = 1
const ARM_HASH_VERSION = 1

type StateObject = Record<string, unknown>
export type NodeRemindRefusal = 'sealed' | 'unreadable' | 'unsupported' | 'unknown-baseline' | 'failed'
export type NodeRemindUpdate<T> = { ok: true, result: T } | { ok: false, reason: NodeRemindRefusal }
export type NodeRemindRead =
    | { mode: 'unavailable' | 'absent' | 'unreadable', arms: ReadonlyMap<string, ScheduleArm> }
    | {
        mode: 'loaded'
        /** The arms whose recorded stamp equals the current baseline stamp; none while the baseline is unknown. */
        arms: ReadonlyMap<string, ScheduleArm>
        ledger: ReturnType<typeof readRemindLedger>
        notify: ReturnType<typeof readRemindSwitch>
    }
/** What a delivery decision sees, read inside the lock. */
export type NodeDeliverView = {
    arms: ReadonlyMap<string, ScheduleArm>
    ledger: Readonly<Record<string, unknown>>
    notify: boolean
}
export type NodeDeliverDecision<T> = { record: { id: string, record: RemindRecord } | null, result: T }
export type NodeRemindClear = { ok: true } | { ok: false, detail: string }

type Decoded = { kind: 'absent' } | { kind: 'loaded', raw: StateObject } | { kind: 'unreadable' }

function isRecord(value: unknown): value is StateObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function setOwn(target: StateObject, key: string, value: unknown): void {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

/** A parsed object copied with own data properties, so a parsed `__proto__` member stays a plain key. */
function copyOwn(source: StateObject): StateObject {
    const out = Object.create(null) as StateObject
    for (const key of Object.keys(source)) {
        setOwn(out, key, source[key])
    }
    return out
}

function localStore(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage
    } catch {
        return null
    }
}

function lockManager(): LockManager | null {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
    return typeof locks?.request === 'function' ? locks : null
}

/** The page's byte store module, loaded on demand and once, so concurrent callers share one load. */
let appStoreLoad: Promise<typeof import('src/ts/storage/store/appStore')> | null = null

/** Whether this page has a Node store: a Node page (by its selected store kind) on a secure page with Web Locks. */
async function nodeStoreAvailable(): Promise<boolean> {
    if (lockManager() === null || localStore() === null) {
        return false
    }
    try {
        appStoreLoad ??= import('src/ts/storage/store/appStore')
        return await (await appStoreLoad).getAppStoreKind() === 'node'
    } catch {
        appStoreLoad = null
        return false
    }
}

function decode(text: string | null): Decoded {
    if (text === null) {
        return { kind: 'absent' }
    }
    let data: unknown
    try {
        data = JSON.parse(text)
    } catch {
        return { kind: 'unreadable' }
    }
    if (!isRecord(data) || data.v !== FORMAT_VERSION || (data.arms !== undefined && !isRecord(data.arms))) {
        return { kind: 'unreadable' }
    }
    return { kind: 'loaded', raw: data }
}

function readStored(store: Storage): Decoded {
    try {
        return decode(store.getItem(REMIND_NODE_KEY))
    } catch {
        return { kind: 'unreadable' }
    }
}

/** The arms that count now: well formed, and made under the current baseline stamp. Nothing counts while it is unknown. */
function countedArms(raw: StateObject): Map<string, ScheduleArm> {
    const out = new Map<string, ScheduleArm>()
    const baseline = currentBaselineStamp()
    if (!baseline.known || !isRecord(raw.arms)) {
        return out
    }
    for (const id of Object.keys(raw.arms)) {
        const arm = raw.arms[id]
        if (isRecord(arm) && arm.hv === ARM_HASH_VERSION && typeof arm.hash === 'string' && typeof arm.at === 'number'
            && Number.isFinite(arm.at) && Object.hasOwn(arm, 'stamp') && arm.stamp === baseline.stamp) {
            out.set(id, { hv: 1, hash: arm.hash, at: arm.at })
        }
    }
    return out
}

/** The reminder members as they stand now. Needs no lock: one `getItem` is atomic. */
export async function readNodeRemind(): Promise<NodeRemindRead> {
    const none = new Map<string, ScheduleArm>()
    if (!await nodeStoreAvailable()) {
        return { mode: 'unavailable', arms: none }
    }
    const store = localStore()
    const decoded = store === null ? { kind: 'unreadable' } as const : readStored(store)
    if (decoded.kind !== 'loaded') {
        return { mode: decoded.kind, arms: none }
    }
    return { mode: 'loaded', arms: countedArms(decoded.raw), ledger: readRemindLedger(decoded.raw), notify: readRemindSwitch(decoded.raw) }
}

/**
 * Runs one read-modify-write under the store lock. `step` is synchronous and gets a copy of the freshly read state (an empty v1
 * when the key is absent); it answers the state to store (`null`: write nothing) and a result, or the refusal to answer. The
 * patched state must read back as a loaded store. Refused with nothing written: a sealed page (before the lock and inside it),
 * no Node store, an unreadable store (the step never runs) and a step that throws or fails. Never rejects.
 */
async function locked<T>(step: (state: StateObject) => { next: StateObject | null, result: T } | NodeRemindRefusal): Promise<NodeRemindUpdate<T>> {
    if (scheduleStateSealed()) {
        return { ok: false, reason: 'sealed' }
    }
    const store = localStore()
    if (store === null || !await nodeStoreAvailable()) {
        return { ok: false, reason: 'unsupported' }
    }
    const locks = lockManager()
    if (locks === null) {
        return { ok: false, reason: 'unsupported' }
    }
    try {
        return await locks.request(REMIND_NODE_LOCK, { mode: 'exclusive' }, async (): Promise<NodeRemindUpdate<T>> => {
            try {
                if (scheduleStateSealed()) {
                    return { ok: false, reason: 'sealed' }
                }
                const decoded = readStored(store)
                if (decoded.kind === 'unreadable') {
                    return { ok: false, reason: 'unreadable' }
                }
                const answer = step(copyOwn(decoded.kind === 'loaded' ? decoded.raw : { v: FORMAT_VERSION }))
                if (typeof answer === 'string') {
                    return { ok: false, reason: answer }
                }
                if (answer.next !== null) {
                    const text = JSON.stringify(answer.next)
                    if (decode(text).kind !== 'loaded') {
                        return { ok: false, reason: 'failed' }
                    }
                    store.setItem(REMIND_NODE_KEY, text)
                }
                return { ok: true, result: answer.result }
            } catch (error) {
                console.error('Reminders: Failed to use the Node arm store:', error)
                return { ok: false, reason: 'failed' }
            }
        })
    } catch (error) {
        console.error('Reminders: Failed to use the Node arm store:', error)
        return { ok: false, reason: 'failed' }
    }
}

/**
 * Sets or removes (`null`) the arm of `id` under the page's current baseline stamp, keeping every other member. Setting is
 * refused while the baseline is unknown (an arm without a stamp is never written); removing needs no stamp.
 */
export async function writeNodeArm(id: string, arm: ScheduleArm | null): Promise<NodeRemindUpdate<null>> {
    const outcome = await locked((state) => {
        const baseline = currentBaselineStamp()
        if (arm !== null && !baseline.known) {
            return { next: null, result: 'unknown-baseline' as const }
        }
        const arms = copyOwn(isRecord(state.arms) ? state.arms : {})
        if (arm === null) {
            delete arms[id]
        } else if (baseline.known) {
            setOwn(arms, id, { hv: arm.hv, hash: arm.hash, at: arm.at, stamp: baseline.stamp })
        }
        setOwn(state, 'arms', arms)
        return { next: state, result: 'written' as const }
    })
    if (outcome.ok === false) {
        return outcome
    }
    return outcome.result === 'unknown-baseline' ? { ok: false, reason: 'unknown-baseline' } : { ok: true, result: null }
}

/** Whether a patch names a member only the arm writers may change. */
function patchNamesReserved(patch: ScheduleStatePatch): boolean {
    return [...Object.keys(patch.set ?? {}), ...(patch.remove ?? [])].some((name) => name === 'v' || name === 'arms')
}

/**
 * One read-modify-write on every member besides `arms` (the ledger, the switch, unknown members), with the semantics of
 * `updateScheduleState`: the module applies the step's patch to its own copy, so every member the patch does not name is kept.
 * A patch naming `v` or `arms` is refused; a patch of `null` writes nothing.
 */
export async function updateNodeRemind<T>(
    step: (state: Readonly<StateObject>) => { patch: ScheduleStatePatch | null, result: T },
): Promise<NodeRemindUpdate<T>> {
    return await locked((state) => {
        const answer = step(copyOwn(state))
        if (answer.patch === null) {
            return { next: null, result: answer.result }
        }
        if (patchNamesReserved(answer.patch)) {
            return 'failed'
        }
        const next = copyOwn(state)
        for (const key of Object.keys(answer.patch.set ?? {})) {
            setOwn(next, key, (answer.patch.set ?? {})[key])
        }
        for (const key of answer.patch.remove ?? []) {
            delete next[key]
        }
        return { next, result: answer.result }
    })
}

/**
 * The deliver claim: inside one lock callback it re-reads the arms, the ledger and the switch, lets `decide` (synchronous; it
 * posts) choose, and writes the record it answers. A second tab takes the lock after this one and finds the record, so it posts
 * nothing. An unreadable ledger or switch is refused and `decide` never runs. A failed write answers `failed` after `decide`'s
 * own effects (a post) happened; the caller keeps its own record of that.
 */
export async function claimNodeDeliver<T>(decide: (view: NodeDeliverView) => NodeDeliverDecision<T>): Promise<NodeRemindUpdate<T>> {
    return await locked((state) => {
        const ledger = readRemindLedger(state)
        const notify = readRemindSwitch(state)
        if (ledger.kind === 'unreadable' || notify.kind === 'unreadable') {
            return 'unreadable'
        }
        const decision = decide({ arms: countedArms(state), ledger: ledger.ledger, notify: notify.notify })
        if (decision.record === null) {
            return { next: null, result: decision.result }
        }
        const nextLedger = transitionLedger(ledger.ledger, decision.record.id, decision.record.record)
        if (nextLedger === null) {
            return { next: null, result: decision.result }
        }
        const next = copyOwn(state)
        setOwn(next, 'ledger', nextLedger)
        return { next, result: decision.result }
    })
}

/**
 * The restore's Node clear: empties `arms` and keeps `ledger`, `remind` and unknown members. A no-op `ok:true` where no Node
 * store exists, where the key is absent and where the store is unreadable (it is kept byte for byte; the baseline stamp already
 * voids every arm in it). It holds no seal of its own: the caller has sealed the schedule state first.
 */
export async function clearRemindArmsForRestore(): Promise<NodeRemindClear> {
    try {
        const store = localStore()
        const locks = lockManager()
        if (store === null || locks === null || !await nodeStoreAvailable()) {
            return { ok: true }
        }
        const outcome = await locks.request(REMIND_NODE_LOCK, { mode: 'exclusive' }, async (): Promise<NodeRemindClear> => {
            try {
                const decoded = readStored(store)
                if (decoded.kind !== 'loaded') {
                    return { ok: true }
                }
                const next = copyOwn(decoded.raw)
                setOwn(next, 'arms', Object.create(null) as StateObject)
                store.setItem(REMIND_NODE_KEY, JSON.stringify(next))
                return { ok: true }
            } catch (error) {
                console.error('Reminders: Failed to clear the Node arm store:', error)
                return { ok: false, detail: error instanceof Error ? error.message : String(error) }
            }
        })
        return outcome
    } catch (error) {
        console.error('Reminders: Failed to clear the Node arm store:', error)
        return { ok: false, detail: error instanceof Error ? error.message : String(error) }
    }
}

/** Calls `onChange` when another tab changes the store (a `storage` event for this key, or a cleared storage). */
export function subscribeRemindStore(onChange: () => void): () => void {
    if (typeof globalThis.addEventListener !== 'function') {
        return () => { }
    }
    const handler = (event: Event): void => {
        const key = (event as StorageEvent).key
        if (key === null || key === REMIND_NODE_KEY) {
            onChange()
        }
    }
    globalThis.addEventListener('storage', handler)
    return () => globalThis.removeEventListener('storage', handler)
}
