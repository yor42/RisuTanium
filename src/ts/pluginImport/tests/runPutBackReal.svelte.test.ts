/**
 * The library run and Undo over archived characters on the real store2 rig (the shared import rig): the stubs are made by
 * the real residency (`stubFromEntry` of the acknowledged entry), a restore reads the unit through the real reader, the
 * write is confirmed by the real save loop, the real put-back engine swaps the character back through the residency's own
 * `stubFor` on its commits, and "stored" is the character decoded from the store the loop wrote. The thumbnail pipeline and
 * the Undo toast are injected. A pass here says nothing about a native backend.
 *
 * Labels: new behaviour (no base run exists); each test names the rule whose removal turns it red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { settled } from 'src/ts/storage/tests/saveLoopWorld'
import { chat, message, mulberry32, prosePool, sparseCharacter } from 'src/ts/storage/tests/store2/codecFixtures'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { stubFromEntry } from 'src/ts/storage/store2/codec'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RunDeps } from '../run'
import { installImportRigHooks, startPage, type Entry, type Page } from './importRig.svelte'

vi.setConfig({ testTimeout: 60_000 })

installImportRigHooks()

const alerts = vi.hoisted(() => ({ normal: [] as string[], errors: [] as string[] }))

type RunModule = typeof import('../run')

let folderKey = ''
type FolderDoc = { additional: { order: string[], of: [string, string][] } }
const docOf = (slot: Entry | undefined): FolderDoc | undefined => (slot?.extentions as Entry | undefined)?.[folderKey] as FolderDoc | undefined

beforeEach(() => {
    // The Studio and process modules reach the markdown parser, whose module-level effect reads a store the page mock lacks.
    vi.doMock('src/ts/parser/parser.svelte', () => ({ hasher: (text: string) => text }))
    alerts.normal.length = 0
    alerts.errors.length = 0
    vi.doMock('src/ts/alert', async () => {
        const actual = await vi.importActual<typeof import('src/ts/alert')>('src/ts/alert')
        return {
            ...actual,
            alertNormal: (message: string) => { alerts.normal.push(message) },
            alertWait: (message: string) => ({ type: 'wait', msg: message }),
            alertToast: (message: string) => { alerts.normal.push(message) },
            alertClear: () => {},
            alertError: (message: string) => { alerts.errors.push(message) },
            alertMd: async () => {},
            waitAlert: async () => {},
            alertConfirm: vi.fn(async () => false),
        }
    })
    // The real cold-storage reader serves the load; it pulls in the chat pipeline for `doingChat` only.
    vi.doUnmock('src/ts/process/coldstorage.svelte')
    vi.doMock('src/ts/process/index.svelte', async () => {
        const { writable } = await import('svelte/store')
        return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
    })
})

async function runModule(): Promise<RunModule> {
    folderKey = (await import('src/ts/studio/assets/assetOwnerKeys')).ASSET_FOLDER_KEY
    return import('../run')
}

//#region fixtures

/** The plugin's value as its producer stores it: parsed from text, so an own `__proto__` key is an own key. */
const assetGod = (folders: string): { assetGod: unknown } => ({ assetGod: JSON.parse(JSON.stringify({ folders: JSON.parse(folders) })) })

/** A full character of the generator's shape with two assets and an AssetGod value naming one of them. */
function archivedCharacter(chaId: string, over: Entry = {}): Entry {
    const rng = mulberry32(900 + chaId.charCodeAt(0))
    const pool = prosePool(rng, 8, 60, 200)
    const base = sparseCharacter(rng, pool, chaId, `Name ${chaId}`, [chat(rng, 0, [message(rng, pool, 0, 120)])], [])
    return {
        ...base,
        additionalAssets: [['one', `assets/${'a'.repeat(63)}1.PNG`, 'png'], ['two', `assets/${'b'.repeat(63)}2.PNG`, 'png']],
        extentions: assetGod('{"one":"Fruit"}'),
        ...over,
    }
}

const charactersOf = (db: Entry): Entry[] => db.characters as Entry[]

interface ArchivedPage extends Page {
    slot(chaId: string): Entry | undefined
    isStub(chaId: string): boolean
    /** The character as the store holds it now, decoded by the real assembler. */
    stored(chaId: string): Promise<Entry | undefined>
    /** The units the residency's reader was asked for, in order. */
    reads: string[]
    readsOf(chaId: string): number
    /** Replaces the reader the page's residency answers with; `real` is the original. */
    onRead(hook: (key: string, count: number, real: () => ReturnType<Page['k']['residency']['readCharacter']>) => ReturnType<Page['k']['residency']['readCharacter']>): void
    stopPutBack(): void
}

/** A page whose list holds the archived characters `sources` as the residency's own stubs, over an archive-on, format 5 database. */
async function startArchived(sources: Entry[], dbExtra: Entry = {}): Promise<ArchivedPage> {
    const stored = buildSmall(0) as unknown as Entry
    stored.archiveCharacters = true
    Object.assign(stored, dbExtra)
    stored.characters = sources.map((source) => JSON.parse(JSON.stringify(source)) as Entry)
    stored.characterOrder = sources.map((source) => source.chaId)
    const live = JSON.parse(JSON.stringify({ ...stored, characters: [] })) as Entry
    const ids = sources.map((source) => String(source.chaId))
    const us = new Map<string, string>()
    const page = await startPage(stored as unknown as Database, {
        live: live as unknown as Database,
        stubs: ids,
        beforeStart: (started) => {
            for (const chaId of ids) {
                const u = started.k.context.previous.entities.get(`${chaId}#0`) as string
                const entry = started.k.residency.entryOf(u)
                if (entry === null) {
                    throw new Error('The seeded tree holds no entity for the character.')
                }
                us.set(chaId, u)
                charactersOf(started.db).push(stubFromEntry(entry) as Entry)
            }
        },
    })
    const reads: string[] = []
    const residency = page.k.residency
    const realRead = residency.readCharacter.bind(residency)
    let hook: Parameters<ArchivedPage['onRead']>[0] | null = null
    residency.readCharacter = (key) => {
        reads.push(key)
        const count = reads.filter((entry) => entry === key).length
        return hook === null ? realRead(key) : hook(key, count, () => realRead(key))
    }
    const { startCharacterPutBack } = await import('src/ts/process/memory/characterPutBack')
    const stop = startCharacterPutBack()
    return {
        ...page,
        slot: (chaId) => charactersOf(page.db).find((entry) => entry.chaId === chaId),
        isStub: (chaId) => typeof charactersOf(page.db).find((entry) => entry.chaId === chaId)?.coldstorage === 'string',
        stored: async (chaId) => ((await page.k.saved()).characters as unknown as Entry[]).find((entry) => entry.chaId === chaId),
        reads,
        readsOf: (chaId) => reads.filter((key) => key === us.get(chaId)).length,
        onRead: (next) => { hook = next },
        stopPutBack: stop,
    }
}

function fakeThumb(): RunDeps['thumb'] {
    return {
        decode: async () => ({ source: {} as CanvasImageSource, width: 480, height: 640, release: () => {} }),
        encodeJpeg: async () => new Uint8Array(1000),
        save: async () => 'assets/thumb.jpg',
    }
}

/** The production deps (real save loop, real nomination) with the thumbnail pipeline and the Undo toast replaced. */
function depsOf(run: RunModule, over: Partial<RunDeps> = {}): RunDeps {
    return { ...run.productionRunDeps(), thumb: fakeThumb(), postUndo: vi.fn(), ...over }
}

const noticeOf = (): string => alerts.normal[alerts.normal.length - 1] ?? ''

//#endregion

describe('T5-N11 archived characters: the stored unit is restored, written, saved and the quiet restore alerts nothing', () => {
    test('the stored unit of a restored owner holds the document; an owner whose plan has no ops is never restored', async () => {
        const page = await startArchived([
            archivedCharacter('A'),
            // Its only AssetGod member is not an asset of the owner, so the plan has no ops.
            archivedCharacter('B', { extentions: assetGod('{"ghost":"Fruit"}') }),
        ])
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })
        await settled(page.w)

        expect(report.stop).toBeNull()
        expect(docOf(await page.stored('A'))?.additional.of).toEqual([['one', 'Fruit']])
        expect(docOf(await page.stored('B'))).toBeUndefined()
        expect(page.readsOf('A')).toBe(2)
        expect(page.readsOf('B')).toBe(1)
        expect(page.isStub('B')).toBe(true)
        expect(report.skips.map((skip) => [skip.reason, skip.count])).toEqual([['asset-missing', 1]])
        expect(alerts.errors).toEqual([])
        expect(report.done).toContain('assetGod')
    })

    test('a restore refused after the scan is one counted skip, shows no alert, and the next owner is imported', async () => {
        const page = await startArchived([archivedCharacter('A'), archivedCharacter('B')])
        // The unit of A answers the scan's read and fails the restore's.
        page.onRead((key, count, real) => (key === page.k.context.previous.entities.get('A#0') && count === 2
            ? Promise.resolve({ status: 'error', error: new Error('unit unreadable') })
            : real()))
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })
        await settled(page.w)

        expect(report.skips.map((skip) => [skip.reason, skip.transient])).toEqual([['could-not-be-loaded', true]])
        expect(alerts.errors).toEqual([])
        expect(page.isStub('A')).toBe(true)
        expect(docOf(await page.stored('A'))).toBeUndefined()
        expect(docOf(await page.stored('B'))?.additional.of).toEqual([['one', 'Fruit']])
        expect(report.done).not.toContain('assetGod')
    })
})

describe('T5-N19 a restored character with no extentions', () => {
    test('the document is written under a created extentions and the stored unit holds it', async () => {
        const page = await startArchived([archivedCharacter('A', { extentions: undefined, extensions: assetGod('{"one":"Fruit"}') })])
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })
        await settled(page.w)

        expect(report.imported.folders).toBe(1)
        expect(docOf(await page.stored('A'))?.additional.of).toEqual([['one', 'Fruit']])
    })
})

describe('T5-N16 a character put back between the acquire and the write', () => {
    test('no field lands on the stub; the owner is restored again and the document lands on the full body', async () => {
        const page = await startArchived([archivedCharacter('A')])
        const run = await runModule()
        const deps = depsOf(run)
        let calls = 0
        let stub: Entry | null = null
        let stubBefore = ''
        const swapping: RunDeps['liveFullOwner'] = (ref) => {
            if (++calls === 1) {
                const index = charactersOf(page.db).findIndex((entry) => entry.chaId === 'A')
                // The put-back's own swap: the residency's stub replaces the restored body.
                stub = page.k.residency.stubFor(charactersOf(page.db)[index] as never) as unknown as Entry
                stubBefore = JSON.stringify(stub)
                charactersOf(page.db)[index] = stub
            }
            return deps.liveFullOwner(ref)
        }

        const report = await run.runPluginImport({ deps: { ...deps, liveFullOwner: swapping } })
        await settled(page.w)

        expect(calls).toBe(2)
        expect(stub).not.toBeNull()
        expect(JSON.stringify(stub)).toBe(stubBefore)
        expect(report.imported.folders).toBe(1)
        expect(docOf(await page.stored('A'))?.additional.of).toEqual([['one', 'Fruit']])
    })
})

describe('T5-N17 / N18 memory: one restored owner at a time, and a budget', () => {
    test('three archived characters: each is put back before the next restore reads; all are stubs at the end', async () => {
        const page = await startArchived([archivedCharacter('A'), archivedCharacter('B'), archivedCharacter('C')])
        const loadedAtRestore: number[] = []
        page.onRead((key, count, real) => {
            // The scan reads each unit once; a restore is the second read and finds no other owner loaded.
            if (count === 2) {
                loadedAtRestore.push(charactersOf(page.db).filter((entry) => typeof entry.coldstorage !== 'string').length)
            }
            return real()
        })
        const run = await runModule()

        const report = await run.runPluginImport({ deps: depsOf(run) })
        await settled(page.w)

        expect(report.stop).toBeNull()
        expect(loadedAtRestore).toEqual([0, 0, 0])
        for (const chaId of ['A', 'B', 'C']) {
            expect(page.isStub(chaId)).toBe(true)
            expect(docOf(await page.stored(chaId))?.additional.of).toEqual([['one', 'Fruit']])
        }
        expect(report.charactersStayed).toBe(0)
    })

    test('with archiving off, a budget below two owners stops after the crossing owner, the rest are not reached and no assetGod.done', async () => {
        const page = await startArchived([archivedCharacter('A'), archivedCharacter('B'), archivedCharacter('C')], { archiveCharacters: false })
        const run = await runModule()

        const report = await run.runPluginImport({ budgetBytes: 1, deps: depsOf(run) })
        await settled(page.w)

        expect(report.stop).toBe('memory')
        expect(report.notReached).toBe(2)
        expect(docOf(page.slot('A'))).toBeDefined()
        expect(page.isStub('B')).toBe(true)
        expect(page.isStub('C')).toBe(true)
        expect(report.done).not.toContain('assetGod')
        expect(noticeOf()).toContain('paused to save memory')
        expect(noticeOf()).toContain('2 not reached')
        expect(run.pluginImportRunning()).toBe(false)
    })
})

describe('T5-N34 a save stop or Cancel during the put-back wait', () => {
    /** Counts commits through the real loop and calls `action` on the second: the first covers the write, the second ends a round of the put-back wait. */
    function onSecondCommit(page: ArchivedPage, action: () => void): void {
        let commits = 0
        const watch = (): void => {
            page.w.api.afterNextSaveCommit(() => {
                commits++
                if (commits === 2) {
                    action()
                } else {
                    watch()
                }
            })
        }
        watch()
    }

    test('saving stopped during the wait ends the run at once with the save-unconfirmed notice, the lock free, and the next tap refused', async () => {
        const page = await startArchived([archivedCharacter('A'), archivedCharacter('B')])
        const run = await runModule()
        // A busy action defers the put-back, so the character stays nominated and the wait is where the stop lands.
        const { beginBusy } = await import('src/ts/process/memory/busyActions')
        const busy = beginBusy('backupSave')
        const stores = await import('src/ts/stores.svelte')
        onSecondCommit(page, () => { stores.savingStoppedReason.set('test stop') })
        const deps = depsOf(run)

        const started = Date.now()
        const report = await run.runPluginImport({ deps })
        busy.end()

        expect(Date.now() - started).toBeLessThan(20_000)
        expect(report.stop).toBe('save-unconfirmed')
        expect(report.done).not.toContain('assetGod')
        expect(noticeOf()).toContain('Saving didn\'t confirm')
        expect(run.pluginImportRunning()).toBe(false)
        expect(page.readsOf('B')).toBe(1)
        const reads = page.reads.length
        alerts.normal.length = 0
        const refused = await run.runPluginImport({ deps })
        expect(refused.status).toBe('saving-off')
        expect(alerts.normal).toHaveLength(1)
        expect(page.reads.length).toBe(reads)
    })

    test('Cancel during the put-back wait resolves the run as cancelled with the lock free', async () => {
        const page = await startArchived([archivedCharacter('A'), archivedCharacter('B')])
        const run = await runModule()
        const { beginBusy } = await import('src/ts/process/memory/busyActions')
        const busy = beginBusy('backupSave')
        onSecondCommit(page, () => { run.cancelPluginImport() })

        const report = await run.runPluginImport({ deps: depsOf(run) })
        busy.end()

        expect(report.stop).toBe('cancelled')
        expect(run.pluginImportRunning()).toBe(false)
        expect(noticeOf()).toContain('Import canceled')
        expect(report.done).not.toContain('assetGod')
        expect(page.readsOf('B')).toBe(1)
    })
})

describe('T5-B2 a restored character deleted while the run waits for its put-back', () => {
    test('zero holders is settled: the owner counts as gone, not as stayed loaded', async () => {
        const page = await startArchived([archivedCharacter('A')])
        const run = await runModule()
        const { beginBusy } = await import('src/ts/process/memory/busyActions')
        // The busy action keeps the put-back deferred, so the character is nominated and still loaded while the run waits.
        const busy = beginBusy('backupSave')
        let commits = 0
        let loadedWhenDeleted = false
        const watch = (): void => {
            page.w.api.afterNextSaveCommit(() => {
                commits++
                if (commits === 2) {
                    loadedWhenDeleted = !page.isStub('A')
                    charactersOf(page.db).splice(charactersOf(page.db).findIndex((entry) => entry.chaId === 'A'), 1)
                } else {
                    watch()
                }
            })
        }
        watch()

        const report = await run.runPluginImport({ deps: depsOf(run) })
        busy.end()

        expect(loadedWhenDeleted).toBe(true)
        expect(page.slot('A')).toBeUndefined()
        expect(report.charactersStayed).toBe(0)
        expect(report.stop).toBeNull()
    })
})

describe('T5-N10b Undo after the put-back', () => {
    test('the archived owner is restored again, the ops are reverted, nothing is ever written on its stub, and the stored unit lacks the folder', async () => {
        const page = await startArchived([archivedCharacter('A')])
        const run = await runModule()
        const { undoAction } = await import('../undo')
        const report = await run.runPluginImport({ deps: depsOf(run) })
        await settled(page.w)
        expect(page.isStub('A')).toBe(true)
        expect(report.record.folders).toHaveLength(1)
        expect(docOf(await page.stored('A'))?.additional.of).toEqual([['one', 'Fruit']])
        const stub = page.slot('A') as Entry
        const stubBefore = JSON.stringify(stub)

        const outcome = await undoAction(report.record, depsOf(run)).run()
        await vi.waitFor(() => { expect(run.pluginImportRunning()).toBe(false) }, { timeout: 30_000 })
        await settled(page.w)

        expect(outcome).toMatchObject({ ok: true })
        expect(JSON.stringify(stub)).toBe(stubBefore)
        expect(Object.keys(stub)).not.toContain('extentions')
        expect(docOf(await page.stored('A'))).toBeUndefined()
        expect(page.readsOf('A')).toBeGreaterThanOrEqual(3)
        expect(alerts.errors).toEqual([])
    })
})
