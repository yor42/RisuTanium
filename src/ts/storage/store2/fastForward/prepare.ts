import { v4 } from 'uuid'
import { carriedCharId } from '../../../characterMetaRefs'
import { retainConversationGrants } from '../../../process/mcp/appdata/appDataSessionGrants'
import { readAssistants } from '../../../process/utility/assistants/assistantRead'
import type { JsonObject, JsonValue } from '../../blockFrame'
import type { Database, character, groupChat, UtilityWorkspace } from '../../database.svelte'
import {
    assembleChatEntry, assembleCharacter, assembleWorkspace, CodecAssembleError, characterBodyMatches, chatDraftsBody, configFields, coreBodyIsSplit, DERIVED_COLD_FIELDS, freshEntry, isColdStub, isJsonObject,
    LORE_FIELDS, overlayStub, pickFields, plainObject, readCheckedUnit, readObjectField, sameJsonValue, SCRIPT_FIELDS, stubFromEntry, toPlainJson,
    unitDigest, VOLATILE_CHARACTER_FIELDS, VOLATILE_CHAT_FIELDS,
    DEFAULT_CONVERSATION_PARAMS, readWorkspaceFileText, workspacesMatch,
    type ConversationParams, type FreshEntry, type ListDerivation, type PreviousEncoding, type VerdictOptions,
} from '../codec'
import { encodeUnit, keyOfRef, readUnit, UNIT_TYPE, type ChatEntry, type ContentBody, type KeyEnv, type Ref, type ShardEntry, type UnitType, type WorkspaceRecord } from '../format'
import type { StoredTree } from '../previousOfTree'
import { checkedBytes, IDENTITY_WORKSPACE_FILE, registerEntityUnits } from '../previousOfTree'
import { residentSetOf } from '../residencyPolicy'
import {
    charMetaChoices, classifyCharacter, classifyCharacterOrder, classifyCharacterRecords, classifyCharMeta, classifyConfig, classifyMembership, classifyMovedFields,
    completeOrder, decideDeleteRow, editedForDelete, editedThereForDelete, membershipInDomain, membershipTarget, mergeMembership, mergeStatics, movedFieldsOf,
    placeInsertions,
    type CharMetaSlots, type KeptCharacter, type Member, type MovedFields, type OrderEntry, type RecordDecision,
} from './delta'
import type { DeferClass } from './defer'
import type { GuardEntry } from './guard'
import { mergeConversations } from './conversationMerge'
import { heldWorkspaceRecords, type EntityUnit } from './read'
import { makeChatCopy } from './chatCopy'
import { PRESET_LOCK_FIELDS } from '../../presetLocks'
import {
    answerFor, decideSwitch, PERSONA_OPS, PERSONA_RECORD_FIELDS, PRESET_RECORD_FIELDS, valueFingerprint,
    type ConflictAnswers, type ConflictChoice, type ConflictRecord, type SwitchOps, type SwitchSide,
} from './records'
import {
    chatRecordId, decideView, fingerprintOf, isWholeEntry, mergeChatList, RECORD_CHAT_LIST, RECORD_CORE, RECORD_LORE, RECORD_SCRIPTS, RECORD_VIEW, RECORD_WHOLE,
    recordRefs, changedRecords, type RecordSide,
} from './units'

/**
 * The synchronous middle of the fast-forward: from the acknowledged encoding (base), the live database (mine) and the
 * peer's tree (theirs) it decides every record and builds the steps that write the result. Nothing here writes: a park
 * or a throw leaves the database as it was. Every value written is a copy, so the database never aliases the
 * acknowledged encoding's bodies.
 */

type Value = JsonValue | undefined

/** The fork-only per-character meta field: it has its own per-entry merge and is never decided as one whole config field. */
const CHAR_META = 'risutaniumCharMeta'
type Slot = character | groupChat

/** What a send is writing: the characters it may write into and, by owner, the chats it writes. */
export interface WritingSet {
    chars: ReadonlySet<string>
    chats: ReadonlyMap<string, ReadonlySet<string>>
}

/** What the fast-forward needs to know of, and tell, the page's saved Utility conversations. */
export interface ConversationFastForwardHost {
    /**
     * A reply is running or being prepared in this conversation here: a peer change to it waits, the whole run, until it is
     * idle. No busy or unwinding period of a conversation may itself await a commit: the wait has no cap, so that would
     * deadlock this page's saves.
     */
    busy(id: string): boolean
    /**
     * A run of this conversation has not ended, aborted or not: a take that lifts this page's tombstone of it waits until
     * none is left, so the late settle of a run the deletion aborted is refused while the tombstone stands. So does the
     * question about a conversation both pages changed: a stopped reply can still settle a turn into the version asked about.
     */
    unwinding(id: string): boolean
    /** This page deleted the id and a later send must not re-create it: a peer copy of it replaces the deletion. */
    tombstoned(id: string): boolean
    /** The merge took the peer's copy of a conversation this page deleted: the id's tombstone is lifted. Runs before `taken`. */
    restored(id: string): void
    /** The merge added a keep-both copy `to` of this page's version of `from`. Runs before `taken`. */
    copied(from: string, to: string): void
    /** The merge replaced or added this conversation (the open view reloads from the merged copy). */
    taken(id: string): void
    /** The merge removed this conversation (the id is tombstoned and the open view closes). */
    dropped(id: string): void
}

/** What the fast-forward needs to tell the page's utility workspaces. */
export interface WorkspaceFastForwardHost {
    /**
     * A workspace was replaced by the peer's (`configAfter` undefined: removed): what the change turned off is cut off in
     * replies running here.
     */
    replaced(workspaceId: string, configBefore: UtilityWorkspace['config'], configAfter: UtilityWorkspace['config']): void
}

/** What the fast-forward needs from the page, supplied lazily so the boot dispatch imports no page module. */
export interface FastForwardHost {
    /** The characters open here: the selection, the previous selection with its group members. */
    inUse(): ReadonlySet<string>
    /** A reply is being written into this character. */
    writing(chaId: string): boolean
    /** What registered work is writing now (the wait rule's set). */
    writingTargets(): WritingSet
    /** A busy action or a choke point is in flight (deferral D2). */
    busy(): boolean
    /** A send is running (deferral D1). */
    sending(): boolean
    /** Runs `fn` so that installing a character object the store holds raises no save mark. */
    installQuietly<T>(fn: () => T): T
    /** Forgets what the page keeps about a loaded character object that is being replaced. */
    forgetLoaded(slot: character | groupChat): void
    /** A character object the fast-forward just installed, read back from the live list; the page records it as known. */
    installed(slot: character | groupChat): void
    /** Marks a character for the next save pass. */
    mark(chaId: string): void
    /** The selected character's index, -1 for none. */
    selection(): number
    /** Selects the character at `index`, -1 for none. */
    select(index: number): void
    /** The preset record's operations, bound to the page's own `setPreset` and `presetFromWorkingSettings`. */
    presetOps(): SwitchOps
    /** The saved Utility conversations' seam; absent, a peer change to a conversation parks. */
    readonly conversations?: ConversationFastForwardHost
    /** The utility workspaces' seam; absent, a peer change to the workspace list parks. */
    readonly workspaces?: WorkspaceFastForwardHost
}

export interface PrepareInput {
    db: Database
    old: PreviousEncoding
    target: StoredTree
    next: PreviousEncoding
    host: FastForwardHost
    replyOwners: ReadonlySet<string>
    env: KeyEnv
    lists: ListDerivation
    /** Tests only: replaces the fresh encode of a live character (detection and the oracle). */
    fresh?: (slot: Slot, options: VerdictOptions) => FreshEntry | 'unknown'
    /**
     * The page can ask: a record both sides changed is collected into a `conflict` result. Without it the first
     * conflict parks with its `legacy` reason, as it did before the dialog.
     */
    collect?: boolean
    /** The answers of a resolution; each applies only while its fingerprints still match. */
    answers?: ConflictAnswers
    /** Tests only: the conversation writer parameters the peer's pages were written with (the page's own are the defaults). */
    conversationParams?: Partial<ConversationParams>
    /** Tests only: the id a keep-both chat copy gets. */
    newId?: () => string
    /** `workspacesMatch` with the save encoder's memo; absent, the codec's with no memo. */
    workspacesMatch?: (db: Database, against: PreviousEncoding) => boolean
}

/** One write of the apply, with the undo that restores it and the check that its result is what was decided. */
export interface Step {
    apply(): () => void
    verify(): boolean
    /** Run once after every step applied and verified, the oracle passed and the encoder moved. */
    after?: () => void
}

/** The records a send is writing that the peer changed, and the saved conversations busy here that it changed: the whole fast-forward waits until none of them is written or busy. */
export interface WaitOn {
    chars: string[]
    chats: Array<[string, string]>
    /** The ids of saved Utility conversations the peer changed and a reply is running or being prepared in. */
    conversations: string[]
}

export type Prepared =
    | { kind: 'park', reason: string }
    /** Units of changed characters that the decision needs and the tree's source does not hold yet. */
    | { kind: 'need', units: EntityUnit[], reason: 'entity-late' }
    /** Records both sides changed and no answer covers: nothing is applied, the person is asked. */
    | { kind: 'conflict', conflicts: ConflictRecord[], waits: WaitOn | null, reason: string }
    | {
        kind: 'ready', defers: ReadonlySet<DeferClass>, steps: Step[], guard: GuardEntry[]
        /** Set when a theirs-changed record lies in what a send writes. */
        waits: WaitOn | null
        /** Run after the steps verified: false (or a throw) is a violation that undoes them. */
        oracle: Array<() => boolean>
        /** An answer kept both versions of a record that is not a chat: the peer's tree enters `retained`. */
        restorePoint: boolean
    }

function isSlotObject(value: JsonObject): value is JsonObject & Slot {
    return typeof value.chaId === 'string'
}

/** The field of `db` as plain JSON. */
function liveField(db: Database, name: string): Value {
    return toPlainJson(Reflect.get(db, name))
}

/**
 * Replaces the workspace list with the peer's, in the peer's order. A record the old encoding holds is this page's own
 * object, by reference; a changed or new one is built as the boot builds it, where a file the old encoding holds under
 * the same identity and key takes this page's text and stays without one when this page has none. The page is told of
 * every workspace whose record changed or left the list.
 */
function workspaceStep(db: Database, old: PreviousEncoding, target: StoredTree, seam: WorkspaceFastForwardHost): Step {
    const held = heldWorkspaceRecords(old)
    const live = new Map((db.utilityWorkspaces ?? []).map(workspace => [workspace.id, workspace]))
    const items: Array<{ kept: UtilityWorkspace } | { built: JsonObject }> = []
    const replaced: Array<() => void> = []
    const listed = new Set<string>()
    for (const ref of target.manifest.fixed.workspaces ?? []) {
        const keptId = held.get(keyOfRef(ref))
        if (keptId !== undefined) {
            const workspace = live.get(keptId)
            if (workspace === undefined) {
                throw new CodecAssembleError(`The workspace ${keptId} is not in this page's list.`)
            }
            listed.add(keptId)
            items.push({ kept: workspace })
            continue
        }
        const record = readCheckedUnit(target.source, ref, UNIT_TYPE.workspace, 'workspace') as WorkspaceRecord
        const id = String(record.ws.id)
        const mine = live.get(id)
        const built = assembleWorkspace(record, (entry) => {
            if (old.units.get(`${IDENTITY_WORKSPACE_FILE}${id}:${entry.id}`)?.key !== keyOfRef(entry.ref)) {
                return readWorkspaceFileText(target.source, entry.ref, `workspace ${id} file ${entry.id}`)
            }
            return mine?.files.find(file => file.id === entry.id)?.text
        })
        listed.add(id)
        items.push({ built })
        if (mine !== undefined) {
            const configBefore = mine.config
            replaced.push(() => seam.replaced(id, configBefore, Reflect.get(built, 'config') as UtilityWorkspace['config']))
        }
    }
    for (const [id, workspace] of live) {
        if (!listed.has(id)) {
            const configBefore = workspace.config
            replaced.push(() => seam.replaced(id, configBefore, undefined))
        }
    }
    return {
        apply() {
            const had = Object.hasOwn(db, 'utilityWorkspaces')
            const before: unknown = Reflect.get(db, 'utilityWorkspaces')
            Reflect.set(db, 'utilityWorkspaces', items.map(item => 'kept' in item ? item.kept : structuredClone(item.built)))
            return () => {
                if (had) {
                    Reflect.set(db, 'utilityWorkspaces', before)
                } else {
                    Reflect.deleteProperty(db, 'utilityWorkspaces')
                }
            }
        },
        verify() {
            const now = db.utilityWorkspaces ?? []
            return now.length === items.length && items.every((item, index) => 'kept' in item
                ? now[index] === item.kept
                : sameJsonValue(toPlainJson(now[index]), item.built))
        },
        after: () => replaced.forEach(tell => tell()),
    }
}

function fieldStep(db: Database, name: string, value: Value): Step {
    const expected = value === undefined ? undefined : structuredClone(value)
    return {
        apply() {
            const had = Object.hasOwn(db, name)
            const before: unknown = Reflect.get(db, name)
            if (expected === undefined) {
                Reflect.deleteProperty(db, name)
            } else {
                Reflect.set(db, name, structuredClone(expected))
            }
            return () => {
                if (had) {
                    Reflect.set(db, name, before)
                } else {
                    Reflect.deleteProperty(db, name)
                }
            }
        },
        verify: () => sameJsonValue(liveField(db, name), expected),
    }
}

/** Writes a moved field on a live character or stub; a value of undefined removes it. */
function movedStep(slot: Slot, name: string, value: number | undefined): Step {
    return {
        apply() {
            const had = Object.hasOwn(slot, name)
            const before: unknown = Reflect.get(slot, name)
            if (value === undefined) {
                Reflect.deleteProperty(slot, name)
            } else {
                Reflect.set(slot, name, value)
            }
            return () => {
                if (had) {
                    Reflect.set(slot, name, before)
                } else {
                    Reflect.deleteProperty(slot, name)
                }
            }
        },
        verify: () => Reflect.get(slot, name) === value,
    }
}

function stringList(value: Value): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function entriesOf(encoding: PreviousEncoding): Map<string, ShardEntry> {
    const out = new Map<string, ShardEntry>()
    for (const shard of encoding.objects?.shards ?? []) {
        for (const entry of shard.entries) {
            out.set(entry.u, entry)
        }
    }
    return out
}

function membersOf(order: ContentBody | undefined, entries: ReadonlyMap<string, ShardEntry>): Member[] | null {
    if (order === undefined) {
        return null
    }
    const members: Member[] = []
    for (const u of stringList(order.chars)) {
        const entry = entries.get(u)
        if (entry === undefined) {
            return null
        }
        members.push({ chaId: entry.chaId, u })
    }
    return members
}

function slotChaId(slot: Slot): string {
    return String(Reflect.get(slot, 'chaId') ?? '')
}

function liveMoved(slot: Slot): MovedFields {
    const out: MovedFields = {}
    for (const name of ['lastInteraction', 'trashTime', 'chatPage', 'firstMsgIndex'] as const) {
        const value: unknown = Reflect.get(slot, name)
        if (typeof value === 'number') {
            out[name] = value
        }
    }
    return out
}

/** The stub's fields that a stub shows from its entry equal the entry's (what `overlayStub` would write back). */
function stubMatchesEntry(slot: Slot, entry: ShardEntry): boolean {
    if (!isColdStub(slot) || Reflect.get(slot, 'coldstorage') !== entry.u) {
        return false
    }
    const overlaid = overlayStub(entry, slot)
    return ['name', 'image', 'chaId', 'creatorNotes', 'tags', 'creator', 'characters'].every(name => sameJsonValue(Reflect.get(overlaid, name), Reflect.get(entry, name)))
}

function stubProjectionMatches(slot: Slot, entry: ShardEntry, moved: MovedFields): boolean {
    const built = stubFromEntry(entry)
    return ['name', 'image', 'chaId', 'creatorNotes', 'coldstorage', 'tags', 'creator', 'characters'].every(name => sameJsonValue(toPlainJson(Reflect.get(slot, name)), built[name]))
        && Reflect.get(slot, 'lastInteraction') === moved.lastInteraction && Reflect.get(slot, 'trashTime') === moved.trashTime
}

/** The identities of the units `entry` names, as the acknowledged encoding registers them. */
function identitiesOfEntry(entry: ShardEntry): Map<string, string> {
    const out = new Map<string, string>()
    registerEntityUnits(entry, (identity, _type, ref) => { out.set(identity, keyOfRef(ref)) })
    return out
}

function unitEntries(old: PreviousEncoding, entry: ShardEntry, theirs: ShardEntry): GuardEntry[] {
    const target = identitiesOfEntry(theirs)
    const out: GuardEntry[] = []
    for (const [identity, key] of identitiesOfEntry(entry)) {
        const held = old.units.get(identity)
        if (held?.digest !== undefined && target.get(identity) !== key) {
            out.push({ kind: 'unit', identity, digest: held.digest })
        }
    }
    return out
}

function sameKeyLists(a: readonly Ref[] | undefined, b: readonly Ref[] | undefined): boolean {
    return (a ?? []).length === (b ?? []).length && (a ?? []).every((ref, index) => keyOfRef(ref) === keyOfRef((b ?? [])[index]))
}

function sideOf(config: JsonObject, listName: string, idName: string, list: readonly JsonValue[] | undefined, fields: readonly string[], lockFields?: readonly string[]): SwitchSide {
    const held = config[listName]
    const own: readonly JsonValue[] = Array.isArray(held) ? held : []
    const side: SwitchSide = { list: list ?? own, id: config[idName], working: pickFields(config, fields) }
    if (lockFields !== undefined) {
        side.locks = pickFields(config, lockFields)
    }
    return side
}

/** What an install step holds of its own write: the live list's element at the written index, empty until the step applied. */
interface Placed {
    slot: Slot | undefined
}

/** The stub of `entry` as a slot; the step's plan-time check already holds that the entry names a chaId. */
function stubSlotOf(entry: ShardEntry): Slot {
    const built = stubFromEntry(entry)
    if (!isSlotObject(built)) {
        throw new Error('The peer entry names no chaId.')
    }
    return built
}

/**
 * Installs the stub `makeStub` builds, written by `write` (which returns the index it wrote), and returns the element the
 * live list holds there. On a state-proxied list that element is not the raw object, so a step finds its own install only
 * through this read-back, and the raw stub never leaves here. The page learns of the read-back; that is best-effort, since
 * a throwing host must not leave a write the journal has no undo for.
 */
function installStub(db: Database, host: FastForwardHost, makeStub: () => Slot, write: (characters: Database['characters'], stub: Slot) => number): Slot {
    const characters = db.characters
    const stub = makeStub()
    let at = -1
    host.installQuietly(() => { at = write(characters, stub) })
    const placed = characters[at]
    try {
        host.installed(placed)
    } catch (error) {
        console.error(error)
    }
    return placed
}

/** Takes `placed`, a step's own read-back, out of the live list again. */
function removeInstalled(host: FastForwardHost, characters: Database['characters'], placed: Slot | undefined): void {
    if (placed === undefined) {
        return
    }
    host.installQuietly(() => {
        const held = characters.indexOf(placed)
        if (held >= 0) {
            characters.splice(held, 1)
        }
    })
}

/**
 * Inserts the stub `makeStub` builds before the live slot whose chaId is `anchorChaId` (at the end when it is null), the
 * anchor found at apply time. An anchor that is not live inserts nothing and its verify is false, so check A undoes the journal.
 */
export function insertionStep(db: Database, host: FastForwardHost, makeStub: () => Slot, anchorChaId: string | null): Step {
    const cell: Placed = { slot: undefined }
    return {
        apply() {
            const characters = db.characters
            const at = anchorChaId === null ? characters.length : characters.findIndex(slot => slotChaId(slot) === anchorChaId)
            if (at < 0) {
                return () => { }
            }
            cell.slot = installStub(db, host, makeStub, (list, stub) => {
                list.splice(at, 0, stub)
                return at
            })
            return () => removeInstalled(host, characters, cell.slot)
        },
        verify: () => cell.slot !== undefined && db.characters.indexOf(cell.slot) >= 0,
    }
}

/** Checks that the live chaId sequence is the membership target: a misplaced insertion fails check A. */
export function orderVerifyStep(db: Database, target: readonly string[]): Step {
    return {
        apply: () => () => { },
        verify: () => sameJsonValue(db.characters.map(slotChaId), [...target]),
    }
}
// ---- the unit path: a loaded character the peer changed, merged record by record ----

type Wanted = ReadonlyMap<string, Value>

/** Writes `list` into the live array `live` in place: elements that differ are replaced, the length follows. The undo restores the elements by reference. */
function writeArray(live: unknown[], list: readonly JsonValue[]): () => void {
    const before = live.slice()
    for (let index = 0; index < list.length; index++) {
        if (index >= live.length) {
            live.push(structuredClone(list[index]))
        } else if (!sameJsonValue(toPlainJson(live[index]), list[index])) {
            live[index] = structuredClone(list[index])
        }
    }
    if (live.length > list.length) {
        live.splice(list.length)
    }
    return () => {
        live.length = 0
        for (const item of before) {
            live.push(item)
        }
    }
}

/** Writes the keys of `wanted` that differ into `live` (undefined removes a key); `message` is written in place. The undo restores the prior values by reference. */
function writeValues(live: object, wanted: Wanted): () => void {
    const undos: Array<() => void> = []
    for (const [key, value] of wanted) {
        const current: unknown = Reflect.get(live, key)
        if (sameJsonValue(toPlainJson(current), value)) {
            continue
        }
        if (key === 'message' && Array.isArray(current) && Array.isArray(value)) {
            undos.push(writeArray(current, value))
            continue
        }
        const had = Object.hasOwn(live, key)
        const before: unknown = current
        if (value === undefined) {
            Reflect.deleteProperty(live, key)
        } else {
            Reflect.set(live, key, structuredClone(value))
        }
        undos.push(() => {
            if (had) {
                Reflect.set(live, key, before)
            } else {
                Reflect.deleteProperty(live, key)
            }
        })
    }
    return () => {
        for (const undo of undos.reverse()) {
            undo()
        }
    }
}

function valuesMatch(live: object, wanted: Wanted): boolean {
    for (const [key, value] of wanted) {
        if (!sameJsonValue(toPlainJson(Reflect.get(live, key)), value)) {
            return false
        }
    }
    return true
}

function valuesStep(live: object, wanted: Wanted): Step {
    return {
        apply: () => writeValues(live, wanted),
        verify: () => valuesMatch(live, wanted),
    }
}

const CORE_SKIP = new Set<string>(['chats', ...LORE_FIELDS, ...SCRIPT_FIELDS, ...DERIVED_COLD_FIELDS, ...VOLATILE_CHARACTER_FIELDS, 'lastInteraction', 'trashTime', 'chatPage'])
const WHOLE_SKIP = new Set<string>(['chats', ...DERIVED_COLD_FIELDS, ...VOLATILE_CHARACTER_FIELDS, 'lastInteraction', 'trashTime'])

/** The values a taken core writes: its fields and `firstMsgIndex`, and an undefined for each live core field it lacks. */
function coreWanted(slot: Slot, fields: JsonObject, firstMsgIndex: number): Map<string, Value> {
    const wanted = new Map<string, Value>(Object.entries(fields))
    wanted.set('firstMsgIndex', firstMsgIndex)
    for (const key of Object.keys(slot)) {
        if (!CORE_SKIP.has(key) && !wanted.has(key)) {
            wanted.set(key, undefined)
        }
    }
    return wanted
}

function bagWanted(slot: Slot, names: readonly string[], fields: JsonObject | null): Map<string, Value> {
    const wanted = new Map<string, Value>()
    for (const name of names) {
        wanted.set(name, fields !== null && Object.hasOwn(fields, name) ? fields[name] : undefined)
    }
    return wanted
}

function wholeWanted(slot: Slot, assembled: JsonObject): Map<string, Value> {
    const wanted = new Map<string, Value>()
    for (const [key, value] of Object.entries(assembled)) {
        if (!WHOLE_SKIP.has(key)) {
            wanted.set(key, value)
        }
    }
    for (const key of Object.keys(slot)) {
        if (!WHOLE_SKIP.has(key) && !wanted.has(key)) {
            wanted.set(key, undefined)
        }
    }
    return wanted
}

function chatWanted(chat: object, assembled: JsonObject): Map<string, Value> {
    const wanted = new Map<string, Value>(Object.entries(assembled))
    for (const key of Object.keys(chat)) {
        if (!(VOLATILE_CHAT_FIELDS as readonly string[]).includes(key) && !wanted.has(key)) {
            wanted.set(key, undefined)
        }
    }
    return wanted
}

function chatsOf(slot: Slot): unknown[] {
    const chats: unknown = Reflect.get(slot, 'chats')
    return Array.isArray(chats) ? chats : []
}

function chatIdOf(chat: unknown): string | undefined {
    const id: unknown = typeof chat === 'object' && chat !== null ? Reflect.get(chat, 'id') : undefined
    return typeof id === 'string' ? id : undefined
}

/** One place of the merged chat list: the live chat it keeps (taken content written into it) or the chat that is new here. */
interface ChatPlace {
    existing: object | null
    wanted: JsonObject | null
}

/**
 * The chat list of a character after the merge. A surviving chat object keeps its identity (content is written into
 * it); a chat new here is a copy of the peer's; a chat the merge dropped leaves the array. The `chats` array is
 * rearranged in place.
 */
function chatsStep(slot: Slot, places: readonly ChatPlace[]): Step {
    const writes = places.map(place => place.existing !== null && place.wanted !== null ? chatWanted(place.existing, place.wanted) : null)
    const fresh = places.map(place => place.existing === null && place.wanted !== null ? structuredClone(place.wanted) : null)
    return {
        apply() {
            const chats = chatsOf(slot)
            const before = chats.slice()
            const undos: Array<() => void> = []
            places.forEach((place, index) => {
                const wanted = writes[index]
                if (place.existing !== null && wanted !== null) {
                    undos.push(writeValues(place.existing, wanted))
                }
            })
            const ordered = places.map((place, index) => place.existing ?? fresh[index])
            const same = ordered.length === chats.length && ordered.every((chat, index) => chat === chats[index])
            if (!same) {
                chats.length = 0
                for (const chat of ordered) {
                    chats.push(chat)
                }
            }
            return () => {
                chats.length = 0
                for (const chat of before) {
                    chats.push(chat)
                }
                for (const undo of undos.reverse()) {
                    undo()
                }
            }
        },
        verify() {
            const chats = chatsOf(slot)
            return chats.length === places.length && places.every((place, index) => {
                const wanted = writes[index]
                if (place.existing !== null) {
                    return chats[index] === place.existing && (wanted === null || valuesMatch(place.existing, wanted))
                }
                return sameJsonValue(toPlainJson(chats[index]), fresh[index] ?? undefined)
            })
        },
    }
}

/** The units one record of an entry names. */
function unitsOfRecord(entry: ShardEntry, id: string): EntityUnit[] {
    const chatUnits = (chat: ChatEntry): EntityUnit[] => [
        { ref: chat.core, type: UNIT_TYPE.chatCore },
        ...chat.chunks.map((ref): EntityUnit => ({ ref, type: UNIT_TYPE.chatChunk })),
        ...(chat.alt ?? []).map((ref): EntityUnit => ({ ref, type: UNIT_TYPE.chatAlt })),
    ]
    const out: EntityUnit[] = []
    if (id === RECORD_CORE || id === RECORD_WHOLE) {
        out.push({ ref: entry.core, type: UNIT_TYPE.characterCore })
    }
    if ((id === RECORD_LORE || id === RECORD_WHOLE) && entry.lore !== null) {
        out.push({ ref: entry.lore, type: UNIT_TYPE.lore })
    }
    if ((id === RECORD_SCRIPTS || id === RECORD_WHOLE) && entry.scripts !== null) {
        out.push({ ref: entry.scripts, type: UNIT_TYPE.scripts })
    }
    if (id === RECORD_WHOLE) {
        entry.chats.forEach(chat => out.push(...chatUnits(chat)))
    } else if (id.startsWith('chat:')) {
        const chat = entry.chats.find(candidate => chatRecordId(candidate.cid) === id)
        if (chat !== undefined) {
            out.push(...chatUnits(chat))
        }
    }
    return out
}

/** Whether the core unit holds an absent list or a moved field in `f`, so the entry alone cannot describe the character. */
function coreSplit(source: { get(key: string): Uint8Array | undefined }, ref: Ref): boolean {
    const bytes = checkedBytes(source, ref)
    if (bytes === undefined) {
        return false
    }
    const parsed = readUnit(bytes, UNIT_TYPE.characterCore)
    if (parsed.status !== 'ok' && parsed.status !== 'stale') {
        return false
    }
    const body = parsed.value.body as { f?: object, a?: readonly unknown[] }
    return coreBodyIsSplit(body)
}

function digestsOf(units: ReadonlyMap<string, { key: string, digest?: string }>): Map<string, string> {
    const out = new Map<string, string>()
    for (const unit of units.values()) {
        if (unit.digest !== undefined) {
            out.set(unit.key, unit.digest)
        }
    }
    return out
}

/** The record an entity unit belongs to, by its identity; null for the asset and inlay lists. */
function recordOfIdentity(identity: string, u: string): string | null {
    const own = `char:${u}:`
    if (identity.startsWith(own)) {
        const part = identity.slice(own.length)
        return part === 'core' ? RECORD_CORE : part === 'lore' ? RECORD_LORE : part === 'scripts' ? RECORD_SCRIPTS : null
    }
    const chat = `chat:${u}:`
    if (identity.startsWith(chat)) {
        const match = /^(.*):(core|chunk:\d+|alt:\d+)$/.exec(identity.slice(chat.length))
        return match === null ? null : chatRecordId(match[1])
    }
    return null
}

function sameTokenList(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

interface UnitContext {
    db: Database
    old: PreviousEncoding
    next: PreviousEncoding
    target: StoredTree
    host: FastForwardHost
    env: KeyEnv
    lists: ListDerivation
    fresh: (slot: Slot, options: VerdictOptions) => FreshEntry | 'unknown'
    replyOwners: ReadonlySet<string>
    writing: WritingSet
    baseDigests: Map<string, string>
    theirsDigests: Map<string, string>
    collect: boolean
    answers: ConflictAnswers | undefined
    newId: () => string
}

type UnitResult =
    | { kind: 'park', reason: string }
    | { kind: 'need', units: EntityUnit[] }
    | { kind: 'wait', waits: WaitOn }
    | { kind: 'conflict', conflicts: ConflictRecord[] }
    | { kind: 'ok', steps: Step[], guard: GuardEntry[], oracle: Array<() => boolean>, defers: DeferClass[], marked: boolean, restore: boolean }

/** The fingerprint of a whole character: every record's content, by id. */
function entryFingerprint(entry: ShardEntry, digestOf: ((key: string) => string | undefined) | undefined, splitCore: boolean): string {
    const refs = recordRefs(entry, { splitCore })
    return valueFingerprint([...refs].map(([id, tokens]) => [id, fingerprintOf(tokens, digestOf)]))
}

/** A conflict row of a delete: two choices, and the edited version preselected (the person never loses an edit by pressing Apply). */
function deleteRow(input: { id: string, label: ConflictRecord['label'], row: 'deletedThere' | 'deletedHere', fingerprint: ConflictRecord['fingerprint'], legacy: string }): ConflictRecord {
    return {
        id: input.id, label: input.label, choices: ['mine', 'theirs'], keepBoth: null,
        preselect: input.row === 'deletedThere' ? 'mine' : 'theirs', fingerprint: input.fingerprint, legacy: input.legacy,
    }
}

/** The conflict row of a config field both sides changed: the whole values, the peer's tree kept as a restore point by "both". */
function configConflictRecord(name: string, mineValue: Value, theirsValue: Value, choices: readonly ConflictChoice[] = ['mine', 'theirs', 'both']): ConflictRecord {
    return {
        id: `config:${name}`, label: { kind: 'setting', name }, choices, keepBoth: 'restore-point', preselect: 'both',
        fingerprint: { mine: valueFingerprint(mineValue), theirs: valueFingerprint(theirsValue) }, legacy: `config:${name}`,
    }
}

/**
 * A loaded character the peer changed. Each record (core, lore, scripts, chat, chat list, view) is decided from
 * what this page changed against the acknowledged encoding and what the peer changed; taken content is written into
 * the live objects, which keep their identity. A record both sides changed differently is a conflict and parks.
 */
function unitPath(ctx: UnitContext, slot: Slot, baseEntry: ShardEntry, theirsEntry: ShardEntry, mineMoved: MovedFields, replyOwner: boolean): UnitResult {
    const chaId = slotChaId(slot)
    const where = `character ${theirsEntry.u}`
    const mine = ctx.fresh(slot, { env: ctx.env, lists: ctx.lists, previous: ctx.old })
    if (mine === 'unknown') {
        return { kind: 'park', reason: 'character:unknown' }
    }
    const theirsSplit = coreSplit(ctx.target.source, theirsEntry.core)
    const baseSide: RecordSide = { entry: baseEntry, digestOf: key => ctx.baseDigests.get(key) }
    const mineSide: RecordSide = { entry: mine.entry, splitCore: mine.splitCore, digestOf: key => mine.digests.get(key) ?? ctx.baseDigests.get(key) }
    const theirsSide: RecordSide = { entry: theirsEntry, splitCore: theirsSplit, digestOf: key => ctx.theirsDigests.get(key) }
    const records = classifyCharacterRecords({ base: baseSide, mine: mineSide, theirs: theirsSide })
    const whole = records.whole

    // The units the decision reads: every unit of a record the peer changed, and the lists the peer's entry changed.
    const need: EntityUnit[] = []
    for (const id of records.theirsChanged) {
        need.push(...unitsOfRecord(theirsEntry, id))
    }
    if (keyOfRef(theirsEntry.al) !== keyOfRef(baseEntry.al)) {
        need.push({ ref: theirsEntry.al, type: UNIT_TYPE.assetList })
    }
    if (theirsEntry.il !== null && (baseEntry.il === null || keyOfRef(theirsEntry.il) !== keyOfRef(baseEntry.il))) {
        need.push({ ref: theirsEntry.il, type: UNIT_TYPE.inlayList })
    }
    const missing = need.filter(unit => checkedBytes(ctx.target.source, unit.ref) === undefined)
    if (missing.length > 0) {
        return { kind: 'need', units: missing }
    }

    // The wait rule: a record the peer changed that a send writes waits for the send, whatever it was decided to be.
    const sending = ctx.writing.chars.has(chaId) || ctx.replyOwners.has(chaId)
    const waits: WaitOn = { chars: [], chats: [], conversations: [] }
    for (const id of records.theirsChanged) {
        if (id.startsWith('chat:') && ctx.writing.chats.get(chaId)?.has(id.slice('chat:'.length)) === true) {
            waits.chats.push([chaId, id.slice('chat:'.length)])
        } else if (sending && (id === RECORD_CORE || id === RECORD_LORE || id === RECORD_SCRIPTS || id === RECORD_WHOLE)) {
            waits.chars.push(chaId)
        }
    }
    if (waits.chars.length > 0 || waits.chats.length > 0) {
        return { kind: 'wait', waits }
    }
    // Every record both sides changed is a row; an answer whose fingerprints still match settles it.
    const mineRefs = recordRefs(mine.entry, { whole })
    const theirsRefs = recordRefs(theirsEntry, { whole })
    const characterName = String(Reflect.get(slot, 'name') ?? '')
    const chatNameOf = (cid: string): string => {
        const live = chatsOf(slot).find(chat => chatIdOf(chat) === cid)
        const liveName: unknown = typeof live === 'object' && live !== null ? Reflect.get(live, 'name') : undefined
        if (typeof liveName === 'string') {
            return liveName
        }
        const chatEntry = theirsEntry.chats.find(candidate => candidate.cid === cid)
        const assembled = chatEntry === undefined ? null : assembleChatEntry(chatEntry, ctx.target.source, `${where} chat ${cid}`)
        return isJsonObject(assembled) && typeof assembled.name === 'string' ? assembled.name : cid
    }
    const recordOf = (decision: Extract<RecordDecision, { kind: 'conflict' }>): ConflictRecord => {
        const isChat = decision.id.startsWith('chat:')
        const fingerprint = {
            mine: fingerprintOf(mineRefs.get(decision.id), mineSide.digestOf),
            theirs: fingerprintOf(theirsRefs.get(decision.id), theirsSide.digestOf),
        }
        const legacy = `conflict:char:${chaId}:${decision.id}`
        if (isChat && decision.conflict !== 'both') {
            const cid = decision.id.slice('chat:'.length)
            return deleteRow({
                id: `char:${chaId}:${decision.id}:${decision.conflict}`, row: decision.conflict, fingerprint, legacy,
                label: { kind: decision.conflict === 'deletedThere' ? 'chatDeletedThere' : 'chatDeletedHere', character: characterName, chat: chatNameOf(cid) },
            })
        }
        return {
            id: `char:${chaId}:${decision.id}`,
            label: isChat
                ? { kind: 'chat', character: characterName, chat: chatNameOf(decision.id.slice('chat:'.length)) }
                : { kind: decision.id === RECORD_LORE ? 'lore' : decision.id === RECORD_SCRIPTS ? 'scripts' : decision.id === RECORD_WHOLE ? 'whole' : 'core', character: characterName },
            choices: ['mine', 'theirs', 'both'], keepBoth: isChat ? 'copy' : 'restore-point', preselect: 'both', fingerprint, legacy,
        }
    }
    const resolved = new Map<string, ConflictChoice>()
    const asked: ConflictRecord[] = []
    for (const decision of records.decisions) {
        if (decision.kind !== 'conflict') {
            continue
        }
        const record = recordOf(decision)
        if (!ctx.collect) {
            return { kind: 'park', reason: record.legacy }
        }
        const choice = answerFor(ctx.answers, record)
        if (choice === undefined) {
            asked.push(record)
        } else {
            resolved.set(decision.id, choice)
        }
    }
    if (asked.length > 0) {
        return { kind: 'conflict', conflicts: asked }
    }

    const steps: Step[] = []
    const defers: DeferClass[] = ['d2']
    const taken = new Map<string, true>()
    // Chats an answer keeps in the list (a removed chat that the edited side keeps), and chats whose version here becomes a copy.
    const keepCids = new Set<string>()
    const copies: string[] = []
    let restore = false
    for (const decision of records.decisions) {
        if (decision.kind === 'take') {
            taken.set(decision.id, true)
            continue
        }
        if (decision.kind !== 'conflict') {
            continue
        }
        const choice = resolved.get(decision.id)
        const isChat = decision.id.startsWith('chat:')
        const cid = decision.id.slice('chat:'.length)
        if (decision.conflict === 'deletedThere' && isChat) {
            if (choice === 'mine') {
                keepCids.add(cid)
            } else {
                taken.set(decision.id, true)
            }
        } else if (decision.conflict === 'deletedHere' && isChat) {
            if (choice === 'theirs') {
                keepCids.add(cid)
                taken.set(decision.id, true)
            }
        } else if (choice === 'theirs' || (choice === 'both' && isChat)) {
            taken.set(decision.id, true)
        }
        if (choice === 'both') {
            if (isChat) {
                copies.push(cid)
            } else {
                restore = true
            }
        }
    }
    const baseCids = baseEntry.chats.map(chat => chat.cid)
    const mineCids = mine.entry.chats.map(chat => chat.cid)
    const theirsCids = theirsEntry.chats.map(chat => chat.cid)
    let final: string[] = mineCids

    if (whole) {
        if (taken.has(RECORD_WHOLE)) {
            const assembled = assembleCharacter(theirsEntry, ctx.target.source)
            steps.push(valuesStep(slot, wholeWanted(slot, assembled)))
            const chatJson = Array.isArray(assembled.chats) ? assembled.chats : []
            const live = chatsOf(slot)
            steps.push(chatsStep(slot, chatJson.map((chat, index): ChatPlace => {
                const existing: unknown = live[index]
                return { existing: typeof existing === 'object' && existing !== null ? existing : null, wanted: isJsonObject(chat) ? chat : null }
            })))
            steps.push(movedStep(slot, 'chatPage', theirsEntry.chatPage))
        }
    } else {
        if (taken.has(RECORD_CORE)) {
            const body = readCheckedUnit(ctx.target.source, theirsEntry.core, UNIT_TYPE.characterCore, `${where} core`) as ContentBody
            steps.push(valuesStep(slot, coreWanted(slot, readObjectField(body, 'f', `${where} core`), theirsEntry.firstMsgIndex)))
        }
        if (taken.has(RECORD_LORE)) {
            const fields = theirsEntry.lore === null ? null
                : readObjectField(readCheckedUnit(ctx.target.source, theirsEntry.lore, UNIT_TYPE.lore, `${where} lore`) as ContentBody, 'f', `${where} lore`)
            steps.push(valuesStep(slot, bagWanted(slot, LORE_FIELDS, fields)))
        }
        if (taken.has(RECORD_SCRIPTS)) {
            const fields = theirsEntry.scripts === null ? null
                : readObjectField(readCheckedUnit(ctx.target.source, theirsEntry.scripts, UNIT_TYPE.scripts, `${where} scripts`) as ContentBody, 'f', `${where} scripts`)
            steps.push(valuesStep(slot, bagWanted(slot, SCRIPT_FIELDS, fields)))
        }
        const chatTaken = [...taken.keys()].some(id => id.startsWith('chat:'))
        if (chatTaken || records.theirsChanged.has(RECORD_CHAT_LIST) || keepCids.size > 0 || copies.length > 0) {
            final = mergeChatList({ base: baseCids, mine: mineCids, theirs: theirsCids, keep: keepCids })
            const live = chatsOf(slot)
            const places = final.map((cid): ChatPlace => {
                const existing = live.find(chat => chatIdOf(chat) === cid)
                const chatEntry = theirsEntry.chats.find(candidate => candidate.cid === cid)
                const take = taken.has(chatRecordId(cid)) || existing === undefined
                const wanted = take && chatEntry !== undefined ? assembleChatEntry(chatEntry, ctx.target.source, `${where} chat ${cid}`) : null
                return { existing: typeof existing === 'object' && existing !== null ? existing : null, wanted: isJsonObject(wanted) ? wanted : null }
            })
            // Keep both: this page's version of each chat becomes a copy at the top of the owner's list; the original id holds the peer's.
            const names = new Set<string>(places.map((place) => {
                const name: unknown = place.wanted !== null ? place.wanted.name : place.existing !== null ? Reflect.get(place.existing, 'name') : undefined
                return typeof name === 'string' ? name : ''
            }))
            const copyPlaces: ChatPlace[] = []
            for (const cid of copies) {
                const original = toPlainJson(live.find(chat => chatIdOf(chat) === cid))
                if (!isJsonObject(original)) {
                    return { kind: 'park', reason: `conflict:char:${chaId}:chat:${cid}` }
                }
                const copy = makeChatCopy(original, names, ctx.newId())
                names.add(String(copy.name))
                copyPlaces.push({ existing: null, wanted: copy })
            }
            steps.push(chatsStep(slot, [...copyPlaces, ...places]))
            final = [...copyPlaces.map(place => String(place.wanted?.id)), ...final]
        }
        if (records.theirsChanged.has(RECORD_CHAT_LIST) || records.theirsChanged.has(RECORD_VIEW) || copies.length > 0 || keepCids.size > 0) {
            const view = decideView({
                baseList: baseCids, mineList: mineCids, theirsList: theirsCids,
                base: baseEntry.chatPage, mine: mine.entry.chatPage, theirs: theirsEntry.chatPage, final, replyOwner,
            })
            if (view.defer) {
                defers.push('d1')
            }
            if (view.chatPage !== mine.entry.chatPage) {
                steps.push(movedStep(slot, 'chatPage', view.chatPage))
            }
        }
    }

    // The moved fields that follow their own rule: the larger `lastInteraction`, the three-way `trashTime` (a trash against an edit merges).
    const moved = classifyMovedFields(movedFieldsOf(baseEntry), mineMoved, movedFieldsOf(theirsEntry), { inUse: false, replyOwner })
    for (const name of ['lastInteraction', 'trashTime'] as const) {
        const decision = moved[name]
        if (decision.kind === 'take' || decision.kind === 'merge') {
            steps.push(movedStep(slot, name, decision.value))
        }
    }

    // Guard entries: only the units of the records taken from the peer.
    const guard: GuardEntry[] = []
    const theirsIdentities = identitiesOfEntry(theirsEntry)
    for (const [identity, key] of identitiesOfEntry(baseEntry)) {
        const record = recordOfIdentity(identity, baseEntry.u)
        const held = ctx.old.units.get(identity)
        if (record !== null && held?.digest !== undefined && theirsIdentities.get(identity) !== key && (taken.has(whole ? RECORD_WHOLE : record))) {
            guard.push({ kind: 'unit', identity, digest: held.digest })
        }
    }

    // The oracle: a fresh encode of the live character over the peer's tree names the peer's units for every taken record.
    // A kept chat or a keep-both copy makes the list differ from the peer's on purpose, so the list is not compared then.
    const listDiffers = keepCids.size > 0 || copies.length > 0
    const checked = [...taken.keys()].filter(id => id !== RECORD_VIEW && !(listDiffers && id === RECORD_CHAT_LIST))
    const oracle = [(): boolean => {
        const after = ctx.fresh(slot, { env: ctx.env, lists: ctx.lists, previous: ctx.next })
        if (after === 'unknown') {
            return false
        }
        const got = recordRefs(after.entry, { whole })
        const want = recordRefs(theirsEntry, { whole })
        return checked.every(id => sameTokenList(got.get(id), want.get(id)))
    }]

    // Marked: a record kept from this page, and the owner of a keep-both copy, must be written by the next pass.
    const unresolved = changedRecords(recordRefs(baseEntry, { whole }), recordRefs(mine.entry, { whole })).size > 0
    return { kind: 'ok', steps, guard, oracle, defers, marked: unresolved || copies.length > 0, restore }
}

const UNIT_PATH_REASONS: readonly string[] = ['in-use', 'body-dirty', 'resident-id', 'unsaved-view', 'trash-in-use']

export function prepareFastForward(input: PrepareInput): Prepared {
    const { db, old, target, next, host } = input
    const baseObjects = old.objects
    const nextObjects = next.objects
    const baseConfig = baseObjects?.config
    const theirsConfig = nextObjects?.config
    if (baseObjects === undefined || nextObjects === undefined || baseConfig === undefined || theirsConfig === undefined
        || baseObjects.manifest === undefined || nextObjects.manifest === undefined) {
        return { kind: 'park', reason: 'no-base' }
    }
    const steps: Step[] = []
    const guard: GuardEntry[] = []
    const defers = new Set<DeferClass>()
    const needDefer = (wanted: DeferClass): void => {
        defers.add(wanted)
    }
    const parked = (reason: string): Prepared => ({ kind: 'park', reason })
    const mineConfig = configFields(db)
    const digestCache: { base?: Map<string, string>, theirs?: Map<string, string> } = {}
    const baseDigests = (): Map<string, string> => digestCache.base ??= digestsOf(old.units)
    const theirsDigests = (): Map<string, string> => digestCache.theirs ??= digestsOf(next.units)

    // Config, outside the two switchable records.
    const recordFields = new Set<string>([
        ...PRESET_RECORD_FIELDS, 'botPresetsId', 'personas', 'selectedPersona', ...PERSONA_RECORD_FIELDS, CHAR_META,
    ])
    const config = classifyConfig(baseConfig, mineConfig, theirsConfig, recordFields)
    const collect = input.collect === true
    const conflicts: ConflictRecord[] = []
    /** Set when an answer keeps both versions of a record that is not a chat: the peer's tree enters `retained`. */
    let restorePoint = false
    /** A conflict row: the answer that still matches, a park where the page cannot ask, or the row that asks. */
    const settle = (record: ConflictRecord): { kind: 'park' } | { kind: 'asked' } | { kind: 'answered', choice: ConflictChoice } => {
        if (!collect) {
            return { kind: 'park' }
        }
        const choice = answerFor(input.answers, record)
        if (choice === undefined) {
            conflicts.push(record)
            return { kind: 'asked' }
        }
        return { kind: 'answered', choice }
    }
    const takeField = (name: string, value: Value): void => {
        const step = fieldStep(db, name, value)
        if (name === 'utilityAssistants') {
            // A peer's change to the assistant list may turn reading off, switch it off and on again, or remove an assistant:
            // conversation-long grants survive only for assistants the list now holds as readable, reading and under the epoch the
            // grant was made under. Any failure ends every grant.
            step.after = () => {
                try {
                    const reading = new Map<string, string>()
                    for (const view of readAssistants(Reflect.get(db, 'utilityAssistants'))) {
                        if (view.readable && view.readsAppData && view.id !== null && view.readsEpoch !== null) {
                            reading.set(view.id, view.readsEpoch)
                        }
                    }
                    retainConversationGrants((id, readsEpoch) => reading.get(id) === readsEpoch)
                } catch {
                    retainConversationGrants(() => false)
                }
            }
        }
        steps.push(step)
        guard.push({ kind: 'field', path: name, before: Object.hasOwn(baseConfig, name) ? baseConfig[name] : undefined, expected: value })
    }
    for (const name of config.park) {
        const mineValue = Object.hasOwn(mineConfig, name) ? mineConfig[name] : undefined
        const theirsValue = Object.hasOwn(theirsConfig, name) ? theirsConfig[name] : undefined
        const record = configConflictRecord(name, mineValue, theirsValue)
        const verdict = settle(record)
        if (verdict.kind === 'park') {
            return parked(record.legacy)
        }
        if (verdict.kind === 'answered') {
            if (verdict.choice === 'theirs') {
                takeField(name, theirsValue)
            } else if (verdict.choice === 'both') {
                restorePoint = true
            }
        }
    }
    for (const [name, value] of config.take) {
        takeField(name, value)
    }

    // The two switchable records, each decided whole.
    const records: Array<{ ops: SwitchOps, list: string, id: string, fields: readonly string[], lockFields?: readonly string[], baseList: readonly JsonValue[] | undefined, theirsList: readonly JsonValue[] | undefined, unitIdentities: boolean }> = [
        {
            ops: host.presetOps(), list: 'botPresets', id: 'botPresetsId', fields: PRESET_RECORD_FIELDS,
            lockFields: PRESET_LOCK_FIELDS, baseList: baseObjects.presets, theirsList: nextObjects.presets, unitIdentities: true,
        },
        { ops: PERSONA_OPS, list: 'personas', id: 'selectedPersona', fields: PERSONA_RECORD_FIELDS, baseList: undefined, theirsList: undefined, unitIdentities: false },
    ]
    for (const record of records) {
        const names = [record.id, ...record.fields, ...(record.unitIdentities ? [] : [record.list])]
        const sideFields = record.unitIdentities ? record.fields : PERSONA_RECORD_FIELDS
        const base = sideOf(baseConfig, record.list, record.id, record.baseList, sideFields, record.lockFields)
        const theirs = sideOf(theirsConfig, record.list, record.id, record.theirsList, sideFields, record.lockFields)
        const presetKeysChanged = record.unitIdentities && !sameKeyLists(baseObjects.manifest.fixed.presets, nextObjects.manifest.fixed.presets)
        const changed = presetKeysChanged || !sameJsonValue(base.id, theirs.id) || !sameJsonValue(base.working, theirs.working)
            || (!record.unitIdentities && !sameJsonValue(base.list, theirs.list))
        if (!changed) {
            continue
        }
        if (record.unitIdentities && (record.baseList === undefined || record.theirsList === undefined)) {
            return parked('no-base-presets')
        }
        const mineList = record.unitIdentities
            ? (Array.isArray(db.botPresets) ? db.botPresets.map(item => toPlainJson(item) ?? null) : [])
            : sideOf(mineConfig, record.list, record.id, undefined, sideFields).list
        const mine: SwitchSide = { list: mineList, id: mineConfig[record.id], working: pickFields(mineConfig, sideFields) }
        if (record.lockFields !== undefined) {
            mine.locks = pickFields(mineConfig, record.lockFields)
        }
        const decision = decideSwitch(base, mine, theirs, record.ops)
        let value: SwitchSide
        if (decision.kind === 'park') {
            const rowId = record.unitIdentities ? 'presets' : 'personas'
            const row: ConflictRecord = {
                id: rowId, label: { kind: rowId }, choices: ['mine', 'theirs', 'both'], keepBoth: 'restore-point', preselect: 'both',
                fingerprint: {
                    mine: valueFingerprint({ list: [...mine.list], id: mine.id ?? null, working: mine.working }),
                    theirs: valueFingerprint({ list: [...theirs.list], id: theirs.id ?? null, working: theirs.working }),
                },
                legacy: `${record.list}:${decision.reason}`,
            }
            const verdict = settle(row)
            if (verdict.kind === 'park') {
                return parked(row.legacy)
            }
            if (verdict.kind === 'asked') {
                continue
            }
            if (verdict.choice === 'both') {
                restorePoint = true
            }
            if (verdict.choice !== 'theirs') {
                continue
            }
            value = theirs
        } else if (decision.kind === 'take') {
            value = decision.value
        } else {
            continue
        }
        needDefer('d1')
        steps.push(fieldStep(db, record.list, [...value.list]))
        steps.push(fieldStep(db, record.id, value.id))
        for (const name of sideFields) {
            steps.push(fieldStep(db, name, Object.hasOwn(value.working, name) ? value.working[name] : undefined))
        }
        for (const name of names) {
            const before = Object.hasOwn(baseConfig, name) ? baseConfig[name] : undefined
            const expected = Object.hasOwn(theirsConfig, name) ? theirsConfig[name] : undefined
            if (!sameJsonValue(before, expected)) {
                guard.push({ kind: 'field', path: name, before, expected })
            }
        }
        if (record.unitIdentities) {
            nextObjects.manifest.fixed.presets.forEach((ref, index) => {
                const held = old.units.get(`preset:${index}`)
                if (held?.digest !== undefined && held.key !== keyOfRef(ref)) {
                    guard.push({ kind: 'unit', identity: `preset:${index}`, digest: held.digest })
                }
            })
        }
    }

    // Task presets are not taken.
    if (!sameKeyLists(baseObjects.manifest.fixed.taskPresets, nextObjects.manifest.fixed.taskPresets)) {
        return parked('task-presets')
    }

    // Utility workspaces: the list is taken whole, and only while this page's list still encodes to exactly the
    // acknowledged units, so nothing changed here is ever replaced. It is taken at once, also while a reply here uses one.
    const oracle: Array<() => boolean> = []
    if (!sameKeyLists(baseObjects.manifest.fixed.workspaces, nextObjects.manifest.fixed.workspaces)) {
        const match = input.workspacesMatch ?? ((live: Database, against: PreviousEncoding) =>
            workspacesMatch(live, against, { env: input.env, lists: input.lists, seq: 0, createdAt: 0, previous: against }))
        const seam = host.workspaces
        if (seam === undefined || !match(db, old)) {
            return parked('workspaces')
        }
        steps.push(workspaceStep(db, old, target, seam))
        oracle.push(() => match(db, next))
        // A stale writer that puts back the earlier list writes a replaced or deleted file's old text under its identity.
        // A file without a digest gets no entry (it did not read at the boot, so this page holds no text to write back, and
        // an entry without a digest matches every save that does not write the file), and a workspace record none: a unit
        // that names other units is never in a plan's written units, so its entry could not match.
        for (const [identity, unit] of old.units) {
            if (identity.startsWith(IDENTITY_WORKSPACE_FILE) && unit.digest !== undefined && next.units.get(identity)?.key !== unit.key) {
                guard.push({ kind: 'unit', identity, digest: unit.digest })
            }
        }
    }

    // Saved Utility conversations: a peer change to one changes its page's key. The merge takes what this page did not
    // change and asks about the rest, or parks where it cannot ask; a change to one a reply is running in makes the whole
    // run wait (the merge then takes and drops nothing). The writer parameters are those of this build unless a test names
    // the peer's.
    const conversationWaits: string[] = []
    /** Units of a taken conversation the peer's source lacks: they are read and the run decides again. */
    const conversationNeeds: EntityUnit[] = []
    if (!sameKeyLists(baseObjects.manifest.fixed.utilityConversations, nextObjects.manifest.fixed.utilityConversations)) {
        const merged = mergeConversations({
            db, old, target, next, host: host.conversations, params: { ...DEFAULT_CONVERSATION_PARAMS, ...input.conversationParams },
            collect, answers: input.answers, newId: input.newId ?? v4,
        })
        if (merged.kind === 'park') {
            return parked('conversations')
        }
        if (merged.kind === 'wait') {
            conversationWaits.push(...merged.ids)
        } else if (merged.kind === 'need') {
            conversationNeeds.push(...merged.units)
        } else if (merged.kind === 'conflict') {
            conflicts.push(...merged.conflicts)
        } else {
            steps.push(...merged.steps)
            guard.push(...merged.guard)
        }
    }

    // Statics, by key.
    if (old.units.get('statics')?.key !== next.units.get('statics')?.key) {
        const decision = mergeStatics(baseObjects.statics?.value, liveField(db, 'statics'), nextObjects.statics?.value)
        if (decision.kind === 'park') {
            return parked(decision.reason)
        }
        if (decision.kind === 'take' || decision.kind === 'merge') {
            steps.push(fieldStep(db, 'statics', decision.value))
            const held = old.units.get('statics')
            if (decision.kind === 'take' && held?.digest !== undefined) {
                guard.push({ kind: 'unit', identity: 'statics', digest: held.digest })
            }
        }
    }

    // Loadouts, whole.
    if (old.units.get('loadouts')?.key !== next.units.get('loadouts')?.key) {
        const bytes = checkedBytes(target.source, target.manifest.fixed.loadouts)
        const parsed = bytes === undefined ? null : readUnit(bytes, UNIT_TYPE.loadouts)
        const items = parsed !== null && (parsed.status === 'ok' || parsed.status === 'stale') ? (parsed.value.body as ContentBody).items : undefined
        const mineItems = (Array.isArray(db.loadouts) ? db.loadouts : []).map(item => toPlainJson(item) ?? null)
        const heldDigest = old.units.get('loadouts')?.digest
        if (!Array.isArray(items) || heldDigest === undefined) {
            return parked('loadouts')
        }
        let takeLoadouts = true
        if (unitDigest(encodeUnit(UNIT_TYPE.loadouts, { v: 1, items: mineItems })) !== heldDigest) {
            const row: ConflictRecord = {
                id: 'loadouts', label: { kind: 'loadouts' }, choices: ['mine', 'theirs', 'both'], keepBoth: 'restore-point', preselect: 'both',
                fingerprint: { mine: valueFingerprint(mineItems), theirs: valueFingerprint(items) }, legacy: 'loadouts',
            }
            const verdict = settle(row)
            if (verdict.kind === 'park') {
                return parked(row.legacy)
            }
            takeLoadouts = verdict.kind === 'answered' && verdict.choice === 'theirs'
            if (verdict.kind === 'answered' && verdict.choice === 'both') {
                restorePoint = true
            }
        }
        if (takeLoadouts) {
            steps.push(fieldStep(db, 'loadouts', items))
            guard.push({ kind: 'unit', identity: 'loadouts', digest: heldDigest })
        }
    }

    // Chat drafts, one whole set: take theirs when this page's set is the base's, keep mine when theirs is the base's, park
    // when both changed. An absent unit is an empty set. Entries not yet flushed are not in `db` and are not "mine".
    if (old.units.get('chatDrafts')?.key !== next.units.get('chatDrafts')?.key) {
        const baseHeld = old.units.has('chatDrafts')
        let theirsItems: JsonValue[] = []
        if (target.manifest.fixed.chatDrafts !== undefined) {
            const bytes = checkedBytes(target.source, target.manifest.fixed.chatDrafts)
            const parsed = bytes === undefined ? null : readUnit(bytes, UNIT_TYPE.chatDrafts)
            const chats = parsed !== null && (parsed.status === 'ok' || parsed.status === 'stale') ? (parsed.value.body as ContentBody).chats : undefined
            if (!Array.isArray(chats)) {
                return parked('chat-drafts')
            }
            theirsItems = chats
        }
        let mineItems: JsonValue[]
        try {
            mineItems = (Array.isArray(db.chatDrafts) ? db.chatDrafts : []).map(item => toPlainJson(item) ?? null)
        } catch {
            return parked('chat-drafts')
        }
        const heldDigest = old.units.get('chatDrafts')?.digest
        const mineUnchanged = baseHeld
            ? heldDigest !== undefined && unitDigest(encodeUnit(UNIT_TYPE.chatDrafts, chatDraftsBody(mineItems))) === heldDigest
            : mineItems.length === 0
        if (!mineUnchanged) {
            return parked('chat-drafts')
        }
        const taken = theirsItems.length === 0 ? undefined : theirsItems
        steps.push(fieldStep(db, 'chatDrafts', taken))
        // With a base unit the stale writer is caught by digest. Without one no digest was ever held, so the live field is compared.
        guard.push(baseHeld && heldDigest !== undefined
            ? { kind: 'unit', identity: 'chatDrafts', digest: heldDigest }
            : { kind: 'field', path: 'chatDrafts', before: undefined, expected: taken })
    }
    // The order: characterOrder by its own rule, membership in its domain.
    const baseEntries = entriesOf(old)
    const theirsEntries = entriesOf(next)
    const baseOrder = baseObjects.order
    const theirsOrder = nextObjects.order
    const order = classifyCharacterOrder(baseOrder.characterOrder, liveField(db, 'characterOrder'), theirsOrder.characterOrder)
    if (order.kind === 'park') {
        return parked('character-order')
    }
    // The order value after the decision: a kept character that the order names nowhere is appended below (`completeOrder`).
    let orderValue: Value = order.kind === 'take' || order.kind === 'merge' ? order.value : liveField(db, 'characterOrder')
    let orderWritten = order.kind === 'take' || order.kind === 'merge'
    const keptCharacters: KeptCharacter[] = []
    const baseMembers = membersOf(baseOrder, baseEntries)
    const theirsMembers = membersOf(theirsOrder, theirsEntries)
    if (baseMembers === null || theirsMembers === null) {
        return parked('order')
    }
    const slots: Slot[] = Array.isArray(db.characters) ? db.characters : []
    const seen = new Map<string, number>()
    const mineMembers: Member[] = slots.map((slot) => {
        const chaId = slotChaId(slot)
        const occurrence = seen.get(chaId) ?? 0
        seen.set(chaId, occurrence + 1)
        return { chaId, u: old.entities.get(`${chaId}#${occurrence}`) ?? '' }
    })
    // The residency id test applies whether or not archiving is on: a stub stands for an id only when the id is usable and unshared.
    const residentU = residentSetOf({ entries: [...theirsEntries.values()], config: { ...theirsConfig, archiveCharacters: true }, plugins: [] })
    const residentChaIds = new Set([...theirsEntries.values()].filter(entry => residentU.has(entry.u)).map(entry => entry.chaId))
    // A removed character's residency is that of its own acknowledged entry, which the peer's entries no longer hold.
    const residentBase = residentSetOf({ entries: [...baseEntries.values()], config: { ...baseConfig, archiveCharacters: true }, plugins: [] })
    const fresh = input.fresh ?? freshEntry
    const writing = host.writingTargets()
    const waits: WaitOn = { chars: [], chats: [], conversations: conversationWaits }
    const sendingSet = (chaId: string): boolean => writing.chars.has(chaId) || input.replyOwners.has(chaId)
    const membershipSteps: Step[] = []
    const removedSlots = new Set<Slot>()
    const replacedBy = new Map<Slot, Placed>()
    const needUnits: EntityUnit[] = [...conversationNeeds]
    const marked: string[] = []
    /** The characters this page removed whose peer-side change a row already decided (collect mode). */
    const handledHere = new Set<string>()
    let ordered: string[] | null = null
    /** The chaIds of the characters an out-of-domain append adds, as the meta field's result set needs them. */
    const appendedIds: unknown[] = []
    const inDomain = membershipInDomain(baseMembers, mineMembers, theirsMembers)
    if (!inDomain) {
        const membership = classifyMembership(baseMembers, mineMembers, theirsMembers, chaId => residentChaIds.has(chaId))
        if (membership.kind === 'park') {
            return parked(`membership:${membership.reason}`)
        }
        if (membership.kind === 'append') {
            needDefer('d2')
            for (const member of membership.members) {
                const entry = theirsEntries.get(member.u)
                if (entry === undefined) {
                    return parked('membership:no-entry')
                }
                if (typeof entry.chaId !== 'string') {
                    return parked('membership:no-entry')
                }
                appendedIds.push(entry.chaId)
                const cell: Placed = { slot: undefined }
                steps.push({
                    apply() {
                        const characters = db.characters
                        cell.slot = installStub(db, host, () => stubSlotOf(entry), (list, stub) => list.push(stub) - 1)
                        return () => removeInstalled(host, characters, cell.slot)
                    },
                    verify: () => cell.slot !== undefined && db.characters.indexOf(cell.slot) >= 0 && Reflect.get(cell.slot, 'coldstorage') === entry.u,
                })
            }
        }
    } else {
        const membership = mergeMembership(baseMembers, mineMembers, theirsMembers, chaId => residentChaIds.has(chaId))
        if (membership.kind === 'park') {
            return parked(`membership:${membership.reason}`)
        }
        // The characters an answer keeps in the list: a character the peer removed that this page edited (keep mine), and one
        // this page removed that the peer edited (keep theirs).
        const keep = new Set<string>()
        const removals: Slot[] = []
        if (collect) {
            // A character this page removed and the peer changed: a row when the peer edited it, else the deletion stands.
            for (const [u, theirsEntry] of theirsEntries) {
                const baseEntry = baseEntries.get(u)
                if (baseEntry === undefined || sameJsonValue(baseEntry, theirsEntry) || mineMembers.some(member => member.u === u)) {
                    continue
                }
                handledHere.add(u)
                const row = decideDeleteRow({
                    side: 'here', inDomain: true, resident: residentBase.has(u),
                    edited: editedThereForDelete({ entry: baseEntry }, { entry: theirsEntry }) ? 'edited' : 'unedited',
                })
                if (row.kind === 'park') {
                    return parked(row.reason)
                }
                if (row.kind !== 'row') {
                    continue
                }
                const verdict = settle(deleteRow({
                    id: `char:${baseEntry.chaId}:deletedHere`, row: 'deletedHere', legacy: `conflict:char:${baseEntry.chaId}:deletedHere`,
                    label: { kind: 'deletedHere', character: baseEntry.name },
                    fingerprint: { mine: 'absent', theirs: entryFingerprint(theirsEntry, key => theirsDigests().get(key), false) },
                }))
                if (verdict.kind === 'answered' && verdict.choice === 'theirs') {
                    keep.add(baseEntry.chaId)
                    keptCharacters.push({ chaId: baseEntry.chaId, trashed: theirsEntry.trashTime !== undefined })
                }
            }
        }
        if (membership.kind === 'change') {
            needDefer('d2')
            const initial = new Set(membershipTarget({ base: baseMembers.map(member => member.chaId), live: mineMembers.map(member => member.chaId), theirs: theirsMembers.map(member => member.chaId) }))
            for (const [index, member] of mineMembers.entries()) {
                if (initial.has(member.chaId)) {
                    continue
                }
                const slot = slots[index]
                const baseEntry = baseEntries.get(member.u)
                if (baseEntry === undefined) {
                    return parked('membership:no-entry')
                }
                if (sendingSet(member.chaId)) {
                    waits.chars.push(member.chaId)
                    continue
                }
                const stub = isColdStub(slot)
                const liveTrashTime = liveMoved(slot).trashTime
                let edited
                if (stub) {
                    edited = editedForDelete({ slot: 'stub', stubMatches: stubMatchesEntry(slot, baseEntry), baseTrashTime: baseEntry.trashTime, liveTrashTime })
                } else {
                    const here = fresh(slot, { env: input.env, lists: input.lists, previous: old })
                    edited = editedForDelete({ slot: 'loaded', base: { entry: baseEntry }, mine: here === 'unknown' ? null : { entry: here.entry, splitCore: here.splitCore }, liveTrashTime })
                }
                const row = decideDeleteRow({ side: 'there', inDomain: true, resident: residentBase.has(member.u), stub, edited })
                if (row.kind === 'park') {
                    return parked(`membership:${row.reason}`)
                }
                if (row.kind === 'row') {
                    const here = fresh(slot, { env: input.env, lists: input.lists, previous: old })
                    const verdict = settle(deleteRow({
                        id: `char:${member.chaId}:deletedThere`, row: 'deletedThere', legacy: `conflict:char:${member.chaId}:deletedThere`,
                        label: { kind: 'deletedThere', character: String(Reflect.get(slot, 'name') ?? '') },
                        fingerprint: {
                            mine: here === 'unknown' ? 'unknown' : entryFingerprint(here.entry, key => here.digests.get(key) ?? baseDigests().get(key), here.splitCore),
                            theirs: 'absent',
                        },
                    }))
                    if (verdict.kind === 'park') {
                        return parked(`conflict:char:${member.chaId}:deletedThere`)
                    }
                    if (verdict.kind === 'asked') {
                        continue
                    }
                    if (verdict.choice !== 'theirs') {
                        keep.add(member.chaId)
                        keptCharacters.push({ chaId: member.chaId, trashed: liveTrashTime !== undefined })
                        marked.push(member.chaId)
                        continue
                    }
                }
                removals.push(slot)
            }
        }
        if (membership.kind === 'change' || keep.size > 0) {
            needDefer('d2')
            const target = membershipTarget({
                base: baseMembers.map(member => member.chaId), live: mineMembers.map(member => member.chaId), theirs: theirsMembers.map(member => member.chaId), keep,
            })
            ordered = target
            const inTarget = new Set(target)
            const remaining = mineMembers.map(member => member.chaId).filter(chaId => inTarget.has(chaId))
            for (const slot of [...removals].reverse()) {
                removedSlots.add(slot)
                membershipSteps.push({
                    apply() {
                        const characters = db.characters
                        const at = characters.indexOf(slot)
                        if (at < 0) {
                            return () => { }
                        }
                        host.installQuietly(() => { characters.splice(at, 1) })
                        return () => { host.installQuietly(() => { characters.splice(at, 0, slot) }) }
                    },
                    verify: () => db.characters.indexOf(slot) < 0,
                    after: () => host.forgetLoaded(slot),
                })
            }
            for (const placement of placeInsertions(remaining, target)) {
                const member = theirsMembers.find(candidate => candidate.chaId === placement.chaId)
                const entry = member === undefined ? undefined : theirsEntries.get(member.u)
                if (entry === undefined) {
                    return parked('membership:no-entry')
                }
                if (typeof entry.chaId !== 'string') {
                    return parked('membership:no-entry')
                }
                membershipSteps.push(insertionStep(db, host, () => stubSlotOf(entry), placement.before))
            }
            membershipSteps.push(orderVerifyStep(db, target))
        }
    }

    // The meta field, per entry, once the membership is known: the slots the result carries decide which entries stay.
    {
        const metaOf = (config: JsonObject): Value => Object.hasOwn(config, CHAR_META) ? config[CHAR_META] : undefined
        const carriedBy = (ids: Iterable<unknown>): Set<string> => {
            const out = new Set<string>()
            for (const id of ids) {
                const carried = carriedCharId(id)
                if (carried !== null) {
                    out.add(carried)
                }
            }
            return out
        }
        const mineIds = carriedBy(slots.map(slot => typeof slot === 'object' && slot !== null ? Reflect.get(slot, 'chaId') : undefined))
        const theirsIds = carriedBy(theirsMembers.map(member => member.chaId))
        const resultIds = carriedBy(ordered !== null ? ordered : [...mineIds, ...appendedIds])
        const metaSlots: CharMetaSlots = {
            mine: mineIds, theirs: theirsIds, result: new Set([...resultIds].filter(id => mineIds.has(id) || theirsIds.has(id))),
        }
        const mineMeta = metaOf(mineConfig)
        const theirsMeta = metaOf(theirsConfig)
        const decision = classifyCharMeta(metaOf(baseConfig), mineMeta, theirsMeta, metaSlots)
        // A stale writer holds this page's live value, not the acknowledged one, so the guard's `before` is mine whole.
        const takeMeta = (value: Value): void => {
            steps.push(fieldStep(db, CHAR_META, value))
            guard.push({ kind: 'field', path: CHAR_META, before: mineMeta, expected: value })
        }
        if (decision.kind === 'take') {
            takeMeta(decision.value)
        } else if (decision.kind === 'conflict') {
            const record = configConflictRecord(CHAR_META, mineMeta, theirsMeta, charMetaChoices(decision.unreadable))
            const verdict = settle(record)
            if (verdict.kind === 'park') {
                return parked(record.legacy)
            }
            if (verdict.kind === 'answered') {
                if (verdict.choice === 'theirs') {
                    takeMeta(decision.preferTheirs)
                } else {
                    if (!sameJsonValue(decision.preferMine, mineMeta)) {
                        takeMeta(decision.preferMine)
                    }
                    if (verdict.choice === 'both') {
                        restorePoint = true
                    }
                }
            }
        }
    }

    // The characters the peer changed.
    const heldBy = new Map<string, number>()
    for (const entry of baseEntries.values()) {
        heldBy.set(entry.chaId, (heldBy.get(entry.chaId) ?? 0) + 1)
    }
    const inUseSet = host.inUse()
    for (const [u, theirsEntry] of theirsEntries) {
        const baseEntry = baseEntries.get(u)
        if (baseEntry === undefined || sameJsonValue(baseEntry, theirsEntry)) {
            continue
        }
        const index = mineMembers.findIndex(member => member.u === u)
        if (index < 0) {
            if (!inDomain) {
                return parked('character-missing')
            }
            if (handledHere.has(u)) {
                continue
            }
            // This page removed the character: the removal stands unless the peer edited it.
            const row = decideDeleteRow({
                side: 'here', inDomain: true, resident: residentBase.has(u),
                edited: editedThereForDelete({ entry: baseEntry }, { entry: theirsEntry }) ? 'edited' : 'unedited',
            })
            if (row.kind === 'park') {
                return parked(row.reason)
            }
            if (row.kind === 'row') {
                return parked(`conflict:char:${baseEntry.chaId}:${row.row}`)
            }
            continue
        }
        const slot = slots[index]
        const chaId = slotChaId(slot)
        const stub = isColdStub(slot)
        // A stub holds placeholders for the two view fields, so what it stands for is the entry's.
        const baseMoved = movedFieldsOf(baseEntry)
        const mineMoved: MovedFields = stub
            ? { ...liveMoved(slot), chatPage: baseMoved.chatPage, firstMsgIndex: baseMoved.firstMsgIndex }
            : liveMoved(slot)
        const bodyClean = stub
            ? stubMatchesEntry(slot, baseEntry)
            : characterBodyMatches(slot, { env: input.env, lists: input.lists, previous: old }) === 'clean'
        const replyOwner = input.replyOwners.has(chaId)
        const decision = classifyCharacter({
            base: baseEntry, theirs: theirsEntry, bodyClean,
            inUse: inUseSet.has(chaId) || replyOwner || host.writing(chaId), replyOwner,
            shared: (heldBy.get(baseEntry.chaId) ?? 0) > 1, resident: residentU.has(u), mine: mineMoved,
        })
        if (decision.kind === 'park') {
            // A loaded character that is open, edited, resident or showing an unsaved view is merged record by record.
            if (stub || !UNIT_PATH_REASONS.includes(decision.reason)) {
                return parked(`character:${decision.reason}`)
            }
            const result = unitPath({
                db, old, next, target, host, env: input.env, lists: input.lists, fresh, replyOwners: input.replyOwners, writing,
                baseDigests: baseDigests(), theirsDigests: theirsDigests(), collect, answers: input.answers, newId: input.newId ?? v4,
            }, slot, baseEntry, theirsEntry, mineMoved, replyOwner)
            switch (result.kind) {
                case 'park':
                    return parked(result.reason)
                case 'need':
                    needUnits.push(...result.units)
                    break
                case 'conflict':
                    conflicts.push(...result.conflicts)
                    break
                case 'wait':
                    waits.chars.push(...result.waits.chars)
                    waits.chats.push(...result.waits.chats)
                    break
                case 'ok':
                    steps.push(...result.steps)
                    guard.push(...result.guard)
                    oracle.push(...result.oracle)
                    result.defers.forEach(needDefer)
                    if (result.marked) {
                        marked.push(chaId)
                    }
                    restorePoint ||= result.restore
                    break
            }
            continue
        }
        if (decision.kind === 'keep') {
            continue
        }
        const movedOf = (name: 'lastInteraction' | 'trashTime' | 'chatPage' | 'firstMsgIndex'): { value: number | undefined, wrote: boolean } => {
            const moved = decision.moved[name]
            if (moved.kind === 'take' || moved.kind === 'merge') {
                if (moved.kind === 'take' && moved.defer === true) {
                    needDefer('d1')
                }
                return { value: moved.value, wrote: true }
            }
            return { value: mineMoved[name], wrote: false }
        }
        if (decision.kind === 'fields') {
            for (const name of ['lastInteraction', 'trashTime', 'chatPage', 'firstMsgIndex'] as const) {
                const { value, wrote } = movedOf(name)
                if (wrote && !(stub && (name === 'chatPage' || name === 'firstMsgIndex'))) {
                    steps.push(movedStep(slot, name, value))
                }
            }
            continue
        }
        needDefer('d2')
        const finalMoved: MovedFields = { lastInteraction: movedOf('lastInteraction').value, trashTime: movedOf('trashTime').value }
        if (typeof theirsEntry.chaId !== 'string') {
            return parked('character:no-chaid')
        }
        const cell: Placed = { slot: undefined }
        replacedBy.set(slot, cell)
        guard.push(...unitEntries(old, baseEntry, theirsEntry))
        steps.push({
            apply() {
                const characters = db.characters
                const at = characters.indexOf(slot)
                if (at < 0) {
                    return () => { }
                }
                cell.slot = installStub(db, host, () => {
                    // The moved fields are final before the write: afterwards the raw object is not the list's element.
                    const replacement = stubSlotOf(theirsEntry)
                    for (const name of ['lastInteraction', 'trashTime'] as const) {
                        if (finalMoved[name] === undefined) {
                            Reflect.deleteProperty(replacement, name)
                        } else {
                            Reflect.set(replacement, name, finalMoved[name])
                        }
                    }
                    return replacement
                }, (list, built) => {
                    list[at] = built
                    return at
                })
                return () => {
                    const held = cell.slot === undefined ? -1 : characters.indexOf(cell.slot)
                    if (held >= 0) {
                        host.installQuietly(() => { characters[held] = slot })
                    }
                }
            },
            verify() {
                return cell.slot !== undefined && db.characters.indexOf(cell.slot) >= 0 && stubProjectionMatches(cell.slot, theirsEntry, finalMoved)
            },
            after: () => host.forgetLoaded(slot),
        })
    }
    if (needUnits.length > 0) {
        return { kind: 'need', units: [...new Map(needUnits.map(unit => [keyOfRef(unit.ref), unit])).values()], reason: 'entity-late' }
    }
    const waitsOrNull = waits.chars.length > 0 || waits.chats.length > 0 || waits.conversations.length > 0 ? waits : null
    if (conflicts.length > 0) {
        return { kind: 'conflict', conflicts, waits: waitsOrNull, reason: conflicts[0].legacy }
    }
    // A character an answer keeps and that `characterOrder` names nowhere returns at the top-level end, as `checkCharOrder` would put it.
    if (keptCharacters.length > 0 && Array.isArray(orderValue)) {
        const named: OrderEntry[] = orderValue.map(entry => typeof entry === 'string' ? entry : { data: isJsonObject(entry) && Array.isArray(entry.data) ? stringList(entry.data) : [] })
        const appended = completeOrder(named, keptCharacters).slice(named.length).filter((entry): entry is string => typeof entry === 'string')
        if (appended.length > 0) {
            orderValue = [...orderValue, ...appended]
            orderWritten = true
        }
    }
    if (orderWritten) {
        steps.push(fieldStep(db, 'characterOrder', orderValue))
    }
    steps.push(...membershipSteps)
    const selected = host.selection()
    const selectedSlot: Slot | undefined = selected >= 0 ? slots[selected] : undefined
    if (selectedSlot !== undefined && (removedSlots.size > 0 || ordered !== null || replacedBy.size > 0)) {
        steps.push({
            apply: () => () => { },
            verify: () => true,
            after() {
                if (removedSlots.has(selectedSlot)) {
                    host.select(-1)
                    return
                }
                const at = db.characters.indexOf(replacedBy.get(selectedSlot)?.slot ?? selectedSlot)
                if (at >= 0 && at !== host.selection()) {
                    host.select(at)
                }
            },
        })
    }
    if (marked.length > 0) {
        steps.push({
            apply: () => () => { },
            verify: () => true,
            after: () => marked.forEach(chaId => host.mark(chaId)),
        })
    }
    return {
        kind: 'ready', defers, steps, guard, oracle, waits: waitsOrNull, restorePoint,
    }
}
