/**
 * T5-N28: the `fileUnfiled` folder intent, the one placement the Studio offer records per AssetGod folder. New behaviour; the
 * mutant that breaks it is one that emits a second folder order op (M30). The ops are applied back through the codec, so a
 * step that cannot replay fails here too.
 */
import { describe, expect, test, vi } from 'vitest'

// The hash cache lives beside the worker and the byte-store readers; none of them runs here.
vi.mock('src/ts/globalApi.svelte', () => ({ pieceStoreOrNull: vi.fn(async () => null) }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStoreKind: vi.fn(async () => 'tauri') }))
vi.mock('src/ts/storage/tauriByteTransport', () => ({
    isDesktopTransport: () => false,
    transportKind: () => 'web',
    readRangedPieces: vi.fn(),
    statStoredSize: vi.fn(),
}))

import { applyFolderOps, createFolder, moveManyToFolder, readFolderDoc } from 'src/ts/studio/assets/folderCodec'
import type { FolderOp } from 'src/ts/studio/assets/folderCodec'
import type { LiveReader, Op } from 'src/ts/studio/history/historyModel'
import { buildFolderIntent } from 'src/ts/studio/edit/assetSetters'
import type { AssetBuildResult } from 'src/ts/studio/edit/assetSetters'

function reader(folder?: unknown): LiveReader {
    return {
        field: () => ({ had: false }),
        greetings: () => null,
        fmIndex: () => null,
        assetRows: () => [],
        folderValue: () => folder,
    }
}

/** A stored document built through the codec rules: the folders created, then the names filed. */
function stored(folders: string[], filed: [string, string][] = []): unknown {
    let value: unknown
    const run = (ops: FolderOp[]): void => {
        const applied = applyFolderOps(value, ops)
        if (applied.ok === false) {
            throw new Error('fixture op refused')
        }
        value = applied.doc ?? undefined
    }
    for (const folder of folders) {
        const created = createFolder(value, folder)
        if (created.ok === false) {
            throw new Error('fixture folder refused')
        }
        run(created.ops)
    }
    for (const [name, folder] of filed) {
        const moved = moveManyToFolder(value, [name], folder)
        if (moved.ok === false) {
            throw new Error('fixture move refused')
        }
        run(moved.ops)
    }
    return value
}

function opsOf(result: AssetBuildResult): Op[] {
    if (result.ok === false) {
        throw new Error('expected a build, got ' + result.reason)
    }
    return result.ops
}

function toFolderOps(ops: Op[]): FolderOp[] {
    const folderOps: FolderOp[] = []
    for (const op of ops) {
        if (op.op === 'assetFolderSet') {
            folderOps.push({ kind: 'assetFolderSet', name: op.name, before: op.before, after: op.after })
        } else if (op.op === 'assetFolderOrder') {
            folderOps.push({ kind: 'assetFolderOrder', before: [...op.before], after: [...op.after] })
        }
    }
    return folderOps
}

const orderOps =(ops: Op[]): Op[] => ops.filter((op) => op.op === 'assetFolderOrder')

describe('T5-N28 the fileUnfiled intent', () => {
    test('creates the folder when it is not listed, moves the names, holds exactly one order op and is labelled assetMove', () => {
        const result = buildFolderIntent({ kind: 'fileUnfiled', folder: ' Faces ', names: ['smile', 'grin'] }, reader())
        expect(result).toMatchObject({ ok: true, label: { kind: 'assetMove', count: 2, folder: 'Faces' } })
        const ops = opsOf(result)
        expect(orderOps(ops)).toHaveLength(1)
        expect(ops.filter((op) => op.op === 'assetFolderSet')).toHaveLength(2)
    })

    test('replays: the ops applied to the stored value file the names in the new folder', () => {
        const before = stored(['Poses'], [['wave', 'Poses']])
        const ops = opsOf(buildFolderIntent({ kind: 'fileUnfiled', folder: 'Faces', names: ['smile', 'GRIN'] }, reader(before)))
        const applied = applyFolderOps(before, toFolderOps(ops))
        expect(applied.ok).toBe(true)
        const doc = readFolderDoc(applied.ok ? applied.doc : null).doc
        expect(doc.additional.order).toEqual(['Poses', 'Faces'])
        expect(doc.additional.of).toEqual(expect.arrayContaining([['smile', 'Faces'], ['GRIN', 'Faces'], ['wave', 'Poses']]))
    })

    test('an existing folder adds no order op, and only the names now in "No folder" are moved', () => {
        const before = stored(['Faces', 'Poses'], [['smile', 'Poses']])
        const result = buildFolderIntent({ kind: 'fileUnfiled', folder: 'faces', names: ['smile', 'grin', 'GRIN'] }, reader(before))
        expect(result).toMatchObject({ ok: true, label: { kind: 'assetMove', count: 1 } })
        const ops = opsOf(result)
        expect(orderOps(ops)).toHaveLength(0)
        expect(ops).toHaveLength(1)
    })

    test('zero names, or nothing left in "No folder", is unchanged and creates no folder', () => {
        expect(buildFolderIntent({ kind: 'fileUnfiled', folder: 'Faces', names: [] }, reader())).toEqual({ ok: false, reason: 'unchanged' })
        const before = stored(['Poses'], [['smile', 'Poses']])
        expect(buildFolderIntent({ kind: 'fileUnfiled', folder: 'Faces', names: ['smile'] }, reader(before))).toEqual({ ok: false, reason: 'unchanged' })
    })

    test('an unreadable document and a refused name refuse the intent with the codec reason', () => {
        expect(buildFolderIntent({ kind: 'fileUnfiled', folder: 'Faces', names: ['smile'] }, reader({ v: 99 })))
            .toEqual({ ok: false, reason: 'precondition', folderRefusal: 'newerVersion' })
        expect(buildFolderIntent({ kind: 'fileUnfiled', folder: 'No folder', names: ['smile'] }, reader()))
            .toEqual({ ok: false, reason: 'precondition', folderRefusal: 'noFolderName' })
        expect(buildFolderIntent({ kind: 'fileUnfiled', folder: '  ', names: ['smile'] }, reader()))
            .toEqual({ ok: false, reason: 'precondition', folderRefusal: 'emptyName' })
    })
})
