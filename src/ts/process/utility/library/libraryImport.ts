import { zipSync } from 'fflate'
import { v4 } from 'uuid'
import { sha256Hex } from '../../../assetHash'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { requestSaveNow, saveAsset } from '../../../globalApi.svelte'
import { bundledFor } from '../../../skills/registry'
import { splitSkillText, type FrontmatterRefusal } from '../../../skills/frontmatter'
import { storeAssetLimitBytes } from '../../../storage/assetLimit'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { getAppStore } from '../../../storage/store/appStore'
import { DBState } from '../../../stores.svelte'
import { isBusy, withBusy } from '../../memory/busyActions'
import { planZipImport, type ZipArchiveRefusal, type ZipRefusedEntry } from '../workspace/workspaceZip'
import { readWorkspaceConfig } from '../workspace/workspaceConfig'
import { LIBRARY_LIMIT_RULES, readLibraryLimits, type EffectiveLibraryLimits } from './libraryLimits'
import { LIBRARY_SOURCE_NAME_MAX, readLibraryList, readLibraryRecord, type LibraryRecord } from './libraryRecord'
import { libraryContentHash, unpackLibraryZip, type LibraryFile } from './libraryRead'

/**
 * The import and delete transactions of the skill library (zip intake only; folder import is deferred). Data side only: every
 * question to the person arrives as an injected callback and every outcome is a typed value, so this module shows no notice.
 *
 * Write order of an import: guards, intake, the same-name question, the guards again, then under one busy entry the zip is
 * built, checked against the store's asset limit, written, read back and compared by SHA-256, and only then, in one
 * synchronous step on the LIVE list and LIVE limits, the record is added. A refusal after the write leaves an orphan asset
 * that a later sweep reclaims. No list read before an await is ever written back.
 */

/** The name the zip is saved under: the store derives the key `assets/sk-<sha256>.risuskill` from it and the content id. */
const ARCHIVE_FILE_NAME = 'x.risuskill'
const SKILL_FILE = 'SKILL.md'

export type LibraryIntakeRefusal =
    | { reason: 'archive', archive: ZipArchiveRefusal, detail: string }
    | { reason: 'files-refused', refused: ZipRefusedEntry[] }
    | { reason: 'no-skill-md' }
    | { reason: 'multiple-skill-md', paths: string[] }
    | { reason: 'bad-layout' }
    | { reason: 'frontmatter', refusal: FrontmatterRefusal }
    | { reason: 'bundled-name', name: string }
    | { reason: 'too-many-files', files: number, limit: number }
    | { reason: 'entry-too-large', bytes: number, limit: number }

export interface ParsedLibraryEntry {
    name: string
    description: string
    version?: string
    files: LibraryFile[]
    /** UTF-8 bytes of every file's text, together. */
    bytes: number
    /** Content hash of the file set. */
    hash: string
}

export type LibraryIntakeResult = { ok: true, entry: ParsedLibraryEntry } | { ok: false, refusal: LibraryIntakeRefusal }

function isPlainObjectValue(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function lastSegment(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1)
}

function bundledNames(): Set<string> {
    return new Set([...bundledFor('iris'), ...bundledFor('workspace')].map(skill => skill.name))
}

/**
 * The most an entry may hold in a per-entry measure (`entryFiles` files, `entryBytes` bytes). A replace passes a lowered limit
 * when it is no larger than the record it replaces (`replacedMeasure`; 0 for a new entry), but never the key's hard ceiling.
 */
function perEntryAllowance(key: 'entryFiles' | 'entryBytes', limit: number, replacedMeasure: number): number {
    return Math.min(Math.max(limit, replacedMeasure), LIBRARY_LIMIT_RULES[key].hard ?? Number.POSITIVE_INFINITY)
}

/**
 * Reads a zip into one entry: every member must be accepted text (a refused member refuses the whole entry, since a skill
 * is one set), exactly one `SKILL.md` sits at the root or inside the one top folder that holds every file, its frontmatter
 * parses, its name is no bundled skill's and the limits hold. `audience` and `allowed-tools` keys stay text in the file.
 */
export function intakeLibraryZip(bytes: Uint8Array, limits: EffectiveLibraryLimits, replacing?: (name: string) => LibraryRecord | null): LibraryIntakeResult {
    const plan = planZipImport(bytes, [], limits.fileBytes)
    if (plan.ok === false) {
        return { ok: false, refusal: { reason: 'archive', archive: plan.reason, detail: plan.detail } }
    }
    if (plan.refused.length > 0) {
        return { ok: false, refusal: { reason: 'files-refused', refused: plan.refused } }
    }
    const skillPaths = plan.accepted.map(file => file.path).filter(path => lastSegment(path) === SKILL_FILE)
    if (skillPaths.length === 0) {
        return { ok: false, refusal: { reason: 'no-skill-md' } }
    }
    if (skillPaths.length > 1) {
        return { ok: false, refusal: { reason: 'multiple-skill-md', paths: skillPaths } }
    }
    const skillPath = skillPaths[0]
    const depth = skillPath.split('/').length
    if (depth > 2) {
        return { ok: false, refusal: { reason: 'no-skill-md' } }
    }
    const prefix = depth === 2 ? skillPath.slice(0, skillPath.indexOf('/') + 1) : ''
    const files: LibraryFile[] = []
    const protoMembers: ZipRefusedEntry[] = []
    for (const file of plan.accepted) {
        if (!file.path.startsWith(prefix)) {
            return { ok: false, refusal: { reason: 'bad-layout' } }
        }
        const path = file.path.slice(prefix.length)
        // A stored path of exactly `__proto__` cannot be a key of the zip writer's member table: it would set the table's
        // prototype instead, so the member is refused here by name rather than written as something else.
        if (path === '__proto__') {
            protoMembers.push({ name: file.path, reason: 'bad-name', detail: 'The path __proto__ is not allowed.' })
            continue
        }
        files.push({ path, text: file.text })
    }
    if (protoMembers.length > 0) {
        return { ok: false, refusal: { reason: 'files-refused', refused: protoMembers } }
    }
    const skill = files.find(file => file.path === SKILL_FILE)
    if (skill === undefined) {
        return { ok: false, refusal: { reason: 'no-skill-md' } }
    }
    const split = splitSkillText(skill.text)
    if (split.ok === false) {
        return { ok: false, refusal: { reason: 'frontmatter', refusal: split.reason } }
    }
    if (bundledNames().has(split.name)) {
        return { ok: false, refusal: { reason: 'bundled-name', name: split.name } }
    }
    const replaced = replacing === undefined ? null : replacing(split.name)
    const filesLimit = perEntryAllowance('entryFiles', limits.entryFiles, replaced === null ? 0 : replaced.files)
    if (files.length > filesLimit) {
        return { ok: false, refusal: { reason: 'too-many-files', files: files.length, limit: filesLimit } }
    }
    const encoder = new TextEncoder()
    const total = files.reduce((sum, file) => sum + encoder.encode(file.text).length, 0)
    const bytesLimit = perEntryAllowance('entryBytes', limits.entryBytes, replaced === null ? 0 : replaced.bytes)
    if (total > bytesLimit) {
        return { ok: false, refusal: { reason: 'entry-too-large', bytes: total, limit: bytesLimit } }
    }
    const entry: ParsedLibraryEntry = { name: split.name, description: split.description, files, bytes: total, hash: libraryContentHash(files) }
    if (split.version !== undefined) {
        entry.version = split.version
    }
    return { ok: true, entry }
}

export type SameNameChoice = 'replace' | 'keep' | 'cancel'

export interface LibraryImportRequest {
    bytes: Uint8Array
    /** The archive's file name, shown as the entry's source (cut to the record's limit). */
    sourceName: string
    /** Asked once, only when a readable user record already has the entry's name. `keep` imports nothing. */
    confirmSameName: (existing: LibraryRecord) => Promise<SameNameChoice>
    now?: () => number
    newId?: () => string
    /** The most bytes the store takes for one asset; defaults to the page's store limit. */
    storeLimitBytes?: () => number
}

export type LibraryOverLimit = 'entries' | 'totalBytes'

export type LibraryImportOutcome =
    | { ok: true, record: LibraryRecord, replaced: boolean }
    | { ok: false, kind: 'busy' | 'restoring' | 'readOnly' | 'listUnreadable' | 'listChanged' | 'filesDamaged' | 'cancelled' | 'keptExisting' }
    | { ok: false, kind: 'refused', refusal: LibraryIntakeRefusal }
    | { ok: false, kind: 'overLimit', limit: LibraryOverLimit }
    | { ok: false, kind: 'entry-too-large-for-store', bytes: number, limit: number }
    | { ok: false, kind: 'writeFailed', error: unknown }

/** Whether another action or a restore is running now. A restore may start during a dialog, so this is asked again before the write. */
function refusalWhileOtherWork(): 'busy' | 'restoring' | null {
    // Both asks (before the question and before the write) skip an export that is waiting on an Android save dialog (marked).
    if (isBusy({ ignoreDialogWaits: true })) {
        return 'busy'
    }
    if (restoreInProgress()) {
        return 'restoring'
    }
    return null
}

function pageIsReadOnly(): boolean {
    return getPageStorageMode().kind === 'read-only'
}

/** The first readable record whose name is `name`. */
function findByName(list: unknown, name: string): LibraryRecord | null {
    const read = readLibraryList(list)
    if (read.ok === false) {
        return null
    }
    for (const item of read.entries) {
        if (item.read.ok && item.read.record.name === name) {
            return item.read.record
        }
    }
    return null
}

/**
 * Whether adding `entry` (replacing `replacedId`, or nothing) would pass the entries or total-bytes limit on `list`. Only a
 * write that grows the library is checked: a replace never adds a record, and a replace that does not raise the total passes
 * even when the library is already over a lowered limit.
 */
function overLimitOf(list: readonly unknown[], limits: EffectiveLibraryLimits, replacedId: string | null, entryBytes: number): LibraryOverLimit | null {
    let replacedBytes = 0
    let replacedFound = false
    let total = 0
    for (const raw of list) {
        const read = readLibraryRecord(raw)
        if (read.ok) {
            total += read.record.bytes
            if (replacedId !== null && !replacedFound && read.record.id === replacedId) {
                replacedFound = true
                replacedBytes = read.record.bytes
            }
        }
    }
    if (!replacedFound && list.length + 1 > limits.entries) {
        return 'entries'
    }
    const after = total - replacedBytes + entryBytes
    if (after > total && after > limits.totalBytes) {
        return 'totalBytes'
    }
    return null
}

function buildRecord(entry: ParsedLibraryEntry, request: LibraryImportRequest, key: string, id: string): LibraryRecord {
    const record: LibraryRecord = {
        v: 1,
        id,
        kind: 'skill',
        name: entry.name,
        description: entry.description,
        hash: entry.hash,
        bytes: entry.bytes,
        files: entry.files.length,
        importedAt: (request.now ?? Date.now)(),
        source: { type: 'zip', name: request.sourceName.slice(0, LIBRARY_SOURCE_NAME_MAX) },
        asset: key,
    }
    // Never an own `undefined` key: the optional version is set only when the file has one.
    if (entry.version !== undefined) {
        record.version = entry.version
    }
    return record
}

const UTF8_BOM = [0xef, 0xbb, 0xbf]

/**
 * The bytes a file is stored as. The zip reader's decoder drops one leading BOM, so a text that itself starts with U+FEFF is
 * stored behind one extra BOM and decodes to exactly the text that was hashed.
 */
function encodeLibraryText(text: string): Uint8Array {
    const body = new TextEncoder().encode(text)
    if (!text.startsWith('\uFEFF')) {
        return body
    }
    const out = new Uint8Array(UTF8_BOM.length + body.length)
    out.set(UTF8_BOM, 0)
    out.set(body, UTF8_BOM.length)
    return out
}

/** The write phase, run under the busy entry. */
async function writeEntry(entry: ParsedLibraryEntry, request: LibraryImportRequest, existing: LibraryRecord | null): Promise<LibraryImportOutcome> {
    const entries: Record<string, Uint8Array> = Object.create(null) as Record<string, Uint8Array>
    for (const file of entry.files) {
        entries[file.path] = encodeLibraryText(file.text)
    }
    const zip = zipSync(entries)
    // The zip must read back, by the read's own rules, as the files that were hashed; otherwise nothing is written.
    if (unpackLibraryZip(zip, entry.hash) === null) {
        return { ok: false, kind: 'filesDamaged' }
    }
    const storeLimit = (request.storeLimitBytes ?? storeAssetLimitBytes)()
    if (zip.length > storeLimit) {
        return { ok: false, kind: 'entry-too-large-for-store', bytes: zip.length, limit: storeLimit }
    }
    let hash: string
    let key: string
    try {
        hash = await sha256Hex(zip)
        key = await saveAsset(zip, 'sk-' + hash, ARCHIVE_FILE_NAME)
    } catch (error) {
        return { ok: false, kind: 'writeFailed', error }
    }
    if (!/^assets\/sk-[0-9a-f]{64}\.risuskill$/.test(key)) {
        return { ok: false, kind: 'writeFailed', error: new Error(`The store named the archive ${key}.`) }
    }
    // The file must read back as the bytes that were built: a store that answers success for damaged or absent data (or a
    // file left from an earlier damaged write) never gets a record.
    try {
        const stored = (await (await getAppStore()).read(key)).bytes
        if (stored === null || await sha256Hex(stored) !== hash) {
            return { ok: false, kind: 'filesDamaged' }
        }
    } catch (error) {
        return { ok: false, kind: 'writeFailed', error }
    }
    // From here to the return there is no await: the list and the limits are read live and written in the same step.
    const liveRaw: unknown = DBState.db.utilityLibrary
    if (liveRaw !== undefined && !Array.isArray(liveRaw)) {
        return { ok: false, kind: 'listUnreadable' }
    }
    const live = liveRaw === undefined ? undefined : liveRaw as unknown[]
    const list: unknown[] = live ?? []
    let at = -1
    if (existing !== null) {
        at = list.findIndex(raw => isPlainObjectValue(raw) && raw.id === existing.id && readLibraryRecord(raw).ok)
    }
    // Any readable record with this name that is not the replace target appeared while the question or the write was running.
    const sameName = list.some((raw, index) => {
        if (index === at) {
            return false
        }
        const read = readLibraryRecord(raw)
        return read.ok && read.record.name === entry.name
    })
    if (sameName) {
        return { ok: false, kind: 'listChanged' }
    }
    const limits = readLibraryLimits(DBState.db.utilityLibraryLimits).limits
    const replacedId = at >= 0 && existing !== null ? existing.id : null
    // The per-entry limits are decided here, on the live record being replaced: a replace no larger than it passes a lowered limit.
    const liveReplaced = at >= 0 ? readLibraryRecord(list[at]) : null
    const replacedRecord = liveReplaced !== null && liveReplaced.ok ? liveReplaced.record : null
    const filesLimit = perEntryAllowance('entryFiles', limits.entryFiles, replacedRecord === null ? 0 : replacedRecord.files)
    if (entry.files.length > filesLimit) {
        return { ok: false, kind: 'refused', refusal: { reason: 'too-many-files', files: entry.files.length, limit: filesLimit } }
    }
    const bytesLimit = perEntryAllowance('entryBytes', limits.entryBytes, replacedRecord === null ? 0 : replacedRecord.bytes)
    if (entry.bytes > bytesLimit) {
        return { ok: false, kind: 'refused', refusal: { reason: 'entry-too-large', bytes: entry.bytes, limit: bytesLimit } }
    }
    const over = overLimitOf(list, limits, replacedId, entry.bytes)
    if (over !== null) {
        return { ok: false, kind: 'overLimit', limit: over }
    }
    const record = buildRecord(entry, request, key, replacedId ?? (request.newId ?? v4)())
    if (live === undefined) {
        DBState.db.utilityLibrary = [record]
    } else if (at >= 0) {
        live[at] = record
    } else {
        live.push(record)
    }
    return { ok: true, record, replaced: at >= 0 }
}

export async function importLibraryZip(request: LibraryImportRequest): Promise<LibraryImportOutcome> {
    const early = refusalWhileOtherWork()
    if (early !== null) {
        return { ok: false, kind: early }
    }
    if (pageIsReadOnly()) {
        return { ok: false, kind: 'readOnly' }
    }
    const stored: unknown = DBState.db.utilityLibrary
    if (stored !== undefined && !Array.isArray(stored)) {
        return { ok: false, kind: 'listUnreadable' }
    }
    const verdict = intakeLibraryZip(request.bytes, readLibraryLimits(DBState.db.utilityLibraryLimits).limits, name => findByName(stored, name))
    if (verdict.ok === false) {
        return { ok: false, kind: 'refused', refusal: verdict.refusal }
    }
    const entry = verdict.entry
    const existing = findByName(stored, entry.name)
    if (existing !== null) {
        const choice = await request.confirmSameName(existing)
        if (choice === 'cancel') {
            return { ok: false, kind: 'cancelled' }
        }
        if (choice === 'keep') {
            return { ok: false, kind: 'keptExisting' }
        }
    }
    // The checks and the busy entry are one synchronous step (no await between them), so a restore that checks for busy work
    // can never start beside the write phase.
    const again = refusalWhileOtherWork()
    if (again !== null) {
        return { ok: false, kind: again }
    }
    if (pageIsReadOnly()) {
        return { ok: false, kind: 'readOnly' }
    }
    const outcome = await withBusy('skillLibrary', () => writeEntry(entry, request, existing))
    if (outcome.ok) {
        requestSaveNow()
    }
    return outcome
}

export interface ReferencingWorkspace {
    id: string
    name: string
}

export type DeleteOutcome =
    | { ok: true }
    | { ok: false, kind: 'busy' | 'restoring' | 'readOnly' | 'listUnreadable' | 'changed' | 'declined' }

/** The workspaces whose config holds a user reference to `id`. */
export function workspacesReferencing(id: string): ReferencingWorkspace[] {
    const found: ReferencingWorkspace[] = []
    const workspaces: unknown = DBState.db.utilityWorkspaces
    if (!Array.isArray(workspaces)) {
        return found
    }
    for (const workspace of workspaces as unknown[]) {
        if (!isPlainObjectValue(workspace)) {
            continue
        }
        const read = readWorkspaceConfig(workspace.config)
        if (read.ok && read.config.refs.some(item => item.ref !== null && item.ref.src === 'user' && item.ref.id === id)) {
            found.push({ id: typeof workspace.id === 'string' ? workspace.id : '', name: typeof workspace.name === 'string' ? workspace.name : '' })
        }
    }
    return found
}

/**
 * Deletes one entry of the live list, readable or not (an entry without an id included). `entry` is the value read from the
 * live `DBState.db.utilityLibrary`, never a copy: the live list holds proxies, so a copy is never equal to its element and
 * the call answers `changed`. The element is found again by identity after the question, so a list that changed while the
 * confirm was open deletes the right record or none. References in workspaces stay and resolve as missing; nothing cascades,
 * and no asset file is deleted (a sweep reclaims it once no record names it).
 */
export async function deleteLibraryEntry(
    entry: unknown,
    confirm: (info: { entry: unknown, referencing: ReferencingWorkspace[] }) => Promise<boolean>,
): Promise<DeleteOutcome> {
    const early = refusalWhileOtherWork()
    if (early !== null) {
        return { ok: false, kind: early }
    }
    if (pageIsReadOnly()) {
        return { ok: false, kind: 'readOnly' }
    }
    const stored: unknown = DBState.db.utilityLibrary
    if (stored !== undefined && !Array.isArray(stored)) {
        return { ok: false, kind: 'listUnreadable' }
    }
    const id = isPlainObjectValue(entry) && typeof entry.id === 'string' ? entry.id : null
    const referencing = id === null ? [] : workspacesReferencing(id)
    if (!await confirm({ entry, referencing })) {
        return { ok: false, kind: 'declined' }
    }
    const again = refusalWhileOtherWork()
    if (again !== null) {
        return { ok: false, kind: again }
    }
    if (pageIsReadOnly()) {
        return { ok: false, kind: 'readOnly' }
    }
    const liveRaw: unknown = DBState.db.utilityLibrary
    if (liveRaw !== undefined && !Array.isArray(liveRaw)) {
        return { ok: false, kind: 'listUnreadable' }
    }
    const live = liveRaw === undefined ? [] : liveRaw as unknown[]
    let at = -1
    for (let index = 0; index < live.length; index++) {
        if (live[index] === entry) {
            at = index
            break
        }
    }
    if (at < 0) {
        return { ok: false, kind: 'changed' }
    }
    live.splice(at, 1)
    requestSaveNow()
    return { ok: true }
}
