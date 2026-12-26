import type { Database, character, groupChat } from '../database.svelte'
import type { toSaveType } from '../risuSave'
import { setHeldChaIdProbe } from '../characterSaveMarks'
import { createYieldBudget, yieldByMessage, yieldToEventLoop } from '../saveYield'
import { Store2PayloadTooLargeError, Store2StalePageError } from './backend/errors'
import type { Store2Read } from './backend/types'
import { isBusy } from '../../process/memory/busyActions'
import { MEASURE } from '../../process/memory/measureFlag'
import { netHeldNow, noteNetHeldTick, noteNetPassTick } from '../measureExportHold'
import { isModuleStub } from '../moduleStub'
import { isColdStub, ModuleSetUnsavableError, SharedChaIdStubError, StubRefusedError, toPlainJson, type AcknowledgedVerdict, type NarrowSpec, type SkippedItem } from './codec'
import { isUsableCharacterId } from '../characterIds'
import { carryCovered, chatCovered, narrowRun, ready, runOf, setCovers, type RunCover } from '../treeCover'
import { namesManifest, type AbandonResult, type CommitResult, type Committer } from './commit'
import { classifyCommitRead, lineIdOf, replacedStamp } from './commitKey'
import { clearAbandonedMarker, type MarkerLiveness, type MarkerOwnerProbe } from './abandonedMarker'
import type { Staging } from './owner'
import type { ConflictAnswers, ConflictChoice, ConflictRecord, GuardEntry } from './fastForward'
import type { CommitKey } from './format'
import { PreviousUnavailableError } from './deferredPrevious'
import type { Store2SaveContext } from './saveActive'
import { createSaveEncoder, type NetScan, type SavePassRequest, type SavePlan } from './saveEncoder'
import {
    beginSavePre, noteCoverState, noteLiveCheck, noteNetScan, noteNetSlice, noteNetSlotBegin, noteNetSlotEnd, noteNetSlotMs, noteNetSlotPart, noteNetSlotPassMs, noteSavePre, noteSignalAck,
    noteSignalAdopted, noteSignalKept, noteSignalPassStart, noteSignalResidents, noteSignalSkipped, noteSignalSlotClock, noteSignalUnchanged,
    noteSignalVerdict, noteStickyCarried, peekSaveMarks, type CoverState, type NetSlotReason,
} from './savePassMeter'
import { startYieldGaps, type YieldGapRecorder } from './saveYieldMeter'
import { tooLargeLabel } from './tooLargeLabel'

/**
 * The save loop of a store2 session: the loop `saveDb()` runs when a session is active. It keeps the block-profile
 * loop's marks, debounce, hide path and read-only mode, and replaces what a store2 commit makes unnecessary: the held
 * and frozen indicator, the block-era stale-copy prompts and the numbered backups.
 *
 * One pass, under the page's write lock: the marks are snapshotted and trimmed, the commit key is read as the base,
 * the base is judged (a pending attempt is adopted or left, a foreign `current` parks the loop), the pass is planned
 * over the acknowledged encoding, and the plan is committed, or skipped when it changed nothing. A pending attempt is
 * resolved against the base read before the plan is made, and nothing adopts while a plan is in flight: one task owns
 * the encoder.
 *
 * Marks are cleared only by taking the snapshot, never afterwards: a mark set while a pass runs lands in the live
 * tracker and reaches the next pass, and a snapshot that did not commit is folded back.
 */

export type PeerOffer = 'reload' | 'save-mine' | 'export-first'

/** What the person is asked when the page is parked on a commit it did not make. */
export interface PeerParkPrompt {
    reason: 'peer-commit' | 'replaced' | 'tree-replaced' | 'ff-revert'
    unsaved: boolean
    /** The default first: it always starts with 'reload'. */
    offers: readonly PeerOffer[]
    /** Why 'save-mine' is not offered, for the wording the screen chooses. */
    saveMineUnavailable?: 'node' | 'replaced' | 'carries' | 'tree-replaced'
    /** Present after a Save mine was refused in this park: the items it could not carry, named when the plan knew their names. */
    blocked?: { names: readonly string[], count: number }
    /**
     * How this park's one automatic export of the tab ended, for the wording: 'saved' means the file was handed to the
     * browser, 'not-finished' means it was declined, failed, threw or was skipped. Absent when none ran.
     */
    autoExport?: 'saved' | 'not-finished'
}

/** What a clean prompt reads when its Reload is pressed: the loop's live state, never a copy taken when it was asked. */
export interface PeerLiveState {
    /** The page is still parked; once the loop unparks, the prompt's Reload does nothing. */
    parked: boolean
    /** Edits that no commit has taken: the unsaved question belongs to the loop's `decide`. */
    dirty: boolean
    /** Typed text outside the database (composer, an open edit): a reload discards it. */
    drafts: boolean
}

/**
 * What the loop made of a Reload press on a clean prompt. `clean`: every resident character matches the acknowledged
 * encoding. `dirty`: a character differs or could not be judged in time; the page is marked unsaved and the loop asks
 * the unsaved question. `moved`: the page is no longer parked.
 */
export type ParkCheck = 'clean' | 'dirty' | 'moved'

/** The longest the loop spends judging the residents for a Reload press; an unfinished judgement counts as dirty. */
export const PARK_CHECK_MAX_MS = 20_000

export interface Store2PeerHandler {
    /**
     * Parked with nothing unsaved: only the reload action exists. Nothing is awaited. The prompt may be answered long
     * after the tab was found clean, so `live()` is read when Reload is pressed. Reload reloads only while the page is
     * still parked and not dirty. A tab that has become dirty reloads nothing and the prompt closes; the loop then asks
     * `decide` with the unsaved wording, on its next iteration at the latest, because `asked` is still false. Typed text
     * is not a dirty edit: it never reaches `decide`, so the prompt itself warns that a reload discards it.
     * Before it reloads, Reload asks the loop through `requestReload()`: the loop judges every resident character in its
     * own step and answers; only `clean` allows the reload, and the page is read again at that instant. A tab found not
     * clean is marked unsaved by the loop, which then asks `decide`. Only the resident judgement is bounded (by
     * `PARK_CHECK_MAX_MS`); the loop's reads and the release of a pending marker wait on the write lock without a bound,
     * so the person can cancel the wait. The promise settles whenever the loop serves the request or the park ends.
     */
    parkedClean(prompt: PeerParkPrompt, live: () => PeerLiveState, requestReload: () => Promise<ParkCheck>, manifestKey?: () => string): void
    /**
     * A module stub was edited in this tab, so no save pass can encode it: changes to modules are held in memory while
     * characters and chats keep saving. Nothing is awaited and no lock is held. `stillBlocked()` is read when Reload is
     * pressed; it is false once a pass that took module scope has saved cleanly or a different module has been
     * announced, and Reload then does nothing (nothing is lost; the next prompt offers its own Reload). Asked once per
     * module id until such a pass saves.
     */
    moduleEdited(info: { moduleId: string, moduleName: string }, stillBlocked: () => boolean): void
    /**
     * A module stub that a load cannot bring in blocks module saves: changes to modules are held in memory while
     * characters and chats keep saving. Nothing is awaited and no lock is held. Told once per module id until a pass
     * that took module scope has saved cleanly.
     */
    moduleNotSaved(info: { moduleId: string, moduleName: string }): void
    /**
     * Records that this tab and a peer both changed (a fast-forward found them): one question for all of them, no lock
     * held, nothing changed while it is open. Resolves with a choice per record id; a missing or unknown choice reads
     * as the record's preselection. The answers apply in the next pass, over the peer's newest tree. Absent (the kit),
     * such a park asks `decide` as it did before.
     */
    resolve?(request: { conflicts: readonly ConflictRecord[] }): Promise<Readonly<Record<string, ConflictChoice>>>
    /** Parked with unsaved edits: resolves with one of `prompt.offers`; anything else is read as 'reload'. */
    decide(prompt: PeerParkPrompt): Promise<PeerOffer>
    /**
     * Node's 'export-first': a .bin of this tab's state, then the reload. The export writes this tab's live tree,
     * unsaved edits included, and reads an unloaded character from the units its stub names. Nothing pins those
     * units; the dev GC refuses while this page is parked or an export runs, and a unit that is gone surfaces
     * through the incomplete-data prompt. `manifestKey` is not used by the export.
     * 'saved' resolves only once the person has acknowledged that the file was handed to the browser: a browser
     * download cannot be watched to its end, and the reload that follows would cut an unfinished one off. Anything
     * else is 'declined' (a cancelled prompt or dialog) or 'failed' (a failed write, which its writer has already told
     * the person about): the page asks again and does not reload, silently for both.
     * A throw is a failure of the handler itself and is reported like a failed save.
     */
    exportThisTab(manifestKey: string): Promise<'saved' | 'declined' | 'failed'>
    /**
     * The same partial export without the blocking reload hand-off, run by the loop once per park before the question
     * when a dirty Node tab parks. 'saved' means the file was handed to the browser, not that the download finished.
     * The export's own dialogs still show. A throw counts as a failed automatic export. Absent, none runs.
     */
    autoExport?(manifestKey: string): Promise<'saved' | 'declined' | 'failed'>
    /**
     * A bulk marker of another owner stands over the commit key and no proof about its owner is available on this page.
     * Asked at most once per marker per page load, once the quiet retries have failed; nothing holds the write lock while
     * it is open. 'clear' is consent to clear that marker only. Any other answer, a rejection and a throw count as 'wait'.
     * Absent, nothing is asked.
     */
    foreignMarker?(marker: Staging): Promise<'wait' | 'clear'>
    reload(): void
}

export interface IdleNetOptions {
    intervalMs: number
    /** The least time between two ticks that take module scope; defaults to `IDLE_NET_MODULE_INTERVAL_MS`. */
    moduleIntervalMs?: number
    /** Tests only: a clean verdict younger than this lets the net skip that resident's next verdict; 0 disables the skip. */
    backstopMs?: number
    /**
     * Tests only: the idle back-off's thresholds; absent means the `IDLE_NET_QUIET_*` constants, `null` means no
     * back-off, no forced tick and no cadence bypass on a sweep (the sweep still clears the clean-verdict clocks).
     */
    quiet?: { afterMs: number, intervalMs: number, moduleIntervalMs: number } | null
}

/** The idle net's default cadence: one resident character per tick. */
export const IDLE_NET_INTERVAL_MS = 2000

/** While the peer feed is live, the longest an idle-net slot goes without reading the commit key. */
export const FEED_BACKSTOP_MS = 30_000

/**
 * A resident whose verdict was clean less than this long ago is passed over at its next turn. The rotation itself is
 * unchanged, so a quiet resident is re-verdicted at its first turn at or after this age: this plus up to one rotation.
 */
const NET_VERDICT_BACKSTOP_MS = 30_000

/**
 * The idle net takes module scope at most this often while the page is active; a module edit that raised no mark waits
 * for the next such tick. `IDLE_NET_QUIET_MODULE_INTERVAL_MS` replaces it after an unchanged tick on a quiet page.
 */
export const IDLE_NET_MODULE_INTERVAL_MS = 30_000

/** A visible, clean page with no activity for this long moves the idle net to its quiet cadence. */
export const IDLE_NET_QUIET_AFTER_MS = 60_000

/** The quiet cadence's scan interval: `netScan` runs at most this often. Every other slot still runs its cheap checks. */
export const IDLE_NET_QUIET_INTERVAL_MS = 30_000

/**
 * The quiet cadence's module-scope interval, once a module-scope tick has ended unchanged and nothing has happened
 * since. Any activity restores `IDLE_NET_MODULE_INTERVAL_MS`.
 */
export const IDLE_NET_QUIET_MODULE_INTERVAL_MS = 300_000

/** A commit landed but its backend could not confirm it reached stable storage: the person is told, and the next pass commits again. */
export class Store2NotFlushedError extends Error {
    constructor() {
        super('The data was saved but the storage did not confirm that it reached the disk; saving again.')
        this.name = 'Store2NotFlushedError'
    }
}

/**
 * A commit refused for a reason the loop cannot resolve by retrying quietly: a refusal that points at the code, or a
 * run of retries that does not end (a peer's marker that stands, a conflict that keeps landing first), reported once the
 * quiet retries are spent. `prompted` marks a refusal the person is being asked about through the peer handler's own
 * question, so its report must not cover that question.
 */
export class Store2CommitRefusedError extends Error {
    constructor(readonly reason: string, detail: string, readonly prompted: boolean = false) {
        super(`The commit was refused (${reason}): ${detail}`)
        this.name = 'Store2CommitRefusedError'
    }
}

/** The marks of one pass, taken at its start. `whole` is the full-reload flag as it stood. */
export interface Store2Snapshot {
    toSave: toSaveType
    whole: boolean
    /** Whether the page's content flag stood when the snapshot was taken (an absent flag counts as set); `foldBack` restores it. */
    content: boolean
}

/** A character the loop's passes cannot save: the pass went on without it. */
export interface UnsavableCharacter {
    chaId: string
    /** A last saved copy exists and is kept; false means the character has never been saved. */
    saved: boolean
    cause: unknown
}

/**
 * What the module data in the store says about the modules, as of the last pass that planned them and whose data is in
 * the store. `carriedWhole`: the acknowledged module set was kept as it stood (a stub the planner could not carry, a
 * module set it could not read, or an open module question held on a hidden page), so no module change is stored.
 * `faultIds`: the ids of the modules whose own last saved copy is kept (the refused stub, the set's named fault, or a
 * skipped module). A module change is in the store only when `carriedWhole` is false and its id is not in `faultIds`.
 */
export interface ModuleHold {
    readonly carriedWhole: boolean
    readonly faultIds: readonly string[]
}

/** No module is held: the last module-planning pass stored the module set as it stood. */
export const NO_MODULE_HOLD: ModuleHold = { carriedWhole: false, faultIds: [] }

/**
 * What the pass that committed says about each character, by `String(chaId)`. `encoded`: the pass wrote the character.
 * `skipped`: the pass could not read it and kept its saved copy (a never-saved one is listed but in no tree). `listed`:
 * every slot of the pass's one copy of the list, null when the pass planned nothing (nothing can be said to be gone).
 */
export interface CharacterCommit {
    readonly listed: ReadonlySet<string> | null
    readonly encoded: ReadonlySet<string>
    readonly skipped: ReadonlySet<string>
}

/** The character statement of a pass's plan; a null plan names nothing and lists nothing. */
export function characterCommitOf(plan: Pick<SavePlan, 'listed' | 'encoded' | 'skipped'> | null): CharacterCommit {
    if (plan === null) {
        return { listed: null, encoded: new Set(), skipped: new Set() }
    }
    return {
        listed: new Set(plan.listed),
        encoded: new Set(plan.encoded),
        skipped: new Set(plan.skipped.map((entry) => entry.chaId)),
    }
}

/** What the loop needs from the page: the shared marks and flags, the page's own state and effects. `saveDbStore2` builds it. */
export interface Store2LoopPort {
    /** The live tracker the mark paths write into. */
    tracker: toSaveType
    /** The full-reload flag: the five triggers that need every resident character encoded. */
    reloadFlag: { state: boolean }
    getDatabase(): Database
    /** Folds a snapshot back into a live tracker without discarding what accumulated since. */
    mergeBack(live: toSaveType, snapshot: toSaveType): void
    /** The live character check; a repair requests its own pass. */
    liveCheck(): void
    /** Releases expired draft registrations; runs every iteration. */
    sweep(): void
    /** A pass is due: a debounce elapsed, a save was requested now, or a failed pass asked again. */
    isDue(): boolean
    /**
     * The page holds edits that no commit has taken. The idle net reads it too: a dirty page holds the base cadence,
     * because an edit mark is activity that ends the idle back-off.
     */
    isDirty(): boolean
    /** Typed text no commit has taken (composer, an open edit). Not a dirty edit: it never routes a tab to `decide`. */
    hasDrafts(): boolean
    /** A pass that carries marks begins: the save indicator is on and the due flag is consumed. */
    beginIteration(): void
    endIteration(): void
    /**
     * Runs once per non-tick pass, under the loop's write lock, just before the snapshot, so a page-side write it makes
     * (an active preset's slot following the working settings) is encoded by the same pass. Optional so that the many
     * test ports of other behaviours need not declare it. A throw is logged and never fails the pass. Returns true when it
     * wrote into the preset list; the pass then carries the list mark (`tracker.botPreset`) in its snapshot.
     */
    beforeSnapshot?(): boolean
    /** The snapshot was taken: the page counts as clean until the next mark. */
    snapshotTaken(): void
    /**
     * Marks the page dirty and asks for another pass. `content` (default true) says whether the pass carries an edit that
     * only the content flag can count; `foldBack` passes the flag of the snapshot it folds back.
     */
    requestPass(content?: boolean): void
    /**
     * The page's content flag and mark count. The flag is set by every mark no value verdict can judge (a module edit,
     * a `markUnsaved`, a request for a pass) and cleared by `snapshotTaken`. Optional so that the many test ports of other
     * behaviours need not declare it: without it, `isDirty()` stands in for the flag and the count is constant.
     */
    contentState?(): { unsaved: boolean, marks: number }
    /**
     * Marks the page dirty without making a pass due and without counting a mark: edits are held that no commit will
     * take until the cause is fixed. Optional so that the many test ports of other behaviours need not declare it; the
     * page's port always has it.
     */
    markUnsaved?(): void
    /**
     * After an attempt whose commit landed (saved, or landed without a flush), before `saved()`: every character that cannot be saved now (`current`) and those
     * that newly cannot (`newly`: not in the set before this attempt, still present after it). Called only when the
     * set changed or `newly` is not empty. It must not report a failure; a throw is logged and ignored.
     */
    unsavable(current: readonly UnsavableCharacter[], newly: readonly UnsavableCharacter[]): void
    /**
     * As `unsavable`, for the modules, preset lists, settings fields and plugin-data keys that cannot be saved now: every
     * item that stands (`current`) and those newly standing (`newly`). Called only when the set changed or `newly` is not
     * empty; a throw is logged and ignored. Optional so that the many test ports of other behaviours need not declare it.
     */
    unsavableItems?(current: readonly SkippedItem[], newly: readonly SkippedItem[]): void
    /**
     * The pass's data is in the store (or the store already held it): next-commit callbacks fire. `hold` is the standing
     * module hold: it describes the module data of the last pass that planned the modules and whose data is in the store,
     * so a pass that planned no modules reports the one before it. `characters` is the commit's own statement about each
     * character (`characterCommitOf` of the pass's plan).
     */
    saved(hold: ModuleHold, characters: CharacterCommit): void
    /** Tells the other tabs a commit landed. */
    broadcast(epoch: string): void
    /** A peer announced a save since the last call; clears the flag. */
    peerHeard(): boolean
    /** Parks the saving state with a reason that has a string; the empty reason clears it. */
    setStopped(reason: string, detail?: string): void
    /**
     * The server refused a body as too large and this tab stopped saving: tells the person once, naming `label`. Not a save
     * failure: it records none and promises no retry. The page's port always has it; it is optional only so that the many
     * test ports of other behaviours need not declare it.
     */
    notifyTooLarge?(label: string): void
    /**
     * The acknowledged encoding of the saved data could not be built and this tab stopped saving: tells the person once.
     * Not a save failure: it records none and promises no retry. Optional so that the many test ports of other behaviours
     * need not declare it.
     */
    notifyStoredUnreadable?(): void
    /**
     * Shows or clears the informational line that this tab waits for a running reply before it takes a peer's changes;
     * `'question'` when a question about them waits too, and nothing is saved until it is asked. It is not a stop: saving
     * goes on once the wait ends. Optional so that the many test ports of other behaviours need not declare it.
     */
    setPeerWaiting?(waiting: boolean | 'question'): void
    /** Tells the person a save failed; answers how long the loop waits before it tries again. */
    reportFailure(error: unknown, attempts: number): number
    /**
     * `reportFailure` for a failure that is not a counted save pass (the peer hand-off handler threw, or a throw after
     * the commit landed): the same alert and wait, with `attempts` only a severity input. It records no failed pass.
     */
    reportUncountedFailure(error: unknown, attempts: number): number
    /** Runs `run` while holding the write lock that every whole-state writer shares. */
    withWriteLock<T>(run: () => Promise<T>): Promise<T>
    /** A sleep that a save request ends early. */
    wait(ms: number): Promise<void>
    sleep(ms: number): Promise<unknown>
    sleepForever(): Promise<never>
    now(): number
    /** The idle-net slot's one yield before its verdict; absent means `yieldToEventLoop`. Tests inject their own. */
    yieldNow?(): Promise<void>
    /**
     * True once after the page asked for a sweep (a hide or Back). Read at the top of each loop iteration: every
     * resident is then verdicted at its next turn, and the next net slot is a module-scope full tick that runs at once.
     */
    takeNetSweep?(): boolean
    /** True once after a character became resident since the last call; read at the top of each loop iteration. It ends the idle back-off. */
    takeResidentLoaded?(): boolean
    /** Whether the page is hidden; a hidden page's slots never skip a verdict and never back off. Read by the scan gate, the module interval, after the yield, the deferral gates and the held module plan. */
    pageHidden?(): boolean
    /**
     * Whether the encode's budgeted yields are skipped now: a hidden Android page may be frozen inside a yield, and
     * a frozen page runs no message or timer, so the pass would wait for the user to return. Absent means never.
     */
    yieldImmediately?(): boolean
    /**
     * Whether the Node server's change feed is live now: a peer commit then wakes the peer check, so an idle-net slot reads
     * the commit key at most once per `FEED_BACKSTOP_MS`. Absent or false means every slot reads, as without a feed.
     */
    peerFeedLive?(): boolean
    /**
     * The owners a reply streams into now, by `chaId`. The idle net never verdicts or names such a character while it is
     * listed and not unsavable; marked passes and the leave flushes still write it. Absent means none.
     */
    replyOwners?(): ReadonlySet<string>
    /**
     * Whether the page's write hook is installed and passed its self-check, so a view mark (a `chatPage` or
     * `lastInteraction` write the hook saw) says the character changed in nothing else. Absent or false means no
     * character is written as view-only, and the idle net's scan re-reads every cold stub overlay on every scan instead of
     * skipping one it verified within the backstop (`SaveEncoder.netScan`'s trust).
     */
    viewMarksTrusted?(): boolean
    /**
     * The key object of a live chat: the state record a chat's ledger entries name, found without creating one. Absent
     * means no chat is keyed, so the encoder remembers none and no pass is narrowed.
     */
    chatKeyOf?(chat: object): object | undefined
    /**
     * A back-off that a save request ends early and whose request is kept for the wait after the pass, so a frozen page's
     * page timer is not awaited between the request and the commit. Present only where the page can freeze; absent means
     * the back-offs are the plain timed `sleep`.
     */
    rearmWait?(ms: number): Promise<void>
    /**
     * A one-shot listener for the next save request, released by the returned function. Timer-free, so a frozen page
     * delivers it. Present only where the page can freeze. With it, a tick pass on a page that asks to skip yields
     * anyway, racing each message yield against the next request and skipping every later yield once a pass is due.
     */
    onRequest?(listener: () => void): () => void
    /**
     * True after a hidden tick was cut and its work waits for the redo; false once the redo has ended, whatever its
     * outcome. Absent means no page holds anything for it.
     */
    tickRedoOwed?(owed: boolean): void
}

/**
 * Runs the port's `beforeSnapshot` and, when it reports a write into the preset list, sets the list mark that the
 * snapshot then carries. A throw is logged and never fails the pass.
 */
export function runBeforeSnapshot(port: Pick<Store2LoopPort, 'beforeSnapshot' | 'tracker'>): void {
    try {
        if (port.beforeSnapshot?.() === true) {
            port.tracker.botPreset = true
        }
    } catch (error) {
        console.error(error)
    }
}

/** Takes the marks of a pass and trims the live tracker to its sticky front, or to no front when the selection effect reports nothing selected, before any await. */
export function takeStore2Snapshot(port: Pick<Store2LoopPort, 'tracker' | 'reloadFlag' | 'snapshotTaken' | 'contentState'>): Store2Snapshot {
    const { tracker, reloadFlag } = port
    // Read before `snapshotTaken` clears the flag.
    const content = port.contentState?.().unsaved ?? true
    const toSave: toSaveType = {
        character: [...tracker.character],
        chat: tracker.chat.map(([chaId, chatId]): [string, string] => [chaId, chatId]),
        botPreset: tracker.botPreset,
        modules: tracker.modules,
        loadouts: tracker.loadouts,
        plugins: tracker.plugins,
        pluginCustomStorage: tracker.pluginCustomStorage,
        evidence: new Map(tracker.evidence),
        // Which chats each `content` note named; the live ledger starts empty with the new window, like `evidence`.
        chats: new Map(tracker.chats),
        evidenceTainted: tracker.evidenceTainted === true,
        // The id the previous trim kept, so a mark of it with no evidence in this window can be carried (`marksOf`).
        stickyFront: tracker.stickyFront,
        // The window this snapshot closes; the tree stamps its readiness with the live number, which this advances.
        epoch: tracker.epoch ?? 0,
    }
    // The runs that lived at any point of this window: live ones, and those that ended in it.
    setCovers(toSave, tracker.covers ?? [])
    port.snapshotTaken()
    tracker.epoch = (tracker.epoch ?? 0) + 1
    setCovers(tracker, toSave.covers?.filter((run) => run.endedAt === null))
    // Nothing is fronted when the selection effect reports no selected character and no run is live; every other case
    // (never reported, an id reported, a live run) keeps the front.
    const nothingFronted = tracker.fronted === null && !(tracker.covers ?? []).some((run) => run.endedAt === null)
    tracker.character = nothingFronted || tracker.character.length === 0 ? [] : [tracker.character[0]]
    tracker.stickyFront = tracker.character[0]
    tracker.chat = tracker.chat.length === 0 ? [] : [tracker.chat[0]]
    tracker.botPreset = false
    tracker.modules = false
    tracker.loadouts = false
    tracker.plugins = false
    tracker.pluginCustomStorage = false
    tracker.evidence = new Map()
    tracker.chats = new Map()
    tracker.evidenceTainted = false
    // Cleared before the awaits that follow: a request that arrives during the pass wins.
    const whole = reloadFlag.state
    reloadFlag.state = false
    return { toSave, whole, content }
}

/** The chaIds of the resident, non-stub characters in list order. */
export function residentChaIds(db: Database): string[] {
    if (!Array.isArray(db.characters)) {
        return []
    }
    const out: string[] = []
    for (const slot of db.characters) {
        if (typeof slot === 'object' && slot !== null && !isColdStub(slot)) {
            out.push(String((slot as { chaId?: unknown }).chaId ?? ''))
        }
    }
    return out
}

/**
 * The items a tab holds only as stand-ins (cold-stub characters and module stubs), named by their own name, else their
 * id. The count is the number of stand-ins, before any name is cleaned or dropped, and the test is the one `hasStubs`
 * uses, so a prompt that withholds Save mine for stubs always has a count. Reads slots only and never throws.
 */
export function stubNamesOf(db: Database): { names: string[], count: number } {
    const names: string[] = []
    const nameOf = (slot: object, idField: string): string => {
        const fields = slot as Record<string, unknown>
        if (typeof fields.name === 'string' && fields.name !== '') {
            return fields.name
        }
        const id = fields[idField]
        return typeof id === 'string' ? id : ''
    }
    if (Array.isArray(db.characters)) {
        for (const slot of db.characters) {
            if (typeof slot === 'object' && slot !== null && isColdStub(slot)) {
                names.push(nameOf(slot, 'chaId'))
            }
        }
    }
    if (Array.isArray(db.modules)) {
        for (const slot of db.modules) {
            if (isModuleStub(slot)) {
                names.push(nameOf(slot as object, 'id'))
            }
        }
    }
    return { names, count: names.length }
}

/** The items a refused Save mine could not carry, as the plan named them; never reads the live database. */
export function blockedOf(plan: Pick<SavePlan, 'carried'>): { names: readonly string[], count: number } {
    const names = [...plan.carried.owners.values(), ...plan.carried.modules, ...(plan.carried.items ?? [])]
    return { names, count: names.length > 0 ? names.length : plan.carried.units }
}

function sameClean(older: PeerParkPrompt, newer: PeerParkPrompt): boolean {
    return older.offers.length === newer.offers.length && older.offers.every((offer, index) => offer === newer.offers[index])
}

function presentChaIds(db: Database): Set<string> {
    const out = new Set<string>()
    if (Array.isArray(db.characters)) {
        for (const slot of db.characters) {
            if (typeof slot === 'object' && slot !== null) {
                out.add(String((slot as { chaId?: unknown }).chaId ?? ''))
            }
        }
    }
    return out
}

type Judged =
    | { kind: 'ok' }
    /**
     * `descends` is set only on a lineage-judged `peer-commit` stop: true when the key's line proves every commit since
     * the baseline was a delta over the tree before it, false when that is unproven. A `tree-replaced` stop is a peer
     * restore, import or install and is never consentable.
     */
    | { kind: 'stop', reason: 'peer-commit' | 'replaced' | 'tree-replaced', key: CommitKey | null, revision: boolean, descends?: boolean }

/** A parked loop: what it is parked on, and what has been told or asked. */
interface Park {
    /** `same-record`: the fast-forward found records both sides changed; `conflicts` lists the ones no answer covers. */
    reason: 'peer-commit' | 'replaced' | 'tree-replaced' | 'ff-revert' | 'same-record'
    conflicts?: ConflictRecord[]
    /** The guard entries a plan was about to revert (`ff-revert` only): pinned while the park stands. */
    guard?: readonly GuardEntry[]
    /** Carried from the judged stop: false means the descent from this page's baseline is unproven. */
    descends?: boolean
    /** The epoch the commit key held when the park was judged; Save mine's consent covers this one only. */
    epoch: string | null
    /** The base still names this page's acknowledged manifest (current, retained or pinned). */
    namedMine: boolean
    /** The base is compared by revision (Node). */
    revision: boolean
    asked: boolean
    noticed: boolean
    /** The park's one automatic export: carried to a newer park by `recheckPark`, so a later peer save never exports again. */
    autoExport: 'pending' | 'running' | 'done' | 'failed'
    /** Set when a Save mine was refused in this park: its presence, not its names, withholds Save mine from every later prompt. */
    blocked?: { names: readonly string[], count: number }
    /**
     * The mark serial at which the last Reload check answered `clean`; unset until one did. The next settle reads it, so a
     * mark that landed after the answer shows the clean prompt again, and clears it.
     */
    reloadCleanAt?: number
    /** The mark serial at which the marked judgement last answered `clean`; unset until one did. A moved serial is judged again. */
    judgedAt?: number
}

/** A wait the loop makes no pass over: `settled` ends it, and `over` is its condition, null for a module question. */
type Deferral = { settled: Promise<void>, over: (() => boolean) | null }

type Outcome =
    | { kind: 'saved', wrote: boolean }
    /** The pass did not land and nothing says it never will: counted, and reported when it persists. */
    | { kind: 'retry', reason: string, detail: string }
    | { kind: 'park', park: Park }
    /** The server refused a body as too large: nothing was applied and the same bytes never fit, so this tab stops saving. */
    | { kind: 'stop', cause: Store2PayloadTooLargeError, label: string, cleared: AbandonResult | null }
    | { kind: 'not-flushed' }
    /**
     * A module's load is waiting for the person's answer on a visible page, or on a hidden page whose acknowledged encoding
     * holds no module set, or a fast-forward waits (`over` is then the condition it ends on): nothing was written, nothing
     * is counted, and the loop makes no further pass until the wait ends.
     */
    | { kind: 'deferred', settled: Promise<void>, over?: () => boolean }
    /**
     * A full or module tick on a hidden Android page ended before its commit because a pass became due: nothing was
     * written, counted or reported, and the next net slot redoes it.
     */
    | { kind: 'cut' }
    /** The runner page judged and fast-forwarded, and holds nothing to commit by design: no save is reported and no mark is kept. */
    | { kind: 'withheld' }

/**
 * Thrown by `planOf` when the module valve reports a load that waits for the person. `attemptRun` turns it into the
 * `deferred` outcome before any commit is built, so it never leaves the loop and is never counted as a failure.
 */
class ModuleLoadDeferred extends Error {
    constructor(public readonly settled: Promise<void>) {
        super('A module load is waiting for the person\'s answer.')
        this.name = 'ModuleLoadDeferred'
    }
}

/**
 * Thrown from a cuttable tick's yield when a pass is due on a hidden Android page. It rises out of `planOf` before any
 * commit is built, and `attemptRun` turns it into the `cut` outcome, so it is never counted as a failure.
 */
class TickCut extends Error {
    constructor() {
        super('The tick ended at a yield because a pass became due.')
        this.name = 'TickCut'
    }
}

/** What one pass records for the code after it: the marks it took, whether its commit landed, and how it treated the modules. */
interface PassRun {
    snapshot: Store2Snapshot | null
    landed: boolean
    plan: SavePlan | null
    /** The module refusal the pass went on without (the modules were carried whole); null when none was met. */
    moduleRefusal: StubRefusedError | null
    /** The module set the pass carried whole because one module could not be read or told from another; null when none. */
    moduleSet: SkippedItem | null
    /** The pass's request asked for module scope, so a clean save proves no module stub blocks it. */
    moduleScope: boolean
    /** The pass cleared a foreign marker (a probe proved its owner gone); its retry is quiet. */
    foreignCleared: boolean
    /** The foreign marker the pass judged and left standing; null for no marker, an own marker or a cleared one. */
    standingMarker: Staging | null
    /** The probe's answer for `standingMarker`; null when it is null or no probe answered. */
    standingLiveness: MarkerLiveness | null
    /** The open module question this pass saved past on a hidden page (`hiddenHeldAdmits`); `null` otherwise. */
    held: Promise<void> | null
    /**
     * What the pass's own plan says about the modules; null when the pass planned none. Read only by `landModuleHold`,
     * at the point where the pass's data is in the store: it never changes the standing hold by itself.
     */
    moduleHold: ModuleHold | null
}

/** A plan and how the pass degraded to make it: a module refusal, a module set carried whole, or a held module question. */
interface PlannedPass {
    plan: SavePlan
    moduleRefusal: StubRefusedError | null
    moduleSet: SkippedItem | null
    /** The id of the module that made the set unreadable (`ModuleSetUnsavableError.id`); null without one. */
    moduleSetFaultId: string | null
    held: Promise<void> | null
}

/** The failures that name the page's own state as stale for good: only a reload ends them. */
const REPLACED_REFUSALS: ReadonlySet<string> = new Set(['absent', 'no-current', 'damaged', 'too-new'])

/** Consecutive retries the loop makes without a report; the next one goes through the failure path. */
const QUIET_RETRIES = 2

/** Consecutive `peer-advanced` retries (a peer committed again before this page's pass landed) that do not count toward `QUIET_RETRIES`. */
const FF_RETRY_FREE = 5

/** A foreign marker is not asked about while a foreign commit-key write was seen this recently (Node, fast-forward pages only). */
export const FOREIGN_LIVE_MS = 5 * 60_000

/** ... and its marker was first seen on this page this recently: a marker that stands longer is asked about as today. */
export const MARKER_YOUNG_MS = 10 * 60_000

/** Consecutive cut ticks the loop allows; the next tick finishes whatever becomes due. */
const CUT_TICKS_LIMIT = 2

/** The longest wait the loop adds after repeated reports of a commit that lands but is not confirmed durable. */
const NOT_FLUSHED_BACKOFF_MAX_MS = 60_000

/** The wait before the next attempt after `attempts` reports: the port's own wait up to the fifth, doubling after it. */
export function backedOffWait(wait: number, attempts: number): number {
    return attempts <= 5 ? wait : Math.min(wait * 2 ** (attempts - 5), NOT_FLUSHED_BACKOFF_MAX_MS)
}

/** Reads the running loop's parked state; `null` until a loop starts on this page. */
let readParked: (() => boolean) | null = null

/** Reads the running loop's stopped state (a body the server refuses as too large); `null` until a loop starts on this page. */
let readStopped: (() => boolean) | null = null

/**
 * Whether this page's save loop is parked on a commit it did not make. A read only: it changes nothing, and answers
 * `false` while no loop runs (a read-only or legacy page has none).
 */
export function isSaveLoopParked(): boolean {
    return readParked !== null && readParked()
}

/** Reads whether the running loop is parked on `tree-replaced`; `null` until a loop starts on this page. */
let readTreeReplaced: (() => boolean) | null = null

/**
 * Whether this page's save loop is parked because another page replaced the whole tree (an import, a restore or an install).
 * A read only, `false` while no loop runs and for every other park reason.
 */
export function isSaveLoopTreeReplaced(): boolean {
    return readTreeReplaced !== null && readTreeReplaced()
}

/**
 * Whether this page's save loop has stopped for good because a body is over what the server accepts; only a reload ends
 * it. A read only, `false` while no loop runs.
 */
export function isSaveLoopStopped(): boolean {
    return readStopped !== null && readStopped()
}

/** The longest `withCurrentTree` waits for the write lock before it answers that the tree is not proven current. */
export const CURRENT_TREE_LOCK_WAIT_MS = 30_000

/** The answer of `withCurrentTree`: `judge`'s value when the tree was proven current, otherwise nothing is claimed. */
export type CurrentTreeAnswer<T> = { current: true, value: T } | { current: false }

/** Proves the running loop's tree current under the write lock; `null` until a loop starts on this page. */
let readCurrentTree: (<T>(judge: () => T) => Promise<CurrentTreeAnswer<T>>) | null = null

/**
 * Runs `judge` synchronously, under the write lock, only while this page's tree is proven to be the store's current
 * tree: the loop is neither parked nor stopped, no attempt is pending, and a fresh commit-key read parses and names the
 * encoder's own manifest key. Any other state, a failed read, no loop, or a lock not taken within
 * `CURRENT_TREE_LOCK_WAIT_MS` answers `{ current: false }`. A read only: no loop state changes.
 */
export function withCurrentTree<T>(judge: () => T): Promise<CurrentTreeAnswer<T>> {
    return readCurrentTree === null ? Promise.resolve({ current: false }) : readCurrentTree(judge)
}

/** Reads the running loop's own acknowledged base; `null` until a loop starts on this page. */
let readOwnBase: (() => string | null) | null = null

/**
 * The manifest key this page's save encoder has acknowledged, for the automatic clean-up's own-base rule. A read only.
 * It answers `null` (never a match) when no loop runs, when an attempt is pending (its write may have landed, so the
 * acknowledged base is unsettled), and for the rest of the page load once the encoder has fast-forwarded to a peer's
 * tree: from then on the page's base was not set by its own boot read, commits or adoptions.
 */
export function acknowledgedManifestKey(): string | null {
    return readOwnBase === null ? null : readOwnBase()
}

export function runStore2SaveLoop(context: Store2SaveContext, port: Store2LoopPort): Promise<never> {
    const sessionCommitter = context.session.committer
    if (sessionCommitter === null) {
        return Promise.reject(new Store2CommitRefusedError('no-committer', 'The session has no committer.'))
    }
    const committer: Committer = sessionCommitter
    const portKeyOf = port.chatKeyOf
    const encoder = context.encoder ?? createSaveEncoder({
        previous: context.previous, lists: context.lists, env: context.env,
        ...(portKeyOf === undefined ? {} : { chatKeyOf: (chat: object) => port.chatKeyOf?.(chat) }),
    })
    setHeldChaIdProbe((chaId) => encoder.holdsChaId(chaId))
    const netMs = context.idleNet === null ? null : (context.idleNet?.intervalMs ?? IDLE_NET_INTERVAL_MS)
    const moduleMs = context.idleNet?.moduleIntervalMs ?? IDLE_NET_MODULE_INTERVAL_MS
    const backstopMs = context.idleNet?.backstopMs ?? NET_VERDICT_BACKSTOP_MS

    let savetrys = 0
    let retries = 0
    /** Foreign markers (owner and prefix, compared on both) the person was already asked about in this page load. */
    const askedMarkers: Array<{ owner: string, prefix: string }> = []
    /** Foreign markers the person agreed to clear; the loop's probe answers 'gone' for exactly these. */
    const consentedMarkers: Array<{ owner: string, prefix: string }> = []
    /** The marker whose question is up and unanswered; reports for a standing foreign marker are prompted meanwhile. */
    let foreignAsking: { owner: string, prefix: string } | null = null
    const sameMarker = (a: { owner: string, prefix: string }, b: { owner: string, prefix: string }): boolean => a.owner === b.owner && a.prefix === b.prefix
    /**
     * The probe the loop judges a foreign marker with, read from the context at each judgement: consent for that exact
     * marker reads as proof of its owner's absence, and any other marker keeps the host's own answer. No host probe
     * (Tauri) gives none, so nothing is cleared and nothing is asked.
     */
    function loopProbeOf(): MarkerOwnerProbe | null {
        const contextProbe = context.markerOwnerProbe ?? null
        return contextProbe === null
            ? null
            : async (marker) => consentedMarkers.some((entry) => sameMarker(entry, marker)) ? 'gone' : contextProbe(marker)
    }
    /** The module id whose edited-stub prompt was asked; cleared by a pass that took module scope and saved cleanly, so a later edit asks again. */
    let editedAnnounced: string | null = null
    /** The module id whose not-saved notice was told; cleared like `editedAnnounced`. */
    let unsavedAnnounced: string | null = null
    /**
     * The standing module hold: what the last pass that planned the modules and whose data is in the store says about them.
     * It is replaced only by `landModuleHold`, never when a pass is planned, so a pass that planned the modules and did not
     * land leaves it as it was, and a pass that planned no modules repeats it.
     */
    let moduleHold: ModuleHold = NO_MODULE_HOLD
    let park: Park | null = null
    readParked = () => park !== null
    readTreeReplaced = () => park?.reason === 'tree-replaced'
    readOwnBase = () => {
        try {
            return encoder.pendingKey === null && !encoder.fastForwarded ? encoder.manifestKey : null
        } catch (error) {
            // A failed build of the acknowledged encoding leaves no base of this page's own.
            if (error instanceof PreviousUnavailableError) {
                return null
            }
            throw error
        }
    }
    /** Set once by a too-large refusal and never cleared: no pass, idle net or park handling runs again on this page load. */
    let stopped = false
    /** The stop followed a bulk commit whose own marker may still stand: the stopped loop keeps clearing it until it is gone. */
    let markerPending = false
    readStopped = () => stopped
    readCurrentTree = <T>(judge: () => T): Promise<CurrentTreeAnswer<T>> => {
        let abandoned = false
        const notCurrent: CurrentTreeAnswer<T> = { current: false }
        const locked = port.withWriteLock(async (): Promise<CurrentTreeAnswer<T>> => {
            if (abandoned || park !== null || stopped || encoder.pendingKey !== null) {
                return notCurrent
            }
            let currentKey: string | null
            try {
                const classified = classifyCommitRead(await committer.readCommit())
                currentKey = classified.status === 'parsed' ? (classified.value.current?.key ?? null) : null
                if (abandoned || currentKey === null || park !== null || stopped || encoder.pendingKey !== null) {
                    return notCurrent
                }
                if (currentKey !== encoder.manifestKey) {
                    return notCurrent
                }
            } catch (error) {
                if (error instanceof PreviousUnavailableError) {
                    return notCurrent
                }
                console.error(error)
                return notCurrent
            }
            return { current: true, value: judge() }
        })
        return new Promise<CurrentTreeAnswer<T>>((resolve) => {
            const timer = setTimeout(() => {
                abandoned = true
                resolve(notCurrent)
            }, CURRENT_TREE_LOCK_WAIT_MS)
            locked.then((answer) => {
                clearTimeout(timer)
                resolve(abandoned ? notCurrent : answer)
            }, (error: Error) => {
                clearTimeout(timer)
                console.error(error)
                resolve(notCurrent)
            })
        })
    }
    /** The epoch the person agreed to overwrite with Save mine. */
    let consent: string | null = null
    /**
     * Set while a module load waits for the person's answer (`over` is null) or a fast-forward waits; `null` otherwise. Gates
     * the passes and the idle net, never the park handling or the peer check (see `deferralAdmits`).
     */
    let deferral: Deferral | null = null
    /** A commit reported that it was not flushed: the next pass commits even when it changed nothing. */
    let forced = false
    /**
     * The person's answers to a `same-record` park, by record id. They are applied by the next fast-forward under the write
     * lock, over the newest peer tree, and only where the record's fingerprints still match. Cleared by an applied
     * fast-forward, a landed own commit and any park that is not `same-record`.
     */
    let resolution: ConflictAnswers | null = null
    /**
     * An applied resolution kept both versions of a record that is not a chat: the next own commit asks for the peer's tree
     * to enter `retained` (once, whatever the number of records). Cleared when an own commit lands or the park is replaced.
     */
    let keepPreviousOwed = false
    let peerSignal = false
    /** A peer commit that provably descends from this page's baseline was seen outside a pass: one tick takes it (fast-forward pages only). */
    let peerTickOwed = false
    /** Consecutive `peer-advanced` retries; the first `FF_RETRY_FREE` of a run are not counted toward the quiet budget. */
    let peerAdvancedRuns = 0
    /** The epoch of this page's own last landed commit, and when a commit-key write of anyone else was last seen (`port.now()`). */
    let lastOwnEpoch: string | null = null
    let lastForeignAt: number | null = null
    let lastSeenEpoch: string | null = null
    /** When each foreign marker (owner and prefix) was first seen on this page. */
    const markerFirstSeen = new Map<string, number>()
    /** A Reload press waiting for the loop's check: the one owner of the park runs it inside `settlePark`. */
    let reloadAsk: { result: Promise<ParkCheck>, settle: (verdict: ParkCheck) => void } | null = null
    let netIndex = 0
    /**
     * When each resident's last clean verdict was taken (`port.now()`). An entry lives from a clean `verdictOf` until that
     * resident's next turn, whether `netDecision` or the full tick takes it; a skipped turn puts the same value back, so
     * the age counts from the last real verdict. A hide or Back sweep clears every entry, and the prune drops the entries
     * of ids no longer resident; no ack, peer commit or adoption touches it. A held turn (`markHeld`) neither sets nor
     * restores a clock.
     */
    const cleanVerdictAt = new Map<string, number>()
    /**
     * The residents whose last judgement was withheld for a pending view mark (`viewPassPending`), by a held verdict-point
     * turn or by a skipped spare slice. The first statement of the hold point reads and clears a resident's entry, so the
     * turn that follows, whatever it reaches (a verdict, a spent sweep window, a verdict discarded by `dbChanged`, a
     * throw that becomes a full tick), can never hold again: each judgement the base would make is delayed by at most one
     * of that resident's verdict-point turns. Turns that leave before the verdict point leave the entry alone. The prune
     * drops the entries of ids no longer resident.
     */
    const markHeld = new Set<string>()
    let lastNetAt = port.now()
    /** When a tick last took module scope; the next such tick is `moduleIntervalNow()` later, or the next slot while a sweep owes module scope. */
    let lastModuleNetAt = port.now()
    /**
     * The idle back-off's thresholds; `null` for no back-off (tests only). Production passes no option and so always
     * runs on the constants.
     */
    const quiet = context.idleNet?.quiet === null
        ? null
        : {
            afterMs: context.idleNet?.quiet?.afterMs ?? IDLE_NET_QUIET_AFTER_MS,
            intervalMs: context.idleNet?.quiet?.intervalMs ?? IDLE_NET_QUIET_INTERVAL_MS,
            moduleIntervalMs: context.idleNet?.quiet?.moduleIntervalMs ?? IDLE_NET_QUIET_MODULE_INTERVAL_MS,
        }
    /**
     * The last activity: an edit mark the loop has not yet seen taken, a pass that did anything but end unchanged, a
     * peer park ending, a character becoming resident, a sweep, a replaced database object, or a slot that found
     * something to save. A turn or a full tick held for a reply streaming into its owner also counts, so a streaming
     * owner keeps the page at the cadence a changing resident keeps it at. The idle back-off counts from here, and any activity ends it.
     */
    let lastActivityAt = port.now()
    /** When the last slot that ran `netScan` ran it; the quiet scan interval counts from here. */
    let lastScanAt = Number.NEGATIVE_INFINITY
    /** When `netDecision` last read the commit key; a live peer feed lets later slots skip the read until `FEED_BACKSTOP_MS` has passed. */
    let lastCommitReadAt = Number.NEGATIVE_INFINITY
    /** The database object the last scan gate saw; a different one is activity. */
    let lastSeenDb: Database | null = null
    /** Whether the current net slot ran `netScan`; set by the scan gate, read by `netSlot`. */
    let scanRan = false
    /** A hide or Back sweep happened since the last scan: the next scan reads every stub overlay, whatever the quiet back-off says. */
    let untrustedScanOwed = false
    /** A sweep owes one net slot now, whatever `lastNetAt` says. */
    let sweepSlotOwed = false
    /**
     * A hide or Back sweep owes every resident one whole verdict: the next scan turns it into `wholeOwed`, the residents
     * whose next turn runs the whole verdict even if their character is sliced, and each turn removes its own id.
     */
    let wholeOwedAll = false
    let wholeOwed: Set<string> | null = null
    /** The round-robin position among the open sweeps a spare slot serves; never the rotation's `netIndex`. */
    let sweepIndex = 0
    /** A sweep owes a module-scope tick: every slot takes module scope until one ends saved or not flushed. */
    let moduleSweepOwed = false
    /** Consecutive cut ticks; above zero a redo is owed, and the next net slot is a full tick. */
    let cutTicks = 0
    /** The cut check of the attempt in flight; `null` when the attempt cannot be cut. One attempt runs at a time under the write lock. */
    let activeCut: (() => void) | null = null
    /** The gap recorder of the attempt in flight, a measurement build only; one attempt runs at a time under the write lock. */
    let activeGaps: YieldGapRecorder | null = null
    /** Whether the current idle-net slot's base read and judgement finished, a measurement build only; it tells a failed read from a later fault. */
    let netReadDone = false
    /** The clock reads that bound the current slot's spans, set by `netDecision` and read by `netSlot`; a measurement build only. */
    let netJudgeStartedAt: number | null = null
    let netYieldCalledAt: number | null = null
    let netResumedAt: number | null = null
    /** The time the current slot's verdict spent waiting between its stages; `spanBMs` leaves it out. */
    let netVerdictWaitedMs = 0
    /**
     * The characters the latest attempts whose commit landed could not encode. A character leaves it when a pass encodes
     * it, or when it is no longer in the database; an attempt whose commit did not land changes nothing here.
     */
    const unsavable = new Map<string, UnsavableCharacter>()
    /**
     * The modules, preset lists, settings fields and plugin-data keys the latest attempts whose commit landed could not
     * encode, by `scope:key`. A front item is replaced by what each landed pass skipped (every pass encodes the front); a
     * module item only by a pass that encoded the modules.
     */
    const unsavableItems = new Map<string, SkippedItem>()

    function namedByBase(key: CommitKey): boolean {
        return namesManifest(key, encoder.manifestKey)
    }

    /** Whether the page may save over this base. A pending attempt that is the base's `current` is adopted here, before any plan. */
    function judge(read: Store2Read): Judged {
        const pendingBefore = MEASURE ? encoder.pendingKey : null
        const classified = classifyCommitRead(read)
        const revision = read.token.kind === 'revision'
        if (classified.status !== 'parsed' || classified.value.current === null) {
            return { kind: 'stop', reason: 'replaced', key: classified.status === 'parsed' ? classified.value : null, revision }
        }
        const key = classified.value
        const current = classified.value.current.key
        if (key.epoch !== lastSeenEpoch) {
            if (lastSeenEpoch !== null && key.epoch !== lastOwnEpoch && committer.ownsEpoch?.(key.epoch) !== true) {
                lastForeignAt = port.now()
            }
            lastSeenEpoch = key.epoch
        }
        if (current === encoder.manifestKey || encoder.adoptIfCurrent(current)) {
            if (MEASURE && pendingBefore !== null && encoder.pendingKey === null) {
                noteSignalAdopted()
            }
            seedBaseline(key)
            return { kind: 'ok' }
        }
        const lineage = context.lineage
        if (lineage === undefined) {
            return { kind: 'stop', reason: 'peer-commit', key, revision }
        }
        // A peer restore, import or install is never consentable, whether or not the line proves anything: the stamp
        // differs from the baseline's until a judged `ok` moves the baseline.
        const base = lineage.base
        const stamp = replacedStamp(key)
        if (base === 'unknown' ? stamp !== null : stamp !== base.stamp) {
            return { kind: 'stop', reason: 'tree-replaced', key, revision }
        }
        // Proven only along one line over a growing `seq`; a key without a valid line, a stale tip or a baseline that is
        // unknown is unproven, and the page parks as it did before the proof existed.
        const line = lineIdOf(key)
        const descends = base !== 'unknown' && line !== null && line === base.line && key.seq > base.seq
        return { kind: 'stop', reason: 'peer-commit', key, revision, descends }
    }

    /**
     * Replaces the descent baseline whole from a commit key. Called only for a judged `ok` and, in the same synchronous
     * step as `acknowledge`, for an own landed commit, so the baseline and the encoder's manifest never diverge. A judged
     * `ok` also follows a taken fast-forward, before this page's own commit of its answers, so the peer's reads that waited
     * are settled here.
     */
    function seedBaseline(key: CommitKey): void {
        context.fastForward?.settled()
        if (context.lineage !== undefined) {
            context.lineage.base = { line: lineIdOf(key), stamp: replacedStamp(key), seq: key.seq }
        }
    }

    /** A peer commit the line proves descends from this page's baseline, on a page with a fast-forward, and not the epoch Save mine was agreed over. */
    function descendsStop(judged: Judged): boolean {
        return context.fastForward !== undefined && judged.kind === 'stop' && judged.reason === 'peer-commit' && judged.descends === true
            && !(consent !== null && judged.key?.epoch === consent)
    }

    function parkOf(judged: Extract<Judged, { kind: 'stop' }>): Park {
        return {
            reason: judged.reason,
            descends: judged.descends,
            epoch: judged.key?.epoch ?? null,
            namedMine: judged.key === null ? false : namedByBase(judged.key),
            revision: judged.revision,
            asked: false,
            noticed: false,
            autoExport: 'pending',
        }
    }

    /** Clears the waiting line: every exit of a deferral (applied, parked, unparked, committed over an ok base, stopped) ends it. */
    function clearPeerWaiting(): void {
        context.fastForward?.invalidate()
        port.setPeerWaiting?.(false)
    }

    /** Counts the clean parks a person was shown a question for: a dialog built for an older one is answered `moved`. */
    let cleanPromptSerial = 0

    /** Ends the park. A Reload press still waiting for its check is answered `moved`. */
    function unpark(): void {
        clearPeerWaiting()
        park = null
        lastActivityAt = port.now()
        port.setStopped('')
        const waiting = reloadAsk
        reloadAsk = null
        waiting?.settle('moved')
    }

    function isParked(): boolean {
        return park !== null
    }

    /** Hands a Reload press to the loop; presses made before the loop serves one share its answer. */
    function requestReload(): Promise<ParkCheck> {
        if (park === null) {
            return Promise.resolve('moved')
        }
        if (reloadAsk === null) {
            let settle: (verdict: ParkCheck) => void = () => { }
            const result = new Promise<ParkCheck>((resolve) => { settle = resolve })
            reloadAsk = { result, settle }
        }
        return reloadAsk.result
    }

    /** Whether the page holds an edit that only a full pass can judge: the content flag. A port with no flag has `isDirty()`. */
    function contentUnsaved(): boolean {
        return port.contentState?.().unsaved ?? port.isDirty()
    }

    /** The count of marks the page has raised; a judgement that began at one serial is void when the serial moves. A port with no flag has a constant. */
    function markSerial(): number {
        return port.contentState?.().marks ?? 0
    }

    /**
     * Whether a value judgement cannot decide: a pending attempt, an unheld slot, a stub that needs a full pass, or an
     * unsavable character or item.
     */
    function undecided(scan: NetScan): boolean {
        return encoder.pendingKey !== null || scan.unheld || scan.stubsNeedFull || unsavable.size > 0 || unsavableItems.size > 0
    }

    /**
     * The resident non-stub character slots a judgement covers: every one for `all`, and for `marked` those a tracker
     * entry names. `unnameable` when an entry stands for no `chaId` (`trackedChaIdOf`), which no slot can answer for.
     * An entry that names no resident slot is skipped: a removal or a rename is judged through the front verdict.
     */
    function judgedSlots(db: Database, scope: 'marked' | 'all'): Array<character | groupChat> | 'unnameable' {
        const residents = (db.characters as Array<character | groupChat | null>).filter(
            (candidate): candidate is character | groupChat => typeof candidate === 'object' && candidate !== null && !isColdStub(candidate))
        if (scope === 'all') {
            return residents
        }
        const named = new Set<string>()
        for (const mark of port.tracker.character) {
            const chaId = trackedChaIdOf(mark)
            if (chaId === null) {
                return 'unnameable'
            }
            named.add(chaId)
        }
        return residents.filter(slot => named.has(String((slot as { chaId?: unknown }).chaId ?? '')))
    }

    /**
     * The per-slot rule: a resident is unchanged when it equals the acknowledged encoding or differs only in view state.
     * The cheaper shadowed verdict goes first.
     */
    function slotUnchanged(slot: character | groupChat): boolean {
        return encoder.verdictOf(slot) === 'clean' || encoder.contentVerdictOf(slot) === 'clean'
    }

    /**
     * The value judgement of a parked page: `clean` only when the front and every covered resident equal the
     * acknowledged encoding apart from view state. Undecided (a pending attempt that a base read does not settle, an
     * unheld slot, a stub that needs a full pass, an unsavable character or item, a front or resident that is not clean,
     * a tracker entry no slot can answer for, an unfinished judgement or a fault) is `dirty`. `moved` when the loop is
     * no longer parked.
     * No pass runs while the loop is here. The judgement itself changes no park state, so one that outlives its
     * deadline cannot race the loop. A clean answer is void when the content flag or the mark serial moved meanwhile.
     */
    async function judgePage(parked: Park, scope: 'marked' | 'all'): Promise<ParkCheck> {
        let cancelled = false
        try {
            if (encoder.pendingKey !== null) {
                await recheckPark(parked)
            }
            if (!isParked()) {
                return 'moved'
            }
            if (contentUnsaved()) {
                return 'dirty'
            }
            const serial = markSerial()
            const judge = async (): Promise<ParkCheck> => {
                const db = port.getDatabase()
                if (undecided(encoder.netScan(db))) {
                    return 'dirty'
                }
                if (await encoder.frontVerdictOf(db) !== 'clean' || port.getDatabase() !== db) {
                    return 'dirty'
                }
                const slots = judgedSlots(db, scope)
                if (slots === 'unnameable') {
                    return 'dirty'
                }
                for (const slot of slots) {
                    if (cancelled) {
                        return 'dirty'
                    }
                    if (!slotUnchanged(slot)) {
                        return 'dirty'
                    }
                    if (port.yieldImmediately?.() !== true) {
                        await (port.yieldNow !== undefined ? port.yieldNow() : yieldToEventLoop())
                    }
                    if (port.getDatabase() !== db) {
                        return 'dirty'
                    }
                }
                return 'clean'
            }
            const result = await Promise.race([judge(), port.sleep(PARK_CHECK_MAX_MS).then((): ParkCheck => 'dirty')])
            // Defensive: only settlePark changes the park while it is here, so this does not fire today.
            if (!isParked()) {
                return 'moved'
            }
            // A mark that arrived while the page was judged outranks a clean verdict.
            if (result === 'clean' && (contentUnsaved() || markSerial() !== serial)) {
                return 'dirty'
            }
            return result
        } catch (error) {
            console.error(error)
            return 'dirty'
        } finally {
            cancelled = true
        }
    }

    /**
     * The check run by `settlePark` for a Reload press: `judgePage` over every resident. A `dirty` answer marks the
     * page, so the loop's unsaved question follows in the same step. A `clean` answer records the mark serial it was
     * given at, which the loop reads to see a mark that lands after it. The person's Reload reads the page again at the
     * instant of reload.
     */
    async function checkBeforeReload(parked: Park): Promise<ParkCheck> {
        const result = await judgePage(parked, 'all')
        if (result === 'dirty') {
            port.markUnsaved?.()
        } else if (result === 'clean') {
            parked.reloadCleanAt = markSerial()
        }
        return result
    }

    function setPark(next: Park): void {
        clearPeerWaiting()
        consent = null
        park = next
        if (next.reason !== 'same-record') {
            // Answers belong to a `same-record` park: a park of any other kind asks its own question.
            resolution = null
            if (next.reason === 'replaced' || next.reason === 'tree-replaced') {
                keepPreviousOwed = false
            }
        }
        if (next.guard !== undefined) {
            context.fastForward?.guard.pin(next.guard)
        }
        if (next.reason === 'replaced') {
            port.setStopped('replaced')
        }
    }

    function promptOf(parked: Park, unsaved: boolean): PeerParkPrompt {
        // Records both sides changed are answered one by one in their own dialog: never Save mine, never an export.
        if (parked.reason === 'same-record') {
            return { reason: 'peer-commit', unsaved, offers: ['reload'], saveMineUnavailable: 'carries' }
        }
        if (parked.reason === 'replaced') {
            return { reason: parked.reason, unsaved, offers: ['reload'], saveMineUnavailable: 'replaced' }
        }
        // A peer restore, import or install: this tab's version never replaces it, on web or Node.
        if (parked.reason === 'tree-replaced') {
            return unsaved
                ? { reason: parked.reason, unsaved, offers: ['reload', 'export-first'], saveMineUnavailable: 'tree-replaced' }
                : { reason: parked.reason, unsaved, offers: ['reload'], saveMineUnavailable: 'tree-replaced' }
        }
        // A plan was about to undo what the fast-forward took from a peer: asked once, and the park stands until answered.
        if (parked.reason === 'ff-revert') {
            if (context.session.kind === 'node' || parked.revision) {
                return unsaved
                    ? { reason: parked.reason, unsaved, offers: ['reload', 'export-first'], saveMineUnavailable: 'node' }
                    : { reason: parked.reason, unsaved, offers: ['reload'], saveMineUnavailable: 'node' }
            }
            return unsaved ? { reason: parked.reason, unsaved, offers: ['reload', 'save-mine'] } : { reason: parked.reason, unsaved, offers: ['reload'] }
        }
        // A clean page whose descent is unproven may be missing its own committed edits from the store, so it is offered
        // the export too.
        const exportFirst = unsaved || parked.descends === false
        if (context.session.kind === 'node' || parked.revision) {
            return exportFirst
                ? { reason: parked.reason, unsaved, offers: ['reload', 'export-first'], saveMineUnavailable: 'node' }
                : { reason: parked.reason, unsaved, offers: ['reload'], saveMineUnavailable: 'node' }
        }
        if (!unsaved) {
            return { reason: parked.reason, unsaved, offers: exportFirst ? ['reload', 'export-first'] : ['reload'] }
        }
        if (parked.blocked !== undefined) {
            return { reason: parked.reason, unsaved, offers: ['reload'], saveMineUnavailable: 'carries', blocked: parked.blocked }
        }
        if (encoder.hasStubs(port.getDatabase()) && !parked.namedMine) {
            return { reason: parked.reason, unsaved, offers: ['reload'], saveMineUnavailable: 'carries', blocked: stubNamesOf(port.getDatabase()) }
        }
        return { reason: parked.reason, unsaved, offers: ['reload', 'save-mine'] }
    }

    /** Reads the base and re-judges a parked loop: a base that is the page's again unparks, a newer one is asked about afresh. */
    async function recheckPark(parked: Park): Promise<void> {
        let read: Store2Read
        try {
            read = await port.withWriteLock(() => committer.readCommit())
        } catch (error) {
            console.error(error)
            return
        }
        const judged = judge(read)
        // An ff-revert park is replaced only by a replaced tree; an `ok` or a later peer commit keeps the one question.
        if (parked.reason === 'ff-revert' && !(judged.kind === 'stop' && judged.reason !== 'peer-commit')) {
            return
        }
        if (parked.reason === 'same-record' && judged.kind === 'stop' && judged.reason === 'peer-commit' && judged.descends === true) {
            // A further peer commit that descends: the park stands and the next pass derives its records afresh, so no answer is left stale.
            return
        }
        if (judged.kind === 'ok') {
            resolution = null
            unpark()
            return
        }
        const next = parkOf(judged)
        if (next.epoch === parked.epoch && next.reason === parked.reason && next.descends === parked.descends) {
            return
        }
        next.autoExport = parked.autoExport
        if (parked.blocked !== undefined && !next.namedMine) {
            next.blocked = parked.blocked
        }
        // A person who saw the clean question keeps it only while the newer park offers the same things: other offers
        // (the export once the descent is unproven) are shown afresh, and a Reload pressed on the older dialog after the newer park was judged is answered `moved`.
        const sameOffers = sameClean(promptOf(parked, false), promptOf(next, false))
        next.noticed = parked.noticed && sameOffers
        if (parked.noticed && !sameOffers) {
            cleanPromptSerial += 1
        }
        setPark(next)
    }

    /**
     * Asks the person about the records of a `same-record` park, once per park. The question runs outside the loop's turn
     * and under no lock: the park can be replaced while it is open (a restore, an import), and then its answer is dropped.
     * An answer only sets the resolution and ends the park; the next pass applies it under the write lock, over the newest
     * peer tree, so nothing in the database changes while the dialog is open.
     */
    function askConflicts(parked: Park): void {
        const conflicts = parked.conflicts ?? []
        const resolve = context.peer.resolve
        if (parked.asked || resolve === undefined) {
            return
        }
        parked.asked = true
        void new Promise<Readonly<Record<string, ConflictChoice>>>((settle) => { settle(resolve.call(context.peer, { conflicts })) }).then(
            (given) => {
                if (park !== parked) {
                    return
                }
                const answers = new Map(resolution ?? [])
                for (const record of conflicts) {
                    const choice = given[record.id]
                    answers.set(record.id, { choice: choice !== undefined && record.choices.includes(choice) ? choice : record.preselect, fingerprint: record.fingerprint })
                }
                resolution = answers
                unpark()
                peerTickOwed = true
                port.requestPass()
            },
            (error: unknown) => {
                port.reportUncountedFailure(error, 1)
                void port.sleep(1000).then(() => { parked.asked = false })
            },
        )
    }

    async function settlePark(): Promise<void> {
        let parked = park
        if (parked === null) {
            return
        }
        if (peerSignal) {
            peerSignal = false
            await recheckPark(parked)
            parked = park
            if (parked === null) {
                return
            }
        }
        // The settle after a clean Reload answer: a mark that landed since the answer (or a set content flag) shows the clean
        // prompt again, so the page never stays parked with a prompt that no longer matches it.
        let reshow = false
        if (parked.reloadCleanAt !== undefined) {
            reshow = markSerial() !== parked.reloadCleanAt || contentUnsaved()
            parked.reloadCleanAt = undefined
        }
        const asked = reloadAsk
        if (asked !== null) {
            reloadAsk = null
            asked.settle(await checkBeforeReload(parked))
            parked = park
            if (parked === null) {
                return
            }
        }
        // Routed before the clean branch: a conflict whose mine side is an unmarked edit must still be asked.
        if (parked.reason === 'same-record') {
            askConflicts(parked)
            return
        }
        // An asked park keeps its one question: nothing between here and the question can clear `asked`.
        if (parked.asked) {
            return
        }
        // The prompt is unsaved when the content flag stands, or when a value judgement over the marked residents and the
        // front finds a difference. A judgement already clean at this mark serial is not repeated.
        let unsaved = false
        if (port.isDirty()) {
            if (contentUnsaved()) {
                unsaved = true
            } else if (parked.judgedAt !== markSerial()) {
                const serial = markSerial()
                const verdict = await judgePage(parked, 'marked')
                if (verdict === 'moved' || park !== parked) {
                    return
                }
                if (verdict === 'clean') {
                    parked.judgedAt = serial
                } else {
                    unsaved = true
                }
            }
        }
        if (!unsaved) {
            if (!parked.noticed || reshow) {
                if (reshow) {
                    // A dialog built for the older question answers `moved` when its Reload is pressed.
                    cleanPromptSerial += 1
                }
                parked.noticed = true
                const serial = cleanPromptSerial
                context.peer.parkedClean(promptOf(parked, false), () => ({
                    parked: park !== null,
                    dirty: contentUnsaved() || park?.asked === true || (park?.reloadCleanAt !== undefined && markSerial() !== park.reloadCleanAt),
                    drafts: port.hasDrafts(),
                }), () => serial === cleanPromptSerial ? requestReload().then((verdict): ParkCheck => serial === cleanPromptSerial ? verdict : 'moved') : Promise.resolve<ParkCheck>('moved'), () => encoder.manifestKey)
            }
            return
        }
        parked.asked = true
        const asking = promptOf(parked, true)
        // Once per park lifetime, before the question, and only where the tab can neither save over the peer nor be replaced.
        if (asking.saveMineUnavailable === 'node' && parked.autoExport === 'pending' && context.peer.autoExport !== undefined) {
            parked.autoExport = 'running'
            // No await sits between the busy check and the call to the handler. The handler itself may await before its own
            // busy entry registers, so a busy action starting in that narrow window is not excluded.
            if (isBusy()) {
                parked.autoExport = 'failed'
            } else {
                try {
                    parked.autoExport = await context.peer.autoExport(encoder.manifestKey) === 'saved' ? 'done' : 'failed'
                } catch (error) {
                    parked.autoExport = 'failed'
                    port.reportUncountedFailure(error, 5)
                }
            }
        }
        const prompt: PeerParkPrompt = parked.autoExport === 'done'
            ? { ...asking, autoExport: 'saved' }
            : parked.autoExport === 'failed' ? { ...asking, autoExport: 'not-finished' } : asking
        let answer: PeerOffer
        try {
            answer = await context.peer.decide(prompt)
        } catch (error) {
            parked.asked = false
            port.reportUncountedFailure(error, 1)
            await port.sleep(1000)
            return
        }
        const choice: PeerOffer = prompt.offers.includes(answer) ? answer : 'reload'
        if (choice === 'save-mine' && parked.reason === 'ff-revert') {
            // No consent: the pass that follows judges `ok` and commits through `commit`, so it never overwrites a peer.
            context.fastForward?.guard.disarm(parked.guard ?? [])
            unpark()
            port.requestPass()
            return
        }
        if (choice === 'save-mine' && parked.epoch !== null) {
            consent = parked.epoch
            unpark()
            port.requestPass()
            return
        }
        if (choice === 'export-first') {
            try {
                if (await context.peer.exportThisTab(encoder.manifestKey) !== 'saved') {
                    // A cancel is not a save failure, and a failed write was already told by its writer: the person is asked again, without the failure alert.
                    parked.asked = false
                    return
                }
            } catch (error) {
                // The person keeps an in-app action: the question is asked again after the wait.
                parked.asked = false
                await port.sleep(port.reportUncountedFailure(error, 5))
                return
            }
        }
        context.peer.reload()
        await port.sleepForever()
    }

    /**
     * The block name a tracker entry stands for: a string as it is, a usable number in its text form, and null for
     * anything else. `toSave.character` is declared string[] but holds raw chaIds, so this is the one place an entry
     * becomes a `chaId`; `marksOf` and the judgement both read it through here.
     */
    function trackedChaIdOf(mark: unknown): string | null {
        return typeof mark === 'string' ? mark : typeof mark === 'number' && isUsableCharacterId(mark) ? String(mark) : null
    }

    /**
     * Whether the sticky front's mark, which carries no evidence at all, is left unnamed: the previous trim kept it as the
     * front, no write of this window names it, and the effect tree proves it tracked that character, chat by chat, from
     * before the window until the snapshot or the run's end. Only one present slot may carry the id. Every unknown
     * answers false, so the id is named like any other mark with no evidence.
     */
    function stickyCarried(snapshot: Store2Snapshot, db: Database, chaId: string): boolean {
        const toSave = snapshot.toSave
        if (toSave.stickyFront === undefined || trackedChaIdOf(toSave.stickyFront) !== chaId || toSave.evidence?.has(chaId) === true) {
            return false
        }
        if (unsavable.has(chaId) || !Array.isArray(db.characters)) {
            return false
        }
        let slot: object | null = null
        for (const candidate of db.characters as unknown[]) {
            if (typeof candidate === 'object' && candidate !== null && trackedChaIdOf((candidate as { chaId?: unknown }).chaId) === chaId) {
                if (slot !== null) {
                    return false
                }
                slot = candidate
            }
        }
        if (slot === null) {
            return false
        }
        const run = runOf(toSave.covers, slot)
        const covered = run !== null && carryCovered(run, slot, toSave.epoch ?? 0)
        if (MEASURE) {
            noteCoverState(coverStateOf(run, slot, toSave.epoch ?? 0))
            if (covered) {
                noteStickyCarried()
            }
        }
        return covered
    }

    /** What the tree's cover says of `slot` in window `epoch`, for the meter: the first reason it has none, else `ready`. */
    function coverStateOf(run: RunCover | null, slot: object, epoch: number): CoverState {
        if (run === null || !run.sealed) {
            return 'none'
        }
        if (run.endedAt !== null && run.endedAt < epoch) {
            return 'ended'
        }
        if (!ready(run, epoch)) {
            return 'open'
        }
        const chats = (slot as { chats?: unknown }).chats
        if (Array.isArray(chats)) {
            for (const chat of chats as unknown[]) {
                const family = typeof chat === 'object' && chat !== null ? run.families.get(chat) : undefined
                if (family === undefined || family.swept) {
                    return 'noFamily'
                }
            }
        }
        return 'ready'
    }

    /** The one present character object with this id, or null when none or more than one holds it. */
    function uniqueSlotOf(db: Database, chaId: string): object | null {
        if (!Array.isArray(db.characters)) {
            return null
        }
        let found: object | null = null
        for (const candidate of db.characters as unknown[]) {
            if (typeof candidate === 'object' && candidate !== null && trackedChaIdOf((candidate as { chaId?: unknown }).chaId) === chaId) {
                if (found !== null) {
                    return null
                }
                found = candidate
            }
        }
        return found
    }

    /**
     * Which chats of a marked character a narrowed encode may leave unread: only when the hook is trusted (the caller
     * checks), this window's note named chats (a ledger set, never WHOLE), the encoder can key a chat, and the tree's run for
     * the one present slot is alive through the snapshot. A chat is read when it has no key, the snapshot's or the live
     * window's ledger names it, the live ledger is WHOLE, or its own family is not ready: every unknown reads.
     */
    function narrowSpecOf(snapshot: Store2Snapshot, db: Database, chaId: string): NarrowSpec | null {
        const toSave = snapshot.toSave
        const keyOf = port.chatKeyOf
        const ledger = toSave.chats?.get(chaId)
        if (keyOf === undefined || !(ledger instanceof Set) || unsavable.has(chaId)) {
            return null
        }
        const slot = uniqueSlotOf(db, chaId)
        const epoch = toSave.epoch ?? 0
        const run = slot === null ? null : runOf(toSave.covers, slot)
        if (MEASURE) {
            noteCoverState(slot === null ? 'ambiguous' : coverStateOf(run, slot, epoch))
        }
        if (run === null || !narrowRun(run, epoch)) {
            return null
        }
        return {
            mustRead: (chat, key) => {
                if (key === undefined || ledger.has(key)) {
                    return true
                }
                const live = port.tracker.chats?.get(chaId)
                if (live !== undefined && (!(live instanceof Set) || live.has(key))) {
                    return true
                }
                return !chatCovered(run, chat, epoch)
            },
        }
    }

    /**
     * The marked characters, and apart from them those that only the view evidence names: a present id counts as view-only
     * only when the hook is trusted, the snapshot carries no taint, the character's evidence is `view` alone, it is not
     * unsavable and the pass is neither whole nor a rewrite. Anything else is a plain mark, except the sticky front with no
     * evidence that the tree covers (`stickyCarried`): a window that wrote nothing to it leaves it out of the pass.
     */
    function marksOf(snapshot: Store2Snapshot, db: Database, rewriteAll: boolean): { marked: Set<string>, viewOnly: Set<string>, narrow: Map<string, NarrowSpec> } {
        const startedAt = MEASURE ? performance.now() : 0
        const present = presentChaIds(db)
        const marked = new Set<string>()
        const viewOnly = new Set<string>()
        const narrow = new Map<string, NarrowSpec>()
        const viewTrusted = port.viewMarksTrusted?.() === true && snapshot.toSave.evidenceTainted !== true && !snapshot.whole && !rewriteAll
        // toSave.character is declared string[] but holds raw chaIds: a mark names the block of its text form.
        for (const mark of snapshot.toSave.character) {
            const chaId = trackedChaIdOf(mark)
            if (chaId !== null && present.has(chaId)) {
                if (viewTrusted && snapshot.toSave.evidence?.get(chaId) === 'view' && !unsavable.has(chaId)) {
                    viewOnly.add(chaId)
                } else if (viewTrusted && stickyCarried(snapshot, db, chaId)) {
                    // Carried whole: its acknowledged entry stands, exactly as for a resident no mark names.
                } else {
                    marked.add(chaId)
                    const spec = viewTrusted ? narrowSpecOf(snapshot, db, chaId) : null
                    if (spec !== null) {
                        narrow.set(chaId, spec)
                    }
                }
            }
        }
        if (MEASURE) {
            noteSavePre('marksMs', performance.now() - startedAt)
        }
        return { marked, viewOnly, narrow }
    }

    function requestOf(snapshot: Store2Snapshot | null, db: Database, rewriteAll: boolean, netChaId: string | null, modulesOnly = false): SavePassRequest {
        const gaps = MEASURE ? startYieldGaps() : null
        // Only a tick (no snapshot, not Save mine) may yield on a page that asks to skip, and only through the request hook.
        // Marked and Save-mine passes keep the page rule, so a frozen page's marked pass never waits in a yield.
        const requestHook = snapshot === null && !rewriteAll && port.onRequest !== undefined
        const pageSkip = () => port.yieldImmediately?.() === true
        // `skip` sits in the budget, not in `yieldFn`, so a measurement build's replaced yield is bypassed too.
        // Once a pass is due the tick takes no further yield: it finishes as one task and the marked pass follows.
        // The raced yield is a message, an ordinary task: `scheduler.yield()` continues ahead of the other tasks of
        // the hidden page, so a request's callback (a task) would wait behind the whole tick. The unraced yield
        // keeps the platform's default primitive.
        const skip = () => pageSkip() && (!requestHook || port.isDue())
        const yieldFn = (): Promise<void> => {
            if (!requestHook || !pageSkip()) {
                return gaps !== null ? gaps.yield() : yieldToEventLoop()
            }
            let release = (): void => {}
            const requested = new Promise<void>((resolve) => {
                release = port.onRequest?.(resolve) ?? release
            })
            const yielded = gaps !== null ? gaps.yield(requested, yieldByMessage) : Promise.race([yieldByMessage(), requested])
            return yielded.finally(release)
        }
        // A pass that neither measures nor races keeps the budget's own default yield.
        const budget = requestHook || (MEASURE && gaps !== null) ? createYieldBudget({ yieldFn, skip }) : createYieldBudget({ skip })
        // A full or module tick on a hidden Android page ends at the first yield after a pass becomes due, within the
        // consecutive-cut limit. A verdict tick (it names a character) is never cut: it names the one character the
        // verdict found different, and a cut would leave that difference unsaved until the redo. A full tick that
        // the round-robin gave a resident stays cuttable and can be cut between the stages of that character's emit;
        // the redo takes the same scope. The check reads the page rule live, so a tick that has become visible is not cut.
        const cuttable = requestHook && netChaId === null && cutTicks < CUT_TICKS_LIMIT
        const cutNow = (): void => {
            if (cuttable && pageSkip() && port.isDue()) {
                throw new TickCut()
            }
        }
        activeCut = cuttable ? cutNow : null
        const yielding = cuttable
            ? { yield: async (): Promise<void> => { await budget.maybeYield(); cutNow() } }
            : { yield: () => budget.maybeYield() }
        const request = shapeOf(snapshot, db, rewriteAll, netChaId, yielding, modulesOnly)
        if (port.chatKeyOf !== undefined) {
            request.chatKeyOf = port.chatKeyOf
        }
        if (MEASURE) {
            activeGaps = gaps
            request.pageHidden = port.pageHidden?.() === true
            request.pageSkip = pageSkip()
            gaps?.describe(request)
            if (snapshot === null) {
                request.peekMarks = () => peekSaveMarks(port)
            }
        }
        return request
    }

    /**
     * The least time between two module-scope ticks now. It lengthens to the quiet module interval only when a
     * module-scope tick has ended unchanged and nothing has happened since (`lastModuleNetAt` is then later than every
     * activity, and a tick that wrote or failed bumps the activity clock after its own stamp, as does a tick held for a
     * reply at its own stamp), and never on a hidden page.
     */
    function moduleIntervalNow(): number {
        if (quiet !== null && port.pageHidden?.() !== true && lastModuleNetAt > lastActivityAt) {
            return Math.max(moduleMs, quiet.moduleIntervalMs)
        }
        return moduleMs
    }

    /** Whether the next tick takes module scope: a sweep owes it, or the module interval has passed. */
    function modulesDueNow(now: number): boolean {
        return moduleSweepOwed || now - lastModuleNetAt >= moduleIntervalNow()
    }

    /**
     * Whether a reply is streaming into this character's chat and the idle net must leave it to the marked passes. An
     * unsavable character is never held: its retry pass keeps its turn.
     */
    function heldForReply(chaId: string): boolean {
        return port.replyOwners?.().has(chaId) === true && !unsavable.has(chaId)
    }

    /**
     * The request of one pass. A marked pass takes its modules from the snapshot's flag. A tick takes module scope at
     * most once per module interval: with no resident character the tick still runs and carries the modules until they are
     * due; with residents the character round-robin is unchanged and module scope rides on whichever tick is next once
     * due. The module clock advances when a tick takes module scope, so a check that fails waits for the next one, unless a sweep still owes module scope.
     * A tick given `netChaId` is a verdict slot's pass: it names that character, takes no module scope, and leaves the
     * round-robin index and the module clock alone, because the slot that judged the character already consumed its turn.
     */
    function shapeOf(snapshot: Store2Snapshot | null, db: Database, rewriteAll: boolean, netChaId: string | null, yielding: { yield: () => Promise<void> }, modulesOnly = false): SavePassRequest {
        if (snapshot !== null) {
            const { marked, viewOnly, narrow } = marksOf(snapshot, db, rewriteAll)
            return {
                marked, modules: snapshot.toSave.modules, whole: snapshot.whole, rewriteAll, ...yielding,
                ...(viewOnly.size > 0 ? { viewOnly } : {}),
                ...(narrow.size > 0 ? { narrow } : {}),
                ...(snapshot.toSave.evidenceTainted === true ? { viewBasisReset: true } : {}),
            }
        }
        if (netChaId !== null) {
            return { marked: new Set(), modules: false, whole: false, net: { chaId: netChaId, modules: false }, ...yielding }
        }
        const now = port.now()
        const modulesDue = modulesDueNow(now)
        if (modulesDue) {
            lastModuleNetAt = now
        }
        if (modulesOnly) {
            // Due modules as the sole reason: no resident is read, so the round-robin index and every clean clock stay.
            return { marked: new Set(), modules: modulesDue, whole: false, net: { chaId: null, modules: modulesDue }, ...yielding }
        }
        const residentsStartedAt = MEASURE ? performance.now() : 0
        const residents = residentChaIds(db)
        if (MEASURE) {
            noteSavePre('residentsMs', performance.now() - residentsStartedAt)
        }
        if (residents.length === 0) {
            return { marked: new Set(), modules: modulesDue, whole: false, net: { chaId: null, modules: modulesDue }, ...yielding }
        }
        const index = netIndex % residents.length
        netIndex = (index + 1) % residents.length
        if (heldForReply(residents[index])) {
            // A reply still streaming into the owner is activity, as a tick naming a changing owner is. The owner's
            // clean clock stays, and the tick keeps module scope.
            lastActivityAt = now
            return { marked: new Set(), modules: false, whole: false, net: { chaId: null, modules: modulesDue }, ...yielding }
        }
        cleanVerdictAt.delete(residents[index])
        return { marked: new Set(), modules: false, whole: false, net: { chaId: residents[index], modules: modulesDue }, ...yielding }
    }

    /**
     * Whether a module question that holds the loop is passed now. Only a hidden page whose acknowledged encoding holds
     * the module set passes it: the leaving page saves everything else with the modules carried whole, the question stays
     * open, and a visible page keeps the hold. Read live at each use, so a page that turns visible between the gate and
     * the valve answer keeps the quiet hold.
     */
    function hiddenHeldAdmits(): boolean {
        return port.pageHidden?.() === true && encoder.carriesModules()
    }

    /** Whether a pass may run now. Over a fast-forward's wait no pass can save, so none runs until it is over; it is dropped then. */
    function deferralAdmits(): boolean {
        if (deferral === null) {
            return true
        }
        if (deferral.over === null) {
            return hiddenHeldAdmits()
        }
        if (!deferral.over()) {
            return false
        }
        deferral = null
        return true
    }

    /**
     * The plan of one pass over the live list. A module stub the planner cannot carry is brought in through the context's
     * valve and the pass is planned again with the same request. The valve never waits for the person while the write
     * lock is held: a load that would ask answers `deferred`, and the pass ends quietly (`ModuleLoadDeferred`), except on
     * a hidden page that admits the hold (`hiddenHeldAdmits`): that pass is planned with the modules carried whole and
     * returns the open flight beside the plan as `held`, with no refusal told. One load
     * is made per module id and pass. A module refusal that survives its load (or that no load can help: an edited stub,
     * or no valve) does not fail the pass: the pass is planned again with the modules carried whole, and the refusal is
     * returned beside that plan so the caller holds the module mark. Characters and chats still save. The modules are
     * carried only when the acknowledged encoding holds them; otherwise the planner's own error surfaces.
     */
    async function planOf(db: Database, request: SavePassRequest): Promise<PlannedPass> {
        const loaded = new Set<string>()
        let planDb = db
        let planRequest = request
        for (;;) {
            try {
                return { plan: await planWithStubLoads(planDb, planRequest), moduleRefusal: null, moduleSet: null, moduleSetFaultId: null, held: null }
            } catch (error) {
                if (error instanceof ModuleSetUnsavableError) {
                    // One module cannot be read and cannot be carried alone: the whole acknowledged module set is carried,
                    // and the characters, chats and settings still save. Without a module set to carry the error surfaces.
                    if (!encoder.carriesModules()) {
                        throw error
                    }
                    const name = error.moduleName !== '' ? error.moduleName : error.id
                    const moduleSet: SkippedItem = { scope: 'moduleSet', key: 'modules', label: `"${name}"`, saved: true, cause: error.fault }
                    return { plan: await planWithStubLoads(planDb, { ...planRequest, carryModules: true }), moduleRefusal: null, moduleSet, moduleSetFaultId: error.id !== '' ? error.id : null, held: null }
                }
                if (!(error instanceof StubRefusedError) || error.kind !== 'module') {
                    throw error
                }
                const loadable = error.reason === 'uncarriable' && context.loadModuleStub !== undefined && !loaded.has(error.chaId)
                if (loadable && context.loadModuleStub !== undefined) {
                    loaded.add(error.chaId)
                    if (MEASURE) {
                        activeGaps?.pause()
                    }
                    const result = await context.loadModuleStub(error.chaId)
                    if (result.kind === 'deferred') {
                        if (hiddenHeldAdmits()) {
                            if (MEASURE) {
                                activeGaps?.resume()
                            }
                            return { plan: await planWithStubLoads(planDb, { ...planRequest, carryModules: true }), moduleRefusal: null, moduleSet: null, moduleSetFaultId: null, held: result.settled }
                        }
                        throw new ModuleLoadDeferred(result.settled)
                    }
                    if (MEASURE) {
                        activeGaps?.resume()
                    }
                    if (result.kind !== 'refused') {
                        planDb = port.getDatabase()
                        planRequest = MEASURE ? { ...request, retry: true } : request
                        continue
                    }
                }
                if (!encoder.carriesModules()) {
                    throw error
                }
                return { plan: await planWithStubLoads(planDb, { ...planRequest, carryModules: true }), moduleRefusal: error, moduleSet: null, moduleSetFaultId: null, held: null }
            }
        }
    }

    async function planWithStubLoads(db: Database, request: SavePassRequest): Promise<SavePlan> {
        try {
            return await encoder.plan(db, request)
        } catch (error) {
            const loadable = error instanceof SharedChaIdStubError || (error instanceof StubRefusedError && error.kind === 'character')
            if (!loadable || context.loadStub === undefined) {
                throw error
            }
            // The stub that shares its id, or that names units its entry no longer holds, is loaded, and the pass is
            // planned once more over the live list. A pass that stays blocked is a failed save the person is told about.
            if (MEASURE) {
                activeGaps?.pause()
            }
            if (!await context.loadStub(error.chaId)) {
                throw error
            }
            if (MEASURE) {
                activeGaps?.resume()
            }
            const retried: SavePassRequest = { ...request, marked: new Set([...request.marked, error.chaId]) }
            if (MEASURE) {
                retried.retry = true
            }
            return await encoder.plan(port.getDatabase(), retried)
        }
    }

    /** Takes the pass's module statement as the standing hold; a pass that planned no modules leaves the hold as it was. */
    function landModuleHold(run: Pick<PassRun, 'moduleHold'>): void {
        if (run.moduleHold !== null) {
            moduleHold = run.moduleHold
        }
    }

    function outcomeOf(result: CommitResult, plan: SavePlan, flags: Pick<PassRun, 'landed' | 'moduleHold'>): Outcome {
        switch (result.status) {
            case 'committed':
                flags.landed = true
                // The commit stored this pass's module encoding; this is before anything below that can throw.
                landModuleHold(flags)
                plan.acknowledge()
                seedBaseline(result.value)
                lastOwnEpoch = result.value.epoch
                if (MEASURE) {
                    noteSignalAck(plan.encoded)
                }
                consent = null
                resolution = null
                keepPreviousOwed = false
                port.broadcast(result.value.epoch)
                // The commit landed and is the acknowledged encoding; only its durability is unconfirmed.
                if (result.flushed === false) {
                    return { kind: 'not-flushed' }
                }
                forced = false
                savetrys = 0
                return { kind: 'saved', wrote: true }
            case 'conflict': {
                const judged = judge(result.current)
                if (judged.kind === 'ok') {
                    return { kind: 'retry', reason: 'conflict', detail: 'A peer\'s write kept landing first.' }
                }
                // A peer commit proven to descend is taken by the next attempt's fast-forward, not parked on.
                return descendsStop(judged)
                    ? { kind: 'retry', reason: 'peer-advanced', detail: 'A peer committed first.' }
                    : { kind: 'park', park: parkOf(judged) }
            }
            case 'failed':
                if (result.cause instanceof Store2StalePageError) {
                    return { kind: 'park', park: parkOf({ kind: 'stop', reason: 'replaced', key: null, revision: false }) }
                }
                if (result.cause instanceof Store2PayloadTooLargeError) {
                    return { kind: 'stop', cause: result.cause, label: tooLargeLabel(result.cause), cleared: null }
                }
                throw result.cause
            case 'abandoned':
                if (result.cause === undefined) {
                    return { kind: 'retry', reason: result.reason, detail: 'The bulk commit did not land.' }
                }
                if (result.cause instanceof Store2PayloadTooLargeError) {
                    return { kind: 'stop', cause: result.cause, label: tooLargeLabel(result.cause), cleared: result.cleared }
                }
                if (result.cause instanceof Store2StalePageError) {
                    return { kind: 'park', park: parkOf({ kind: 'stop', reason: 'replaced', key: null, revision: false }) }
                }
                throw result.cause
            case 'unknown':
                // An outcome lost before the build ran left no manifest of this plan to adopt; the cause is still what
                // the person is told about.
                if (plan.built) {
                    plan.keepAsPending()
                    if (MEASURE) {
                        noteSignalKept(plan.encoded)
                    }
                }
                throw result.cause
            case 'refused':
                if (REPLACED_REFUSALS.has(result.reason)) {
                    return { kind: 'park', park: parkOf({ kind: 'stop', reason: 'replaced', key: null, revision: false }) }
                }
                if (result.reason === 'marker-present') {
                    return { kind: 'retry', reason: result.reason, detail: result.detail }
                }
                throw new Store2CommitRefusedError(result.reason, result.detail)
        }
    }

    /**
     * One try, while stopped, at removing this page load's own bulk marker so that no marker stands on the commit key for
     * peers. A fresh read decides: no own marker means done. The retry ends on `cleared`, `nothing` or `refused` (or a
     * clear a newer page refuses, which never succeeds here); a throw, `failed`, `unknown` or `conflict` is tried again.
     */
    async function releaseOwnMarkerWhileStopped(): Promise<void> {
        try {
            const read = await committer.readCommit()
            const classified = classifyCommitRead(read)
            const staging = classified.status === 'parsed' ? classified.value.staging : null
            if (staging === null || staging.owner !== committer.owner) {
                markerPending = false
                return
            }
            const cleared = await committer.abandonClear(read, staging.owner, staging.prefix)
            if (cleared.status === 'cleared' || cleared.status === 'nothing' || cleared.status === 'refused'
                || ((cleared.status === 'failed' || cleared.status === 'unknown') && cleared.cause instanceof Store2StalePageError)) {
                markerPending = false
            }
        } catch (error) {
            console.error(error)
        }
    }

    /** Stops this tab's saving for the rest of the page load; the edits stay in memory and the tab stays dirty. */
    function stopForTooLarge(cause: Store2PayloadTooLargeError, label: string, cleared: AbandonResult | null): void {
        if (stopped) {
            return
        }
        clearPeerWaiting()
        stopped = true
        console.error(cause)
        markerPending = markerPending || (cleared !== null && cleared.status !== 'cleared' && cleared.status !== 'nothing')
        port.setStopped('too-large', label)
        port.notifyTooLarge?.(label)
    }

    /**
     * Stops this tab's saving for the rest of the page load because the acknowledged encoding could not be built: no pass
     * runs, so nothing is written over the saved data; the edits stay in memory and the tab stays dirty.
     */
    function stopForUnreadable(): void {
        if (stopped) {
            return
        }
        clearPeerWaiting()
        stopped = true
        port.setStopped('stored-unreadable')
        port.notifyStoredUnreadable?.()
    }

    /**
     * Folds the plan of an attempt whose commit landed into `unsavable` and tells the port when the set changed. `newly` is read
     * from the final set, so a character deleted while the pass committed gets no notice.
     */
    function settleUnsavable(plan: SavePlan): void {
        if (unsavable.size === 0 && plan.skipped.length === 0) {
            return
        }
        const before = new Set(unsavable.keys())
        for (const skipped of plan.skipped) {
            unsavable.set(skipped.chaId, skipped)
        }
        for (const chaId of plan.encoded) {
            unsavable.delete(chaId)
        }
        const present = presentChaIds(port.getDatabase())
        for (const chaId of [...unsavable.keys()]) {
            if (!present.has(chaId)) {
                unsavable.delete(chaId)
            }
        }
        const current = [...unsavable.values()]
        const newly = plan.skipped.filter(skipped => !before.has(skipped.chaId) && unsavable.has(skipped.chaId))
        const changed = before.size !== unsavable.size || current.some(entry => !before.has(entry.chaId))
        if (!changed && newly.length === 0) {
            return
        }
        try {
            port.unsavable(current, newly)
        } catch (error) {
            // A notice that fails must not turn a pass that saved into a failed one.
            console.error(error)
        }
    }

    /**
     * Folds the plan of an attempt whose commit landed into `unsavableItems` and tells the port when the set changed.
     * Every pass encodes the front, so its own skips replace the front items. The module items are replaced only by a
     * pass that encoded the modules: a pass that carried them whole says nothing about any module, and a module set
     * carried whole (`moduleSet`) is added to what stands.
     */
    function settleItems(plan: SavePlan, moduleSet: SkippedItem | null): void {
        if (unsavableItems.size === 0 && plan.skippedItems.length === 0 && moduleSet === null) {
            return
        }
        const before = new Set(unsavableItems.keys())
        const next = new Map<string, SkippedItem>()
        for (const [key, item] of unsavableItems) {
            const moduleItem = item.scope === 'module' || item.scope === 'moduleSet'
            if (moduleItem && !plan.modulesEncoded) {
                next.set(key, item)
            }
        }
        for (const item of plan.skippedItems) {
            next.set(`${item.scope}:${item.key}`, item)
        }
        if (moduleSet !== null) {
            next.set(`${moduleSet.scope}:${moduleSet.key}`, moduleSet)
        }
        const newly = [...next].filter(([key]) => !before.has(key)).map(([, item]) => item)
        const changed = before.size !== next.size || newly.length > 0
        unsavableItems.clear()
        for (const [key, item] of next) {
            unsavableItems.set(key, item)
        }
        if (!changed) {
            return
        }
        try {
            port.unsavableItems?.([...next.values()], newly)
        } catch (error) {
            // A notice that fails must not turn a pass that saved into a failed one.
            console.error(error)
        }
    }

    /** `attemptRun` with the gap recorder closed on every exit, a throw included, before the pass's own waits begin. */
    async function attemptOf(run: PassRun, tick: boolean, netChaId: string | null, modulesOnly = false): Promise<Outcome> {
        try {
            return await attemptRun(run, tick, netChaId, modulesOnly)
        } finally {
            if (MEASURE) {
                activeGaps?.finish()
                activeGaps = null
            }
            activeCut = null
        }
    }

    async function attemptRun(run: PassRun, tick: boolean, netChaId: string | null, modulesOnly = false): Promise<Outcome> {
        if (MEASURE && !tick) {
            noteSignalPassStart()
        }
        if (MEASURE) {
            beginSavePre()
        }
        if (!tick) {
            // Before the snapshot, so a slot write the hook makes is encoded by this pass. It never fails a pass.
            const syncStartedAt = MEASURE ? performance.now() : 0
            runBeforeSnapshot(port)
            if (MEASURE) {
                noteSavePre('presetSyncMs', performance.now() - syncStartedAt)
            }
        }
        const snapshotStartedAt = MEASURE && !tick ? performance.now() : 0
        run.snapshot = tick ? null : takeStore2Snapshot(port)
        if (MEASURE && !tick) {
            noteSavePre('snapshotMs', performance.now() - snapshotStartedAt)
        }
        const read = await committer.readCommit()
        peerSignal = false
        let judged = judge(read)
        const fastForward = context.fastForward
        if (fastForward !== undefined && judged.kind === 'stop' && descendsStop(judged) && judged.key !== null) {
            // The peer's commit descends from this page's baseline: its changes are taken here, under the write lock.
            const stop = judged
            const taken = await fastForward.run({
                read, key: judged.key, baseKey: encoder.manifestKey, encoder, port, snapshot: run.snapshot,
                collect: context.peer.resolve !== undefined, answers: resolution ?? undefined,
            })
            switch (taken.kind) {
                case 'conflict':
                    return { kind: 'park', park: { ...parkOf(stop), reason: 'same-record', conflicts: taken.conflicts, epoch: taken.epoch } }
                case 'applied':
                    // The acknowledged encoding is the peer's tree now, so the same read judges `ok` and replaces the baseline.
                    resolution = null
                    if (taken.restorePoint === true) {
                        keepPreviousOwed = true
                    }
                    cleanVerdictAt.clear()
                    clearPeerWaiting()
                    judged = judge(read)
                    if (judged.kind !== 'ok') {
                        throw new Store2CommitRefusedError('ff-rejudge', 'The base did not judge ok after a fast-forward.')
                    }
                    break
                case 'deferred':
                    void taken.settled.then(() => { peerTickOwed = true })
                    return { kind: 'deferred', settled: taken.settled, over: taken.over }
                case 'park':
                    return { kind: 'park', park: parkOf(stop) }
                case 'retry':
                    return { kind: 'retry', reason: taken.reason, detail: taken.detail }
            }
        }
        if (judged.kind === 'stop' && !(consent !== null && judged.reason === 'peer-commit' && judged.key?.epoch === consent)) {
            return { kind: 'park', park: parkOf(judged) }
        }
        if (context.noCommit === true) {
            // After the read, the judgement, the fast-forward and the park decision, so the runner's tree stays current.
            return { kind: 'withheld' }
        }
        const saveMine = judged.kind === 'stop'
        clearPeerWaiting()
        if (!saveMine) {
            consent = null
        }
        const db = port.getDatabase()
        if (MEASURE && tick) {
            noteSignalPassStart()
        }
        const planRequest = requestOf(run.snapshot, db, saveMine, netChaId, modulesOnly)
        run.moduleScope = planRequest.whole || planRequest.rewriteAll === true || planRequest.modules || planRequest.net?.modules === true
        let plan: SavePlan
        try {
            // A pass that became due while the base was read cuts the tick before it plans anything.
            activeCut?.()
            const planned = await planOf(db, planRequest)
            plan = planned.plan
            // The pass's own module statement, kept on the run until `landModuleHold` reads it at the landing point.
            if (planned.moduleRefusal !== null) {
                run.moduleHold = { carriedWhole: true, faultIds: [planned.moduleRefusal.chaId] }
            } else if (planned.moduleSet !== null) {
                run.moduleHold = { carriedWhole: true, faultIds: planned.moduleSetFaultId !== null ? [planned.moduleSetFaultId] : [] }
            } else if (planned.held !== null) {
                run.moduleHold = { carriedWhole: true, faultIds: [] }
            } else if (plan.modulesEncoded) {
                run.moduleHold = { carriedWhole: false, faultIds: plan.skippedItems.filter(item => item.scope === 'module').map(item => item.key) }
            }
            if (planned.moduleRefusal !== null) {
                // Folded before the commit so that every later outcome keeps it: the held module changes are retried by
                // each marked pass until the refusal is gone, and the page stays dirty meanwhile. It sets dirty only and
                // makes no pass due, so the idle net and the character cadence keep running. A tick folds it too, so a
                // refusal found without any mark still keeps the page dirty.
                run.moduleRefusal = planned.moduleRefusal
                port.tracker.modules = true
                port.markUnsaved?.()
            }
            if (planned.moduleSet !== null || plan.skippedItems.some(item => item.scope === 'module')) {
                // A skipped module, or a module set carried whole, is retried by every marked pass until it encodes: the mark
                // is folded before the commit so that every later outcome keeps it, and the page stays dirty. Like the
                // refusal above it makes no pass due and counts no mark, so a skip never asks for another pass. A front item
                // needs no mark: every pass encodes the front.
                run.moduleSet = planned.moduleSet
                port.tracker.modules = true
                port.markUnsaved?.()
            }
            if (planned.held !== null) {
                // A held pass is quiet and keeps the module mark and the dirty state, so module changes retry after the
                // answer. The deferral and the request after the answer are kept here, before the commit is built, so
                // every exit of the pass keeps them.
                run.held = planned.held
                port.tracker.modules = true
                port.markUnsaved?.()
                holdDeferral(planned.held)
            }
        } catch (error) {
            if (error instanceof ModuleLoadDeferred) {
                return { kind: 'deferred', settled: error.settled }
            }
            if (error instanceof TickCut) {
                if (MEASURE) {
                    activeGaps?.cut()
                }
                return { kind: 'cut' }
            }
            throw error
        }
        run.plan = plan
        if (MEASURE) {
            activeGaps?.planned()
        }
        // A page that is asked to overwrite a peer's commit has something to write even when it changed nothing.
        if (plan.unchanged && !forced && !saveMine) {
            if (MEASURE) {
                noteSignalUnchanged(plan.encoded)
            }
            // No commit follows: the bases the pass's own taint reset took and its whole encode re-proved go back here.
            plan.settleUnchanged()
            // The store already holds this pass's module encoding, so the standing hold is replaced here.
            landModuleHold(run)
            return { kind: 'saved', wrote: false }
        }
        if (fastForward !== undefined) {
            // A plan that would write back what the fast-forward took from a peer is not committed: the page parks once and asks.
            const hit = fastForward.guard.check(plan.written, path => toPlainJson(Reflect.get(db, path)))
            if (hit !== null) {
                return {
                    kind: 'park',
                    park: { reason: 'ff-revert', guard: hit.entries, epoch: null, namedMine: true, revision: read.token.kind === 'revision', asked: false, noticed: false, autoExport: 'pending' },
                }
            }
        }
        // An applied resolution that kept both versions of a record asks once for the peer's tree to enter `retained`.
        const planned = keepPreviousOwed ? { ...plan.commitRequest(), keepPrevious: true } : plan.commitRequest()
        const request = MEASURE && activeGaps !== null ? activeGaps.wrapBuild(planned) : planned
        // A commit that did not land may have left this page load's own bulk marker standing; only the parked or stopped
        // release lowers the flag, because it reads the marker's ownership afresh.
        let result: CommitResult
        try {
            result = saveMine ? await committer.saveMine(read, request) : await committer.commit(read, request)
        } catch (error) {
            markerPending = true
            throw error
        }
        if (result.status !== 'committed') {
            markerPending = true
        }
        if (MEASURE) {
            activeGaps?.committed()
        }
        if (result.status === 'refused' && result.reason === 'marker-present') {
            // A marker of this page load that an earlier bulk could not clear would refuse every later bulk, and so would a
            // dead page's marker; a foreign marker is cleared only when the host's probe proves its owner gone, or the person chose Clear for that marker.
            if (MEASURE) {
                activeGaps?.pause()
            }
            const judgedMarker = await clearAbandonedMarker(committer, read, loopProbeOf())
            if (MEASURE) {
                activeGaps?.resume()
            }
            const cleared = judgedMarker.result
            if (judgedMarker.marker !== null && !judgedMarker.own) {
                if (cleared?.status === 'cleared') {
                    run.foreignCleared = true
                } else if (cleared?.status !== 'nothing') {
                    run.standingMarker = judgedMarker.marker
                    run.standingLiveness = judgedMarker.liveness
                }
            }
            // A clear refused because a newer page owns the generation never succeeds on this page: it is replaced, not retried.
            if ((cleared?.status === 'failed' || cleared?.status === 'unknown') && cleared.cause instanceof Store2StalePageError) {
                return { kind: 'park', park: parkOf({ kind: 'stop', reason: 'replaced', key: null, revision: false }) }
            }
        }
        if (result.status === 'refused' && result.reason === 'base-unnamed') {
            if (saveMine && judged.kind === 'stop') {
                // The refused write never reached the compare-and-write, so `judged` is still the base.
                const next = parkOf(judged)
                next.blocked = blockedOf(plan)
                return { kind: 'park', park: next }
            }
            let fresh: Judged | null = null
            try {
                fresh = judge(await committer.readCommit())
            } catch (error) {
                console.error(error)
            }
            if (fresh !== null && fresh.kind === 'stop' && descendsStop(fresh)) {
                return { kind: 'retry', reason: 'peer-advanced', detail: 'A peer committed first.' }
            }
            return fresh !== null && fresh.kind === 'stop'
                ? { kind: 'park', park: parkOf(fresh) }
                : { kind: 'retry', reason: result.reason, detail: result.detail }
        }
        return outcomeOf(result, plan, run)
    }

    const heldRequested = new WeakSet<Promise<void>>()
    /**
     * Keeps the loop held by an open module question after a hidden pass saved past it: sets the deferral when none
     * stands and never clears or replaces one. Once per flight, a pass is requested when it settles, so the answer's
     * module change (or its failure notice) follows the held commit.
     */
    function holdDeferral(settled: Promise<void>): void {
        if (deferral === null) {
            const clearDeferral = (): void => {
                if (deferral === waiting) {
                    deferral = null
                }
            }
            const waiting: Deferral = { settled: settled.then(clearDeferral, clearDeferral), over: null }
            deferral = waiting
        }
        if (!heldRequested.has(settled)) {
            heldRequested.add(settled)
            void settled.then(() => port.requestPass())
        }
    }

    function foldBack(snapshot: Store2Snapshot | null): void {
        if (snapshot === null) {
            return
        }
        port.mergeBack(port.tracker, snapshot.toSave)
        if (snapshot.whole) {
            port.reloadFlag.state = true
        }
        // The pass asks again with the flag it took: a pass of judged marks only never raises a content claim.
        port.requestPass(snapshot.content)
    }

    /**
     * Tells the person about a module stub the pass went on without, once per module id. Outside the write lock and
     * never awaited; a handler that throws is logged, because a notice must not turn a pass that saved into a failed one.
     */
    function announceModuleRefusal(refusal: StubRefusedError | null): void {
        if (refusal === null || refusal.kind !== 'module') {
            return
        }
        const moduleId = refusal.chaId
        try {
            if (refusal.reason === 'edited') {
                if (editedAnnounced !== moduleId) {
                    editedAnnounced = moduleId
                    console.error(refusal)
                    context.peer.moduleEdited({ moduleId, moduleName: refusal.moduleName }, () => editedAnnounced === moduleId)
                }
            } else if (unsavedAnnounced !== moduleId) {
                unsavedAnnounced = moduleId
                console.error(refusal)
                context.peer.moduleNotSaved({ moduleId, moduleName: refusal.moduleName })
            }
        } catch (error) {
            console.error(error)
        }
    }

    /**
     * Asks the person about a standing foreign marker that no probe could vouch for: once per marker per page load, one
     * question on screen at a time, never awaited and never under the write lock. 'clear' records consent for that exact
     * marker and requests a pass; any other answer, a rejection and a synchronous throw leave the marker standing, and
     * the marker stays recorded as asked.
     */
    function askForeignMarker(marker: Staging): void {
        const ask = context.peer.foreignMarker
        if (ask === undefined || foreignAsking !== null || askedMarkers.some((entry) => sameMarker(entry, marker))) {
            return
        }
        const entry = { owner: marker.owner, prefix: marker.prefix }
        askedMarkers.push(entry)
        foreignAsking = entry
        const settle = (): void => {
            if (foreignAsking === entry) {
                foreignAsking = null
            }
        }
        try {
            ask.call(context.peer, marker).then(
                (answer) => {
                    settle()
                    if (answer === 'clear') {
                        consentedMarkers.push(entry)
                        port.requestPass()
                    }
                },
                (error) => {
                    console.error(error)
                    settle()
                },
            )
        } catch (error) {
            console.error(error)
            settle()
        }
    }

    /**
     * Whether the question about a standing foreign marker is skipped: Node pages with a fast-forward only, while a
     * foreign commit-key write was seen within `FOREIGN_LIVE_MS` (its owner is alive and committing) and the marker was
     * first seen here less than `MARKER_YOUNG_MS` ago. Otherwise the person is asked as before.
     */
    function markerSuppressed(marker: Staging): boolean {
        if (context.fastForward === undefined || context.session.kind !== 'node') {
            return false
        }
        const now = port.now()
        const first = markerFirstSeen.get(`${marker.owner}:${marker.prefix}`) ?? now
        return lastForeignAt !== null && now - lastForeignAt < FOREIGN_LIVE_MS && now - first < MARKER_YOUNG_MS
    }

    /**
     * A back-off after a pass or a peer read. `rearmWait` ends it on a save request and keeps that request for the wait
     * after the pass; without it the back-off is the plain timed sleep. The delay is computed by the caller, once.
     */
    function backOff(ms: number): Promise<unknown> {
        return port.rearmWait !== undefined ? port.rearmWait(ms) : port.sleep(ms)
    }

    /** A tick that judged or planned a change and ended in a park or a stop has no mark to fold back: the page is marked unsaved instead. */
    function markUnlandedTick(run: PassRun, tick: boolean, netChaId: string | null): void {
        if (tick && !run.landed && (netChaId !== null || (run.plan !== null && !run.plan.unchanged))) {
            port.markUnsaved?.()
        }
    }

    /** Runs one pass; resolves `true` when it was a tick cut at a yield (nothing written or counted), `false` otherwise. */
    async function pass(tick: boolean, netChaId: string | null = null, modulesOnly = false): Promise<boolean> {
        const run: PassRun = { snapshot: null, landed: false, plan: null, moduleRefusal: null, moduleSet: null, moduleScope: false, foreignCleared: false, standingMarker: null, standingLiveness: null, held: null, moduleHold: null }
        let cut = false
        // A tick that saved with nothing written and no module refusal is the one outcome that is not activity.
        let endedUnchanged = false
        if (!tick) {
            port.beginIteration()
        }
        try {
            const outcome = await port.withWriteLock(() => attemptOf(run, tick, netChaId, modulesOnly))
            announceModuleRefusal(run.moduleRefusal)
            switch (outcome.kind) {
                case 'saved':
                    retries = 0
                    peerAdvancedRuns = 0
                    endedUnchanged = tick && !outcome.wrote && run.moduleRefusal === null && run.moduleSet === null && run.held === null
                    if (tick && run.moduleScope) {
                        moduleSweepOwed = false
                    }
                    if (run.moduleScope && run.moduleRefusal === null && run.moduleSet === null && run.held === null) {
                        // Only a pass that planned the modules proves no stub blocks them; a character-only pass or a
                        // degraded one says nothing, so the person is not asked again while the same stub stands.
                        editedAnnounced = null
                        unsavedAnnounced = null
                    }
                    if (run.plan !== null) {
                        settleUnsavable(run.plan)
                        settleItems(run.plan, run.moduleSet)
                    }
                    if (!tick || outcome.wrote) {
                        port.saved(moduleHold, characterCommitOf(run.plan))
                    }
                    break
                case 'retry':
                    if (run.foreignCleared) {
                        // The retry a foreign clear causes is not a failed save: the quiet budget starts over.
                        retries = 0
                    }
                    if (run.standingMarker !== null) {
                        const markerId = `${run.standingMarker.owner}:${run.standingMarker.prefix}`
                        if (!markerFirstSeen.has(markerId)) {
                            markerFirstSeen.set(markerId, port.now())
                        }
                    }
                    if (outcome.reason === 'peer-advanced') {
                        // A peer that keeps committing is not a failing save: the first few retries are free.
                        peerAdvancedRuns += 1
                        if (peerAdvancedRuns <= FF_RETRY_FREE) {
                            foldBack(run.snapshot)
                            await backOff(500)
                            break
                        }
                    } else {
                        peerAdvancedRuns = 0
                    }
                    retries += 1
                    foldBack(run.snapshot)
                    if (retries <= QUIET_RETRIES) {
                        await backOff(1000)
                        break
                    }
                    // A run of retries that does not end is a failed save: the person is told and the attempts are counted.
                    savetrys += 1
                    if (run.standingMarker !== null && run.standingLiveness === 'unknown' && !markerSuppressed(run.standingMarker)) {
                        askForeignMarker(run.standingMarker)
                    }
                    // While a question is up, every refusal that names a standing foreign marker is prompted, so a report never covers it.
                    const refusedDelay = port.reportFailure(
                        new Store2CommitRefusedError(outcome.reason, outcome.detail, run.standingMarker !== null && foreignAsking !== null),
                        savetrys,
                    )
                    await backOff(refusedDelay)
                    break
                case 'deferred': {
                    // Quiet by design: no counter, no report, no sleep. The marks are kept so the page stays dirty, and
                    // the loop plans nothing until the flight settles, then makes one pass over the installed module.
                    foldBack(run.snapshot)
                    const clearDeferral = (): void => {
                        if (deferral === waiting) {
                            deferral = null
                        }
                    }
                    const waiting: Deferral = { settled: outcome.settled.then(clearDeferral, clearDeferral), over: outcome.over ?? null }
                    deferral = waiting
                    break
                }
                case 'park':
                    retries = 0
                    foldBack(run.snapshot)
                    markUnlandedTick(run, tick, netChaId)
                    setPark(outcome.park)
                    break
                case 'stop':
                    retries = 0
                    foldBack(run.snapshot)
                    markUnlandedTick(run, tick, netChaId)
                    stopForTooLarge(outcome.cause, outcome.label, outcome.cleared)
                    break
                case 'not-flushed':
                    // The snapshot's data is in the store: nothing is folded back, and the next pass writes again. The
                    // commit landed and is acknowledged, so what it skipped is settled now: the next pass does not
                    // necessarily name a skipped saved character. The retry is arranged first, so a settle cannot drop it.
                    forced = true
                    if (tick && run.moduleScope) {
                        moduleSweepOwed = false
                    }
                    savetrys += 1
                    port.requestPass()
                    if (run.plan !== null) {
                        settleUnsavable(run.plan)
                        settleItems(run.plan, run.moduleSet)
                    }
                    const notFlushedDelay = backedOffWait(port.reportFailure(new Store2NotFlushedError(), savetrys), savetrys)
                    await backOff(notFlushedDelay)
                    break
                case 'withheld':
                    // The snapshot's marks are dropped, not folded back: nothing reports a save, settles an item or counts a
                    // retry, and the pass is no activity, so the loop neither spins nor holds the page dirty.
                    endedUnchanged = true
                    break
                case 'cut':
                    // A tick takes no snapshot, so this folds nothing; it is no failure, so no counter, report or wait.
                    cut = true
                    foldBack(run.snapshot)
                    break
            }
        } catch (error) {
            retries = 0
            // A throw after the degraded plan (a commit that landed, a failed hand-off) still tells the person once.
            announceModuleRefusal(run.moduleRefusal)
            if (!run.landed && error instanceof StubRefusedError && error.kind === 'module' && error.reason === 'edited') {
                // Reached only when the acknowledged encoding holds no module set to carry. Outside the write lock. The
                // marks are kept, so the edit is never dropped; the prompt is not awaited, and the wait is the
                // request-interruptible one so a hide or Back flush still retries at once.
                savetrys += 1
                foldBack(run.snapshot)
                announceModuleRefusal(error)
                const editedDelay = port.reportFailure(error, savetrys)
                await (port.rearmWait !== undefined ? port.rearmWait(editedDelay) : port.wait(editedDelay))
            } else if (!run.landed) {
                savetrys += 1
                foldBack(run.snapshot)
                const failedDelay = port.reportFailure(error, savetrys)
                await backOff(failedDelay)
            } else {
                const landedDelay = port.reportUncountedFailure(error, 5)
                await backOff(landedDelay)
            }
        } finally {
            if (!endedUnchanged) {
                lastActivityAt = port.now()
            }
            if (!tick) {
                port.endIteration()
            }
        }
        return cut
    }

    async function checkPeer(): Promise<void> {
        peerSignal = false
        try {
            const judged = await port.withWriteLock(async () => {
                const read = await committer.readCommit()
                const judged = judge(read)
                // While a deferral stands no pass runs, so the peer's commit is read here for its app-data switches only.
                const fastForward = context.fastForward
                if (deferral !== null && fastForward !== undefined && judged.kind === 'stop' && descendsStop(judged) && judged.key !== null) {
                    await fastForward.noticeReads({ key: judged.key, baseKey: encoder.manifestKey, encoder })
                }
                return judged
            })
            // The epoch the person agreed to overwrite is not a new peer commit: a deferral that gates the pass must not
            // make this check clear the consent and ask again.
            if (descendsStop(judged)) {
                // A proven descent is taken by a pass: one tick, owed until it runs.
                peerTickOwed = true
            } else if (judged.kind === 'stop' && !(consent !== null && judged.reason === 'peer-commit' && judged.key?.epoch === consent)) {
                setPark(parkOf(judged))
            }
        } catch (error) {
            console.error(error)
            peerSignal = true
            await backOff(1000)
        }
    }

    /** What an idle-net slot does: nothing, a full tick, or a silent pass that names one judged character. */
    type NetDecision = { kind: 'none' } | { kind: 'full', reason: 'modules' | 'other' } | { kind: 'character', chaId: string }

    /**
     * The pause a verdict waits with between the stages of its emit, on the budget the passes use: a stage reached less than
     * the budget after the last wait does not yield, and a hidden page never does (a frozen page would hold the slot). The
     * budget clock is the port's, as for the pre-verdict yield's re-checks.
     */
    function verdictPause(): () => Promise<void> {
        const budgetPause = createYieldBudget({
            now: () => port.now(),
            yieldFn: () => (port.yieldNow !== undefined ? port.yieldNow() : yieldToEventLoop()),
            skip: () => port.yieldImmediately?.() === true,
        }).maybeYield
        return MEASURE
            ? async (): Promise<void> => {
                const waitStartedAt = performance.now()
                try {
                    await budgetPause()
                } finally {
                    netVerdictWaitedMs += performance.now() - waitStartedAt
                }
            }
            : budgetPause
    }

    /**
     * Whether a view-only mark of the resident is pending on a trusted page: the backstop is on, the page is visible, the
     * write hook is trusted, the tracker is untainted, the resident's evidence is `view` with a character mark for it, and
     * no whole turn is owed. The idle net makes no judgement of a resident, on its own turn or through a spare slice,
     * while this holds: the view pass that the mark owes commits the new value without encoding the character, and a
     * judgement before it would find only that pending mark and encode the character whole. There are exactly two
     * judgement sites, the verdict point of `netDecision` (held) and `spareSlot` (skipped). `markHeld` bounds the
     * withholding: the hold point reads and clears the entry, so the resident's next turn that reaches it can never be held
     * again (it verdicts, or ends spent, discarded by `dbChanged`, or in a full tick).
     */
    function viewPassPending(chaId: string): boolean {
        return backstopMs > 0 && !(port.pageHidden?.() ?? false)
            && port.viewMarksTrusted?.() === true && port.tracker.evidenceTainted !== true
            && port.tracker.evidence?.get(chaId) === 'view'
            && port.tracker.character.some((mark) => trackedChaIdOf(mark) === chaId)
            && wholeOwed?.has(chaId) !== true
    }

    /**
     * A slot that would judge nothing (the quiet gate held its scan, `afterGate`, or its resident's verdict was skipped or
     * is spent) serves the next open sweep instead: one slice of a sliced character, never opening a sweep, and touching no
     * clock a turn owns (`lastScanAt`, `netIndex`, another resident's clean clock). It writes `lastActivityAt` in exactly
     * two cases: the served character is held for a reply, or its answer is `dirty` or `unknown`, which also names it for
     * the net pass. A certified sweep sets the served character's own clean clock. While the sweep's character has a view
     * pass pending (`viewPassPending`) the slot serves nothing and marks the character held, and no clock, sweep or
     * window state changes. `endReason` is how the slot ends when it serves nothing or only a clean slice.
     */
    async function spareSlot(db: Database, afterGate: boolean, endReason: NetSlotReason): Promise<NetDecision> {
        const endNone = (reason: NetSlotReason): NetDecision => {
            if (MEASURE) {
                noteNetSlotEnd(reason)
            }
            return { kind: 'none' }
        }
        const open = encoder.openSweeps?.(port.now(), backstopMs) ?? []
        if (open.length === 0 || encoder.sliceVerdictOf === undefined) {
            return endNone(endReason)
        }
        const chaId = open[sweepIndex % open.length]
        sweepIndex = (sweepIndex + 1) % Math.max(open.length, 1)
        if (afterGate) {
            // The pre-verdict yield and its re-checks, as for a turn.
            if (port.yieldImmediately?.() !== true) {
                await (port.yieldNow !== undefined ? port.yieldNow() : yieldToEventLoop())
            }
            if (port.isDue()) {
                if (MEASURE) {
                    noteNetSlotEnd('dueAfterYield')
                }
                return { kind: 'none' }
            }
            if (port.getDatabase() !== db) {
                if (MEASURE) {
                    noteNetSlotEnd('dbChanged')
                }
                return { kind: 'none' }
            }
        }
        if (unsavable.has(chaId)) {
            return endNone(endReason)
        }
        if (heldForReply(chaId)) {
            lastActivityAt = port.now()
            return endNone(endReason)
        }
        const slot = (db.characters as Array<character | groupChat | null>).find(
            (candidate): candidate is character | groupChat => typeof candidate === 'object' && candidate !== null && !isColdStub(candidate)
                && String((candidate as { chaId?: unknown }).chaId ?? '') === chaId)
        if (slot === undefined) {
            encoder.closeSweeps?.()
            return endNone(endReason)
        }
        if (viewPassPending(chaId)) {
            markHeld.add(chaId)
            return endNone(endReason)
        }
        const answered = await encoder.sliceVerdictOf(slot, verdictPause(), { at: port.now(), windowMs: backstopMs, continueOnly: true })
        if (port.getDatabase() !== db) {
            if (MEASURE) {
                noteNetSlotEnd('dbChanged')
            }
            return { kind: 'none' }
        }
        if (!answered.served) {
            return endNone(endReason)
        }
        if (MEASURE) {
            noteNetSlice('spareServed')
        }
        if (answered.verdict === 'clean') {
            if (answered.cleanSince !== null) {
                cleanVerdictAt.set(chaId, answered.cleanSince)
            }
            return endNone(endReason)
        }
        lastActivityAt = port.now()
        if (MEASURE) {
            noteNetSlotEnd(answered.verdict === 'dirty' ? 'verdictDirty' : 'verdictUnknown', answered.verdict)
        }
        return { kind: 'character', chaId }
    }

    /**
     * Decides one idle-net slot without planning. Order matters: the checks a full pass would answer by loading, writing
     * or refusing come before any verdict, because a verdict reads only the acknowledged encoding of one character.
     * The peer is read here, never through `checkPeer`: a failed read must not leave `peerSignal` set, and the full tick
     * it falls back to reads again and reports the failure itself. A slot that reaches the verdict yields once first and
     * re-checks only what the yield can change: a pass became due, or the database object was replaced. The verdict
     * itself waits between the stages of its emit (`verdictOfYielding`) and re-checks the database object after it.
     */
    async function netDecision(): Promise<NetDecision> {
        // A dirty page is activity: edit marks that no marked pass has taken yet keep the base cadence, and a bump here is
        // seen by the module interval below in the same slot. It is a read with no other effect, so no branch is delayed.
        if (quiet !== null && port.isDirty()) {
            lastActivityAt = port.now()
        }
        const modulesDue = modulesDueNow(port.now())
        // A cut tick owes a redo: every slot until one ends is a full tick, so the redo cannot be replaced by a verdict.
        if (modulesDue || consent !== null || cutTicks > 0) {
            if (MEASURE) {
                noteNetSlotEnd(modulesDue ? 'modulesDue' : consent !== null ? 'consent' : 'redo')
            }
            // Due modules as the only reason take a modules-only tick; a consent, a redo or a sweep still owed names a resident.
            const modulesOnly = modulesDue && consent === null && cutTicks === 0 && !moduleSweepOwed
            return { kind: 'full', reason: modulesOnly ? 'modules' : 'other' }
        }
        // A live peer feed wakes the peer check on a peer commit, so the commit key is read here only as a backstop once
        // `FEED_BACKSTOP_MS` has passed since the last read; a clock that moved back counts as stale. Nothing later in the
        // slot depends on that read, so a skipped slot continues with every later check unchanged.
        const sinceCommitRead = port.now() - lastCommitReadAt
        const feedCovers = port.peerFeedLive?.() === true && sinceCommitRead >= 0 && sinceCommitRead < FEED_BACKSTOP_MS
        if (!feedCovers) {
            const lockRequestedAt = MEASURE ? performance.now() : 0
            // The measured read notes the lock wait when the lock is granted and the read time even when the read throws.
            const readUnderLock = MEASURE
                ? async () => {
                    const lockedAt = performance.now()
                    noteNetSlotPart('lockWaitMs', lockedAt - lockRequestedAt)
                    try {
                        return await committer.readCommit()
                    } finally {
                        noteNetSlotPart('readMs', performance.now() - lockedAt)
                    }
                }
                : () => committer.readCommit()
            const read = await port.withWriteLock(readUnderLock)
            lastCommitReadAt = port.now()
            const judgeStartedAt = MEASURE ? performance.now() : 0
            const judged = judge(read)
            if (MEASURE) {
                noteNetSlotPart('judgeMs', performance.now() - judgeStartedAt)
                netJudgeStartedAt = judgeStartedAt
                netReadDone = true
            }
            if (descendsStop(judged)) {
                // The full tick reads the base again and fast-forwards over it.
                return { kind: 'full', reason: 'other' }
            }
            if (judged.kind === 'stop') {
                setPark(parkOf(judged))
                if (MEASURE) {
                    noteNetSlotEnd('parked')
                }
                return { kind: 'none' }
            }
        }
        if (port.isDue()) {
            if (MEASURE) {
                noteNetSlotEnd('dueAfterRead')
            }
            return { kind: 'none' }
        }
        if (encoder.pendingKey !== null) {
            if (MEASURE) {
                noteNetSlotEnd('pending')
            }
            return { kind: 'full', reason: 'other' }
        }
        const db = port.getDatabase()
        // The scan gate. Every branch above ran at the base cadence. A replaced database object is activity; after
        // `quiet.afterMs` of none, on a visible page with nothing unsavable, `netScan` runs at most once per
        // `quiet.intervalMs`. A negative scan age (a clock that moved back) counts as due.
        if (db !== lastSeenDb) {
            lastSeenDb = db
            lastActivityAt = port.now()
        }
        const gateNow = port.now()
        const quietNow = quiet !== null && port.pageHidden?.() !== true && unsavable.size === 0 && gateNow - lastActivityAt >= quiet.afterMs
            ? quiet
            : null
        const backedOff = quietNow !== null
        if (quietNow !== null && gateNow - lastScanAt >= 0 && gateNow - lastScanAt < quietNow.intervalMs) {
            // The quiet gate holds the scan, so this slot would judge nothing: an open sweep may use it.
            return spareSlot(db, true, 'scanBackedOff')
        }
        lastScanAt = gateNow
        scanRan = true
        const checksStartedAt = MEASURE ? performance.now() : 0
        // Each check's sub-part runs from the previous check's end, and an exit closes `checksMs` at the same clock read as
        // its last sub-part, so the sub-parts sum to `checksMs`; a check the slot did not run leaves its sub-part null.
        let checkLapAt = checksStartedAt
        // Where the prune's lap began, which a yielding slot's `pruneMs` measures from.
        let pruneLapAt = checksStartedAt
        // One pass answers the unheld, stub and resident checks; unheld is the first exit, as when they ran apart.
        // The scan may skip a stub overlay it verified within the backstop only where the verdict skip may: a visible page,
        // not backed off, a backstop window and a live write hook; and never on the first scan after a sweep.
        const trust = backstopMs > 0 && port.pageHidden?.() !== true && !backedOff && port.viewMarksTrusted?.() === true && !untrustedScanOwed
            ? { at: gateNow, withinMs: backstopMs }
            : undefined
        const scan = encoder.netScan(db, trust)
        untrustedScanOwed = false
        if (MEASURE) {
            const scanDoneAt = performance.now()
            noteNetSlotPart('scanMs', scanDoneAt - checkLapAt)
            noteNetScan(scan.stubs, scan.stubsRead, trust !== undefined)
            checkLapAt = scanDoneAt
        }
        if (scan.unheld || scan.stubsNeedFull) {
            if (MEASURE) {
                noteNetSlotPart('checksMs', checkLapAt - checksStartedAt)
                noteNetSlotEnd(scan.unheld ? 'unheld' : 'stub')
            }
            return { kind: 'full', reason: 'other' }
        }
        if (unsavable.size > 0) {
            const present = presentChaIds(db)
            for (const chaId of unsavable.keys()) {
                if (!present.has(chaId)) {
                    if (MEASURE) {
                        const checksDoneAt = performance.now()
                        noteNetSlotPart('unsavableMs', checksDoneAt - checkLapAt)
                        noteNetSlotPart('checksMs', checksDoneAt - checksStartedAt)
                        noteNetSlotEnd('unsavableAbsent')
                    }
                    return { kind: 'full', reason: 'other' }
                }
            }
            if (MEASURE) {
                const unsavableDoneAt = performance.now()
                noteNetSlotPart('unsavableMs', unsavableDoneAt - checkLapAt)
                checkLapAt = unsavableDoneAt
            }
        }
        const residents = scan.residents
        // Before any early return: a slot that ends here with no resident left must still release the shadow of a character
        // that was put back. Its own lap, so the sub-parts still sum to `checksMs`.
        const residentSet = new Set(residents)
        if (wholeOwedAll) {
            wholeOwedAll = false
            wholeOwed = new Set(residents)
        }
        encoder.pruneShadows(residentSet)
        for (const clockId of cleanVerdictAt.keys()) {
            if (!residentSet.has(clockId)) {
                cleanVerdictAt.delete(clockId)
            }
        }
        for (const heldId of markHeld) {
            if (!residentSet.has(heldId)) {
                markHeld.delete(heldId)
            }
        }
        if (MEASURE) {
            const pruneDoneAt = performance.now()
            noteNetSlotPart('pruneMs', pruneDoneAt - checkLapAt)
            pruneLapAt = checkLapAt
            checkLapAt = pruneDoneAt
            noteSignalResidents(residents.length)
        }
        if (residents.length === 0) {
            if (MEASURE) {
                noteNetSlotPart('checksMs', checkLapAt - checksStartedAt)
                noteNetSlotEnd('noResident')
            }
            return { kind: 'none' }
        }
        // One yield before the verdict, so the work above and the work below are separate stretches of the event loop. It
        // sits before the `netIndex` advance: a slot that leaves at `dueAfterYield` or `dbChanged` uses no resident's turn.
        // This loop is suspended during this yield and during every wait inside the verdict, so `previous`'s identity,
        // `pendingKey`, the shadow map, `netIndex`, `cleanVerdictAt`, `markHeld`, `lastModuleNetAt`, `unsavable`, `park` and
        // `consent` cannot change: their writers (`adopt`, `acknowledge`, `keepAsPending`, `adoptIfCurrent` through
        // `judge`, `fastForward` and `pruneShadows`) run only from this loop, and the verdicts' own shadow writes
        // (`judgePage`'s `slotUnchanged` can outlive its race as a detached continuation) stop at its `cancelled`
        // guard, which must be kept. `verdictOfYielding` also answers `unknown` if `previous` moved or an attempt
        // became pending. The live character is read before the verdict's first wait. `pageHidden` is the
        // page's and is read after it (a sweep is taken at the loop top, never inside a slot); character loads may fill missing unit digests
        // in place, which depends only on the bytes and does not change a verdict. The write lock is not held across it.
        // `pruneMs` ends at the yield (the `noResident` check falls inside it) and `checksMs` is closed up to it; a later
        // exit that runs the `find` adds `findMs` to it, and one that does not leaves it as it is.
        const yieldCalledAt = MEASURE ? performance.now() : 0
        if (MEASURE) {
            netYieldCalledAt = yieldCalledAt
            noteNetSlotPart('pruneMs', yieldCalledAt - pruneLapAt)
            noteNetSlotPart('checksMs', yieldCalledAt - checksStartedAt)
        }
        let resumedAt = 0
        try {
            // A hidden Android page may be frozen inside the yield, which would hold the slot until the user returns.
            if (port.yieldImmediately?.() !== true) {
                await (port.yieldNow !== undefined ? port.yieldNow() : yieldToEventLoop())
            }
        } finally {
            // Read right after the await, also when it rejects: a rejection is a throw after the yield, whose span B starts here.
            if (MEASURE) {
                resumedAt = performance.now()
                netResumedAt = resumedAt
            }
        }
        if (port.isDue()) {
            if (MEASURE) {
                noteNetSlotEnd('dueAfterYield')
            }
            return { kind: 'none' }
        }
        // A different database object appeared during the yield. A restore's installed path keeps the write lock closed by
        // design until the reload, so neither answer changes that; `none` skips a verdict on a database this slot did not scan.
        if (port.getDatabase() !== db) {
            if (MEASURE) {
                noteNetSlotEnd('dbChanged')
            }
            return { kind: 'none' }
        }
        const index = netIndex % residents.length
        netIndex = (index + 1) % residents.length
        const chaId = residents[index]
        const cleanAt = cleanVerdictAt.get(chaId)
        cleanVerdictAt.delete(chaId)
        if (unsavable.has(chaId)) {
            if (MEASURE) {
                noteNetSlotEnd('verdictUnknown', 'unknown')
                noteSignalVerdict(chaId, 'unknown', null)
            }
            return { kind: 'character', chaId }
        }
        // The rotation has advanced, so this held turn is used up as a skip's is. The clean clock is put back, and a reply
        // still streaming into the owner is activity, as a dirty verdict on a changing owner is.
        if (heldForReply(chaId)) {
            if (cleanAt !== undefined) {
                cleanVerdictAt.set(chaId, cleanAt)
            }
            lastActivityAt = port.now()
            if (MEASURE) {
                noteNetSlotEnd('replyHeld')
            }
            return { kind: 'none' }
        }
        const slot = (db.characters as Array<character | groupChat | null>).find(
            (candidate): candidate is character | groupChat => typeof candidate === 'object' && candidate !== null && !isColdStub(candidate)
                && String((candidate as { chaId?: unknown }).chaId ?? '') === chaId)
        if (MEASURE) {
            const findDoneAt = performance.now()
            noteNetSlotPart('findMs', findDoneAt - resumedAt)
            noteNetSlotPart('checksMs', (yieldCalledAt - checksStartedAt) + (findDoneAt - resumedAt))
        }
        if (slot === undefined) {
            if (MEASURE) {
                noteNetSlotEnd('slotMissing')
                noteSignalVerdict(chaId, 'unknown', null)
            }
            return { kind: 'full', reason: 'other' }
        }
        // The verdict alone is skipped: everything above ran as on the base, and the rotation has advanced. The old clock
        // goes back unchanged so the age counts from the last real verdict. A hidden page never skips, and neither does
        // a backed-off scan turn: its interval already exceeds the backstop.
        if (cleanAt !== undefined && backstopMs > 0 && !(port.pageHidden?.() ?? false) && !backedOff) {
            const age = port.now() - cleanAt
            if (age >= 0 && age < backstopMs) {
                cleanVerdictAt.set(chaId, cleanAt)
                if (MEASURE) {
                    noteSignalSkipped(chaId)
                }
                // The turn's verdict is skipped, so an open sweep may use the slot.
                return spareSlot(db, false, 'verdictSkipped')
            }
        }
        // A view mark whose debounce is still pending owes its own pass, which commits the view entry without encoding the
        // character. A turn that verdicts now would find only that pending mark and encode the character whole, so the turn
        // is held once: the next verdict-point turn runs the verdict, and a divergence the mark does not explain is
        // judged by that turn's verdict, which for a sliced resident is a slice from the sweep's cursor. The conditions
        // are `viewPassPending`'s, which mirror `marksOf`'s view-only test on the live tracker and `netScan`'s trust. A held
        // turn sets no clock, and its slot is handed to `spareSlot` as a clock skip's is.
        const heldLast = markHeld.delete(chaId)
        if (!heldLast && !backedOff && viewPassPending(chaId)) {
            markHeld.add(chaId)
            if (MEASURE) {
                noteSignalSkipped(chaId)
            }
            return spareSlot(db, false, 'verdictSkipped')
        }
        // A hidden page and a turn owed after a hide or Back judge the whole character, as every turn did before slicing.
        const turnOwed = wholeOwed !== null && wholeOwed.delete(chaId)
        const hiddenNow = port.pageHidden?.() ?? false
        const ruled = encoder.sliceStatus?.(chaId, port.now(), backstopMs) ?? 'whole'
        const status = hiddenNow || turnOwed ? 'whole' : ruled
        if (MEASURE && ruled !== 'whole' && status === 'whole') {
            noteNetSlice(hiddenNow ? 'wholeHidden' : 'wholeOwed')
        }
        if (status === 'spent') {
            // The sweep has read this window's bytes: the turn judges nothing, and the slot serves another open sweep.
            if (cleanAt !== undefined) {
                cleanVerdictAt.set(chaId, cleanAt)
            }
            return spareSlot(db, false, 'verdictSkipped')
        }
        const verdictStartedAt = MEASURE ? performance.now() : 0
        const pause = verdictPause()
        let verdict: AcknowledgedVerdict
        // The instant a clean answer is dated: now for a whole verdict, the sweep's start for a certified one, none for a partial one.
        let cleanSince: number | 'now' | null = null
        if (status === 'slice' && encoder.sliceVerdictOf !== undefined) {
            const answered = await encoder.sliceVerdictOf(slot, pause, { at: port.now(), windowMs: backstopMs })
            verdict = answered.verdict
            cleanSince = answered.cleanSince
        } else {
            verdict = await encoder.verdictOfYielding(slot, pause)
            cleanSince = 'now'
        }
        // A different database object appeared while the verdict waited: it judged a database this slot did not scan, so
        // it neither passes nor starts a clean clock. `isDue` is not asked again: a verdict answered for the instant it
        // read is still true, a dirty one's pass covers a change no mark names, and the marked pass follows this slot.
        if (port.getDatabase() !== db) {
            if (MEASURE) {
                noteNetSlotEnd('dbChanged')
            }
            return { kind: 'none' }
        }
        if (verdict === 'clean' && cleanSince !== null) {
            cleanVerdictAt.set(chaId, cleanSince === 'now' ? port.now() : cleanSince)
        }
        if (MEASURE) {
            const verdictDoneAt = performance.now()
            noteNetSlotPart('verdictMs', verdictDoneAt - verdictStartedAt - netVerdictWaitedMs)
            noteSignalVerdict(chaId, verdict, verdictDoneAt)
            noteNetSlotEnd(verdict === 'clean' ? 'verdictClean' : verdict === 'dirty' ? 'verdictDirty' : 'verdictUnknown', verdict)
        }
        return verdict === 'clean' ? { kind: 'none' } : { kind: 'character', chaId }
    }

    /**
     * One idle-net slot. Modules due, a pending attempt, a character or stub the full pass would load or write, and any
     * fault in the checks all take the full tick; otherwise one resident character is judged against the acknowledged
     * encoding and only a character that differs is passed, silently, with no mark and no indicator.
     */
    async function netSlot(): Promise<void> {
        let decision: NetDecision
        const decisionStartedAt = MEASURE ? performance.now() : 0
        if (MEASURE) {
            netReadDone = false
            netJudgeStartedAt = null
            netYieldCalledAt = null
            netResumedAt = null
            netVerdictWaitedMs = 0
            noteNetSlotBegin()
        }
        scanRan = false
        let threw = false
        try {
            decision = await netDecision()
        } catch (error) {
            console.error(error)
            threw = true
            if (MEASURE) {
                noteNetSlotEnd(netReadDone ? 'guardThrow' : 'readFailed')
            }
            decision = { kind: 'full', reason: 'other' }
        }
        // A slot that scanned and found something to do (unheld, stub, absent, missing, a dirty or unknown verdict) is
        // activity even when the pass that follows ends unchanged; the pre-scan full returns decide through the pass outcome.
        if (threw || (scanRan && decision.kind !== 'none')) {
            lastActivityAt = port.now()
        }
        // The one end-of-decision read, shared by the normal exits and the guard's catch. A slot that reached `judge` splits
        // into span A (judge start to the yield, or to this read when it exited before the yield), the yield, and span B
        // (the resume to this read); a slot that failed its read or took the full tick before `judge` has none of the three.
        const decisionEndAt = MEASURE ? performance.now() : 0
        if (MEASURE) {
            if (netJudgeStartedAt !== null) {
                noteNetSlotPart('spanAMs', (netYieldCalledAt ?? decisionEndAt) - netJudgeStartedAt)
                if (netYieldCalledAt !== null && netResumedAt !== null) {
                    // The waits inside the verdict are yields too: `spanBMs` keeps meaning main-thread work, and the
                    // slot's time is still the sum of its parts.
                    noteNetSlotPart('yieldMs', netResumedAt - netYieldCalledAt + netVerdictWaitedMs)
                    noteNetSlotPart('spanBMs', decisionEndAt - netResumedAt - netVerdictWaitedMs)
                }
            }
            noteSignalSlotClock(decisionStartedAt, decisionEndAt)
            noteNetSlotMs(decisionEndAt - decisionStartedAt)
        }
        const passStartedAt = MEASURE ? performance.now() : 0
        // What `shapeOf` reads and advances for a tick; a cut tick puts it back so the redo takes the same scope and resident.
        const roundRobin = { netIndex, lastModuleNetAt }
        let cut = false
        if (decision.kind === 'full') {
            cut = await pass(true, null, decision.reason === 'modules')
        } else if (decision.kind === 'character') {
            await pass(true, decision.chaId)
        }
        if (cut) {
            netIndex = roundRobin.netIndex
            lastModuleNetAt = roundRobin.lastModuleNetAt
            cutTicks += 1
            port.tickRedoOwed?.(true)
        } else if (decision.kind !== 'none' && cutTicks > 0) {
            // The redo has ended, whatever it came to.
            cutTicks = 0
            port.tickRedoOwed?.(false)
        }
        if (MEASURE && decision.kind !== 'none') {
            noteNetSlotPassMs(performance.now() - passStartedAt)
        }
    }

    async function loop(): Promise<never> {
        await port.wait(1000)
        while (true) {
            // The acknowledged encoding is built before anything else runs in an iteration, so no pass plans over a
            // provisional one; one that cannot be built stops saving, before the stopped branch below.
            if (context.deferredPrevious?.ensure('loop') === false) {
                stopForUnreadable()
            }
            port.sweep()
            if (stopped) {
                // Nothing else runs: only this page load's own marker is still released, on the retry interval.
                if (markerPending) {
                    await port.withWriteLock(releaseOwnMarkerWhileStopped)
                    await port.sleep(1000)
                } else {
                    await port.wait(500)
                }
                continue
            }
            // A resident load and a sweep are activity. A hide or Back sweep also clears every clean-verdict clock, and
            // (unless the back-off is off) owes a net slot now and a module-scope tick until one lands.
            if (port.takeResidentLoaded?.() === true) {
                lastActivityAt = port.now()
            }
            if (port.takeNetSweep?.() === true) {
                cleanVerdictAt.clear()
                untrustedScanOwed = true
                // No sweep that was open before the hide or Back can certify afterwards, and each resident owes a whole verdict.
                encoder.closeSweeps?.()
                wholeOwedAll = true
                lastActivityAt = port.now()
                if (quiet !== null) {
                    sweepSlotOwed = true
                    moduleSweepOwed = true
                }
            }
            if (port.peerHeard()) {
                peerSignal = true
            }
            if (MEASURE) {
                const liveCheckStartedAt = performance.now()
                try {
                    port.liveCheck()
                } finally {
                    noteLiveCheck(performance.now() - liveCheckStartedAt)
                }
            } else {
                port.liveCheck()
            }
            if (park !== null) {
                // A commit that did not land may have left this page load's own marker standing, which would otherwise refuse every peer bulk while parked.
                if (markerPending) {
                    await port.withWriteLock(releaseOwnMarkerWhileStopped)
                }
                await settlePark()
                if (park !== null) {
                    await port.wait(500)
                    continue
                }
            }
            if (port.isDue() && deferralAdmits()) {
                await pass(false)
                await port.wait(500)
                continue
            }
            if (peerSignal) {
                await checkPeer()
                await port.wait(500)
                continue
            }
            if (peerTickOwed && deferralAdmits()) {
                // A peer commit that provably descends from this page's baseline is taken by a tick pass.
                peerTickOwed = false
                await pass(true)
                await port.wait(500)
                continue
            }
            if (netMs !== null && deferralAdmits() && (sweepSlotOwed || port.now() - lastNetAt >= netMs)) {
                lastNetAt = port.now()
                sweepSlotOwed = false
                if (MEASURE && netHeldNow()) {
                    noteNetHeldTick()
                } else if (MEASURE) {
                    const tickStartedAt = port.now()
                    await netSlot()
                    noteNetPassTick(port.now() - tickStartedAt)
                } else {
                    await netSlot()
                }
            }
            // Over a deferral the loop wakes the moment the flight settles instead of at its next turn.
            await (deferral === null ? port.wait(500) : Promise.race([deferral.settled, port.wait(500)]))
        }
    }

    return loop()
}
