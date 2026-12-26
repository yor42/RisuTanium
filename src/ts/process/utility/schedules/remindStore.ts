import { subscribeRemindNative } from 'src/ts/android/remindHost'
import {
    claimNodeDeliver, readNodeRemind, subscribeRemindStore, updateNodeRemind, writeNodeArm, type NodeDeliverDecision, type NodeDeliverView,
    type NodeRemindRefusal,
} from './remindArmsLocal'
import { readRemindLedger, readRemindSwitch, transitionLedger } from './remindLedger'
import {
    patchScheduleState, writeScheduleArm, type ScheduleArm, type ScheduleStateObject, type ScheduleStatePatch,
} from './scheduleState'

/**
 * The one door of the reminder code to the device-local reminder members (arms, ledger, switch). The Tauri page keeps them in
 * the schedule state file (`patchScheduleState`, `writeScheduleArm`), the Node page in its own browser's store
 * (`remindArmsLocal`); a page with neither has no store and every write is refused as `unsupported`. The commands and the timer
 * call only this module, so neither knows which store it is talking to.
 */

export type RemindRefusal = NodeRemindRefusal
export type RemindStoreUpdate<T> = { ok: true, result: T } | { ok: false, reason: RemindRefusal }
export type RemindArmWrite = { ok: true } | { ok: false, reason: RemindRefusal }
export type RemindDeliverView = NodeDeliverView
export type RemindDeliverDecision<T> = NodeDeliverDecision<T>

/**
 * What the store holds now. `none`: this page has no store (a Node page that is not secure, a page with no byte store);
 * `unreadable`: the arm store is kept as stored and nothing in it counts; `sealed`: a restore holds the clear. `ledger` and
 * `notify` are `null` when that member alone is unreadable.
 */
export type RemindSnapshot =
    | {
        mode: 'none' | 'unreadable' | 'sealed'
        /** An `unreadable` answer of a read that failed this time: the file itself may be fine. */
        passing?: true
    }
    | {
        mode: 'ok'
        arms: ReadonlyMap<string, ScheduleArm>
        ledger: Readonly<Record<string, unknown>> | null
        notify: boolean | null
    }

type StoreKind = 'tauri' | 'node' | 'none'

/** The page's byte store module, loaded on demand and once, so concurrent callers share one load. */
let appStoreLoad: Promise<typeof import('src/ts/storage/store/appStore')> | null = null

async function storeKind(): Promise<StoreKind> {
    try {
        appStoreLoad ??= import('src/ts/storage/store/appStore')
        const kind = await (await appStoreLoad).getAppStoreKind()
        return kind === 'tauri' || kind === 'node' ? kind : 'none'
    } catch {
        appStoreLoad = null
        return 'none'
    }
}

/** The well-formed arms of a state object; an entry that is not one reads unarmed. */
export function armsOfState(state: Readonly<ScheduleStateObject>): Map<string, ScheduleArm> {
    const out = new Map<string, ScheduleArm>()
    const arms = state.arms
    if (typeof arms === 'object' && arms !== null && !Array.isArray(arms)) {
        const record = arms as Record<string, unknown>
        for (const id of Object.keys(record)) {
            const arm = record[id]
            if (typeof arm === 'object' && arm !== null && !Array.isArray(arm)) {
                const { hv, hash, at } = arm as Record<string, unknown>
                if (hv === 1 && typeof hash === 'string' && typeof at === 'number' && Number.isFinite(at)) {
                    out.set(id, { hv: 1, hash, at })
                }
            }
        }
    }
    return out
}

function emptyLedger(): Readonly<Record<string, unknown>> {
    return Object.create(null) as Record<string, unknown>
}

export async function readRemindSnapshot(): Promise<RemindSnapshot> {
    const kind = await storeKind()
    if (kind === 'node') {
        const read = await readNodeRemind()
        if (read.mode === 'loaded') {
            return {
                mode: 'ok', arms: read.arms,
                ledger: read.ledger.kind === 'ok' ? read.ledger.ledger : null,
                notify: read.notify.kind === 'ok' ? read.notify.notify : null,
            }
        }
        if (read.mode === 'absent') {
            return { mode: 'ok', arms: read.arms, ledger: emptyLedger(), notify: true }
        }
        return { mode: read.mode === 'unreadable' ? 'unreadable' : 'none' }
    }
    if (kind === 'none') {
        return { mode: 'none' }
    }
    const answer = await patchScheduleState((state) => {
        const ledger = readRemindLedger(state)
        const notify = readRemindSwitch(state)
        return {
            patch: null,
            result: {
                arms: armsOfState(state),
                ledger: ledger.kind === 'ok' ? ledger.ledger : null,
                notify: notify.kind === 'ok' ? notify.notify : null,
            },
        }
    })
    if (answer.ok === true) {
        return { mode: 'ok', ...answer.result }
    }
    if (answer.reason === 'sealed') {
        return { mode: 'sealed' }
    }
    if (answer.reason === 'failed') {
        return { mode: 'unreadable', passing: true }
    }
    return { mode: answer.reason === 'unsupported' ? 'none' : 'unreadable' }
}

/** Sets or removes (`null`) the arm of `id` in whichever store this page has. */
export async function writeRemindArm(id: string, arm: ScheduleArm | null): Promise<RemindArmWrite> {
    const kind = await storeKind()
    if (kind === 'node') {
        const written = await writeNodeArm(id, arm)
        return written.ok === true ? { ok: true } : written
    }
    if (kind === 'none') {
        return { ok: false, reason: 'unsupported' }
    }
    return await writeScheduleArm(id, arm)
}

/** One read-modify-write on the ledger, the switch or an unknown member (never `arms`), as one step of the store's chain or lock. */
export async function updateRemindState<T>(
    step: (state: Readonly<ScheduleStateObject>) => { patch: ScheduleStatePatch | null, result: T },
): Promise<RemindStoreUpdate<T>> {
    const kind = await storeKind()
    if (kind === 'node') {
        return await updateNodeRemind(step)
    }
    if (kind === 'none') {
        return { ok: false, reason: 'unsupported' }
    }
    return await patchScheduleState(step)
}

type Delivered<T> = { refused: true } | { refused: false, value: T }

/**
 * The deliver step: inside one step of the store's chain (Tauri) or one callback under its lock (Node) it re-reads the arms,
 * the ledger and the switch, runs `decide` (synchronous; it posts) and writes the record it answers. An unreadable ledger or
 * switch refuses and `decide` never runs. A refused or failed write answers `ok:false` after `decide`'s own effects, so a
 * caller that posts keeps its own record of the post.
 */
export async function claimRemindDeliver<T>(
    decide: (view: RemindDeliverView) => RemindDeliverDecision<T>,
): Promise<RemindStoreUpdate<T>> {
    const kind = await storeKind()
    if (kind === 'node') {
        return await claimNodeDeliver(decide)
    }
    if (kind === 'none') {
        return { ok: false, reason: 'unsupported' }
    }
    const answer = await patchScheduleState((state): { patch: ScheduleStatePatch | null, result: Delivered<T> } => {
        const ledger = readRemindLedger(state)
        const notify = readRemindSwitch(state)
        if (ledger.kind === 'unreadable' || notify.kind === 'unreadable') {
            return { patch: null, result: { refused: true } }
        }
        const decision = decide({ arms: armsOfState(state), ledger: ledger.ledger, notify: notify.notify })
        if (decision.record === null) {
            return { patch: null, result: { refused: false, value: decision.result } }
        }
        const next = transitionLedger(ledger.ledger, decision.record.id, decision.record.record)
        return {
            patch: next === null ? null : { set: { ledger: next } },
            result: { refused: false, value: decision.result },
        }
    })
    if (answer.ok === false) {
        return answer
    }
    const delivered = answer.result
    return delivered.refused === true ? { ok: false, reason: 'unreadable' } : { ok: true, result: delivered.value }
}

/**
 * Calls `onChange` when another tab changes the Node store, or when a round with the Android host changes what the states rest
 * on. A Tauri desktop page has no other writer and never calls it.
 */
export function subscribeRemindChanges(onChange: () => void): () => void {
    const stopStore = subscribeRemindStore(onChange)
    const stopNative = subscribeRemindNative(onChange)
    return () => {
        stopStore()
        stopNative()
    }
}
