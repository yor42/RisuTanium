// The per-character meta of `risutaniumCharMeta`: a memo, a library thumbnail path, a change log and import markers, kept in
// one fork-only field of the config root. It never enters a card export or a settings-only `.rtb`, and rides in the `.bin`
// and the full `.rtb` as an unknown root key (the field has no unit type, format bump or load default).
//
// Standing rules:
// - v1 is frozen once merged. Later builds read every earlier `v`, upgrading in memory with no eager rewrite.
// - An unreadable value (a shape this build does not accept) is read as empty and never overwritten. User writers return
//   'unreadable' and the caller announces it once (`announceCharMetaUnreadable`); `appendLog` has no notice path.
// - Strict readability is the reversible direction: a shape v1 refuses can later gain meaning, a shape v1 accepts cannot be
//   withdrawn. The two extension rules are the only exceptions to "an unknown key makes the value unreadable": an unknown
//   source inside `imports` is kept byte-equal, and an unknown log `kind` is kept.
// - There is no per-entry extension slot. Any new per-character item is a `v` bump; older builds then read the meta as empty
//   and refuse writes. This is a recorded choice, not an oversight.
// - Asset paths are kept from anywhere in the value, in `CHAR_META_ASSET_PATH` form only (see `characterMetaRefs.ts`).
// - The change-log merge is a union that ignores the merge base, so a later "clear history" would be undone by a merge.
//
// Every write goes through the reactive `DBState.db` (or a raw boot tree followed by `markBootWrite`), never a snapshot copy.
// A writer never creates an entry that no slot carries, and the root is created only by an operation that writes.
// This module imports the leaf and types only, so the delta, the collectors and the boot repair can all import it.

import type { JsonValue } from './storage/blockFrame'
import { carriedCharId } from './characterMetaRefs'

export const MEMO_MAX = 2000
export const LOG_MAX = 20
export const KNOWN_IMPORT_SOURCES = ['cmv5', 'assetGod', 'pluginManager', 'moduleManager'] as const
export type ImportSource = typeof KNOWN_IMPORT_SOURCES[number]
export type CharMetaLogRow = [time: number, kind: string] | [time: number, kind: string, count: number]
export interface CharMetaEntry { chaId: string, memo?: string, thumb?: string, log?: CharMetaLogRow[] }
export interface CharMetaImportMarker { done?: number, dismissed?: number }
export interface CharMetaV1 { v: 1, entries: CharMetaEntry[], imports?: Record<string, JsonValue> }
export interface CharMetaHost { risutaniumCharMeta?: unknown, characters: ReadonlyArray<{ chaId?: string } | null | undefined> }
export type CharMetaRead = { kind: 'absent' } | { kind: 'readable', value: CharMetaV1 } | { kind: 'unreadable' }
export type CharMetaWrite = 'written' | 'unchanged' | 'unreadable' | 'gone'
export type CharMetaIndex = { kind: 'unreadable' } | { kind: 'readable', entry(chaId: string): Readonly<CharMetaEntry> | undefined, marker(source: ImportSource): Readonly<CharMetaImportMarker> | undefined }
export interface CharMetaBatch {
    setMemo(chaId: string, text: string): 'written' | 'unchanged' | 'gone'
    setThumb(chaId: string, path: string | null): 'written' | 'unchanged' | 'gone'
    appendLog(chaId: string, kind: string, count?: number, now?: number): 'written' | 'unchanged' | 'gone'
    copyEntry(fromChaId: string, toChaId: string): 'written' | 'unchanged' | 'gone'
    setImportMarker(source: ImportSource, key: 'done' | 'dismissed', at: number): 'written' | 'unchanged'
}

const ROOT_KEYS: ReadonlySet<string> = new Set(['v', 'entries', 'imports'])
const ENTRY_KEYS: ReadonlySet<string> = new Set(['chaId', 'memo', 'thumb', 'log'])
const MARKER_KEYS: ReadonlySet<string> = new Set(['done', 'dismissed'])

/** A plain object or a null-prototype object. A Svelte state proxy reports its target's prototype, so it passes. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
    for (const key of Object.keys(value)) {
        if (!allowed.has(key)) {
            return false
        }
    }
    return true
}

function isLogRow(row: unknown): row is CharMetaLogRow {
    if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3)) {
        return false
    }
    return typeof row[0] === 'number' && Number.isFinite(row[0]) && typeof row[1] === 'string'
        && (row.length === 2 || (typeof row[2] === 'number' && Number.isFinite(row[2])))
}

function isEntry(value: unknown): value is CharMetaEntry {
    if (!isPlainObject(value) || !hasOnlyKeys(value, ENTRY_KEYS)) {
        return false
    }
    if (typeof value.chaId !== 'string' || value.chaId === '') {
        return false
    }
    if (Object.hasOwn(value, 'memo') && typeof value.memo !== 'string') {
        return false
    }
    if (Object.hasOwn(value, 'thumb') && (typeof value.thumb !== 'string' || value.thumb === '')) {
        return false
    }
    if (Object.hasOwn(value, 'log') && (!Array.isArray(value.log) || !value.log.every(isLogRow))) {
        return false
    }
    return true
}

function isKnownSource(source: string): boolean {
    return (KNOWN_IMPORT_SOURCES as readonly string[]).includes(source)
}

function areImportsReadable(imports: unknown): boolean {
    if (!isPlainObject(imports)) {
        return false
    }
    for (const source of Object.keys(imports)) {
        const marker = imports[source]
        if (!isPlainObject(marker)) {
            return false
        }
        if (isKnownSource(source)) {
            if (!hasOnlyKeys(marker, MARKER_KEYS)) {
                return false
            }
            for (const key of Object.keys(marker)) {
                const at = marker[key]
                if (typeof at !== 'number' || !Number.isFinite(at)) {
                    return false
                }
            }
        }
    }
    return true
}

type Inspected = { kind: 'absent' } | { kind: 'unreadable' } | { kind: 'readable', value: CharMetaV1, entries: CharMetaEntry[] }

/** One validation pass. The root's `entries` is read once and returned, so a caller never re-reads it through a proxy. */
function inspect(value: unknown): Inspected {
    if (value === null || value === undefined) {
        return { kind: 'absent' }
    }
    if (!isPlainObject(value) || !hasOnlyKeys(value, ROOT_KEYS) || value.v !== 1) {
        return { kind: 'unreadable' }
    }
    const entries = value.entries
    if (!Array.isArray(entries)) {
        return { kind: 'unreadable' }
    }
    const seen = new Set<string>()
    for (const entry of entries) {
        if (!isEntry(entry) || seen.has(entry.chaId)) {
            return { kind: 'unreadable' }
        }
        seen.add(entry.chaId)
    }
    if (Object.hasOwn(value, 'imports') && !areImportsReadable(value.imports)) {
        return { kind: 'unreadable' }
    }
    return { kind: 'readable', value: value as unknown as CharMetaV1, entries: entries as CharMetaEntry[] }
}

/**
 * Reads the stored value. `null` and `undefined` are absent. A readable result is the live object: callers treat it as
 * read-only and write only through the writers below.
 */
export function readCharMeta(value: unknown): CharMetaRead {
    const read = inspect(value)
    return read.kind === 'readable' ? { kind: 'readable', value: read.value } : read
}

/** The entry for `chaId`, or undefined when the value is absent, unreadable or has no such entry. */
export function charMetaEntry(host: CharMetaHost, chaId: string): Readonly<CharMetaEntry> | undefined {
    const read = inspect(host.risutaniumCharMeta)
    return read.kind === 'readable' ? read.entries.find((entry) => entry.chaId === chaId) : undefined
}

/** The marker for `source`, or undefined when the value is absent, unreadable or has no such source. */
export function importMarker(host: CharMetaHost, source: ImportSource): Readonly<CharMetaImportMarker> | undefined {
    const read = inspect(host.risutaniumCharMeta)
    return read.kind === 'readable' ? markerOf(read.value, source) : undefined
}

function markerOf(root: CharMetaV1, source: ImportSource): Readonly<CharMetaImportMarker> | undefined {
    const imports = root.imports
    if (imports === undefined || !Object.hasOwn(imports, source)) {
        return undefined
    }
    return imports[source] as CharMetaImportMarker
}

/** One validation, then lookups by id: for lists and grids that read many entries. An absent value is readable and empty. */
export function charMetaIndex(host: CharMetaHost): CharMetaIndex {
    const read = inspect(host.risutaniumCharMeta)
    if (read.kind === 'unreadable') {
        return read
    }
    const byId = new Map<string, CharMetaEntry>()
    let root: CharMetaV1 | null = null
    if (read.kind === 'readable') {
        root = read.value
        for (const entry of read.entries) {
            byId.set(entry.chaId, entry)
        }
    }
    return {
        kind: 'readable',
        entry: (chaId) => byId.get(chaId),
        marker: (source) => root === null ? undefined : markerOf(root, source),
    }
}

/** The ids the slots carry, by the one carriage predicate. Live, trashed and cold-stub slots all count. */
function carriedIds(host: CharMetaHost): Set<string> {
    const ids = new Set<string>()
    if (!Array.isArray(host.characters)) {
        return ids
    }
    for (const slot of host.characters) {
        if (typeof slot !== 'object' || slot === null || Array.isArray(slot)) {
            continue
        }
        const id = carriedCharId(Reflect.get(slot, 'chaId'))
        if (id !== null) {
            ids.add(id)
        }
    }
    return ids
}

/** Clips to `MEMO_MAX` UTF-16 units without splitting a surrogate pair. */
function clipMemo(text: string): string {
    if (text.length <= MEMO_MAX) {
        return text
    }
    let end = MEMO_MAX
    const before = text.charCodeAt(end - 1)
    const after = text.charCodeAt(end)
    if (before >= 0xD800 && before <= 0xDBFF && after >= 0xDC00 && after <= 0xDFFF) {
        end -= 1
    }
    return text.slice(0, end)
}

/**
 * Runs `edit` once against the value, synchronously, after one validation and one read of the slot set. Every writer is an
 * `editCharMeta` call with one operation, except `clearImportMarker`, a second standalone root writer that edits the
 * live value itself.
 *
 * Ordering rule for callers: write meta only after the slot is in `host.characters`. A write for a chaId no slot carries
 * returns 'gone' and writes nothing: T4 Duplicate writes after the clone is inserted, an import after the character is
 * pushed. A user action that gets 'gone' (an editor open on a character a fast-forward removed) is silent.
 *
 * An unreadable value returns 'unreadable' without invoking `edit`. On `null` or an absent field `edit` runs against a
 * pending fresh v1 that is assigned to the host only when an operation actually wrote, so a batch of 'gone' and
 * 'unchanged' results leaves an absent field absent and a `null` field `null`. A batch method called after `edit` returns
 * throws.
 */
export function editCharMeta(host: CharMetaHost, edit: (batch: CharMetaBatch) => void): 'written' | 'unchanged' | 'unreadable' {
    const read = inspect(host.risutaniumCharMeta)
    if (read.kind === 'unreadable') {
        return 'unreadable'
    }
    const pending: CharMetaV1 | null = read.kind === 'readable' ? null : { v: 1, entries: [] }
    const root: CharMetaV1 = read.kind === 'readable' ? read.value : pending as CharMetaV1
    const entries: CharMetaEntry[] = read.kind === 'readable' ? read.entries : (pending as CharMetaV1).entries
    const slots = carriedIds(host)
    let wrote = false
    let active = true

    const live = (): void => {
        if (!active) {
            throw new Error('A character meta batch method was called after its edit callback returned.')
        }
    }
    const find = (chaId: string): number => entries.findIndex((entry) => entry.chaId === chaId)
    const ensure = (chaId: string): CharMetaEntry => {
        const at = find(chaId)
        if (at >= 0) {
            return entries[at]
        }
        entries.push({ chaId })
        return entries[entries.length - 1]
    }
    const dropIfEmpty = (chaId: string): void => {
        const at = find(chaId)
        if (at < 0) {
            return
        }
        const entry = entries[at]
        if (!Object.hasOwn(entry, 'memo') && !Object.hasOwn(entry, 'thumb') && (entry.log === undefined || entry.log.length === 0)) {
            entries.splice(at, 1)
        }
    }
    const done = (changed: boolean): 'written' | 'unchanged' => {
        if (changed) {
            wrote = true
            return 'written'
        }
        return 'unchanged'
    }
    /** Sets or removes one of `memo` and `thumb`; true when the entry changed. */
    const setField = (chaId: string, field: 'memo' | 'thumb', value: string | undefined): boolean => {
        const at = find(chaId)
        const current = at >= 0 ? entries[at][field] : undefined
        if (current === value) {
            return false
        }
        if (value === undefined) {
            delete entries[at][field]
            dropIfEmpty(chaId)
        } else {
            ensure(chaId)[field] = value
        }
        return true
    }

    const batch: CharMetaBatch = {
        setMemo(chaId, text) {
            live()
            if (!slots.has(chaId)) {
                return 'gone'
            }
            const clipped = clipMemo(text)
            return done(setField(chaId, 'memo', clipped === '' ? undefined : clipped))
        },
        setThumb(chaId, path) {
            live()
            if (!slots.has(chaId)) {
                return 'gone'
            }
            return done(setField(chaId, 'thumb', path === null || path === '' ? undefined : path))
        },
        appendLog(chaId, kind, count, now) {
            live()
            if (!slots.has(chaId)) {
                return 'gone'
            }
            const time = now !== undefined && Number.isFinite(now) ? now : Date.now()
            const row: CharMetaLogRow = typeof count === 'number' && Number.isFinite(count) ? [time, kind, count] : [time, kind]
            const entry = ensure(chaId)
            if (entry.log === undefined) {
                entry.log = []
            }
            entry.log.push(row)
            if (entry.log.length > LOG_MAX) {
                entry.log.splice(0, entry.log.length - LOG_MAX)
            }
            return done(true)
        },
        copyEntry(fromChaId, toChaId) {
            live()
            if (!slots.has(toChaId)) {
                return 'gone'
            }
            const source = entries[find(fromChaId)]
            const memo = source?.memo
            const thumb = source?.thumb
            const memoChanged = setField(toChaId, 'memo', memo)
            const thumbChanged = setField(toChaId, 'thumb', thumb)
            return done(memoChanged || thumbChanged)
        },
        setImportMarker(source, key, at) {
            live()
            if (!Number.isFinite(at)) {
                return 'unchanged'
            }
            if (root.imports === undefined) {
                root.imports = {}
            }
            const imports = root.imports
            if (!Object.hasOwn(imports, source)) {
                imports[source] = {}
            }
            const marker = imports[source] as CharMetaImportMarker
            if (marker[key] === at) {
                return 'unchanged'
            }
            marker[key] = at
            return done(true)
        },
    }

    try {
        edit(batch)
    } finally {
        active = false
    }
    if (!wrote) {
        return 'unchanged'
    }
    if (pending !== null) {
        host.risutaniumCharMeta = pending
    }
    return 'written'
}

/** Sets or clears the memo. Longer text is clipped to `MEMO_MAX` without splitting a surrogate pair; '' removes it. */
export function setMemo(host: CharMetaHost, chaId: string, text: string): CharMetaWrite {
    let result: CharMetaWrite = 'unchanged'
    const status = editCharMeta(host, (batch) => { result = batch.setMemo(chaId, text) })
    return status === 'unreadable' ? status : result
}

/** Sets the library thumbnail path, or clears it with null. The path must come from an already resolved `saveAsset`. */
export function setThumb(host: CharMetaHost, chaId: string, path: string | null): CharMetaWrite {
    let result: CharMetaWrite = 'unchanged'
    const status = editCharMeta(host, (batch) => { result = batch.setThumb(chaId, path) })
    return status === 'unreadable' ? status : result
}

/** Appends `[now, kind]` or `[now, kind, count]` and keeps the newest `LOG_MAX` rows. An unreadable value is skipped silently. */
export function appendLog(host: CharMetaHost, chaId: string, kind: string, count?: number, now?: number): CharMetaWrite {
    let result: CharMetaWrite = 'unchanged'
    const status = editCharMeta(host, (batch) => { result = batch.appendLog(chaId, kind, count, now) })
    return status === 'unreadable' ? status : result
}

/**
 * Copies memo and thumb, never the log, from `from` to `to`. Only the target is checked against the slots: call it after the
 * clone is in `host.characters`. A field the source lacks is removed from the target; an entry left empty is removed.
 */
export function copyEntry(host: CharMetaHost, from: string, to: string): CharMetaWrite {
    let result: CharMetaWrite = 'unchanged'
    const status = editCharMeta(host, (batch) => { result = batch.copyEntry(from, to) })
    return status === 'unreadable' ? status : result
}

/** Sets `imports[source][key]`. Takes no chaId and never returns 'gone'; unknown sources and keys stay byte-equal. */
export function setImportMarker(host: CharMetaHost, source: ImportSource, key: 'done' | 'dismissed', at: number): 'written' | 'unchanged' | 'unreadable' {
    let result: 'written' | 'unchanged' = 'unchanged'
    const status = editCharMeta(host, (batch) => { result = batch.setImportMarker(source, key, at) })
    return status === 'unreadable' ? status : result
}

/**
 * Removes `imports[source].done` only when it still equals `ifAt`, so an undo never clears the `done` of a later run. Nothing
 * else changes: other sources, the other key and the entries stay byte-equal, and an unreadable value is left as it is.
 */
export function clearImportMarker(host: CharMetaHost, source: ImportSource, key: 'done', ifAt: number): 'written' | 'unchanged' | 'unreadable' {
    const read = inspect(host.risutaniumCharMeta)
    if (read.kind === 'unreadable') {
        return 'unreadable'
    }
    if (read.kind === 'absent') {
        return 'unchanged'
    }
    const marker = markerOf(read.value, source) as CharMetaImportMarker | undefined
    if (marker === undefined || marker[key] !== ifAt) {
        return 'unchanged'
    }
    delete marker[key]
    return 'written'
}

/**
 * Awaits `save()` and then sets the thumbnail from the host the callback returns at that moment, so readability and the slot
 * check are decided after the await. A rejected save is rethrown unchanged and nothing is written: `saveAsset` rejects with
 * an already classified error that callers surface through their own error path.
 */
export async function setThumbAfterSave(host: () => CharMetaHost, chaId: string, save: () => Promise<string>): Promise<CharMetaWrite> {
    const path = await save()
    return setThumb(host(), chaId, path)
}

/**
 * Removes every entry that no slot carries (live, trashed and cold-stub slots all carry theirs); an entry under an id no
 * build can key is removed too. Returns whether it changed the value. An absent or unreadable value is left as it is and the
 * field is never created. It never touches assets.
 *
 * Invariant: a new permanent-removal path calls the inlay cleanup, `reconcileChatDraftsNow` and this reconcile. Trash never
 * reconciles.
 */
export function reconcileCharMeta(host: CharMetaHost): boolean {
    if (!Array.isArray(host.characters)) {
        return false
    }
    const read = inspect(host.risutaniumCharMeta)
    if (read.kind !== 'readable') {
        return false
    }
    const slots = carriedIds(host)
    let changed = false
    for (let at = read.entries.length - 1; at >= 0; at--) {
        if (!slots.has(read.entries[at].chaId)) {
            read.entries.splice(at, 1)
            changed = true
        }
    }
    return changed
}
