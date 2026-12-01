import { language } from '../../../lang'
import { alertConfirm } from '../../alert'
import type { botPreset, Database } from '../database.svelte'
import { presetIndexById } from '../presetListOps'
import type { PresetKeepStore } from './adapter'
import { cancelQuiet, clearStudio } from './autoState'
import { withDeleteSkip } from './deleting'
import { getPresetKeepStore } from './idb'

/** How long a delete waits for the keep store to open before it names permanent loss instead. */
export const KEEP_OPEN_TIMEOUT_MS = 2000

/**
 * The keep store, or null when it cannot be opened, the open fails, or it takes longer than `ms`. The timer is
 * always cleared and the shared open is never dropped, so a slow open still serves the next caller.
 */
export async function keepStoreWithin(ms: number = KEEP_OPEN_TIMEOUT_MS): Promise<PresetKeepStore | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms)
    })
    try {
        return await Promise.race([(async () => getPresetKeepStore())().catch(() => null), timeout])
    } finally {
        clearTimeout(timer)
    }
}

/** The classic delete question, with the permanent-loss line when no store can keep a copy. */
export function deleteConfirmText(name: string, store: PresetKeepStore | null): string {
    const base = `${language.removeConfirm}${name}`
    return store ? base : `${base}\n${language.presetDeleteUnrecoverable}`
}

export interface KeepTarget {
    index: number
    slot: botPreset
    active: boolean
}

/**
 * Finds the preset a flow aims at, by id, in the list as it is now. An id-less classic preset is found by the
 * object the flow held. Null when it is gone (or, for an id, held by several entries). Call it again after every
 * await: no index, slot or active state may be carried across one.
 */
export function resolveKeepTarget(
    db: Pick<Database, 'botPresets' | 'botPresetsId'>,
    pid: string,
    held?: botPreset,
): KeepTarget | null {
    const index = pid === '' ? (held ? db.botPresets.indexOf(held) : -1) : presetIndexById(db.botPresets, pid)
    if (index === -1) {
        return null
    }
    return { index, slot: db.botPresets[index], active: Number.isInteger(db.botPresetsId) && index === db.botPresetsId }
}

export type KeepThenDelete<R> = { outcome: 'cancelled' } | { outcome: 'gone' } | { outcome: 'removed'; value: R }

/**
 * Keeps a copy of the preset, then removes it. Call it with no await after the first confirm resolved true:
 * `snapshot` runs synchronously here, immediately before `store.trash`, so the copy is the preset as it is now.
 * A null snapshot means the preset is gone: nothing is kept and `remove` does not run. With no store the first
 * confirm already named permanent loss, so `remove` runs without a copy. A failed or rejected trash asks once
 * more; cancel leaves the preset in place. `remove` is synchronous, resolves its own target and runs under
 * `withDeleteSkip`; its result is returned as is.
 */
export async function keepThenDelete<R>(args: {
    store: PresetKeepStore | null
    pid: string
    snapshot: () => botPreset | null
    remove: () => R
}): Promise<KeepThenDelete<R>> {
    const { store, pid, snapshot, remove } = args
    const preset = snapshot()
    if (preset === null) {
        return { outcome: 'gone' }
    }
    if (store) {
        let kept = false
        try {
            kept = (await store.trash({ pid, preset, now: Date.now() })).ok
        } catch {
            kept = false
        }
        if (!kept && !(await alertConfirm(language.presetDeleteStoreFailed))) {
            return { outcome: 'cancelled' }
        }
    }
    const value = withDeleteSkip(pid, remove)
    cancelQuiet(pid)
    clearStudio(pid)
    return { outcome: 'removed', value }
}
