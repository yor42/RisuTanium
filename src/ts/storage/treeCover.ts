/**
 * What the selected-character effect tree records about its own completeness, and the questions the save loop asks of
 * it. Pure: no Svelte import, so the rules are testable without a flush.
 *
 * A counter is open from the creation of a counted effect until a run of that effect completes without a throw. It
 * records `readyAt`, the window number in which it last returned to zero (null while open or never closed). A window
 * is the span between two snapshots; `epoch` counts them, and `ready(counter, E)` says the counter was zero through the
 * whole of window E: its last zero transition happened in a window before E and nothing has reopened it since, because
 * a reopening nulls `readyAt` and a later close stamps a window number of at least E. So the answer may be read live
 * after the snapshot of window E: a counter that changed since can only turn the answer to "not ready".
 *
 * Every unknown answers "not covered": an unsealed run, a missing or swept family, an open counter, an accounting fault.
 */

/** An open count with the window it last returned to zero in. */
export interface CoverCounter {
    open: number
    readyAt: number | null
    /** Set when a close found nothing open: the counter stays open for good, so it can only cost whole encodes. */
    faulted?: boolean
}

/** One chat object's family: its own counter, and whether the family was destroyed by a sweep. */
export interface FamilyCover extends CoverCounter {
    swept: boolean
}

/** One 6b-char run over one character object. */
export interface RunCover extends CoverCounter {
    char: object
    /** Set by the last statement of the run's character branch; a run whose body threw first never covers. */
    sealed: boolean
    /** The window the run's owner teardown ran in; null while the run lives. */
    endedAt: number | null
    families: WeakMap<object, FamilyCover>
}

export function newRunCover(char: object): RunCover {
    return { char, sealed: false, open: 0, readyAt: null, endedAt: null, families: new WeakMap<object, FamilyCover>() }
}

export function newFamilyCover(): FamilyCover {
    return { open: 0, readyAt: null, swept: false }
}

/** One more open effect. Leaving zero forgets the window the counter was last ready in. */
export function openCounter(counter: CoverCounter, by = 1): void {
    if (by <= 0) {
        return
    }
    if (counter.open === 0) {
        counter.readyAt = null
    }
    counter.open += by
}

/**
 * `by` effects closed in window `epoch`. Returns false when more were closed than were open: the counter is then pinned
 * open for good and the caller reports the fault.
 */
export function closeCounter(counter: CoverCounter, epoch: number, by = 1): boolean {
    if (by <= 0) {
        return true
    }
    if (counter.open < by) {
        counter.open = 0
        counter.readyAt = null
        counter.faulted = true
        return false
    }
    counter.open -= by
    if (counter.open === 0 && counter.faulted !== true) {
        counter.readyAt = epoch
    }
    return true
}

/** True when the counter was zero through the whole of window `epoch`. */
export function ready(counter: CoverCounter, epoch: number): boolean {
    return counter.faulted !== true && counter.readyAt !== null && counter.readyAt < epoch
}

/**
 * Stage C: may the character at `slot` be carried whole in window `epoch`? Its run was complete from before the window
 * until the snapshot or the run's end in this window, and every live chat has a family the run still tracks. A run that
 * ended before the window is not accepted. After the run ended, the character is a non-selected resident: a write the
 * hook or an explicit mark attributes to it gives it evidence in that window, so it is no longer carried; a write that
 * no layer attributes is the character-just-left class, caught by the next value verdict (MC-11488, MC-11570).
 */
export function carryCovered(run: RunCover, slot: { chats?: unknown }, epoch: number): boolean {
    if (!run.sealed || !ready(run, epoch)) {
        return false
    }
    if (run.endedAt !== null && run.endedAt < epoch) {
        return false
    }
    const chats = slot.chats
    if (!Array.isArray(chats)) {
        return false
    }
    for (let i = 0; i < chats.length; i++) {
        const chat: unknown = chats[i]
        if (typeof chat !== 'object' || chat === null) {
            return false
        }
        const family = run.families.get(chat)
        if (family === undefined || family.swept) {
            return false
        }
    }
    return true
}

/** Stage B, per character: the run is sealed and alive through the snapshot of window `epoch`. */
export function narrowRun(run: RunCover, epoch: number): boolean {
    return run.sealed && (run.endedAt === null || run.endedAt > epoch)
}

/** Stage B, per chat: the chat's family is tracked, unswept and was zero through the whole of window `epoch`. */
export function chatCovered(run: RunCover, chat: object, epoch: number): boolean {
    const family = run.families.get(chat)
    return family !== undefined && !family.swept && ready(family, epoch)
}

/**
 * Stores a holder's runs. The property is not enumerable: runs hold live objects (a character proxy, WeakMaps), so a clone or
 * serialisation of a tracker or a snapshot carries data only and never fails on them.
 */
export function setCovers(holder: { covers?: RunCover[] }, runs: RunCover[] | undefined): void {
    Object.defineProperty(holder, 'covers', { value: runs, writable: true, configurable: true, enumerable: false })
}

/**
 * The one run that covers `slot`, or null when none or more than one does. `slot` must be the one present character
 * object of its id; the caller answers "not covered" for an ambiguous id.
 */
export function runOf(covers: readonly RunCover[] | undefined, slot: object): RunCover | null {
    let found: RunCover | null = null
    for (const run of covers ?? []) {
        if (run.char === slot) {
            if (found !== null) {
                return null
            }
            found = run
        }
    }
    return found
}
