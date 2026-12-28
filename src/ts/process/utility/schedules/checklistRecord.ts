import { Sha256 } from '../../../sha256Core'
import { checklistJson, readChecklist, type ChecklistItem } from '../conversations/checklist'
import type { Conversation, Step, Turn } from '../conversations/conversationModel'
import type { ScheduleOnException } from './scheduleRunRule'

/**
 * The outbox record of a checklist a scheduled run changed on the Node runner: the header line it posts, the reader of a
 * listed record and the test of what a conversation can take of it. The list is in the header and there is no body. The record
 * names the list its request carried by one SHA-256 (`basis`), so a list replaces only that list, and the reply it came with
 * (`reply`, the key of the reply's record). The blob names no occurrence (no `id`, `slot` or `slotAt`): a page that does not
 * know the kind never takes it for a reply. Everything here is synchronous, so a check and the use of it see one state.
 */

export const CHECKLIST_KIND = 'checklist'
export const CHECKLIST_NEED = 'checklist'
const BLOB_KIND = 'sched-checklist'
const BASIS_PATTERN = /^[0-9a-f]{64}$/
const TOOL_NAME = 'update_checklist'

export type ChecklistBlob = {
    conversationId: string
    /** The key of the reply's record; its turn in the chat is `<reply>/a`. */
    reply: string
    basis: string
    createdAt: number
    policy: ScheduleOnException
    items: ChecklistItem[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The digest of a list: the text and status of each item, in order. */
export function listBasis(items: readonly ChecklistItem[]): string {
    const read = JSON.stringify(items.map((item) => [item.text, item.status]))
    return new Sha256().update(new TextEncoder().encode(read)).digestHex()
}

/** The header line of the record, its members in a fixed order. */
export function checklistHeader(input: { key: string, restoreGen: number, at: number, blob: ChecklistBlob }): string {
    const { key, restoreGen, at, blob } = input
    const { conversationId, reply, basis, createdAt, policy, items } = blob
    return JSON.stringify({
        v: 1, kind: CHECKLIST_KIND, key, restoreGen, at, needs: [CHECKLIST_NEED], bodyBytes: 0,
        blob: { kind: BLOB_KIND, v: 1, conversationId, reply, basis, createdAt, policy, checklist: checklistJson(items) },
    })
}

/** Whether a listed record is a checklist, readable or not. */
export function isChecklistItem(raw: unknown): boolean {
    return isRecord(raw) && isRecord(raw.header) && raw.header.kind === CHECKLIST_KIND
}

/** A listed record as a checklist that can be read, or null. Only a deliverable one that needs nothing else is read. */
export function readChecklistRecord(raw: unknown): { key: string, blob: ChecklistBlob } | null {
    if (!isRecord(raw) || typeof raw.key !== 'string' || raw.class !== 'deliver' || !isRecord(raw.header)) {
        return null
    }
    const { kind, v, needs, bodyBytes, blob } = raw.header
    if (v !== 1 || kind !== CHECKLIST_KIND || !Array.isArray(needs) || needs.length !== 1 || needs[0] !== CHECKLIST_NEED
        || bodyBytes !== 0 || !isRecord(blob) || blob.kind !== BLOB_KIND || blob.v !== 1) {
        return null
    }
    const { conversationId, reply, basis, createdAt, policy, checklist } = blob
    if (typeof conversationId !== 'string' || conversationId === '' || typeof reply !== 'string' || reply === ''
        || typeof basis !== 'string' || !BASIS_PATTERN.test(basis) || typeof createdAt !== 'number' || !Number.isFinite(createdAt)
        || (policy !== 'deny' && policy !== 'notify' && policy !== 'skip') || !isRecord(checklist)) {
        return null
    }
    const list = readChecklist(checklist)
    if (list.unreadable === true || list.extra !== undefined) {
        return null
    }
    return { key: raw.key, blob: { conversationId, reply, basis, createdAt, policy, items: list.items } }
}

/** The reply turn the list came with, or undefined where `saved` does not hold it. */
export function replyTurnOf(saved: Conversation, blob: ChecklistBlob): Turn | undefined {
    return saved.turns.find((turn) => turn.id === `${blob.reply}/a`)
}

function isListStep(step: unknown, outcome: string): boolean {
    return isRecord(step) && step.name === TOOL_NAME && step.outcome === outcome
}

/** The turn's steps with each refused checklist call read as run; undefined where there is none to change. */
export function tookSteps(turn: Turn): Step[] | undefined {
    if (!Array.isArray(turn.steps) || !turn.steps.some((step) => isListStep(step, 'refused'))) {
        return undefined
    }
    return turn.steps.map((step) => (isListStep(step, 'refused') ? { ...step, outcome: 'ran' } : step))
}

/**
 * What `saved` can take of the list. `taken`: a step of the reply already says it was stored, which holds whatever the chat's
 * list has become since. `fits`: the chat's list is the one the run started from, or already the run's.
 */
export function listState(saved: Conversation, blob: ChecklistBlob): 'no-reply' | 'unreadable' | 'taken' | 'fits' | 'changed' {
    const turn = replyTurnOf(saved, blob)
    if (turn === undefined) {
        return 'no-reply'
    }
    const stored = readChecklist(saved.record.checklist)
    if (stored.unreadable === true) {
        return 'unreadable'
    }
    if (Array.isArray(turn.steps) && turn.steps.some((step) => isListStep(step, 'ran'))) {
        return 'taken'
    }
    const basis = listBasis(stored.items)
    return basis === listBasis(blob.items) || basis === blob.basis ? 'fits' : 'changed'
}
