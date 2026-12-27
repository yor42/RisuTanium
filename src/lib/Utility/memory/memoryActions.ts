import { setAssistantMemory } from '../../../ts/process/utility/assistants/assistantStore'
import type { UsedMemoryItem, UsedMemoryOwner } from '../../../ts/process/utility/conversations/usedMemory'
import { enableAssistantMemory, enableCasualMemory, type MemoryAnswer } from '../../../ts/process/utility/assistants/memoryEnable'
import { DBState } from '../../../ts/stores.svelte'
import {
    MAX_RECALL_COUNT, MAX_SUPPRESSIONS, MIN_RECALL_COUNT, RECALL_SIZES, isRecallSize, readMemory, type LegacyChoiceValue, type RecallSize,
} from '../../../ts/process/utility/assistants/memoryModel'
import {
    changeLegacyChoice, clearAssistantNotes, deleteNote as writeDeleteNote, leaveOutChatMessage, setCasualMemory, setNoteDisabled, setRecallCount, setRecallSize, suppressSource, type MemoryWrite,
} from '../../../ts/process/utility/assistants/memoryStore'
import {
    beginMemoryBusy, endMemoryBusy, requestConfirm, requestInclude, requestLegacyAnswer,
    type ConfirmAnswer, type ConfirmDef, type DialogTrigger, type IncludeAnswer, type LegacyAnswer,
} from './memoryDialogs.svelte'
import {
    RECALL_INVALID_PARAMS, refusalKey, type CapKind, type RefusalContext, type RefusalKey, type RefusalOperation, type RefusalReason,
} from './memoryRefusalKey'

export type { ConfirmDef }

/**
 * The actions the memory screens call. Each builds its own dialog request (a screen passes the definition and the element that
 * opened it, never a request function), runs the consent steps in order, writes only on strict equality with the consent value
 * of its dialog (`'include'`, `'confirm'`), and returns `{ ok: true }` or `{ ok: false, key, params }`: `key` names the notice
 * to show (`language.utility.memory`), or is null when the outcome needs none (a cancelled or dismissed dialog, a press ignored
 * while a flow runs). A screen compares nothing but `ok`. A thrown error is logged and gives `refusal.failed`. The optional
 * `options.request` is a test seam that replaces the dialog request.
 */

export type ActionFailure = { ok: false, key: RefusalKey | null, params?: Record<string, number> }
export type ActionResult = { ok: true } | ActionFailure

const OK: ActionResult = { ok: true }
const IGNORED: ActionFailure = { ok: false, key: null }
const FAILED: ActionFailure = { ok: false, key: 'refusal.failed' }

function refused(operation: RefusalOperation, reason: RefusalReason, ctx: RefusalContext = {}): ActionFailure {
    try {
        const notice = refusalKey(operation, reason, ctx)
        if (notice === null) {
            return IGNORED
        }
        return notice.params === undefined ? { ok: false, key: notice.key } : { ok: false, key: notice.key, params: notice.params }
    }
    catch (error) {
        console.error('memoryActions: building the refusal notice failed', error)
        return FAILED
    }
}

function fromWrite(operation: RefusalOperation, written: MemoryWrite | { ok: true } | { ok: false, reason: RefusalReason }, ctx: RefusalContext): ActionResult {
    return written.ok === false ? refused(operation, written.reason, ctx) : OK
}

/**
 * Turns an assistant's memory on, asking the first-enable question. `'no-host'` and a dismiss both count as `'dismiss'` for the
 * engine, and a remembered `'no-host'` (per call, never module state) turns the dismissed outcome into `refusal.failed`. One
 * flow per assistant at a time: a press while one runs is ignored.
 */
export async function turnMemoryOn(assistantId: string, trigger: DialogTrigger = null, options: { request?: () => Promise<LegacyAnswer> } = {}): Promise<ActionResult> {
    if (!beginMemoryBusy(assistantId)) {
        return IGNORED
    }
    let sawNoHost = false
    const ask = async (): Promise<MemoryAnswer> => {
        const answer = await (options.request === undefined ? requestLegacyAnswer(trigger) : options.request())
        if (answer === 'include') {
            return 'include'
        }
        if (answer === 'exclude') {
            return 'exclude'
        }
        sawNoHost = answer === 'no-host'
        return 'dismiss'
    }
    try {
        const result = await enableAssistantMemory(assistantId, ask)
        if (result.ok === true) {
            return OK
        }
        if (result.reason === 'dismissed' && sawNoHost) {
            return FAILED
        }
        return refused('enable', result.reason, { assistantId })
    }
    catch (error) {
        console.error('memoryActions: turning memory on failed', error)
        return FAILED
    }
    finally {
        endMemoryBusy(assistantId)
    }
}

/** The busy key of the casual-memory flow; no assistant id can equal it, so it never blocks an assistant's flow. */
const CASUAL_BUSY = '\u0000casual'

/**
 * Turns the memory of chats without an assistant on, asking the first-enable question while it is unanswered. A dismissal
 * (and a missing host) writes nothing and shows no notice, except that a missing host is a failure. One flow at a time.
 */
export async function turnCasualMemoryOn(trigger: DialogTrigger = null, options: { request?: () => Promise<LegacyAnswer> } = {}): Promise<ActionResult> {
    if (!beginMemoryBusy(CASUAL_BUSY)) {
        return IGNORED
    }
    let sawNoHost = false
    const ask = async (): Promise<MemoryAnswer> => {
        const answer = await (options.request === undefined ? requestLegacyAnswer(trigger) : options.request())
        if (answer === 'include') {
            return 'include'
        }
        if (answer === 'exclude') {
            return 'exclude'
        }
        sawNoHost = answer === 'no-host'
        return 'dismiss'
    }
    try {
        const result = await enableCasualMemory(ask)
        if (result.ok === true) {
            return OK
        }
        if (result.reason === 'dismissed' && sawNoHost) {
            return FAILED
        }
        return refused('enable-casual', result.reason)
    }
    catch (error) {
        console.error('memoryActions: turning casual memory on failed', error)
        return FAILED
    }
    finally {
        endMemoryBusy(CASUAL_BUSY)
    }
}

/** Turns the memory of chats without an assistant off: never asks, keeps the answer. */
export function turnCasualMemoryOff(): ActionResult {
    return fromWrite('set-casual', setCasualMemory(false), {})
}

/** Turns memory off: never asks, keeps the answer and the notes. */
export function turnMemoryOff(assistantId: string): ActionResult {
    return fromWrite('set-flag', setAssistantMemory(assistantId, false), { assistantId })
}

/** Deletes one note after the sheet `def` answers `'confirm'`; any other answer writes nothing. */
export async function deleteNote(assistantId: string, noteId: string, def: ConfirmDef, trigger: DialogTrigger = null, options: { request?: () => Promise<ConfirmAnswer> } = {}): Promise<ActionResult> {
    try {
        const answer = await (options.request === undefined ? requestConfirm(def, trigger) : options.request())
        if (answer === 'no-host') {
            return FAILED
        }
        if (answer !== 'confirm') {
            return IGNORED
        }
        return fromWrite('delete-note', writeDeleteNote(assistantId, noteId), { assistantId })
    }
    catch (error) {
        console.error('memoryActions: deleting a note failed', error)
        return FAILED
    }
}

/** Deletes every readable note of the assistant after the sheet `def` answers `'confirm'`; unreadable entries and suppressions stay. */
export async function deleteAllNotes(assistantId: string, def: ConfirmDef, trigger: DialogTrigger = null, options: { request?: () => Promise<ConfirmAnswer> } = {}): Promise<ActionResult> {
    try {
        const answer = await (options.request === undefined ? requestConfirm(def, trigger) : options.request())
        if (answer === 'no-host') {
            return FAILED
        }
        if (answer !== 'confirm') {
            return IGNORED
        }
        return fromWrite('clear-notes', clearAssistantNotes(assistantId), { assistantId })
    }
    catch (error) {
        console.error('memoryActions: deleting all notes failed', error)
        return FAILED
    }
}

/**
 * Changes the profile-wide answer. The stored answer is read first: an absent, unreadable or inert state is refused with no
 * dialog, and the answer already stored does nothing. Included asks the change-to-Include question first and writes only on
 * `'include'`; Left out writes at once.
 */
export async function changeAnswer(choice: LegacyChoiceValue, trigger: DialogTrigger = null, options: { request?: () => Promise<IncludeAnswer> } = {}): Promise<ActionResult> {
    try {
        const state = readMemory(DBState.db.utilityMemory)
        if (state.kind === 'inert') {
            return refused('change-answer', 'container')
        }
        if (state.kind === 'absent' || state.choice.state === 'absent') {
            return refused('change-answer', 'absent')
        }
        if (state.choice.state === 'unreadable') {
            return refused('change-answer', 'unreadable')
        }
        if (state.choice.choice === choice) {
            return OK
        }
        if (choice === 'include') {
            const answer = await (options.request === undefined ? requestInclude(trigger) : options.request())
            if (answer === 'no-host') {
                return FAILED
            }
            if (answer !== 'include') {
                return IGNORED
            }
        }
        return fromWrite('change-answer', changeLegacyChoice(choice), {})
    }
    catch (error) {
        console.error('memoryActions: changing the answer failed', error)
        return FAILED
    }
}

/** Sets the recall count from the field's text: only a string of digits whose integer is in range is written. */
export function setRecall(text: string): ActionResult {
    const value = /^\d+$/.test(text) ? Number(text) : Number.NaN
    if (!Number.isInteger(value) || value < MIN_RECALL_COUNT || value > MAX_RECALL_COUNT) {
        return { ok: false, key: 'recallInvalid', params: RECALL_INVALID_PARAMS }
    }
    return fromWrite('set-recall', setRecallCount(value), {})
}

/** Removes the stored recall count so the default applies. The only caller that passes `null`. */
export function resetRecall(): ActionResult {
    return fromWrite('set-recall', setRecallCount(null), {})
}

/** Sets one recall size from the field's text: only a string of digits at or above the minimum is written. */
export function setSize(name: RecallSize, text: string): ActionResult {
    const value = /^\d+$/.test(text) ? Number(text) : Number.NaN
    if (!isRecallSize(name, value)) {
        return { ok: false, key: 'recallTooSmall', params: { min: RECALL_SIZES[name].min } }
    }
    return fromWrite('set-recall-size', setRecallSize(name, value), { size: name })
}

/** Removes the stored recall size so the default applies. */
export function resetSize(name: RecallSize): ActionResult {
    return fromWrite('set-recall-size', setRecallSize(name, null), { size: name })
}

/** Which limit a refused forget hit: the entry cap when the readable list already holds `MAX_SUPPRESSIONS`, otherwise the shared container size. */
function forgetCap(owner: UsedMemoryOwner): CapKind {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind !== 'usable') {
        return 'size'
    }
    // The writers cap the readable entries of the whole array, whichever assistant they belong to.
    const held = (owner.kind === 'assistant' ? state.suppressions : state.leftOut).filter((view) => view.readable).length
    return held >= MAX_SUPPRESSIONS ? 'entries' : 'size'
}


/**
 * Tells the memory that recalled item to forget it, never asking: a turn of an assistant's memory is suppressed for that
 * assistant, a turn of the casual owner is left out of every memory, and a note of an assistant is turned off. The casual owner
 * has no notes, so a note under it is refused as a failure.
 */
export function forgetRecalled(owner: UsedMemoryOwner, item: UsedMemoryItem): ActionResult {
    const ctx: RefusalContext = { item: item.k, ...(owner.kind === 'assistant' ? { assistantId: owner.assistantId } : {}) }
    try {
        if (item.k === 'note') {
            return owner.kind === 'assistant'
                ? fromWrite('forget', setNoteDisabled(owner.assistantId, item.id, true), ctx)
                : refused('forget', 'failed', ctx)
        }
        const source = { conversationId: item.c, rawHash: item.h, turnId: item.t }
        const written = owner.kind === 'assistant' ? suppressSource(owner.assistantId, source) : leaveOutChatMessage(source)
        return fromWrite('forget', written, written.ok === false && written.reason === 'limit' ? { ...ctx, cap: forgetCap(owner) } : ctx)
    }
    catch (error) {
        console.error('memoryActions: forgetting a recalled item failed', error)
        return FAILED
    }
}
