import { canonicalJson } from '../../../storage/store2/format/canonicalJson'
import { utf8Length } from '../../../storage/store2/codec/normalize'
import { irisCardReserve } from './irisCards'
import { reminderCardReserve } from './reminderCards'

/**
 * The model of a saved Utility conversation: the in-memory shapes, the backstop constants, the reading tiers and the
 * pure rules that bound one turn before it is stored. Nothing here reads or writes the database; the store2 codec
 * persists these shapes (see `codec/conversations.ts`) and treats every value in them as open JSON.
 */

const KIB = 1024
const MIB = 1024 * KIB

/**
 * The backstop: no stored unit is larger. It exists even with every limit off, because one oversize unit would stop
 * the save loop for the whole profile. These are writer parameters; no reader, schema check or import rejects a unit
 * for its size.
 */
export const HARD_UNIT_BYTES = 4 * MIB
export const HARD_TURN_BYTES = HARD_UNIT_BYTES - 64 * KIB
export const HARD_SUMMARY_BYTES = HARD_TURN_BYTES

/** The most steps one assistant turn stores; the rest are counted in `stepsOmitted`. */
export const STEPS_MAX = 100
/** Code points kept of a step's fields. The summary is one less than a 124-code-point line. */
export const STEP_NAME_MAX = 128
export const STEP_SUMMARY_MAX = 123
export const STEP_OUTCOME_MAX = 32
export const STEP_VIA_MAX = 16
/** The stored error text, encoded as it is written. */
export const ERROR_MAX_BYTES = 2 * KIB
/** Code points kept of a title and of the names inside a record. */
export const TITLE_MAX = 80
export const PRESET_NAME_MAX = 128
export const MODEL_KEY_MAX = 256
/** A page entry (record Ref plus chunk Refs) larger than this refuses an append. */
export const ENTRY_MAX_BYTES = 1 * MIB
/** The most pages a store holds; a new conversation that would need another runs unsaved. */
export const MAX_PAGES = 4096

/**
 * The modes this build can run. A record of any other mode (a newer build's) is read-only. Must stay a subset of
 * `UtilityMode` (utilityConversation.svelte.ts), whose casts rely on it.
 */
export const RUNNABLE_MODES: readonly string[] = ['utility', 'hybrid']
export const TURN_ROLES: readonly string[] = ['user', 'assistant']
export const TURN_STATES: readonly string[] = ['done', 'stopped', 'failed']
/** The `req` tokens of a conversation record this build understands: none. */
export const RECORD_REQ_TOKENS: readonly string[] = []
/** The `capped` values that offer Continue on a failed last assistant turn. */
export const CONTINUABLE_CAPS: readonly string[] = ['rounds', 'errors']

/** One line of the step log of an assistant turn. `outcome` and `via` are open strings; extras travel. */
export interface Step {
    name: string
    summary: string
    outcome: string
    via?: string
    [extra: string]: unknown
}

/**
 * One text turn. `role`, `state` and `capped` are open strings so a turn a newer build wrote is representable (it is
 * read-only, see `readingTier`); `'streaming'` is never stored. Extras travel on the turn.
 */
export interface Turn {
    id: string
    role: string
    content: string
    at: number
    state?: string
    error?: string
    capped?: string
    steps?: Step[]
    stepsOmitted?: number
    truncated?: boolean
    [extra: string]: unknown
}

/** The preset of the last send; never its instruction text. */
export interface RecordPreset {
    id: string
    name: string
}

/**
 * The record of a conversation (type 32 minus the body version). S3 and S4 fields are parsed leniently by the readers
 * below: a value that cannot be interpreted reads as absent and is carried unchanged. Extras travel on the record,
 * nested values included.
 */
export interface ConversationRecord {
    mode: string
    workspaceId: string | null
    preset: RecordPreset | null
    title: string
    createdAt: number
    updatedAt: number
    compaction?: unknown
    lastPrompt?: unknown
    usage?: unknown
    /** The model's checklist; read through `readChecklist` and written only by `writeChecklist`, with a scheduled reply by `settleAssistantTurn`, and for a list that waited on the server by `storeRunChecklist`. */
    checklist?: unknown
    cap?: unknown
    req?: string[]
    /** The assistant the conversation is bound to, in either mode; written once with the record and never changed. Read through `readAssistantBinding`. */
    assistantId?: unknown
    /**
     * Set only by a later bind (`bindConversationAssistant`): when the chat was given its assistant and the last turn it
     * had then. Nothing interprets it yet. A later unbind must delete both `assistantId` and `boundLater`, never set
     * either to null: a present non-string `assistantId` reads as unreadable.
     */
    boundLater?: { v: 1, at: number, afterTurn?: string }
    /** The side-chat key, written once at creation by `newConversationRecord` and never rewritten. Read through `readSideChatKey`. */
    sideChatOf?: unknown
    /** The Iris history bucket this conversation was copied from, written once by the import; read through `readImportedFrom`. */
    importedFrom?: unknown
    [extra: string]: unknown
}

/** How a record binds to an assistant: no key, a usable id, or a value this build cannot use as an id. */
export type AssistantBinding = { kind: 'none' } | { kind: 'bound', id: string } | { kind: 'unreadable' }

/** The binding of a record, read leniently; it never writes and never throws. */
export function readAssistantBinding(record: ConversationRecord): AssistantBinding {
    if (!Object.hasOwn(record, 'assistantId')) {
        return { kind: 'none' }
    }
    const stored = record.assistantId
    return typeof stored === 'string' && stored !== '' ? { kind: 'bound', id: stored } : { kind: 'unreadable' }
}

/** What a side chat is about: one character, one group, or no subject. Written once at creation and never rewritten. */
export type SideChatKey = { k: 'character', id: string } | { k: 'group', id: string } | { k: 'general' }

export const SIDE_CHAT_KEY = 'sideChatOf'

/** How a record carries the side-chat key: absent, a key this build can read, or a value it cannot (a newer build's kind, a damaged id). */
export type SideChatRead = { kind: 'none' } | { kind: 'key', key: SideChatKey } | { kind: 'unreadable' }

/**
 * The side-chat key of a record, read leniently; it never writes and never throws. `none` exactly when the member is
 * absent. A present member is a side chat whether or not this build can read it: readability decides only which side
 * chat it is, never whether it is one.
 */
export function readSideChatKey(record: ConversationRecord): SideChatRead {
    if (!Object.hasOwn(record, SIDE_CHAT_KEY)) {
        return { kind: 'none' }
    }
    const stored: unknown = record[SIDE_CHAT_KEY]
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) {
        return { kind: 'unreadable' }
    }
    const kind: unknown = Reflect.get(stored, 'k')
    const id: unknown = Reflect.get(stored, 'id')
    if (kind === 'general') {
        return { kind: 'key', key: { k: 'general' } }
    }
    if ((kind === 'character' || kind === 'group') && typeof id === 'string' && id !== '') {
        return { kind: 'key', key: { k: kind, id } }
    }
    return { kind: 'unreadable' }
}

/** The one definition of a side chat: the key member is present. */
export function isSideChatRecord(record: ConversationRecord): boolean {
    return readSideChatKey(record).kind !== 'none'
}

/** Two keys name the same subject: equal kind and, for a character or a group, equal id. */
export function sameSideChatKey(a: SideChatKey, b: SideChatKey): boolean {
    if (a.k !== b.k) {
        return false
    }
    return a.k === 'general' || (b.k !== 'general' && a.id === b.id)
}

export const IMPORTED_FROM_KEY = 'importedFrom'

/**
 * The Iris history bucket keys as `irisDialogue.ts` writes them. They are repeated here because that module pulls in the
 * browser store and the language tables, which this DBState-free model must not import.
 */
export const IRIS_IMPORT_GENERAL_KEY = 'current_dialogue'
export const IRIS_IMPORT_ENTRY_PREFIX = 'dialogue:'

/** How a record names the Iris history bucket it was copied from: absent, a bucket this build knows, or a value it cannot read. */
export type ImportedFromRead = { kind: 'none' } | { kind: 'general' } | { kind: 'entry', id: string } | { kind: 'unreadable' }

/**
 * The import marker of a record, read leniently; it never writes and never throws. `none` exactly when the member is
 * absent: a present member makes the record an import whether or not this build can read it.
 */
export function readImportedFrom(record: ConversationRecord): ImportedFromRead {
    if (!Object.hasOwn(record, IMPORTED_FROM_KEY)) {
        return { kind: 'none' }
    }
    const stored: unknown = record[IMPORTED_FROM_KEY]
    if (stored === IRIS_IMPORT_GENERAL_KEY) {
        return { kind: 'general' }
    }
    if (typeof stored === 'string' && stored.startsWith(IRIS_IMPORT_ENTRY_PREFIX) && stored.length > IRIS_IMPORT_ENTRY_PREFIX.length) {
        return { kind: 'entry', id: stored.slice(IRIS_IMPORT_ENTRY_PREFIX.length) }
    }
    return { kind: 'unreadable' }
}

/** The bucket key a readable import names, or null for a record that is not a readable import. */
export function importedKeyOf(read: ImportedFromRead): string | null {
    if (read.kind === 'general') {
        return IRIS_IMPORT_GENERAL_KEY
    }
    return read.kind === 'entry' ? `${IRIS_IMPORT_ENTRY_PREFIX}${read.id}` : null
}

/**
 * The root map of bucket keys whose imported conversation the person removed. A key's presence is the marker: its value
 * is never read, and an entry a newer build wrote is kept as it is.
 */
export type ImportMarkers = { [bucketKey: string]: { at: number } }

export type ImportMarkersRead = { kind: 'absent' } | { kind: 'map', map: ImportMarkers } | { kind: 'unreadable' }

/** The marker map as stored: absent, a plain object, or a container this build must leave alone. */
export function readImportMarkers(value: unknown): ImportMarkersRead {
    if (value === undefined) {
        return { kind: 'absent' }
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return { kind: 'unreadable' }
    }
    return { kind: 'map', map: value as ImportMarkers }
}

/**
 * A new map with each key that is not already an own key added as `{ at }`; existing and unknown entries are kept as they
 * are. Null when no key is added.
 */
export function withRemovedImports(held: ImportMarkers, keys: readonly string[], at: number): ImportMarkers | null {
    const next: ImportMarkers = { ...held }
    let added = false
    for (const key of keys) {
        if (!Object.hasOwn(held, key) && !Object.hasOwn(next, key)) {
            next[key] = { at }
            added = true
        }
    }
    return added ? next : null
}

/** Side chats and Iris history imports neither count toward the conversation limit nor are offered for deletion by it. */
export function exemptFromCount(record: ConversationRecord): boolean {
    return isSideChatRecord(record) || Object.hasOwn(record, IMPORTED_FROM_KEY)
}

export interface Conversation {
    id: string
    record: ConversationRecord
    turns: Turn[]
}

/**
 * A saved conversation this build could not read, or a repeat of an id. `storedEntry` is the page entry copied
 * verbatim, so the units it names are carried by the same Refs on every save. A placeholder is never sent, never
 * mutated by the writer, never counted and never opened.
 */
export interface Placeholder {
    id: string
    storedEntry: Record<string, unknown>
    title?: string
    cause: 'damaged' | 'duplicate'
}

export type SavedConversation = Conversation | Placeholder

export function isPlaceholder(item: SavedConversation): item is Placeholder {
    return !Array.isArray((item as Conversation).turns)
}

export type ReadingTier = 'runnable' | 'read-only'

export type ReadOnlyReason = 'mode' | 'role' | 'state' | 'content' | 'req' | 'turn-id'

function isRecordObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Why a conversation is read-only, or null when this build can run it. Read-only conversations are listed, counted, left
 * byte-identical and removable. An unknown outcome, `via` or `capped` value never makes one read-only: they are open
 * strings (an unknown `capped` only withholds Continue, see `canContinueCapped`).
 */
export function readOnlyReason(conversation: Conversation): ReadOnlyReason | null {
    const record: unknown = conversation.record
    if (!isRecordObject(record) || typeof record.mode !== 'string' || !RUNNABLE_MODES.includes(record.mode)) {
        return 'mode'
    }
    if (record.req !== undefined) {
        if (!Array.isArray(record.req) || record.req.some(token => typeof token !== 'string' || !RECORD_REQ_TOKENS.includes(token))) {
            return 'req'
        }
    }
    for (const turn of conversation.turns) {
        if (typeof turn.id !== 'string') {
            return 'turn-id'
        }
        if (typeof turn.role !== 'string' || !TURN_ROLES.includes(turn.role)) {
            return 'role'
        }
        if (typeof turn.content !== 'string') {
            return 'content'
        }
        if (turn.state !== undefined && (typeof turn.state !== 'string' || !TURN_STATES.includes(turn.state))) {
            return 'state'
        }
    }
    return null
}

export function readingTier(conversation: Conversation): ReadingTier {
    return readOnlyReason(conversation) === null ? 'runnable' : 'read-only'
}

/** Whether Continue is offered on a turn: a failed assistant turn capped by a known cause. */
export function canContinueCapped(turn: Turn): boolean {
    return turn.role === 'assistant' && turn.state === 'failed' && typeof turn.capped === 'string' && CONTINUABLE_CAPS.includes(turn.capped)
}

/** The compaction of a conversation, or undefined when it is absent, uninterpretable, or its `through` names no stored turn. */
export interface Compaction {
    summary: string
    through: string
    createdAt: number
    modelKey: string
}

export function readCompaction(conversation: Conversation): Compaction | undefined {
    const value = conversation.record.compaction
    if (!isRecordObject(value) || typeof value.summary !== 'string' || typeof value.through !== 'string'
        || typeof value.createdAt !== 'number' || typeof value.modelKey !== 'string') {
        return undefined
    }
    if (!conversation.turns.some(turn => turn.id === value.through)) {
        return undefined
    }
    return { summary: value.summary, through: value.through, createdAt: value.createdAt, modelKey: value.modelKey }
}

/** The turn key that marks a turn built by a run to which workspace file context applied. */
export const FILE_CONTEXT_KEY = 'fileCtx'
/** The values of `FILE_CONTEXT_KEY` this build understands: the file-task turn and any other turn built under file context. */
export const FILE_CONTEXT_MARKS: readonly string[] = ['task', 'ctx']

/** The file-context mark of a turn: 'absent' when the key is missing, 'unknown' for any present value this build does not know. */
export function readFileContextMark(turn: Turn): 'absent' | 'task' | 'ctx' | 'unknown' {
    if (!Object.hasOwn(turn, FILE_CONTEXT_KEY)) {
        return 'absent'
    }
    const value = turn[FILE_CONTEXT_KEY]
    return typeof value === 'string' && FILE_CONTEXT_MARKS.includes(value) ? value as 'task' | 'ctx' : 'unknown'
}

/** The record key that marks a conversation written by a build that applies the turn-marking rules; this build writes neither key nor value. */
export const MARKER_ERA_KEY = 'markerEra'

/**
 * The marker era of a record: 'absent' when the key is missing, 'known' only for the number 1, 'unknown' for any other present
 * value (a later era is a new number). A conversation is legacy unless this reads 'known'.
 */
export function readMarkerEra(record: ConversationRecord): 'absent' | 'known' | 'unknown' {
    if (!Object.hasOwn(record, MARKER_ERA_KEY)) {
        return 'absent'
    }
    return record[MARKER_ERA_KEY] === 1 ? 'known' : 'unknown'
}

/** `{tokens, source}` of the last prompt, or undefined when the field is absent or uninterpretable. */
export function readLastPrompt(conversation: Conversation): { tokens: number, source: string } | undefined {
    const value = conversation.record.lastPrompt
    if (!isRecordObject(value) || typeof value.tokens !== 'number' || !Number.isFinite(value.tokens) || typeof value.source !== 'string') {
        return undefined
    }
    return { tokens: value.tokens, source: value.source }
}

/** The cap field: `tokens` (absent reads as the default of the caller) and the allowance; an uninterpretable field reads as absent. */
export function readCapField(conversation: Conversation): { tokens?: number, allowance?: number } | undefined {
    const value = conversation.record.cap
    if (!isRecordObject(value)) {
        return undefined
    }
    const out: { tokens?: number, allowance?: number } = {}
    if (typeof value.tokens === 'number' && Number.isFinite(value.tokens) && value.tokens >= 0) {
        out.tokens = value.tokens
    }
    if (typeof value.allowance === 'number' && Number.isFinite(value.allowance) && value.allowance >= 0) {
        out.allowance = value.allowance
    }
    return out
}

// ---- Turn bounding (F2) ----

/** Bytes of a turn as the store counts it: the UTF-8 length of its canonical JSON. */
export function turnBytes(turn: Turn): number {
    return utf8Length(canonicalJson(turn))
}

/** The encoded cost of one code point inside a JSON string (escapes included). */
function encodedCost(point: string): number {
    return utf8Length(JSON.stringify(point)) - 2
}

/**
 * The longest prefix of `text`, cut on a code point boundary, whose JSON string body (quotes, escapes and control
 * characters as written) is at most `maxEncodedBytes` bytes. The cut is measured on the encoded size, never on the
 * length of the text.
 */
export function cutToEncodedBytes(text: string, maxEncodedBytes: number): string {
    if (maxEncodedBytes <= 0) {
        return ''
    }
    let used = 0
    let end = 0
    for (const point of text) {
        const cost = encodedCost(point)
        if (used + cost > maxEncodedBytes) {
            break
        }
        used += cost
        end += point.length
    }
    return text.slice(0, end)
}

/** The first `max` code points of `text`. */
export function cutToCodePoints(text: string, max: number): string {
    if (max <= 0) {
        return ''
    }
    let count = 0
    let end = 0
    for (const point of text) {
        if (count === max) {
            break
        }
        count++
        end += point.length
    }
    return text.slice(0, end)
}

/** The limit a turn meets: the setting when on (`turnBytesLimit` above 0), never above the backstop. */
export function turnBudget(turnBytesLimit: number): number {
    return turnBytesLimit > 0 ? Math.min(turnBytesLimit, HARD_TURN_BYTES) : HARD_TURN_BYTES
}

export type UserTurnCheck = { ok: true } | { ok: false, reason: 'over-limit' | 'over-ceiling', bytes: number, budget: number }

/**
 * A user message is refused whole, never cut: over the setting while it is on ('over-limit'), or over the backstop that
 * exists with the limit off ('over-ceiling').
 */
export function checkUserTurn(turn: Turn, turnBytesLimit: number): UserTurnCheck {
    const bytes = turnBytes(turn)
    const budget = turnBudget(turnBytesLimit)
    if (bytes <= budget) {
        return { ok: true }
    }
    return { ok: false, reason: turnBytesLimit > 0 && bytes > turnBytesLimit ? 'over-limit' : 'over-ceiling', bytes, budget }
}

function cutStep(step: Step): Step {
    return {
        ...step,
        name: cutToCodePoints(String(step.name), STEP_NAME_MAX),
        summary: cutToCodePoints(String(step.summary), STEP_SUMMARY_MAX),
        outcome: cutToCodePoints(String(step.outcome), STEP_OUTCOME_MAX),
        ...(typeof step.via === 'string' ? { via: cutToCodePoints(step.via, STEP_VIA_MAX) } : {}),
    }
}

/**
 * The turn as it is stored when it exceeds its budget or its parts exceed their caps (an assistant turn; a user turn is
 * refused instead). Order: steps (at most `STEPS_MAX`, the rest counted in `stepsOmitted`; every field cut), the error
 * (cut to `ERROR_MAX_BYTES` encoded), then the content last, the longest code point prefix that fits. If the turn is
 * still over budget, steps are dropped from the end, then the error is shortened. Any cut sets `truncated`. A turn that
 * needs no cut is returned as given.
 */
export function boundAssistantTurn(turn: Turn, turnBytesLimit: number): Turn {
    const budget = turnBudget(turnBytesLimit)
    let cut = false
    let steps = turn.steps
    let omitted = typeof turn.stepsOmitted === 'number' ? turn.stepsOmitted : 0
    if (steps !== undefined) {
        const capped = steps.length > STEPS_MAX ? steps.slice(0, STEPS_MAX) : steps
        if (capped.length < steps.length) {
            omitted += steps.length - capped.length
            cut = true
        }
        const trimmed = capped.map(cutStep)
        if (trimmed.some((step, index) => step.name !== capped[index].name || step.summary !== capped[index].summary
            || step.outcome !== capped[index].outcome || step.via !== capped[index].via)) {
            cut = true
        }
        steps = trimmed
    }
    let error = turn.error
    if (typeof error === 'string') {
        const shortened = cutToEncodedBytes(error, ERROR_MAX_BYTES)
        if (shortened.length < error.length) {
            error = shortened
            cut = true
        }
    }
    const build = (content: string): Turn => {
        const next: Turn = { ...turn, content }
        delete next.steps
        if (steps !== undefined) {
            next.steps = steps
        }
        if (omitted > 0) {
            next.stepsOmitted = omitted
        }
        if (error !== undefined) {
            next.error = error
        }
        if (cut) {
            next.truncated = true
        }
        return next
    }
    // The reminder and suggestion cards are never cut: their reserve is held back from the budget, so the content is cut
    // first and a later outcome write always fits.
    const reserve = reminderCardReserve(turn) + irisCardReserve(turn)
    let built = build(turn.content)
    if (turnBytes(built) + reserve <= budget) {
        return built
    }
    cut = true
    const content = typeof turn.content === 'string' ? turn.content : ''
    built = build('')
    let overhead = turnBytes(built) + reserve
    while (overhead > budget && steps !== undefined && steps.length > 0) {
        steps = steps.slice(0, -1)
        omitted += 1
        if (steps.length === 0) {
            steps = undefined
        }
        overhead = turnBytes(build('')) + reserve
    }
    while (overhead > budget && typeof error === 'string' && error.length > 0) {
        error = cutToCodePoints(error, Math.floor(Array.from(error).length / 2))
        overhead = turnBytes(build('')) + reserve
    }
    return build(cutToEncodedBytes(content, budget - overhead))
}
