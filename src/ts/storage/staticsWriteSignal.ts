import type { DbWriteMark } from './characterSaveMarks'

/**
 * The statics write generation: a counter the write hook's sink wrapper moves on every mark that can carry a write to
 * `db.statics`, so the store2 encoder may take the acknowledged statics unit instead of reading the whole value while
 * the number has not moved. It is `null` (unknown, so the encoder reads in full) whenever no live hook backs it.
 *
 * The classification is fail-safe: every mark kind bumps except those positively unrelated to statics, so a kind added
 * later bumps until it is classified here (the `never` assertion fails the type check for it). Going live and going off
 * each bump, so no memo formed in one period is trusted in another. The module imports only a type and writes no
 * reactive state.
 */

let generation = 0
let live = false

/** Whether `mark` can carry a write to `db.statics`. An unknown kind answers true. */
export function marksStatics(mark: DbWriteMark): boolean {
    switch (mark.kind) {
        case 'owner':
        case 'placed':
        case 'listShape':
        case 'listWhole':
            return false
        case 'setting':
            return mark.key === 'statics'
        case 'root':
        case 'fallback':
            return true
        default: {
            const unclassified: never = mark
            void unclassified
            return true
        }
    }
}

/** Called with every mark by the hook's sink wrapper. Never throws; a mark it cannot read counts as a statics write. */
export function noteStaticsWriteMark(mark: DbWriteMark): void {
    try {
        if (!marksStatics(mark)) {
            return
        }
    } catch {
        // an unreadable mark falls through to the bump
    }
    generation++
}

/** Called by the hook install with the self-check result and by the uninstall with false; either way the number moves. */
export function setStaticsSignalLive(value: boolean): void {
    live = value
    generation++
}

/** The generation while a live hook backs it; `null` otherwise. */
export function staticsWriteGeneration(): number | null {
    return live ? generation : null
}
