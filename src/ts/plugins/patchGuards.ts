import type { DatabasePatchOperation, DbPath } from './apiV3/databaseFieldAccess'
import { coldStorageHeader } from '../process/coldstorageData'
import { PLUGIN_STORAGE_INDEX_KEY, PLUGIN_STORAGE_LEGACY_MAP_KEY } from '../process/pluginStorageIndex'
import { MODULE_STUB_KEY } from '../storage/moduleStub'
import { ASSET_RETAINED_KEY } from '../studio/assets/assetOwnerKeys'

/**
 * Fork-specific refusals for `patchDatabase`. A path patch writes straight into the live database, so it bypasses
 * every carry rule the setters apply (alternatives kept, cold placeholders refused, module stubs recorded, asset
 * owner fields held, plugin storage internals kept). Each rule below refuses a path where a setter would carry or
 * refuse something, and names the API that does it right.
 *
 * The guard reads only entry-level markers (cold stub, cold chat, module stub, `_coldplugin`) and never the
 * operation's value or anything below the guarded entry. Its refusals can reveal module residency, not data.
 * Markers are read with own-key checks so a guard read creates no `$state` source. Every rule matches from the root
 * against its own root key (`characters`, `modules`, `plugins`, `pluginCustomStorage`); no rule matches a sub-path at
 * a deeper offset, so a character's module-id list (`characters`, i, `modules`, k) is never taken for a module.
 * Index positions match whatever the segment type, so a refusal never depends on whether an index is a number.
 */

/**
 * Every field a fork predicate reads as an identity or a marker, per level. A patch never writes at or under one.
 * Every new predicate marker goes here: the registry is the one place that decides what a patch may not touch.
 */
export const FORK_RESERVED_FIELDS = {
    character: ['chaId', 'coldstorage', 'lightEntry', ASSET_RETAINED_KEY],
    chat: ['id', 'alt'],
    message: ['chatId'],
    module: ['id', MODULE_STUB_KEY, ASSET_RETAINED_KEY, 'assets'],
} as const

type ReservedLevel = keyof typeof FORK_RESERVED_FIELDS

type Fields = Record<string, unknown>

const IDENTITY_FIELDS: readonly string[] = ['chaId', 'id', 'chatId']

function isObject(value: unknown): value is Fields {
    return typeof value === 'object' && value !== null
}

function ownField(container: unknown, key: string): unknown {
    return isObject(container) && Object.hasOwn(container, key) ? container[key] : undefined
}

/** The element at a list position, whether the position is a number or its digits; undefined when absent. */
function entryAt(list: unknown, position: string | number | undefined): unknown {
    if (!Array.isArray(list) || position === undefined) {
        return undefined
    }
    const index = typeof position === 'number' ? position : (/^\d+$/.test(position) ? Number(position) : -1)
    return Number.isInteger(index) && index >= 0 && index < list.length ? list[index] : undefined
}

function isStubEntry(value: unknown): boolean {
    return isObject(value) && !Array.isArray(value) && Object.hasOwn(value, MODULE_STUB_KEY) && value[MODULE_STUB_KEY] === 1
}

function isColdCharacterEntry(value: unknown): boolean {
    return isObject(value) && Object.hasOwn(value, 'coldstorage') && Boolean(value.coldstorage)
}

function isColdChatEntry(chat: unknown): boolean {
    const data = ownField(entryAt(ownField(chat, 'message'), 0), 'data')
    return typeof data === 'string' && data.startsWith(coldStorageHeader)
}

function sameSegment(segment: string | number | undefined, name: string): boolean {
    return segment === name
}

/**
 * The paths a patch may not write in the plugin storage and the plugin list: the plugin list, the storage index
 * pointer, the unit map, and the value slot of every unit the CURRENT map names.
 */
export function pluginStorageReadOnlyPaths(db: Record<string, any>): DbPath[] {
    const paths: DbPath[] = [
        ['plugins'],
        ['pluginCustomStorage', PLUGIN_STORAGE_INDEX_KEY],
        ['pluginCustomStorage', PLUGIN_STORAGE_LEGACY_MAP_KEY],
    ]
    const map = ownField(ownField(db, 'pluginCustomStorage'), PLUGIN_STORAGE_LEGACY_MAP_KEY)
    if (isObject(map) && !Array.isArray(map)) {
        for (const id of Object.values(map)) {
            if (typeof id === 'string') {
                paths.push(['pluginCustomStorage', id])
            }
        }
    }
    return paths
}

function overlapsPath(path: DbPath, other: DbPath): boolean {
    const length = Math.min(path.length, other.length)
    for (let index = 0; index < length; index++) {
        if (String(path[index]) !== String(other[index])) {
            return false
        }
    }
    return true
}

function reservedFieldReason(level: ReservedLevel, field: string): string {
    if (IDENTITY_FIELDS.includes(field)) {
        return `"${field}" identifies the ${level} and every setter keeps it. Use setCharacterToIndex, setChatToIndex or setDatabase to replace the whole ${level}`
    }
    if (field === 'coldstorage') {
        return 'it marks a character kept in cold storage. Read the character with getCharacterFromIndex and write it with setCharacterToIndex'
    }
    if (field === 'lightEntry') {
        return 'it marks a light character entry, which no setter can create. Read the character with getCharacterFromIndex and write it with setCharacterToIndex'
    }
    if (field === 'alt') {
        return 'chat alternatives are kept by the host and hidden from plugins. Use setChatToIndex, which keeps them'
    }
    if (field === MODULE_STUB_KEY) {
        return 'it marks a module whose body is not resident. Use setDatabase, which records stubs'
    }
    if (field === ASSET_RETAINED_KEY) {
        return 'the asset history of an owner is held by the host. Use setCharacterToIndex or setDatabase, which hold it'
    }
    return 'the asset list of a module is held by the host and is not saved by a path write. Use setDatabase, which holds it'
}

/** The reserved field a replace at `path` is at or under, as `{level, field}`; null when none. */
function reservedFieldAt(path: DbPath): { level: ReservedLevel, field: string } | null {
    const levels: [ReservedLevel, string | number | undefined][] = []
    if (path[0] === 'characters') {
        levels.push(['character', path[2]])
        if (path[2] === 'chats') {
            levels.push(['chat', path[4]])
            if (path[4] === 'message') {
                levels.push(['message', path[6]])
            }
        }
    } else if (path[0] === 'modules') {
        levels.push(['module', path[2]])
    }
    for (const [level, field] of levels) {
        if (typeof field === 'string' && (FORK_RESERVED_FIELDS[level] as readonly string[]).includes(field)) {
            return { level, field }
        }
    }
    return null
}

function isWholeEntryPath(path: DbPath): boolean {
    return (path[0] === 'characters' || path[0] === 'modules') && path.length <= 2
}

function isChatContainerPath(path: DbPath): boolean {
    if (path[0] !== 'characters' || !sameSegment(path[2], 'chats')) {
        return false
    }
    if (path.length === 3 || path.length === 4) {
        return true
    }
    return sameSegment(path[4], 'message') && (path.length === 5 || path.length === 6)
}

function refusesReplace(db: Record<string, any>, path: DbPath): string | null {
    if (isWholeEntryPath(path)) {
        return 'a whole list or entry is rewritten by the setters, which carry what a path write cannot. Use setDatabase or setCharacterToIndex'
    }
    if (path[0] === 'modules' && path.some((segment, offset) => offset > 0 && segment === MODULE_STUB_KEY)) {
        return reservedFieldReason('module', MODULE_STUB_KEY)
    }
    const reserved = reservedFieldAt(path)
    if (reserved) {
        return reservedFieldReason(reserved.level, reserved.field)
    }
    if (isChatContainerPath(path)) {
        return 'a chat list or message list holds data the host keeps alongside it. Use setChatToIndex to write a chat, or patch a field of one message'
    }
    if (path[0] === 'characters' && path.length >= 3) {
        const character = entryAt(ownField(db, 'characters'), path[1])
        if (isColdCharacterEntry(character)) {
            return 'the character is a cold-storage placeholder, so a write would be lost. Read the character with getCharacterFromIndex and write it with setCharacterToIndex'
        }
        if (path.length >= 5 && sameSegment(path[2], 'chats') && isColdChatEntry(entryAt(ownField(character, 'chats'), path[3]))) {
            return 'the chat is still a cold-storage placeholder, so a write would be lost. Open the chat first, then use setChatToIndex'
        }
    }
    if (path[0] === 'modules' && path.length >= 3) {
        if (isStubEntry(entryAt(ownField(db, 'modules'), path[1]))) {
            return 'the module is a stub whose body is not resident, so a path write would be lost. Use setDatabase, which records stubs'
        }
    }
    if (path[0] === 'plugins' || path[0] === 'pluginCustomStorage') {
        const readOnly = pluginStorageReadOnlyPaths(db).find((candidate) => overlapsPath(path, candidate))
        if (readOnly) {
            return `"${readOnly.join('.')}" belongs to the plugin storage layer. Use the plugin storage API (pluginStorage) for your own keys`
        }
    }
    return null
}

function refusesTest(db: Record<string, any>, path: DbPath): string | null {
    if (path[0] === 'characters') {
        const isProperPrefix = path.length <= 2 || (sameSegment(path[2], 'chats') && path.length <= 4)
        const underAlt = sameSegment(path[2], 'chats') && sameSegment(path[4], 'alt')
        if (isProperPrefix || underAlt) {
            return 'its value would contain chat alternatives, which plugins never read. Test a field of the character or a chat instead, such as chaId or name'
        }
        return null
    }
    if (path[0] !== 'modules') {
        return null
    }
    if (path.some((segment, offset) => offset > 0 && segment === MODULE_STUB_KEY)) {
        return reservedFieldReason('module', MODULE_STUB_KEY)
    }
    const modules = ownField(db, 'modules')
    if (path.length === 1) {
        if (Array.isArray(modules) && modules.some(isStubEntry)) {
            return 'some modules are stubs whose body is not resident, so the list never matches what getDatabase returned. Test a field of one module that is resident'
        }
        return null
    }
    if (!isStubEntry(entryAt(modules, path[1]))) {
        return null
    }
    if (path.length === 2) {
        return 'the module is a stub whose body is not resident, so its value never matches what getDatabase returned. Test its id instead'
    }
    if (!sameSegment(path[2], 'id')) {
        return 'the module is a stub whose body is not resident, so the test can never match. Test its id instead'
    }
    return null
}

/**
 * Why a patch operation is refused on this fork, or null when it may proceed. Used as the `checkOperation` hook of
 * `applyDatabasePatch`: it runs on the pre-patch database for every operation, test and replace alike, and decides
 * from the path and entry-level markers only.
 */
export function forkPatchRefusal(db: Record<string, any>, operation: DatabasePatchOperation): string | null {
    return operation.op === 'replace' ? refusesReplace(db, operation.path) : refusesTest(db, operation.path)
}
