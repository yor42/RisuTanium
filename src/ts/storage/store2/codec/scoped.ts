import type { JsonObject, JsonValue } from '../../blockFrame'
import type { Database, character, groupChat } from '../../database.svelte'
import { characterCreator, stubDescription, stubTags } from '../../../process/coldCharacter'
import {
    encodeUnit, KEY_ALPHABET, keyOfTail, refOfFrame, tailOfKey, UNIT_TYPE,
    type ChatEntry, type InlayList, type KeyEnv, type ListRef, type Manifest, type Ref, type Shard, type ShardEntry, type UnitType,
} from '../format'
import type { BuildContext, BuiltCommit, KeyMint } from '../commit'
import { ENTRY_MOVED_FIELDS } from './bodies'
import { manifestStateEquals } from './manifest'
import { defineOwn, sameJsonValue } from './normalize'
import { isUnchanged, unitDigest, UnitNotReusedError, UnitSink, type UnitKeyKind } from './reuse'
import {
    characterSteps, checkDatabase, chatKeysOf, chatUnitsOf, coreHeadSteps, emitCharacter, emitCharacterYielding, encodeCharacter, encodeFront, encodeModuleSetYielding, Encoder, entryLiveFieldsOf, finishTree, IDENTITY,
    isSkippableFault, movable, normalizeCharacter, normalizeCharacterFromPlain, normalizeCharacterNarrowed,
    type ChatMemberRead, type EntryLiveFields, type ModuleSet, type NormalizedCharacter,
} from './split'
import { runSteps, type Steps, type StepWaits } from './steps'
import { noteShardDigest, refTuple } from './shard'
import { isColdStub } from './stub'
import {
    CodecError, CodecInputError, isWrittenUnit, SharedChaIdStubError, StubRefusedError, type ChatCarry, type ContentIndex, type EncodedTree,
    type EncodedUnit, type EncodeOptions, type InlayTerm, type ListDerivation, type PreviousEncoding, type PreviousObjects, type ReusableUnit,
    type SkippedItem, type SplitRecorder, type WrittenUnit,
} from './types'
import { MEASURE } from '../../../process/memory/measureFlag'

/**
 * Owner-scoped encode: the pass encodes only what the caller says changed and
 * carries the rest from `previous`. A carried unit costs nothing: it is stored
 * already, it is not in `units`, and it stays in `index.units` so the next pass
 * can carry or reuse it. Everything outside the carried set is encoded every
 * pass (config, order, statics, loadouts, presets, plugins, plugin storage and
 * its buckets, the shards, the manifest); a unit whose bytes did not change is
 * still reused by `UnitSink`, so it writes nothing. Statics is the one fixed-group
 * unit that may be taken from the acknowledged encoding without being read, under
 * the `EncodeOptions.statics` conditions (a known write generation, the same
 * container, a memo formed from a fully tracked read, a timed verify).
 */

type Slot = character | groupChat

export interface EncodeScope {
    /** Encode the modules and the module index; false carries both from `previous`. */
    modules: boolean
    /**
     * The `chaId` of the resident characters to encode (every holder of that id), or `'all'` for every resident
     * non-stub character. A resident character not named is carried from `previous`; a stub is never encoded.
     */
    characters: ReadonlySet<string> | 'all'
    /** Called once after each module and each character that was encoded, so a long pass hands control back between them. */
    yield?: () => Promise<void>
    /**
     * A named character whose data cannot be read as plain JSON is skipped instead of failing the pass: carried from
     * `previous` when that holds it, left out when it does not, and reported in `skipped`. Only the save encoder sets
     * it; an import or an install, which have no earlier copy to fall back on, fail on such a character.
     */
    skipUnsavableCharacters?: boolean
    /**
     * A module, a preset list, a plugin list, a utility workspace, the loadouts list, the statics, the character order,
     * a settings field or a plugin-data key whose data cannot be read as plain JSON is skipped instead of failing the
     * pass: its last saved copy is carried when `previous` holds it, and it is reported in `skippedItems`. A module, a
     * settings field, a plugin-data key, a workspace or a workspace file with no saved copy of its own is left out and
     * reported as never saved; a list or whole-object kind (presets, plugins, loadouts, statics, character order) with
     * nothing in `previous` to carry from fails the pass. Only the save encoder sets it.
     */
    skipUnsavableItems?: boolean
    /**
     * The `chaId`s of resident characters whose only change is the view state (`chatPage`, `lastInteraction`), with
     * `hasBasis` answering whether the acknowledged entry of an entity id is one this page's own encode wrote with an
     * unsplit core. A named id the entry rule accepts is written from its acknowledged entry plus the two live view
     * fields and its body is not read; any other id is encoded in full, as a named character. Never read for `'all'`.
     */
    viewOnly?: { chaIds: ReadonlySet<string>, hasBasis(u: string): boolean }
    /**
     * Named characters whose chats the pass may leave unread (a narrowed read): by `chaId`, which chats must be read.
     * `hasBasis` answers whether the acknowledged entry of an entity id is one this page's own encode wrote. A character
     * is read narrowed only when the encode holds a chat carry memo, the derivation offers inlay terms, the id is
     * unshared and held by the previous encoding, and `hasBasis` holds; any other character is read whole. Never read for `'all'`.
     */
    narrow?: { specs: ReadonlyMap<string, NarrowSpec>, hasBasis(u: string): boolean }
    /** Measurement builds only: the recorder the pass's hooks write into. Set by the save encoder under `MEASURE`, never read back. */
    split?: SplitRecorder
}

/** Which chats of one named character a narrowed read must read: every chat not carried from the acknowledged entry. */
export interface NarrowSpec {
    /** True when `chat` (whose key object is `key`, if any) may differ from what the acknowledged entry holds. */
    mustRead(chat: object, key: object | undefined): boolean
}

/**
 * Throws when a unit a narrowed entry names is missing from the finished tree's index: the carry count and the entry would
 * disagree with what the commit holds. An internal fault, never a property of the user's data.
 */
export function assertNarrowedIdentities(identities: readonly string[], units: ReadonlyMap<string, unknown>): void {
    for (const identity of identities) {
        if (!units.has(identity)) {
            throw new CodecError('assemble', `A narrowed entry names the unit "${identity}", which the finished tree does not hold.`)
        }
    }
}

/** The recorder's clock, or 0 when no recorder is set: a span is only ever taken as the difference of two such reads. */
function readClock(split: SplitRecorder | undefined): number {
    return MEASURE && split !== undefined ? split.now() : 0
}

/** A character a pass could not encode and went on without. */
export interface SkippedCharacter {
    chaId: string
    /** The previous encoding held the character, so its last saved copy is carried; false means it is left out of the tree. */
    saved: boolean
    /** The failure of the read, for the log. */
    cause: unknown
}

/**
 * Whether a failure of `normalizeCharacter` is a fault of the character's data, which a pass may go on without. A
 * stub refusal is a request to load the stub, and an assemble error is an invariant that `splitChat` guarantees: both
 * must reach the caller.
 */
export function isSkippableCharacterFault(error: unknown): boolean {
    return isSkippableFault(error)
}

interface ParentBody {
    type: EncodedUnit['type']
    body: object
}

export function previousEntriesOf(previous: PreviousEncoding | null): Map<string, ShardEntry> {
    const shards = previous?.objects?.shards
    if (shards === undefined) {
        throw new CodecInputError('A carried character needs the previous encoding\'s shards, which it does not hold.')
    }
    const entries = new Map<string, ShardEntry>()
    for (const shard of shards) {
        for (const entry of shard.entries) {
            entries.set(entry.u, entry)
        }
    }
    return entries
}

/** The module index and its Ref as the previous encoding holds them. */
function carriedModuleSet(previous: PreviousEncoding | null): ModuleSet {
    const body = previous?.objects?.moduleIndex
    const unit = previous?.units.get(IDENTITY.moduleIndex)
    if (body === undefined || unit === undefined) {
        throw new CodecInputError('The modules are carried from the previous encoding, which does not hold a module index.')
    }
    return { body, ref: [unit.ref[0], unit.ref[1], unit.ref[2]], buckets: previous.objects?.manifest?.fixed.moduleBuckets ?? null }
}

/** The fields of a slot that `overlayStub` reads, as `overlayLeavesEntry` reads them. */
export interface OverlaidFields {
    name?: unknown
    creatorNotes?: unknown
    image?: unknown
    lastInteraction?: unknown
    trashTime?: unknown
    type?: unknown
    characters?: unknown
    tags?: unknown
    creator?: unknown
    additionalData?: { creator?: unknown } | null
}

/**
 * What `stubDescription` gave an entry's slot notes. The description is a pure function of the notes string, so the
 * memo is keyed by the entry only to bound its lifetime and holds the notes it was made from: a different value
 * computes again. The comparison with the entry's own `creatorNotes` is never memoised.
 */
const stubDescriptions = new WeakMap<ShardEntry, { notes: string, description: string }>()

function descriptionOf(entry: ShardEntry, notes: unknown): string {
    if (typeof notes !== 'string') {
        return stubDescription(notes)
    }
    const memo = stubDescriptions.get(entry)
    if (memo !== undefined && Object.is(memo.notes, notes)) {
        return memo.description
    }
    const description = stubDescription(notes)
    stubDescriptions.set(entry, { notes, description })
    return description
}

/** The strings of `live` in order (holes and non-strings dropped, as `stubTags` and a group's member filter do) are exactly `held`. */
function sameStringList(live: unknown, held: unknown): boolean {
    if (!Array.isArray(held)) {
        return false
    }
    let next = 0
    if (Array.isArray(live)) {
        for (let index = 0; index < live.length; index++) {
            const item: unknown = live[index]
            if (typeof item === 'string') {
                if (next >= held.length || !Object.is(item, held[next])) {
                    return false
                }
                next++
            }
        }
    }
    return next === held.length
}

/**
 * Whether `overlayStub(before, slot)` equals `before` under `sameJsonValue`, read in place. The overlay leaves the
 * fields it does not touch as the same references, so only its own fields can differ. An overlaid key that `before`
 * lacks adds a key (different), and a key the overlay deletes that `before` holds removes one (different).
 * INVARIANT: this inlines the fields `overlayStub` reads, and `overlayStub` and the idle net's `netScan` both decide
 * through it. A field added to the overlay must be added here, or a change to it would read as clean; the `netScan`
 * drift test perturbs every key of `stubFromEntry`.
 */
export function overlayLeavesEntry(slot: OverlaidFields, before: ShardEntry): boolean {
    const held = (key: keyof ShardEntry): boolean => Object.hasOwn(before, key)
    const name = slot.name
    if (typeof name === 'string' ? !(held('name') && Object.is(name, before.name)) : !held('name')) {
        return false
    }
    if (!(held('creatorNotes') && Object.is(descriptionOf(before, slot.creatorNotes), before.creatorNotes))) {
        return false
    }
    const image = slot.image
    if (typeof image === 'string' ? !(held('image') && Object.is(image, before.image)) : held('image')) {
        return false
    }
    const lastInteraction = slot.lastInteraction
    if (typeof lastInteraction === 'number' ? !(held('lastInteraction') && Object.is(lastInteraction, before.lastInteraction)) : held('lastInteraction')) {
        return false
    }
    const trashTime = slot.trashTime
    if (typeof trashTime === 'number' ? !(held('trashTime') && Object.is(trashTime, before.trashTime)) : held('trashTime')) {
        return false
    }
    if (slot.type === 'group') {
        return held('characters') && sameStringList(slot.characters, before.characters)
    }
    if (!(held('tags') && sameStringList(slot.tags, before.tags))) {
        return false
    }
    const edited = slot.additionalData?.creator
    let creator = ''
    if (typeof edited === 'string' && edited.length > 0) {
        creator = edited
    } else if (typeof slot.creator === 'string') {
        creator = slot.creator
    }
    return held('creator') && Object.is(creator, before.creator)
}

/**
 * A stub's shard entry: the previous entry with the fields a stub may change
 * since then. The stub's own `chatPage` and `firstMsgIndex` are placeholders
 * and its chats are a pointer, so the previous entry's values stay; no body of
 * the stub is encoded. An overlay that changes nothing returns `before` itself, so
 * a shard of unchanged stubs keeps its entry objects and `finishTree` can take the
 * shard's previous unit.
 *
 * INVARIANT: `overlayLeavesEntry` decides whether the overlay changes anything and the idle net's `netScan`
 * (saveEncoder.ts) decides through it as well. A field added, removed or normalised differently here must change
 * `overlayLeavesEntry` alike, or a change to that field reads as clean.
 */
export function overlayStub(before: ShardEntry, slot: Slot): ShardEntry {
    if (overlayLeavesEntry(slot, before)) {
        return before
    }
    const entry: ShardEntry = { ...before }
    entry.name = typeof slot.name === 'string' ? slot.name : before.name
    entry.creatorNotes = stubDescription(slot.creatorNotes)
    if (typeof slot.image === 'string') {
        entry.image = slot.image
    } else {
        delete entry.image
    }
    if (typeof slot.lastInteraction === 'number') {
        entry.lastInteraction = slot.lastInteraction
    } else {
        delete entry.lastInteraction
    }
    if (typeof slot.trashTime === 'number') {
        entry.trashTime = slot.trashTime
    } else {
        delete entry.trashTime
    }
    if (slot.type === 'group') {
        entry.characters = Array.isArray(slot.characters) ? slot.characters.filter((member): member is string => typeof member === 'string') : []
    } else {
        entry.tags = stubTags(slot)
        entry.creator = characterCreator(slot)
    }
    return entry
}

function carriedEntry(slot: Slot, chaId: string, encoder: Encoder, previousEntries: () => Map<string, ShardEntry>): ShardEntry {
    const stub = isColdStub(slot)
    let u: string
    try {
        u = encoder.carriedU(chaId)
    } catch (error) {
        // A stub the previous encoding does not hold has no body to fall back on: refuse, never invent one.
        if (stub && error instanceof CodecInputError) {
            throw new StubRefusedError('character', chaId, null)
        }
        throw error
    }
    const before = previousEntries().get(u)
    if (before === undefined) {
        if (stub) {
            throw new StubRefusedError('character', chaId, null)
        }
        throw new CodecInputError(`The character ${chaId} is carried from the previous encoding, whose shards do not hold it.`)
    }
    // A stub names its units by `u`. One that names another entity's units, a legacy file or a `u` this encoding no
    // longer holds under this id would be saved over an entry it does not stand for.
    if (stub && (slot as { coldstorage?: unknown }).coldstorage !== u) {
        throw new StubRefusedError('character', chaId, null)
    }
    return stub ? overlayStub(before, slot) : before
}

/** Whether a character core body names an absent field or holds a moved field in `f`: the entry cannot describe the character alone. */
export function coreBodyIsSplit(body: { f?: object, a?: readonly unknown[] }): boolean {
    return (body.a?.length ?? 0) > 0 || Object.keys(body.f ?? {}).some(name => (ENTRY_MOVED_FIELDS as readonly string[]).includes(name))
}

/** The slot fields `viewEntryOf` reads: those `overlayLeavesEntry` reads, the view state and `firstMsgIndex`, and `toJSON`. */
interface ViewFields extends OverlaidFields {
    toJSON?: unknown
    chatPage?: unknown
    firstMsgIndex?: unknown
}

/**
 * The shard entry a full encode of `slot` would write when the slot differs from the acknowledged entry `before` (an
 * entry this page's own encode wrote with an unsplit core) only in `chatPage` and `lastInteraction`; null when it may
 * differ in anything else. It reads the slot's top-level fields and what `overlayLeavesEntry` reads, never the chats,
 * lorebook or scripts, and never throws: a fault of a read is a miss, and the full encode then reads and reports it.
 *
 * The result has the own keys of `characterSteps`' entry: `before`'s, plus `lastInteraction` when `before` lacks it and
 * the live value is a finite number; `chatPage` and `lastInteraction` are never -0 and no key holds `undefined`. `before`
 * itself is returned when nothing differs, so the shard keeps its entry object.
 */
export function viewEntryOf(slot: Slot, before: ShardEntry): ShardEntry | null {
    try {
        const live = slot as ViewFields
        if (typeof live.toJSON === 'function') {
            return null
        }
        const liveInteraction = live.lastInteraction
        let interaction: number | undefined
        if (typeof liveInteraction === 'number') {
            if (!Number.isFinite(liveInteraction)) {
                return null
            }
            interaction = liveInteraction === 0 ? 0 : liveInteraction
        } else if (liveInteraction !== undefined || Object.hasOwn(before, 'lastInteraction')) {
            return null
        }
        const notes = live.creatorNotes
        const trashTime = live.trashTime
        if ((notes !== undefined && typeof notes !== 'string') || (trashTime !== undefined && typeof trashTime !== 'number')) {
            return null
        }
        const fields: OverlaidFields = {
            name: live.name, creatorNotes: notes, image: live.image, lastInteraction: before.lastInteraction, trashTime,
            type: live.type, characters: live.characters, tags: live.tags, creator: live.creator, additionalData: live.additionalData,
        }
        if (!overlayLeavesEntry(fields, before)) {
            return null
        }
        const chatPage = live.chatPage
        const firstMsgIndex = live.firstMsgIndex
        if (typeof chatPage !== 'number' || !movable('chatPage', chatPage) || typeof firstMsgIndex !== 'number' || !movable('firstMsgIndex', firstMsgIndex)
            || !Object.is(firstMsgIndex === 0 ? 0 : firstMsgIndex, before.firstMsgIndex)) {
            return null
        }
        const page = chatPage === 0 ? 0 : chatPage
        if (Object.is(page, before.chatPage) && (interaction === undefined || Object.is(interaction, before.lastInteraction))) {
            return before
        }
        const entry: ShardEntry = { ...before }
        entry.chatPage = page
        if (interaction !== undefined) {
            entry.lastInteraction = interaction
        }
        return entry
    } catch {
        return null
    }
}

type Owner = { kind: 'character', u: string } | { kind: 'modules' } | null

/** The entity id of an identity, `u` being 26 digits. */
const ENTITY_ID_LENGTH = 26

/** What owns a previous unit, by its identity; null for a unit every pass encodes again. */
function ownerOf(identity: string): Owner {
    if (identity.startsWith(IDENTITY.char) || identity.startsWith(IDENTITY.chat)) {
        // `char:` and `chat:` have the same length.
        const start = IDENTITY.char.length
        const end = start + ENTITY_ID_LENGTH
        return identity[end] === ':' ? { kind: 'character', u: identity.slice(start, end) } : null
    }
    if (identity.startsWith(IDENTITY.alChar) || identity.startsWith(IDENTITY.ilChar)) {
        const start = IDENTITY.alChar.length
        return identity.length === start + ENTITY_ID_LENGTH ? { kind: 'character', u: identity.slice(start) } : null
    }
    if (identity === IDENTITY.moduleIndex || identity.startsWith('moduleIndex:') || identity.startsWith(IDENTITY.module)
        || identity.startsWith(IDENTITY.alModule) || identity.startsWith(IDENTITY.ilModule)) {
        return { kind: 'modules' }
    }
    return null
}

/** The previous units this pass kept: those of a carried character and, when the modules are carried, the modules'. */
function carriedUnits(previous: PreviousEncoding | null, carriedOwners: ReadonlySet<string> | ReadonlyMap<string, string>, modulesCarried: boolean): Map<string, ReusableUnit> {
    const carried = new Map<string, ReusableUnit>()
    if (previous === null) {
        return carried
    }
    for (const [identity, unit] of previous.units) {
        const owner = ownerOf(identity)
        if (owner === null) {
            continue
        }
        if (owner.kind === 'character' ? carriedOwners.has(owner.u) : modulesCarried) {
            carried.set(identity, unit)
        }
    }
    return carried
}

/**
 * The `chaId`s held by more than one character of `db`, or by more than one handle of the previous encoding. The
 * entity id of a repeated id is matched by occurrence, which a deletion or a reorder of the holders shifts.
 */
function ambiguousChaIds(characters: readonly Slot[], previous: PreviousEncoding | null): Set<string> {
    const ambiguous = new Set<string>()
    const seen = new Set<string>()
    for (const slot of characters) {
        const chaId = String((slot as { chaId?: unknown } | null)?.chaId ?? '')
        if (seen.has(chaId)) {
            ambiguous.add(chaId)
        }
        seen.add(chaId)
    }
    if (previous !== null) {
        for (const handle of previous.entities.keys()) {
            const split = handle.lastIndexOf('#')
            if (split >= 0 && handle.slice(split + 1) !== '0') {
                ambiguous.add(handle.slice(0, split))
            }
        }
    }
    return ambiguous
}

interface ScopedParts {
    tree: EncodedTree
    parents: ReadonlyMap<string, ParentBody>
    /** The named characters the pass went on without. */
    skipped: SkippedCharacter[]
    /** The `chaId` of every character the pass encoded. */
    encoded: string[]
    /** The `String(chaId)` of every slot of the pass's one copy of the list: stubs, carried and skipped slots included. */
    listed: string[]
    /** The characters carried from the previous encoding, by entity id, with the display name taken when they were carried. */
    owners: ReadonlyMap<string, string>
    /** The names (else ids) of the module stubs carried from the previous encoding. */
    modules: readonly string[]
    /** The modules, preset lists, plugin lists, workspaces, loadouts, statics, character order, settings fields and plugin-data keys the pass went on without. */
    skippedItems: readonly SkippedItem[]
    /** The `chaId` of every character written from its acknowledged entry plus the live view fields (`viewEntryOf`); never in `encoded`. */
    viewed: string[]
    /** The entity ids of the characters this pass wrote whose core body is unsplit, plus those it wrote from the view entry: what a later view pass may rebuild from. */
    basis: Set<string>
    /** The entity ids of the non-stub characters this pass carried unchanged: a basis they held stays valid. */
    kept: string[]
    /** The entry each encoded character was emitted as, by entity id, with the keys of the placeholder mint; a carried, viewed or skipped character has none. */
    emitted: ReadonlyMap<string, ShardEntry>
}

/** An encoder that notes, per identity, whether a character core body it was given is split (`coreBodyIsSplit`). */
class BasisEncoder extends Encoder {
    private readonly cores = new Map<string, boolean>()

    override put(identity: string, type: UnitType, body: object, kind: UnitKeyKind = 'unit'): EncodedUnit {
        if (type === UNIT_TYPE.characterCore) {
            this.cores.set(identity, coreBodyIsSplit(body as { f?: object, a?: readonly unknown[] }))
        }
        return super.put(identity, type, body, kind)
    }

    /** Whether the core unit of the entity `u` was put with an unsplit body; the note is consumed. */
    takeUnsplitCore(u: string): boolean {
        const identity = `${IDENTITY.char}${u}:core`
        const split = this.cores.get(identity)
        this.cores.delete(identity)
        return split === false
    }
}

/** A carried entry's display name, captured at the carry site so naming it later never reads the previous encoding. */
function nameOfEntry(entry: ShardEntry): string {
    return entry.name !== '' ? entry.name : entry.u
}

/**
 * The view entry of a non-stub slot whose id is unshared, or null for any doubt: the previous encoding holds no
 * entity for it or no basis, the acknowledged entry is another character's or missing, or `viewEntryOf` declines. It
 * claims nothing in the encoder and never throws.
 */
function viewEntryFor(
    slot: Slot, chaId: string, previous: PreviousEncoding | null, viewOnly: NonNullable<EncodeScope['viewOnly']>, entriesOfPrevious: () => Map<string, ShardEntry>,
): ShardEntry | null {
    try {
        const u = previous?.entities.get(`${chaId}#0`)
        if (u === undefined || !viewOnly.hasBasis(u)) {
            return null
        }
        const before = entriesOfPrevious().get(u)
        return before === undefined || before.chaId !== chaId ? null : viewEntryOf(slot, before)
    } catch {
        return null
    }
}

/** `normalized` with the key object of each live chat, taken in the read's own stretch; unchanged without a carry memo. */
function withChatKeys(normalized: NormalizedCharacter, slot: Slot, carry: ChatCarry | undefined): NormalizedCharacter {
    return carry === undefined ? normalized : { ...normalized, chatKeys: chatKeysOf(slot, normalized.chatObjects.length, carry) }
}

/**
 * The narrowed read of a named character, or null for any doubt (the caller reads the whole character): no previous
 * entry or basis for its entity, no inlay terms, or whatever `normalizeCharacterNarrowed` declines.
 */
function narrowedRead(
    slot: Slot, position: number, chaId: string, spec: NarrowSpec, hasBasis: (u: string) => boolean, carry: ChatCarry, previous: PreviousEncoding,
    entriesOfPrevious: () => Map<string, ShardEntry>, lists: ListDerivation,
): NormalizedCharacter | null {
    try {
        if (lists.characterInlayTerm === undefined || lists.characterInlaysOfTerms === undefined) {
            return null
        }
        const u = previous.entities.get(`${chaId}#0`)
        if (u === undefined || !hasBasis(u)) {
            return null
        }
        const before = entriesOfPrevious().get(u)
        if (before === undefined || before.chaId !== chaId) {
            return null
        }
        return normalizeCharacterNarrowed(slot, position, { before, previous, carry, mustRead: (chat, key) => spec.mustRead(chat, key) })
    } catch {
        return null
    }
}

async function encodeScopedParts(db: Database, options: EncodeOptions, scope: EncodeScope): Promise<ScopedParts> {
    checkDatabase(db, options)
    const previous = options.previous ?? null
    const split = MEASURE ? scope.split : undefined
    const carry = options.chatCarry
    const sinkStarted = readClock(split)
    const encoder = new BasisEncoder(options, previous, split, scope.skipUnsavableItems === true)
    if (MEASURE && split !== undefined) {
        split.addMs('splitSinkMs', split.now() - sinkStarted)
    }
    const listStarted = readClock(split)
    // One consistent character list per pass: `db.characters` is read here, before any await, and never again. The
    // module encode below yields, so this copy (and the shared-id scan over it) must precede it: `scopeOf` named its
    // characters from the list as it stood when this pass began, and a character added during any yield is not among
    // them, so it would meet `carriedEntry` and fail the save. It reaches the next pass through the new-character rule.
    // A list edit during a yield (splice, reassign, unshift) likewise reaches the next pass, so the committed tree holds
    // exactly this list. Each slot is read in one synchronous stretch (the plain read plus the live entry fields); an
    // edit after that read is the next pass's. `finishTree` takes its characters from `entries` and `configFields` leaves the field out.
    const characters: readonly Slot[] = [...db.characters]
    const ambiguous = ambiguousChaIds(characters, previous)
    if (MEASURE && split !== undefined) {
        split.addMs('splitListMs', split.now() - listStarted)
        split.splitAmbiguous(ambiguous)
        split.section = 'front'
    }
    const frontStarted = readClock(split)
    const front = encodeFront(db, encoder)
    if (MEASURE && split !== undefined) {
        split.addMs('splitFrontMs', split.now() - frontStarted)
        split.section = 'modules'
    }
    let moduleSet: ModuleSet
    if (scope.modules) {
        moduleSet = await encodeModuleSetYielding(db, encoder, scope.yield)
    } else {
        const carriedModulesStarted = readClock(split)
        moduleSet = carriedModuleSet(previous)
        if (MEASURE && split !== undefined) {
            split.addMs('splitModulesMs', split.now() - carriedModulesStarted)
        }
    }
    if (MEASURE && split !== undefined) {
        split.section = 'characters'
    }

    let previousEntries: Map<string, ShardEntry> | null = null
    const entriesOfPrevious = (): Map<string, ShardEntry> => {
        if (previousEntries === null) {
            const builtStarted = readClock(split)
            previousEntries = previousEntriesOf(previous)
            if (MEASURE && split !== undefined) {
                split.addMs('splitPreviousEntriesMs', split.now() - builtStarted)
            }
        }
        return previousEntries
    }
    const entries: ShardEntry[] = []
    const carriedOwners = new Map<string, string>()
    const skipped: SkippedCharacter[] = []
    const encoded: string[] = []
    const listed: string[] = []
    const viewOnly = scope.viewOnly
    const viewed: string[] = []
    const basis = new Set<string>()
    const kept: string[] = []
    const emittedEntries = new Map<string, ShardEntry>()
    for (let position = 0; position < characters.length; position++) {
        const slot = characters[position]
        if (typeof slot !== 'object' || slot === null) {
            throw new CodecInputError(`characters[${position}] is not an object.`)
        }
        const chaId = String((slot as { chaId?: unknown }).chaId ?? '')
        listed.push(chaId)
        const stub = isColdStub(slot)
        if (stub && ambiguous.has(chaId)) {
            throw new SharedChaIdStubError(chaId)
        }
        const viewing = !stub && viewOnly !== undefined && viewOnly.chaIds.has(chaId)
        if (viewOnly !== undefined && viewing && !ambiguous.has(chaId)) {
            // A view hit claims nothing until it is accepted, and no await separates the read of the slot from the push.
            const viewEntry = viewEntryFor(slot, chaId, previous, viewOnly, entriesOfPrevious)
            if (viewEntry !== null) {
                const u = encoder.carriedU(chaId)
                if (u !== viewEntry.u) {
                    throw new CodecInputError(`The character ${chaId} is carried from the previous encoding under another entity id.`)
                }
                carriedOwners.set(u, nameOfEntry(viewEntry))
                entries.push(viewEntry)
                viewed.push(chaId)
                basis.add(u)
                continue
            }
        }
        // A shared id is never carried: which previous entry belongs to which holder cannot be told from the id.
        const named = !stub && (scope.characters === 'all' || scope.characters.has(chaId) || ambiguous.has(chaId) || viewing)
        if (named) {
            options.ensureDigests?.(chaId)
            const normalizeStarted = readClock(split)
            let normalized: NormalizedCharacter | null = null
            const narrowSpec = scope.narrow?.specs.get(chaId)
            if (narrowSpec !== undefined && scope.narrow !== undefined && !ambiguous.has(chaId) && carry !== undefined && previous !== null) {
                normalized = narrowedRead(slot, position, chaId, narrowSpec, scope.narrow.hasBasis, carry, previous, entriesOfPrevious, options.lists)
                if (MEASURE && split !== undefined) {
                    const carriedCount = normalized?.carried?.size ?? 0
                    split.splitNarrow?.(chaId, normalized !== null, carriedCount, normalized === null ? 0 : normalized.chatObjects.length - carriedCount)
                }
            }
            if (normalized === null && scope.skipUnsavableCharacters === true && !ambiguous.has(chaId)) {
                // Only the read of the live character is guarded: it fails before the encoder has claimed anything, so
                // a skip leaves the encoder as if the character had not been named. A shared id is never skipped.
                try {
                    normalized = withChatKeys(normalizeCharacter(slot, position), slot, carry)
                } catch (error) {
                    if (!isSkippableCharacterFault(error)) {
                        throw error
                    }
                    const saved = encoder.holdsCharacter(chaId)
                    skipped.push({ chaId, saved, cause: error })
                    if (saved) {
                        const entry = carriedEntry(slot, chaId, encoder, entriesOfPrevious)
                        carriedOwners.set(entry.u, nameOfEntry(entry))
                        entries.push(entry)
                    }
                    if (MEASURE && split !== undefined) {
                        split.splitCharacter(chaId, split.now() - normalizeStarted, 0, true)
                    }
                    await scope.yield?.()
                    continue
                }
            }
            if (normalized === null) {
                // The shared-id and skip-off branch: a fault of the read fails the pass, as `encodeCharacter` did.
                normalized = withChatKeys(normalizeCharacter(slot, position), slot, carry)
            }
            const emitStarted = readClock(split)
            // The live entry fields are taken in the same synchronous stretch as the read, before any yield: the emit
            // below reads the slot no more, so an edit during a yield is the next pass's and cannot tear the entry from
            // its units. No try/catch encloses the yields or the emit, so a cut tick or a faulted emit fails the pass.
            const live = entryLiveFieldsOf(slot)
            const waits: StepWaits | undefined = MEASURE && split !== undefined && scope.yield !== undefined ? { ms: 0 } : undefined
            if (waits !== undefined) {
                const waitStartedAt = performance.now()
                try {
                    await scope.yield?.()
                } finally {
                    waits.ms += performance.now() - waitStartedAt
                }
            } else {
                await scope.yield?.()
            }
            const emitted = await emitCharacterYielding(normalized, encoder, live, scope.yield, waits)
            entries.push(emitted)
            emittedEntries.set(emitted.u, emitted)
            if (encoder.takeUnsplitCore(emitted.u)) {
                basis.add(emitted.u)
            }
            encoded.push(chaId)
            if (MEASURE && split !== undefined) {
                // Emit CPU: the waits in the yields are left out.
                split.splitCharacter(chaId, emitStarted - normalizeStarted, split.now() - emitStarted - (waits?.ms ?? 0), false)
            }
            await scope.yield?.()
        } else {
            const carriedStarted = readClock(split)
            const entry = carriedEntry(slot, chaId, encoder, entriesOfPrevious)
            carriedOwners.set(entry.u, nameOfEntry(entry))
            entries.push(entry)
            if (!stub) {
                kept.push(entry.u)
            }
            if (MEASURE && split !== undefined) {
                split.addMs('splitCarriedMs', split.now() - carriedStarted)
            }
        }
    }
    const carriedUnitsStarted = readClock(split)
    const carried = carriedUnits(previous, carriedOwners, !scope.modules)
    const finishStarted = readClock(split)
    if (MEASURE && split !== undefined) {
        split.addMs('splitCarriedUnitsMs', finishStarted - carriedUnitsStarted)
    }
    const tree = finishTree(db, encoder, front, moduleSet, entries, carried)
    assertNarrowedIdentities(encoder.narrowedIdentities, tree.index.units)
    if (MEASURE && split !== undefined) {
        split.addMs('splitFinishTreeMs', split.now() - finishStarted)
    }
    return {
        tree, parents: encoder.parents, skipped, encoded, listed, owners: carriedOwners, modules: encoder.carriedModuleNames, skippedItems: encoder.skippedItems,
        viewed, basis, kept, emitted: emittedEntries,
    }
}

/**
 * Encodes `db` for the pass `scope` describes. With every character named and
 * the modules flagged the result is `encodeDatabase`'s, key for key. Keys come
 * from `options.keys` when given.
 */
export async function encodeScoped(db: Database, options: EncodeOptions, scope: EncodeScope): Promise<EncodedTree> {
    return (await encodeScopedParts(db, options, scope)).tree
}

// ---- mint bridge ----

/** Leading digits of every placeholder key; a real key is random, so none of its Refs begins with these. */
const PLACEHOLDER_LEAD = 'vvvvvvvvvv'
const PLACEHOLDER_COUNTER_DIGITS = 16

/** Mints keys of the right shape that name nothing real: the first encode of a plan runs under them. */
function placeholderMint(): KeyMint {
    let counter = 0
    const digits = (): string => {
        counter++
        let rest = counter
        let out = ''
        for (let i = 0; i < PLACEHOLDER_COUNTER_DIGITS; i++) {
            out = KEY_ALPHABET[rest % KEY_ALPHABET.length] + out
            rest = Math.floor(rest / KEY_ALPHABET.length)
        }
        return PLACEHOLDER_LEAD + out
    }
    return {
        shard: () => keyOfTail(`s-${digits()}`),
        unit: () => keyOfTail(`u-${digits()}`),
        manifest: () => keyOfTail(`m-${digits()}`),
    }
}

function isRefShape(value: JsonValue[]): value is [string, number, number, ...JsonValue[]] {
    return (value.length === 3 || value.length === 4)
        && typeof value[0] === 'string' && typeof value[1] === 'number' && typeof value[2] === 'number'
}

function rewriteValue(value: JsonValue, finalRefs: ReadonlyMap<string, Ref>): JsonValue {
    if (Array.isArray(value)) {
        const target = isRefShape(value) ? finalRefs.get(value[0]) : undefined
        if (target !== undefined) {
            return [target[0], target[1], target[2], ...value.slice(3).map(item => rewriteValue(item, finalRefs))]
        }
        return value.map(item => rewriteValue(item, finalRefs))
    }
    if (typeof value === 'object' && value !== null) {
        const copy: JsonObject = {}
        for (const key of Object.keys(value)) {
            defineOwn(copy, key, rewriteValue(value[key], finalRefs))
        }
        return copy
    }
    return value
}

/**
 * A copy of the parent body with every Ref to a placeholder unit replaced by the
 * unit's final Ref. Parent bodies and the logical module index are walked. Besides Refs they hold user
 * strings (names, descriptions, tags) and fields carried from earlier bodies;
 * those are scalars or arrays of strings, and a rewrite needs an array that
 * starts with a placeholder tail and continues with two numbers, which neither
 * can be.
 */
function rewriteRefs<T extends object>(body: T, finalRefs: ReadonlyMap<string, Ref>): T {
    // The parent bodies are format objects of JSON values; the walk returns the same shape.
    return rewriteValue(body as unknown as JsonValue, finalRefs) as unknown as T
}

/**
 * The tree under real keys: every unit the plan would write gets a key of `mint`,
 * in the order a single encode under that mint would draw them. A unit whose
 * bytes do not hold a Ref (a leaf) keeps its bytes. A parent is rewritten, and
 * framed again, over the final Refs of its children; children precede their
 * parents in `units`, so one in-order pass has every Ref it needs.
 */
function rekey(tree: EncodedTree, parents: ReadonlyMap<string, ParentBody>, context: BuildContext): EncodedTree {
    const { mint } = context
    const finalRefs = new Map<string, Ref>()
    const rewritten = new Map<string, object>()
    const units: EncodedUnit[] = []
    for (const unit of tree.units) {
        if (unit.reused === true) {
            units.push(unit)
            continue
        }
        const key = unit.type === UNIT_TYPE.shard ? mint.shard() : unit.type === UNIT_TYPE.manifest ? mint.manifest() : mint.unit()
        const parent = parents.get(unit.identity)
        let bytes = unit.bytes
        let digest = unit.digest
        if (parent !== undefined) {
            let body = rewriteRefs(parent.body, finalRefs)
            if (unit.type === UNIT_TYPE.manifest) {
                // The attempt's own seq and clock reading, not the plan-time ones.
                body = { ...(body as Manifest), seq: context.seq, createdAt: context.now }
                if (context.legacyKeep !== undefined) {
                    // The keep of the base this attempt replaces, not the one the plan carried.
                    const manifest = body as Manifest
                    body = { ...manifest, fixed: { ...manifest.fixed, legacyKeep: context.legacyKeep } }
                }
            }
            rewritten.set(unit.identity, body)
            bytes = encodeUnit(parent.type, body)
            digest = unitDigest(bytes)
            if (unit.type === UNIT_TYPE.shard) {
                // The rewritten body is what the next pass sees as the previous shard; its digest is the one just taken.
                noteShardDigest(body as Shard, digest)
            }
        }
        const next: WrittenUnit = { ...unit, key, bytes, digest, ref: refOfFrame(key, bytes) }
        finalRefs.set(tailOfKey(unit.key), next.ref)
        units.push(next)
    }

    const rewrittenOr = <T extends object>(identity: string, fallback: T): T => {
        const body = rewritten.get(identity)
        return body === undefined ? fallback : body as T
    }
    const indexUnits = new Map(tree.index.units)
    for (const unit of units) {
        if (unit.reused === false) {
            indexUnits.set(unit.identity, { key: unit.key, type: unit.type, ref: unit.ref, digest: unit.digest })
        }
    }
    const before = tree.index.objects
    const manifest = rewrittenOr('manifest', tree.manifest)
    const shards = (before?.shards ?? []).map((shard: Shard, index) => rewrittenOr(`shard:${index}`, shard))
    const moduleIndex = before?.moduleIndex === undefined ? undefined : rewriteRefs(before.moduleIndex, finalRefs)
    const objects: PreviousObjects = { manifest, shards }
    if (moduleIndex !== undefined) {
        objects.moduleIndex = moduleIndex
    }
    if (before?.config !== undefined) {
        objects.config = before.config
    }
    // The leaf bodies hold no Ref, so the rekey leaves them as the plan made them.
    if (before?.statics !== undefined) {
        objects.statics = before.statics
    }
    if (before?.order !== undefined) {
        objects.order = before.order
    }
    if (before?.loadouts !== undefined) {
        objects.loadouts = before.loadouts
    }
    if (before?.chatDrafts !== undefined) {
        objects.chatDrafts = before.chatDrafts
    }
    if (before?.presets !== undefined) {
        objects.presets = before.presets
    }
    // The workspace base entries hold no Ref, so the rekey leaves them as the plan made them.
    if (before?.workspaces !== undefined) {
        objects.workspaces = before.workspaces
    }
    return {
        manifestKey: units[units.length - 1].key,
        manifest,
        units,
        index: { units: indexUnits, entities: tree.index.entities, objects },
    }
}

export interface ScopedPlan {
    /** How many units the commit writes, the manifest included: the `newUnits` of the `CommitRequest`, known before any key exists. */
    newUnits: number
    /**
     * True iff the only unit the commit would write is the manifest and that manifest names what the previous one names
     * (`seq` and `createdAt` aside): nothing changed, and the caller can skip the commit. A manifest that differs is a
     * change even when every other unit is reused (a shorter plugin or preset list), so it is committed.
     */
    unchanged: boolean
    /** The named characters the pass could not read and went on without (only under `skipUnsavableCharacters`). */
    skipped: readonly SkippedCharacter[]
    /** The `chaId` of every character the pass encoded. */
    encoded: readonly string[]
    /**
     * The `String(chaId)` of every slot of the pass's copy of the character list, stubs and skipped slots included. A
     * chaId absent from it was not in the list when the pass began.
     */
    listed: readonly string[]
    /** Existing units the tree names without writing them (reused by digest or carried by key), and the names of the characters and module stubs carried by key. */
    carried: {
        units: number
        owners: ReadonlyMap<string, string>
        modules: readonly string[]
        /** The quoted names of the items carried from the previous encoding because their live data could not be read; absent means none. */
        items?: readonly string[]
    }
    /** The modules, preset lists, plugin lists, workspaces, loadouts, statics, character order, settings fields and plugin-data keys the pass could not read and went on without (only under `skipUnsavableItems`). */
    skippedItems: readonly SkippedItem[]
    /** The `chaId` of every character written from its acknowledged entry plus the live view fields (`scope.viewOnly`); disjoint from `encoded`. */
    viewed: readonly string[]
    /**
     * The entity ids a later view pass may rebuild from once this plan is acknowledged: the characters this pass encoded
     * with an unsplit core or wrote from the view entry.
     */
    basis: ReadonlySet<string>
    /** The entity ids of the non-stub characters this pass carried unchanged: a basis they held stays valid. */
    kept: readonly string[]
    /** The pass encoded the modules (`scope.modules`); false means it carried them whole, so it said nothing about any module. */
    modulesEncoded: boolean
    /**
     * The identity and digest of every unit the commit writes that holds no Ref of another unit (not the manifest, a
     * shard, a module index or bucket, a plugin-storage bucket or a workspace record). Such a unit's bytes do not depend on the keys of
     * the attempt, so each digest equals the digest of the same identity in every `finalize` tree.
     */
    written: ReadonlyMap<string, string>
    /**
     * The tree under the keys of `context.mint`, its manifest carrying `context.seq` and `context.now`. Pure over the
     * plan: a commit that builds again on a retry calls it again with the retry's own context, and every call gives a
     * tree whose written units are exactly `newUnits` under that mint's keys. The next pass's `previous` must come only
     * from the tree of the attempt that committed: the tree of a failed or abandoned attempt names keys never written.
     */
    finalize(context: BuildContext): EncodedTree
    /**
     * The entry this pass emitted for the entity `u`, under the keys of the placeholder mint: a unit this pass reused keeps
     * its previous Ref and a new unit has a placeholder one. Undefined for a character the pass did not encode (carried,
     * written from its view entry, or skipped). Fields this build does not know are not in it: the shard carry adds them
     * later.
     */
    entryOf(u: string): ShardEntry | undefined
}

/**
 * Encodes once under placeholder keys to learn which units are new, then hands
 * back a plan whose `finalize` gives every new unit a key of the commit
 * attempt's mint. A new unit never matches a previous key, so a parent differs
 * from its previous bytes exactly when one of its children is new or its own
 * content changed, and the decision is the same under the real keys. `options.keys`
 * is ignored: the plan owns the keys.
 */
export async function planScopedEncode(db: Database, options: EncodeOptions, scope: EncodeScope): Promise<ScopedPlan> {
    const { tree, parents, skipped, encoded, listed, owners, modules, skippedItems, viewed, basis, kept, emitted } = await encodeScopedParts(db, { ...options, keys: placeholderMint() }, scope)
    const split = MEASURE ? scope.split : undefined
    const tailStarted = readClock(split)
    const newUnits = tree.units.filter(unit => !unit.reused).length
    const written = new Map<string, string>()
    for (const unit of tree.units) {
        if (!unit.reused && !parents.has(unit.identity)) {
            written.set(unit.identity, unit.digest)
        }
    }
    const unchanged = isUnchanged(tree) && manifestStateEquals(tree.manifest, options.previous?.objects?.manifest)
    if (MEASURE && split !== undefined) {
        split.addMs('splitPlanTailMs', split.now() - tailStarted)
    }
    return {
        newUnits,
        unchanged,
        skipped,
        encoded,
        listed,
        carried: { units: tree.index.units.size - newUnits, owners, modules, items: skippedItems.filter(item => item.saved).map(item => item.label) },
        skippedItems,
        viewed,
        basis,
        kept,
        modulesEncoded: scope.modules,
        written,
        finalize: context => rekey(tree, parents, context),
        entryOf: u => emitted.get(u),
    }
}

// ---- streamed encode ----

/** What `StreamedEncode.finish` returns: the tail commit (front, modules, finish units and the manifest) and the count of every unit the stream produced. */
export interface StreamedFinish {
    /** The units `character` did not already hand out, and the manifest. */
    built: BuiltCommit
    /** Every unit the whole stream wrote, the manifest included: the `newUnits` a `ScopedPlan` of the same tree reports
     * without a content index; with one it can be larger by parents whose equal-content children took stored keys in
     * another claim order. */
    count: number
    /** The units of the whole stream that took a stored key by content (none without a content index), and the stored workspace-file units it carried by their own Ref; they are in no `count`. */
    reused: number
}

/**
 * An encode of a resolved tree that arrives characters first and root last, with no earlier encoding (no entity id is
 * taken over, as in an import; a unit equal to one of the content index takes its key). It holds each character's shard entry and the identity, key, type, Ref and digest of each
 * unit it produced, never a unit's frame after the caller has it.
 */
export interface StreamedEncode {
    /**
     * Encodes the character `slot` at position `index` and returns its units, frames included, once; the encode keeps
     * none. A `CodecError` is held, not thrown: the call and every later one return no units, and `finish` reports the
     * error where `encodeScoped` would. Any other error is thrown. A slot must be resolved: a stub is refused.
     */
    character(slot: unknown, index: number): Promise<BuiltCommit['units']>
    /**
     * Encodes the rest of the tree from `root` (the database with its characters left out: `root.characters` must be
     * a list, and is not read) and ends the stream. It throws the `CodecError` `encodeScoped` would throw for the same tree, in
     * `encodeScoped`'s order: the inputs check, the front, the modules, the first character error, then the finish.
     */
    finish(root: Database): Promise<StreamedFinish>
}

/**
 * The streamed counterpart of `encodeScoped(db, options, { modules: true, characters: 'all' })` without a previous
 * encoding. Under the same tree it produces the same units, up to the keys, the order they are put in and the Refs that
 * follow from the keys. `context` supplies the attempt's mint, `seq` and clock, and the manifest's `legacyKeep`
 * override, exactly as `rekey` applies them; absent, the encode runs under placeholder keys, which name nothing real
 * (a dry pass that learns the count and the first error). `yieldFn` is awaited after each character and each module.
 * `content` is the one frozen index every pass of an import consults, so equal unit sequences make equal decisions.
 * The one `CodecError` precedence of the stream lives here, so no caller restates it.
 */
export function createStreamedEncode(
    env: KeyEnv, lists: ListDerivation, yieldFn?: () => Promise<void>, context?: BuildContext, content?: ContentIndex,
): StreamedEncode {
    const encoder = new Encoder({
        env, lists, seq: context?.seq ?? 0, createdAt: context?.now ?? env.now(), previous: null, keys: context?.mint ?? placeholderMint(),
        ...(content !== undefined ? { content } : {}),
    }, null)
    const entries: ShardEntry[] = []
    let held: CodecError | null = null
    let written = 0
    return {
        async character(slot, index) {
            if (held !== null) {
                return []
            }
            try {
                if (typeof slot !== 'object' || slot === null) {
                    throw new CodecInputError(`characters[${index}] is not an object.`)
                }
                const chaId = String((slot as { chaId?: unknown }).chaId ?? '')
                if (isColdStub(slot as Slot)) {
                    throw new StubRefusedError('character', chaId, null)
                }
                entries.push(encodeCharacter(slot as Slot, index, encoder))
            } catch (error) {
                if (!(error instanceof CodecError)) {
                    throw error
                }
                held = error
                encoder.sink.drain()
                return []
            }
            const units = builtUnitsOf(encoder.sink.drain())
            written += units.length
            await yieldFn?.()
            return units
        },
        async finish(root) {
            checkDatabase(root, encoder.options)
            const front = encodeFront(root, encoder)
            const moduleSet = await encodeModuleSetYielding(root, encoder, yieldFn)
            if (held !== null) {
                throw held
            }
            const tree = finishTree(root, encoder, front, moduleSet, entries, new Map())
            const built = builtCommitOf(tree)
            if (context?.legacyKeep !== undefined) {
                // The keep of the base this attempt replaces, not the one the build planned with.
                built.manifest.body = { ...built.manifest.body, fixed: { ...built.manifest.body.fixed, legacyKeep: context.legacyKeep } }
            }
            return { built, count: written + built.units.length + 1, reused: encoder.sink.reused + encoder.carried.size }
        },
    }
}

function builtUnitsOf(units: readonly WrittenUnit[]): BuiltCommit['units'] {
    return units.map(unit => ({ key: unit.key, bytes: unit.bytes }))
}

// ---- acknowledged-state verdict ----

/**
 * Whether a live character is what the latest acknowledged encoding holds for it: `clean` when every unit is the
 * acknowledged one and the entry agrees outside the overlay fields (`lastInteraction`, `trashTime`), `dirty` when not,
 * `unknown` when the acknowledged encoding cannot answer.
 */
export type AcknowledgedVerdict = 'clean' | 'dirty' | 'unknown'

export interface VerdictOptions {
    env: KeyEnv
    lists: ListDerivation
    /** The latest acknowledged encoding, never an older one. */
    previous: PreviousEncoding
    /**
     * Only `acknowledgedPlainSteps` reads it: with it the reuse-only emit writes a memo entry for every chat it frames
     * before the first unit that is not the acknowledged one, keyed by the live chat's key object taken in the read's own stretch.
     */
    chatCarry?: ChatCarry
}

/**
 * An encoder that only checks reuse. Every unit goes to a reuse-only sink over the real previous units, so no key of
 * the profile is copied and the first unit that differs ends the encode. The base class gets the previous encoding
 * without its units: it needs only the entity ids, and its own sink is never used.
 */
class ReuseOnlyEncoder extends Encoder {
    private readonly checking: UnitSink

    constructor(options: EncodeOptions, previous: PreviousEncoding) {
        super(options, { units: new Map<string, ReusableUnit>(), entities: previous.entities, objects: previous.objects })
        this.checking = new UnitSink(options.env, previous, undefined, { reuseOnly: true })
    }

    override put(identity: string, type: UnitType, body: object, kind: UnitKeyKind = 'unit'): EncodedUnit {
        return this.checking.put(identity, type, body, kind)
    }

    // The bytes do not depend on the prewritten strings, so the check path ignores them.
    override putReusing(identity: string, type: UnitType, body: object, _family: string): EncodedUnit {
        return this.checking.put(identity, type, body)
    }

    override reuseAll(family: string, type: UnitType, units: Iterable<{ text: string }>): EncodedUnit[] | null {
        return this.checking.reuseAll(family, type, units)
    }
}

/**
 * An encoder that collects what a fresh encode of one character would produce over a previous encoding: a unit that is
 * the previous encoding's keeps its key, every other unit gets a fresh key, and nothing stops at the first difference.
 */
class CollectingEncoder extends Encoder {
    private readonly collecting: UnitSink
    /** Whether the character core body names an absent field or holds a moved field in `f`: the entry cannot describe it alone. */
    splitCore = false

    constructor(options: EncodeOptions, previous: PreviousEncoding) {
        super(options, { units: new Map<string, ReusableUnit>(), entities: previous.entities, objects: previous.objects })
        this.collecting = new UnitSink(options.env, previous, undefined, { collect: true })
    }

    get units(): readonly EncodedUnit[] {
        return this.collecting.units
    }

    get diverged(): ReadonlySet<string> {
        return this.collecting.diverged
    }

    override put(identity: string, type: UnitType, body: object, kind: UnitKeyKind = 'unit'): EncodedUnit {
        if (type === UNIT_TYPE.characterCore) {
            const core = body as { f?: object, a?: readonly unknown[] }
            this.splitCore = coreBodyIsSplit(core)
        }
        return this.collecting.put(identity, type, body, kind)
    }

    override putReusing(identity: string, type: UnitType, body: object, family: string, prewritten?: ReadonlyMap<object, string>): EncodedUnit {
        return this.collecting.putReusing(identity, type, body, family, prewritten)
    }

    override reuseAll(family: string, type: UnitType, units: Iterable<{ text: string }>): EncodedUnit[] | null {
        return this.collecting.reuseAll(family, type, units)
    }
}

/** What a fresh encode of a live character gives: its entry and the digest of every unit it names. */
export interface FreshEntry {
    entry: ShardEntry
    /** The digest of each unit the encode produced, by store key. A reused unit's key is the previous encoding's. */
    digests: ReadonlyMap<string, string>
    /** The identities of the units that are not the previous encoding's. */
    diverged: ReadonlySet<string>
    /** The core unit holds an absent list or a moved field, so the character is one record. */
    splitCore: boolean
}

/**
 * The entry a pass would write for a live character, judged against `options.previous` (the acknowledged encoding or the
 * peer's), with every differing unit collected instead of stopping at the first. `unknown` exactly where
 * `verdictBaseOf` is null (a stub, a shared id, a missing entry or a unit with no digest) and where the character
 * cannot be read or encoded; it never writes into the character.
 */
export function freshEntry(slot: Slot, options: VerdictOptions): FreshEntry | 'unknown' {
    const { previous } = options
    if (verdictBaseOf(slot, previous) === null) {
        return 'unknown'
    }
    let normalized: NormalizedCharacter
    try {
        normalized = normalizeCharacter(slot, 0)
    } catch {
        return 'unknown'
    }
    const encodeOptions: EncodeOptions = { env: options.env, lists: options.lists, seq: 0, createdAt: 0, previous }
    const encoder = new CollectingEncoder(encodeOptions, previous)
    try {
        const entry = emitCharacter(normalized, encoder)
        const digests = new Map<string, string>()
        for (const unit of encoder.units) {
            digests.set(unit.key, unit.digest)
        }
        return { entry, digests, diverged: encoder.diverged, splitCore: encoder.splitCore }
    } catch (error) {
        if (error instanceof CodecError) {
            return 'unknown'
        }
        throw error
    }
}

export function previousEntryOf(previous: PreviousEncoding, u: string): ShardEntry | undefined {
    for (const shard of previous.objects?.shards ?? []) {
        const entry = shard.entries.find(candidate => candidate.u === u)
        if (entry !== undefined) {
            return entry
        }
    }
    return undefined
}

/** The identity of every unit the entry names. */
function identitiesOf(entry: ShardEntry): string[] {
    const identities = [`${IDENTITY.char}${entry.u}:core`, `${IDENTITY.alChar}${entry.u}`]
    if (entry.lore !== null) {
        identities.push(`${IDENTITY.char}${entry.u}:lore`)
    }
    if (entry.scripts !== null) {
        identities.push(`${IDENTITY.char}${entry.u}:scripts`)
    }
    if (entry.il !== null) {
        identities.push(`${IDENTITY.ilChar}${entry.u}`)
    }
    for (const chat of entry.chats) {
        identities.push(`${IDENTITY.chat}${entry.u}:${chat.cid}:core`)
        chat.chunks.forEach((_, k) => identities.push(`${IDENTITY.chat}${entry.u}:${chat.cid}:chunk:${k}`))
        chat.alt?.forEach((_, k) => identities.push(`${IDENTITY.chat}${entry.u}:${chat.cid}:alt:${k}`))
    }
    return identities
}

/**
 * Which moved entry fields `sameKnownFields` leaves out: `all` compares them, `body` leaves out `chatPage` and
 * `firstMsgIndex`, and `content` leaves out `chatPage` only (the view state of the open chat).
 */
export type KnownFieldsMode = 'all' | 'body' | 'content'

/** Whether two Refs agree on their first `known` fields; a field past them is one this build does not know. */
function sameRefFields(a: readonly unknown[] | null, b: readonly unknown[] | null, known: number): boolean {
    if (a === null || b === null) {
        return a === b
    }
    for (let i = 0; i < known; i++) {
        if (a[i] !== b[i]) {
            return false
        }
    }
    return true
}

/**
 * Whether two entries agree on what a pass would write that the units do not carry: the entity, its kind, id, the
 * moved `chatPage` and `firstMsgIndex`, and the Refs of every unit it names. Left out: the fields a stub overlays
 * (`name`, `image`, `creatorNotes`, `lastInteraction`, `trashTime`, `characters`, `tags`, `creator`), which a stub
 * carries and a pass rewrites from the live object; `dsp`, which every pass writes as `true`; and every field this
 * build does not know, which the shard carry copies forward and so never differs in what the next pass writes.
 */
export function sameKnownFields(fresh: ShardEntry, acknowledged: ShardEntry, mode: KnownFieldsMode = 'all'): boolean {
    if (!sameHeadFields(fresh, acknowledged, mode)) {
        return false
    }
    return fresh.chats.every((chat, index) => sameChatFields(chat, acknowledged.chats[index]))
}

/** The part of `sameKnownFields` that is not a chat: the entity, the moved fields `mode` compares, the head Refs and the chat count. */
function sameHeadFields(fresh: ShardEntry, acknowledged: ShardEntry, mode: KnownFieldsMode): boolean {
    return !(fresh.u !== acknowledged.u || fresh.type !== acknowledged.type || fresh.chaId !== acknowledged.chaId
        || (mode === 'all' && (fresh.chatPage !== acknowledged.chatPage || fresh.firstMsgIndex !== acknowledged.firstMsgIndex))
        || (mode === 'content' && fresh.firstMsgIndex !== acknowledged.firstMsgIndex)
        || !sameRefFields(fresh.core, acknowledged.core, 3) || !sameRefFields(fresh.lore, acknowledged.lore, 3)
        || !sameRefFields(fresh.scripts, acknowledged.scripts, 3) || !sameRefFields(fresh.al, acknowledged.al, 4)
        || !sameRefFields(fresh.il, acknowledged.il, 4) || fresh.chats.length !== acknowledged.chats.length)
}

/** The fields of an entry the core member of a sliced verdict judges: the moved view fields and the Refs of the core, the lore, the scripts and the asset list. */
export type CoreSideFields = Pick<ShardEntry, 'chatPage' | 'firstMsgIndex' | 'core' | 'lore' | 'scripts' | 'al'>

/** Whether `fresh` agrees with `acknowledged` on `CoreSideFields`, comparing each Ref on the fields this build knows. */
export function sameCoreSideFields(fresh: CoreSideFields, acknowledged: ShardEntry): boolean {
    return fresh.chatPage === acknowledged.chatPage && fresh.firstMsgIndex === acknowledged.firstMsgIndex
        && sameRefFields(fresh.core, acknowledged.core, 3) && sameRefFields(fresh.lore, acknowledged.lore, 3)
        && sameRefFields(fresh.scripts, acknowledged.scripts, 3) && sameRefFields(fresh.al, acknowledged.al, 4)
}

/** Whether two chat entries agree on the cid and on the known fields of the Refs of the chat's core, chunks and alternatives. */
export function sameChatFields(chat: ChatEntry, other: ChatEntry): boolean {
    const alt = chat.alt ?? []
    const otherAlt = other.alt ?? []
    return chat.cid === other.cid && sameRefFields(chat.core, other.core, 3) && chat.chunks.length === other.chunks.length
        && chat.chunks.every((chunk, k) => sameRefFields(chunk, other.chunks[k], 4))
        && alt.length === otherAlt.length && alt.every((unit, k) => sameRefFields(unit, otherAlt[k], 4))
}

/**
 * The verdict for a resident character against the latest acknowledged encoding. It encodes the character under the
 * entity id that encoding holds and requires every unit to be that encoding's unit, and the entry to agree on the
 * known fields `sameKnownFields` names. The overlay fields `lastInteraction` and `trashTime` are not compared: a
 * clean character may still differ in them, and they survive only when it is replaced by a stub that carries them
 * (`overlayStub`). `unknown` when the id is
 * shared (the handle `#1` is held), the entry or one of its units' digests is missing (a unit with no digest is never
 * reused, so an unhydrated character must not look clean), or the character cannot be encoded.
 */
export function characterMatchesAcknowledged(slot: Slot, options: VerdictOptions): AcknowledgedVerdict {
    const base = verdictBaseOf(slot, options.previous)
    if (base === null) {
        return 'unknown'
    }
    // Reading the live character can throw anything a `toJSON` or a getter throws; whatever it is, the acknowledged
    // encoding cannot answer, and the put-back leaves the character loaded.
    let normalized: NormalizedCharacter
    try {
        normalized = normalizeCharacter(slot, 0)
    } catch {
        return 'unknown'
    }
    return verdictOfNormalized(normalized, base, options)
}

/**
 * `characterMatchesAcknowledged` with every `ENTRY_MOVED_FIELDS` member left out of the comparison: whether the
 * character's body (every unit and the entry's other known fields) is what the acknowledged encoding holds, whatever
 * its `chatPage`, `firstMsgIndex`, `lastInteraction` and `trashTime` are. Where the moved fields are equal it answers
 * as `characterMatchesAcknowledged` does. A moved field whose value does not fit the entry stays in the core unit, and
 * then a change of it is a change of the core: `dirty`, the conservative answer.
 */
export function characterBodyMatches(slot: Slot, options: VerdictOptions): AcknowledgedVerdict {
    const base = verdictBaseOf(slot, options.previous)
    if (base === null) {
        return 'unknown'
    }
    let normalized: NormalizedCharacter
    try {
        normalized = normalizeCharacter(slot, 0)
    } catch {
        return 'unknown'
    }
    return verdictOfNormalized(normalized, base, options, 'body')
}

/**
 * `characterMatchesAcknowledged` with the entry's `chatPage` left out of the comparison: whether the character's
 * content (every unit, `firstMsgIndex` and the other known entry fields) is what the acknowledged encoding holds,
 * whatever chat page the person has open. `lastInteraction` is left to the caller, as for the other verdicts, and
 * `trashTime` is not compared here either. Where `chatPage` is equal it answers as `characterMatchesAcknowledged` does.
 */
export function characterContentMatches(slot: Slot, options: VerdictOptions): AcknowledgedVerdict {
    const base = verdictBaseOf(slot, options.previous)
    if (base === null) {
        return 'unknown'
    }
    let normalized: NormalizedCharacter
    try {
        normalized = normalizeCharacter(slot, 0)
    } catch {
        return 'unknown'
    }
    return verdictOfNormalized(normalized, base, options, 'content')
}

/** What the verdict's prologue found: the character's `chaId` and the acknowledged entry it is judged against. */
export interface VerdictBase {
    chaId: string
    acknowledged: ShardEntry
}

/**
 * The prologue of the verdict, shared by `characterMatchesAcknowledged` and the pre-read entry point. Null when the
 * acknowledged encoding cannot answer: the slot is not an object or is a cold stub, its id is shared (`#1` is held) or
 * unknown, its entry is missing, or one of the entry's units has no digest (a unit with no digest is never reused, so
 * an unhydrated character must not look clean).
 */
export function verdictBaseOf(slot: Slot, previous: PreviousEncoding): VerdictBase | null {
    if (typeof slot !== 'object' || slot === null || isColdStub(slot)) {
        return null
    }
    const chaId = String((slot as { chaId?: unknown }).chaId ?? '')
    const u = previous.entities.get(`${chaId}#0`)
    if (previous.entities.has(`${chaId}#1`) || u === undefined) {
        return null
    }
    const acknowledged = previousEntryOf(previous, u)
    if (acknowledged === undefined) {
        return null
    }
    for (const identity of identitiesOf(acknowledged)) {
        if (previous.units.get(identity)?.digest === undefined) {
            return null
        }
    }
    return { chaId, acknowledged }
}

/**
 * Whether a clean verdict for the character `chaId` against `before` is still a clean verdict against `after` for the
 * same live value: the entity id, the acknowledged entry and every unit the entry names are value-equal in both
 * encodings, and the character has a single owner (no `#1`) in both. Units are compared by key, type, digest and
 * `ref`; bytes are held by neither.
 *
 * This is valid only while the clean verdict reads nothing from the encoding beyond the entity `chaId#0`, the entry and
 * the units that entry names: the prologue of `verdictBaseOf` is re-run by the caller against the current encoding, and
 * a unit the encode did not reuse at its own identity makes the verdict `dirty`. A change that makes the verdict read
 * another part of the encoding must widen this predicate. It never throws for a `chaId` that passed `verdictBaseOf`
 * against `before`.
 */
export function sameVerdictBasis(before: PreviousEncoding, after: PreviousEncoding, chaId: string): boolean {
    const u = before.entities.get(`${chaId}#0`)
    if (u === undefined || u !== after.entities.get(`${chaId}#0`)) {
        return false
    }
    if (before.entities.has(`${chaId}#1`) || after.entities.has(`${chaId}#1`)) {
        return false
    }
    const entryBefore = previousEntryOf(before, u)
    const entryAfter = previousEntryOf(after, u)
    if (entryBefore === undefined || entryAfter === undefined || !sameJsonValue(entryBefore, entryAfter)) {
        return false
    }
    for (const identity of identitiesOf(entryBefore)) {
        const unitBefore = before.units.get(identity)
        const unitAfter = after.units.get(identity)
        if (unitBefore === undefined || unitAfter === undefined || unitBefore.key !== unitAfter.key || unitBefore.type !== unitAfter.type
            || unitBefore.digest === undefined || unitBefore.digest !== unitAfter.digest || !sameJsonValue(unitBefore.ref, unitAfter.ref)
            || unitBefore.bytes !== undefined || unitAfter.bytes !== undefined) {
            return false
        }
    }
    return true
}

/** The framed bytes of every unit the entry names, as the acknowledged encoding holds them. */
export function acknowledgedBytesOf(previous: PreviousEncoding, entry: ShardEntry): number {
    let bytes = 0
    for (const identity of identitiesOf(entry)) {
        bytes += previous.units.get(identity)?.ref[1] ?? 0
    }
    return bytes
}

/**
 * The framed bytes each member of a sliced verdict's ring reads, as the acknowledged encoding holds them: the core side
 * first (core, lore, scripts and asset list; the inlay list is derived from the members' terms and is not a member), then
 * each chat in entry order (its core, chunks and alternatives).
 */
export function sliceSizesOf(previous: PreviousEncoding, entry: ShardEntry): number[] {
    const bytesOf = (identity: string): number => previous.units.get(identity)?.ref[1] ?? 0
    const head = [`${IDENTITY.char}${entry.u}:core`, `${IDENTITY.alChar}${entry.u}`]
    if (entry.lore !== null) {
        head.push(`${IDENTITY.char}${entry.u}:lore`)
    }
    if (entry.scripts !== null) {
        head.push(`${IDENTITY.char}${entry.u}:scripts`)
    }
    const sizes: number[] = [head.reduce((sum, identity) => sum + bytesOf(identity), 0)]
    for (const chat of entry.chats) {
        const base = `${IDENTITY.chat}${entry.u}:${chat.cid}:`
        let bytes = bytesOf(`${base}core`)
        chat.chunks.forEach((_, k) => { bytes += bytesOf(`${base}chunk:${k}`) })
        chat.alt?.forEach((_, k) => { bytes += bytesOf(`${base}alt:${k}`) })
        sizes.push(bytes)
    }
    return sizes
}

/** The encode options of one member of a sliced verdict: a reuse-only emit over the acknowledged encoding, with no carry memo. */
function sliceEncodeOptions(options: VerdictOptions): EncodeOptions {
    return { env: options.env, lists: options.lists, seq: 0, createdAt: 0, previous: options.previous }
}

/** What the core member reads of a live character: its id and every non-`chats` field as plain JSON minus the derived and volatile ones. */
export interface SliceCoreRead {
    readonly chaId: string
    readonly owner: JsonObject
}

/** What judging the core member found: whether every unit and field it covers is the acknowledged one, and the core's inlay term when it is. */
export interface SliceCoreResult {
    readonly clean: boolean
    readonly term: InlayTerm | null
}

/**
 * The core member of a sliced verdict: the core, lore, scripts and asset list of a read character through a reuse-only
 * emit, and the moved view fields, against the acknowledged entry. A unit that is not the acknowledged one answers not
 * clean. Anything else the emit throws reaches the caller, which answers with the whole verdict.
 */
export function* sliceCoreSteps(read: SliceCoreRead, base: VerdictBase, options: VerdictOptions): Steps<SliceCoreResult> {
    const encoder = new ReuseOnlyEncoder(sliceEncodeOptions(options), options.previous)
    const u = encoder.mintU(base.chaId)
    const listOwner: JsonObject = { ...read.owner, chats: [] }
    try {
        const { moved, core, lore, scripts, al } = yield* coreHeadSteps(read.owner, listOwner, encoder, u)
        const fresh: CoreSideFields = {
            chatPage: typeof moved.chatPage === 'number' ? moved.chatPage : 0,
            firstMsgIndex: typeof moved.firstMsgIndex === 'number' ? moved.firstMsgIndex : 0,
            core: refTuple(core.ref),
            lore: lore === null ? null : refTuple(lore.ref),
            scripts: scripts === null ? null : refTuple(scripts.ref),
            al,
        }
        if (u !== base.acknowledged.u || !sameCoreSideFields(fresh, base.acknowledged)) {
            return { clean: false, term: null }
        }
        const termOf = options.lists.characterInlayTerm
        return { clean: true, term: termOf === undefined ? null : termOf.call(options.lists, listOwner) }
    } catch (error) {
        if (error instanceof UnitNotReusedError) {
            return { clean: false, term: null }
        }
        throw error
    }
}

/** What judging one chat member found: whether its units and entry are the acknowledged ones, the entry it emitted, and its inlay term when it is clean. */
export interface SliceChatResult {
    readonly clean: boolean
    readonly entry: ChatEntry | null
    readonly term: InlayTerm | null
}

/**
 * One chat member of a sliced verdict: the chat's units through a reuse-only emit, compared with the acknowledged entry of
 * the chat at `index`. A unit that is not the acknowledged one answers not clean. Anything else the emit throws reaches the
 * caller, which answers with the whole verdict.
 */
export function sliceChatCheck(member: ChatMemberRead, cid: string, index: number, base: VerdictBase, options: VerdictOptions): SliceChatResult {
    const encoder = new ReuseOnlyEncoder(sliceEncodeOptions(options), options.previous)
    const u = encoder.mintU(base.chaId)
    try {
        const entry = chatUnitsOf(member.one, cid, u, encoder)
        const held = base.acknowledged.chats[index]
        if (u !== base.acknowledged.u || held === undefined || !sameChatFields(entry, held)) {
            return { clean: false, entry, term: null }
        }
        const termOf = options.lists.characterInlayTerm
        return { clean: true, entry, term: termOf === undefined ? null : termOf.call(options.lists, member.assembled) }
    } catch (error) {
        if (error instanceof UnitNotReusedError) {
            return { clean: false, entry: null, term: null }
        }
        throw error
    }
}

/**
 * The close of a sweep: whether the inlay list derived from the members' terms is the acknowledged one. A list the
 * acknowledged encoding does not hold, or holds as another unit, is not. Anything but a reuse failure reaches the caller.
 */
export function sliceInlaysClean(inlays: InlayList | null, base: VerdictBase, options: VerdictOptions): boolean {
    const encoder = new ReuseOnlyEncoder(sliceEncodeOptions(options), options.previous)
    const u = encoder.mintU(base.chaId)
    try {
        const il = inlays === null ? null : encoder.putInlayList(`${IDENTITY.ilChar}${u}`, inlays)
        return u === base.acknowledged.u && sameRefFields(il, base.acknowledged.il, 4)
    } catch (error) {
        if (error instanceof UnitNotReusedError) {
            return false
        }
        throw error
    }
}

/**
 * `characterMatchesAcknowledged` over a character whose plain JSON the caller already read (`plainObject(slot, ...)`)
 * and whose prologue it already passed (`verdictBaseOf`). It never writes into `plain`. The entry fields that do not
 * come from the plain tree (`type`, `characters`, the tags and the creator) are read from the live `slot` when this
 * is called, so the answer is the wrapper's for the same slot: a fault of the split is `unknown`, silently.
 */
export function characterMatchesAcknowledgedPlain(slot: Slot, plain: JsonObject, base: VerdictBase, options: VerdictOptions): AcknowledgedVerdict {
    return runSteps(acknowledgedPlainSteps(slot, plain, base, options, entryLiveFieldsOf(slot)))
}

/**
 * `characterMatchesAcknowledgedPlain` as stages, over the live entry fields the caller took in the same synchronous
 * stretch as the plain read. It yields once after the split of the chats and before the first unit, then between the
 * stages of the reuse-only emit (see `characterSteps`), so a driver can hand control back between them. A fault of the
 * split answers `unknown` before any yield.
 */
export function* acknowledgedPlainSteps(slot: Slot, plain: JsonObject, base: VerdictBase, options: VerdictOptions, live: EntryLiveFields): Steps<AcknowledgedVerdict> {
    let normalized: NormalizedCharacter
    try {
        normalized = withChatKeys(normalizeCharacterFromPlain(slot, base.chaId, plain, 0), slot, options.chatCarry)
    } catch {
        return 'unknown'
    }
    yield
    return yield* verdictStepsOfNormalized(normalized, base, options, live)
}

function verdictOfNormalized(normalized: NormalizedCharacter, base: VerdictBase, options: VerdictOptions, mode: KnownFieldsMode = 'all'): AcknowledgedVerdict {
    return runSteps(verdictStepsOfNormalized(normalized, base, options, entryLiveFieldsOf(normalized.slot), mode))
}

/**
 * The reuse-only emit of a read character and its comparison with the acknowledged entry, as stages. The error mapping
 * is the verdict's: a unit that is not the acknowledged one is `dirty`, a fault of the codec is `unknown`, anything
 * else is the caller's. A driver's pause error never enters this `try`: the drivers do not resume it with a throw.
 */
function* verdictStepsOfNormalized(
    normalized: NormalizedCharacter, base: VerdictBase, options: VerdictOptions, live: EntryLiveFields, mode: KnownFieldsMode = 'all',
): Steps<AcknowledgedVerdict> {
    const { previous } = options
    const encodeOptions: EncodeOptions = {
        env: options.env, lists: options.lists, seq: 0, createdAt: 0, previous, ...(options.chatCarry === undefined ? {} : { chatCarry: options.chatCarry }),
    }
    try {
        const fresh = yield* characterSteps(normalized, new ReuseOnlyEncoder(encodeOptions, previous), live)
        return sameKnownFields(fresh, base.acknowledged, mode) ? 'clean' : 'dirty'
    } catch (error) {
        if (error instanceof UnitNotReusedError) {
            return 'dirty'
        }
        if (error instanceof CodecError) {
            return 'unknown'
        }
        throw error
    }
}

/** The commit's build result for a tree: the new units other than the manifest, and the manifest. */
export function builtCommitOf(tree: EncodedTree): BuiltCommit {
    return {
        units: tree.units
            .filter(isWrittenUnit)
            .filter(unit => unit.type !== UNIT_TYPE.manifest)
            .map(unit => ({ key: unit.key, bytes: unit.bytes })),
        manifest: { key: tree.manifestKey, body: tree.manifest },
    }
}
