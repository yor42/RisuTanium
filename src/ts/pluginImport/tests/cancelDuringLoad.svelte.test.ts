/**
 * Cancel while a module stub is loading, and an unexpected throw inside a phase, over the real save loop, the real module
 * loader behind stubs and the real meta writers (the shared import rig). The thumbnail pipeline and the Undo toast are
 * injected. A pass here says nothing about a native backend.
 *
 * Labels: regression for the run rejecting on Cancel during a load (the aborted load surfaced as a thrown AbortError and the
 * final notice was skipped); new behaviour for the unconditional final notice. Each test names the rule whose removal turns
 * it red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { PluginColdStorageDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RunDeps } from '../run'
import { currentProfile, installImportRigHooks, modulesOf, startPage, stubOut, type Entry, type Page } from './importRig.svelte'

vi.setConfig({ testTimeout: 60_000 })

installImportRigHooks()

const alerts = vi.hoisted(() => ({ normal: [] as string[], wait: [] as string[], errors: [] as unknown[] }))

type RunModule = typeof import('../run')

let folderKey = ''

beforeEach(() => {
    // The Studio and process modules reach the markdown parser, whose module-level effect reads a store the page mock lacks.
    vi.doMock('src/ts/parser/parser.svelte', () => ({ hasher: (text: string) => text }))
    alerts.normal.length = 0
    alerts.wait.length = 0
    alerts.errors.length = 0
    vi.doMock('src/ts/alert', async () => {
        const actual = await vi.importActual<typeof import('src/ts/alert')>('src/ts/alert')
        return {
            ...actual,
            alertNormal: (message: string) => { alerts.normal.push(message) },
            alertWait: (message: string) => { alerts.wait.push(message); return { type: 'wait', msg: message } },
            alertToast: () => {},
            alertClear: () => {},
            alertError: (error: unknown) => { alerts.errors.push(error) },
            alertMd: async () => {},
            waitAlert: async () => {},
            alertConfirm: async () => false,
        }
    })
})

async function runModule(): Promise<RunModule> {
    folderKey = (await import('src/ts/studio/assets/assetOwnerKeys')).ASSET_FOLDER_KEY
    return import('../run')
}

async function seedModule(db: Database, index: number, folders: string): Promise<void> {
    const slot = (db as unknown as { modules: Entry[] }).modules[index]
    slot.assets = ['one', 'two', 'three'].map((name) => [name, `assets/${name}.png`, 'png'])
    slot.extensions = { assetGod: JSON.parse(JSON.stringify({ folders: JSON.parse(folders) })) }
}

async function ready(db: Database): Promise<Page> {
    const { setPageStorageMode } = await import('src/ts/storage/pageStorageMode')
    setPageStorageMode({ kind: 'store2' })
    return startPage(db)
}

function fakeThumb(): RunDeps['thumb'] {
    let counter = 0
    return {
        decode: async () => ({ source: {} as CanvasImageSource, width: 480, height: 640, release: () => {} }),
        encodeJpeg: async () => new Uint8Array(1000),
        save: async () => `assets/thumb-${++counter}.jpg`,
    }
}

function depsOf(run: RunModule, over: Partial<RunDeps> = {}): RunDeps {
    return { ...run.productionRunDeps(), thumb: fakeThumb(), postUndo: vi.fn(), ...over }
}

const finalNotice = (): string => alerts.normal[alerts.normal.length - 1] ?? ''
const docOf = (slot: Entry): unknown => slot[folderKey]

describe('Cancel while a module stub is loading in the folder phase', () => {
    test('the run ends as cancelled with the final notice, done unset and the lock released (removing the abort mapping in acquireHeld turns it red)', async () => {
        const db = currentProfile(2)
        await seedModule(db, 0, '{"one":"Fruit"}')
        await seedModule(db, 1, '{"two":"Veg"}')
        const page = await ready(db)
        const run = await runModule()
        await stubOut(page, 0)
        const { registerModuleLoader } = await import('src/ts/storage/store2/moduleAcquire')
        // The production loader; the person taps Cancel while its flight is reading.
        registerModuleLoader((handle, signal) => {
            const loading = page.loader.loadModule(handle, signal)
            run.cancelPluginImport()
            return loading
        })

        const report = await run.runPluginImport({ deps: depsOf(run) })

        expect(report.stop).toBe('cancelled')
        expect(report.done).not.toContain('assetGod')
        expect(report.notReached).toBe(2)
        expect(run.pluginImportRunning()).toBe(false)
        expect(finalNotice()).toContain('Import canceled')
        expect(alerts.errors).toEqual([])
        expect(docOf(modulesOf(page)[1])).toBeUndefined()
    })
})

describe('An unexpected throw inside a phase', () => {
    test('still posts the final notice, reports the error and does not reject (a final notice behind the phases only turns it red)', async () => {
        const db = currentProfile(2)
        await seedModule(db, 0, '{"one":"Fruit"}')
        await seedModule(db, 1, '{"two":"Veg"}')
        await ready(db)
        const run = await runModule()
        const failure = new Error('synthetic phase fault')

        const report = await run.runPluginImport({ deps: depsOf(run, { liveFullOwner: () => { throw failure } }) })

        expect(report.status).toBe('finished')
        expect(alerts.errors).toContain(failure)
        expect(finalNotice()).not.toBe('')
        expect(run.pluginImportRunning()).toBe(false)
    })
})
