import { describe, expect, test } from 'vitest'
import type { LiveReader } from '../history/historyModel'
import { buildAssetBulkRename, countReferencingFields, findClashes, planBulkRename, renamedName, type BulkRenameSettings } from './bulkRename'

const settings = (over: Partial<BulkRenameSettings>): BulkRenameSettings => ({ mode: 'normalise', pattern: '{name}', find: '', replacement: '', ...over })
const rows = [['Old One', 'a/1.png', 'png'], ['old two.png', 'a/2.png', 'png'], ['keep', 'a/3.png', 'png']]

function reader(array: string[][], folder?: unknown): LiveReader {
    return { field: () => ({ had: false }), greetings: () => null, fmIndex: () => null, assetRows: (name) => (name === 'additionalAssets' ? array : null), folderValue: () => folder }
}

describe('the modes', () => {
    test('normalise, pattern, strip extensions and replace text', () => {
        expect(renamedName('  Old  One ', 0, settings({}))).toBe('old_one')
        expect(renamedName('hero', 2, settings({ mode: 'pattern', pattern: '{name}_{n}' }))).toBe('hero_3')
        expect(renamedName('a.png', 0, settings({ mode: 'stripExtensions' }))).toBe('a')
        expect(renamedName('v1.2', 0, settings({ mode: 'stripExtensions' }))).toBe('v1.2')
        expect(renamedName('old old', 0, settings({ mode: 'replaceText', find: 'old', replacement: 'new' }))).toBe('new new')
        expect(renamedName('x', 0, settings({ mode: 'replaceText', find: '' }))).toBe('x')
    })
})

describe('T6b-N2 clashes', () => {
    test('a name already used, a repeat, a blank and a chain are refused; a case-only change is not', () => {
        const all = rows
        expect(findClashes(all, [{ index: 0, from: 'Old One', to: 'keep' }]).map((c) => c.reason)).toEqual(['taken'])
        expect(findClashes(all, [{ index: 0, from: 'Old One', to: 'z' }, { index: 1, from: 'old two.png', to: 'Z' }]).map((c) => c.reason)).toEqual(['repeated'])
        expect(findClashes(all, [{ index: 0, from: 'Old One', to: ' ' }]).map((c) => c.reason)).toEqual(['blank'])
        expect(findClashes(all, [{ index: 0, from: 'Old One', to: 'old two.png' }, { index: 1, from: 'old two.png', to: 'q' }]).map((c) => c.reason)).toEqual(['taken'])
        expect(findClashes(all, [{ index: 0, from: 'Old One', to: 'old one' }])).toEqual([])
        expect(planBulkRename(all, [{ index: 0, name: 'Old One' }], settings({ mode: 'replaceText', find: 'Old One', replacement: 'keep' })).clashes).toHaveLength(1)
    })
})

describe('buildAssetBulkRename', () => {
    test('T6b-N1 is one result with one row op per rename; a stale clash lands nothing', () => {
        const built = buildAssetBulkRename('additionalAssets', [{ index: 0, newName: 'a' }, { index: 1, newName: 'b' }], reader(rows))
        expect(built).toMatchObject({ ok: true, label: { kind: 'assetRename' } })
        expect(built.ok && built.ops.map((op) => op.op)).toEqual(['assetRowSet', 'assetRowSet'])
        expect(buildAssetBulkRename('additionalAssets', [{ index: 0, newName: 'keep' }], reader(rows))).toEqual({ ok: false, reason: 'precondition' })
        expect(buildAssetBulkRename('additionalAssets', [{ index: 0, newName: 'Old One' }], reader(rows))).toEqual({ ok: false, reason: 'unchanged' })
    })

    test('T6b-G1 the folder entry follows each rename', () => {
        const stored = { v: 1, additional: { order: ['F'], of: [['Old One', 'F'], ['old two.png', 'F']] } }
        const built = buildAssetBulkRename('additionalAssets', [{ index: 0, newName: 'a' }, { index: 1, newName: 'b' }], reader(rows, stored))
        const set = built.ok ? built.ops.filter((op) => op.op === 'assetFolderSet') : []
        expect(set.length).toBe(4)
    })
})

const owner = (source: object) => ({ kind: 'character' as const, source })

describe('countReferencingFields', () => {
    test('T6b-N3 counts fields over three syntaxes, not occurrences', async () => {
        const result = await countReferencingFields(owner({
            desc: '{{image::old}} {{image::old}}',
            globalLore: [{ key: 'old', content: '<img src="old">' }, { key: 'old', content: 'none' }],
            customscript: [{ in: 'x', out: '{{raw::old}}' }],
        }), ['old'])
        expect(result?.count).toBe(3)
    })

    test('T6b-N5 a name partly built at run time is counted and flagged apart', async () => {
        const result = await countReferencingFields(owner({ desc: '{{image::old_{{getvar::x}}}}' }), ['old'])
        expect(result).toMatchObject({ count: 1 })
        expect(result?.flaggedPaths).toEqual(['desc'])
    })

    test('T6b-G3 a fully computed name gives count 0 (the scanner invariant)', async () => {
        const result = await countReferencingFields(owner({ desc: '{{image::{{getvar::x}}}}' }), ['old'])
        expect(result?.count).toBe(0)
    })

    test('T6b-G2 lore keys are not scanned', async () => {
        const result = await countReferencingFields(owner({ globalLore: [{ key: 'old', content: 'none' }] }), ['old'])
        expect(result?.count).toBe(0)
    })

    test('an aborted count resolves null', async () => {
        const controller = new AbortController()
        controller.abort()
        expect(await countReferencingFields(owner({ desc: '{{image::old}}' }), ['old'], { signal: controller.signal })).toBeNull()
    })
})
