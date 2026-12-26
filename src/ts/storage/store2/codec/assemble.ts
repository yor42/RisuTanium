import type { JsonObject, JsonValue } from '../../blockFrame'
import type { Database } from '../../database.svelte'
import {
    FRAME_OVERHEAD, keyOfRef, readUnit, refOfFrame, UNIT_TYPE,
    type ChatAltBody, type ChatChunk, type ChatCore, type ChatEntry, type ContentBody, type ConversationChunk, type ConversationEntry, type ConversationPage, type Manifest, type ModuleBucket, type ModuleEntry, type ModuleIndexRoot, type PluginBucket, type Ref, type Shard,
    type ShardEntry, type UnitBody, type UnitType, type WorkspaceRecord,
} from '../format'
import {
    ENTRY_MOVED_FIELDS, PLUGIN_LISTS, readAbsentList, readListField, readObjectField, readStringField, readStringListField,
    type PluginList,
} from './bodies'
import { assembleChat } from './chat'
import { assembleModules, moduleIndexOfParts } from './modules'
import { defineOwn } from './normalize'
import { bucketOfKey } from './pluginStorage'
import { shardOfU } from './shard'
import { CodecAssembleError, type EncodedUnit, type UnitSource } from './types'

/**
 * Assemble: units to `Database`. Every unit is read through its Ref: a missing
 * unit, a length or CRC that differs from the Ref, a frame or body the format
 * parser rejects, and a body of the wrong shape all throw `CodecAssembleError`.
 */

/**
 * A source over the units an encode wrote. A reused unit holds no bytes (they are in the store from the encode that
 * wrote them), so offering one is a caller error and throws, naming the unit.
 */
export function unitMapSource(units: readonly EncodedUnit[]): UnitSource {
    const bytes = new Map<string, Uint8Array>()
    for (const unit of units) {
        if (unit.reused === true) {
            throw new CodecAssembleError(`The unit "${unit.identity}" is reused and holds no bytes; offer the units that wrote it.`)
        }
        bytes.set(unit.key, unit.bytes)
    }
    return { get: key => bytes.get(key) }
}

/**
 * What the full check of one unit came to. `newer-list` is a derived list (asset, inlay or legacy list) whose version is
 * above this build's, with a frame, length and checksum that match its Ref: readable tree data, never damage and never a
 * newer tree format. `damaged` with `byRef` is a frame that is not the unit its Ref names (short, or a length or checksum
 * that differs); without it, the frame or body failed the format parser.
 */
export type UnitCheck =
    | { status: 'ok', body: UnitBody }
    | { status: 'newer-list', reason: string }
    | { status: 'missing' }
    | { status: 'damaged', reason: string, byRef: boolean }
    | { status: 'too-new', reason: string }

/**
 * The one check every read of a unit passes, assembly and detection alike, so the two cannot disagree on what damaged
 * means. It never throws: a missing unit, a frame shorter than a frame header, a length or checksum that differs from the
 * Ref, and a frame or body the format parser rejects each have an answer.
 */
export function checkUnit(source: UnitSource, ref: Ref, type: UnitType): UnitCheck {
    const key = keyOfRef(ref)
    const bytes = source.get(key)
    if (bytes === undefined) {
        return { status: 'missing' }
    }
    if (bytes.length < FRAME_OVERHEAD) {
        return { status: 'damaged', reason: 'The frame is shorter than a frame header.', byRef: true }
    }
    const actual = refOfFrame(key, bytes)
    if (actual[1] !== ref[1] || actual[2] !== ref[2]) {
        return { status: 'damaged', reason: 'The unit does not match its Ref.', byRef: true }
    }
    const parsed = readUnit(bytes, type)
    switch (parsed.status) {
        case 'ok':
        case 'stale':
            return { status: 'ok', body: parsed.value.body }
        case 'unreadable':
            return { status: 'newer-list', reason: parsed.reason }
        case 'damaged':
            return { status: 'damaged', reason: parsed.reason, byRef: false }
        case 'too-new':
            return { status: 'too-new', reason: parsed.reason }
    }
}

/**
 * Whether the body of a counted unit holds a different number of items than the Ref that names it says: the messages of
 * a chat chunk (type 8), the records of an alternatives unit (type 25), the turns of a conversation chunk (type 33). The count is read from the field of the unit's
 * own type, so it never runs on a body of the wrong shape; any other type has no count and never mismatches.
 */
export function bodyCountMismatch(type: UnitType, body: UnitBody, ref: Ref): boolean {
    switch (type) {
        case UNIT_TYPE.chatChunk: return (body as ChatChunk).msgs.length !== ref[3]
        case UNIT_TYPE.chatAlt: return (body as ChatAltBody).recs.length !== ref[3]
        case UNIT_TYPE.utilityTurnChunk: return (body as ConversationChunk).turns.length !== ref[3]
        default: return false
    }
}

function readChecked(source: UnitSource, ref: Ref, type: UnitType, where: string): UnitBody {
    const key = keyOfRef(ref)
    const checked = checkUnit(source, ref, type)
    switch (checked.status) {
        case 'ok':
            return checked.body
        case 'missing':
            throw new CodecAssembleError(`${where}: unit ${key} is missing.`)
        case 'damaged':
            throw new CodecAssembleError(checked.byRef
                ? `${where}: unit ${key} does not match its Ref.`
                : `${where}: unit ${key} is damaged: ${checked.reason}`)
        case 'too-new':
            throw new CodecAssembleError(`${where}: unit ${key} is too-new: ${checked.reason}`)
        case 'newer-list':
            throw new CodecAssembleError(`${where}: unit ${key} is unreadable: ${checked.reason}`)
    }
}

/** `readChecked` for a caller that assembles part of an entity itself: the same Ref check and the same thrown messages. */
export { readChecked as readCheckedUnit }

/** A content unit's body; `readChecked` has already proved its type, and the content types parse to this shape. */
function readContent(source: UnitSource, ref: Ref, type: UnitType, where: string): ContentBody {
    return readChecked(source, ref, type, where) as ContentBody
}

function copyInto(target: JsonObject, bag: JsonObject): void {
    for (const key of Object.keys(bag)) {
        defineOwn(target, key, bag[key])
    }
}

/** The value a shard entry holds for one of the fields it takes out of the core, or undefined when it holds none. */
export function movedValueOf(entry: ShardEntry, name: typeof ENTRY_MOVED_FIELDS[number]): JsonValue | undefined {
    switch (name) {
        case 'lastInteraction': return entry.lastInteraction
        case 'trashTime': return entry.trashTime
        case 'chatPage': return entry.chatPage
        case 'firstMsgIndex': return entry.firstMsgIndex
    }
}

/** The character (or group) a shard entry and its units describe, with no stub fields. */
export function assembleCharacter(entry: ShardEntry, source: UnitSource): JsonObject {
    const where = `character ${entry.u}`
    const coreBody = readContent(source, entry.core, UNIT_TYPE.characterCore, `${where} core`)
    const character: JsonObject = {}
    copyInto(character, readObjectField(coreBody, 'f', `${where} core`))
    const absent = readAbsentList(coreBody, `${where} core`)
    if (entry.lore !== null) {
        copyInto(character, readObjectField(readContent(source, entry.lore, UNIT_TYPE.lore, `${where} lore`), 'f', `${where} lore`))
    }
    if (entry.scripts !== null) {
        copyInto(character, readObjectField(readContent(source, entry.scripts, UNIT_TYPE.scripts, `${where} scripts`), 'f', `${where} scripts`))
    }
    for (const name of ENTRY_MOVED_FIELDS) {
        if (Object.hasOwn(character, name) || absent.includes(name)) {
            continue
        }
        const value = movedValueOf(entry, name)
        if (value !== undefined) {
            defineOwn(character, name, value)
        }
    }
    const chats = entry.chats.map((chatEntry, index) => assembleChatEntry(chatEntry, source, `${where} chat ${index}`))
    defineOwn(character, 'chats', chats)
    return character
}

/** The chat one chat entry and its units describe; `chatWhere` names it in the errors. */
export function assembleChatEntry(chatEntry: ChatEntry, source: UnitSource, chatWhere: string): ReturnType<typeof assembleChat> {
    const core = readChecked(source, chatEntry.core, UNIT_TYPE.chatCore, `${chatWhere} core`) as ChatCore
    const chunks = chatEntry.chunks.map((ref, chunkIndex) => {
        const chunk = readChecked(source, ref, UNIT_TYPE.chatChunk, `${chatWhere} chunk ${chunkIndex}`) as ChatChunk
        if (bodyCountMismatch(UNIT_TYPE.chatChunk, chunk, ref)) {
            throw new CodecAssembleError(`${chatWhere} chunk ${chunkIndex} holds ${chunk.msgs.length} messages, its Ref says ${ref[3]}.`)
        }
        return chunk
    })
    const alt = (chatEntry.alt ?? []).map((ref, altIndex) => {
        const unit = readChecked(source, ref, UNIT_TYPE.chatAlt, `${chatWhere} alternatives ${altIndex}`) as ChatAltBody
        if (bodyCountMismatch(UNIT_TYPE.chatAlt, unit, ref)) {
            throw new CodecAssembleError(`${chatWhere} alternatives ${altIndex} holds ${unit.recs.length} records, its Ref says ${ref[3]}.`)
        }
        return unit
    })
    return assembleChat(core, chunks, chatWhere, alt)
}

/** The module an index entry and its unit describe: the whole stored object, read through the entry's Ref like the module list of `assembleDatabase`. */
export function assembleModule(entry: ModuleEntry, source: UnitSource): JsonObject {
    return readObjectField(readContent(source, entry.unit, UNIT_TYPE.module, `module ${entry.id}`), 'module', `module ${entry.id}`)
}

function assemblePlugins(manifest: Manifest, source: UnitSource): Record<PluginList, JsonObject[]> {
    const lists: Record<PluginList, JsonObject[]> = { plugins: [], pluginV2: [] }
    manifest.fixed.plugins.forEach((ref, index) => {
        const where = `plugin ${index}`
        const body = readContent(source, ref, UNIT_TYPE.plugin, where)
        const list = body.list
        if (!(PLUGIN_LISTS as readonly JsonValue[]).includes(list)) {
            throw new CodecAssembleError(`${where} names no known plugin list.`)
        }
        lists[list as PluginList].push(readObjectField(body, 'plugin', where))
    })
    return lists
}

function assemblePluginStorage(manifest: Manifest, source: UnitSource): JsonObject {
    const storage: JsonObject = {}
    manifest.fixed.pluginStorage.refs.forEach((ref, bucket) => {
        const body = readChecked(source, ref, UNIT_TYPE.pluginStorageBucket, `plugin-storage bucket ${bucket}`) as PluginBucket
        for (const entry of body.entries) {
            if (bucketOfKey(entry.k, manifest.fixed.pluginStorage.buckets) !== bucket) {
                throw new CodecAssembleError(`Plugin-storage key "${entry.k}" is in bucket ${bucket}, not the one its hash names.`)
            }
            const value = readContent(source, entry.ref, UNIT_TYPE.pluginStorageValue, `plugin-storage value "${entry.k}"`)
            const stored = value.value
            if (stored === undefined) {
                throw new CodecAssembleError(`Plugin-storage value "${entry.k}" has no value.`)
            }
            defineOwn(storage, entry.k, stored)
        }
    })
    return storage
}

/** The text of one workspace file unit; a unit that is missing, damaged or has no `text` throws a `CodecAssembleError`. */
export function readWorkspaceFileText(source: UnitSource, ref: Ref, where: string): string {
    return readStringField(readContent(source, ref, UNIT_TYPE.workspaceFile, where), 'text', where)
}

/**
 * The workspace one record describes: the record's fields and, per file entry, every field but `ref` plus the text
 * `textOf` answers. A file it answers `undefined` for gets no `text` key, never an empty one.
 */
export function assembleWorkspace(
    record: WorkspaceRecord, textOf: (entry: WorkspaceRecord['files'][number], fileIndex: number) => string | undefined,
): JsonObject {
    const files = record.files.map((entry, fileIndex) => {
        const file: JsonObject = {}
        for (const [key, value] of Object.entries(entry)) {
            if (key !== 'ref') {
                defineOwn(file, key, value as JsonValue)
            }
        }
        const text = textOf(entry, fileIndex)
        if (text !== undefined) {
            defineOwn(file, 'text', text)
        }
        return file
    })
    const workspace: JsonObject = {}
    copyInto(workspace, record.ws)
    defineOwn(workspace, 'files', files)
    return workspace
}

/**
 * The workspaces the manifest names, each record with its files' text read back in: a record field this build does not
 * know and a file field it does not know come back with it. Strict: a missing or damaged record or file throws,
 * except a file the boot flagged (`placeholders`): it keeps its entry and gets no `text`, without being read.
 */
function assembleWorkspaces(manifest: Manifest, source: UnitSource, placeholders?: ReadonlySet<string>): JsonObject[] {
    return (manifest.fixed.workspaces ?? []).map((ref, index) => {
        const where = `workspace ${index}`
        const record = readChecked(source, ref, UNIT_TYPE.workspace, where) as WorkspaceRecord
        return assembleWorkspace(record, (entry, fileIndex) => placeholders?.has(keyOfRef(entry.ref)) === true
            ? undefined
            : readWorkspaceFileText(source, entry.ref, `${where} file ${fileIndex}`))
    })
}

/** The page entry as the placeholder's `storedEntry`: its Refs are copied, so the units it names keep their keys. */
export function storedEntryOf(entry: ConversationEntry): JsonObject {
    return { id: entry.id, record: [...entry.record] as JsonValue[], chunks: entry.chunks.map(ref => [...ref] as JsonValue[]) }
}

/**
 * The saved Utility conversations the manifest's pages name, in page order, entry order and chunk order; the reader
 * assumes no split rule, cap, page size or unit size, and accepts an empty page. A readable conversation comes back as
 * `{ id, record, turns }` (the record without its body version, every field of it kept). Two kinds come back as a
 * placeholder `{ id, storedEntry, title?, cause }` instead of being read:
 *   - `damaged`: the record or a chunk is in `placeholders` (the unit keys the boot read left out as damaged or missing).
 *     Only the boot passes the set; every other caller stays strict and throws on such a unit. `title` is set when the
 *     record itself reads.
 *   - `duplicate`: the id was already held by an earlier entry (a damaged one included), so only the first occurrence of
 *     an id is the conversation.
 * An entry that is both takes cause `damaged`: its own damage decides first, so a damaged unit is never hidden behind
 * the repeat and the export warning still names it.
 */
function assembleUtilityConversations(manifest: Manifest, source: UnitSource, placeholders?: ReadonlySet<string>): JsonObject[] {
    const out: JsonObject[] = []
    const seen = new Set<string>()
    ;(manifest.fixed.utilityConversations ?? []).forEach((pageRef, pageIndex) => {
        const page = readChecked(source, pageRef, UNIT_TYPE.utilityConversationPage, `conversation page ${pageIndex}`) as ConversationPage
        page.conversations.forEach((entry, entryIndex) => {
            const where = `conversation page ${pageIndex} entry ${entryIndex}`
            const recordKey = keyOfRef(entry.record)
            const recordKept = placeholders?.has(recordKey) === true
            const damaged = recordKept || entry.chunks.some(ref => placeholders?.has(keyOfRef(ref)) === true)
            const repeated = seen.has(entry.id)
            seen.add(entry.id)
            if (damaged || repeated) {
                const placeholder: JsonObject = { id: entry.id, storedEntry: storedEntryOf(entry), cause: damaged ? 'damaged' : 'duplicate' }
                if (!recordKept) {
                    const checked = checkUnit(source, entry.record, UNIT_TYPE.utilityConversationRecord)
                    const title = checked.status === 'ok' ? (checked.body as ContentBody).title : undefined
                    if (typeof title === 'string') {
                        placeholder.title = title
                    }
                }
                out.push(placeholder)
                return
            }
            out.push(assembleConversationEntry(source, entry, where))
        })
    })
    return out
}

/**
 * One readable conversation of a page entry as `{ id, record, turns }`: the record without its body version, every field
 * of it kept, and the turns of the chunks in order. A unit that is missing, damaged or does not match its Ref throws a
 * `CodecAssembleError` naming `where`; this is the same read the boot assembly makes of a readable entry.
 */
export function assembleConversationEntry(source: UnitSource, entry: ConversationEntry, where: string): JsonObject {
    const body = readChecked(source, entry.record, UNIT_TYPE.utilityConversationRecord, `${where} record`) as ContentBody
    const record: JsonObject = {}
    for (const key of Object.keys(body)) {
        if (key !== 'v') {
            defineOwn(record, key, body[key])
        }
    }
    const turns: JsonValue[] = []
    entry.chunks.forEach((ref, chunkIndex) => {
        const chunk = readChecked(source, ref, UNIT_TYPE.utilityTurnChunk, `${where} chunk ${chunkIndex}`) as ConversationChunk
        if (bodyCountMismatch(UNIT_TYPE.utilityTurnChunk, chunk, ref)) {
            throw new CodecAssembleError(`${where} chunk ${chunkIndex} holds ${chunk.turns.length} turns, its Ref says ${ref[3]}.`)
        }
        turns.push(...chunk.turns)
    })
    return { id: entry.id, record, turns }
}

export interface AssembleOptions {
    /** Builds one entity in place of `assembleCharacter`; called once per entity, in `order` order. Absent: `assembleCharacter`. */
    character?: (entry: ShardEntry, source: UnitSource) => JsonObject
    /** Builds one module in place of `assembleModule`; called once per index entry, in index order, with the entry's handle. Absent: `assembleModule`. */
    module?: (entry: ModuleEntry, source: UnitSource, handle: string) => JsonObject
    /**
     * Keys of task-preset units the boot found damaged or missing and flagged: they are left out of the list without being
     * read. Only the boot fallback passes it; every other caller stays strict and throws on such a unit.
     */
    skipTaskPresets?: ReadonlySet<string>
    /**
     * The boot found the draft unit damaged or missing and dropped it: the database is assembled without drafts and hint
     * flags and the unit is not read. Only the boot passes it; every other caller stays strict and throws on such a unit.
     */
    skipChatDrafts?: boolean
    /**
     * Keys of workspace-file units the boot flagged: their entries come back without `text` and their bytes are not read.
     * Only the boot fallback passes it; every other caller stays strict.
     */
    placeholderWorkspaceFiles?: ReadonlySet<string>
    /**
     * Keys of conversation record and chunk units the boot read left out as damaged or missing (`read.kept`): an entry that
     * names one comes back as a placeholder with cause `damaged` and none of its units is read. Only the boot passes it;
     * every other caller stays strict.
     */
    placeholderConversations?: ReadonlySet<string>
}

/** The database the manifest and its units describe. Characters come back in `characters` order, fully loaded. */
export function assembleDatabase(manifest: Manifest, source: UnitSource, options: AssembleOptions = {}): Database {
    const assembleEntity = options.character ?? assembleCharacter
    const assembleOneModule = options.module ?? ((entry: ModuleEntry, source: UnitSource) => assembleModule(entry, source))
    const fixed = manifest.fixed
    const database: JsonObject = {}
    copyInto(database, readObjectField(readContent(source, fixed.config, UNIT_TYPE.configRoot, 'config'), 'f', 'config'))

    defineOwn(database, 'botPresets', fixed.presets.map((ref, index) =>
        readObjectField(readContent(source, ref, UNIT_TYPE.preset, `preset ${index}`), 'preset', `preset ${index}`)))
    // Defined only when at least one task preset is named, so a store without any assembles to the object it always did.
    // The preset object comes back whole: a key this build does not know is kept.
    const taskPresets: JsonObject[] = []
    const namedTaskPresets = fixed.taskPresets ?? []
    namedTaskPresets.forEach((ref, index) => {
        if (options.skipTaskPresets?.has(keyOfRef(ref)) !== true) {
            taskPresets.push(readObjectField(readContent(source, ref, UNIT_TYPE.taskPreset, `task preset ${index}`), 'preset', `task preset ${index}`))
        }
    })
    if (taskPresets.length > 0) {
        defineOwn(database, 'taskPresets', taskPresets)
    }
    // Defined only when the manifest names a workspace, like the task presets above.
    const workspaces = assembleWorkspaces(manifest, source, options.placeholderWorkspaceFiles)
    if (workspaces.length > 0) {
        defineOwn(database, 'utilityWorkspaces', workspaces)
    }
    // Defined only when the manifest names a page, like the workspaces above; a placeholder holds a position in the list.
    const conversations = assembleUtilityConversations(manifest, source, options.placeholderConversations)
    if (conversations.length > 0) {
        defineOwn(database, 'utilityConversations', conversations)
    }
    const plugins = assemblePlugins(manifest, source)
    defineOwn(database, 'plugins', plugins.plugins)
    defineOwn(database, 'pluginV2', plugins.pluginV2)
    defineOwn(database, 'pluginCustomStorage', assemblePluginStorage(manifest, source))
    defineOwn(database, 'loadouts', readListField(readContent(source, fixed.loadouts, UNIT_TYPE.loadouts, 'loadouts'), 'items', 'loadouts'))
    // Defined only when the manifest names the draft unit and it holds an entry, like the task presets above.
    if (fixed.chatDrafts !== undefined && options.skipChatDrafts !== true) {
        const chats = readListField(readContent(source, fixed.chatDrafts, UNIT_TYPE.chatDrafts, 'chatDrafts'), 'chats', 'chatDrafts')
        if (chats.length > 0) {
            defineOwn(database, 'chatDrafts', chats)
        }
    }
    const statics = readContent(source, fixed.statics, UNIT_TYPE.statics, 'statics')
    if (statics.value !== undefined) {
        defineOwn(database, 'statics', statics.value)
    }

    const root = readChecked(source, fixed.moduleIndex, UNIT_TYPE.moduleIndex, 'module index') as ModuleIndexRoot
    const buckets = fixed.moduleBuckets?.map((ref, position) =>
        readChecked(source, ref, UNIT_TYPE.moduleBucket, `module bucket ${position}`) as ModuleBucket)
    const index = moduleIndexOfParts(root, buckets)
    defineOwn(database, 'modules', assembleModules(index, (entry, handle) => assembleOneModule(entry, source, handle)))

    const entries = new Map<string, ShardEntry>()
    manifest.shards.forEach((ref, shardIndex) => {
        const shard = readChecked(source, ref, UNIT_TYPE.shard, `shard ${shardIndex}`) as Shard
        for (const entry of shard.entries) {
            if (shardOfU(entry.u, manifest.shardCount) !== shardIndex) {
                throw new CodecAssembleError(`Entity ${entry.u} is in shard ${shardIndex}, not the one its id names.`)
            }
            if (entries.has(entry.u)) {
                throw new CodecAssembleError(`Entity ${entry.u} is listed twice.`)
            }
            entries.set(entry.u, entry)
        }
    })
    const order = readContent(source, fixed.order, UNIT_TYPE.order, 'order')
    const characters = readStringListField(order, 'chars', 'order').map((u) => {
        const entry = entries.get(u)
        if (entry === undefined) {
            throw new CodecAssembleError(`The order names entity ${u}, which no shard lists.`)
        }
        entries.delete(u)
        return assembleEntity(entry, source)
    })
    if (entries.size > 0) {
        throw new CodecAssembleError(`${entries.size} shard entries are not in the order unit.`)
    }
    defineOwn(database, 'characters', characters)
    if (order.characterOrder !== undefined) {
        defineOwn(database, 'characterOrder', order.characterOrder)
    }
    return database as unknown as Database
}
