/**
 * Puts a module that this page holds in full back as the stub the acknowledged store holds for it, so the module's body
 * leaves memory until it is used again.
 *
 * Put-back runs only on a page with a registered residency, and only where archiving is on at the block format version
 * (the switch the character put-back uses); with none it does nothing.
 *
 * A module becomes a candidate in two ways: an explicit nomination (`nominateModuleForPutBack`, answered with what
 * became of it), and the idle trigger, which runs when the selected character or the chat it has open changes and offers
 * every resident module the boot would have left as a stub (a unique id, not in use). Every check is repeated in `fire`,
 * which runs right after a save iteration committed: only then does the acknowledged encoding hold what the residency
 * holds.
 *
 * What decides is the residency's module verdict against the acknowledged encoding: `clean` means the next pass would
 * reuse the module's unit and carry its lists, so an edited module whose edit has been saved is clean too. The verdict, the
 * stub minted from the very entry it judged and the swap run in one synchronous task: an edit between them would be lost.
 * A fire swaps at most one module. A dirty module is judged again at a later commit, at most `MAX_DIRTY_VERDICTS` times.
 *
 * A module is in use, and is never swapped, while the selected or the previous selection (character and chat) references
 * it by id, by namespace or through the global lists, while a hold is open on it (`moduleHolds.ts`) or a load of it is in
 * flight. A fire waits while the page is busy, a plugin bridge call is in flight or any reply work is registered, since
 * those keep module objects across awaits without a hold.
 */

import { get } from 'svelte/store'
import { untrack } from 'svelte'
import { DBState, selectedCharID } from '../../stores.svelte'
import { afterNextSaveCommit } from '../../globalApi.svelte'
import { isModuleStub } from '../../storage/moduleStub'
import { uniqueIdHandles } from '../../storage/store2/codec/modules'
import { moduleHeld } from '../../storage/store2/moduleHolds'
import { moduleStubOf } from '../../storage/store2/moduleStubMatch'
import type { Residency } from '../../storage/store2/residency'
import { getResidency } from '../../storage/store2/residencyActive'
import { noteStoredRetained } from '../../plugins/moduleStubWrite'
import { findChaIdHolders } from '../coldRetained'
import { createRunSubject, isWorkInProgress, originOf } from '../chatOrigin'
import { refreshModules, type RisuModule } from '../modules'
import { moduleFlightActive } from '../moduleLoader'
import { moduleRefIdsOf } from '../moduleRefList'
import { matchesModuleRef, referencedModuleIds } from '../moduleRefs'
import { watchSelectedChat } from '../previewSelectionWatch.svelte'
import { anyChokePointInFlight, isBusy } from './busyActions'
import { putBackMayRun } from './characterPutBack'
import { startQuietTrigger, type QuietTrigger } from './putBackQuiet'

/** One `fire` swaps at most one module and judges at most this many. It always starts the first verdict, so a stalled thread cannot make a fire judge nothing; `MAX_FIRE_MS` bounds starting any further one. */
const MAX_VERDICTS_PER_FIRE = 3
const MAX_FIRE_MS = 8

/** A module whose stored unit is larger than this is judged only when the page is quiet. */
const LARGE_BYTES = 1024 * 1024

/** Dirty verdicts a module may collect before the put-back leaves it loaded; a selection that uses it starts the count again. */
const MAX_DIRTY_VERDICTS = 3

/**
 * What became of a nomination. `swapped` is the only outcome that left the module unloaded besides `not-loaded` (it was a
 * stub already); every other outcome means it stayed loaded or is gone.
 */
export type ModulePutBackOutcome =
    | 'swapped'
    | 'not-loaded'
    | 'gone'
    | 'in-use'
    | 'dirty'
    | 'unprovable'
    | 'not-running'

interface SelectionPair {
    chaId: string
    chatId: string
}

/** The module ids waiting for the next commit; checked again, in full, when it comes. */
const pending = new Set<string>()
/** The large candidates, which wait for the quiet trigger instead of the next commit. */
const deferredLarge = new Set<string>()
/** The dirty verdicts each module has had since it was last in use. */
const dirtyVerdicts = new Map<string, number>()
/** The nominations waiting for an id's outcome. */
const waiters = new Map<string, Array<(outcome: ModulePutBackOutcome) => void>>()
let quiet: QuietTrigger | null = null
let currentPair: SelectionPair | null = null
let previousPair: SelectionPair | null = null
let armed = false

/** Takes `id` out of the waiting sets and answers every nomination waiting for it. */
function leave(id: string, outcome: ModulePutBackOutcome): void {
    pending.delete(id)
    deferredLarge.delete(id)
    const settled = waiters.get(id)
    if (settled !== undefined) {
        waiters.delete(id)
        for (const settle of settled) {
            settle(outcome)
        }
    }
}

function clearPending(outcome: ModulePutBackOutcome): void {
    for (const id of new Set([...pending, ...deferredLarge, ...waiters.keys()])) {
        leave(id, outcome)
    }
}

function arm(): void {
    if (!armed) {
        armed = true
        afterNextSaveCommit(fire)
    }
}

function armQuiet(): void {
    quiet?.arm()
}

/** Asks for the quiet trigger once the next commit has landed: nothing guarantees one, but a swap always makes one. */
function armQuietAfterCommit(): void {
    afterNextSaveCommit(armQuiet)
}

function fire(): void {
    armed = false
    const residency = getResidency()
    if (residency === null) {
        clearPending('not-running')
        return
    }
    runFire(residency, false)
}

/** The quiet trigger's callback: the fire over the large candidates. */
function fireQuiet(): void {
    const residency = getResidency()
    if (residency === null) {
        clearPending('not-running')
        return
    }
    runFire(residency, true)
}

function selectionPair(index: number): SelectionPair | null {
    const character = DBState.db?.characters?.[index]
    const chaId = character?.chaId
    const chatId = Array.isArray(character?.chats) ? character.chats[character.chatPage]?.id : undefined
    return typeof chaId === 'string' && chaId !== '' && typeof chatId === 'string' && chatId !== '' ? { chaId, chatId } : null
}

/** The ids the previous (character, chat) selection references: the set a return to it would load. */
function previousRefIds(): string[] {
    if (previousPair === null) {
        return []
    }
    const holders = findChaIdHolders(previousPair.chaId)
    if (holders.length !== 1) {
        return []
    }
    const character = DBState.db.characters[holders[0]]
    const chat = Array.isArray(character.chats) ? character.chats.find(held => held?.id === previousPair?.chatId) : undefined
    if (chat === undefined) {
        return referencedModuleIds({ character })
    }
    const origin = originOf(character, chat)
    return origin === null ? [] : moduleRefIdsOf(createRunSubject(origin))
}

/**
 * The ids in use by selection: what the selected chat would load (`moduleRefIdsOf`, the set `ensureSelectedModules`
 * reloads, so an unload never starts a reload) and what the previous selection would load. Both include the global lists.
 */
function selectionRefs(): Set<string> {
    const refs = new Set(moduleRefIdsOf())
    for (const id of previousRefIds()) {
        refs.add(id)
    }
    return refs
}

function inUse(slot: RisuModule, refs: ReadonlySet<string>): boolean {
    return matchesModuleRef(slot, refs) || moduleHeld(slot.id) || moduleFlightActive(slot.id)
}

/** The indexes of the list rows holding the module `id`. */
function holdersOf(id: string): number[] {
    const found: number[] = []
    const modules = DBState.db?.modules
    if (!Array.isArray(modules)) {
        return found
    }
    for (let i = 0; i < modules.length; i++) {
        if (modules[i]?.id === id) {
            found.push(i)
        }
    }
    return found
}

/** The unique-handle set of the live module list, ids read as the encode reads them. */
function liveHandlesOf(modules: readonly RisuModule[]): Set<string> {
    return uniqueIdHandles(modules.map(slot => ({ id: typeof slot?.id === 'string' ? slot.id : '' })))
}

/**
 * The fire. It judges each candidate by the residency's module verdict and swaps in the stub the acknowledged entry gives.
 * `quietRun` takes the candidates from `deferredLarge` instead of `pending`; the foreground never judges a large module.
 */
function runFire(residency: Residency, quietRun: boolean): void {
    const candidates = quietRun ? deferredLarge : pending
    const wait = quietRun ? armQuietAfterCommit : arm
    if (!putBackMayRun()) {
        clearPending('not-running')
        return
    }
    if (isBusy() || anyChokePointInFlight() || isWorkInProgress()) {
        wait()
        return
    }
    const modules = DBState.db?.modules
    if (!Array.isArray(modules)) {
        clearPending('gone')
        return
    }
    const refs = selectionRefs()
    const liveHandles = liveHandlesOf(modules)
    const startedAt = performance.now()
    let verdicts = 0
    for (const id of [...candidates]) {
        const holders = holdersOf(id)
        if (holders.length === 0) {
            leave(id, 'gone')
            continue
        }
        if (holders.length > 1) {
            leave(id, 'unprovable')
            continue
        }
        const index = holders[0]
        if (isModuleStub(modules[index])) {
            leave(id, 'not-loaded')
            continue
        }
        if (inUse(modules[index], refs)) {
            dirtyVerdicts.delete(id)
            leave(id, 'in-use')
            continue
        }
        const handle = `${id}#0`
        const stored = residency.moduleEntryOf(handle)
        if (stored === null) {
            leave(id, 'unprovable')
            continue
        }
        if (!quietRun && stored.unit[1] > LARGE_BYTES) {
            // Not a verdict: it counts toward nothing.
            pending.delete(id)
            deferredLarge.add(id)
            continue
        }
        if (verdicts >= MAX_VERDICTS_PER_FIRE || (verdicts > 0 && performance.now() - startedAt >= MAX_FIRE_MS)) {
            break
        }
        verdicts += 1
        // No await from the verdict to the swap.
        const verdict = residency.moduleVerdict(modules[index], handle, liveHandles)
        if (verdict.verdict === 'clean') {
            // The stub is the plain object the boot installs for an entry: a boundary into the typed list.
            noteStoredRetained(residency, id, verdict.entry, verdict.body)
            modules[index] = moduleStubOf(verdict.entry) as unknown as RisuModule
            refreshModules()
            dirtyVerdicts.delete(id)
            leave(id, 'swapped')
            // The slot write marks the modules, so a commit follows and the remaining candidates are judged by it.
            break
        }
        if (verdict.verdict === 'dirty') {
            const dirty = (dirtyVerdicts.get(id) ?? 0) + 1
            dirtyVerdicts.set(id, dirty)
            if (dirty >= MAX_DIRTY_VERDICTS) {
                leave(id, 'dirty')
            }
            continue
        }
        // The acknowledged encoding cannot answer for it (a shared id, an outcome not yet known): it stays loaded.
        leave(id, 'unprovable')
    }
    if (candidates.size > 0) {
        wait()
    }
    if (!quietRun && deferredLarge.size > 0) {
        armQuiet()
    }
}

/**
 * Adds every resident module the boot would have left as a stub and that is not in use to the pending set, and waits for
 * the next commit. The cheap pre-filter is an acknowledged entry under a unique id; the verdict decides the rest.
 */
function collectCandidates(): void {
    const residency = getResidency()
    const modules = DBState.db?.modules
    if (residency === null || !Array.isArray(modules) || !putBackMayRun()) {
        return
    }
    const refs = selectionRefs()
    const liveHandles = liveHandlesOf(modules)
    for (const slot of modules) {
        if (typeof slot?.id !== 'string' || isModuleStub(slot)) {
            continue
        }
        if (inUse(slot, refs)) {
            dirtyVerdicts.delete(slot.id)
            continue
        }
        const handle = `${slot.id}#0`
        if (liveHandles.has(handle) && residency.moduleEntryOf(handle) !== null && (dirtyVerdicts.get(slot.id) ?? 0) < MAX_DIRTY_VERDICTS) {
            pending.add(slot.id)
        }
    }
    if (pending.size > 0) {
        // A selection change runs the selected-character effect, which marks a pass, so a commit follows even when
        // nothing was edited.
        arm()
    }
}

function onSelectionChange(): void {
    const next = selectionPair(get(selectedCharID))
    if (next !== null && (currentPair === null || next.chaId !== currentPair.chaId || next.chatId !== currentPair.chatId)) {
        previousPair = currentPair
        currentPair = next
    }
    collectCandidates()
}

/**
 * Asks to put the module `id` back and answers what became of it. It answers at once for a page that cannot put back, a
 * module that is a stub already, gone, or in use; otherwise the answer comes with the commit that judges it. It requests
 * no save: the caller that needs the answer saves. A caller that holds the module (`acquireModule`) releases it first,
 * or the answer is `in-use`.
 */
export function nominateModuleForPutBack(id: string): Promise<ModulePutBackOutcome> {
    const residency = getResidency()
    if (residency === null || !putBackMayRun()) {
        return Promise.resolve('not-running')
    }
    const holders = holdersOf(id)
    if (holders.length === 0) {
        return Promise.resolve('gone')
    }
    if (holders.length > 1) {
        return Promise.resolve('unprovable')
    }
    const slot = DBState.db.modules[holders[0]]
    if (isModuleStub(slot)) {
        return Promise.resolve('not-loaded')
    }
    if (inUse(slot, selectionRefs())) {
        return Promise.resolve('in-use')
    }
    dirtyVerdicts.delete(id)
    return new Promise<ModulePutBackOutcome>((resolve) => {
        const held = waiters.get(id)
        if (held === undefined) {
            waiters.set(id, [resolve])
        } else {
            held.push(resolve)
        }
        pending.add(id)
        arm()
    })
}

/**
 * Starts watching the selection. Call it once, after the database is installed, on a page that saves. Returns the
 * function that stops it and answers every waiting nomination `not-running`.
 */
export function startModulePutBack(): () => void {
    currentPair = selectionPair(get(selectedCharID))
    previousPair = null
    if (getResidency() !== null) {
        quiet?.stop()
        quiet = startQuietTrigger(fireQuiet)
    }
    // The body runs untracked: the watch reports from inside an effect, which would otherwise depend on every module read here.
    const stopWatch = watchSelectedChat(() => untrack(onSelectionChange))
    return () => {
        stopWatch()
        quiet?.stop()
        quiet = null
        clearPending('not-running')
    }
}

/** Test seam: runs the quiet trigger's fire now, as an idle page would. */
export function fireModulePutBackQuietForTest(): void {
    fireQuiet()
}

/** Test seam: runs the foreground fire now, as the next commit would. */
export function fireModulePutBackForTest(): void {
    armed = false
    const residency = getResidency()
    if (residency === null) {
        clearPending('not-running')
        return
    }
    runFire(residency, false)
}

export function resetModulePutBackForTest(): void {
    quiet?.stop()
    quiet = null
    clearPending('not-running')
    deferredLarge.clear()
    dirtyVerdicts.clear()
    pending.clear()
    waiters.clear()
    currentPair = null
    previousPair = null
    armed = false
}
