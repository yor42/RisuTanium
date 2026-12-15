/**
 * The library run over the real save loop and the real change effects (the shared import rig): modules written through slot
 * replacement and confirmed by the real commit, the real put-back for modules, the real module loader behind stubs, and
 * the real meta writers. Plugin storage is built through `writePluginStorageValue` and `writePluginUnitToDb`; AssetGod values
 * are `JSON.parse` of synthetic text. The thumbnail decode and JPEG encode are injected (no canvas runs here). A pass here
 * says nothing about a native backend.
 *
 * Labels: new behaviour (no base run exists); each test names the rule whose removal turns it red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { isModuleStub } from 'src/ts/storage/moduleStub'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import type { PluginColdStorageDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RunDeps, RunReport } from '../run'
import type { RunCommitDeps } from '../commitWait'
import { settled } from 'src/ts/storage/tests/saveLoopWorld'
import { charactersOf, currentProfile, installImportRigHooks, modulesOf, startPage, stubOut, type Entry, type Page } from './importRig.svelte'

vi.setConfig({ testTimeout: 60_000 })

installImportRigHooks()

const alerts = vi.hoisted(() => ({ normal: [] as string[], wait: [] as string[], toast: [] as string[], confirm: vi.fn(async () => false) }))

type RunModule = typeof import('../run')

// The owner key is read from its module after the rig's mocks are in place; a static import would load the parser first.
let folderKey = ''
const docOf = (slot: Entry): { additional: { order: string[], of: [string, string][] } } | undefined => slot[folderKey] as never

// Mocked before a page starts, so the module loader the page imports asks its questions through these.
beforeEach(() => {
    // The Studio and process modules reach the markdown parser, whose module-level effect reads a store the page mock lacks.
    vi.doMock('src/ts/parser/parser.svelte', () => ({ hasher: (text: string) => text }))
    alerts.normal.length = 0
    alerts.wait.length = 0
    alerts.toast.length = 0
    alerts.confirm.mockClear()
    vi.doMock('src/ts/alert', async () => {
        const actual = await vi.importActual<typeof import('src/ts/alert')>('src/ts/alert')
        return {
            ...actual,
            alertNormal: (message: string) => { alerts.normal.push(message) },
            alertWait: (message: string) => { alerts.wait.push(message); return { type: 'wait', msg: message } },
            alertToast: (message: string) => { alerts.toast.push(message) },
            alertClear: () => {},
            alertError: () => {},
            alertMd: async () => {},
            waitAlert: async () => {},
            alertConfirm: alerts.confirm,
        }
    })
})

async function runModule(): Promise<RunModule> {
    folderKey = (await import('src/ts/studio/assets/assetOwnerKeys')).ASSET_FOLDER_KEY
    return import('../run')
}

/** The plugin's value as its producer stores it: parsed from text, so an own `__proto__` key is an own key. */
const parsed = (text: string): unknown => JSON.parse(text)

interface AssetGodFixture { folders: string, thumbnail?: string }

function assetGodOf(fixture: AssetGodFixture): { assetGod: unknown } {
    return { assetGod: parsed(JSON.stringify({ folders: parsed(fixture.folders), ...(fixture.thumbnail === undefined ? {} : { thumbnail: fixture.thumbnail }) })) }
}

async function putPlugin(db: Database, key: string, value: unknown): Promise<void> {
    const { writePluginStorageValue, writePluginUnitToDb } = await import('src/ts/plugins/apiV3/pluginColdStorage')
    const plugin = db as unknown as PluginColdStorageDb
    await writePluginStorageValue(plugin, () => plugin, key, value, writePluginUnitToDb(() => plugin), () => `unit-${key}`, true)
}

/** Gives module `index` of the fixture assets and an AssetGod value (the spelling the plugin writes on a module). */
function seedModule(db: Database, index: number, fixture: AssetGodFixture, assets: string[] = ['one', 'two', 'three']): void {
    const slot = (db as unknown as { modules: Entry[] }).modules[index]
    slot.assets = assets.map((name) => [name, `assets/${name}.png`, 'png'])
    slot.extensions = assetGodOf(fixture)
}

async function ready(db: Database): Promise<Page> {
    const { setPageStorageMode } = await import('src/ts/storage/pageStorageMode')
    setPageStorageMode({ kind: 'store2' })
    return startPage(db)
}

async function storedModule(page: Page, index: number): Promise<Entry> {
    const read = await page.k.residency.readModule(page.handles[index])
    if (read.status !== 'ok') {
        throw new Error('The module unit could not be read back.')
    }
    return read.value as unknown as Entry
}

const PNG_URL = `data:image/png;base64,${btoa(String.fromCharCode(...Array.from({ length: 64 }, (_, at) => at)))}`

function fakeThumb(): RunDeps['thumb'] {
    let counter = 0
    return {
        decode: async () => ({ source: {} as CanvasImageSource, width: 480, height: 640, release: () => {} }),
        encodeJpeg: async () => new Uint8Array(1000),
        save: async () => `assets/thumb-${++counter}.jpg`,
    }
}

/** The production deps with the thumbnail pipeline and the Undo toast replaced. */
function depsOf(run: RunModule, over: Partial<RunDeps> = {}): RunDeps & { undo: ReturnType<typeof vi.fn> } {
    const undo = vi.fn()
    return { ...run.productionRunDeps(), thumb: fakeThumb(), postUndo: undo, ...over, undo }
}

function metaOf(page: Page): { v: number, entries: Array<Record<string, unknown>>, imports?: Record<string, Record<string, unknown>> } | undefined {
    return page.db.risutaniumCharMeta as never
}

const chaIdOf = (page: Page, index: number): string => String(charactersOf(page)[index].chaId)
const finalNotice = (): string => alerts.normal[alerts.normal.length - 1] ?? ''

describe('T5-N21 the module run completes over the real effects', () => {
    test('a resident module gets its folder document, the commit holding it is confirmed, done is set and the stored unit has the document', async () => {
        const db = currentProfile()
        seedModule(db, 0, { folders: '{"one":"Fruit","two":"Fruit","__folders__":["Empty"]}' })
        const page = await ready(db)
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.stop).toBeNull()
        expect(report.status).toBe('finished')
        expect(report.imported.folders).toBe(2)
        const slot = modulesOf(page)[0]
        expect(docOf(slot)?.additional.order).toEqual(['Fruit', 'Empty'])
        expect(docOf(slot)?.additional.of).toEqual([['one', 'Fruit'], ['two', 'Fruit']])
        expect(isModuleStub(slot)).toBe(false)
        expect(report.done).toContain('assetGod')
        expect(report.record.folders).toHaveLength(1)
        // The wait resolved only after a commit that holds the write: the stored unit carries the document.
        expect(docOf(await storedModule(page, 0))?.additional.order).toEqual(['Fruit', 'Empty'])
        expect(run.pluginImportRunning()).toBe(false)
    })
})

describe('T5-N15 a module stub is written only after it is loaded', () => {
    test('load variant: the stub is loaded through the production loader, the unit is written with no StubRefusedError and the module goes back to a stub', async () => {
        const db = currentProfile()
        seedModule(db, 1, { folders: '{"one":"Fruit"}' })
        const page = await ready(db)
        const run = await runModule()
        await stubOut(page, 1)
        expect(isModuleStub(modulesOf(page)[1])).toBe(true)

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.stop).toBeNull()
        expect(report.skips).toEqual([])
        expect(report.imported.folders).toBe(1)
        expect(report.done).toContain('assetGod')
        expect(docOf(await storedModule(page, 1))?.additional.of).toEqual([['one', 'Fruit']])
        expect(report.modulesUnloaded).toBe(1)
        expect(isModuleStub(modulesOf(page)[1])).toBe(true)
        expect(page.holds.moduleHeld(page.ids[1])).toBe(false)
    })

    test('skip variant: a loader that throws is one transient skip, no assetGod.done, the slot is still its recorded stub, the next owner is imported', async () => {
        const db = currentProfile()
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        seedModule(db, 1, { folders: '{"two":"Veg"}' })
        const page = await ready(db)
        const run = await runModule()
        await stubOut(page, 1)
        const entry = page.k.residency.moduleEntryOf(page.handles[1])
        const { registerModuleLoader, ModuleLoadError } = await import('src/ts/storage/store2/moduleAcquire')
        registerModuleLoader(async () => { throw new ModuleLoadError('unreadable', page.ids[1], 'M') })

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.skips.map((skip) => [skip.reason, skip.transient])).toEqual([['could-not-be-loaded', true]])
        expect(report.done).not.toContain('assetGod')
        expect(report.done).toContain('cmv5')
        expect(isModuleStub(modulesOf(page)[1])).toBe(true)
        expect(JSON.stringify(modulesOf(page)[1])).toBe(JSON.stringify(moduleStubOf(entry!)))
        expect(report.imported.folders).toBe(1)
        expect(docOf(modulesOf(page)[0])?.additional.of).toEqual([['one', 'Fruit']])
    })
})

describe('T5-N22 the put-back of modules the run loaded', () => {
    test('a module this run loaded is unloaded after its release; one another caller still holds stays loaded and is named; done is set', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        seedModule(db, 1, { folders: '{"two":"Veg"}' })
        const page = await ready(db)
        const run = await runModule()
        await stubOut(page, 0)
        await stubOut(page, 1)
        // Another caller takes a hold on the module after the run has loaded it and before its nomination, and never releases it.
        const controller = new AbortController()
        let other: ReturnType<Page['acquire']> | null = null
        const deps = depsOf(run)
        const holding: RunDeps['liveFullOwner'] = (ref) => {
            const live = deps.liveFullOwner(ref)
            if (ref.kind === 'module' && ref.id === page.ids[1] && other === null) {
                other = page.acquire(ref.id, controller.signal)
            }
            return live
        }

        const report = await run.runPluginImport({ deps: { ...deps, liveFullOwner: holding } })
        const hold = await other

        expect(report.stop).toBeNull()
        expect(report.modulesUnloaded).toBe(1)
        expect(report.modulesStayed).toBe(1)
        expect(report.inUse).toHaveLength(1)
        expect(report.done).toContain('assetGod')
        expect(isModuleStub(modulesOf(page)[0])).toBe(true)
        expect(isModuleStub(modulesOf(page)[1])).toBe(false)
        expect(finalNotice()).toContain(report.inUse[0])
        hold?.release()
    })
})

describe('T5-N23 a module that blocks saves stops the run with its own notice', () => {
    test('blocked is not saved: no done, the write stays in memory, the notice names the blocking module', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        const page = await ready(db)
        const run = await runModule()
        await stubOut(page, 1)
        const entry = page.k.residency.moduleEntryOf(page.handles[1])
        // An edited stub holds the module set whole, so every other module's commit reads blocked.
        modulesOf(page)[1] = { ...(moduleStubOf(entry!) as unknown as Entry), name: 'Edited stub' }
        page.flush()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.stop).toBe('module-blocked')
        expect(report.done).not.toContain('assetGod')
        expect(docOf(modulesOf(page)[0])?.additional.of).toEqual([['one', 'Fruit']])
        expect(finalNotice()).toContain('blocking saves')
        expect(run.pluginImportRunning()).toBe(false)
    })
})

describe('T5-N24 a declined lorebook repair', () => {
    test('the module is not written, is nominated and reported unloaded, the next owner is imported and done is withheld', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        seedModule(db, 1, { folders: '{"two":"Veg"}' })
        ;(db as unknown as { modules: Array<{ lorebook: unknown }> }).modules[1].lorebook = {}
        const page = await ready(db)
        const run = await runModule()
        await stubOut(page, 1)
        alerts.confirm.mockResolvedValue(false)

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(alerts.confirm).toHaveBeenCalled()
        expect(report.skips.map((skip) => [skip.reason, skip.transient])).toEqual([['could-not-be-loaded', true]])
        expect(report.done).not.toContain('assetGod')
        expect(report.imported.folders).toBe(1)
        expect(docOf(modulesOf(page)[0])?.additional.of).toEqual([['one', 'Fruit']])
        expect(report.modulesUnloaded).toBe(1)
        expect(isModuleStub(modulesOf(page)[1])).toBe(true)
        expect(page.holds.moduleHeld(page.ids[1])).toBe(false)
    })
})

describe('T5-N12 a live non-selected character and a resident module are both written and marked', () => {
    test('the live character holds its document in memory and the module reads back from its stored unit', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        const characters = (db as unknown as { characters: Entry[] }).characters
        characters[0].extentions = { ...(characters[0].extentions as object | undefined), ...assetGodOf({ folders: '{"a-0":"Pets"}' }) }
        const page = await ready(db)
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.stop).toBeNull()
        expect(report.imported.folders).toBe(2)
        const extentions = charactersOf(page)[0].extentions as Record<string, unknown>
        expect((extentions[folderKey] as { additional: { of: unknown } }).additional.of).toEqual([['a-0', 'Pets']])
        expect(docOf(await storedModule(page, 0))?.additional.of).toEqual([['one', 'Fruit']])
        const { isCharacterUnsavable } = await import('src/ts/globalApi.svelte')
        expect(isCharacterUnsavable(chaIdOf(page, 0))).toBe(false)
    })
})

describe('T5-N2 / N5 / N33 done per source and Not now', () => {
    test('a completed run sets done per source; a rerun changes nothing; the offer would hide', async () => {
        const db = currentProfile()
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        const page = await ready(db)
        const run = await runModule()
        const first = await run.runPluginImport({ deps: depsOf(run) })
        const markers = JSON.stringify(metaOf(page)?.imports)
        const doc = JSON.stringify(docOf(modulesOf(page)[0]))
        expect(first.done.sort()).toEqual(['assetGod', 'cmv5'])
        expect(Object.keys(metaOf(page)?.imports ?? {}).sort()).toEqual(['assetGod', 'cmv5'])
        const { offerState } = await import('../offer')
        expect(await offerState('assetGod', { kind: 'module', id: page.ids[0] })).toBe('hidden')

        const second = await run.runPluginImport({ deps: depsOf(run) })

        expect(second.done).toEqual([])
        expect(second.imported).toEqual({ memos: 0, thumbs: 0, folders: 0, aliases: 0, presets: 0, personaSets: 0, modules: 0, defaults: 0 })
        expect(JSON.stringify(metaOf(page)?.imports)).toBe(markers)
        expect(JSON.stringify(docOf(modulesOf(page)[0]))).toBe(doc)
    })

    test('Not now writes dismissed for that source only, and the Settings run still imports and sets done beside it', async () => {
        const db = currentProfile()
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        const page = await ready(db)
        const run = await runModule()
        const { dismiss } = await import('../offer')
        dismiss('assetGod')
        expect(Object.keys(metaOf(page)?.imports ?? {})).toEqual(['assetGod'])
        expect(metaOf(page)?.imports?.assetGod.dismissed).toBeTypeOf('number')

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.imported.folders).toBe(1)
        expect(metaOf(page)?.imports?.assetGod.dismissed).toBeTypeOf('number')
        expect(metaOf(page)?.imports?.assetGod.done).toBeTypeOf('number')
        expect(metaOf(page)?.imports?.cmv5.dismissed).toBeUndefined()
    })

    test('an AssetGod transient skip withholds only assetGod.done; cmv5.done is set and the notice shows counts and the owner by name', async () => {
        const db = currentProfile()
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        seedModule(db, 1, { folders: '{"two":"Veg"}' })
        const page = await ready(db)
        const run = await runModule()
        await stubOut(page, 1)
        const { registerModuleLoader, ModuleLoadError } = await import('src/ts/storage/store2/moduleAcquire')
        registerModuleLoader(async () => { throw new ModuleLoadError('unreadable', page.ids[1], 'M') })

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.done).toEqual(['cmv5'])
        expect(metaOf(page)?.imports?.cmv5.done).toBeTypeOf('number')
        expect(metaOf(page)?.imports?.assetGod).toBeUndefined()
        const stubName = String(modulesOf(page)[1].name)
        expect(finalNotice()).toContain(stubName)
        expect(finalNotice()).toContain('Imported 0 memos, 0 thumbnails and 1 folder.')
    })
})

describe('T5-N8 / N14 owners that cannot be written', () => {
    test('an unreadable folder document is skipped, stays byte-equal, and the other owner is done; done is still set (permanent)', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        seedModule(db, 1, { folders: '{"two":"Veg"}' })
        ;(db as unknown as { modules: Entry[] }).modules[1]['risutanium_asset_folders'] = { v: 99 }
        const page = await ready(db)
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.skips.map((skip) => [skip.reason, skip.transient])).toEqual([['folder-unreadable', false]])
        expect(modulesOf(page)[1][folderKey]).toEqual({ v: 99 })
        expect(docOf(modulesOf(page)[0])?.additional.of).toEqual([['one', 'Fruit']])
        expect(report.done).toContain('assetGod')
    })

    test('two resident modules sharing an id are shared ID, permanent, nothing written and done still set', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        seedModule(db, 1, { folders: '{"two":"Veg"}' })
        const page = await ready(db)
        const run = await runModule()
        modulesOf(page)[1].id = page.ids[0]
        page.flush()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.skips.map((skip) => [skip.reason, skip.transient])).toEqual([['shared-id', false]])
        expect(modulesOf(page).map((slot) => docOf(slot))).toEqual([undefined, undefined, ...modulesOf(page).slice(2).map(() => undefined)])
        expect(report.done).toContain('assetGod')
    })

    test('a twin chaId is shared ID and nothing is written to either', async () => {
        const db = currentProfile(2)
        const characters = (db as unknown as { characters: Entry[] }).characters
        characters[0].extentions = { ...(characters[0].extentions as object | undefined), ...assetGodOf({ folders: '{"a-0":"Pets"}' }) }
        characters[1].chaId = characters[0].chaId
        characters[1].additionalAssets = [['a-0', 'assets/x.png', 'png']]
        characters[1].extentions = { ...(characters[1].extentions as object | undefined), ...assetGodOf({ folders: '{"a-0":"Pets"}' }) }
        const page = await ready(db)
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.skips.map((skip) => [skip.reason, skip.transient])).toEqual([['shared-id', false]])
        for (const index of [0, 1]) {
            expect((charactersOf(page)[index].extentions as Record<string, unknown>)[folderKey]).toBeUndefined()
        }
        expect(report.done).toContain('assetGod')
    })

    test('T5-N13 a private character: AssetGod folders and thumbnail are restricted; its CMv5 memo is still imported', async () => {
        const db = currentProfile(2)
        const characters = (db as unknown as { characters: Entry[] }).characters
        characters[0].license = 'private'
        characters[0].extentions = { ...(characters[0].extentions as object | undefined), ...assetGodOf({ folders: '{"a-0":"Pets"}', thumbnail: PNG_URL }) }
        await putPlugin(db, 'cmv5_memos', parsed(JSON.stringify({ [String(characters[0].chaId)]: 'private note' })))
        const page = await ready(db)
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.skips.map((skip) => [skip.reason, skip.transient])).toEqual([['restricted', false]])
        expect(report.imported).toEqual({ memos: 1, thumbs: 0, folders: 0, aliases: 0, presets: 0, personaSets: 0, modules: 0, defaults: 0 })
        expect(metaOf(page)?.entries).toEqual([{ chaId: chaIdOf(page, 0), memo: 'private note' }])
        expect((charactersOf(page)[0].extentions as Record<string, unknown>)[folderKey]).toBeUndefined()
    })
})

describe('T5-N1 / N4 / N9 / N25 the CMv5 and AssetGod thumbnails in the run', () => {
    test('memos and thumbnails import, CMv5 thumbnails come before AssetGod, the app value wins, and the meta logs stay byte-equal', async () => {
        const db = currentProfile(2)
        const characters = (db as unknown as { characters: Entry[] }).characters
        const [a, b] = [String(characters[0].chaId), String(characters[1].chaId)]
        characters[0].extentions = { ...(characters[0].extentions as object | undefined), ...assetGodOf({ folders: '{}', thumbnail: PNG_URL }) }
        characters[1].extentions = { ...(characters[1].extentions as object | undefined), ...assetGodOf({ folders: '{}', thumbnail: PNG_URL }) }
        await putPlugin(db, 'cmv5_memos', parsed(JSON.stringify({ [a]: 'memo A', [b]: 'plugin B', nobody: 'x' })))
        await putPlugin(db, 'cmv5_thumbs', parsed(JSON.stringify({ [a]: PNG_URL })))
        const log: [number, string][] = [[1700000000000, 'import']]
        ;(db as unknown as { risutaniumCharMeta: unknown }).risutaniumCharMeta = { v: 1, entries: [{ chaId: b, memo: 'mine', log }] }
        const page = await ready(db)
        const run = await runModule()
        const deps = depsOf(run)

        const report = await run.runPluginImport({ deps })

        expect(report.imported).toEqual({ memos: 1, thumbs: 2, folders: 0, aliases: 0, presets: 0, personaSets: 0, modules: 0, defaults: 0 })
        expect(report.kept).toBe(1)
        expect(alerts.wait.map((m) => m.match(/\d+ of \d+$/)?.[0])).toContain('1 of 1')
        // A's AssetGod thumbnail is skipped because CMv5 has one for A; B's is imported.
        expect(report.skips.map((skip) => [skip.reason, skip.count])).toEqual([['not-found', 1], ['cmv5-first', 1]])
        const byId = new Map((metaOf(page)?.entries ?? []).map((entry) => [entry.chaId, entry]))
        expect(byId.get(a)?.memo).toBe('memo A')
        expect(byId.get(a)?.thumb).toBe('assets/thumb-1.jpg')
        expect(byId.get(b)?.memo).toBe('mine')
        expect(byId.get(b)?.thumb).toBe('assets/thumb-2.jpg')
        expect(byId.get(b)?.log).toEqual(log)
        expect(report.record.memos).toEqual([[a, 'memo A']])
        expect(report.record.thumbs).toEqual([[a, 'assets/thumb-1.jpg'], [b, 'assets/thumb-2.jpg']])
    })

    test('a CMv5 thumbnail for a character makes that character\'s AssetGod thumbnail skipped as CMv5 first', async () => {
        const db = currentProfile(2)
        const characters = (db as unknown as { characters: Entry[] }).characters
        const a = String(characters[0].chaId)
        characters[0].extentions = { ...(characters[0].extentions as object | undefined), ...assetGodOf({ folders: '{}', thumbnail: PNG_URL }) }
        await putPlugin(db, 'cmv5_thumbs', parsed(JSON.stringify({ [a]: 'data:image/png;base64,@@@' })))
        const page = await ready(db)
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.skips.map((skip) => skip.reason).sort()).toEqual(['cmv5-first', 'image-unusable'])
        expect(metaOf(page)?.entries ?? []).toEqual([])
    })
})

describe('T5-N20 / N7 stops', () => {
    test('a page that cannot save shows one notice and reads nothing; the tap with saving stopped does the same', async () => {
        const db = currentProfile()
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        const page = await ready(db)
        const run = await runModule()
        const { setPageStorageMode } = await import('src/ts/storage/pageStorageMode')
        setPageStorageMode({ kind: 'unset' })
        const live = vi.fn(() => null)

        const report = await run.runPluginImport({ deps: depsOf(run, { liveFullOwner: live }) })

        expect(report.status).toBe('saving-off')
        expect(alerts.normal).toHaveLength(1)
        expect(alerts.wait).toEqual([])
        expect(live).not.toHaveBeenCalled()
        expect(docOf(modulesOf(page)[0])).toBeUndefined()
        setPageStorageMode({ kind: 'store2' })
        const stopped = depsOf(run)
        stopped.commit = { ...stopped.commit, isStopped: () => true }
        expect((await run.runPluginImport({ deps: stopped })).status).toBe('saving-off')
        expect(alerts.normal).toHaveLength(2)
    })

    test('saving stopped during a write\'s commit wait ends the run at once with the save-unconfirmed notice and frees the lock', async () => {
        const db = currentProfile()
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        await ready(db)
        const run = await runModule()
        const flag = { stopped: false }
        const deps = depsOf(run)
        const commit: RunCommitDeps = {
            ...deps.commit,
            isStopped: () => flag.stopped,
            // The request is accepted by a loop that then stops, and never commits.
            requestSaveNow: () => { deps.commit.requestSaveNow(); flag.stopped = true },
            afterNextCommit: () => {},
        }
        const started = Date.now()

        const report = await run.runPluginImport({ deps: { ...deps, commit } })

        expect(Date.now() - started).toBeLessThan(20_000)
        expect(report.stop).toBe('save-unconfirmed')
        // The CMv5 phase finished before the stop, so its done stays; AssetGod's is withheld.
        expect(report.done).toEqual(['cmv5'])
        expect(finalNotice()).toContain('Saving didn\'t confirm')
        expect(run.pluginImportRunning()).toBe(false)
    })

    test('Cancel during the first owner keeps what landed, sets no done, frees the lock, and a rerun completes', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        seedModule(db, 1, { folders: '{"two":"Veg"}' })
        const page = await ready(db)
        const run = await runModule()
        const deps = depsOf(run)
        let calls = 0
        const cancelling = (ref: Parameters<RunDeps['liveFullOwner']>[0]) => {
            const live = deps.liveFullOwner(ref)
            if (++calls === 1) {
                run.cancelPluginImport()
            }
            return live
        }

        const report: RunReport = await run.runPluginImport({ deps: { ...deps, liveFullOwner: cancelling } })

        expect(report.stop).toBe('cancelled')
        expect(report.notReached).toBe(1)
        expect(report.done).toEqual(['cmv5'])
        expect(docOf(modulesOf(page)[0])?.additional.of).toEqual([['one', 'Fruit']])
        expect(docOf(modulesOf(page)[1])).toBeUndefined()
        expect(run.pluginImportRunning()).toBe(false)
        expect(finalNotice()).toContain('Import canceled')

        const again = await run.runPluginImport({ deps: depsOf(run) })

        expect(again.stop).toBeNull()
        expect(docOf(modulesOf(page)[1])?.additional.of).toEqual([['two', 'Veg']])
        expect(again.done).toContain('assetGod')
    })
})

describe('T5-N37 the first stretch finds no live owner', () => {
    test('the first hold is released, the re-acquired hold is used with a fresh mark count and the write lands; twice null is a transient skip with both holds released', async () => {
        const db = currentProfile()
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        const page = await ready(db)
        const run = await runModule()
        const deps = depsOf(run)
        const marks: number[] = []
        let heldAtFirst = false
        let calls = 0
        const once = (ref: Parameters<RunDeps['liveFullOwner']>[0]) => {
            if (++calls === 1) {
                heldAtFirst = page.holds.moduleHeld(page.ids[0])
                return null
            }
            return deps.liveFullOwner(ref)
        }
        const counting: RunCommitDeps = { ...deps.commit, getMarkCount: () => { const value = deps.commit.getMarkCount(); marks.push(value); return value } }

        const report = await run.runPluginImport({ deps: { ...deps, commit: counting, liveFullOwner: once } })

        expect(heldAtFirst).toBe(true)
        expect(calls).toBe(2)
        expect(report.imported.folders).toBe(1)
        expect(docOf(modulesOf(page)[0])?.additional.of).toEqual([['one', 'Fruit']])
        expect(page.holds.moduleHeld(page.ids[0])).toBe(false)

        const db2 = currentProfile()
        seedModule(db2, 0, { folders: '{"one":"Fruit"}' })
        const never = vi.fn(() => null)
        const page2 = await ready(db2)
        const report2 = await run.runPluginImport({ deps: { ...depsOf(run), liveFullOwner: never } })
        expect(never).toHaveBeenCalledTimes(2)
        expect(report2.skips.map((skip) => [skip.reason, skip.transient])).toEqual([['could-not-be-loaded', true]])
        expect(page2.holds.moduleHeld(page2.ids[0])).toBe(false)
        expect(docOf(modulesOf(page2)[0])).toBeUndefined()
    })
})

describe('T5-G1 plugin data is byte-equal', () => {
    test('after the run the plugin storage and both assetGod values are unchanged', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        const characters = (db as unknown as { characters: Entry[] }).characters
        characters[0].extentions = { ...(characters[0].extentions as object | undefined), ...assetGodOf({ folders: '{"a-0":"Pets"}' }) }
        await putPlugin(db, 'cmv5_memos', parsed(JSON.stringify({ [String(characters[0].chaId)]: 'note' })))
        const plugin = JSON.stringify((db as unknown as { pluginCustomStorage?: unknown }).pluginCustomStorage)
        const godModule = JSON.stringify((db as unknown as { modules: Entry[] }).modules[0].extensions)
        const godCharacter = JSON.stringify((characters[0].extentions as Record<string, unknown>).assetGod)
        const page = await ready(db)
        const run = await runModule()

        await run.runPluginImport({ deps: depsOf(run) })

        expect(JSON.stringify((page.db as { pluginCustomStorage?: unknown }).pluginCustomStorage)).toBe(plugin)
        expect(JSON.stringify(modulesOf(page)[0].extensions)).toBe(godModule)
        expect(JSON.stringify((charactersOf(page)[0].extentions as Record<string, unknown>).assetGod)).toBe(godCharacter)
    })
})

/** The deps with `requestSaveNow` counted, optionally stopping saving right after the request is accepted. */
function countingCommit(deps: RunDeps, stopAfterRequest = false): { commit: RunCommitDeps, flag: { stopped: boolean, requests: number } } {
    const flag = { stopped: false, requests: 0 }
    const commit: RunCommitDeps = {
        ...deps.commit,
        requestSaveNow: () => {
            flag.requests++
            deps.commit.requestSaveNow()
            if (stopAfterRequest) {
                flag.stopped = true
            }
        },
    }
    if (stopAfterRequest) {
        commit.isStopped = () => flag.stopped
        commit.afterNextCommit = () => {}
    }
    return { commit, flag }
}

/** Page where module 0 carries AssetGod folders and module 1 is an edited stub, so every other module's commit reads blocked. */
async function blockedModulePage(): Promise<{ page: Page, entry: ReturnType<Page['k']['residency']['moduleEntryOf']> }> {
    const db = currentProfile(2)
    seedModule(db, 0, { folders: '{"one":"Fruit"}' })
    const page = await ready(db)
    await stubOut(page, 1)
    const entry = page.k.residency.moduleEntryOf(page.handles[1])
    modulesOf(page)[1] = { ...(moduleStubOf(entry!) as unknown as Entry), name: 'Edited stub' }
    page.flush()
    return { page, entry }
}

describe('#2102 done follows a confirmed save of every folder document already in memory', () => {
    test('T1 a module whose write a blocker refused is named not saved on the rerun and assetGod.done stays unset while the stored unit lacks the document', async () => {
        const { page } = await blockedModulePage()
        const run = await runModule()
        const first = await run.runPluginImport({ deps: depsOf(run) })
        expect(first.stop).toBe('module-blocked')
        expect(docOf(modulesOf(page)[0])?.additional.of).toEqual([['one', 'Fruit']])
        const counted = countingCommit(depsOf(run))

        const again = await run.runPluginImport({ deps: { ...depsOf(run), commit: counted.commit } })

        expect(docOf(await storedModule(page, 0))).toBeUndefined()
        expect(again.done).not.toContain('assetGod')
        expect(metaOf(page)?.imports?.assetGod?.done).toBeUndefined()
        expect(again.skips.filter((skip) => skip.reason === 'not-saved').map((skip) => [skip.transient, skip.name])).toEqual([[true, String(modulesOf(page)[0].name)]])
        expect(again.stop).toBeNull()
        // The one request is the fresh wait; a judgement of stale commit state would make none.
        expect(counted.flag.requests).toBe(1)
    })

    test('T2 a character the loop cannot encode is named not saved on the rerun and assetGod.done stays unset while the stored character lacks the document', async () => {
        const db = currentProfile(2)
        const characters = (db as unknown as { characters: Entry[] }).characters
        characters[0].extentions = { ...(characters[0].extentions as object | undefined), ...assetGodOf({ folders: '{"a-0":"Pets"}' }) }
        const page = await ready(db)
        const run = await runModule()
        charactersOf(page)[0].personality = { toJSON() { throw new Error('toJSON fault') } }
        const { isCharacterUnsavable } = await import('src/ts/globalApi.svelte')
        const first = await run.runPluginImport({ deps: depsOf(run) })
        expect(first.stop).toBe('save-unconfirmed')
        expect(isCharacterUnsavable(chaIdOf(page, 0))).toBe(true)
        const counted = countingCommit(depsOf(run))

        const again = await run.runPluginImport({ deps: { ...depsOf(run), commit: counted.commit } })

        const stored = ((await page.k.saved()).characters as unknown as Entry[])[0].extentions as Record<string, unknown> | undefined
        expect(stored?.[folderKey]).toBeUndefined()
        expect(again.done).not.toContain('assetGod')
        expect(metaOf(page)?.imports?.assetGod?.done).toBeUndefined()
        expect(again.skips.filter((skip) => skip.reason === 'not-saved').map((skip) => [skip.transient, skip.name])).toEqual([[true, String(charactersOf(page)[0].name)]])
        expect(again.stop).toBeNull()
        expect(counted.flag.requests).toBe(1)
    })

    test('T3 compatibility guard: once the blocker is gone the rerun stores the document, sets done and names nothing not saved', async () => {
        const { page, entry } = await blockedModulePage()
        const run = await runModule()
        await run.runPluginImport({ deps: depsOf(run) })
        modulesOf(page)[1] = moduleStubOf(entry!) as unknown as Entry
        page.flush()
        await settled(page.w)

        const again = await run.runPluginImport({ deps: depsOf(run) })

        expect(again.stop).toBeNull()
        expect(again.done).toContain('assetGod')
        expect(metaOf(page)?.imports?.assetGod?.done).toBeTypeOf('number')
        expect(docOf(await storedModule(page, 0))?.additional.of).toEqual([['one', 'Fruit']])
        expect(again.skips.some((skip) => skip.reason === 'not-saved')).toBe(false)
    })

    test('T6 new-behaviour guard: saving stopped during the fresh wait names the held module not saved, sets no done and is no stop', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        const page = await ready(db)
        const run = await runModule()
        const deps = depsOf(run)
        let calls = 0
        const cancelling = (ref: Parameters<RunDeps['liveFullOwner']>[0]) => {
            const live = deps.liveFullOwner(ref)
            if (++calls === 1) {
                run.cancelPluginImport()
            }
            return live
        }
        const first = await run.runPluginImport({ deps: { ...deps, liveFullOwner: cancelling } })
        expect(first.stop).toBe('cancelled')
        expect(docOf(modulesOf(page)[0])?.additional.of).toEqual([['one', 'Fruit']])
        const counted = countingCommit(depsOf(run), true)

        const again = await run.runPluginImport({ deps: { ...depsOf(run), commit: counted.commit } })

        expect(again.stop).toBeNull()
        expect(again.done).not.toContain('assetGod')
        expect(metaOf(page)?.imports?.assetGod?.done).toBeUndefined()
        expect(again.skips.filter((skip) => skip.reason === 'not-saved').map((skip) => [skip.transient, skip.name])).toEqual([[true, String(modulesOf(page)[0].name)]])
        expect(counted.flag.requests).toBe(1)
        expect(run.pluginImportRunning()).toBe(false)
    })

    test('T7 compatibility guard: a rerun after done makes no save request and names nothing not saved', async () => {
        const db = currentProfile()
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        await ready(db)
        const run = await runModule()
        const first = await run.runPluginImport({ deps: depsOf(run) })
        expect(first.done).toContain('assetGod')
        const counted = countingCommit(depsOf(run))

        const again = await run.runPluginImport({ deps: { ...depsOf(run), commit: counted.commit } })

        expect(again.done).toEqual([])
        expect(again.skips.some((skip) => skip.reason === 'not-saved')).toBe(false)
        expect(counted.flag.requests).toBe(0)
    })

    // New-behaviour guard (fails on the pre-fix base, which has no fresh wait): Cancel during the fresh wait is the run's stop.
    test('Cancel during the fresh wait before done stops the run and sets no assetGod.done', async () => {
        const db = currentProfile(2)
        seedModule(db, 0, { folders: '{"one":"Fruit"}' })
        const page = await ready(db)
        const run = await runModule()
        const deps = depsOf(run)
        let calls = 0
        const cancelling = (ref: Parameters<RunDeps['liveFullOwner']>[0]) => {
            const live = deps.liveFullOwner(ref)
            if (++calls === 1) {
                run.cancelPluginImport()
            }
            return live
        }
        const first = await run.runPluginImport({ deps: { ...deps, liveFullOwner: cancelling } })
        expect(first.stop).toBe('cancelled')

        const base = depsOf(run)
        const commit: RunCommitDeps = { ...base.commit, requestSaveNow: () => { base.commit.requestSaveNow(); run.cancelPluginImport() } }
        const again = await run.runPluginImport({ deps: { ...base, commit } })

        expect(again.stop).toBe('cancelled')
        expect(metaOf(page)?.imports?.assetGod?.done).toBeUndefined()
    })
})
