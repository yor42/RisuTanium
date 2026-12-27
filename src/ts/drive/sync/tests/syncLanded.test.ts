/**
 * The end of a run on the page (#410 S7): `syncOnPage` with the page's `finishLanded`, over the real tab hold, `dbWriteLock`,
 * the save loop and the plugin store gate, around the recording pull world. A page whose data was replaced stays closed until
 * it restarts; every other end opens it again. Synthetic data only. Guards: nothing here exists without the page's entry.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, sleepReal, until, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, peerCommit as pagePeerCommit, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import type { Database } from 'src/ts/storage/database.svelte'
import type { Store2Session } from 'src/ts/storage/store2/session'
import { MCP_TOOL_CALLS_STORE, PLUGIN_SAFE_STORE } from '../../rtb/sideStoreConfig'
import type { PullDeps } from '../syncPull'
import type { RunWorld, PullWorldSpec } from './syncNativeFake'
import type { SyncResult } from '../syncRun'
import type { SyncAnswer } from '../syncAsk'

vi.setConfig({ testTimeout: 60_000 })

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return true },
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
// The commit fixtures the pull world builds its committer from also load the Node server fixture, which needs the node environment.
vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: async () => { throw new Error('no Node server in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

const vectors = vi.hoisted(() => ({ held: 0 }))
vi.mock('src/ts/process/memory/chroMemory/vectorPersist', () => ({
    holdVectorPersist: async () => {
        vectors.held++
        return () => { vectors.held-- }
    },
}))

/** Runs inside the page's save before it, and can make it fail. */
const saving = vi.hoisted(() => ({ before: null as null | (() => void), fails: false }))
vi.mock(import('src/ts/drive/storeRestore'), async (importOriginal) => {
    const real = await importOriginal()
    return {
        ...real,
        saveFirst: async (bound: number, options?: { quiet?: true }) => {
            saving.before?.()
            if (saving.fails) {
                throw new Error('the save failed')
            }
            await real.saveFirst(bound, options)
        },
    }
})

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

type Entry = Record<string, unknown>

const originalLocks = Object.getOwnPropertyDescriptor(window.navigator, 'locks')

beforeAll(() => {
    class FakeChannel {
        onmessage: ((event: { data: unknown }) => void) | null = null
        constructor(public name: string) { h.channels.push(this) }
        postMessage(data: unknown) { h.broadcasts.push(data) }
        close() {}
    }
    Object.defineProperty(window, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
})

beforeEach(() => {
    vi.clearAllMocks()
    h.broadcasts.length = 0
    h.channels.length = 0
    saving.before = null
    saving.fails = false
    vectors.held = 0
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    vi.doMock('src/ts/stores.svelte', async () => {
        const { proxy } = await import('svelte/internal/client')
        const { writable } = await import('svelte/store')
        return {
            DBState: proxy({ db: {} as Entry }),
            selectedCharID: writable(-1),
            selIdState: { selId: -1 },
            alertStore: writable({ type: 'none', msg: '' }),
            MobileGUI: writable(false),
            botMakerMode: writable(false),
            loadedStore: writable(false),
            LoadingStatusState: { text: '' },
            ReloadGUIPointer: writable(0),
            bodyIntercepterStore: writable(null),
            savingStoppedReason: writable(''),
            frozenSaveKeysStore: writable([]),
        } as unknown as typeof import('src/ts/stores.svelte')
    })
    vi.doMock('src/ts/process/coldstorage.svelte', async () => ({
        getColdStorageItem: vi.fn(),
        getColdStorageBackupKey: (await import('src/ts/process/coldstorageData')).getColdStorageBackupKey,
        readColdStorageItem: async () => ({ status: 'missing' }),
        setColdStorageItem: vi.fn(async () => false),
    }))
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(() => {
    worlds.parkAll()
    vi.restoreAllMocks()
    if (originalLocks) {
        Object.defineProperty(window.navigator, 'locks', originalLocks)
    } else {
        Object.defineProperty(window.navigator, 'locks', { value: undefined, configurable: true })
    }
})

async function openPage() {
    const locks = new FakeLockManagerCore()
    Object.defineProperty(window.navigator, 'locks', { value: new FakeTabLockManagerView(locks, 'this'), configurable: true })
    h.db = makeDb('base', ['alpha', 'beta'])
    const k = await startStore2({ db: h.db as unknown as Database })
    const w: World = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    const { flushSync } = await import('svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    const bootActive = await import('src/ts/storage/store2/bootActive')
    // Loaded after the world, so that every module of the run is the page's own instance.
    const page = {
        w,
        k: k as Store2Kit,
        db: h.db,
        flush: flushSync,
        alert: await import('src/ts/alert'),
        loop: await import('src/ts/storage/store2/saveLoop'),
        hold: await import('src/ts/drive/rtbRestoreHold'),
        fake: await import('./syncNativeFake'),
        deps: await import('../pageDeps'),
        commit: await import('../pullCommit'),
        restore: await import('../../restoreInProgress'),
        gate: await import('../../../plugins/pluginStoreGate'),
        run: await import('../syncRun'),
        clean: await import('../syncClean'),
        check: await import('../syncCheck'),
    }
    bootActive.setStore2BootSession({ kind: 'tauri', backend: k.counted.backend, committer: k.committer } as unknown as Store2Session)
    w.pageMode.setPageStorageMode({ kind: 'store2' })
    vi.mocked(page.alert.alertConfirm).mockImplementation(async () => true)
    w.start()
    await sleepReal(150)
    return page
}

type Page = Awaited<ReturnType<typeof openPage>>

interface Run {
    readonly answer?: SyncAnswer
    readonly deps?: Partial<PullDeps>
}

/** One Sync through the page's entry: the real hold, the page's `finishLanded`, and the recording folder. */
function syncOnPage(page: Page, world: RunWorld, how: Run = {}): Promise<SyncResult> {
    return page.deps.syncOnPage({
        slots: world.native, session: world.native, password: page.fake.PUSH_PASSWORD, slotOptions: { kdf: page.fake.cheapKdf },
        ...(how.answer === undefined ? {} : { answer: how.answer }),
        deps: {
            ...world.deps,
            acquireHold: busy => page.hold.acquireRestoreHold(busy),
            guardCommitter: (committer, busy) => page.hold.rtbGuardedCommitter(committer, busy, { quietBusy: true }),
            isBusyAbort: page.hold.isRtbBusyAbort,
            finishLanded: page.deps.keepLandedPage,
            ...how.deps,
        },
    })
}

async function writeLockIsFree(page: Page): Promise<boolean> {
    const taken = page.w.api.dbWriteLock.acquire().then((release) => { release(); return true })
    return await Promise.race([taken, sleepReal(250).then(() => false)])
}

/** Whether a plugin write made now runs; one that waits stays queued. */
async function pluginStoreIsOpen(page: Page): Promise<boolean> {
    let ran = false
    void page.gate.writePluginStore(() => { ran = true })
    await sleepReal(10)
    return ran
}

async function seq(page: Page): Promise<number> {
    return (await page.k.commitKey()).seq
}

async function expectClosed(page: Page, world: RunWorld): Promise<void> {
    expect(page.commit.pageHoldsLandedPull()).toBe(true)
    expect(await writeLockIsFree(page), 'dbWriteLock is closed').toBe(false)
    expect(vectors.held).toBeGreaterThan(0)
    // The run ended as committed, not merely still open.
    expect(page.restore.restorePhase()).toBe('pageEnding')
    expect(await pluginStoreIsOpen(page), 'the plugin storage is closed').toBe(false)
    const input = { slots: world.native, session: world.native, password: page.fake.PUSH_PASSWORD, slotOptions: { kdf: page.fake.cheapKdf } }
    const restart = { kind: 'stopped', stop: { code: 'restart' } }
    expect(await page.run.syncRun({ ...input, deps: world.deps })).toEqual(restart)
    expect(await page.clean.syncCleanList(input)).toEqual(restart)
    expect(await page.check.syncCheck({ ...input, deps: world.deps })).toEqual(restart)
}

async function expectOpen(page: Page): Promise<void> {
    expect(page.commit.pageHoldsLandedPull()).toBe(false)
    expect(await writeLockIsFree(page), 'dbWriteLock is free').toBe(true)
    expect(vectors.held).toBe(0)
    expect(page.restore.restoreInProgress()).toBe(false)
    expect(await pluginStoreIsOpen(page), 'the plugin storage is open').toBe(true)
}

/** Edits the page and leaves the save to the run. */
function editPage(page: Page, text: string): void {
    page.db.mainPrompt = text
    page.flush()
}

const PLUGIN_KEY = 'safe_plugin_k'

/** A profile whose pull replaces the plugin store and, after it, the tool call store. */
const SIDES: PullWorldSpec = {
    targetInlay: null,
    targetSides: sides => {
        sides.forage(PLUGIN_SAFE_STORE).data.set(PLUGIN_KEY, 'new')
        sides.forage(MCP_TOOL_CALLS_STORE).data.set('call', 'new')
    },
}

const pluginStore = (world: RunWorld) => world.a.sides.forage(PLUGIN_SAFE_STORE)

/** A plugin writing its old value, through the gate and counted as a bridge call; `ran` once it wrote. */
async function pluginWrite(page: Page, world: RunWorld, value: string): Promise<{ ran: boolean }> {
    const busy = await import('src/ts/process/memory/busyActions')
    const end = busy.beginChokePoint('pluginBridge')
    const state = { ran: false }
    void page.gate.writePluginStore(async () => {
        await pluginStore(world).setItem(PLUGIN_KEY, value)
        state.ran = true
    }).finally(end)
    return state
}

/** Makes the tool call store unable to write, so a pull's side writes fail after the plugin store was written. */
function failToolCalls(world: RunWorld): void {
    world.a.sides.forage(MCP_TOOL_CALLS_STORE).setItem = async () => { throw new Error('the store cannot write') }
}

/** An old pull of B's first root, landed and cut before its side writes, with this PC holding the old values. */
async function unfinished(page: Page, spec: PullWorldSpec = SIDES): Promise<RunWorld> {
    const world = await page.fake.runWorld(spec)
    pluginStore(world).data.set(PLUGIN_KEY, 'old')
    await page.fake.cutPull(world, 'after:pullLanded')
    return world
}

/** A page watch that has a plugin write its old value as soon as the run reaches `pull` or `store`. */
function writesAtPull(page: Page, world: RunWorld): { writes: { ran: boolean }[], deps: Partial<PullDeps> } {
    const writes: { ran: boolean }[] = []
    return {
        writes,
        deps: {
            watch: {
                phase: async phase => {
                    if ((phase === 'pull' || phase === 'store') && writes.length === 0) {
                        writes.push(await pluginWrite(page, world, 'old'))
                    }
                },
                upload: () => { },
            },
        },
    }
}

// ---------------------------------------------------------------- T1-LANDED

describe('T1-LANDED: a page whose data was replaced stays closed until it restarts (guard; mutants M11 to M14)', () => {
    test('a first pull: done with its counts, and the page stays closed', async () => {
        const page = await openPage()
        const { world } = await page.fake.targetWorld()
        const result = await syncOnPage(page, world)
        expect(page.fake.didOf(result).action).toBe('pulled')
        await expectClosed(page, world)
    })

    test('a finished old pull: the edit is saved first and then the page stays closed', async () => {
        const page = await openPage()
        const world = await unfinished(page)
        const before = await seq(page)
        saving.before = () => editPage(page, 'typed before the restart')
        const result = await syncOnPage(page, world)
        expect(page.fake.didOf(result).action).toBe('pulled')
        expect(await seq(page)).toBeGreaterThan(before)
        await expectClosed(page, world)
        const landed = await seq(page)
        editPage(page, 'typed after')
        await sleepReal(400)
        expect(await seq(page)).toBe(landed)
    })

    /** This PC has a plugin store left half written by a pull, kept its data, and the store can be written again. */
    async function halfWritten(page: Page): Promise<RunWorld> {
        const world = await page.fake.syncedWorld({ targetInlay: null })
        await world.pushOnB(async b => {
            const data = b.sides.forage(PLUGIN_SAFE_STORE).data
            data.set('safe_plugin_a', 'first')
            data.set('safe_plugin_b', 'second')
            await page.fake.editPreset(b.backend, 'one')
        })
        const store = pluginStore(world)
        const write = store.setItem.bind(store)
        let failing = true
        store.setItem = async (key: string, value: unknown) => {
            if (failing && key === 'safe_plugin_b') {
                throw new Error('the store cannot write')
            }
            await write(key, value)
        }
        expect(page.fake.stopOfResult(await world.sync()).code).toBe('replace-failed')
        page.commit.clearLandedPageForTests()
        expect(page.fake.stopOfResult(await world.sync()).code).toBe('replace-failed')
        const ask = page.fake.askOfResult(await world.sync())
        expect(ask.case).toBe('worn')
        expect(page.fake.didOf(await world.sync(page.fake.mineAnswer(ask))).held).toEqual([{ id: 'side.plugin-safe', state: 'broken' }])
        page.commit.clearLandedPageForTests()
        failing = false
        return world
    }

    test('a store written back: the edit is saved first and then the page stays closed', async () => {
        const page = await openPage()
        const world = await halfWritten(page)
        const before = await seq(page)
        saving.before = () => editPage(page, 'typed before the restart')
        const result = await syncOnPage(page, world)
        expect(page.fake.didOf(result).held).toEqual([{ id: 'side.plugin-safe', state: 'restored' }])
        expect(await seq(page)).toBeGreaterThan(before)
        await expectClosed(page, world)
    })

    test('(t2) the save of a written back store fails: the error goes on and everything stays closed', async () => {
        const page = await openPage()
        const world = await halfWritten(page)
        saving.fails = true
        await expect(syncOnPage(page, world)).rejects.toThrow('the save failed')
        await expectClosed(page, world)
    })

    /** A synced PC whose next Sync is a fast-forward pull that replaces both side stores. */
    async function changedSides(page: Page): Promise<RunWorld> {
        const world = await page.fake.syncedWorld(SIDES)
        await world.pushOnB(async b => {
            b.sides.forage(PLUGIN_SAFE_STORE).data.set(PLUGIN_KEY, 'newer')
            b.sides.forage(MCP_TOOL_CALLS_STORE).data.set('call', 'newer')
            await page.fake.editPreset(b.backend, 'two')
        })
        return world
    }

    const afterCommit: readonly [string, string, (world: RunWorld) => Partial<PullDeps>][] = [
        ['unconfirmed', 'unconfirmed', () => ({ commitDurable: async () => false })],
        ['a failed write', 'replace-failed', world => {
            failToolCalls(world)
            return {}
        }],
        ['a stage read that fails', 'io', world => {
            const onCall = world.native.onCall
            world.native.onCall = name => {
                onCall?.(name)
                if (name === 'pullLanded') {
                    world.native.failAt('stageRead', 'io')
                }
            }
            return {}
        }],
        ['a base advance that fails', 'internal', world => {
            world.native.failAt('pullAdvance', 'internal')
            return {}
        }],
    ]

    test.each(afterCommit)('%s after the commit (%s): a landed page, with no finishLanded', async (_name, code, arm) => {
        const page = await openPage()
        const world = await changedSides(page)
        const finish = vi.fn(page.deps.keepLandedPage)
        const deps = { ...arm(world), finishLanded: finish }
        expect(page.fake.stopOfResult(await syncOnPage(page, world, { deps })).code).toBe(code)
        expect(finish).not.toHaveBeenCalled()
        await expectClosed(page, world)
    })

    test('a stop before the commit opens everything again (mutant M16)', async () => {
        const page = await openPage()
        const { world } = await page.fake.targetWorld()
        const declined: PullDeps['acquireHold'] = async busy => ({
            kind: 'held', hold: { busy, guard: { check: async () => false }, release: async () => { } },
        })
        expect(page.fake.stopOfResult(await syncOnPage(page, world, { deps: { acquireHold: declined } })).code).toBe('guard-declined')
        await expectOpen(page)
    })

    test('a question of an old pull opens everything again', async () => {
        const page = await openPage()
        const world = await unfinished(page)
        pluginStore(world).data.set(PLUGIN_KEY, 'third')
        const result = await syncOnPage(page, world)
        expect(page.fake.askOfResult(result).case).toBe('mixed')
        await expectOpen(page)
    })

    test('(t1) an error that is no stop, after the run reached `pull`: thrown on, and everything is open (mutant M53)', async () => {
        const page = await openPage()
        const { world } = await page.fake.targetWorld()
        const deps: Partial<PullDeps> = {
            watch: { phase: phase => { if (phase === 'pull') { world.native.crashAt('before:baseRead') } }, upload: () => { } },
        }
        await expect(syncOnPage(page, world, { deps })).rejects.toThrow(page.fake.CrashError)
        await expectOpen(page)
    })
})

// ---------------------------------------------------------------- T1-FINISH-STOP

describe('T1-FINISH-STOP: a finish of an old pull that stops (guard; mutants M54, M55)', () => {
    async function stoppedAfterWriting(page: Page) {
        const world = await unfinished(page)
        failToolCalls(world)
        const { writes, deps } = writesAtPull(page, world)
        return { world, writes, run: () => syncOnPage(page, world, { deps }) }
    }

    test('(a) stopped after it wrote: the edit is saved, the page is closed and the plugin never writes', async () => {
        const page = await openPage()
        const { world, writes, run } = await stoppedAfterWriting(page)
        const before = await seq(page)
        saving.before = () => editPage(page, 'typed before the restart')
        expect(page.fake.stopOfResult(await run()).code).toBe('replace-failed')
        expect(await seq(page)).toBeGreaterThan(before)
        await expectClosed(page, world)
        expect(writes).toHaveLength(1)
        expect(writes[0].ran).toBe(false)
        expect(pluginStore(world).data.get(PLUGIN_KEY)).toBe('new')
    })

    test('(a) the save fails: the page is marked and closed to plugins, the lock stays free for the save loop', async () => {
        const page = await openPage()
        const world = await unfinished(page)
        failToolCalls(world)
        await pagePeerCommit(page.k, (db) => { db.mainPrompt = 'peer' })
        editPage(page, 'mine')
        await until(() => page.loop.isSaveLoopParked(), 'the loop to park on the peer commit')
        expect(page.fake.stopOfResult(await syncOnPage(page, world)).code).toBe('replace-failed')
        expect(page.commit.pageHoldsLandedPull()).toBe(true)
        expect(page.restore.restorePhase()).toBe('pageEnding')
        expect(await pluginStoreIsOpen(page)).toBe(false)
        expect(await writeLockIsFree(page)).toBe(true)
        expect(vectors.held).toBe(0)
    })

    test('(b) the same file fails on every start: the next page asks, is open, and Keep mine publishes', async () => {
        const page = await openPage()
        const world = await unfinished(page)
        failToolCalls(world)
        expect(page.fake.stopOfResult(await world.sync()).code).toBe('replace-failed')
        page.commit.clearLandedPageForTests()
        const asked = writesAtPull(page, world)
        const ask = page.fake.askOfResult(await syncOnPage(page, world, { deps: asked.deps }))
        expect(ask.case).toBe('worn')
        await until(() => asked.writes[0]?.ran === true, 'the waiting write to run')
        await expectOpen(page)
        const answered = await syncOnPage(page, world, { answer: page.fake.mineAnswer(ask) })
        expect(page.fake.didOf(answered).action).toBe('pushed')
        await expectOpen(page)
    })

    test('(c) stopped before the first write: the page is open and the plugin writes', async () => {
        const page = await openPage()
        const world = await unfinished(page)
        world.native.failAt('stageLen', 'busy')
        const { writes, deps } = writesAtPull(page, world)
        expect(page.fake.stopOfResult(await syncOnPage(page, world, { deps })).code).toBe('busy')
        await until(() => writes[0]?.ran === true, 'the waiting write to run')
        await expectOpen(page)
    })

    test('(d) the base advance fails after the writes: a landed page', async () => {
        const page = await openPage()
        const world = await unfinished(page)
        world.native.failAt('pullAdvance', 'internal')
        const { writes, deps } = writesAtPull(page, world)
        expect(page.fake.stopOfResult(await syncOnPage(page, world, { deps })).code).toBe('internal')
        await expectClosed(page, world)
        expect(writes[0].ran).toBe(false)
    })
})
