// The bulk tools of the lorebook list: paste, import from another character, and regex find and replace with a preview.
// Every write is a `LoreOp` whose build the pane hands to `service.objEdit(owner, op.build)` on the open owner, so one
// action is one history step and no other owner is ever written. Reads of other characters copy what they need at once
// and keep nothing.
import type { character, groupChat } from '../../storage/database.svelte'
import { DBState } from '../../stores.svelte'
import type { ColdCopyOutcome } from '../../process/coldCharacterRestore'
import type { ObjDraft, ObjEntry } from '../history/objectListOps'
import type { LoreClipboard } from './loreClipboard.svelte'
import { loreImport } from './loreImport'
import {
    displayNameOf,
    idOf,
    isFolderRow,
    isLinkRow,
    isLoreRow,
    resolveTracked,
    subtreeIndexes,
    trackedOf,
    type LoreHost,
    type LoreTracked,
} from './loreListModel'
import { defaultLoreIds, labelOf, makeOp, plainRow, ready, type LoreIds, type LoreOp } from './loreListOps'
import { runLoreRegex, type LoreRegexRunOptions } from './loreRegexClient'
import { compileLoreRegex, type LoreRegexField, type LoreRegexSpec } from './loreRegexCore'

type Slot = character | groupChat

// ---------------------------------------------------------------- paste

export interface LorePasteSummary {
    count: number
    skipped: number
    /** 1 when the clipboard's source character is private now and nothing was pasted, else 0. */
    restricted: number
}

export interface LorePasteOp extends LoreOp {
    /** What the last build saw: null when that build refused. */
    summary: () => LorePasteSummary | null
}

/** The licence of a character in the open database, read at the moment it is asked. */
export function licenceOfCharacter(chaId: string): string | undefined {
    const found = (DBState.db?.characters ?? []).find((slot) => slot.chaId === chaId)
    return found?.license
}

function appendEntries(host: LoreHost, entries: readonly ObjEntry[], restricted: boolean, ids: LoreIds): LorePasteOp {
    // Entries land outside every folder: a clipboard or an import never carries one.
    const stripped = entries.map((entry) => {
        const copy = plainRow(entry)
        if (copy !== null) delete copy.folder
        return copy
    })
    const inner = loreImport(host, stripped, ids)
    let summary: LorePasteSummary | null = null
    return {
        build: (id, live) => {
            summary = null
            if (restricted) {
                summary = { count: 0, skipped: 0, restricted: 1 }
                return { ok: false, reason: 'unchanged' }
            }
            const result = inner.build(id, live)
            const seen = inner.summary()
            summary = seen === null ? null : { count: seen.count, skipped: seen.skipped, restricted: 0 }
            return result
        },
        landed: () => inner.landed(),
        summary: () => summary,
    }
}

/**
 * Pastes the clipboard at the end of the list in one step, with fresh ids and no folder. A clipboard taken from a
 * character that is private by the time of the paste (`licenceOf` is asked here, not at Copy) pastes nothing and counts
 * one restricted source.
 */
export function lorePaste(host: LoreHost, clipboard: LoreClipboard, licenceOf: (chaId: string) => string | undefined = licenceOfCharacter, ids: LoreIds = defaultLoreIds): LorePasteOp {
    const { source } = clipboard
    const restricted = source.kind === 'character' && source.chaId !== null && licenceOf(source.chaId) === 'private'
    return appendEntries(host, clipboard.entries, restricted, ids)
}

/** Imports the entries a person ticked from `readLoreImportSource`; the same step as a paste. */
export function loreImportPicked(host: LoreHost, entries: readonly ObjEntry[], ids: LoreIds = defaultLoreIds): LorePasteOp {
    return appendEntries(host, entries, false, ids)
}

// ---------------------------------------------------------------- import from another character

export interface LoreImportSourceItem {
    chaId: string
    name: string
    /** An archived stub: its entries are read from cold storage when it is chosen. */
    archived: boolean
}

/**
 * The characters the person may import lore from: not groups, not trashed, not private, and not the open one
 * (`excludeChaId`; null for a module). A stub's licence is unknown until it is read, so a stub is listed and checked
 * after the read.
 */
export function listLoreImportSources(excludeChaId: string | null, characters: readonly Slot[] = DBState.db?.characters ?? []): LoreImportSourceItem[] {
    const items: LoreImportSourceItem[] = []
    for (const slot of characters) {
        if (slot.type === 'group' || slot.trashTime !== undefined || slot.license === 'private') continue
        if (excludeChaId !== null && slot.chaId === excludeChaId) continue
        items.push({ chaId: slot.chaId, name: slot.name, archived: typeof slot.coldstorage === 'string' && slot.coldstorage !== '' })
    }
    return items
}

export interface LoreImportCandidate {
    /** A plain copy with `folder` removed. */
    entry: ObjEntry
    name: string | null
    /** The display name of the folder the entry sat in, for grouping in the picker. */
    folderName: string | null
}

export type LoreImportSourceRead =
    | { status: 'ok'; candidates: LoreImportCandidate[] }
    | { status: 'restricted' }
    | { status: 'failed'; reason: 'missing' | 'unreadable' | 'mismatch' }

export interface LoreImportSourceDeps {
    characters?: () => readonly Slot[]
    /** Defaults to `readColdCharacterCopy`, which installs nothing and shows nothing. */
    readCold?: (stub: Slot) => Promise<ColdCopyOutcome>
}

async function readColdCopyOnly(stub: Slot): Promise<ColdCopyOutcome> {
    const { readColdCharacterCopy } = await import('../../process/coldCharacterRestore')
    return readColdCharacterCopy(stub)
}

function candidatesOf(rows: readonly unknown[]): LoreImportCandidate[] {
    const folderNames = new Map<string, string>()
    for (const row of rows) {
        if (isFolderRow(row) && !folderNames.has(row.key)) folderNames.set(row.key, displayNameOf(row) ?? '')
    }
    const out: LoreImportCandidate[] = []
    for (const row of rows) {
        if (!isLoreRow(row) || row.mode === 'folder' || isLinkRow(row)) continue
        const entry = plainRow(row)
        if (entry === null) continue
        const folder = typeof row.folder === 'string' ? folderNames.get(row.folder) ?? null : null
        delete entry.folder
        out.push({ entry, name: displayNameOf(row), folderName: folder })
    }
    return out
}

/**
 * The entries of one character, as plain copies. A live character is read in place; a stub is read through
 * `readColdCharacterCopy` only, so nothing is installed and nothing is shown, and the copy is dropped once its entries
 * are copied. A character that is private is restricted whether it was live or archived.
 */
export async function readLoreImportSource(chaId: string, deps: LoreImportSourceDeps = {}): Promise<LoreImportSourceRead> {
    const holders = (deps.characters?.() ?? DBState.db?.characters ?? []).filter((slot) => slot.chaId === chaId)
    if (holders.length === 0) return { status: 'failed', reason: 'missing' }
    if (holders.length > 1) return { status: 'failed', reason: 'mismatch' }
    const slot = holders[0]
    let source: Slot = slot
    if (typeof slot.coldstorage === 'string' && slot.coldstorage !== '') {
        const outcome = await (deps.readCold ?? readColdCopyOnly)(slot)
        if (outcome.status !== 'ok') return { status: 'failed', reason: outcome.status }
        source = outcome.character
    }
    if (source.type === 'group') return { status: 'failed', reason: 'missing' }
    if (source.license === 'private') return { status: 'restricted' }
    return { status: 'ok', candidates: candidatesOf(source.globalLore ?? []) }
}

// ---------------------------------------------------------------- regex find and replace

/** The preview lists at most this many changes; the totals below count every one. */
export const LORE_REGEX_PREVIEW_CAP = 200

export interface LoreRegexChange {
    index: number
    id: string | null
    /** How the apply step finds the entry again: not by its index. */
    tracked: LoreTracked
    field: LoreRegexField
    before: string
    after: string
}

export type LoreRegexPreview =
    | {
          status: 'ok'
          /** Every changed field, in list order. */
          changes: LoreRegexChange[]
          /** The first `LORE_REGEX_PREVIEW_CAP` changes. */
          shown: LoreRegexChange[]
          changedFields: number
          changedEntries: number
          matchCount: number
      }
    | { status: 'invalid'; message: string }
    | { status: 'cancelled'; reason: 'timeout' | 'abort' }
    | { status: 'failed'; reason: 'unavailable' | 'worker' }

interface Target {
    index: number
    field: LoreRegexField
    text: string
}

// The entry rows the spec covers: folders and child links are never edited, and only an own string field is a text.
function targetsOf(rows: readonly unknown[], spec: LoreRegexSpec): Target[] {
    let indexes: number[]
    if (spec.scope === 'all') {
        indexes = rows.map((_row, i) => i)
    } else {
        const picked = new Set<number>()
        for (const index of spec.scope) {
            for (const i of subtreeIndexes(rows, index)) picked.add(i)
        }
        indexes = [...picked].sort((a, b) => a - b)
    }
    const targets: Target[] = []
    for (const index of indexes) {
        const row = rows[index]
        if (!isLoreRow(row) || row.mode === 'folder' || isLinkRow(row)) continue
        for (const field of spec.fields) {
            const text = Object.hasOwn(row, field) ? row[field] : undefined
            if (typeof text === 'string') targets.push({ index, field, text })
        }
    }
    return targets
}

/**
 * What the spec would change in `rows`, computed in a worker under a deadline. Reads the rows only. A pattern that does
 * not compile is refused before any worker exists.
 */
export async function previewLoreRegex(rows: readonly unknown[], spec: LoreRegexSpec, options: LoreRegexRunOptions = {}): Promise<LoreRegexPreview> {
    const compiled = compileLoreRegex(spec.pattern, spec.flags)
    if ('invalid' in compiled) return { status: 'invalid', message: compiled.invalid }
    const targets = targetsOf(rows, spec)
    const outcome = await runLoreRegex(targets.map((t) => t.text), spec, options)
    if ('invalid' in outcome) return { status: 'invalid', message: outcome.invalid }
    if ('cancelled' in outcome) return { status: 'cancelled', reason: outcome.cancelled }
    if ('failed' in outcome) return { status: 'failed', reason: outcome.failed }
    const changes: LoreRegexChange[] = []
    const entries = new Set<number>()
    targets.forEach((target, k) => {
        const after = outcome.results[k]
        if (after === target.text) return
        const tracked = trackedOf(rows, target.index)
        if (tracked === null) return
        entries.add(target.index)
        changes.push({ index: target.index, id: idOf(rows[target.index]), tracked, field: target.field, before: target.text, after })
    })
    return {
        status: 'ok',
        changes,
        shown: changes.slice(0, LORE_REGEX_PREVIEW_CAP),
        changedFields: changes.length,
        changedEntries: entries.size,
        matchCount: outcome.matchCount,
    }
}

/**
 * Applies a preview in one step. The live rows are read at build time and every change is applied only while its field
 * still holds exactly the previewed `before`; any drift refuses the whole step, so the written text is the preview's
 * `after` or nothing. The label is `edit` with the count of entries changed and no `field`: a stored label field must be
 * one the lore list's field table names, and a find and replace spans several.
 */
export function loreReplaceApply(previewed: readonly LoreRegexChange[]): LoreOp {
    return makeOp((_id, live) => {
        const rows = live.objList?.('lore') ?? null
        if (rows === null || previewed.length === 0) return { result: { ok: false, reason: 'precondition' }, landing: null }
        const drafts: ObjDraft[] = []
        const entries = new Set<number>()
        const written = new Set<string>()
        for (const change of previewed) {
            const at = resolveTracked(rows, change.tracked, change.index)
            const row = at === null ? null : rows[at]
            if (at === null || !isLoreRow(row) || row.mode === 'folder' || isLinkRow(row)) return { result: { ok: false, reason: 'precondition' }, landing: null }
            if (!Object.hasOwn(row, change.field) || row[change.field] !== change.before) return { result: { ok: false, reason: 'precondition' }, landing: null }
            const slot = `${at}:${change.field}`
            if (written.has(slot)) return { result: { ok: false, reason: 'precondition' }, landing: null }
            written.add(slot)
            entries.add(at)
            drafts.push({ op: 'objSet', list: 'lore', index: at, field: change.field, after: { had: true, value: change.after } })
        }
        drafts.sort((a, b) => (a.op === 'objSet' && b.op === 'objSet' ? a.index - b.index : 0))
        const only = entries.size === 1 ? rows[[...entries][0]] : null
        return ready(labelOf('edit', only === null ? null : displayNameOf(only), { count: entries.size }), drafts, null, { index: null })
    })
}
