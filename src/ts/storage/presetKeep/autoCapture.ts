import { untrack } from 'svelte'
import { recordCaughtError } from '../../caughtErrors'
import { DBState } from '../../stores.svelte'
import { savedPresetFor, type botPreset } from '../database.svelte'
import { setBeforeInactivePresetWrite, setPresetSwitchHook } from '../presetOverwriteHook'
import { activeVisitId, setActiveSlotWriteHandler, takeVisitFirstChange } from '../presetSlotSync.svelte'
import { plainObject } from '../store2/codec/normalize'
import type { PresetKeepStore } from './adapter'
import { armQuiet, cancelQuiet, clearStudio, resetAutoStateForTests, studioFlagTaken, takeStudio } from './autoState'
import { liveIdSet, type CaptureEntry } from './core'
import { keepStoreWithin, resolveKeepTarget } from './deleteFlow'
import type { PointKind } from './layout'

/**
 * The automatic captures: the first writing pass of a visit, the first Studio write into a preset that is not active, and
 * one quiet point per preset ten minutes after its last write. Every capture is started, never awaited, and non-strict: a
 * lost point never blocks or undoes the edit. Every entry handed to `start` is a private plain copy made by its producer,
 * so a later mutation of the live preset cannot reach a capture that is still waiting for the store.
 */

/** The open store, once one resolved; dropped when a capture on it rejects. */
let ready: PresetKeepStore | null = null
/** Bumped by the test reset, so a warm-up or open that was already in flight cannot set `ready` afterwards. */
let generation = 0

function entryOf(pid: string, kind: PointKind, slot: botPreset): CaptureEntry {
    return { pid, kind, name: slot.name, slot, skipIfSame: true }
}

function privateCopy(slot: unknown): botPreset {
    return plainObject(slot, 'preset') as unknown as botPreset
}

/** Opens the keep store ahead of the first pass. Records nothing: a store that cannot open is reported when a capture needs it. */
export function warmKeepStore(): void {
    const own = generation
    void keepStoreWithin()
        .then((store) => {
            if (store !== null && own === generation) {
                ready = store
            }
        })
        .catch(() => { })
}

interface CaptureContext {
    now: number
    liveIds: ReadonlySet<string>
}

function contextNow(): CaptureContext {
    return { now: Date.now(), liveIds: liveIdSet(DBState.db.botPresets) ?? new Set<string>() }
}

function captureOn(store: PresetKeepStore, entries: readonly CaptureEntry[], context: CaptureContext): Promise<unknown> {
    try {
        return store.capture(entries, { ...context, protect: [] })
    } catch (error) {
        return Promise.reject(error)
    }
}

/** The capture through a store opened now: a store that cannot open and a rejection are recorded as lost points. */
function captureCold(entries: readonly CaptureEntry[], context: CaptureContext): void {
    const own = generation
    void keepStoreWithin()
        .then((store) => {
            if (store === null) {
                recordCaughtError('presetKeep.auto', new Error('The preset keep store is unavailable; an automatic point was not kept.'))
                return null
            }
            if (own === generation) {
                ready = store
            }
            return captureOn(store, entries, context)
        })
        .catch((error) => recordCaughtError('presetKeep.auto', error))
}

function start(entries: readonly CaptureEntry[]): void {
    untrack(() => {
        const context = contextNow()
        const store = ready
        if (store === null) {
            captureCold(entries, context)
            return
        }
        void captureOn(store, entries, context).catch(() => {
            if (ready === store) {
                ready = null
            }
            captureCold(entries, context)
        })
    })
}

/** The handler of a writing pass: the first one of a visit hands out the pre-write slot; every one restarts the quiet timer. */
function passHandler(id: string, firstChange: botPreset | null): void {
    if (firstChange !== null) {
        start([entryOf(id, 'firstChange', firstChange)])
    }
    armQuiet(id, () => fireQuiet(id))
}

/** The handler of the first Studio write into a non-active preset of a visit; every write restarts the quiet timer. */
function studioHandler(id: string, slot: unknown): void {
    // The copy reads the whole slot: untracked, so a caller inside an effect gains no dependency on it.
    untrack(() => {
        try {
            if (!studioFlagTaken(id)) {
                const copy = privateCopy(slot)
                takeStudio(id)
                start([entryOf(id, 'firstChange', copy)])
            }
        } finally {
            armQuiet(id, () => fireQuiet(id))
        }
    })
}

function idOrNull(value: unknown): string | null {
    return typeof value === 'string' && value !== '' ? value : null
}

/** A switch cancels the quiet timer and frees the Studio flag of both presets; a tap on the active preset changes nothing. */
function switchHandler(listFrom: unknown, to: unknown): void {
    const from = activeVisitId() ?? idOrNull(listFrom)
    const incoming = idOrNull(to)
    if (from === incoming) {
        return
    }
    for (const pid of [from, incoming]) {
        if (pid !== null) {
            cancelQuiet(pid)
            clearStudio(pid)
        }
    }
}

function fireQuiet(pid: string): void {
    try {
        clearStudio(pid)
        const db = DBState.db
        const target = resolveKeepTarget(db, pid)
        if (target === null) {
            return
        }
        const entries: CaptureEntry[] = []
        if (target.active) {
            const take = takeVisitFirstChange(pid)
            if (take !== null) {
                entries.push(entryOf(pid, 'firstChange', take.copy))
            }
            entries.push(entryOf(pid, 'quiet', privateCopy(savedPresetFor(db, target.slot))))
        } else {
            entries.push(entryOf(pid, 'quiet', privateCopy(target.slot)))
        }
        start(entries)
    } catch (error) {
        recordCaughtError('presetKeep.auto', error)
    }
}

/** Registers the automatic captures on the save path, the Studio adapter and the preset switch. */
export function registerAutoCapture(): void {
    setActiveSlotWriteHandler(passHandler)
    setBeforeInactivePresetWrite(studioHandler)
    setPresetSwitchHook(switchHandler)
    warmKeepStore()
}

export function resetAutoCaptureForTests(): void {
    generation++
    ready = null
    setActiveSlotWriteHandler(null)
    setBeforeInactivePresetWrite(null)
    setPresetSwitchHook(null)
    resetAutoStateForTests()
}
