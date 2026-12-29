import type { JsonObject, JsonValue } from '../../../storage/blockFrame'
import { DEFAULT_CONVERSATION_PARAMS, entryLengthBound, groupConversationPages, sealTurnChunks, worstCaseEntry, type ConversationParams } from '../../../storage/store2/codec/conversations'
import { utf8Length } from '../../../storage/store2/codec/normalize'
import { canonicalJson } from '../../../storage/store2/format/canonicalJson'
import { DBState } from '../../../stores.svelte'
import { clearConversationGrants } from '../../mcp/appdata/appDataSessionGrants'
import { escapeBidiControls } from '../../mcp/bidiEscape'
import {
    boundAssistantTurn, canContinueCapped, cutToCodePoints, ENTRY_MAX_BYTES, exemptFromCount, IMPORTED_FROM_KEY, importedKeyOf, isPlaceholder, PRESET_NAME_MAX, readAssistantBinding, readImportedFrom, readImportMarkers, readOnlyReason, SIDE_CHAT_KEY, STEP_NAME_MAX, STEP_SUMMARY_MAX,
    TITLE_MAX, turnBudget, turnBytes, withRemovedImports, type Conversation, type ConversationRecord, type Placeholder, type RecordPreset, type SavedConversation, type SideChatKey, type Step, type Turn,
} from './conversationModel'
import { findSideChatIn } from './sideChat'
import { checklistJson, readChecklist, type ChecklistItem } from './checklist'
import { IRIS_CARDS_KEY, irisCardReserve, readIrisCardShapes, type DecidedIrisItem, type IrisLeftReason } from './irisCards'
import { REMINDER_CARDS_KEY, readReminderCards, reminderCardReserve } from './reminderCards'
import { fitUsedMemory, readUsedMemory, USED_MEMORY_KEY, withoutUsedMemory } from './usedMemory'

/**
 * The writer of saved Utility conversations: every change to `DBState.db.utilityConversations` goes through here.
 *
 * Copy-on-write is a correctness rule, not a style: each mutation builds a new conversation object (a new `turns` array
 * when turns change, a new `record` when the record changes), builds a new list and assigns it, with no `await` between
 * reading the list and assigning it. A stored conversation is never pushed to, spliced or set in place, because the byte
 * totals below are memoised by object identity and an in-place write would leave them stale, under-counting both the
 * per-conversation and the total limit.
 *
 * Every mutation is a no-op when its id is absent, was deleted in this session (a tombstone), or names a placeholder. A
 * late write of a run that was deleted under it (a settle, an estimate, a compaction) therefore cannot bring the
 * conversation back. Tombstones live in memory only.
 */

export type WriteRefusal = 'entry-full' | 'too-many-pages'
export type WriteResult = { ok: true } | { ok: false, reason: 'absent' | 'exists' | WriteRefusal }

/**
 * What the writer needs from the page and cannot import: asking the save loop to save at once, and the request-log
 * redactor. `globalApi.svelte` installs both when it loads, so this module stays free of the save loop's import graph.
 * Until they are installed a save request does nothing (the ordinary debounce still saves) and a stored error is replaced
 * whole by `[redacted]`, never stored unscrubbed.
 */
export interface ConversationHooks {
    requestSaveNow: () => void
    fetchLogRedactor: () => (field: 'response', text: string) => string
}

let hooks: ConversationHooks | null = null

export function setConversationHooks(next: ConversationHooks | null): void {
    hooks = next
}

function requestSaveNow(): void {
    hooks?.requestSaveNow()
}

const tombstones = new Set<string>()
let params: ConversationParams = { ...DEFAULT_CONVERSATION_PARAMS }

/** Overrides the writer parameters (page size, chunk cap, page count) for a test; null restores the defaults. */
export function setConversationWriterParams(override: Partial<ConversationParams> | null): void {
    params = { ...DEFAULT_CONVERSATION_PARAMS, ...override }
}

/** Forgets the tombstones and the parameter override. For tests. */
export function resetConversationWriter(): void {
    tombstones.clear()
    params = { ...DEFAULT_CONVERSATION_PARAMS }
}

export function isConversationTombstoned(id: string): boolean {
    return tombstones.has(id)
}

// ---- Reading ----

function currentList(): readonly SavedConversation[] {
    return DBState.db.utilityConversations ?? []
}

/** The saved conversation `id` this build could read (read-only ones included), or undefined when it is absent, deleted or a placeholder. */
export function getSavedConversation(id: string): Conversation | undefined {
    if (tombstones.has(id)) {
        return undefined
    }
    const found = currentList().find(item => item.id === id)
    return found === undefined || isPlaceholder(found) ? undefined : found
}

/** Every readable saved conversation, in list (creation) order. */
export function readableConversations(): Conversation[] {
    const out: Conversation[] = []
    for (const item of currentList()) {
        if (!isPlaceholder(item)) {
            out.push(item)
        }
    }
    return out
}

/** The conversations this build kept without reading (damaged units, repeated ids). */
export function placeholderConversations(): Placeholder[] {
    const out: Placeholder[] = []
    for (const item of currentList()) {
        if (isPlaceholder(item)) {
            out.push(item)
        }
    }
    return out
}

/** The readable conversations that count toward the conversation limit: every one except side chats and Iris history imports. */
export function nonExemptReadableCount(): number {
    let count = 0
    for (const conversation of readableConversations()) {
        if (!exemptFromCount(conversation.record)) {
            count++
        }
    }
    return count
}

/** The side chat of (`key`, `assistantId`) that opens now, or undefined; see `findSideChatIn`. */
export function findSideChat(key: SideChatKey, assistantId: string): Conversation | undefined {
    return findSideChatIn(readableConversations(), key, assistantId)
}

/**
 * The readable, non-exempt conversations other than `excludeId`, least recently updated first (the order a delete-oldest
 * offers them; ties keep creation order). Side chats and Iris history imports are never offered.
 */
export function deletionCandidates(excludeId: string | null): Conversation[] {
    return readableConversations()
        .filter(conversation => conversation.id !== excludeId && !exemptFromCount(conversation.record))
        .map((conversation, index) => ({ conversation, index }))
        .sort((a, b) => (a.conversation.record.updatedAt - b.conversation.record.updatedAt) || (a.index - b.index))
        .map(entry => entry.conversation)
}

// ---- Byte accounting (memoised by object identity, never persisted) ----

const turnBytesMemo = new WeakMap<object, number>()
const conversationBytesMemo = new WeakMap<object, number>()
const chunkCountMemo = new WeakMap<object, number>()

function memoTurnBytes(turn: Turn): number {
    let bytes = turnBytesMemo.get(turn)
    if (bytes === undefined) {
        bytes = turnBytes(turn)
        turnBytesMemo.set(turn, bytes)
    }
    return bytes
}

function recordBytes(record: ConversationRecord): number {
    return utf8Length(canonicalJson({ ...record, v: 1 }))
}

/** The encoded record plus the sum of the encoded turns. Memoised by the conversation object, so a stored conversation is never changed in place. */
export function conversationBytes(conversation: Conversation): number {
    let bytes = conversationBytesMemo.get(conversation)
    if (bytes === undefined) {
        bytes = recordBytes(conversation.record)
        for (const turn of conversation.turns) {
            bytes += memoTurnBytes(turn)
        }
        conversationBytesMemo.set(conversation, bytes)
    }
    return bytes
}

/** The sum over the readable saved conversations (placeholders are not counted). */
export function totalSavedBytes(): number {
    let total = 0
    for (const conversation of readableConversations()) {
        total += conversationBytes(conversation)
    }
    return total
}

// ---- Guards ----

/** The turn list as the codec's JSON; the turns of a conversation are built by this module from JSON-safe values. */
function jsonTurns(turns: readonly Turn[]): JsonObject[] {
    return turns as unknown as JsonObject[]
}

function chunkCountOf(conversation: Conversation): number {
    let count = chunkCountMemo.get(conversation)
    if (count === undefined) {
        count = sealTurnChunks(jsonTurns(conversation.turns), params.chunkCapBytes).length
        chunkCountMemo.set(conversation, count)
    }
    return count
}

/**
 * Whether the page entry of `conversation` would exceed ENTRY_MAX_BYTES after `extraTurns` more turns are appended. A
 * list shorter than the turn count's worst case never needs the chunk count, so the common case does no sealing.
 */
export function entryGuardTripped(conversation: Conversation, extraTurns = 0): boolean {
    if (entryLengthBound(conversation.id, conversation.turns.length + extraTurns) <= ENTRY_MAX_BYTES) {
        return false
    }
    return entryLengthBound(conversation.id, chunkCountOf(conversation) + extraTurns) > ENTRY_MAX_BYTES
}

/**
 * Whether the pages `items` need stay within `maxPages`. The save drops a readable conversation past the last page, so
 * the writer never accepts a list that reaches it. Every page holds at least one entry, so a list no longer than
 * `maxPages` always fits and nothing is measured.
 */
export function pagesFit(items: readonly SavedConversation[]): boolean {
    if (items.length <= params.maxPages) {
        return true
    }
    const entries = items.map((item): JsonObject => isPlaceholder(item)
        ? item.storedEntry as JsonObject
        : worstCaseEntry(item.id, chunkCountOf(item)))
    return groupConversationPages(entries, params.pageEntries, params.pageCapBytes).length <= params.maxPages
}

/** Whether a conversation of this id and chunk count could be added without the list needing a page past `maxPages`. */
export function canAddConversation(candidate: Conversation, replacingId: string | null = null): boolean {
    const kept = currentList().filter(item => item.id !== replacingId)
    return pagesFit([...kept, candidate])
}

// ---- Building ----

/** The first line of the text, at most TITLE_MAX code points, with bidirectional controls escaped. */
export function titleOf(text: string): string {
    const first = text.split(/\r\n|\r|\n/)[0] ?? ''
    return cutToCodePoints(escapeBidiControls(first), TITLE_MAX)
}

export function recordPresetOf(preset: { id: string, name: string } | null): RecordPreset | null {
    return preset === null ? null : { id: preset.id, name: cutToCodePoints(preset.name, PRESET_NAME_MAX) }
}

/** A conversation's record for a first send; the title is that of the first user text. `mode` is written once, here, and never changed; absent means 'utility'. */
export function newConversationRecord(input: { mode?: string, workspaceId: string | null, preset: RecordPreset | null, firstText: string, at: number, assistantId?: string | null, sideChatOf?: SideChatKey, importedFrom?: string }): ConversationRecord {
    const record: ConversationRecord = {
        mode: input.mode ?? 'utility',
        workspaceId: input.workspaceId,
        preset: input.preset,
        title: titleOf(input.firstText),
        createdAt: input.at,
        updatedAt: input.at,
    }
    // The assistant binding is written here, once, and only when there is one; no later writer touches the key.
    if (typeof input.assistantId === 'string') {
        record.assistantId = input.assistantId
    }
    // The side-chat key is written here, once, as a fresh plain object and only when given: an ordinary record never
    // carries the member, because its presence alone makes a record a side chat.
    if (input.sideChatOf !== undefined) {
        record[SIDE_CHAT_KEY] = input.sideChatOf.k === 'general' ? { k: 'general' } : { k: input.sideChatOf.k, id: input.sideChatOf.id }
    }
    // The import marker is written here, once, and only when given: its presence alone makes a record an Iris history import.
    if (input.importedFrom !== undefined) {
        record[IMPORTED_FROM_KEY] = input.importedFrom
    }
    return record
}

function plainTurn(turn: Turn): Turn {
    return JSON.parse(JSON.stringify(turn)) as Turn
}

/**
 * One step as it is stored. Tool arguments are never stored: the summary kept is the step's `redacted` text (the
 * normalized paths of a workspace file tool, empty for every other tool), never the live `summary` that shows argument
 * text. `via` is kept when the step carries one. Fields are cut to their stored caps. The stored shape is unchanged.
 */
export function storedStep(step: { readonly name: string, readonly redacted: string, readonly outcome: string }): Step {
    const via = (step as { readonly via?: unknown }).via
    return {
        name: cutToCodePoints(step.name, STEP_NAME_MAX),
        summary: cutToCodePoints(step.redacted, STEP_SUMMARY_MAX),
        outcome: step.outcome,
        ...(typeof via === 'string' ? { via } : {}),
    }
}

/**
 * The stored error: the request-log redactor first (configured keys and named fields), then any `Bearer <token>` the
 * response text carries, and only then the size cut (applied by `boundAssistantTurn`), so a cut can never reveal part of
 * a secret that was scrubbed.
 */
export function scrubStoredError(text: string): string {
    if (hooks === null) {
        return '[redacted]'
    }
    const redacted = hooks.fetchLogRedactor()('response', text)
    return redacted.replace(/Bearer\s+\S+/g, 'Bearer [redacted]')
}

/**
 * The assistant turn as it is stored: the error scrubbed and every size bound applied. `'streaming'` is never stored. The
 * used-memory member is taken off first and fitted last, so the reply text is bounded exactly as it would be without it and
 * only the member's items give way (MC-14498 item 6). A member this build reads as `newer` is an ordinary unknown key.
 */
export function storedAssistantTurn(turn: Turn, turnBytesLimit: number): Turn {
    const plain = plainTurn(turn)
    if (plain.state === 'streaming') {
        plain.state = 'stopped'
    }
    if (typeof plain.error === 'string') {
        plain.error = scrubStoredError(plain.error)
    }
    const carried = readUsedMemory(plain)
    if (carried.kind !== 'list') {
        return boundAssistantTurn(plain, turnBytesLimit)
    }
    delete plain[USED_MEMORY_KEY]
    return fitUsedMemory(boundAssistantTurn(plain, turnBytesLimit), carried.member, turnBytesLimit)
}

// ---- Mutations ----

function indexOfReadable(id: string): number {
    if (tombstones.has(id)) {
        return -1
    }
    return currentList().findIndex(item => item.id === id && !isPlaceholder(item))
}

function assign(next: SavedConversation[]): void {
    DBState.db.utilityConversations = next
}

function replaceAt(index: number, next: Conversation): SavedConversation[] {
    const list = [...currentList()]
    list[index] = next
    return list
}

function addWhole(conversation: Conversation): WriteResult {
    if (tombstones.has(conversation.id)) {
        return { ok: false, reason: 'absent' }
    }
    if (currentList().some(item => item.id === conversation.id)) {
        return { ok: false, reason: 'exists' }
    }
    let stored: Conversation = { id: conversation.id, record: { ...conversation.record }, turns: conversation.turns.map(plainTurn) }
    let next = [...currentList(), stored]
    if (entryGuardTripped(stored) || !pagesFit(next)) {
        // A reply that stores without its used-memory member also stores with it: the member is dropped before the refusal.
        if (!stored.turns.some(turn => readUsedMemory(turn).kind === 'list')) {
            return entryGuardTripped(stored) ? { ok: false, reason: 'entry-full' } : { ok: false, reason: 'too-many-pages' }
        }
        stored = { ...stored, turns: stored.turns.map(withoutUsedMemory) }
        next = [...currentList(), stored]
    }
    if (entryGuardTripped(stored)) {
        return { ok: false, reason: 'entry-full' }
    }
    if (!pagesFit(next)) {
        return { ok: false, reason: 'too-many-pages' }
    }
    assign(next)
    return { ok: true }
}

/** Mutation 1: the first saved send creates the conversation (with no turns yet; the user turn follows at once). */
export function createConversation(conversation: Conversation): WriteResult {
    return addWhole(conversation)
}

/** Mutation 12: an unsaved conversation is saved whole (an accepted delete-oldest), and a save is requested. */
export function saveUnsavedWhole(conversation: Conversation): WriteResult {
    const result = addWhole(conversation)
    if (result.ok) {
        requestSaveNow()
    }
    return result
}

/** Mutations 2 and 8 in one assignment: the user turn is appended, and the record takes the send's preset and time. */
export function appendUserTurn(id: string, turn: Turn, preset: RecordPreset | null): WriteResult {
    const index = indexOfReadable(id)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    const next: Conversation = {
        id: held.id,
        record: { ...held.record, preset, updatedAt: turn.at },
        turns: [...held.turns, plainTurn(turn)],
    }
    if (entryGuardTripped(next)) {
        return { ok: false, reason: 'entry-full' }
    }
    const list = replaceAt(index, next)
    if (!pagesFit(list)) {
        return { ok: false, reason: 'too-many-pages' }
    }
    assign(list)
    return { ok: true }
}

/** Mutation 3: the settled assistant turn is appended (never a streaming one), bounded and scrubbed, and a save is requested. A `checklist` replaces the stored one in the same assignment, unless this build cannot read that one. */
export function settleAssistantTurn(id: string, turn: Turn, turnBytesLimit: number, checklist: readonly ChecklistItem[] | null = null): WriteResult {
    const index = indexOfReadable(id)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    const updatedAt = Date.now()
    const before = readChecklist(held.record.checklist)
    const listed = checklist === null || before.unreadable === true ? {} : { checklist: checklistJson(checklist, before.extra) }
    const attempt = (reply: Turn): WriteResult => {
        const next: Conversation = { id: held.id, record: { ...held.record, updatedAt, ...listed }, turns: [...held.turns, storedAssistantTurn(reply, turnBytesLimit)] }
        if (entryGuardTripped(next)) {
            return { ok: false, reason: 'entry-full' }
        }
        const list = replaceAt(index, next)
        if (!pagesFit(list)) {
            return { ok: false, reason: 'too-many-pages' }
        }
        assign(list)
        return { ok: true }
    }
    // A reply that stores without its used-memory member also stores with it: a refusal is retried once without the member.
    let result = attempt(turn)
    if (!result.ok && readUsedMemory(turn).kind === 'list') {
        result = attempt(withoutUsedMemory(turn))
    }
    if (result.ok) {
        requestSaveNow()
    }
    return result
}

/**
 * The list of a scheduled run that waited on the server, stored over the chat's list in the same assignment as the steps of
 * its reply turn `turnId` where `steps` is given; a save is the caller's. Refused with nothing assigned, as `absent`, for a
 * chat or turn that is not there and for a stored list this build cannot read. `updatedAt` stays, so two pages that store one
 * list write equal records.
 */
export function storeRunChecklist(id: string, items: readonly ChecklistItem[], turnId: string, steps: Step[] | undefined): WriteResult {
    const index = indexOfReadable(id)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    const stored = readChecklist(held.record.checklist)
    const at = held.turns.findIndex((turn) => turn.id === turnId)
    if (at < 0 || stored.unreadable === true) {
        return { ok: false, reason: 'absent' }
    }
    const turns = [...held.turns]
    if (steps !== undefined) {
        turns[at] = { ...turns[at], steps }
    }
    const next: Conversation = { id: held.id, record: { ...held.record, checklist: checklistJson(items, stored.extra) }, turns }
    if (entryGuardTripped(next)) {
        return { ok: false, reason: 'entry-full' }
    }
    const list = replaceAt(index, next)
    if (!pagesFit(list)) {
        return { ok: false, reason: 'too-many-pages' }
    }
    assign(list)
    return { ok: true }
}

/**
 * The suggestion cards of a scheduled run that waited on the server, written into its reply turn `turnId`, together with the
 * turn's steps and omitted count where `steps` is given, in one assignment; a save is the caller's, and so is the turn's size
 * limit. A turn that already holds cards is left as it is. Refused with nothing assigned, as `absent`, for a chat that is not
 * there or is read-only and for a turn that is not there. `updatedAt` stays, so two pages that store one record write equal ones.
 */
export function storeRunCards(id: string, turnId: string, member: JsonObject, steps: Pick<Turn, 'steps' | 'stepsOmitted'> | undefined): WriteResult {
    const index = indexOfReadable(id)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    const at = held.turns.findIndex(turn => turn.id === turnId && turn.role === 'assistant')
    if (at < 0 || readOnlyReason(held) !== null) {
        return { ok: false, reason: 'absent' }
    }
    if (held.turns[at][IRIS_CARDS_KEY] !== undefined) {
        return { ok: true }
    }
    const turn: Turn = { ...held.turns[at], [IRIS_CARDS_KEY]: member }
    if (steps !== undefined) {
        delete turn.steps
        delete turn.stepsOmitted
        Object.assign(turn, steps)
    }
    const turns = [...held.turns]
    turns[at] = turn
    const next: Conversation = { id: held.id, record: held.record, turns }
    if (entryGuardTripped(next)) {
        return { ok: false, reason: 'entry-full' }
    }
    const list = replaceAt(index, next)
    if (!pagesFit(list)) {
        return { ok: false, reason: 'too-many-pages' }
    }
    assign(list)
    return { ok: true }
}

/**
 * A reply the host stored while the page was away, imported as one user turn and one assistant turn in a single assignment.
 * Either turn id already present answers `exists` and changes nothing, so an import repeated after a crash adds no second
 * pair. The ids are the caller's (derived from the host's record key), which is what makes the answer an identity check.
 */
export function importScheduledPair(id: string, user: Turn, assistant: Turn, preset: RecordPreset | null, turnBytesLimit: number): WriteResult {
    const index = indexOfReadable(id)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    if (held.turns.some(turn => turn.id === user.id || turn.id === assistant.id)) {
        return { ok: false, reason: 'exists' }
    }
    const next: Conversation = {
        id: held.id,
        record: { ...held.record, preset, updatedAt: assistant.at },
        turns: [...held.turns, plainTurn(user), storedAssistantTurn(assistant, turnBytesLimit)],
    }
    if (entryGuardTripped(next)) {
        return { ok: false, reason: 'entry-full' }
    }
    const list = replaceAt(index, next)
    if (!pagesFit(list)) {
        return { ok: false, reason: 'too-many-pages' }
    }
    assign(list)
    return { ok: true }
}

export type RecordFieldWrite =
    | { key: 'usage', value: JsonValue }
    | { key: 'lastPrompt', value: JsonValue }
    | { key: 'compaction', value: JsonValue }
    | { key: 'cap', value: JsonValue }

/**
 * Mutations 4 to 7: one record field replaced whole (the usage sink, the last prompt, a stored compaction, a cap edit).
 * Their behaviour belongs to the token-cap and compaction stages; this is the single typed entry point they call. Only a
 * compaction asks for an immediate save.
 */
export function writeRecordField(id: string, change: RecordFieldWrite): WriteResult {
    const index = indexOfReadable(id)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    const next: Conversation = { id: held.id, record: { ...held.record, [change.key]: change.value }, turns: held.turns }
    assign(replaceAt(index, next))
    if (change.key === 'compaction') {
        requestSaveNow()
    }
    return { ok: true }
}

/**
 * The model's checklist replaced whole. The decision to write is made here from the stored value: one this build cannot
 * read is refused and nothing is assigned, so it is never written over. Unknown top-level members of the stored value
 * are written back unchanged. No immediate save is requested (the debounced save and the settle's save suffice).
 */
export function writeChecklist(id: string, items: readonly ChecklistItem[]): { ok: true, value: JsonObject } | { ok: false, reason: 'absent' | 'unreadable' } {
    const index = indexOfReadable(id)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    const stored = readChecklist(held.record.checklist)
    if (stored.unreadable === true) {
        return { ok: false, reason: 'unreadable' }
    }
    const value = checklistJson(items, stored.extra)
    const next: Conversation = { id: held.id, record: { ...held.record, checklist: value }, turns: held.turns }
    assign(replaceAt(index, next))
    return { ok: true, value }
}

export type ReminderOutcomeRefusal = 'absent' | 'read-only' | 'no-turn' | 'unreadable' | 'no-card' | 'not-pending'

/**
 * The person's answer to a reminder card: one card of one stored assistant turn moves from `pending` to `confirmed` or
 * `dismissed`, with the time of the answer. Only that transition is written. A placeholder, deleted or newer-mode
 * conversation, a turn that is missing, a member this build cannot read (any other version, a malformed card), a missing
 * card and a card that was already answered are refused with nothing assigned. Every other member of the turn, and every
 * unknown member of the cards member and of each card, is written back unchanged. No save is requested: the caller asks for
 * it after the reminder is written. The chunk guards of the other writers are not re-run: the outcome adds about 30 bytes, which
 * can move a chunk boundary only at the entry and page ceilings, far beyond any realistic list.
 */
export function writeReminderCardOutcome(
    conversationId: string,
    turnId: string,
    n: number,
    outcome: { state: 'confirmed' | 'dismissed', decidedAt: number },
): { ok: true } | { ok: false, reason: ReminderOutcomeRefusal } {
    const index = indexOfReadable(conversationId)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    if (readOnlyReason(held) !== null) {
        return { ok: false, reason: 'read-only' }
    }
    const turnIndex = held.turns.findIndex(turn => turn.id === turnId && turn.role === 'assistant')
    if (turnIndex < 0) {
        return { ok: false, reason: 'no-turn' }
    }
    const turn = held.turns[turnIndex]
    const read = readReminderCards(turn)
    if (read.kind === 'newer') {
        return { ok: false, reason: 'unreadable' }
    }
    const card = read.kind === 'cards' ? read.cards.find(item => item.n === n) : undefined
    if (card === undefined) {
        return { ok: false, reason: 'no-card' }
    }
    if (card.state !== 'pending' || (outcome.state !== 'confirmed' && outcome.state !== 'dismissed') || !Number.isFinite(outcome.decidedAt)) {
        return { ok: false, reason: 'not-pending' }
    }
    // The stored member, copied as plain JSON, so unknown members at any depth stay and no reactive proxy is written.
    const member = JSON.parse(JSON.stringify(turn[REMINDER_CARDS_KEY])) as { items: Array<Record<string, JsonValue>> }
    member.items = member.items.map(item => item.n === n ? { ...item, state: outcome.state, decidedAt: outcome.decidedAt } : item)
    const turns = [...held.turns]
    turns[turnIndex] = { ...turn, [REMINDER_CARDS_KEY]: member }
    assign(replaceAt(index, { id: held.id, record: held.record, turns }))
    return { ok: true }
}

export type IrisOutcomeRefusal = 'absent' | 'read-only' | 'no-turn' | 'newer' | 'no-card' | 'not-pending' | 'not-expected'

type IrisDecisionPlan =
    | { ok: false, reason: Exclude<IrisOutcomeRefusal, 'not-expected'> }
    | { ok: true, index: number, stored: JsonValue | undefined, next: Conversation, turn: Turn }

/**
 * The conversation as it reads once the pending item `n` is replaced by `replace` of its stored form: only that item is
 * replaced, and every other item and member is a plain JSON copy. `stored` is the item being replaced. Nothing is assigned.
 */
function planIrisItem(conversationId: string, turnId: string, n: number, replace: (stored: Record<string, JsonValue>) => Record<string, JsonValue>): IrisDecisionPlan {
    const index = indexOfReadable(conversationId)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    if (readOnlyReason(held) !== null) {
        return { ok: false, reason: 'read-only' }
    }
    const turnIndex = held.turns.findIndex(turn => turn.id === turnId && turn.role === 'assistant')
    if (turnIndex < 0) {
        return { ok: false, reason: 'no-turn' }
    }
    const turn = held.turns[turnIndex]
    const read = readIrisCardShapes(turn)
    if (read.kind === 'newer') {
        return { ok: false, reason: 'newer' }
    }
    const shape = read.kind === 'items' ? read.items.find(item => item.n === n) : undefined
    if (shape === undefined) {
        return { ok: false, reason: 'no-card' }
    }
    if (shape.kind !== 'pending') {
        return { ok: false, reason: 'not-pending' }
    }
    const member = JSON.parse(JSON.stringify(turn[IRIS_CARDS_KEY])) as { items: Array<Record<string, JsonValue>> }
    const stored = member.items.find(item => item.n === n)
    member.items = member.items.map(item => item.n === n ? replace(item) : item)
    const turns = [...held.turns]
    const nextTurn: Turn = { ...turn, [IRIS_CARDS_KEY]: member }
    turns[turnIndex] = nextTurn
    return { ok: true, index, stored, next: { id: held.id, record: held.record, turns }, turn: nextTurn }
}

/** The plan of item `n` holding the decision `decided`, which must be that item's. */
function planIrisDecision(conversationId: string, turnId: string, n: number, decided: DecidedIrisItem): IrisDecisionPlan {
    if (decided.n !== n) {
        return { ok: false, reason: 'not-pending' }
    }
    return planIrisItem(conversationId, turnId, n, () => decided as unknown as Record<string, JsonValue>)
}

/**
 * Whether the turn and the chat stay inside their size limits once item `n` holds `decided`, so an old value may be kept
 * on it: the turn (with the card reserves) within the turn budget, the chat below its limit, and the page entry with room for
 * two more turns, as sending asks. False when the decision could not be written at all.
 */
export function irisOutcomeFits(
    conversationId: string,
    turnId: string,
    n: number,
    decided: DecidedIrisItem,
    limits: { turnBytes: number, conversationBytes: number },
): boolean {
    const plan = planIrisDecision(conversationId, turnId, n, decided)
    if (plan.ok === false) {
        return false
    }
    const size = turnBytes(plan.turn) + irisCardReserve(plan.turn) + reminderCardReserve(plan.turn)
    return size <= turnBudget(limits.turnBytes)
        && (limits.conversationBytes === 0 || conversationBytes(plan.next) < limits.conversationBytes)
        && !entryGuardTripped(plan.next, 2)
}

/**
 * The person's decision on a suggestion card: item `n` of one stored assistant turn moves from `pending` to `decided`.
 * Only that item is replaced. A placeholder, deleted or newer-mode conversation, a missing turn, a member this build reads
 * as `newer` (any other version, a repeated or malformed `n`), a missing item, an item that is not pending, and a pending
 * item whose canonical JSON is not `expected` (a peer replaced it since the caller read it) are refused with nothing
 * assigned. Every other item, unknown ones included, and every other member of the turn are written back unchanged in
 * content, through a plain JSON copy so no reactive proxy is stored. No save is requested: the caller asks for it.
 */
export function writeIrisCardOutcome(
    conversationId: string,
    turnId: string,
    n: number,
    decided: DecidedIrisItem,
    expected: string,
): { ok: true } | { ok: false, reason: IrisOutcomeRefusal } {
    const plan = planIrisDecision(conversationId, turnId, n, decided)
    if (plan.ok === false) {
        return plan
    }
    if (canonicalJson(plan.stored) !== expected) {
        return { ok: false, reason: 'not-expected' }
    }
    assign(replaceAt(plan.index, plan.next))
    return { ok: true }
}

/**
 * Records on a pending suggestion card why a schedule did not apply it. It is refused like `writeIrisCardOutcome`, and
 * changes nothing but that item's `left`: the item stays pending and no turn mark is touched. No save is requested.
 */
export function noteIrisCardLeft(
    conversationId: string,
    turnId: string,
    n: number,
    reason: IrisLeftReason,
    expected: string,
): { ok: true } | { ok: false, reason: IrisOutcomeRefusal } {
    const plan = planIrisItem(conversationId, turnId, n, (stored) => ({ ...stored, left: reason }))
    if (plan.ok === false) {
        return plan
    }
    if (canonicalJson(plan.stored) !== expected) {
        return { ok: false, reason: 'not-expected' }
    }
    assign(replaceAt(plan.index, plan.next))
    return { ok: true }
}

/**
 * Mutation 14: Continue on a capped turn. It applies only when the stored last two turns are exactly `userTurnId` and
 * `assistantTurnId`, the last a failed assistant turn with a known `capped`; otherwise it changes nothing. In one assignment
 * it removes that pair and appends `newUserTurn` (a new id, the same text), so earlier chunks are untouched, and a save is
 * requested. `compaction.through` never names a removed turn. The pair's user turn is the newest: a typed compaction ends
 * before it, and a scheduled summary, which may cover the newest user message, ends before any pair Continue removes.
 */
export function continueCapped(id: string, userTurnId: string, assistantTurnId: string, newUserTurn: Turn): WriteResult {
    const index = indexOfReadable(id)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    const last = held.turns[held.turns.length - 1]
    const asked = held.turns[held.turns.length - 2]
    if (last === undefined || asked === undefined || last.id !== assistantTurnId || asked.id !== userTurnId
        || asked.role !== 'user' || !canContinueCapped(last)) {
        return { ok: false, reason: 'absent' }
    }
    const next: Conversation = {
        id: held.id,
        record: { ...held.record, updatedAt: newUserTurn.at },
        turns: [...held.turns.slice(0, -2), plainTurn(newUserTurn)],
    }
    if (entryGuardTripped(next)) {
        return { ok: false, reason: 'entry-full' }
    }
    const list = replaceAt(index, next)
    if (!pagesFit(list)) {
        return { ok: false, reason: 'too-many-pages' }
    }
    assign(list)
    requestSaveNow()
    return { ok: true }
}

/** Whether `turn` is the user turn a run of this schedule and slot appended. */
function isScheduledTurn(turn: Turn, scheduled: { id: string, slot: string }): boolean {
    const mark = turn.sched
    return turn.role === 'user' && typeof mark === 'object' && mark !== null
        && Reflect.get(mark, 'id') === scheduled.id && Reflect.get(mark, 'slot') === scheduled.slot
}

/**
 * Mutation 16: a paused scheduled run takes its own unanswered message back. It removes exactly the turn `turnId`, and only
 * when that is a user turn of this schedule and slot with no assistant turn right after it; otherwise it assigns nothing and
 * answers `absent`. A compaction that ends at the removed turn moves to the turn before it, or goes when there is none, since
 * a compaction whose end names no stored turn is not used and the whole history would be sent again. Every other turn and
 * record member stays. A save is requested. A read-only conversation is refused with nothing assigned.
 */
export function withdrawScheduledTurn(conversationId: string, turnId: string, scheduled: { id: string, slot: string }): { ok: true } | { ok: false, reason: 'absent' | 'read-only' } {
    const index = indexOfReadable(conversationId)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    if (readOnlyReason(held) !== null) {
        return { ok: false, reason: 'read-only' }
    }
    const at = held.turns.findIndex(turn => turn.id === turnId)
    if (at < 0 || !isScheduledTurn(held.turns[at], scheduled) || held.turns[at + 1]?.role === 'assistant') {
        return { ok: false, reason: 'absent' }
    }
    const record: ConversationRecord = { ...held.record }
    const compaction: unknown = record.compaction
    if (typeof compaction === 'object' && compaction !== null && Reflect.get(compaction, 'through') === turnId) {
        if (at === 0) {
            delete record.compaction
        } else {
            record.compaction = { ...compaction, through: held.turns[at - 1].id }
        }
    }
    assign(replaceAt(index, { id: held.id, record, turns: held.turns.filter((_, position) => position !== at) }))
    requestSaveNow()
    return { ok: true }
}

export type BindRefusal = 'absent' | 'read-only' | 'bound'

/**
 * Mutation 15: a saved chat with no assistant is given one, once. Only `assistantId` and `boundLater` are added; the turns
 * keep their identity and `updatedAt` is unchanged. `afterTurn` is the last turn the chat had and is omitted (never
 * undefined) for a chat with no turns. A placeholder, deleted, read-only or already bound record (an unreadable binding
 * included) is refused with nothing assigned. No `req` token is written, and a save is requested.
 */
export function bindConversationAssistant(id: string, assistantId: string, now: number): { ok: true } | { ok: false, reason: BindRefusal } {
    const index = indexOfReadable(id)
    if (index < 0) {
        return { ok: false, reason: 'absent' }
    }
    const held = currentList()[index] as Conversation
    if (readOnlyReason(held) !== null) {
        return { ok: false, reason: 'read-only' }
    }
    if (readAssistantBinding(held.record).kind !== 'none') {
        return { ok: false, reason: 'bound' }
    }
    const last = held.turns[held.turns.length - 1]
    const boundLater = last === undefined ? { v: 1 as const, at: now } : { v: 1 as const, at: now, afterTurn: last.id }
    assign(replaceAt(index, { id: held.id, record: { ...held.record, assistantId, boundLater }, turns: held.turns }))
    requestSaveNow()
    return { ok: true }
}

/**
 * Records, in the root map, the bucket of every removed conversation that is a readable Iris history import, so the import
 * never brings it back. Called in the same synchronous stretch as the assignment that removes the conversations: a save
 * pass reads the conversations before the config root, so a torn pass can commit "still listed and marked" but never
 * "removed and not marked". An ordinary removal writes nothing, so it never creates the root key. A container this build
 * cannot read is left byte-equal; the import pass stays off for it, so the missing marker brings nothing back.
 */
function markRemovedImports(removed: readonly Conversation[]): void {
    const keys: string[] = []
    for (const conversation of removed) {
        const key = importedKeyOf(readImportedFrom(conversation.record))
        if (key !== null) {
            keys.push(key)
        }
    }
    if (keys.length === 0) {
        return
    }
    const markers = readImportMarkers(DBState.db.irisHistoryImports)
    if (markers.kind === 'unreadable') {
        return
    }
    const next = withRemovedImports(markers.kind === 'map' ? markers.map : {}, keys, Date.now())
    if (next !== null) {
        DBState.db.irisHistoryImports = next
    }
}

/** Mutation 9: Delete one. The id is tombstoned first, then the list is assigned without it and a save is requested, all synchronously. */
export function deleteConversation(id: string): boolean {
    const index = indexOfReadable(id)
    if (index < 0) {
        return false
    }
    const removed = currentList()[index] as Conversation
    tombstones.add(id)
    clearConversationGrants(id)
    assign(currentList().filter(item => item.id !== id || isPlaceholder(item)))
    markRemovedImports([removed])
    requestSaveNow()
    return true
}

/**
 * Not a mutation of the list: the fast-forward took a peer's deletion of `id` and assigned the list without it, so a later
 * write of this page must not re-create it. The id stays tombstoned until the page reloads.
 */
export function tombstoneConversation(id: string): void {
    tombstones.add(id)
    clearConversationGrants(id)
}

/**
 * Not a mutation of the list: the fast-forward took a peer's changed copy of a conversation this page deleted, so the id
 * is this page's again and its reads and writes work.
 */
export function untombstoneConversation(id: string): void {
    tombstones.delete(id)
}

/**
 * Mutation 10: Delete all removes every readable conversation (when `only` is given, every readable conversation in it) and
 * leaves the placeholders. Returns how many it removed.
 */
export function deleteAllConversations(only?: ReadonlySet<string>): number {
    const removed = readableConversations().filter(conversation => only === undefined || only.has(conversation.id))
    for (const conversation of removed) {
        tombstones.add(conversation.id)
        clearConversationGrants(conversation.id)
    }
    const doomed = new Set(removed.map(conversation => conversation.id))
    assign(currentList().filter(item => isPlaceholder(item) || !doomed.has(item.id)))
    markRemovedImports(removed)
    requestSaveNow()
    return removed.length
}

/** Mutation 11: the delete-oldest of an accepted count or total prompt. Removes every named readable conversation in one assignment. */
export function deleteOldest(ids: readonly string[]): number {
    const doomed = new Set(ids.filter(id => indexOfReadable(id) >= 0))
    if (doomed.size === 0) {
        return 0
    }
    const removed = readableConversations().filter(conversation => doomed.has(conversation.id))
    for (const id of doomed) {
        tombstones.add(id)
        clearConversationGrants(id)
    }
    assign(currentList().filter(item => !doomed.has(item.id) || isPlaceholder(item)))
    markRemovedImports(removed)
    requestSaveNow()
    return doomed.size
}
