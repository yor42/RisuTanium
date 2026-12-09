// Bulk rename of asset rows: the planner that turns a mode into old and new names, the clash rule, the one-step
// builder the history service lands, and the read-only count of fields that still mention the old names. Nothing
// here rewrites text: references keep the old names (MC-9969.1).

import type { AssetBuildResult } from '../edit/assetSetters'
import type { LiveReader, Op } from '../history/historyModel'
import { assetPoolKey, carryFolderOnRename, type FolderOp } from './folderCodec'
import type { AssetArrayName } from './mergePreview'
import { scanForName } from './referenceScan'
import { enumerateClassifiedTargets, type TargetOwner } from './referenceTargets'
import { createSlicedRunner, type SlicedRunnerOptions } from './slicedRunner'

export type BulkRenameMode = 'normalise' | 'pattern' | 'stripExtensions' | 'replaceText'

export interface BulkRenameSettings {
    mode: BulkRenameMode
    // `pattern`: `{name}` is the current name, `{n}` the 1-based place in the selection.
    pattern: string
    // `replaceText`: a literal, case-sensitive text; an empty `find` changes nothing.
    find: string
    replacement: string
}

export interface BulkRenameRow {
    index: number
    name: string
}

export interface PlannedRename {
    index: number
    from: string
    to: string
}

export type ClashReason = 'blank' | 'taken' | 'repeated'

export interface Clash {
    index: number
    from: string
    to: string
    reason: ClashReason
}

export interface BulkRenamePlan {
    // Rows whose name changes, in selection order.
    renames: PlannedRename[]
    clashes: Clash[]
}

const MEDIA_EXTENSION = /\.(png|jpe?g|gif|webp|avif|bmp|svg|mp3|wav|ogg|flac|m4a|aac|mp4|webm|mov|mkv)$/i

export function renamedName(name: string, position: number, settings: BulkRenameSettings): string {
    switch (settings.mode) {
        case 'normalise':
            return name.trim().replace(/\s+/g, '_').toLowerCase()
        case 'pattern':
            return settings.pattern.split('{name}').join(name).split('{n}').join(String(position + 1))
        case 'stripExtensions':
            return name.replace(MEDIA_EXTENSION, '')
        case 'replaceText':
            return settings.find === '' ? name : name.split(settings.find).join(settings.replacement)
    }
}

/**
 * The clash rule over the whole array. A new name is refused when it is blank, when it lands on the name of a row that
 * keeps its name (a case-only change of the row's own name is not a clash), when two rows of different names end on
 * one name, or when it takes the name another renamed row leaves (a chain of renames is not applied in one step).
 */
export function findClashes(rows: readonly (readonly string[])[], renames: readonly PlannedRename[]): Clash[] {
    const renamed = new Set(renames.map((rename) => rename.index))
    const kept = new Set<string>()
    rows.forEach((row, index) => {
        if (!renamed.has(index)) {
            kept.add(assetPoolKey(row[0]))
        }
    })
    const leaves = new Set(renames.map((rename) => assetPoolKey(rename.from)))
    const owners = new Map<string, string>()
    const clashes: Clash[] = []
    for (const rename of renames) {
        const own = assetPoolKey(rename.from)
        const next = assetPoolKey(rename.to)
        let reason: ClashReason | null = null
        if (rename.to.trim() === '') {
            reason = 'blank'
        } else if (next !== own && (kept.has(next) || leaves.has(next))) {
            reason = 'taken'
        } else if (owners.has(next) && owners.get(next) !== own) {
            reason = 'repeated'
        }
        owners.set(next, own)
        if (reason !== null) {
            clashes.push({ index: rename.index, from: rename.from, to: rename.to, reason })
        }
    }
    return clashes
}

/** What `settings` does to the selected rows of an array. `all` is every row of the array, in order. */
export function planBulkRename(all: readonly (readonly string[])[], selected: readonly BulkRenameRow[], settings: BulkRenameSettings): BulkRenamePlan {
    const renames: PlannedRename[] = []
    selected.forEach((row, position) => {
        const to = renamedName(row.name, position, settings)
        if (to !== row.name) {
            renames.push({ index: row.index, from: row.name, to })
        }
    })
    return { renames, clashes: findClashes(all, renames) }
}

function fromFolderOp(op: FolderOp): Extract<Op, { op: 'assetFolderSet' | 'assetFolderOrder' }> {
    return op.kind === 'assetFolderSet'
        ? { op: 'assetFolderSet', name: op.name, before: op.before, after: op.after }
        : { op: 'assetFolderOrder', before: [...op.before], after: [...op.after] }
}

/**
 * One step renaming many rows. The clash rule is read again over the live rows, so a plan that now clashes lands
 * nothing. Each renamed name's folder entry follows as in a single rename; nothing else is written.
 */
export function buildAssetBulkRename(array: AssetArrayName, requested: readonly { index: number; newName: string }[], live: LiveReader): AssetBuildResult {
    const rows = live.assetRows ? live.assetRows(array) : null
    if (rows === null || requested.length === 0) {
        return { ok: false, reason: requested.length === 0 && rows !== null ? 'unchanged' : 'precondition' }
    }
    const renames: PlannedRename[] = []
    for (const { index, newName } of requested) {
        const row = rows[index]
        if (!row || renames.some((rename) => rename.index === index)) {
            return { ok: false, reason: 'precondition' }
        }
        if (row[0] !== newName) {
            renames.push({ index, from: row[0], to: newName })
        }
    }
    if (renames.length === 0) {
        return { ok: false, reason: 'unchanged' }
    }
    if (findClashes(rows, renames).length > 0) {
        return { ok: false, reason: 'precondition' }
    }
    const ops: Op[] = renames.map((rename) => ({
        op: 'assetRowSet',
        array,
        index: rename.index,
        before: [...rows[rename.index]],
        after: [rename.to, ...rows[rename.index].slice(1)],
    }))
    if (array !== 'emotionImages') {
        const after = rows.map((row, index) => renames.find((rename) => rename.index === index)?.to ?? row[0])
        const stored = live.folderValue ? live.folderValue() : undefined
        const seen = new Set<string>()
        for (const rename of renames) {
            const left = after.filter((name) => assetPoolKey(name) === assetPoolKey(rename.from)).length
            const carried = carryFolderOnRename(stored, rename.from, rename.to, left)
            for (const op of carried.ok ? carried.ops : []) {
                const key = op.kind === 'assetFolderSet' ? assetPoolKey(op.name) : 'order'
                if (!seen.has(key)) {
                    seen.add(key)
                    ops.push(fromFolderOp(op))
                }
            }
        }
    }
    return {
        ok: true,
        label: { kind: 'assetRename', from: renames.map((rename) => rename.from).join(', '), to: renames.map((rename) => rename.to).join(', ') },
        ops,
    }
}

export interface ReferenceCount {
    // Distinct fields with a hit among matches or flagged places.
    count: number
    // The fields among them that hold a flagged place (a name built at run time, a field Studio does not edit).
    flaggedPaths: string[]
    // Fields that list the name in an `{{ele::}}` name list; listed apart and not counted.
    nameListPaths: string[]
}

/**
 * The fields of the owner that mention any of `names`, by every engine syntax the registry scans. Read-only: it never
 * rewrites. A name built entirely at run time cannot be counted, and chats are not scanned. Resolves null when aborted.
 */
export async function countReferencingFields(owner: TargetOwner, names: readonly string[], options: SlicedRunnerOptions = {}): Promise<ReferenceCount | null> {
    const targets = enumerateClassifiedTargets(owner)
    const hit = new Set<string>()
    const flagged = new Set<string>()
    const lists = new Set<string>()
    const runner = createSlicedRunner(options)
    const finished = await runner.forEach([...new Set(names)], (name) => {
        const scan = scanForName(targets, 'asset', name)
        for (const place of scan.matches) {
            hit.add(place.path)
        }
        for (const place of scan.flagged) {
            hit.add(place.path)
            flagged.add(place.path)
        }
        for (const place of scan.nameLists) {
            lists.add(place.path)
        }
    })
    return finished ? { count: hit.size, flaggedPaths: [...flagged], nameListPaths: [...lists] } : null
}
