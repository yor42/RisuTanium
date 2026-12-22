/**
 * The live reader of stored suggestion cards. A pending item is rebuilt against the character it names with the tool's own
 * parse and snapshot steps (today's validators are the only validators), and is `live` only when the rebuilt proposal's
 * fingerprint equals the stored one. The rebuilt frozen proposal is cached by content so a card keeps the object its
 * review record is keyed by; a hit is served only when a fresh rebuild still gives the stored fingerprint. A read never
 * writes. Loaded only by dynamic import.
 */
import type { character } from '../storage/database.svelte'
import type { JsonObject } from '../storage/blockFrame'
import { canonicalJson } from '../storage/store2/format/canonicalJson'
import { DBState, selIdState } from '../stores.svelte'
import { listable, type Slot } from '../process/mcp/appdata/appDataAdmit'
import { getSavedConversation } from '../process/utility/conversations/conversationStore'
import { IRIS_CARDS_KEY, readIrisCardShapes, type PendingIrisItem } from '../process/utility/conversations/irisCards'
import { fpOf } from './irisCardFacts'
import type { IrisAnyProposal } from './irisProposal'
import type { IrisListName } from './irisListKind'

export type IrisCardRead =
    | { kind: 'absent' }
    | { kind: 'unknown' }
    | { kind: 'unusable' }
    | { kind: 'not-resident' }
    | { kind: 'changed' }
    | { kind: 'live', proposal: IrisAnyProposal, item: PendingIrisItem }

/** Where the character a card names stands now. */
export type Holder =
    | { kind: 'gone' }
    | { kind: 'stub', selected: boolean }
    | { kind: 'resident', owner: character, selected: boolean }

const LISTS: Record<string, IrisListName> = {
    'iris-propose-lorebook-edit': 'globalLore',
    'iris-propose-regex-edit': 'customscript',
    'iris-propose-greeting-edit': 'alternateGreetings',
}

/** One live proposal per content key; only `live` results are cached. */
const cache = new Map<string, IrisAnyProposal>()
const keyOfItem = new WeakMap<object, string>()

function plain(value: unknown): unknown {
    return JSON.parse(JSON.stringify(value))
}

/** The stored item `n` of a turn as it sits in the store, or undefined. */
function storedItem(conversationId: string, turnId: string, n: number): object | undefined {
    const turn = getSavedConversation(conversationId)?.turns.find((candidate) => candidate.id === turnId && candidate.role === 'assistant')
    const member: unknown = turn?.[IRIS_CARDS_KEY]
    const items: unknown = typeof member === 'object' && member !== null ? (member as { items?: unknown }).items : undefined
    if (!Array.isArray(items)) {
        return undefined
    }
    return items.find((item): item is object => typeof item === 'object' && item !== null && (item as { n?: unknown }).n === n)
}

/** The canonical JSON of the stored item `n`; the writer compares it so a replaced item is never decided by a stale read. */
export function storedItemJson(conversationId: string, turnId: string, n: number): string | null {
    const item = storedItem(conversationId, turnId, n)
    return item === undefined ? null : canonicalJson(plain(item))
}

function cacheKey(conversationId: string, turnId: string, n: number, item: object): string {
    let key = keyOfItem.get(item)
    if (key === undefined) {
        key = `${conversationId}|${turnId}|${n}|${canonicalJson(plain(item))}`
        keyOfItem.set(item, key)
    }
    return key
}

/** Drops the cached proposals of one item (it was decided), or of every item of a turn, or of a whole conversation. */
export function evictIrisCards(conversationId: string, turnId?: string, n?: number): void {
    const prefix = turnId === undefined ? `${conversationId}|` : n === undefined ? `${conversationId}|${turnId}|` : `${conversationId}|${turnId}|${n}|`
    for (const key of [...cache.keys()]) {
        if (key.startsWith(prefix)) {
            cache.delete(key)
        }
    }
}

/** Drops the entries of conversations that are no longer saved, so a deleted conversation leaves nothing cached. */
function pruneDeleted(): void {
    for (const key of [...cache.keys()]) {
        if (getSavedConversation(key.slice(0, key.indexOf('|'))) === undefined) {
            cache.delete(key)
        }
    }
}

/** Whether a proposal is in the cache; for tests. */
export function irisCardCacheSize(): number {
    return cache.size
}

/** Classifies the character a card names: gone (none, trashed, a twin or a group), a store2 stub, or resident; and whether it is the selected one. */
export function holderOf(chaId: string): Holder {
    const slots: readonly Slot[] = DBState.db.characters ?? []
    const slot = slots.find((candidate) => candidate?.chaId === chaId)
    if (slot === undefined || !listable(slot, slots)) {
        return { kind: 'gone' }
    }
    const open = slots[selIdState.selId]
    const selected = open !== undefined && open !== null && open.type !== 'group' && open.chaId === chaId
    const stub: unknown = (slot as { coldstorage?: unknown }).coldstorage
    if (typeof stub === 'string' && stub !== '') {
        return { kind: 'stub', selected }
    }
    return { kind: 'resident', owner: slot, selected }
}

type Built = { ok: true, proposal: IrisAnyProposal } | { ok: false, reason: 'unusable' | 'changed' }

/** Runs the tool's parse (a refusal is `unusable`) and snapshot (a refusal is `changed`) of the stored arguments against `owner`. */
async function rebuild(item: PendingIrisItem, owner: character): Promise<Built> {
    const args = plain(item.args) as JsonObject
    delete args.id
    if (item.tool === 'iris-propose-character-edit') {
        const { parseProposalArgs, snapshotProposal } = await import('./irisProposal')
        const parsed = parseProposalArgs(args, owner)
        if (!parsed.ok) {
            return { ok: false, reason: 'unusable' }
        }
        const snapshot = snapshotProposal(owner, parsed.parsed)
        return snapshot.ok ? { ok: true, proposal: snapshot.proposal } : { ok: false, reason: 'changed' }
    }
    if (item.tool === 'iris-propose-script-edit') {
        const { parseScriptArgs, snapshotScriptProposal } = await import('./irisScriptProposal')
        const parsed = parseScriptArgs(args, owner)
        if (!parsed.ok) {
            return { ok: false, reason: 'unusable' }
        }
        const snapshot = snapshotScriptProposal(owner, parsed.parsed)
        return snapshot.ok ? { ok: true, proposal: snapshot.proposal } : { ok: false, reason: 'changed' }
    }
    const list = Object.hasOwn(LISTS, item.tool) ? LISTS[item.tool] : undefined
    if (list === undefined) {
        return { ok: false, reason: 'unusable' }
    }
    const { parseListArgs, snapshotListProposal } = await import('./irisListProposal')
    const parsed = parseListArgs(list, args, owner)
    if (!parsed.ok) {
        return { ok: false, reason: 'unusable' }
    }
    const snapshot = snapshotListProposal(owner, parsed.parsed)
    return snapshot.ok ? { ok: true, proposal: snapshot.proposal } : { ok: false, reason: 'changed' }
}

/**
 * The state of the pending item `n` of a stored turn. A card that is not a pending item reads `unknown` (an item this build
 * cannot read) or `absent` (anything else). Only `live` carries a proposal, and that same object is what Apply applies.
 */
export async function readIrisCard(conversationId: string, turnId: string, n: number): Promise<IrisCardRead> {
    pruneDeleted()
    const turn = getSavedConversation(conversationId)?.turns.find((candidate) => candidate.id === turnId && candidate.role === 'assistant')
    const read = turn === undefined ? null : readIrisCardShapes(turn)
    const shape = read !== null && read.kind === 'items' ? read.items.find((candidate) => candidate.n === n) : undefined
    const raw = storedItem(conversationId, turnId, n)
    if (shape === undefined || raw === undefined) {
        return { kind: 'absent' }
    }
    if (shape.kind === 'unknown') {
        return { kind: 'unknown' }
    }
    if (shape.kind !== 'pending') {
        return { kind: 'absent' }
    }
    const item = shape.item
    const holder = holderOf(item.target.id)
    if (holder.kind === 'gone') {
        return { kind: 'unusable' }
    }
    if (holder.kind === 'stub') {
        return { kind: 'not-resident' }
    }
    if (holder.owner.license === 'private') {
        return { kind: 'unusable' }
    }
    const key = cacheKey(conversationId, turnId, n, raw)
    const fresh = await rebuild(item, holder.owner)
    if (fresh.ok === false) {
        cache.delete(key)
        return { kind: fresh.reason }
    }
    if (fpOf(fresh.proposal) !== item.fp) {
        cache.delete(key)
        return { kind: 'changed' }
    }
    // The stored item may have been decided or replaced during the awaits above: a stale read is not served.
    const current = storedItem(conversationId, turnId, n)
    if (current === undefined || cacheKey(conversationId, turnId, n, current) !== key) {
        return { kind: 'absent' }
    }
    const held = cache.get(key)
    if (held !== undefined) {
        return { kind: 'live', proposal: held, item }
    }
    cache.set(key, fresh.proposal)
    return { kind: 'live', proposal: fresh.proposal, item }
}
