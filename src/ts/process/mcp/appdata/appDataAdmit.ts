/**
 * Admission of app-data items in two phases. Phase 1 works on slot metadata alone and never loads anything: it decides
 * which characters are listable (`listableItems`) and which are also in scope (`admitItem`). Phase 2, `loadAdmitted`,
 * loads an admitted item and refuses private characters for every part, chat included; a cold stub carries no licence,
 * so that check can only follow the load. The `AdmittedSource` it returns is branded by a symbol this module does not
 * export, so nothing else can make one and `partText` cannot be handed a raw character.
 */
import type { Chat, Database, character } from '../../../storage/database.svelte'
import { applyCharacterDefaults } from '../../../storage/characterDefaults'
import type { ColdCopyOutcome } from '../../coldCharacterRestore'
import { buildRedactor, type Redactor } from './appDataRedact'

export type Slot = Database['characters'][number]

export type AppDataPart = 'info' | 'greetings' | 'creator_notes' | 'background' | 'lorebook' | 'regex' | 'scripts' | 'chat'

/** The chaIds the run may read. */
export type AppDataScope = ReadonlySet<string>

const LISTED = Symbol('appdata.listed')
const ADMITTED_ITEM = Symbol('appdata.admittedItem')
const ADMITTED_SOURCE = Symbol('appdata.admittedSource')

/** A listable character: shown by name and id, readable only once admitted. */
export interface ListedItem {
    readonly [LISTED]: true
    readonly kind: 'character'
    readonly chaId: string
    /** The raw name, for selecting; output must go through a redactor. */
    readonly name: string
    readonly slot: character
}

/** A listable character inside the run's scope. */
export interface AdmittedItem extends Omit<ListedItem, typeof LISTED> {
    readonly [ADMITTED_ITEM]: true
}

/** A loaded, non-private character (and, for the chat part, its resolved chat) with the redactor of its known values. */
export interface AdmittedSource {
    readonly [ADMITTED_SOURCE]: true
    readonly character: character
    readonly chat: Chat | null
    readonly redact: Redactor
}

function holders(slots: readonly Slot[], chaId: string): number {
    let count = 0
    for (const candidate of slots) {
        if (candidate?.chaId === chaId) {
            count++
        }
    }
    return count
}

/** Phase 1: a character, not trashed, not a group, and the only holder of its chaId. */
export function listable(slot: Slot | null | undefined, slots: readonly Slot[]): slot is character {
    if (!slot || slot.type === 'group' || slot.trashTime || typeof slot.chaId !== 'string' || slot.chaId === '') {
        return false
    }
    return holders(slots, slot.chaId) === 1
}

function listedOf(slot: character): ListedItem {
    return { [LISTED]: true, kind: 'character', chaId: slot.chaId, name: typeof slot.name === 'string' ? slot.name : '', slot }
}

/** Every listable character, in database order, regardless of scope. */
export function listableItems(slots: readonly Slot[]): ListedItem[] {
    const items: ListedItem[] = []
    for (const slot of slots) {
        if (listable(slot, slots)) {
            items.push(listedOf(slot))
        }
    }
    return items
}

/** Phase 1 with scope: the listable item for `slot` when its chaId is in `scope`, else null. */
export function admitItem(slot: Slot | null | undefined, slots: readonly Slot[], scope: AppDataScope): AdmittedItem | null {
    if (!listable(slot, slots) || !scope.has(slot.chaId)) {
        return null
    }
    const { [LISTED]: _listed, ...rest } = listedOf(slot)
    return { ...rest, [ADMITTED_ITEM]: true }
}

export interface LoadOptions {
    /** The database whose configured credentials the redactor hides. */
    db: object
    /** Defaults to `readColdCharacterCopy`, which installs nothing and shows nothing. */
    readCold?: (stub: Slot) => Promise<ColdCopyOutcome>
    /** The chat of the `chat` part in the loaded character; defaults to the page the character shows. */
    chatOf?: (loaded: character) => Chat | null
}

export type LoadResult =
    | { status: 'ok', source: AdmittedSource }
    | { status: 'private' | 'group' | 'not-loaded' | 'no-chat' }

async function readColdCopyOnly(stub: Slot): Promise<ColdCopyOutcome> {
    const { readColdCharacterCopy } = await import('../../coldCharacterRestore')
    return readColdCharacterCopy(stub)
}

function shownChat(loaded: character): Chat | null {
    const chat = Array.isArray(loaded.chats) ? loaded.chats[loaded.chatPage] : undefined
    return chat ?? null
}

/**
 * Phase 2: the loaded copy of an admitted item. A cold stub is read as an independent copy (nothing is installed);
 * a live slot is read in place. A group or private character is refused whatever the part.
 */
export async function loadAdmitted(item: AdmittedItem, part: AppDataPart, options: LoadOptions): Promise<LoadResult> {
    let source: Slot = item.slot
    if (typeof source.coldstorage === 'string' && source.coldstorage !== '') {
        let outcome: ColdCopyOutcome
        try {
            outcome = await (options.readCold ?? readColdCopyOnly)(source)
        } catch {
            return { status: 'not-loaded' }
        }
        if (outcome.status !== 'ok') {
            return { status: 'not-loaded' }
        }
        source = applyCharacterDefaults(outcome.character)
    }
    if (source.type === 'group') {
        return { status: 'group' }
    }
    if (source.license === 'private') {
        return { status: 'private' }
    }
    let chat: Chat | null = null
    if (part === 'chat') {
        chat = (options.chatOf ?? shownChat)(source)
        if (!chat) {
            return { status: 'no-chat' }
        }
    }
    return { status: 'ok', source: { [ADMITTED_SOURCE]: true, character: source, chat, redact: buildRedactor(options.db, source) } }
}
