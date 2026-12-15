/**
 * Undo of one library run over the real save loop, the real change effects, the real module loader and the real meta
 * writers (the shared import rig). The folder job of Undo is the run's own per-owner loop, so it takes the run lock and
 * has the same exits. The character put-back variant (T5-N10b) is in `runResidency.svelte.test.ts`. A pass here says
 * nothing about a native backend.
 *
 * Labels: new behaviour; each test names the rule whose removal turns it red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { isModuleStub } from 'src/ts/storage/moduleStub'
import type { PluginColdStorageDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RunDeps } from '../run'
import type { RunCommitDeps } from '../commitWait'
import { currentProfile, installImportRigHooks, modulesOf, startPage, stubOut, type Entry, type Page } from './importRig.svelte'

vi.setConfig({ testTimeout: 60_000 })

installImportRigHooks()

const alerts = vi.hoisted(() => ({ normal: [] as string[], toast: [] as string[] }))

let folderKey = ''
const docOf = (slot: Entry): { additional: { order: string[], of: [string, string][] } } | undefined => slot[folderKey] as never

beforeEach(() => {
    vi.doMock('src/ts/parser/parser.svelte', () => ({ hasher: (text: string) => text }))
    alerts.normal.length = 0
    alerts.toast.length = 0
    vi.doMock('src/ts/alert', async () => {
        const actual = await vi.importActual<typeof import('src/ts/alert')>('src/ts/alert')
        return {
            ...actual,
            alertNormal: (message: string) => { alerts.normal.push(message) },
            alertWait: (message: string) => ({ type: 'wait', msg: message }),
            alertToast: (message: string) => { alerts.toast.push(message) },
            alertClear: () => {},
            alertError: () => {},
            alertMd: async () => {},
            waitAlert: async () => {},
            alertConfirm: async () => false,
        }
    })
})

const parsed = (text: string): unknown => JSON.parse(text)

async function putPlugin(db: Database, key: string, value: unknown): Promise<void> {
    const { writePluginStorageValue, writePluginUnitToDb } = await import('src/ts/plugins/apiV3/pluginColdStorage')
    const plugin = db as unknown as PluginColdStorageDb
    await writePluginStorageValue(plugin, () => plugin, key, value, writePluginUnitToDb(() => plugin), () => `unit-${key}`, true)
}

function seedModule(db: Database, index: number, folders: string): void {
    const slot = (db as unknown as { modules: Entry[] }).modules[index]
    slot.assets = ['one', 'two', 'three'].map((name) => [name, `assets/${name}.png`, 'png'])
    slot.extensions = { assetGod: parsed(JSON.stringify({ folders: parsed(folders) })) }
}

const PNG_URL = `data:image/png;base64,${btoa('synthetic')}`

function depsOf(run: typeof import('../run'), over: Partial<RunDeps> = {}): RunDeps {
    let counter = 0
    return {
        ...run.productionRunDeps(),
        thumb: {
            decode: async () => ({ source: {} as CanvasImageSource, width: 480, height: 640, release: () => {} }),
            encodeJpeg: async () => new Uint8Array(1000),
            save: async () => `assets/thumb-${++counter}.jpg`,
        },
        postUndo: vi.fn(),
        ...over,
    }
}

async function ready(db: Database): Promise<{ page: Page, run: typeof import('../run'), undo: typeof import('../undo') }> {
    const { setPageStorageMode } = await import('src/ts/storage/pageStorageMode')
    setPageStorageMode({ kind: 'store2' })
    const page = await startPage(db)
    folderKey = (await import('src/ts/studio/assets/assetOwnerKeys')).ASSET_FOLDER_KEY
    return { page, run: await import('../run'), undo: await import('../undo') }
}

function metaOf(page: Page): { entries: Array<Record<string, unknown>>, imports?: Record<string, Record<string, unknown>> } | undefined {
    return page.db.risutaniumCharMeta as never
}

/** A save loop the test commits by hand: a request is a mark and nothing commits until `commit()`. */
function manualCommit(base: RunCommitDeps): { deps: RunCommitDeps, commit(): void, waiting(): number } {
    let marks = 0
    let committed = 0
    const callbacks: Array<() => void> = []
    return {
        deps: {
            ...base,
            getMarkCount: () => marks,
            getCommittedMarkCount: () => committed,
            requestSaveNow: () => { marks++ },
            afterNextCommit: (callback) => { callbacks.push(callback) },
            isStopped: () => false,
            onStopped: () => () => {},
        },
        commit: () => { committed = marks; for (const callback of callbacks.splice(0)) { callback() } },
        waiting: () => callbacks.length,
    }
}

describe('T5-N10 Undo reverts what the run wrote, except values changed since', () => {
    test('memos, thumbnails, folder ops (a created empty folder too) and done are reverted; edited values and dismissed stay', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, '{"one":"Fruit","__folders__":["Empty"]}')
        seedModule(db, 1, '{"two":"Veg"}')
        const characters = (db as unknown as { characters: Entry[] }).characters
        const [a, b] = [String(characters[0].chaId), String(characters[1].chaId)]
        characters[0].extentions = { assetGod: parsed(JSON.stringify({ folders: {}, thumbnail: PNG_URL })) }
        await putPlugin(db, 'cmv5_memos', parsed(JSON.stringify({ [a]: 'memo A', [b]: 'memo B' })))
        const { page, run, undo } = await ready(db)
        const { dismiss } = await import('../offer')
        dismiss('cmv5')
        const report = await run.runPluginImport({ deps: depsOf(run) })
        expect(report.imported).toEqual({ memos: 2, thumbs: 1, folders: 3, aliases: 0, presets: 0, personaSets: 0, modules: 0, defaults: 0 })
        // After the import the person edits memo B and adds a folder to module 1.
        const memoB = (metaOf(page)?.entries ?? []).find((entry) => entry.chaId === b)
        memoB!.memo = 'edited B'
        const second = docOf(modulesOf(page)[1])!
        second.additional.order.push('Mine')

        const outcome = await undo.undoAction(report.record, depsOf(run)).run()
        await vi.waitFor(() => { expect(run.pluginImportRunning()).toBe(false) })

        expect(outcome).toMatchObject({ ok: true })
        const byId = new Map((metaOf(page)?.entries ?? []).map((entry) => [entry.chaId, entry]))
        expect(byId.get(a)).toBeUndefined()
        expect(byId.get(b)?.memo).toBe('edited B')
        expect(byId.get(b)?.thumb).toBeUndefined()
        // Module 0: every op still at its target is reverted, so the document is gone.
        expect(docOf(modulesOf(page)[0])).toBeUndefined()
        // Module 1: the order the person changed stays; the pairing the import made is reverted.
        expect(docOf(modulesOf(page)[1])?.additional.of).toEqual([])
        expect(docOf(modulesOf(page)[1])?.additional.order).toEqual(['Veg', 'Mine'])
        // The run's done markers are cleared and the person's dismissal is untouched.
        expect(metaOf(page)?.imports?.cmv5.done).toBeUndefined()
        expect(metaOf(page)?.imports?.assetGod?.done).toBeUndefined()
        expect(metaOf(page)?.imports?.cmv5.dismissed).toBeTypeOf('number')
        expect(alerts.toast).toContain('Import undone.')
    })

    test('T5-N25 / G1: the meta logs and the plugin data are byte-equal after the run, the Undo and a second Undo', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, '{"one":"Fruit"}')
        const characters = (db as unknown as { characters: Entry[] }).characters
        const a = String(characters[0].chaId)
        await putPlugin(db, 'cmv5_memos', parsed(JSON.stringify({ [a]: 'memo A' })))
        const log: [number, string][] = [[1700000000000, 'import'], [1700000001000, 'edit']]
        ;(db as unknown as { risutaniumCharMeta: unknown }).risutaniumCharMeta = { v: 1, entries: [{ chaId: a, log }] }
        const plugin = JSON.stringify((db as unknown as { pluginCustomStorage?: unknown }).pluginCustomStorage)
        const { page, run, undo } = await ready(db)

        const report = await run.runPluginImport({ deps: depsOf(run) })
        expect((metaOf(page)?.entries ?? []).find((entry) => entry.chaId === a)?.log).toEqual(log)
        await undo.undoAction(report.record, depsOf(run)).run()
        await vi.waitFor(() => { expect(run.pluginImportRunning()).toBe(false) })
        await undo.undoAction(report.record, depsOf(run)).run()
        await vi.waitFor(() => { expect(run.pluginImportRunning()).toBe(false) })

        expect((metaOf(page)?.entries ?? []).find((entry) => entry.chaId === a)?.log).toEqual(log)
        expect(JSON.stringify((page.db as { pluginCustomStorage?: unknown }).pluginCustomStorage)).toBe(plugin)
    })
})

describe('T5-N29 Undo resolves at once and the folder job reverts on', () => {
    test('run() returns before any commit, the lock is taken, a second Undo is refused with nothing reverted, and the job lists the owners it could not undo', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, '{"one":"Fruit"}')
        seedModule(db, 1, '{"two":"Veg"}')
        const characters = (db as unknown as { characters: Entry[] }).characters
        const a = String(characters[0].chaId)
        await putPlugin(db, 'cmv5_memos', parsed(JSON.stringify({ [a]: 'memo A' })))
        const { page, run, undo } = await ready(db)
        const report = await run.runPluginImport({ deps: depsOf(run) })
        expect(report.imported.folders).toBe(2)
        // Module 1 is a stub again whose loader fails: its revert cannot start.
        await stubOut(page, 1)
        const { registerModuleLoader, ModuleLoadError } = await import('src/ts/storage/store2/moduleAcquire')
        registerModuleLoader(async () => { throw new ModuleLoadError('unreadable', page.ids[1], 'M') })
        const hand = manualCommit(run.productionRunDeps().commit)
        const deps = depsOf(run, { commit: hand.deps })

        const started = Date.now()
        const outcome = undo.undoAction(report.record, deps).run()

        expect(outcome).toEqual({ ok: true, text: 'Undoing the import...' })
        expect(Date.now() - started).toBeLessThan(2000)
        expect(run.pluginImportRunning()).toBe(true)
        // The meta part is already reverted; the folders wait for a commit.
        expect((metaOf(page)?.entries ?? []).find((entry) => entry.chaId === a)?.memo).toBeUndefined()
        // B4: a second Undo while the lock is held is refused before it reverts anything (the memo is set again to see that).
        ;(metaOf(page)?.entries ?? []).push({ chaId: a, memo: 'memo A' })
        const second = undo.undoAction({ ...report.record, memos: [[a, 'memo A']], thumbs: [] }, deps).run()
        expect(second).toEqual({ ok: false, text: 'Couldn\'t undo the import.' })
        expect((metaOf(page)?.entries ?? []).find((entry) => entry.chaId === a)?.memo).toBe('memo A')
        // The first owner's revert is written and waits for its commit.
        await vi.waitFor(() => { expect(hand.waiting()).toBeGreaterThan(0) })
        expect(docOf(modulesOf(page)[0])).toBeUndefined()

        hand.commit()
        await vi.waitFor(() => { expect(run.pluginImportRunning()).toBe(false) }, { timeout: 15_000 })

        expect(isModuleStub(modulesOf(page)[1])).toBe(true)
        expect(alerts.normal[alerts.normal.length - 1]).toContain('Not undone:')
        expect(alerts.normal[alerts.normal.length - 1]).toContain(String(modulesOf(page)[1].name))
    })
})
