/**
 * The live reader of stored suggestion cards. A pending item is rebuilt against the character it names with the tool's own
 * parse and snapshot steps (today's validators are the only validators), and is `live` only when the rebuilt proposal's
 * fingerprint equals the stored one. The rebuilt frozen proposal is cached by content so a card keeps the object its
 * review record is keyed by; a hit is served only when a fresh rebuild still gives the stored fingerprint. A card a schedule
 * left as `overtaken` is the one exception: it is read against the values that are there now, so it stays appliable after the
 * newer change was made. A read never writes. Loaded only by dynamic import.
 */
import type { character } from '../storage/database.svelte'
import type { JsonObject } from '../storage/blockFrame'
import { canonicalJson } from '../storage/store2/format/canonicalJson'
import { DBState, selIdState } from '../stores.svelte'
import { listable, type Slot } from '../process/mcp/appdata/appDataAdmit'
import { getSavedConversation } from '../process/utility/conversations/conversationStore'
import { IRIS_CARDS_KEY, IRIS_CREATE_TOOL, IRIS_LIFECYCLE_TOOLS, IRIS_MODULE_TOOLS, IRIS_OWNED_TOOLS, IRIS_PRESET_TOOLS, IRIS_SETTINGS_TOOL, readIrisCardShapes, type PendingIrisItem } from '../process/utility/conversations/irisCards'
import { isHiddenSystemCharacter } from '../hiddenCharacters'
import { fpOf, LIFECYCLE_FP, ownedFpOf } from './irisCardFacts'
import type { IrisOwnedFact, IrisOwnedProposal } from './irisOwnedKind'
import type { IrisAnyProposal } from './irisProposal'
import type { IrisListName } from './irisListKind'
import type { ParsedCreate } from './irisLifecycleProposal'

export type IrisCardRead =
    | { kind: 'absent' }
    | { kind: 'unknown' }
    | { kind: 'unusable' }
    | { kind: 'not-resident' }
    | { kind: 'changed' }
    | { kind: 'live', proposal: IrisAnyProposal, item: PendingIrisItem }
    | { kind: 'live-create', fields: ParsedCreate, item: PendingIrisItem }
    | { kind: 'live-delete', facts: DeleteFacts, selected: boolean, item: PendingIrisItem }
    /** `openable` is false for a module card whose module no selected character attaches; `privateOpen` marks the case that the selected one is private. */
    | { kind: 'live-owned', proposal: IrisOwnedProposal, item: PendingIrisItem, facts: readonly IrisOwnedFact[], openable: boolean, privateOpen?: true }

/** What a delete card shows about the character it would move to the trash, read at each read. */
export type DeleteFacts = { name: string, chats: number, assets: number }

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
/** One live owned proposal per content key, under the same rule. */
const ownedCache = new Map<string, IrisOwnedProposal>()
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
    for (const held of [cache, ownedCache]) {
        for (const key of [...held.keys()]) {
            if (key.startsWith(prefix)) {
                held.delete(key)
            }
        }
    }
}

/** Drops the entries of conversations that are no longer saved, so a deleted conversation leaves nothing cached. */
function pruneDeleted(): void {
    for (const held of [cache, ownedCache]) {
        for (const key of [...held.keys()]) {
            if (getSavedConversation(key.slice(0, key.indexOf('|'))) === undefined) {
                held.delete(key)
            }
        }
    }
}

/** Whether a proposal is in the cache; for tests. */
export function irisCardCacheSize(): number {
    return cache.size + ownedCache.size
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

/** The holder of a character a delete names: a hidden system character counts as gone, a private one does not. */
export function deletableHolderOf(chaId: string): Holder {
    const holder = holderOf(chaId)
    if (holder.kind === 'gone') {
        return holder
    }
    const slot = (DBState.db.characters ?? []).find((candidate) => candidate?.chaId === chaId)
    return isHiddenSystemCharacter(slot) ? { kind: 'gone' } : holder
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
 * The state of a pending lifecycle item (a delete or a new character), dispatched before the target is classified and before
 * the private refusal of the field cards. Nothing is cached: each read parses the stored arguments and reads the character
 * again, so a rename or a new chat made elsewhere shows at the next read.
 */
async function readLifecycleCard(conversationId: string, turnId: string, n: number, item: PendingIrisItem, raw: object): Promise<IrisCardRead> {
    if (item.fp !== LIFECYCLE_FP) {
        return { kind: 'changed' }
    }
    const key = cacheKey(conversationId, turnId, n, raw)
    const args = plain(item.args) as JsonObject
    delete args.id
    const parse = await import('./irisLifecycleProposal')
    let read: IrisCardRead
    if (item.tool === IRIS_CREATE_TOOL) {
        const parsed = parse.parseCreateArgs(args)
        read = parsed.ok ? { kind: 'live-create', fields: parsed.parsed, item } : { kind: 'unusable' }
    } else if (item.target.k !== 'character' || !parse.parseDeleteArgs(args).ok) {
        read = { kind: 'unusable' }
    } else {
        const holder = deletableHolderOf(item.target.id)
        if (holder.kind === 'gone') {
            read = { kind: 'unusable' }
        } else if (holder.kind === 'stub') {
            read = { kind: 'not-resident' }
        } else {
            read = { kind: 'live-delete', facts: await parse.deleteFactsOf(holder.owner), selected: holder.selected, item }
        }
    }
    // The stored item may have been decided or replaced during the awaits above: a stale read is not served.
    const current = storedItem(conversationId, turnId, n)
    if (current === undefined || cacheKey(conversationId, turnId, n, current) !== key) {
        return { kind: 'absent' }
    }
    return read
}

type OwnedBuilt = { ok: true, proposal: IrisOwnedProposal, facts: readonly IrisOwnedFact[] } | { ok: false, reason: 'unusable' | 'changed' | 'stub' }

/**
 * Runs the owned tool's parse (a refusal is `unusable`) and snapshot (a refusal is `changed`, except a persona, module or preset
 * no single entry holds, which is `unusable`, and a module that is a store2 stub, which is `stub`) of the stored arguments
 * against the live settings, persona, module or preset.
 */
async function rebuildOwned(item: PendingIrisItem): Promise<OwnedBuilt> {
    const args = plain(item.args) as JsonObject
    if (IRIS_MODULE_TOOLS.includes(item.tool)) {
        const module = await import('./irisModuleProposal')
        const built = module.rebuildModuleCard(item, args)
        return built.ok === true ? { ok: true, proposal: built.proposal, facts: [] } : { ok: false, reason: built.reason }
    }
    if (IRIS_PRESET_TOOLS.includes(item.tool)) {
        const preset = await import('./irisPresetProposal')
        const built = preset.rebuildPresetCard(item, args)
        return built.ok === true ? { ok: true, proposal: built.proposal, facts: [] } : { ok: false, reason: built.reason }
    }
    if (item.tool === IRIS_SETTINGS_TOOL) {
        if (item.target.k !== 'settings') {
            return { ok: false, reason: 'unusable' }
        }
        const settings = await import('./irisSettingsProposal')
        const parsed = settings.parseSettingsArgs(args)
        if (!parsed.ok) {
            return { ok: false, reason: 'unusable' }
        }
        const snapshot = settings.snapshotSettings(parsed.parsed)
        return snapshot.ok ? { ok: true, proposal: snapshot.proposal, facts: settings.settingsFacts(snapshot.proposal) } : { ok: false, reason: 'changed' }
    }
    if (item.target.k !== 'persona') {
        return { ok: false, reason: 'unusable' }
    }
    const persona = await import('./irisPersonaProposal')
    const parsed = persona.parsePersonaArgs(args)
    if (!parsed.ok) {
        return { ok: false, reason: 'unusable' }
    }
    const snapshot = persona.snapshotPersona(item.target.id, parsed.parsed)
    if (snapshot.ok === true) {
        return { ok: true, proposal: snapshot.proposal, facts: [] }
    }
    return { ok: false, reason: snapshot.gone ? 'unusable' : 'changed' }
}

/**
 * The state of a pending owned item (the settings or one persona), dispatched before the target is classified as a character.
 * The proposal is cached by content so a card keeps the object its row is keyed by; a hit is served only when a fresh rebuild
 * still gives the stored fingerprint. The facts are read again at each read.
 */
async function readOwnedCard(conversationId: string, turnId: string, n: number, item: PendingIrisItem, raw: object): Promise<IrisCardRead> {
    const key = cacheKey(conversationId, turnId, n, raw)
    const fresh = await rebuildOwned(item)
    if (fresh.ok === false) {
        ownedCache.delete(key)
        return fresh.reason === 'stub' ? { kind: 'not-resident' } : { kind: fresh.reason }
    }
    if (ownedFpOf(fresh.proposal) !== item.fp && item.left !== 'overtaken') {
        ownedCache.delete(key)
        return { kind: 'changed' }
    }
    // The stored item may have been decided or replaced during the awaits above: a stale read is not served.
    const current = storedItem(conversationId, turnId, n)
    if (current === undefined || cacheKey(conversationId, turnId, n, current) !== key) {
        return { kind: 'absent' }
    }
    const open = await openStateOf(item)
    const held = ownedCache.get(key)
    if (held !== undefined && ownedFpOf(held) === ownedFpOf(fresh.proposal)) {
        return { kind: 'live-owned', proposal: held, item, facts: fresh.facts, openable: open === 'open', ...(open === 'private' ? { privateOpen: true as const } : {}) }
    }
    ownedCache.set(key, fresh.proposal)
    return { kind: 'live-owned', proposal: fresh.proposal, item, facts: fresh.facts, openable: open === 'open', ...(open === 'private' ? { privateOpen: true as const } : {}) }
}

/** Whether a module card's module is open for a write now (`open` for every other kind of card, which has no such rule). */
async function openStateOf(item: PendingIrisItem): Promise<'open' | 'private' | 'closed'> {
    if (item.target.k !== 'module') {
        return 'open'
    }
    const { moduleHolderOf, moduleOpenState } = await import('./irisModuleProposal')
    const holder = moduleHolderOf(item.target.id)
    return holder.kind === 'resident' ? moduleOpenState(holder.module) : 'closed'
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
    if (IRIS_LIFECYCLE_TOOLS.includes(item.tool)) {
        return await readLifecycleCard(conversationId, turnId, n, item, raw)
    }
    if (IRIS_OWNED_TOOLS.includes(item.tool)) {
        return await readOwnedCard(conversationId, turnId, n, item, raw)
    }
    if (item.target.k !== 'character') {
        return { kind: 'unknown' }
    }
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
    if (fpOf(fresh.proposal) !== item.fp && item.left !== 'overtaken') {
        cache.delete(key)
        return { kind: 'changed' }
    }
    // The stored item may have been decided or replaced during the awaits above: a stale read is not served.
    const current = storedItem(conversationId, turnId, n)
    if (current === undefined || cacheKey(conversationId, turnId, n, current) !== key) {
        return { kind: 'absent' }
    }
    const held = cache.get(key)
    if (held !== undefined && fpOf(held) === fpOf(fresh.proposal)) {
        return { kind: 'live', proposal: held, item }
    }
    cache.set(key, fresh.proposal)
    return { kind: 'live', proposal: fresh.proposal, item }
}
