// @vitest-environment jsdom
/**
 * A plugin's own storage beside a Sync of the page (#410 S7): `syncOnPage` over the real tab hold, guarded committer, busy
 * registry, `UnsavedGuard`, the real plugin bridge and the real plugin storage class. A write that waits does not stop the
 * pull, other work still does, an old value never lands over pulled data, and the question about unsaved edits is the sync's
 * own. Synthetic data only. Guards: nothing here exists without the page's entry.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, sleepReal, until, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, peerCommit as pagePeerCommit, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import { language } from 'src/lang'
import type { Database } from 'src/ts/storage/database.svelte'
import type { Store2Session } from 'src/ts/storage/store2/session'
import { IRIS_STORE, PLUGIN_SAFE_STORE } from '../../rtb/sideStoreConfig'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import type { PullDeps } from '../syncPull'
import type { RunWorld, PullWorldSpec } from './syncNativeFake'
import type { SyncResult } from '../syncRun'
import type { SyncAnswer } from '../syncAsk'
import type { SyncPhase } from '../syncPush'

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

/** The plugins' localforage store: `data` is replaced by a fake side store of a world; `hold` keeps the next write open. */
const plugins = vi.hoisted(() => {
    const box = {
        data: new Map<string, unknown>(),
        hold: null as Promise<void> | null,
        fails: false,
        /** The writes that reached the storage. */
        wrote: [] as unknown[],
    }
    const instance = {
        getItem: async (key: string) => box.data.get(key) ?? null,
        setItem: async (key: string, value: unknown) => {
            const hold = box.hold
            box.hold = null
            await hold
            if (box.fails) {
                box.fails = false
                throw new Error('the write failed')
            }
            box.wrote.push(value)
            box.data.set(key, value)
        },
        removeItem: async (key: string) => { box.data.delete(key) },
        keys: async () => [...box.data.keys()],
        iterate: async (visit: (value: unknown, key: string) => void) => { box.data.forEach(visit) },
    }
    return { box, instance }
})

vi.mock('src/ts/process/memory/chroMemory/vectorPersist', () => ({ holdVectorPersist: async () => () => { } }))

/** Runs inside the page's save before it. */
const saving = vi.hoisted(() => ({ before: null as null | (() => void | Promise<void>) }))
vi.mock(import('src/ts/drive/storeRestore'), async (importOriginal) => {
    const real = await importOriginal()
    return {
        ...real,
        saveFirst: async (bound: number, options?: { quiet?: true }) => {
            await saving.before?.()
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

// jsdom has no iframe `sandbox` token list; the host only adds tokens to it.
if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', { configurable: true, get: () => ({ add() { } }) })
}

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
    plugins.box.data = new Map()
    plugins.box.hold = null
    plugins.box.fails = false
    plugins.box.wrote = []
    saving.before = null
    // The bridge tests results against it, and jsdom has none.
    vi.stubGlobal('ImageBitmap', class { })
    // Registered here, after the save-loop mocks' own stub of localforage, so the plugins' store is this one.
    vi.doMock('localforage', () => ({ default: { createInstance: () => plugins.instance } }))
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
    document.body.innerHTML = ''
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
        busy: await import('src/ts/process/memory/busyActions'),
        gate: await import('../../../plugins/pluginStoreGate'),
        storage: await import('src/ts/plugins/pluginSafeClass'),
        factory: await import('src/ts/plugins/apiV3/factory'),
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
    /** Runs at each phase, after the guard has acted. */
    readonly on?: (phase: SyncPhase) => void | Promise<void>
}

/** One Sync through the page's entry: the real hold and guarded committer, the page's `finishLanded`, the recording folder. */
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
            ...(how.on === undefined ? {} : { watch: { phase: how.on, upload: () => { } } }),
            ...how.deps,
        },
    })
}

async function writeLockIsFree(page: Page): Promise<boolean> {
    const taken = page.w.api.dbWriteLock.acquire().then((release) => { release(); return true })
    return await Promise.race([taken, sleepReal(250).then(() => false)])
}

async function commitSeq(world: RunWorld): Promise<number> {
    const read = classifyCommitRead(await world.a.backend.readCommit())
    if (read.status !== 'parsed') {
        throw new Error('The commit key is not parsed.')
    }
    return read.value.seq
}

type Message = Record<string, unknown>

/** A running plugin: the real host, with its own storage and one call that stays open until released. */
function pluginHost(page: Page) {
    let release = (): void => { }
    const host = new page.factory.SandboxHost({
        getLocalPluginStorage: () => new page.storage.SafeLocalPluginStorage(),
        slow: () => new Promise<void>(resolve => { release = resolve }),
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const win = (container.querySelector('iframe') as HTMLIFrameElement).contentWindow as Window
    const posted: Message[] = []
    vi.spyOn(win, 'postMessage').mockImplementation(((message: Message) => { posted.push(message) }) as unknown as typeof win.postMessage)
    let request = 0
    /** Delivers one guest call; the host counts it and runs it up to its first wait before this returns. */
    const send = (data: Message): string => {
        const reqId = `req_${++request}`
        const event = new MessageEvent('message', { data: { ...data, reqId } })
        Object.defineProperty(event, 'source', { value: win })
        window.dispatchEvent(event)
        return reqId
    }
    const responseOf = (reqId: string): Message | undefined => posted.find(m => m.type === 'RESPONSE' && m.reqId === reqId)
    const answered = async (reqId: string): Promise<Message> => {
        await until(() => responseOf(reqId) !== undefined, `the answer to ${reqId}`)
        return responseOf(reqId) as Message
    }
    return {
        send, responseOf, answered,
        async storage() {
            const response = await answered(send({ type: 'CALL_ROOT', method: 'getLocalPluginStorage', args: [] }))
            expect(response.error).toBeUndefined()
            const id = (response.result as { id: string }).id
            return (value: string): string => send({ type: 'CALL_INSTANCE', id, method: 'setItem', args: ['k', value] })
        },
        slow: (): string => send({ type: 'CALL_ROOT', method: 'slow', args: [] }),
        releaseSlow: () => release(),
    }
}

const inFlight = (page: Page): number => page.busy.chokePointInFlight('pluginBridge')

/** A synced PC whose next Sync is a fast-forward pull. */
async function pulling(page: Page): Promise<RunWorld> {
    return (await page.fake.targetWorld()).world
}

// ---------------------------------------------------------------- T1-FLIP

describe('T1-FLIP: a plugin write that waits does not stop the pull, and other work still does (guard; mutants M16, M39 to M41, M49, M51, M52)', () => {
    test('(a) the pull lands: no alert, the write never runs and its count is given back', async () => {
        const page = await openPage()
        const world = await pulling(page)
        const plugin = pluginHost(page)
        const write = await plugin.storage()
        let sent = ''
        const counts: number[] = []
        const result = await syncOnPage(page, world, {
            on: phase => {
                if (phase === 'pull') {
                    sent = write('old')
                    counts.push(inFlight(page))
                }
            },
        })
        expect(page.fake.didOf(result).action).toBe('pulled')
        expect(counts).toEqual([0])
        await sleepReal(50)
        expect(plugins.box.wrote).toEqual([])
        expect(plugin.responseOf(sent)).toBeUndefined()
        expect(page.alert.alertError).not.toHaveBeenCalled()
    })

    /** A side store changes between the decision and the hold, so the pull stops before its commit. */
    const stopsBeforeCommit = (page: Page, world: RunWorld): Partial<PullDeps> => ({
        acquireHold: async busy => {
            world.a.sides.forage(IRIS_STORE).data.set('late', { v: 'x' })
            return await page.hold.acquireRestoreHold(busy)
        },
    })

    test.each([['succeeds', false], ['fails', true]] as const)('(b) the pull stops before its commit: the write runs and %s', async (_name, fails) => {
        const page = await openPage()
        const world = await pulling(page)
        const plugin = pluginHost(page)
        const write = await plugin.storage()
        let release = (): void => { }
        let sent = ''
        const counts: number[] = []
        plugins.box.hold = new Promise<void>(resolve => { release = resolve })
        plugins.box.fails = fails
        const result = await syncOnPage(page, world, {
            deps: stopsBeforeCommit(page, world),
            on: phase => {
                if (phase === 'pull') {
                    sent = write('old')
                    counts.push(inFlight(page))
                }
            },
        })
        expect(page.fake.stopOfResult(result).code).toBe('changed')
        await sleepReal(10)
        counts.push(inFlight(page))
        release()
        const response = await plugin.answered(sent)
        counts.push(inFlight(page))
        expect(counts).toEqual([0, 1, 0])
        expect(response.error === undefined).toBe(!fails)
        expect(plugins.box.wrote).toEqual(fails ? [] : ['old'])
    })

    test.each(['another plugin call', 'an asset write'] as const)('(c) %s beside a waiting write at the commit: busy, nothing committed, twice on the page', async (other) => {
        const page = await openPage()
        const plugin = pluginHost(page)
        const write = await plugin.storage()
        for (const run of [1, 2]) {
            const world = await pulling(page)
            let sent = ''
            let endAsset = (): void => { }
            const before = await commitSeq(world)
            const result = await syncOnPage(page, world, {
                on: phase => {
                    if (phase === 'pull') {
                        // Counted before the waiting write gives its own count back.
                        if (other === 'another plugin call') {
                            plugin.slow()
                        } else {
                            endAsset = page.busy.beginChokePoint('asset')
                        }
                        sent = write(`old ${run}`)
                    }
                },
            })
            expect(page.fake.stopOfResult(result).code).toBe('busy')
            expect(await commitSeq(world)).toBe(before)
            expect(page.commit.pageHoldsLandedPull()).toBe(false)
            expect(page.alert.alertError).not.toHaveBeenCalled()
            await plugin.answered(sent)
            plugin.releaseSlow()
            endAsset()
            await until(() => inFlight(page) === 0, 'the plugin calls to end')
        }
        expect(plugins.box.wrote).toEqual(['old 1', 'old 2'])
    })

    test('a storage write that already started: the run waits for it, then pulls', async () => {
        const page = await openPage()
        const world = await pulling(page)
        const plugin = pluginHost(page)
        const write = await plugin.storage()
        let release = (): void => { }
        plugins.box.hold = new Promise<void>(resolve => { release = resolve })
        const sent = write('started before')
        // The setup's own pull is in the log.
        world.native.log.length = 0
        let ended = false
        const run = syncOnPage(page, world).then(result => { ended = true; return result })
        await sleepReal(600)
        expect(ended).toBe(false)
        expect(world.native.log).not.toContain('pullBegin')
        release()
        expect(page.fake.didOf(await run).action).toBe('pulled')
        await plugin.answered(sent)
    })
})

// ---------------------------------------------------------------- T1-UNSAVED

describe('T1-UNSAVED: the question about unsaved edits is the sync\'s own (guard)', () => {
    async function parkDirty(page: Page): Promise<void> {
        await pagePeerCommit(page.k, (db) => { db.mainPrompt = 'peer' })
        page.db.mainPrompt = 'mine'
        page.flush()
        await until(() => page.loop.isSaveLoopParked(), 'the loop to park on the peer commit')
    }

    const askedByHold = (page: Page, ask: () => Promise<boolean>): Partial<PullDeps> => ({
        acquireHold: busy => page.hold.acquireRestoreHold(busy, { askUnsaved: ask }),
    })

    const legacyAsked = (page: Page): boolean => vi.mocked(page.alert.alertConfirm).mock.calls.some(call => call[0] === language.store2RestoreUnsavedConfirm)

    test('Cancel: `guard-declined`, nothing committed, the hold and the plugin storage open', async () => {
        const page = await openPage()
        await parkDirty(page)
        const world = await pulling(page)
        const before = await commitSeq(world)
        const ask = vi.fn(async () => false)
        const result = await syncOnPage(page, world, { deps: askedByHold(page, ask) })
        expect(page.fake.stopOfResult(result).code).toBe('guard-declined')
        expect(ask).toHaveBeenCalledTimes(1)
        expect(legacyAsked(page)).toBe(false)
        expect(await commitSeq(world)).toBe(before)
        expect(await writeLockIsFree(page)).toBe(true)
        let ran = false
        await page.gate.writePluginStore(() => { ran = true })
        expect(ran).toBe(true)
    })

    test('discard changes: the pull lands, and a restore of a file still asks its own question', async () => {
        const page = await openPage()
        await parkDirty(page)
        const world = await pulling(page)
        const result = await syncOnPage(page, world, { deps: askedByHold(page, async () => true) })
        expect(page.fake.didOf(result).action).toBe('pulled')
        expect(legacyAsked(page)).toBe(false)
    })

    test('without a question of its own the hold asks the restore\'s', async () => {
        const page = await openPage()
        await parkDirty(page)
        await page.busy.withBusy('backupLoad', async busy => {
            const acquired = await page.hold.acquireRestoreHold(busy)
            if (acquired.kind !== 'held') {
                throw new Error('the hold was not granted')
            }
            expect(await acquired.hold.guard.check()).toBe(true)
            await acquired.hold.release(false)
        })
        expect(legacyAsked(page)).toBe(true)
    })
})

// ---------------------------------------------------------------- T1-PLUGIN-OLD

const PLUGIN_KEY = 'safe_plugin_k'

const SIDES: PullWorldSpec = {
    targetInlay: null,
    targetSides: sides => { sides.forage(PLUGIN_SAFE_STORE).data.set(PLUGIN_KEY, 'new') },
}

/** Points the plugins' storage at this PC's fake plugin store, holding `old`. */
function pluginUses(world: RunWorld, old: string | null): void {
    const data = world.a.sides.forage(PLUGIN_SAFE_STORE).data
    if (old !== null) {
        data.set(PLUGIN_KEY, old)
    }
    plugins.box.data = data
}

/** A plugin writing `value` through its storage class, counted as the bridge counts it. */
function pluginWrites(page: Page, value: string): void {
    const end = page.busy.beginChokePoint('pluginBridge')
    void new page.storage.SafeLocalPluginStorage().setItem('k', value).finally(end)
}

/** Has a plugin write its old value at the three points: after the side, during the save and at the result. */
function writesOld(page: Page, world: RunWorld, afterSide: string): { points: string[], done(): void } {
    const points: string[] = []
    const write = (point: string): void => {
        points.push(point)
        pluginWrites(page, 'old')
    }
    const onCall = world.native.onCall
    world.native.onCall = name => {
        onCall?.(name)
        if (name === afterSide) {
            write('after the side')
        }
    }
    saving.before = () => write('during the save')
    return { points, done: () => write('at the result') }
}

/** A new page over the same PC and folder: what a plugin's waiting write was is gone. */
async function newPageSync(page: Page, world: RunWorld): Promise<SyncResult> {
    saving.before = null
    page.commit.clearLandedPageForTests()
    page.gate.resetPluginStoreGateForTest()
    return await world.sync()
}

async function expectPulledValueStays(page: Page, world: RunWorld, value: string, writes: { points: string[] }): Promise<void> {
    expect(writes.points).toEqual(['after the side', 'during the save', 'at the result'])
    await sleepReal(50)
    expect(world.a.sides.forage(PLUGIN_SAFE_STORE).data.get(PLUGIN_KEY)).toBe(value)
    expect(plugins.box.wrote).toEqual([])
    expect(page.fake.didOf(await newPageSync(page, world)).action).toBe('unchanged')
}

describe('T1-PLUGIN-OLD: an old value of a plugin never lands over pulled data (guard; mutants M6, M42, M43)', () => {
    async function unfinished(page: Page): Promise<RunWorld> {
        const world = await page.fake.runWorld(SIDES)
        pluginUses(world, 'old')
        await page.fake.cutPull(world, 'after:pullLanded')
        return world
    }

    test('a pull finished after a crash', async () => {
        const page = await openPage()
        const world = await unfinished(page)
        const writes = writesOld(page, world, 'pullAdvance')
        expect(page.fake.didOf(await syncOnPage(page, world)).action).toBe('pulled')
        writes.done()
        await expectPulledValueStays(page, world, 'new', writes)
    })

    test('"Use the synced versions"', async () => {
        const page = await openPage()
        const world = await unfinished(page)
        pluginUses(world, 'third')
        const ask = page.fake.askOfResult(await syncOnPage(page, world, { on: phase => { if (phase === 'pull') { pluginWrites(page, 'third') } } }))
        expect(ask.case).toBe('mixed')
        await until(() => plugins.box.wrote.length === 1, 'the write of a run that asked to run')
        plugins.box.wrote = []
        const writes = writesOld(page, world, 'pullAdvance')
        const answered = await syncOnPage(page, world, { answer: page.fake.useAnswer(ask, world.snapId) })
        expect(page.fake.didOf(answered).action).toBe('pulled')
        writes.done()
        await expectPulledValueStays(page, world, 'new', writes)
    })

    test('a store written back at the end of an upload', async () => {
        const page = await openPage()
        const world = await page.fake.syncedWorld({ targetInlay: null })
        await world.pushOnB(async b => {
            const data = b.sides.forage(PLUGIN_SAFE_STORE).data
            data.set(PLUGIN_KEY, 'new')
            data.set('safe_plugin_second', 'new')
            await page.fake.editPreset(b.backend, 'one')
        })
        const store = world.a.sides.forage(PLUGIN_SAFE_STORE)
        const write = store.setItem.bind(store)
        let failing = true
        store.setItem = async (key: string, value: unknown) => {
            if (failing && key === 'safe_plugin_second') {
                throw new Error('the store cannot write')
            }
            await write(key, value)
        }
        pluginUses(world, null)
        expect(page.fake.stopOfResult(await world.sync()).code).toBe('replace-failed')
        page.commit.clearLandedPageForTests()
        expect(page.fake.stopOfResult(await world.sync()).code).toBe('replace-failed')
        const ask = page.fake.askOfResult(await world.sync())
        expect(page.fake.didOf(await world.sync(page.fake.mineAnswer(ask))).held).toEqual([{ id: 'side.plugin-safe', state: 'broken' }])
        page.commit.clearLandedPageForTests()
        failing = false
        await page.fake.editPreset(world.a.backend, 'mine')
        const writes = writesOld(page, world, 'heldSide')
        const phases: SyncPhase[] = []
        const result = await syncOnPage(page, world, { on: phase => { phases.push(phase) } })
        expect(phases).toEqual(['check', 'upload', 'publish', 'store'])
        expect(page.fake.didOf(result).held).toEqual([{ id: 'side.plugin-safe', state: 'restored' }])
        writes.done()
        await expectPulledValueStays(page, world, 'new', writes)
    })

    test('an upload in the same run after a dropped pull: the plugin writes from `upload` on', async () => {
        const page = await openPage()
        const { world, target } = await page.fake.targetWorld()
        await page.fake.cutSync(world, page.fake.CUT_AT.pending)
        world.native.roots.delete(target)
        await page.fake.editPreset(world.a.backend, 'mine')
        pluginUses(world, null)
        const atPublish: unknown[][] = []
        const result = await syncOnPage(page, world, {
            on: async phase => {
                if (phase === 'pull') {
                    pluginWrites(page, 'during the pull')
                    await sleepReal(10)
                    atPublish.push([...plugins.box.wrote])
                }
                if (phase === 'publish') {
                    await sleepReal(10)
                    atPublish.push([...plugins.box.wrote])
                }
            },
        })
        expect(page.fake.didOf(result).action).toBe('pushed')
        expect(atPublish).toEqual([[], ['during the pull']])
    })
})
