// @vitest-environment node
/**
 * T5-N1 (CMv5 memos) and T5-N4 (the data-URL thumbnail). New behaviour. M1: a plugin memo overwrites a non-empty app memo (in
 * the plan or at the write). M3: the thumbnail path is set before `saveAsset` resolved, or an app thumbnail set during the
 * save is replaced.
 *
 * Plugin storage is built through `writePluginStorageValue` and `writePluginUnitToDb`, as a store2 page stores it. The
 * meta writers are the real ones over a plain host. MOCKED: the app modules the thumbnail pipeline drags in, and the
 * decode and JPEG encode (injected); no canvas runs here.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({ saveAsset: vi.fn(), isSavingStopped: vi.fn(() => false) }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: state }))
vi.mock('src/ts/process/coldstorage.svelte', () => ({ readColdStorageItem: vi.fn() }))
vi.mock('src/ts/storage/store2/residencyActive', () => ({ getResidency: () => ({}) }))

import { charMetaEntry, setMemo, setThumb } from 'src/ts/characterMeta'
import type { CharMetaHost } from 'src/ts/characterMeta'
import { applyMemoImport, decodeDataUrl, importThumb, planMemoImport, readCmv5 } from 'src/ts/pluginImport/cmv5'
import type { ImportThumbDeps } from 'src/ts/pluginImport/cmv5'
import { writePluginStorageValue, writePluginUnitToDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { PluginColdStorageDb } from 'src/ts/plugins/apiV3/pluginColdStorage'

interface TestDb extends CharMetaHost { pluginCustomStorage?: PluginColdStorageDb['pluginCustomStorage'] }

function freshDb(ids: string[]): TestDb {
    const db: TestDb = { characters: ids.map((chaId) => ({ chaId })) }
    state.db = db as unknown as Record<string, unknown>
    return db
}

async function putPlugin(db: TestDb, key: string, value: unknown): Promise<void> {
    const plugin = db as unknown as PluginColdStorageDb
    await writePluginStorageValue(plugin, () => plugin, key, value, writePluginUnitToDb(() => plugin), () => `unit-${key}`, true)
}

afterEach(() => {
    state.db = {}
})

describe('T5-N1 CMv5 memos', () => {
    test('reads both maps from plugin storage; an own __proto__ key is an ordinary id; absent and unreadable are told apart', async () => {
        const db = freshDb(['A'])
        await putPlugin(db, 'cmv5_memos', JSON.parse('{"A":"hello","__proto__":"odd"}'))
        await putPlugin(db, 'cmv5_thumbs', ['not', 'a', 'map'])

        const read = await readCmv5()

        expect('error' in read).toBe(false)
        if ('error' in read) {
            return
        }
        expect(read.memos).toEqual(new Map([['A', 'hello'], ['__proto__', 'odd']]))
        expect(read.thumbs).toBe('unreadable')
        const empty = freshDb([])
        expect(await readCmv5()).toEqual({ memos: 'absent', thumbs: 'absent' })
        expect(empty.pluginCustomStorage).toBeUndefined()
    })

    test('a map holding a non-string is unreadable as a whole, and a storage read that throws is an error', async () => {
        const db = freshDb(['A'])
        await putPlugin(db, 'cmv5_memos', { A: 'x', B: 4 })
        const read = await readCmv5()
        expect('error' in read ? read : read.memos).toBe('unreadable')
        // A unit that cannot be serialised reads as an error, never as an empty value.
        const cyclic: Record<string, unknown> = {}
        cyclic.self = cyclic
        const storage = db.pluginCustomStorage
        if (storage === undefined) {
            throw new Error('fixture storage missing')
        }
        storage['unit-cmv5_memos'] = cyclic
        expect(await readCmv5()).toEqual({ error: true })
    })

    test('the app memo wins (an empty one counts as none), unknown ids are counted, a long memo is clipped and counted', () => {
        const db = freshDb(['A', 'B', 'C', 'D'])
        db.risutaniumCharMeta = { v: 1, entries: [{ chaId: 'A', memo: 'mine' }, { chaId: 'B', memo: '' }] }
        const memos = new Map([['A', 'theirs'], ['B', 'theirsB'], ['C', 'x'.repeat(2500)], ['Z', 'nobody'], ['D', '']])

        const plan = planMemoImport(db, memos)

        expect(plan).toEqual({ write: [['B', 'theirsB'], ['C', 'x'.repeat(2500)]], kept: 1, gone: 1, shortened: 1, unreadable: false })
        const applied = applyMemoImport(db, plan)
        expect(applied.status).toBe('written')
        expect(applied.written).toEqual([['B', 'theirsB'], ['C', 'x'.repeat(2000)]])
        expect(charMetaEntry(db, 'A')?.memo).toBe('mine')
        expect(charMetaEntry(db, 'B')?.memo).toBe('theirsB')
        expect(charMetaEntry(db, 'C')?.memo).toHaveLength(2000)
        expect(charMetaEntry(db, 'D')).toBeUndefined()
    })

    test('a memo typed between the plan and the write is kept at the write', () => {
        const db = freshDb(['B'])
        const plan = planMemoImport(db, new Map([['B', 'theirs']]))
        expect(setMemo(db, 'B', 'typed since')).toBe('written')

        const applied = applyMemoImport(db, plan)

        expect(applied).toMatchObject({ status: 'unchanged', written: [], kept: 1 })
        expect(charMetaEntry(db, 'B')?.memo).toBe('typed since')
    })

    test('an unreadable meta plans nothing and writes nothing', () => {
        const db = freshDb(['A'])
        const stored = { v: 2, entries: [] }
        db.risutaniumCharMeta = stored
        const plan = planMemoImport(db, new Map([['A', 'x']]))
        expect(plan).toMatchObject({ write: [], unreadable: true })
        expect(applyMemoImport(db, plan)).toMatchObject({ status: 'unreadable', written: [] })
        expect(db.risutaniumCharMeta).toBe(stored)
    })
})

describe('T5-N4 the data-URL thumbnail', () => {
    const signal = new AbortController().signal

    function deps(save: ImportThumbDeps['save']): { value: ImportThumbDeps, decode: ReturnType<typeof vi.fn> } {
        const decode = vi.fn(async () => ({ source: {} as CanvasImageSource, width: 480, height: 640, release: vi.fn() }))
        return { value: { decode, encodeJpeg: async () => new Uint8Array(1000), save }, decode }
    }

    /** A 3 MB PNG-typed payload, as a data URL of base64 text. */
    const threeMb = `data:image/png;base64,${Buffer.from(new Uint8Array(3 * 1024 * 1024)).toString('base64')}`

    test('the path is set only after saveAsset resolved', async () => {
        const db = freshDb(['A'])
        let resolve: (path: string) => void = () => {}
        const pending = new Promise<string>((done) => { resolve = done })
        const { value } = deps(() => pending)

        const run = importThumb(() => db, 'A', threeMb, value, signal)
        await new Promise((done) => setTimeout(done, 5))
        expect(charMetaEntry(db, 'A')?.thumb).toBeUndefined()
        resolve('assets/thumbA.jpg')

        expect(await run).toBe('written')
        expect(charMetaEntry(db, 'A')?.thumb).toBe('assets/thumbA.jpg')
    })

    test('an app thumbnail set during the save wins and the saved file is left alone', async () => {
        const db = freshDb(['A'])
        let resolve: (path: string) => void = () => {}
        const pending = new Promise<string>((done) => { resolve = done })
        const run = importThumb(() => db, 'A', threeMb, deps(() => pending).value, signal)
        await new Promise((done) => setTimeout(done, 5))
        expect(setThumb(db, 'A', 'assets/appthumb.jpg')).toBe('written')
        resolve('assets/thumbA.jpg')

        expect(await run).toBe('kept')
        expect(charMetaEntry(db, 'A')?.thumb).toBe('assets/appthumb.jpg')
    })

    test('an existing app thumbnail is kept before anything is decoded', async () => {
        const db = freshDb(['A'])
        setThumb(db, 'A', 'assets/appthumb.jpg')
        const { value, decode } = deps(async () => 'assets/never.jpg')
        expect(await importThumb(() => db, 'A', threeMb, value, signal)).toBe('kept')
        expect(decode).not.toHaveBeenCalled()
    })

    test('a data URL over 20 MB of text, a non-base64 one and a non-data string are unusable and never decoded', async () => {
        const db = freshDb(['A'])
        const { value, decode } = deps(async () => 'assets/never.jpg')
        expect(await importThumb(() => db, 'A', `data:image/png;base64,${'A'.repeat(20 * 1024 * 1024 + 1)}`, value, signal)).toBe('unusable')
        expect(await importThumb(() => db, 'A', 'data:image/svg+xml,%3Csvg%2F%3E', value, signal)).toBe('unusable')
        expect(await importThumb(() => db, 'A', 'https://example.invalid/a.png', value, signal)).toBe('unusable')
        expect(decode).not.toHaveBeenCalled()
        expect(decodeDataUrl('data:image/png;base64,!!!')).toBeNull()
    })

    test('an undecodable image is unusable, a rejected save is failed, a character gone since is gone', async () => {
        const db = freshDb(['A'])
        const undecodable: ImportThumbDeps = { decode: async () => null, encodeJpeg: async () => null, save: async () => 'assets/x.jpg' }
        expect(await importThumb(() => db, 'A', threeMb, undecodable, signal)).toBe('unusable')
        expect(await importThumb(() => db, 'A', threeMb, deps(async () => { throw new Error('disk') }).value, signal)).toBe('failed')
        expect(charMetaEntry(db, 'A')).toBeUndefined()
        expect(await importThumb(() => db, 'missing', threeMb, deps(async () => 'assets/y.jpg').value, signal)).toBe('gone')
    })

    test('an unreadable meta is reported before any work', async () => {
        const db = freshDb(['A'])
        db.risutaniumCharMeta = { v: 9 }
        const { value, decode } = deps(async () => 'assets/never.jpg')
        expect(await importThumb(() => db, 'A', threeMb, value, signal)).toBe('unreadable')
        expect(decode).not.toHaveBeenCalled()
    })
})
