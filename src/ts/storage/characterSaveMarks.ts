import type { toSaveType } from "./risuSave"
import { MEASURE } from "../process/memory/measureFlag"
import type { NetSignalHandle } from "./netSignalMeter"
import { isUsableCharacterId } from "./characterIds"

/**
 * Fork-specific internal API (CHORE-01). The maintainer's chosen design only
 * auto-tracks the selected character plus whole-array/element replacement
 * (the identity tracker in dbChangeEffects.svelte.ts) -- every other writer
 * that mutates a non-selected character in place must call
 * `markCharacterForSave(chaId)` explicitly so the
 * next save actually re-encodes it.
 */

/**
 * What a mark's change looks like to the prompt's judgement. `judged`: a value verdict (a character's content verdict or
 * the front verdict) sees the change, so the page needs no content flag for it. `content`: no verdict sees it, so the page
 * counts it as unsaved. An absent kind is `content`.
 */
export type SaveMarkKind = 'judged' | 'content'

/**
 * What the writes behind a character's mark in one snapshot were. `view`: only the selection-view fields (`chatPage`,
 * `lastInteraction`) of that character changed, or the selected character was re-fronted by a selection change.
 * `content`: anything else. A character's evidence is `content` as soon as one `content` write is noted, so a mark with
 * no evidence at all is treated as `content` by every consumer, with one exception: the sticky front (the id the previous
 * snapshot's trim kept) is left unnamed when the effect tree covers its character through the whole window and the
 * snapshot is untainted. Not a `SaveMarkKind`: that one tells the scheduler what a verdict sees.
 */
export type SaveEvidence = 'view' | 'content'

/** What identifies one chat of a character across a window: the chat object's state record. */
export type ChatKey = object

/**
 * Which chats of a character a `content` note says changed. `chats` empty means the character's own fields only (core).
 * A note with no part says nothing about which chats changed, so every chat of the character is read.
 */
export interface ChatPart {
    chats: readonly ChatKey[]
}

/** The ledger value that says every chat of the character may have changed. */
export const WHOLE = 'whole'

/** What the window's `content` notes say about one character's chats: every chat, or exactly this set of them. */
export type ChatLedgerEntry = typeof WHOLE | Set<ChatKey>

/** Requests a save; the concrete meaning depends on what saveDb() has installed. */
export type CharacterSaveMarkScheduler = (kind?: SaveMarkKind) => void

export interface CharacterSaveMarksTarget {
    tracker: toSaveType
    schedule: CharacterSaveMarkScheduler
    /**
     * The key of a chat object, or undefined when the page cannot name it (not a state proxy, no record yet). Absent
     * means no chat has a key, so a writer that passes its chat still marks every chat of the character.
     */
    chatKeyOf?: (chat: object) => ChatKey | undefined
}

let installed: CharacterSaveMarksTarget | null = null

// A taint requested while nothing is installed; the next install hands it to its tracker.
let pendingTaint = false

// Marks requested before saveDb() has installed anything are queued here
// instead of being silently dropped. In production this window should never
// be reached (saveDb() installs before its first `await`, and it has exactly
// one, un-awaited caller), but the queue exists so a mark can
// never race the install and vanish, and so tests that call
// `markCharacterForSave` before installing anything don't lose it either.
const pendingQueue = new Set<string>()

type SettingsFlag = 'botPreset' | 'modules' | 'loadouts' | 'plugins' | 'pluginCustomStorage'

// The explicit write hook's counterpart of `pendingQueue`: settings flags requested after a first install and while
// nothing is installed. Before the very first install the hook's marks are dropped instead (see `markDbWrite`).
const pendingFlags = new Set<SettingsFlag>()
let everInstalled = false

// The store2 loop's answer to "does the acknowledged encoding hold this chaId", asked when a tail placement is marked.
// It must stay a synchronous, pure lookup: it runs inside the write hook's set trap.
let heldChaIdProbe: ((chaId: string) => boolean) | null = null

/** Sets (or, with `null`, clears) the probe `markDbWrite` asks about a tail placement; the save loop sets it at its start. */
export function setHeldChaIdProbe(probe: ((chaId: string) => boolean) | null): void {
    heldChaIdProbe = probe
}

/** True only on a definite "not held" answer; no installed marks, no probe or a probe that throws all answer false. */
function unheldAtMark(id: string | number): boolean {
    if (installed === null || heldChaIdProbe === null) return false
    try {
        return heldChaIdProbe(String(id)) === false
    } catch {
        return false
    }
}

// The tracker flag a top-level `db` key sets. Every other key lives in the root block, which every pass encodes.
const SETTINGS_FLAG_OF_KEY: Readonly<Record<string, SettingsFlag>> = {
    botPresets: 'botPreset',
    botPresetsId: 'botPreset',
    modules: 'modules',
    loadouts: 'loadouts',
    plugins: 'plugins',
    pluginCustomStorage: 'pluginCustomStorage',
}
const ALL_SETTINGS_FLAGS: readonly SettingsFlag[] = ['botPreset', 'modules', 'loadouts', 'plugins', 'pluginCustomStorage']

/**
 * What the explicit write hook (dbWriteHook.ts) reports for one `DBState` write.
 * - `owner`: a write under this character's unit; `view` when the write is a number into `chatPage` or `lastInteraction`
 *   of that one character record and nothing else owns it. `part` says which chats the write is under, when the hook
 *   could name them all; absent, every chat of the character may have changed.
 * - `placed`: a value was just put into the list as a new character; `id` is its `chaId`, which may be unusable;
 *   `tail` when the placement is at the last slot after the write.
 * - `setting`: a write under this top-level `db` key.
 * - `listShape`: the character list changed shape at key `prop` (a move, a truncation, a placement with no usable id).
 * - `listWhole`: the whole character list was replaced.
 * - `root`: a write on the root object itself; replacing `db` marks every settings block.
 * - `fallback`: a write the hook could not pin to a character (`cause`); `id` is the selected character's id, when known.
 */
export type DbWriteMark =
    | { kind: 'owner', id: string | number, view?: true, part?: ChatPart }
    | { kind: 'placed', id: unknown, tail?: true }
    | { kind: 'setting', key: string }
    | { kind: 'listShape', prop: string }
    | { kind: 'listWhole' }
    | { kind: 'root', prop: string }
    | { kind: 'fallback', cause: 'noCharId' | 'error', id?: unknown }

/** Counts one `api` signal through the meter's published handle; does nothing before `ensureInstalled` published it. */
function noteApiSignal(id: string): void {
    ;(globalThis as { __risuNetSignals?: NetSignalHandle }).__risuNetSignals?.noteApi(id)
}

/**
 * Records what kind of write names character `id` in this snapshot. The key is the id as a string; `content`
 * overwrites `view` and is never overwritten by it. Every `content` note also enters the chat ledger: without a part it
 * makes the character's entry WHOLE, with a part it adds the part's chats unless the entry is already WHOLE (an empty
 * part makes an empty set: the core only). `view` leaves the ledger as it is.
 */
export function noteEvidence(tracker: toSaveType, id: string | number | undefined, evidence: SaveEvidence, part?: ChatPart): void {
    if (id === undefined) {
        return
    }
    const ledger = (tracker.evidence ??= new Map<string, SaveEvidence>())
    const key = String(id)
    if (evidence === 'content' || !ledger.has(key)) {
        ledger.set(key, evidence)
    }
    if (evidence === 'content') {
        noteChats(tracker, key, part)
    }
}

function noteChats(tracker: toSaveType, key: string, part: ChatPart | undefined): void {
    const chats = (tracker.chats ??= new Map<string, ChatLedgerEntry>())
    const held = chats.get(key)
    if (part === undefined) {
        chats.set(key, WHOLE)
        return
    }
    if (held === WHOLE) {
        return
    }
    if (held === undefined) {
        chats.set(key, new Set(part.chats))
        return
    }
    for (const chat of part.chats) {
        held.add(chat)
    }
}

/**
 * The effect tree's own notes. Identical to `noteEvidence`; a separate name so a test can replace the tree's parts
 * without touching the hook's or a writer's.
 */
export function noteTreeEvidence(tracker: toSaveType, id: string | number | undefined, evidence: SaveEvidence, part?: ChatPart): void {
    noteEvidence(tracker, id, evidence, part)
}

/**
 * Says that this snapshot's character marks no longer tell what changed (a list or root write, a refused id, a hook
 * install): its view evidence must not be trusted. Taints the installed tracker, or the next one installed.
 */
export function taintViewEvidence(): void {
    if (installed) {
        installed.tracker.evidenceTainted = true
    } else {
        pendingTaint = true
    }
}

/**
 * Appends `id` to `tracker.character` at the end, only if it is not already
 * present. Shared by `markCharacterForSave` and the identity tracker effect
 * (dbChangeEffects.svelte.ts) -- both need the exact same "append once, at
 * the end, never displace the sticky front" rule. Records `evidence` for the id first; a caller that names none is
 * `content` with no part (every chat), so a writer that never learned about evidence fails safe.
 */
export function appendIfAbsent(tracker: toSaveType, id: string, evidence: SaveEvidence = 'content', part?: ChatPart): void {
    noteEvidence(tracker, id, evidence, part)
    if (!tracker.character.includes(id)) {
        tracker.character.push(id)
    }
}

/**
 * The one rule for which ids a mark may name: any non-empty string (store2 saves every string as a legal handle,
 * reserved and oversized ones included), or a number that passes `isUsableCharacterId`. Refuses 0, -0, NaN,
 * +/-Infinity, '' and every non-string.
 */
function isMarkableId(id: unknown): id is string | number {
    if (typeof id === 'number') {
        return isUsableCharacterId(id)
    }
    return typeof id === 'string' && id !== ''
}

/**
 * Marks a character for save. No-op for a falsy or non-string id that is not
 * a usable number, so callers can pass `char?.chaId` straight through without
 * their own guard. A usable number is queued as the raw number: the legacy
 * loop's no-reload filter compares marks with the raw chaId. Before
 * `installCharacterSaveMarks` has run, the id is queued rather than dropped
 * (see `pendingQueue` above).
 *
 * `chat` names the one chat of the character the caller wrote, and only when every write the caller made outside the
 * state proxy lands in that chat or in the character's own fields. A chat the page cannot key (not a state proxy, or no
 * key wired) marks every chat of the character, as does a mark queued before an install.
 */
export function markCharacterForSave(chaId: unknown, chat?: object): void {
    if (!isMarkableId(chaId)) {
        return
    }
    // toSave.character is declared string[] but holds raw chaIds, numbers included.
    const id = chaId as string
    if (MEASURE) {
        noteApiSignal(String(id))
    }
    if (!installed) {
        pendingQueue.add(id)
        return
    }
    appendIfAbsent(installed.tracker, id, 'content', chat === undefined ? undefined : partOfChat(installed, chat))
    installed.schedule('judged')
}

function partOfChat(target: CharacterSaveMarksTarget, chat: object): ChatPart | undefined {
    let key: ChatKey | undefined
    try {
        key = target.chatKeyOf?.(chat)
    } catch {
        key = undefined
    }
    return key === undefined ? undefined : { chats: [key] }
}

/**
 * Applies one mark of the explicit write hook. A character id is one `isMarkableId` accepts, the same rule
 * `markCharacterForSave` applies; any other id marks no character, but the mark still schedules. The tracker's declared
 * `string[]` holds the raw id at runtime, as `frontUnshiftSelected` already does, and consumers that compare by string
 * (the legacy `RisuSaveEncoder.set`, `String(m)`) or key a usable number (store2 `marksOf`) see it.
 * Every mark ends in exactly one `schedule()`.
 *
 * Before the first `installCharacterSaveMarks` nothing is applied: the base page has no marks then either, and a
 * boot load that runs before the save wiring must not raise a save. After a first install, a mark made while
 * nothing is installed is queued like `markCharacterForSave`'s.
 */
export function markDbWrite(mark: DbWriteMark): void {
    if (!installed && !everInstalled) {
        return
    }
    let id: string | number | undefined
    let flags: readonly SettingsFlag[] = []
    // Only a change a value verdict sees is `judged`: a character the tracker now holds, a settings key other than
    // `modules` (modules stay on the content flag) and the list's shape. `root` and `fallback` name nothing a verdict
    // can pin, and an owner or placed mark whose id the tracker refused names no judged slot.
    let kind: SaveMarkKind = 'content'
    // Only an owner mark of a view write carries view evidence. Every mark that says something other than "a character's
    // own fields changed" (the list's shape, the root, the fallback, a refused id) taints the snapshot, and so does a
    // placement, except a tail placement of an id the acknowledged encoding does not hold (`unheldAtMark`): it shifts no
    // other occurrence and the id is read whole through its own content mark.
    let evidence: SaveEvidence = 'content'
    let taint = false
    switch (mark.kind) {
        case 'owner':
        case 'placed':
            if (isMarkableId(mark.id)) {
                id = mark.id
                kind = 'judged'
                if (mark.kind === 'owner' && mark.view === true) evidence = 'view'
                else if (mark.kind === 'placed') taint = !(mark.tail === true && unheldAtMark(mark.id))
            } else {
                taint = true
            }
            break
        case 'setting': {
            const flag = SETTINGS_FLAG_OF_KEY[mark.key]
            if (flag !== undefined) flags = [flag]
            if (mark.key !== 'modules') kind = 'judged'
            break
        }
        case 'root':
            if (mark.prop === 'db') flags = ALL_SETTINGS_FLAGS
            taint = true
            break
        case 'fallback':
            if (isMarkableId(mark.id)) id = mark.id
            taint = true
            break
        case 'listShape':
        case 'listWhole':
            kind = 'judged'
            taint = true
            break
    }
    if (taint) taintViewEvidence()
    if (MEASURE && id !== undefined) {
        noteApiSignal(String(id))
    }
    // The queue and the tracker hold raw chaIds, numbers included, though both are declared string-typed.
    const rawId = id as string | undefined
    if (!installed) {
        if (rawId !== undefined) pendingQueue.add(rawId)
        for (const flag of flags) pendingFlags.add(flag)
        return
    }
    if (rawId !== undefined) {
        appendIfAbsent(installed.tracker, rawId, evidence, mark.kind === 'owner' ? mark.part : undefined)
    }
    for (const flag of flags) {
        installed.tracker[flag] = true
    }
    installed.schedule(kind)
}

/**
 * Installs (or re-installs, to swap the scheduler) the tracker/scheduler pair
 * that `markCharacterForSave` writes into. Draining the pre-install queue on
 * every install is harmless when the queue is already empty (the common,
 * re-install case in saveDb()'s boot sequence).
 */
export function installCharacterSaveMarks(opts: CharacterSaveMarksTarget): void {
    installed = opts
    everInstalled = true
    if (pendingTaint) {
        opts.tracker.evidenceTainted = true
        pendingTaint = false
    }
    if (pendingQueue.size > 0 || pendingFlags.size > 0) {
        for (const id of pendingQueue) {
            appendIfAbsent(opts.tracker, id)
        }
        pendingQueue.clear()
        for (const flag of pendingFlags) {
            opts.tracker[flag] = true
        }
        pendingFlags.clear()
        opts.schedule()
    }
}

/** Uninstalls the current tracker/scheduler, so a later mark is queued again. */
export function uninstallCharacterSaveMarks(): void {
    installed = null
}

/**
 * Test-only: clears both the installed tracker/scheduler and any queued
 * marks, so tests never leak marks into each other.
 */
export function resetCharacterSaveMarksForTest(): void {
    installed = null
    pendingQueue.clear()
    pendingFlags.clear()
    pendingTaint = false
    everInstalled = false
    heldChaIdProbe = null
}
