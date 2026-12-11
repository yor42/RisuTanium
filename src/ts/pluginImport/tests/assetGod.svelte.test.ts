// @vitest-environment node
/**
 * T5-N36 (the AssetGod reader), T5-N3 (the folder plan) and T5-N8 (an unreadable Studio document). New behaviour; each
 * names the rule whose removal turns it red: M-S2a (`__folders__` treated as an asset), M-S2b (an empty folder dropped),
 * M-S2c (a folder whose members are all filed elsewhere created empty), M4 (a filed asset moved), M5 (an unreadable document
 * planned over).
 *
 * The plugin values are `JSON.parse` of synthetic JSON text, as the producer stores them, so `__proto__` is an own key. The
 * Studio documents are built through the codec. MOCKED: the app modules the importing `cmv5.ts` drags in.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({ saveAsset: vi.fn(), isSavingStopped: vi.fn(() => false) }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: { characters: [] } } }))
vi.mock('src/ts/process/coldstorage.svelte', () => ({ readColdStorageItem: vi.fn() }))
vi.mock('src/ts/storage/store2/residencyActive', () => ({ getResidency: () => null }))

import { ownerAssetNames, planFolderImport, readAssetGod } from 'src/ts/pluginImport/assetGod'
import type { AssetGodRead } from 'src/ts/pluginImport/assetGod'
import { applyFolderOps, createFolder, folderOf, moveManyToFolder, readFolderDoc } from 'src/ts/studio/assets/folderCodec'
import type { FolderOp } from 'src/ts/studio/assets/folderCodec'

function slotOf(assetGodJson: string, spelling = 'extentions'): object {
    return JSON.parse(`{"${spelling}":{"assetGod":${assetGodJson}}}`)
}

function readable(slot: object): AssetGodRead {
    const read = readAssetGod(slot)
    if (read === 'absent' || read === 'unreadable') {
        throw new Error('expected a readable value, got ' + read)
    }
    return read
}

/** A stored document built through the codec rules. */
function studioDoc(folders: string[], filed: [string, string][]): unknown {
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

describe('T5-N36 readAssetGod', () => {
    test('__folders__ lists empty folders and is never an asset; the order is integer-like keys, insertion, then new empty names', () => {
        const slot = slotOf('{"folders":{"b9":"B","3":"B","a":"A","__folders__":["Empty","b","Zed"],"2":"B","__proto__":"A"}}')
        const read = readable(slot)
        expect(read.folders).toEqual([
            { name: 'B', members: ['2', '3', 'b9'] },
            { name: 'A', members: ['a', '__proto__'] },
            { name: 'Empty', members: [] },
            { name: 'Zed', members: [] },
        ])
        expect(read.folders.flatMap((folder) => folder.members)).not.toContain('__folders__')
    })

    test('the fork spelling is read first and the other spelling is read when it is the only one', () => {
        const both = JSON.parse('{"extentions":{"assetGod":{"folders":{"x":"Mine"}}},"extensions":{"assetGod":{"folders":{"x":"Theirs"}}}}')
        expect(readable(both).folders).toEqual([{ name: 'Mine', members: ['x'] }])
        expect(readable(slotOf('{"folders":{"x":"Theirs"}}', 'extensions')).folders).toEqual([{ name: 'Theirs', members: ['x'] }])
        expect(readAssetGod(JSON.parse('{"extentions":{}}'))).toBe('absent')
        expect(readAssetGod({})).toBe('absent')
    })

    test('a member that is not a string, or a __folders__ that is not a string array, makes the value unreadable', () => {
        expect(readAssetGod(slotOf('{"folders":{"a":5}}'))).toBe('unreadable')
        expect(readAssetGod(slotOf('{"folders":{"a":"A","__folders__":"Empty"}}'))).toBe('unreadable')
        expect(readAssetGod(slotOf('{"folders":{"__folders__":["A",3]}}'))).toBe('unreadable')
        expect(readAssetGod(slotOf('{"folders":["A"]}'))).toBe('unreadable')
        expect(readAssetGod(slotOf('"text"'))).toBe('unreadable')
    })

    test('an unreadable owner does not affect another: each slot reads on its own', () => {
        const bad = slotOf('{"folders":{"a":5}}')
        const good = slotOf('{"folders":{"a":"A"}}')
        expect(readAssetGod(bad)).toBe('unreadable')
        expect(readable(good).folders).toEqual([{ name: 'A', members: ['a'] }])
    })

    test('a thumbnail is a data URL, null when absent and unusable for anything else', () => {
        expect(readable(slotOf('{"thumbnail":"data:image/png;base64,AAAA"}')).thumbnail).toBe('data:image/png;base64,AAAA')
        expect(readable(slotOf('{"folders":{}}')).thumbnail).toBeNull()
        expect(readable(slotOf('{"thumbnail":7}')).thumbnail).toBe('unusable')
        expect(readable(slotOf('{"thumbnail":"https://example.invalid/a.png"}')).thumbnail).toBe('unusable')
        expect(readable(slotOf('{"thumbnail":"unusable"}')).thumbnail).toBe('unusable')
    })
})

describe('T5-N3 the folder plan', () => {
    const assets = ['smile', 'grin', 'wave', '__proto__', 'Fox', 'bob']

    test('names in Studio folders stay, folders are created, empty and refused ones are counted, an asset named __proto__ is filed', () => {
        const stored = studioDoc(['Poses', 'Mine'], [['wave', 'Poses'], ['bob', 'Mine']])
        const before = JSON.stringify(stored)
        const read = readable(slotOf('{"folders":{"smile":"Faces","grin":"faces","ghost":"Faces","wave":"Poses","__proto__":"Sidekicks","Fox":"No folder","bob":"Elsewhere","__folders__":["Empty1","mine"]}}'))

        const plan = planFolderImport(stored, assets, read.folders)

        expect(plan.unreadable).toBe(false)
        expect(plan.created).toEqual(['Faces', 'Sidekicks', 'Empty1'])
        expect(plan.filled).toEqual([])
        expect(plan.notCreated).toEqual(['Poses', 'Elsewhere'])
        expect(plan.keptNames).toBe(2)
        expect(plan.keptFolders).toBe(1)
        expect(plan.refusedNames).toEqual(['faces', 'No folder'])
        expect(plan.missing).toBe(1)
        const applied = applyFolderOps(stored, plan.ops)
        expect(applied.ok && applied.doc).toEqual(plan.doc)
        const doc = readFolderDoc(plan.doc).doc
        expect(doc.additional.order).toEqual(['Poses', 'Mine', 'Faces', 'Sidekicks', 'Empty1'])
        expect(folderOf(doc, 'smile')).toBe('Faces')
        expect(folderOf(doc, '__proto__')).toBe('Sidekicks')
        expect(folderOf(doc, 'grin')).toBeNull()
        expect(folderOf(doc, 'wave')).toBe('Poses')
        expect(folderOf(doc, 'bob')).toBe('Mine')
        expect(JSON.stringify(stored)).toBe(before)
    })

    test('an unfiled asset goes into an existing Studio folder of the same name, and the folder is counted filled, not created', () => {
        const stored = studioDoc(['Poses'], [['wave', 'Poses']])
        const read = readable(slotOf('{"folders":{"smile":"poses"}}'))
        const plan = planFolderImport(stored, assets, read.folders)
        expect(plan.created).toEqual([])
        expect(plan.filled).toEqual(['poses'])
        expect(folderOf(readFolderDoc(plan.doc).doc, 'smile')).toBe('Poses')
    })

    test('an empty AssetGod folder is created, and one whose name is already listed is counted kept', () => {
        const plan = planFolderImport(undefined, assets, readable(slotOf('{"folders":{"__folders__":["Fresh","fresh2"]}}')).folders)
        expect(plan.created).toEqual(['Fresh', 'fresh2'])
        const again = planFolderImport(plan.doc, assets, readable(slotOf('{"folders":{"__folders__":["FRESH"]}}')).folders)
        expect(again.ops).toEqual([])
        expect(again.keptFolders).toBe(1)
    })

    test('a folder is not created when every member is filed elsewhere or the owner has no such asset', () => {
        const stored = studioDoc(['Mine'], [['bob', 'Mine']])
        const plan = planFolderImport(stored, assets, readable(slotOf('{"folders":{"bob":"Elsewhere","ghost":"Ghosts"}}')).folders)
        expect(plan.ops).toEqual([])
        expect(plan.doc).toBeNull()
        expect(plan.notCreated).toEqual(['Elsewhere', 'Ghosts'])
        expect(plan.keptNames).toBe(1)
        expect(plan.missing).toBe(1)
    })

    test('ownerAssetNames reads a character additionalAssets and a module assets', () => {
        expect(ownerAssetNames({ additionalAssets: [['a', 'assets/a.png', 'png'], ['b', 'assets/b.png', 'png']] })).toEqual(['a', 'b'])
        expect(ownerAssetNames({ assets: [['m', 'assets/m.png', 'png']] })).toEqual(['m'])
        expect(ownerAssetNames({})).toEqual([])
    })
})

describe('T5-N8 an unreadable Studio document', () => {
    test('is not planned over and stays byte-equal; the next owner plans normally', () => {
        const unreadable = { v: 99, additional: { order: ['X'], of: [] } }
        const before = JSON.stringify(unreadable)
        const read = readable(slotOf('{"folders":{"smile":"Faces"}}'))

        const plan = planFolderImport(unreadable, ['smile'], read.folders)

        expect(plan.unreadable).toBe(true)
        expect(plan.ops).toEqual([])
        expect(plan.doc).toBeNull()
        expect(plan.created).toEqual([])
        expect(JSON.stringify(unreadable)).toBe(before)
        const next = planFolderImport(undefined, ['smile'], read.folders)
        expect(next.unreadable).toBe(false)
        expect(next.created).toEqual(['Faces'])
    })
})
