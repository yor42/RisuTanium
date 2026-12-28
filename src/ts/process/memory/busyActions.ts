/**
 * Chat-less actions that write data and must not be cut off by a page reload,
 * plus the in-flight counters of the write choke points. Separate from
 * `chatOrigin.ts`: an action here has no chat to name, and an entry there warns
 * in the delete dialogs.
 *
 * An import-side action registers when its write phase starts (after a file
 * picker has delivered its files, never when the picker opens: a cancelled
 * picker never resolves) and ends in a `finally`. An export registers before its
 * pre-dialog reads. While an export waits on an Android save dialog, which may
 * never answer, its entry is marked (`beginDialogWait`): the refusals of
 * user-started actions pass `ignoreDialogWaits` and skip a marked entry, while
 * every other reader, the in-flight token and `busyKinds()` still count it. A
 * stale entry otherwise only ever answers "busy".
 *
 * The entries, their ages and the recent history can be read through
 * `window.__risuTaniumBusy` (kinds, times and counts only, never content).
 */

import { writable } from 'svelte/store'
import { beginInFlight, inFlightKinds, type InFlightKind } from '../inFlightWork'
import { holdKeepScreenOn } from '../../android/keepScreenOn'
import { holdRestoreTone } from '../../android/restoreTone'

/** Names the kind of work in an entry, so entries can be told apart. */
export type BusyKind =
    | 'charImage' | 'charEmotion' | 'groupImage' | 'assetAdd' | 'imageAdd'
    | 'import' | 'export' | 'backupSave' | 'backupLoad' | 'cleanup'
    | 'hypaBulk' | 'mcpWrite' | 'themePack' | 'skillLibrary' | 'sync'

export interface BusyEndedRecord {
    kind: BusyKind
    startedAt: number
    endedAt: number
    durationMs: number
    /** How long the entry spent marked as waiting on a save dialog. */
    dialogMs: number
}

export interface BusySnapshot {
    now: number
    /** How many entries were ever begun in this page life. */
    begun: number
    /** Live entries in begin order. */
    entries: { kind: BusyKind, startedAt: number, ageMs: number, awaitingDialogMs: number | null }[]
    /** The newest ended entries, oldest first, at most `BUSY_HISTORY_LIMIT`. */
    recent: BusyEndedRecord[]
    inFlight: InFlightKind[]
    chokePoints: Record<ChokePoint, number>
}

export interface BusyHandle {
    readonly kind: BusyKind
    /** Idempotent: a second call does nothing. */
    end(): void
}

const entries = new Set<BusyHandle>()

/**
 * A line saying a backup load was refused while other registered work ran. The
 * wait and progress alerts show it under their message until the last entry
 * ends, so the job's next progress write cannot hide the refusal.
 */
export const busyRefusalLine = writable<string | null>(null)

// Every entry also holds an in-flight token, so the page stays alive while a
// data action runs. The max age is a backstop for a stale entry (see above); the
// write choke points are not mirrored.
const BUSY_TOKEN_MAX_AGE_MS = 2 * 60 * 60 * 1000
// A backup restore of a large library runs for hours, so its token outlives the common backstop: an expired token
// would drop the foreground notice silently while the copy goes on. The system's own foreground-service limit still
// applies and the keep-alive consumer reports it.
const RESTORE_TOKEN_MAX_AGE_MS = 24 * 60 * 60 * 1000
const inFlightTokens = new Map<BusyHandle, () => void>()
// A backup restore and a Sync keep the Android screen on while their entry is open: the work is page-driven, and a
// screen-off run stalls.
const screenHolds = new Map<BusyHandle, () => void>()
// A backup load that copies files inside the page also plays the inaudible keep-alive tone (`playToneForPageCopy`), so the
// page keeps running while hidden. A copy made by the native job holds none: the tone takes the phone's audio focus. The
// tone only helps the load run: a refused or failed tone never changes the entry, its token or its screen hold.
const toneHolds = new Map<BusyHandle, () => void>()

// Diagnostic bookkeeping only: it never feeds a busy answer. Start times live
// beside the handle so `BusyHandle` stays `{ kind, end }`.
export const BUSY_HISTORY_LIMIT = 20
const startedAtByHandle = new Map<BusyHandle, number>()
const recentEnded: BusyEndedRecord[] = []
let begunCount = 0

// Entries waiting on an Android save dialog, with the time the wait began. Whether an entry is marked is always read
// from this map, never counted by size, so an end() that finds a mark cannot leave a count behind.
const dialogMarks = new Map<BusyHandle, number>()
// Time already spent marked, closed marks only; the open mark is added when it closes.
const dialogMsByHandle = new Map<BusyHandle, number>()

function closeDialogMark(handle: BusyHandle): void {
    const markedAt = dialogMarks.get(handle)
    if (markedAt === undefined) {
        return
    }
    dialogMarks.delete(handle)
    dialogMsByHandle.set(handle, (dialogMsByHandle.get(handle) ?? 0) + (Date.now() - markedAt))
}

export function beginBusy(kind: BusyKind): BusyHandle {
    const handle: BusyHandle = {
        kind,
        end: () => {
            closeDialogMark(handle)
            const startedAt = startedAtByHandle.get(handle)
            if (startedAt !== undefined) {
                // Only the first effective end is recorded; a second call finds no start time.
                startedAtByHandle.delete(handle)
                const endedAt = Date.now()
                recentEnded.push({ kind, startedAt, endedAt, durationMs: endedAt - startedAt, dialogMs: dialogMsByHandle.get(handle) ?? 0 })
                if (recentEnded.length > BUSY_HISTORY_LIMIT) {
                    recentEnded.splice(0, recentEnded.length - BUSY_HISTORY_LIMIT)
                }
            }
            dialogMsByHandle.delete(handle)
            entries.delete(handle)
            // The line is cleared once no entry that could clear it later remains: a marked entry may never end.
            if (!isBusy({ ignoreDialogWaits: true })) {
                busyRefusalLine.set(null)
            }
            const releaseScreen = screenHolds.get(handle)
            if (releaseScreen) {
                screenHolds.delete(handle)
                releaseScreen()
            }
            const releaseTone = toneHolds.get(handle)
            if (releaseTone) {
                toneHolds.delete(handle)
                releaseTone()
            }
            const endToken = inFlightTokens.get(handle)
            if (endToken) {
                inFlightTokens.delete(handle)
                endToken()
            }
        },
    }
    entries.add(handle)
    startedAtByHandle.set(handle, Date.now())
    begunCount += 1
    inFlightTokens.set(handle, kind === 'backupLoad'
        ? beginInFlight('restore', { maxAgeMs: RESTORE_TOKEN_MAX_AGE_MS })
        : beginInFlight('busy', { maxAgeMs: BUSY_TOKEN_MAX_AGE_MS }))
    if (kind === 'backupLoad' || kind === 'sync') {
        screenHolds.set(handle, holdKeepScreenOn())
    }
    return handle
}

/**
 * Takes the keep-alive tone for a restore that is about to copy files inside the page; `end()` of the handle releases it.
 * Only a registered `backupLoad` entry that holds no tone yet takes one; any other call does nothing.
 */
export function playToneForPageCopy(handle: BusyHandle): void {
    if (handle.kind !== 'backupLoad' || !entries.has(handle) || toneHolds.has(handle)) {
        return
    }
    toneHolds.set(handle, holdRestoreTone())
}

/**
 * Whether any action is registered. A refusal made by an action that is itself
 * registered passes its own handle as `except`, so it does not refuse itself. A
 * refusal of a user-started action passes `ignoreDialogWaits`, which skips the
 * entries marked by `beginDialogWait`. With no option the answer counts every entry.
 */
export function isBusy(options: { except?: BusyHandle, ignoreDialogWaits?: boolean } = {}): boolean {
    for (const entry of entries) {
        if (entry === options.except) {
            continue
        }
        if (options.ignoreDialogWaits === true && dialogMarks.has(entry)) {
            continue
        }
        return true
    }
    return false
}

/**
 * Marks `handle` as waiting on an Android save dialog until the returned function is called (once only) or the entry
 * ends. A handle that is not registered is ignored. Marking can leave no unmarked entry that would clear the refusal
 * line later, so it clears the line then.
 */
export function beginDialogWait(handle: BusyHandle): () => void {
    if (!entries.has(handle) || dialogMarks.has(handle)) {
        return () => { }
    }
    dialogMarks.set(handle, Date.now())
    if (!isBusy({ ignoreDialogWaits: true })) {
        busyRefusalLine.set(null)
    }
    let ended = false
    return () => {
        if (ended) {
            return
        }
        ended = true
        closeDialogMark(handle)
    }
}

export function busyKinds(): BusyKind[] {
    return [...entries].map((entry) => entry.kind)
}

/** Runs `work` registered as `kind`, handing it the entry; the entry ends however `work` settles. */
export async function withBusy<T>(kind: BusyKind, work: (handle: BusyHandle) => Promise<T>): Promise<T> {
    const handle = beginBusy(kind)
    try {
        return await work(handle)
    } finally {
        handle.end()
    }
}

export type ChokePoint = 'asset' | 'inlay' | 'coldStorage' | 'pluginBridge'

const inFlightByPoint: Record<ChokePoint, number> = { asset: 0, inlay: 0, coldStorage: 0, pluginBridge: 0 }

/** Counts one write in flight at `point`; the returned function ends it once. */
export function beginChokePoint(point: ChokePoint): () => void {
    inFlightByPoint[point] += 1
    let ended = false
    return () => {
        if (ended) {
            return
        }
        ended = true
        inFlightByPoint[point] -= 1
    }
}

/**
 * Gives back one count of `point` until the returned function takes it again (once only), for a counted write that waits
 * and has not begun to write. With no count to give back it does nothing, and so does the returned function.
 *
 * Only the plugin store gate (`plugins/pluginStoreGate.ts`) may call it. Every other caller of a choke point counts a
 * write that is running, and hiding it would let a commit land beside it.
 */
export function pauseChokePoint(point: 'pluginBridge'): () => void {
    if (inFlightByPoint[point] === 0) {
        return () => { }
    }
    inFlightByPoint[point] -= 1
    let resumed = false
    return () => {
        if (resumed) {
            return
        }
        resumed = true
        inFlightByPoint[point] += 1
    }
}

export function chokePointInFlight(point: ChokePoint): number {
    return inFlightByPoint[point]
}

export function anyChokePointInFlight(): boolean {
    return inFlightByPoint.asset + inFlightByPoint.inlay + inFlightByPoint.coldStorage + inFlightByPoint.pluginBridge > 0
}

/** What a plugin's visible panel is: the iframe element, whose own state says whether it is still shown. */
export interface PluginPanelHandle {
    readonly isConnected: boolean
    readonly style: { readonly display: string }
}

const shownPluginPanels = new Set<PluginPanelHandle>()
let pluginPanelShownCount = 0

/** Records that a plugin's panel was shown, until `markPluginPanelHidden` or the panel leaves the page. */
export function markPluginPanelShown(panel: PluginPanelHandle): void {
    shownPluginPanels.add(panel)
    pluginPanelShownCount += 1
}

/** How many times a plugin panel was shown in this page life, hidden again or not: a reader that saw a lower count knows a panel was shown since. */
export function getPluginPanelShownCount(): number {
    return pluginPanelShownCount
}

export function markPluginPanelHidden(panel: PluginPanelHandle): void {
    shownPluginPanels.delete(panel)
}

/** True while any plugin panel is shown. A panel removed from the page, or hidden by its own style, does not count. */
export function isPluginPanelOpen(): boolean {
    for (const panel of shownPluginPanels) {
        if (!panel.isConnected || panel.style.display === 'none') {
            shownPluginPanels.delete(panel)
        }
    }
    return shownPluginPanels.size > 0
}

/** A fresh JSON-serialisable copy: kinds, times and counts only, never content. */
export function busySnapshot(): BusySnapshot {
    const now = Date.now()
    return {
        now,
        begun: begunCount,
        entries: [...entries].map((entry) => {
            const startedAt = startedAtByHandle.get(entry) ?? now
            const markedAt = dialogMarks.get(entry)
            return { kind: entry.kind, startedAt, ageMs: now - startedAt, awaitingDialogMs: markedAt === undefined ? null : now - markedAt }
        }),
        recent: recentEnded.map((record) => ({ ...record })),
        inFlight: inFlightKinds(),
        chokePoints: { ...inFlightByPoint },
    }
}

declare global {
    interface Window {
        readonly __risuTaniumBusy?: BusySnapshot
    }
}

// Always on: a build-time measurement gate would hide it from a release build.
// A getter without a setter, so a page script cannot replace it.
if (typeof window !== 'undefined') {
    Object.defineProperty(window, '__risuTaniumBusy', {
        configurable: true,
        enumerable: false,
        get: () => busySnapshot(),
    })
}

export function resetBusyActionsForTest(): void {
    for (const endToken of inFlightTokens.values()) {
        endToken()
    }
    inFlightTokens.clear()
    for (const releaseTone of toneHolds.values()) {
        releaseTone()
    }
    toneHolds.clear()
    startedAtByHandle.clear()
    dialogMarks.clear()
    dialogMsByHandle.clear()
    recentEnded.length = 0
    begunCount = 0
    entries.clear()
    busyRefusalLine.set(null)
    inFlightByPoint.asset = 0
    inFlightByPoint.inlay = 0
    inFlightByPoint.coldStorage = 0
    inFlightByPoint.pluginBridge = 0
    shownPluginPanels.clear()
    pluginPanelShownCount = 0
}
