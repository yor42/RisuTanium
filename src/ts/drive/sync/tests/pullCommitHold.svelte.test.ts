/**
 * The pull's commit step against the real tab hold (#410 S4b): the real `acquireRestoreHold`, `dbWriteLock`, `UnsavedGuard`
 * and busy registry of a page, around the recording pull world of `pullCommit.test.ts` (this PC's own store2 profile, the fake
 * folder). The page's save loop and the pull's store2 profile are two worlds; what ties them is the one `dbWriteLock`.
 *
 * Labels: every test is a guard of a new contract (no pre-fix base); each turns red on a named scratch mutant.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, sleepReal, until, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, peerCommit as pagePeerCommit, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import { language } from 'src/lang'
import { encodeUnit, UNIT_TYPE, type CommitKey } from 'src/ts/storage/store2/format'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import type { Committer, CommitResult } from 'src/ts/storage/store2/commit'
import type { Store2Read } from 'src/ts/storage/store2/backend/types'
import type { Store2Session } from 'src/ts/storage/store2/session'
import type { Database } from 'src/ts/storage/database.svelte'
import { IRIS_STORE } from '../../rtb/sideStoreConfig'
import { authoritativeOf } from '../pullCommit'
import { decisionBaseOf, stopFromError, type PullDeps, type PullResult, type PullStop } from '../syncPull'
import { bytesOfText, peerCommit, pullWorld, type PullWorld } from './syncNativeFake'

vi.setConfig({ testTimeout: 40_000 })

const platformBox = vi.hoisted(() => ({ isTauri: true }))
vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platformBox.isTauri },
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
// The commit fixtures the pull world builds its committer from also load the Node server fixture, which needs the node environment.
vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: async () => { throw new Error('no Node server in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

vi.mock('src/ts/process/memory/chroMemory/vectorPersist', () => ({
    holdVectorPersist: async () => () => { },
}))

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
    platformBox.isTauri = true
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
    platformBox.isTauri = true
    vi.restoreAllMocks()
    if (originalLocks) {
        Object.defineProperty(window.navigator, 'locks', originalLocks)
    } else {
        Object.defineProperty(window.navigator, 'locks', { value: undefined, configurable: true })
    }
})

interface Page {
    w: World
    k: Store2Kit
    db: Entry
    flush(): void
    alert: typeof import('src/ts/alert')
    loop: typeof import('src/ts/storage/store2/saveLoop')
    hold: typeof import('src/ts/drive/rtbRestoreHold')
}

async function openPage(): Promise<Page> {
    platformBox.isTauri = true
    const locks = new FakeLockManagerCore()
    Object.defineProperty(window.navigator, 'locks', { value: new FakeTabLockManagerView(locks, 'this'), configurable: true })
    h.db = makeDb('base', ['alpha', 'beta'])
    const k = await startStore2({ db: h.db as unknown as Database })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    const { flushSync } = await import('svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    const bootActive = await import('src/ts/storage/store2/bootActive')
    const page: Page = {
        w,
        k,
        db: h.db,
        flush: flushSync,
        alert: await import('src/ts/alert'),
        loop: await import('src/ts/storage/store2/saveLoop'),
        hold: await import('src/ts/drive/rtbRestoreHold'),
    }
    bootActive.setStore2BootSession({ kind: 'tauri', backend: k.counted.backend, committer: k.committer } as unknown as Store2Session)
    w.pageMode.setPageStorageMode({ kind: 'store2' })
    vi.mocked(page.alert.alertConfirm).mockImplementation(async () => true)
    w.start()
    await sleepReal(150)
    return page
}

async function writeLockIsFree(page: Page): Promise<boolean> {
    const taken = page.w.api.dbWriteLock.acquire().then((release) => { release(); return true })
    return await Promise.race([taken, sleepReal(250).then(() => false)])
}

/** The deps of a pull that runs through the page's real hold, guarded committer and busy test; the reload is a recorder. */
function realHold(page: Page, events: string[]): Partial<PullDeps> {
    return {
        acquireHold: busy => page.hold.acquireRestoreHold(busy),
        guardCommitter: (committer, busy) => page.hold.rtbGuardedCommitter(committer, busy),
        isBusyAbort: page.hold.isRtbBusyAbort,
        finishLanded: async hold => {
            events.push('reload')
            await hold?.release(true)
        },
    }
}

/** The real hold with something that happens between the pull's flush and the grant of the hold. */
function holdAfter(page: Page, before: () => Promise<void>): Partial<PullDeps> {
    return {
        ...realHold(page, []),
        acquireHold: async busy => {
            await before()
            return await page.hold.acquireRestoreHold(busy)
        },
    }
}

function stopOf(result: PullResult): PullStop {
    if (result.kind !== 'stopped') {
        throw new Error(`Expected a stop, got ${result.kind}`)
    }
    return result.stop
}

async function commitSeq(world: PullWorld): Promise<number> {
    const read = classifyCommitRead(await world.a.backend.readCommit())
    if (read.status !== 'parsed') {
        throw new Error('The commit key is not parsed.')
    }
    return read.value.seq
}

/** Parks the page's loop on a peer commit and marks the tab dirty, so the guard has something to ask about. */
async function parkDirty(page: Page): Promise<void> {
    await pagePeerCommit(page.k, (db) => { db.mainPrompt = 'peer' })
    page.db.mainPrompt = 'mine'
    page.flush()
    await until(() => page.loop.isSaveLoopParked(), 'the loop to park on the peer commit')
}

describe('S4-HOLD: a pull that landed keeps dbWriteLock closed, so no save commits after it', () => {
    test('a landed pull keeps the lock closed for the life of the page and the reload follows it', async () => {
        const page = await openPage()
        const world = await pullWorld()
        const events: string[] = []
        const result = await world.pull(realHold(page, events))
        expect(result.kind).toBe('pulled')
        expect(events).toEqual(['reload'])
        expect(await writeLockIsFree(page)).toBe(false)
    })

    test('a save of the page commits while the lock is free and does not after the pull landed', async () => {
        const page = await openPage()
        const before = (await page.k.commitKey()).seq
        page.db.mainPrompt = 'before the pull'
        page.flush()
        await until(async () => (await page.k.commitKey()).seq > before, 'a save to commit while the lock is free')
        const world = await pullWorld()
        expect((await world.pull(realHold(page, []))).kind).toBe('pulled')
        const landed = (await page.k.commitKey()).seq
        page.db.mainPrompt = 'after the pull'
        page.flush()
        await sleepReal(400)
        expect((await page.k.commitKey()).seq).toBe(landed)
    })

    test('an unconfirmed commit keeps the lock closed too (the outcome is not known)', async () => {
        const page = await openPage()
        const world = await pullWorld()
        world.platform.durable = false
        const stop = stopOf(await world.pull({ ...realHold(page, []), commitDurable: async () => false }))
        expect(stop.code).toBe('unconfirmed')
        expect(await writeLockIsFree(page)).toBe(false)
    })

    test('a definite stop releases the lock: the person can save again', async () => {
        const page = await openPage()
        const world = await pullWorld()
        const refused = { status: 'refused', reason: 'marker-present', detail: 'refused' } as unknown as CommitResult
        const committer: Committer = { ...(world.deps.committer as Committer), commit: async () => refused }
        const stop = stopOf(await world.pull({ ...realHold(page, []), committer }))
        expect(stop.code).toBe('refused')
        expect(await writeLockIsFree(page)).toBe(true)
    })
})

describe('S4-HOLDLATE and S4-AUTHBASE: what changed between the decision and the hold stops the pull under the hold', () => {
    test('a commit of a peer between the flush and the hold: `saved`, nothing committed, the lock released', async () => {
        const page = await openPage()
        const world = await pullWorld()
        const before = await commitSeq(world)
        const stop = stopOf(await world.pull(holdAfter(page, async () => { await peerCommit(world) })))
        expect(stop.code).toBe('saved')
        expect(await commitSeq(world)).toBe(before + 1)
        expect(world.native.log).not.toContain('pullCommitting')
        expect(await writeLockIsFree(page)).toBe(true)
    })

    test('a synced side that changed between the decision and the hold: `changed`, the ref named, the lock released', async () => {
        const page = await openPage()
        const world = await pullWorld()
        const stop = stopOf(await world.pull(holdAfter(page, async () => { world.a.sides.forage(IRIS_STORE).data.set('k', { v: 'x' }) })))
        expect(stop.code).toBe('changed')
        expect(stop.refs).toContain('side:side.iris')
        expect(world.native.log).not.toContain('pullCommitting')
        expect(await writeLockIsFree(page)).toBe(true)
    })

    test('a commit key that cannot be read under the hold: `store-damaged`, nothing committed', async () => {
        const page = await openPage()
        const world = await pullWorld()
        const stop = stopOf(await world.pull(holdAfter(page, async () => {
            const read = await world.a.backend.readCommit()
            await world.a.backend.casCommit(read.token, bytesOfText('damaged'))
        })))
        expect(stop.code).toBe('store-damaged')
        expect(world.native.log).not.toContain('pullCommitting')
        expect(await writeLockIsFree(page)).toBe(true)
    })
})

describe('S4-GUARD: the unsaved-edits question is asked under the hold, and a decline commits nothing', () => {
    test('a decline stops `guard-declined`: no N16, no commit, the lock released', async () => {
        const page = await openPage()
        await parkDirty(page)
        vi.mocked(page.alert.alertConfirm).mockImplementation(async () => false)
        const world = await pullWorld()
        const before = await commitSeq(world)
        const stop = stopOf(await world.pull(realHold(page, [])))
        expect(stop.code).toBe('guard-declined')
        expect(vi.mocked(page.alert.alertConfirm).mock.calls.map(call => call[0])).toContain(language.store2RestoreUnsavedConfirm)
        expect(world.native.log).not.toContain('pullCommitting')
        expect(await commitSeq(world)).toBe(before)
        expect(await writeLockIsFree(page)).toBe(true)
    })

    test('an accepted question lets the pull go on, and it is asked once', async () => {
        const page = await openPage()
        await parkDirty(page)
        const world = await pullWorld()
        expect((await world.pull(realHold(page, []))).kind).toBe('pulled')
        const asked = vi.mocked(page.alert.alertConfirm).mock.calls.filter(call => call[0] === language.store2RestoreUnsavedConfirm)
        expect(asked).toHaveLength(1)
    })
})

describe('S4b-PARITY: the pull decides on the commit key as the restore does', () => {
    async function reads(page: Page): Promise<[string, Store2Read][]> {
        const read = await page.k.committer.readCommit()
        const key = await page.k.commitKey()
        const current = key.current as { key: string, at: number }
        const framed = (body: CommitKey): Store2Read => ({ ...read, bytes: encodeUnit(UNIT_TYPE.commit, body) })
        return [
            ['the key the plan was based on', read],
            ['the same manifest under a new seq', framed({ ...key, seq: key.seq + 1 })],
            ['the same seq naming another manifest key', framed({ ...key, current: { ...current, key: `${current.key}-other` } as CommitKey['current'] })],
            ['absent', { ...read, bytes: null }],
            ['damaged bytes', { ...read, bytes: bytesOfText('damaged') }],
            ['no current manifest', framed({ ...key, current: null })],
            ['a feature this version does not know', framed({ ...key, req: ['x-future-feature'] } as CommitKey)],
        ]
    }

    test('authoritativeOf classifies every read as checkAuthoritativeBase does', async () => {
        const page = await openPage()
        const all = await reads(page)
        const base = page.hold.baseOfRead(all[0][1])
        if (base.kind !== 'ok') {
            throw new Error('the page\'s commit key does not read')
        }
        const kinds = new Set<string>()
        for (const [name, read] of all) {
            const expected = page.hold.checkAuthoritativeBase(base.base, read)
            expect(authoritativeOf(base.base, read), name).toEqual(expected)
            kinds.add(expected.kind)
        }
        expect([...kinds].sort()).toEqual(['base-moved', 'base-unreadable', 'ok'])
    })

    test('decisionBaseOf reads the same base as baseOfRead and refuses what it refuses', async () => {
        const page = await openPage()
        for (const [name, read] of await reads(page)) {
            const expected = page.hold.baseOfRead(read)
            if (expected.kind === 'ok') {
                expect(decisionBaseOf(read), name).toEqual(expected.base)
            } else {
                let stop: PullStop | null = null
                try {
                    decisionBaseOf(read)
                } catch (error) {
                    stop = stopFromError(error)
                }
                expect(stop?.code, name).toBe(expected.kind === 'too-new' ? 'newer' : 'store-damaged')
            }
        }
    })
})
