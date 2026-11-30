import { liveIdSet } from './core'
import { getPresetKeepStore } from './idb'
import type { PresetKeepStore } from './adapter'

export interface BootPurgeDeps {
    getBotPresets: () => unknown
    now?: () => number
    open?: () => Promise<PresetKeepStore | null>
    /** Runs `callback` after the first paint; the default is a frame, then a timer. */
    afterPaint?: (callback: () => void) => void
}

function defaultAfterPaint(callback: () => void): void {
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
            setTimeout(callback, 0)
        })
    } else {
        setTimeout(callback, 0)
    }
}

async function purgeOnce(deps: BootPurgeDeps): Promise<void> {
    try {
        const store = await (deps.open ?? (() => getPresetKeepStore()))()
        if (store === null) {
            return
        }
        // The live ids are read after the open so they are as fresh as the purge.
        const liveIds = liveIdSet(deps.getBotPresets())
        if (liveIds === null) {
            return
        }
        const result = await store.purge({ now: (deps.now ?? Date.now)(), liveIds })
        if (!result.ok) {
            console.warn('Preset keep purge skipped: the store is unreadable')
        }
    } catch (error) {
        console.warn('Preset keep purge failed', error)
    }
}

/**
 * Drops expired Recently Deleted markers once, after the first paint. Never
 * throws and is never awaited by the caller; an absent store is silent and
 * any other failure warns once.
 */
export function schedulePresetKeepBootPurge(deps: BootPurgeDeps): void {
    try {
        ;(deps.afterPaint ?? defaultAfterPaint)(() => {
            void purgeOnce(deps)
        })
    } catch (error) {
        console.warn('Preset keep purge could not be scheduled', error)
    }
}
