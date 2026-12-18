import { encodeCanonicalJson } from '../../../storage/store2/format/canonicalJson'
import { sha256Hex } from '../../../assetHash'
import { classifyConfig, isPlainObject } from './workspacePolicy'

/**
 * The workspace `scripts` block: Lua scripts a user writes for one workspace (`config.scripts`, `{ v: 1, entries? }`). This
 * module is the pure reader, the write-side cleaner and the content hash. It lists, approves and runs nothing; a script is
 * inert until the device-local approvals store holds its hash (`mcp/scriptApprovals.ts`).
 *
 * Format rules:
 * - S-a `scripts.v` is never raised for an addition.
 * - S-b New meaning is added only as a new entry key or a new schema keyword. This build reads any entry key outside
 *   `id, name, description, input, source, at, meta`, and any schema keyword outside the v1 subset, as newer: the entry is
 *   kept verbatim, never offered, never approved here, and offers no edit or removal. Unknown block keys carry no meaning
 *   and are kept.
 * - S-c `meta` is the only entry metadata channel: its content is ignored and kept. No build may put execution or consent
 *   meaning in `meta` or in a block key.
 * - S-d Changing the type or meaning of an existing key, or widening the values it accepts (name or key alphabet, schema
 *   types, value types such as a non-string parameter description, allowed characters), requires raising `scripts.v`;
 *   changing the type of `scripts` requires raising the config `v`. Narrowing (more built-in names, more forbidden
 *   characters) needs no version: such entries read `held` or are judged at listing, never corrupt.
 * - S-e An entry runs with exactly the authority its hash tag covers (`risu-script/1`: pure Lua with the v1 allowlist,
 *   arguments in, text out). Wider authority is opt-in per entry through a new entry key covered by a new hash tag; no
 *   build adds ambient globals to entries hashed under an older tag. The v1 Lua environment may gain members, never lose
 *   them. Any future grant or auto-approval for a script binds the content hash.
 *
 * Newer is judged before corrupt, block and entry; corrupt is structural only.
 */

export const SCRIPT_ID_PATTERN = /^[a-z0-9]{8}$/
export const SCRIPT_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
export const SCRIPT_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

export const SCRIPT_LIMITS = {
    /** Write cap and read ceiling: stored entries per block. */
    entriesWrite: 16,
    entriesRead: 64,
    sourceWriteBytes: 8192,
    sourceReadBytes: 65536,
    descriptionWritePoints: 1024,
    descriptionReadPoints: 4096,
    paramDescriptionWritePoints: 512,
    paramDescriptionReadPoints: 4096,
    propertiesWrite: 16,
    propertiesRead: 64,
    schemaWriteBytes: 8192,
    schemaReadBytes: 16384,
} as const

/** Growth of the `scripts` block above this many UTF-8 bytes is refused; shrinking is always allowed. */
export const SCRIPTS_BYTES_MAX = 24 * 1024

export const SCRIPT_HASH_TAG = 'risu-script/1'

/** The names of the built-in workspace tools, the skill reader, the linked-folder tools, the checklist tool and the sub-task tool. A script may not take one. */
export const BUILT_IN_TOOL_NAMES: ReadonlySet<string> = new Set([
    'list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'delete_file', 'move_file', 'read_skill',
    'folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete',
    'update_checklist', 'delegate_task',
])

export type ScriptParamType = 'string' | 'number' | 'integer' | 'boolean'

export interface ScriptInput {
    type: 'object'
    properties: Record<string, { type: ScriptParamType, description?: string }>
    required?: string[]
}

/** A plain copy of one stored entry's hashed fields, safe to hash (never a reactive proxy). */
export interface Script {
    id: string
    name: string
    description: string
    input: ScriptInput
    source: string
    at: number
}

export type ScriptEntryState = 'ok' | 'held' | 'newer' | 'corrupt'

export interface ScriptEntryRead {
    index: number
    /** The stored element, never copied. */
    entry: unknown
    state: ScriptEntryState
    reason?: 'characters'
    /** Present for `ok` and `held` only. */
    script?: Script
}

export type ScriptsBlockState = 'absent' | 'ok' | 'newer' | 'corrupt' | 'config'

export interface ScriptsRead {
    state: ScriptsBlockState
    entries: ScriptEntryRead[]
}

export interface ScriptDraft {
    name: string
    description: string
    input: ScriptInput
    source: string
}

const ENTRY_KEYS: readonly string[] = ['id', 'name', 'description', 'input', 'source', 'at', 'meta']
const INPUT_KEYS: readonly string[] = ['type', 'properties', 'required']
const PROPERTY_KEYS: readonly string[] = ['type', 'description']
const PARAM_TYPES: readonly string[] = ['string', 'number', 'integer', 'boolean']

const encoder = new TextEncoder()

/** Control, format, line/paragraph separator and surrogate characters, except tab, line feed and carriage return. */
export function forbiddenCharIn(text: string): boolean {
    return /(?![\t\n\r])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u.test(text)
}

function points(text: string): number {
    return Array.from(text).length
}

function bytes(text: string): number {
    return encoder.encode(text).length
}

function stringAt(value: unknown): value is string {
    return typeof value === 'string'
}

/** Sets an own enumerable data key, also for the key `__proto__`. */
function setOwn(target: object, key: string, value: unknown): void {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

/** Whether a stored entry holds something a later build wrote or a size this build never writes. Each check guards its own type. */
function isNewerEntry(entry: unknown): boolean {
    if (!isPlainObject(entry)) {
        return false
    }
    if (Object.keys(entry).some(key => !ENTRY_KEYS.includes(key))) {
        return true
    }
    if (stringAt(entry.source) && bytes(entry.source) > SCRIPT_LIMITS.sourceReadBytes) {
        return true
    }
    if (stringAt(entry.description) && points(entry.description) > SCRIPT_LIMITS.descriptionReadPoints) {
        return true
    }
    const input = entry.input
    if (isPlainObject(input)) {
        if (Object.keys(input).some(key => !INPUT_KEYS.includes(key))) {
            return true
        }
        const properties = input.properties
        if (isPlainObject(properties)) {
            const keys = Object.keys(properties)
            if (keys.length > SCRIPT_LIMITS.propertiesRead) {
                return true
            }
            for (const key of keys) {
                const property = properties[key]
                if (!isPlainObject(property)) {
                    continue
                }
                if (Object.keys(property).some(name => !PROPERTY_KEYS.includes(name))) {
                    return true
                }
                if (stringAt(property.description) && points(property.description) > SCRIPT_LIMITS.paramDescriptionReadPoints) {
                    return true
                }
            }
        }
        try {
            if (bytes(JSON.stringify(input)) > SCRIPT_LIMITS.schemaReadBytes) {
                return true
            }
        } catch {
            return false
        }
    }
    return false
}

/** Whether the stored `input` breaks the v1 schema structure. */
function inputIsCorrupt(input: unknown): boolean {
    if (!isPlainObject(input) || input.type !== 'object' || !isPlainObject(input.properties)) {
        return true
    }
    const properties = input.properties
    const keys = Object.keys(properties)
    for (const key of keys) {
        const property = properties[key]
        if (!SCRIPT_KEY_PATTERN.test(key) || !isPlainObject(property) || !PARAM_TYPES.includes(property.type as string)) {
            return true
        }
        if (Object.hasOwn(property, 'description') && !stringAt(property.description)) {
            return true
        }
    }
    if (Object.hasOwn(input, 'required')) {
        const required: unknown = input.required
        if (!Array.isArray(required)) {
            return true
        }
        const seen = new Set<string>()
        for (const item of required as unknown[]) {
            if (!stringAt(item) || seen.has(item) || !keys.includes(item)) {
                return true
            }
            seen.add(item)
        }
    }
    return false
}

function structureIsCorrupt(entry: unknown, dupIds: ReadonlySet<string>, dupNames: ReadonlySet<string>): boolean {
    if (!isPlainObject(entry)) {
        return true
    }
    const { id, name } = entry
    if (!stringAt(id) || !SCRIPT_ID_PATTERN.test(id) || dupIds.has(id)) {
        return true
    }
    if (!stringAt(name) || !SCRIPT_NAME_PATTERN.test(name) || dupNames.has(name)) {
        return true
    }
    if (!stringAt(entry.description) || !stringAt(entry.source)) {
        return true
    }
    return inputIsCorrupt(entry.input)
}

function hasForbiddenChars(entry: Record<string, unknown>): boolean {
    if (forbiddenCharIn(entry.description as string) || forbiddenCharIn(entry.source as string)) {
        return true
    }
    const properties = (entry.input as Record<string, unknown>).properties as Record<string, Record<string, unknown>>
    return Object.keys(properties).some((key) => {
        const description = properties[key].description
        return stringAt(description) && forbiddenCharIn(description)
    })
}

/** Fresh plain copies of the hashed fields. `properties` has no prototype so a key `__proto__` stays an own data key. */
function copyScript(entry: Record<string, unknown>): Script {
    const input = entry.input as Record<string, unknown>
    const stored = input.properties as Record<string, Record<string, unknown>>
    const properties = Object.create(null) as ScriptInput['properties']
    for (const key of Object.keys(stored)) {
        const property: { type: ScriptParamType, description?: string } = { type: stored[key].type as ScriptParamType }
        if (stringAt(stored[key].description)) {
            property.description = stored[key].description
        }
        setOwn(properties, key, property)
    }
    const copy: ScriptInput = { type: 'object', properties }
    if (Array.isArray(input.required)) {
        copy.required = [...(input.required as string[])]
    }
    const at = entry.at
    return {
        id: entry.id as string,
        name: entry.name as string,
        description: entry.description as string,
        input: copy,
        source: entry.source as string,
        at: typeof at === 'number' && Number.isFinite(at) ? at : 0,
    }
}

function readBlock(config: unknown): ScriptsRead {
    if (config === undefined) {
        return { state: 'absent', entries: [] }
    }
    if (isPlainObject(config) && typeof config.v === 'number' && Number.isInteger(config.v) && config.v > 1) {
        return { state: 'newer', entries: [] }
    }
    if (!isPlainObject(config) || classifyConfig(config).kind === 'unreadable') {
        return { state: 'config', entries: [] }
    }
    const block: unknown = config.scripts
    if (block === undefined) {
        return { state: 'absent', entries: [] }
    }
    if (!isPlainObject(block)) {
        return { state: 'corrupt', entries: [] }
    }
    if (typeof block.v === 'number' && Number.isInteger(block.v) && block.v > 1) {
        return { state: 'newer', entries: [] }
    }
    if (block.v !== 1) {
        return { state: 'corrupt', entries: [] }
    }
    const list: unknown = block.entries
    if (list !== undefined && !Array.isArray(list)) {
        return { state: 'corrupt', entries: [] }
    }
    const stored: unknown[] = []
    if (Array.isArray(list)) {
        for (let i = 0; i < list.length; i++) {
            stored.push((list as unknown[])[i])
        }
    }
    if (stored.length > SCRIPT_LIMITS.entriesRead) {
        return { state: 'newer', entries: [] }
    }
    // Every entry with a string id or name takes part in the duplicate rules, newer entries included.
    const idCount = new Map<string, number>()
    const nameCount = new Map<string, number>()
    for (const entry of stored) {
        if (isPlainObject(entry)) {
            if (stringAt(entry.id)) {
                idCount.set(entry.id, (idCount.get(entry.id) ?? 0) + 1)
            }
            if (stringAt(entry.name)) {
                nameCount.set(entry.name, (nameCount.get(entry.name) ?? 0) + 1)
            }
        }
    }
    const dupIds = new Set([...idCount].filter(([, count]) => count > 1).map(([id]) => id))
    const dupNames = new Set([...nameCount].filter(([, count]) => count > 1).map(([name]) => name))
    const entries = stored.map((entry, index): ScriptEntryRead => {
        if (isNewerEntry(entry)) {
            return { index, entry, state: 'newer' }
        }
        if (structureIsCorrupt(entry, dupIds, dupNames)) {
            return { index, entry, state: 'corrupt' }
        }
        const record = entry as Record<string, unknown>
        if (hasForbiddenChars(record)) {
            return { index, entry, state: 'held', reason: 'characters', script: copyScript(record) }
        }
        return { index, entry, state: 'ok', script: copyScript(record) }
    })
    return { state: 'ok', entries }
}

/**
 * Reads a workspace config's `scripts` block. Pure: never throws, never writes or freezes the stored record. A throw while
 * reading (a hostile getter) gives state `config`.
 */
export function readScripts(config: unknown): ScriptsRead {
    try {
        return readBlock(config)
    } catch {
        return { state: 'config', entries: [] }
    }
}

/**
 * The stored-shape fields of a draft, or null when it breaks a write cap, a type rule, the character rule or takes a built-in
 * name. `input` is rebuilt in the stored key order `type, properties, required`.
 */
export function cleanScriptDraft(draft: unknown): ScriptDraft | null {
    if (!isPlainObject(draft)) {
        return null
    }
    const { name, description, source, input } = draft
    if (!stringAt(name) || !SCRIPT_NAME_PATTERN.test(name) || BUILT_IN_TOOL_NAMES.has(name)) {
        return null
    }
    if (!stringAt(description) || points(description) < 1 || points(description) > SCRIPT_LIMITS.descriptionWritePoints
        || forbiddenCharIn(description)) {
        return null
    }
    if (!stringAt(source) || bytes(source) < 1 || bytes(source) > SCRIPT_LIMITS.sourceWriteBytes || forbiddenCharIn(source)) {
        return null
    }
    if (!isPlainObject(input) || input.type !== 'object' || !isPlainObject(input.properties)) {
        return null
    }
    if (Object.keys(input).some(key => !INPUT_KEYS.includes(key))) {
        return null
    }
    const given = input.properties
    const keys = Object.keys(given)
    if (keys.length > SCRIPT_LIMITS.propertiesWrite) {
        return null
    }
    const properties = {} as ScriptInput['properties']
    for (const key of keys) {
        const property = given[key]
        // A written parameter may not be named `__proto__`: a stored one still reads, but no build writes a new one.
        if (key === '__proto__' || !SCRIPT_KEY_PATTERN.test(key) || !isPlainObject(property) || !PARAM_TYPES.includes(property.type as string)
            || Object.keys(property).some(field => !PROPERTY_KEYS.includes(field))) {
            return null
        }
        const clean: { type: ScriptParamType, description?: string } = { type: property.type as ScriptParamType }
        if (Object.hasOwn(property, 'description')) {
            const text = property.description
            if (!stringAt(text) || points(text) < 1 || points(text) > SCRIPT_LIMITS.paramDescriptionWritePoints
                || forbiddenCharIn(text)) {
                return null
            }
            clean.description = text
        }
        setOwn(properties, key, clean)
    }
    const cleanInput: ScriptInput = { type: 'object', properties }
    if (Object.hasOwn(input, 'required')) {
        const required: unknown = input.required
        if (!Array.isArray(required)) {
            return null
        }
        const list: string[] = []
        for (const item of required as unknown[]) {
            if (!stringAt(item) || list.includes(item) || !keys.includes(item)) {
                return null
            }
            list.push(item)
        }
        cleanInput.required = list
    }
    if (bytes(JSON.stringify(cleanInput)) > SCRIPT_LIMITS.schemaWriteBytes) {
        return null
    }
    return { name, description, input: cleanInput, source }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && a.every((byte, index) => byte === b[index])
}

/**
 * Whether two scripts agree on the four fields `scriptHash` covers, so equal fields give equal hashes. `input` is compared
 * by its canonical bytes, so key insertion order does not matter. `id`, `at` and `meta` are not compared.
 */
export function sameHashedFields(a: Pick<Script, 'name' | 'description' | 'input' | 'source'>, b: Pick<Script, 'name' | 'description' | 'input' | 'source'>): boolean {
    return a.name === b.name && a.description === b.description && a.source === b.source
        && sameBytes(encodeCanonicalJson(a.input), encodeCanonicalJson(b.input))
}

/**
 * The content hash an approval binds: SHA-256 of the canonical JSON of the tag and the four hashed fields. `id`, `at` and
 * `meta` are not hashed. Compute it from the `script` copy `readScripts` returns for the stored entry, never from a draft.
 */
export async function scriptHash(script: Pick<Script, 'name' | 'description' | 'input' | 'source'>): Promise<string> {
    const { name, description, input, source } = script
    return await sha256Hex(encodeCanonicalJson({ k: SCRIPT_HASH_TAG, name, description, input, source }))
}
