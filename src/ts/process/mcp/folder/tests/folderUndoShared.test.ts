// @vitest-environment node
/**
 * The folder undo journal shared by several pages over the real Node server (`server/node/server.cjs`, one child
 * process): conditional index writes, the foreign-entry grace and the server clock. Each page is its own module graph over
 * its own HTTP store; every call a page makes runs in that page's async context, which is how the one `appStore` stub
 * finds the page's store. The pages share the server's `save/` directory and one desktop-wire folder; the rows that
 * switch an assistant's workspace on instead run a Node page over its folder on the server. Clock rows fake only
 * `Date`, and every token is signed on the real clock (`realClockAuth`).
 */
import { createHash } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { AsyncLocalStorage } from 'node:async_hooks'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { realClockAuth } from 'src/ts/storage/tests/realClockAuth'
import { blobKeyOf, decodeIndex, encodeIndex, FOLDER_UNDO_BLOB_PREFIX, FOLDER_UNDO_INDEX_KEY, idTime, newEntryId, selectCaps, type FolderUndoEntry, type FolderUndoIndex } from '../folderUndoPlan'
import { FolderWriteFake } from './folderWriteFake'
import { installFolderWire, type FolderWire } from './folderWire'

// The server fixture needs the Node environment (a real network stack and `import.meta.url` of a file), while the consent
// and platform modules read `window` and `document`: a happy-dom window is installed as those globals before they load.
const als = await vi.hoisted(async () => {
    const { Window } = await import('happy-dom')
    const { AsyncLocalStorage: Local } = await import('node:async_hooks')
    const browser = new Window({ url: 'http://localhost:3000/' })
    for (const [name, value] of Object.entries({ window: browser, document: browser.document, localStorage: browser.localStorage, location: browser.location })) {
        Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    }
    return new Local<unknown>()
})

vi.mock('src/lang', () => ({ language: {} }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(), waitAlert: vi.fn(async () => { }) }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => {
        const store = (als as AsyncLocalStorage<ByteStore>).getStore()
        if (store === undefined) {
            throw new Error('no page is running')
        }
        return store
    },
}))

const CANON = '/work/proj'
const enc = (text: string) => new TextEncoder().encode(text)
const MIN = 60_000
const HOUR = 60 * MIN
const INDEX = FOLDER_UNDO_INDEX_KEY

function sha(text: string): string {
    return createHash('sha256').update(text).digest('hex')
}

let fixture: NodeServerFixture
let fw: FolderWire
let fake: FolderWriteFake

type Gate = { arrived: Promise<void>, release(): void }

function newGate(): { gate: Promise<void>, open: () => void, arrived: Promise<void>, signal: () => void } {
    let open = () => { }
    let signal = () => { }
    const gate = new Promise<void>((resolve) => { open = resolve })
    const arrived = new Promise<void>((resolve) => { signal = resolve })
    return { gate, open, arrived, signal }
}

type Page = {
    store: ByteStore
    undo: typeof import('../folderUndo')
    consent: typeof import('../folderConsent')
    nodeStorage: typeof import('src/ts/storage/nodeStorage')
    /** Runs `fn` as this page: its journal calls reach this page's store. */
    run<T>(fn: () => Promise<T>): Promise<T>
    /** Arms a one-shot hold on the next write of `key` by this page's store (the next one whose bytes `when` accepts, when given). */
    holdStore(key: string, when?: (bytes: Uint8Array) => boolean): Gate
    /** The next `count` writes of `key` by this page's store each meet another writer first (a raw write that moves the key's version). */
    conflictWrites(key: string, count: number): void
    /** The caps read, as the first journal action of a page triggers it; true when the server answered. */
    prime(): Promise<boolean>
    /** The server clock offset this page measured, in ms (server time minus this page's time). */
    offset(): Promise<number>
}

async function newPage(): Promise<Page> {
    vi.resetModules()
    const auth = realClockAuth(fixture)
    // The store comes from this page's own module graph, so its conflict error is the class the page's journal tests for.
    const { createNodeHttpStore } = await import('src/ts/storage/store/nodeHttpStore')
    const store = createNodeHttpStore({ baseUrl: fixture.baseUrl, authHeader: auth })
    const other = createNodeHttpStore({ baseUrl: fixture.baseUrl, authHeader: auth })
    const holds = new Map<string, ReturnType<typeof newGate> & { when?: (bytes: Uint8Array) => boolean }>()
    const conflicts = new Map<string, number>()
    const write = store.write.bind(store)
    store.write = async (key, bytes, condition) => {
        const held = holds.get(key)
        if (held !== undefined && (held.when === undefined || held.when(bytes))) {
            holds.delete(key)
            held.signal()
            await held.gate
        }
        const left = conflicts.get(key) ?? 0
        if (left > 0) {
            conflicts.set(key, left - 1)
            const { bytes: current } = await other.read(key)
            await other.write(key, current ?? encodeIndex([]), 'unconditional')
        }
        return await write(key, bytes, condition)
    }
    // The platform module decides `isTauri` when it loads, so the desktop wire is hidden while the graph imports.
    const target = globalThis.window as object
    const hidden = Object.getOwnPropertyNames(target).filter((name) => name.startsWith('__TAURI'))
        .map((name) => [name, Object.getOwnPropertyDescriptor(target, name) as PropertyDescriptor] as const)
    for (const [name] of hidden) {
        Reflect.deleteProperty(target, name)
    }
    let nodeStorage: typeof import('src/ts/storage/nodeStorage')
    let undo: typeof import('../folderUndo')
    let consent: typeof import('../folderConsent')
    try {
        nodeStorage = await import('src/ts/storage/nodeStorage')
        // A base without the caps source (before this feature) has no setter: the row then runs on its own clock, and the rows still reach their defect assertions.
        if (typeof nodeStorage.setNodeCapsSourceForTests === 'function') {
            nodeStorage.setNodeCapsSourceForTests({ url: `${fixture.baseUrl}/api/caps`, authHeader: auth })
        }
        const { setPageStorageMode } = await import('src/ts/storage/pageStorageMode')
        setPageStorageMode({ kind: 'store2' })
        undo = await import('../folderUndo')
        consent = await import('../folderConsent')
    } finally {
        for (const [name, descriptor] of hidden) {
            Object.defineProperty(target, name, descriptor)
        }
    }
    const run = <T>(fn: () => Promise<T>): Promise<T> => (als as AsyncLocalStorage<ByteStore>).run(store, fn)
    return {
        store, undo, consent, nodeStorage, run,
        holdStore(key, when) {
            const hold = { ...newGate(), when }
            holds.set(key, hold)
            return { arrived: hold.arrived, release: hold.open }
        },
        conflictWrites(key, count) {
            conflicts.set(key, count)
        },
        async prime() {
            return typeof nodeStorage.nodeCaps === 'function' ? (await nodeStorage.nodeCaps()).ok : true
        },
        async offset() {
            return typeof nodeStorage.nodeCaps === 'function' ? (await nodeStorage.nodeCaps()).serverClockOffset : Number.NaN
        },
    }
}

/** Holds the next `folder_write` on the wire before it reaches the fake. */
function holdWire(): Gate {
    const hold = newGate()
    const inner = fw.reply
    fw.reply = (cmd, args, options) => {
        if (cmd !== 'folder_write') {
            return inner(cmd, args, options)
        }
        fw.reply = inner
        hold.signal()
        return hold.gate.then(() => inner(cmd, args, options))
    }
    return { arrived: hold.arrived, release: hold.open }
}

function replaceInput(rel: string, from: string, to: string, run = 'r1') {
    return {
        ws: 'ws1', conv: 'c1', run, canon: CANON, undo: 'keep' as const, signal: new AbortController().signal,
        op: { op: 'replace' as const, rel, bytes: enc(to), preHash: sha(from), preImage: enc(from) },
    }
}

async function indexOf(store: ByteStore): Promise<FolderUndoIndex> {
    const { bytes } = await store.read(INDEX)
    if (bytes === null) {
        return { v: 1, entries: [] }
    }
    const decoded = decodeIndex(bytes)
    if (decoded.kind !== 'ok') {
        throw new Error('the index is unreadable')
    }
    return decoded.index
}

function entryOn(index: FolderUndoIndex, rel: string): FolderUndoEntry | undefined {
    return index.entries.find((entry) => entry.rel === rel && entry.op !== 'mark' && entry.run?.startsWith('u-') !== true)
}

async function blobPresent(store: ByteStore, entry: FolderUndoEntry | undefined): Promise<boolean> {
    return entry !== undefined && entry.preKey !== null && (await store.read(entry.preKey)).bytes !== null
}

/** Rewrites only the `at` of one entry, with a conditional write. */
async function plantAt(store: ByteStore, id: string, at: number): Promise<void> {
    const { bytes, version } = await store.read(INDEX)
    const decoded = decodeIndex(bytes as Uint8Array)
    if (decoded.kind !== 'ok' || version === null) {
        throw new Error('cannot plant')
    }
    await store.write(INDEX, encodeIndex(decoded.index.entries.map((entry) => entry.id === id ? { ...entry, at } : entry)), { ifVersion: version })
}

/** The server's clock (R5), read with a real-clock token. */
async function serverNow(): Promise<number> {
    const response = await fetch(`${fixture.baseUrl}/api/caps`, { headers: { 'risu-auth': await realClockAuth(fixture)() } })
    return ((await response.json()) as { now: number }).now
}

/** An orphan undo copy whose id says it is `age` old on the server's clock. */
async function plantOrphan(store: ByteStore, age: number): Promise<string> {
    const key = blobKeyOf(newEntryId(await serverNow() - age, 'ab'.repeat(8)))
    await store.write(key, enc('orphan'), 'unconditional')
    return key
}

/** Proves a page measured its offset inside the phase its row sets up: the offset is the skew's opposite, within the measurement error. */
function expectOffset(measured: number, expected: number): void {
    if (Number.isNaN(measured)) {
        return
    }
    expect(Math.abs(measured - expected)).toBeLessThan(10_000)
}

function skewClock(ms: number): void {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(vi.getRealSystemTime() + ms)
}

beforeAll(async () => {
    fixture = await startNodeServer()
}, 60_000)

afterAll(async () => {
    await fixture?.stop()
})

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    fw = installFolderWire('linux')
    fake = new FolderWriteFake(CANON)
    fake.attach(fw)
    const inner = fw.reply
    fw.reply = (cmd, args, options) => {
        if (cmd === 'folder_writes_outstanding') {
            return { outstanding: 0 }
        }
        if (cmd === 'folder_check_root') {
            return { ok: true }
        }
        return inner(cmd, args, options)
    }
})

afterEach(async () => {
    vi.useRealTimers()
    fw.uninstall()
    vi.restoreAllMocks()
    await fixture.clearKeys()
})

const LONG = 180_000

describe('W2-T7 conditional index writes', () => {
    test('an append whose index write is held keeps the entry another page appended meanwhile', async () => {
        fake.file('a.md', 'old').file('b.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        const hold = pageA.holdStore(INDEX)
        const writeA = pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await hold.arrived
        expect(await pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'rB')))).toMatchObject({ ok: true })
        hold.release()
        expect(await writeA).toMatchObject({ ok: true })
        const index = await indexOf(pageA.store)
        expect(index.entries.map((entry) => entry.rel).sort()).toEqual(['a.md', 'b.md'])
        expect(await blobPresent(pageA.store, entryOn(index, 'a.md'))).toBe(true)
        expect(await blobPresent(pageA.store, entryOn(index, 'b.md'))).toBe(true)
    }, LONG)

    test('the done mark whose index write is held keeps the entry another page appended meanwhile', async () => {
        fake.file('a.md', 'old').file('b.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        const wire = holdWire()
        const writeA = pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await wire.arrived
        const hold = pageA.holdStore(INDEX)
        wire.release()
        await hold.arrived
        expect(await pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'rB')))).toMatchObject({ ok: true })
        hold.release()
        expect(await writeA).toMatchObject({ ok: true, settled: true })
        const index = await indexOf(pageA.store)
        expect(index.entries.map((entry) => entry.rel).sort()).toEqual(['a.md', 'b.md'])
        expect(entryOn(index, 'a.md')?.state).toBe('done')
        expect(await blobPresent(pageA.store, entryOn(index, 'b.md'))).toBe(true)
    }, LONG)

    test('a link that meets a conflict re-runs from its read, up to five attempts and then fails with no index entry', async () => {
        fake.file('a.md', 'old')
        const fourth = await newPage()
        fourth.conflictWrites(INDEX, 3)
        expect(await fourth.run(() => fourth.undo.journaledWrite(replaceInput('a.md', 'old', 'new')))).toMatchObject({ ok: true })
        expect(entryOn(await indexOf(fourth.store), 'a.md')).toBeDefined()

        fake.file('c.md', 'old')
        const sixth = await newPage()
        sixth.conflictWrites(INDEX, 6)
        const failed = await sixth.run(() => sixth.undo.journaledWrite(replaceInput('c.md', 'old', 'new')))
        expect(failed).toMatchObject({ ok: false, kind: 'copy-failed' })
        expect(entryOn(await indexOf(sixth.store), 'c.md')).toBeUndefined()
        expect(fake.dump().files['c.md'].text).toBe('old')
    }, LONG)
})

describe('W2-T8 the foreign-entry grace', () => {
    test('row 1: another page resolving does not remove the entry of a write still in flight', async () => {
        fake.file('a.md', 'old').file('b.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        expect((await pageB.run(() => pageB.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        const wire = holdWire()
        const writeA = pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await wire.arrived
        expect(await pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'rB')))).toMatchObject({ ok: true })
        const mid = await indexOf(pageB.store)
        expect(entryOn(mid, 'a.md')?.state).toBe('pending')
        expect(await blobPresent(pageB.store, entryOn(mid, 'a.md'))).toBe(true)
        wire.release()
        expect(await writeA).toMatchObject({ ok: true, settled: true })
        const done = await indexOf(pageB.store)
        expect(entryOn(done, 'a.md')?.state).toBe('done')
        expect(await blobPresent(pageB.store, entryOn(done, 'a.md'))).toBe(true)
    }, LONG)

    test('row 2: an entry aged past ten minutes is resolved as its pre state', async () => {
        fake.file('a.md', 'old').file('b.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        expect((await pageB.run(() => pageB.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        const wire = holdWire()
        void pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await wire.arrived
        const aged = entryOn(await indexOf(pageB.store), 'a.md') as FolderUndoEntry
        await plantAt(pageB.store, aged.id, await serverNow() - 11 * MIN)
        expect(await pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'rB')))).toMatchObject({ ok: true })
        const index = await indexOf(pageB.store)
        expect(entryOn(index, 'a.md')).toBeUndefined()
        expect((await pageB.store.read(aged.preKey as string)).bytes).toBeNull()
    }, LONG)
})

describe('W2-T21 the server clock', () => {
    test('(a) a resolver 15 minutes fast skips the live entry of another page and resolves an aged one', async () => {
        fake.file('a.md', 'old').file('b.md', 'old').file('c.md', 'old')
        const pageA = await newPage()
        const pageC = await newPage()
        expect(await pageA.prime()).toBe(true)
        expectOffset(await pageA.offset(), 0)
        const wireA = holdWire()
        const writeA = pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await wireA.arrived
        const wireC = holdWire()
        void pageC.run(() => pageC.undo.journaledWrite(replaceInput('c.md', 'old', 'new', 'rC')))
        await wireC.arrived
        const aged = entryOn(await indexOf(pageA.store), 'c.md') as FolderUndoEntry
        await plantAt(pageA.store, aged.id, await serverNow() - 11 * MIN)

        skewClock(15 * MIN)
        const pageB = await newPage()
        expect(await pageB.prime()).toBe(true)
        expectOffset(await pageB.offset(), -15 * MIN)
        expect((await pageB.store.read(INDEX)).bytes).not.toBeNull()
        expect((await pageB.run(() => pageB.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        expect(await pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'rB')))).toMatchObject({ ok: true })
        const mid = await indexOf(pageB.store)
        expect(entryOn(mid, 'c.md')).toBeUndefined()
        expect(entryOn(mid, 'a.md')?.state).toBe('pending')
        expect(await blobPresent(pageB.store, entryOn(mid, 'a.md'))).toBe(true)
        vi.useRealTimers()
        wireA.release()
        expect(await writeA).toMatchObject({ ok: true, settled: true })
        const done = await indexOf(pageA.store)
        expect(entryOn(done, 'a.md')?.state).toBe('done')
        expect(await blobPresent(pageA.store, entryOn(done, 'a.md'))).toBe(true)
    }, LONG)

    test('(b) a writer 15 minutes slow stamps every entry, id and mark with server time', async () => {
        fake.file('a.md', 'old').file('a2.md', 'old')
        const before = await serverNow()
        skewClock(-15 * MIN)
        const pageA = await newPage()
        expect(await pageA.prime()).toBe(true)
        expectOffset(await pageA.offset(), 15 * MIN)
        expect((await pageA.store.read(INDEX)).version).not.toBeNull()
        expect((await pageA.run(() => pageA.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        await pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'r1')))
        await pageA.run(() => pageA.undo.journaledWrite(replaceInput('a2.md', 'old', 'new', 'r1')))
        fake.file('a2.md', 'old')
        const pre = await pageA.run(() => pageA.undo.precheckFolderUndo('ws1', CANON, { kind: 'reply', run: 'r1' }))
        expect(pre.kind === 'choose' || pre.kind === 'done').toBe(true)
        if (pre.kind === 'choose') {
            await pageA.run(() => pageA.undo.executeFolderUndo(pre.ticket, 'restore-anyway'))
        }
        const after = await serverNow()
        const entries = (await indexOf(pageA.store)).entries
        expect(entries.some((entry) => entry.op === 'mark')).toBe(true)
        expect(entries.some((entry) => entry.run?.startsWith('u-') === true && entry.op !== 'mark')).toBe(true)
        expect(entries).toHaveLength(4)
        for (const entry of entries) {
            expect(entry.at).toBeGreaterThanOrEqual(before - 2_000)
            expect(entry.at).toBeLessThanOrEqual(after + 2_000)
            const time = idTime(entry.id) as number
            expect(time).toBeGreaterThanOrEqual(before - 2_000)
            expect(time).toBeLessThanOrEqual(after + 2_000)
        }
    }, LONG)

    test('(c) a sweeper 2 hours fast deletes the old orphan and keeps the fresh blob of a write in progress', async () => {
        fake.file('a.md', 'old')
        const pageA = await newPage()
        expect(await pageA.prime()).toBe(true)
        expectOffset(await pageA.offset(), 0)
        const hold = pageA.holdStore(INDEX)
        const writeA = pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await hold.arrived
        const orphan = await plantOrphan(pageA.store, 3 * HOUR)

        skewClock(2 * HOUR)
        const pageB = await newPage()
        expect(await pageB.prime()).toBe(true)
        expectOffset(await pageB.offset(), -2 * HOUR)
        expect((await pageB.store.read(INDEX)).version).not.toBeNull()
        await pageB.run(() => pageB.undo.folderJournalAtBoot())
        expect((await pageB.store.read(orphan)).bytes).toBeNull()
        vi.useRealTimers()
        hold.release()
        expect(await writeA).toMatchObject({ ok: true })
        const entry = entryOn(await indexOf(pageA.store), 'a.md')
        expect(entry).toBeDefined()
        expect(await blobPresent(pageA.store, entry)).toBe(true)
    }, LONG)

    test('(d) a writer 2 hours slow names its blob in server time, so a sweep at the real time keeps it', async () => {
        fake.file('a.md', 'old')
        skewClock(-2 * HOUR)
        const pageA = await newPage()
        expect(await pageA.prime()).toBe(true)
        expectOffset(await pageA.offset(), 2 * HOUR)
        expect((await pageA.store.read(INDEX)).version).not.toBeNull()
        const hold = pageA.holdStore(INDEX)
        const writeA = pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await hold.arrived
        const orphan = await plantOrphan(pageA.store, 3 * HOUR)
        vi.useRealTimers()

        const pageB = await newPage()
        expect(await pageB.prime()).toBe(true)
        expectOffset(await pageB.offset(), 0)
        await pageB.run(() => pageB.undo.folderJournalAtBoot())
        expect((await pageB.store.read(orphan)).bytes).toBeNull()
        hold.release()
        expect(await writeA).toMatchObject({ ok: true })
        expect(await blobPresent(pageA.store, entryOn(await indexOf(pageA.store), 'a.md'))).toBe(true)
    }, LONG)

    test('W2-T22 the pending entry of another page survives the caps link and the boot trim', async () => {
        fake.file('a.md', 'old').file('b.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        const wire = holdWire()
        const writeA = pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await wire.arrived
        expect(await pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'rB')))).toMatchObject({ ok: true })
        await pageB.run(() => pageB.undo.folderJournalAtBoot())
        const mid = await indexOf(pageB.store)
        expect(entryOn(mid, 'a.md')?.state).toBe('pending')
        expect(await blobPresent(pageB.store, entryOn(mid, 'a.md'))).toBe(true)
        wire.release()
        await writeA
    }, LONG)
})

/** Another page appends one entry (of workspace `ws`) to the shared journal. */
async function otherAppends(page: Page, rel: string, ws = 'ws1'): Promise<void> {
    fake.file(rel, 'old')
    expect(await page.run(() => page.undo.journaledWrite({ ...replaceInput(rel, 'old', 'new', 'rB'), ws }))).toMatchObject({ ok: true })
}

const relsOf = (index: FolderUndoIndex): string[] => index.entries.map((entry) => entry.rel).sort()

describe('W2-T7 every index writer keeps what another page appended meanwhile', () => {
    test('the remove link of an aborted write', async () => {
        fake.file('a.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        const first = pageA.holdStore(INDEX)
        const controller = new AbortController()
        const writeA = pageA.run(() => pageA.undo.journaledWrite({ ...replaceInput('a.md', 'old', 'new', 'rA'), signal: controller.signal }))
        await first.arrived
        controller.abort()
        const second = pageA.holdStore(INDEX)
        first.release()
        await second.arrived
        await otherAppends(pageB, 'b.md')
        second.release()
        expect(await writeA).toMatchObject({ ok: false, kind: 'stopped' })
        const index = await indexOf(pageA.store)
        expect(relsOf(index)).toEqual(['b.md'])
        expect(await blobPresent(pageA.store, entryOn(index, 'b.md'))).toBe(true)
    }, LONG)

    test('the caps link', async () => {
        fake.file('a.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        const now = await serverNow()
        const seeded: FolderUndoEntry[] = Array.from({ length: 52 }, (_, n) => ({
            id: newEntryId(now - (100 - n) * 1000, n.toString(16).padStart(16, '0')), at: now - (100 - n) * 1000, state: 'done', run: 'rS', conv: 'c1', ws: 'wsS',
            rootKey: 'rk-seed', op: 'replace', rel: `s${n}.md`, preKey: null, preHash: sha('old'), postHash: sha('new'), mode: null, tmp: null, size: 0,
        }))
        await pageA.store.write(INDEX, encodeIndex(seeded), 'unconditional')
        const first = pageA.holdStore(INDEX)
        const writeA = pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await first.arrived
        const second = pageA.holdStore(INDEX)
        first.release()
        await second.arrived
        await otherAppends(pageB, 'b.md', 'wsB')
        second.release()
        expect(await writeA).toMatchObject({ ok: true })
        const index = await indexOf(pageA.store)
        expect(relsOf(index)).toContain('a.md')
        expect(relsOf(index)).toContain('b.md')
        expect(index.entries.filter((entry) => entry.ws === 'wsS').length).toBeLessThanOrEqual(50)
        expect(await blobPresent(pageA.store, entryOn(index, 'b.md'))).toBe(true)
    }, LONG)

    test('the resolve link of another page on an aged entry', async () => {
        fake.file('a.md', 'old').file('b.md', 'old').file('c.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        const pageC = await newPage()
        expect((await pageB.run(() => pageB.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        const wire = holdWire()
        const writeA = pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await wire.arrived
        const aged = entryOn(await indexOf(pageB.store), 'a.md') as FolderUndoEntry
        await plantAt(pageB.store, aged.id, await serverNow() - 11 * MIN)
        const hold = pageB.holdStore(INDEX)
        const writeB = pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'rB')))
        await hold.arrived
        await otherAppends(pageC, 'c.md')
        hold.release()
        expect(await writeB).toMatchObject({ ok: true })
        const index = await indexOf(pageB.store)
        expect(entryOn(index, 'a.md')).toBeUndefined()
        expect(entryOn(index, 'c.md')).toBeDefined()
        expect(await blobPresent(pageB.store, entryOn(index, 'c.md'))).toBe(true)
        wire.release()
        await writeA
    }, LONG)

    test('the mark link of an undo', async () => {
        fake.file('a.md', 'old').file('a2.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        expect((await pageA.run(() => pageA.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        await pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'r1')))
        await pageA.run(() => pageA.undo.journaledWrite(replaceInput('a2.md', 'old', 'new', 'r1')))
        fake.file('a2.md', 'old')
        const pre = await pageA.run(() => pageA.undo.precheckFolderUndo('ws1', CANON, { kind: 'reply', run: 'r1' }))
        expect(pre.kind).toBe('choose')
        if (pre.kind !== 'choose') {
            return
        }
        const hold = pageA.holdStore(INDEX, (bytes) => {
            const decoded = decodeIndex(bytes)
            return decoded.kind === 'ok' && decoded.index.entries.some((entry) => entry.op === 'mark')
        })
        const executing = pageA.run(() => pageA.undo.executeFolderUndo(pre.ticket, 'restore-anyway'))
        await hold.arrived
        await otherAppends(pageB, 'b.md')
        hold.release()
        await executing
        const index = await indexOf(pageA.store)
        expect(index.entries.some((entry) => entry.op === 'mark')).toBe(true)
        expect(entryOn(index, 'b.md')).toBeDefined()
    }, LONG)

    test('the owner removal of a workspace', async () => {
        fake.file('a.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        await pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        const hold = pageA.holdStore(INDEX)
        const removing = pageA.run(() => pageA.undo.removeWorkspaceFolderUndo('ws1'))
        await hold.arrived
        await otherAppends(pageB, 'b.md', 'ws2')
        hold.release()
        await removing
        const index = await indexOf(pageA.store)
        expect(relsOf(index)).toEqual(['b.md'])
        expect(await blobPresent(pageA.store, entryOn(index, 'b.md'))).toBe(true)
    }, LONG)

    test('the boot trim', async () => {
        fake.file('a.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        const pageC = await newPage()
        await pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        const old = entryOn(await indexOf(pageA.store), 'a.md') as FolderUndoEntry
        await plantAt(pageA.store, old.id, await serverNow() - 31 * 24 * HOUR)
        const hold = pageB.holdStore(INDEX)
        const booting = pageB.run(() => pageB.undo.folderJournalAtBoot())
        await hold.arrived
        await otherAppends(pageC, 'c.md')
        hold.release()
        await booting
        const index = await indexOf(pageB.store)
        expect(relsOf(index)).toEqual(['c.md'])
        expect(await blobPresent(pageB.store, entryOn(index, 'c.md'))).toBe(true)
        expect((await pageB.store.read(old.preKey as string)).bytes).toBeNull()
    }, LONG)
})

describe('W2-T8 the grace does not mark the root resolved', () => {
    test('a pass that skipped a live foreign entry leaves the root to the next pass, which resolves the entry once it has aged', async () => {
        fake.file('a.md', 'old').file('b.md', 'old').file('c.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        expect((await pageB.run(() => pageB.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        const wire = holdWire()
        void pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await wire.arrived
        await pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'rB')))
        const live = entryOn(await indexOf(pageB.store), 'a.md') as FolderUndoEntry | undefined
        expect(live?.state).toBe('pending')
        await plantAt(pageB.store, (live as FolderUndoEntry).id, await serverNow() - 11 * MIN)
        await pageB.run(() => pageB.undo.journaledWrite(replaceInput('c.md', 'old', 'new', 'rB')))
        expect(entryOn(await indexOf(pageB.store), 'a.md')).toBeUndefined()
        wire.release()
    }, LONG)
})

describe('W2-T21 the boot trim reads the server clock', () => {
    test('a trimmer 2 hours fast keeps an entry a little younger than the limit and trims one a little older', async () => {
        fake.file('a.md', 'old').file('a2.md', 'old')
        const pageA = await newPage()
        await pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await pageA.run(() => pageA.undo.journaledWrite(replaceInput('a2.md', 'old', 'new', 'rA')))
        const index = await indexOf(pageA.store)
        const young = entryOn(index, 'a.md') as FolderUndoEntry
        const older = entryOn(index, 'a2.md') as FolderUndoEntry
        const server = await serverNow()
        await plantAt(pageA.store, young.id, server - 30 * 24 * HOUR + HOUR)
        await plantAt(pageA.store, older.id, server - 30 * 24 * HOUR - HOUR)
        skewClock(2 * HOUR)
        const pageB = await newPage()
        expect(await pageB.prime()).toBe(true)
        expectOffset(await pageB.offset(), -2 * HOUR)
        await pageB.run(() => pageB.undo.folderJournalAtBoot())
        vi.useRealTimers()
        const after = await indexOf(pageB.store)
        expect(entryOn(after, 'a2.md')).toBeUndefined()
        expect(entryOn(after, 'a.md')).toBeDefined()
    }, LONG)
})

describe('W2-T22 the caps selection', () => {
    const entry = (n: number, state: 'pending' | 'done'): FolderUndoEntry => ({
        id: `id-${String(n).padStart(3, '0')}`, at: n, state, run: 'r', conv: null, ws: 'w', rootKey: 'rk', op: 'replace', rel: `f${n}`, preKey: null,
        preHash: 'x', postHash: 'y', mode: null, tmp: null, size: 0,
    })

    test('(RR) a pending entry is never evicted, even the oldest, when done entries are over the limit', () => {
        const entries = [entry(0, 'pending'), ...Array.from({ length: 51 }, (_, n) => entry(n + 1, 'done'))]
        const gone = selectCaps({ v: 1, entries }, new Set())
        expect(gone).toEqual(['id-001'])
    })

    test('(RR) pending entries are not counted against the entry cap', () => {
        const entries = [...Array.from({ length: 50 }, (_, n) => entry(n, 'done')), ...Array.from({ length: 5 }, (_, n) => entry(100 + n, 'pending'))]
        expect(selectCaps({ v: 1, entries }, new Set())).toEqual([])
    })
})

describe('W2-T7 and W2-T8 the two bounds', () => {
    test('the retry bound is five: four conflicts still succeed, five fail the link', async () => {
        fake.file('a.md', 'old').file('c.md', 'old')
        const fifth = await newPage()
        fifth.conflictWrites(INDEX, 4)
        expect(await fifth.run(() => fifth.undo.journaledWrite(replaceInput('a.md', 'old', 'new')))).toMatchObject({ ok: true })
        const sixth = await newPage()
        sixth.conflictWrites(INDEX, 5)
        expect(await sixth.run(() => sixth.undo.journaledWrite(replaceInput('c.md', 'old', 'new')))).toMatchObject({ ok: false, kind: 'copy-failed' })
    }, LONG)

    test('the grace is ten minutes: a foreign entry nine minutes old is left alone', async () => {
        fake.file('a.md', 'old').file('b.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        expect((await pageB.run(() => pageB.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        const wire = holdWire()
        const writeA = pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'rA')))
        await wire.arrived
        const live = entryOn(await indexOf(pageB.store), 'a.md') as FolderUndoEntry
        await plantAt(pageB.store, live.id, await serverNow() - 9 * MIN)
        await pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'rB')))
        const mid = await indexOf(pageB.store)
        expect(entryOn(mid, 'a.md')?.state).toBe('pending')
        expect(await blobPresent(pageB.store, entryOn(mid, 'a.md'))).toBe(true)
        wire.release()
        expect(await writeA).toMatchObject({ ok: true })
    }, LONG)
})

describe('W2-T10 an undo of a Node write over the real server', () => {
    const ID = 'cccccccc-3333-4333-8333-33333333333c'
    const SCOPE = `assistant:${ID}`
    const NODE_CANON = `node-workspace:${ID}`
    const TMP = '.rt-0123456789abcdef.tmp'

    async function switchOf(on: boolean): Promise<number> {
        const response = await fetch(`${fixture.baseUrl}/api/workspace/${ID}/switch`, {
            method: 'PUT', headers: { 'content-type': 'application/json', 'risu-auth': await realClockAuth(fixture)() }, body: JSON.stringify({ on }),
        })
        return response.status
    }

    test('the undo restores the pre-image in the server folder; with the switch off it is refused and writes nothing', async () => {
        const target = globalThis.window as unknown as Record<string, unknown>
        const os = target.__TAURI_OS_PLUGIN_INTERNALS__
        delete target.__TAURI_OS_PLUGIN_INTERNALS__
        ;(globalThis as { __NODE__?: boolean }).__NODE__ = true
        try {
            expect(await switchOf(true)).toBe(200)
            const page = await newPage()
            const node = await import('../folderBackendNode')
            node.setNodeFolderSourceForTests({ origin: fixture.baseUrl, authHeader: realClockAuth(fixture) })
            const backend = node.createNodeFolderBackend()
            expect(await backend.write(NODE_CANON, 'a.md', enc('old'), 'absent', TMP)).toMatchObject({ ok: true })

            const written = await page.run(() => page.undo.journaledWrite({
                ws: SCOPE, conv: 'c1', run: 'r1', canon: NODE_CANON, undo: 'keep', signal: new AbortController().signal,
                op: { op: 'replace', rel: 'a.md', bytes: enc('new'), preHash: sha('old'), preImage: enc('old') },
            }))
            expect(written).toMatchObject({ ok: true, settled: true })
            expect(await backend.hash(NODE_CANON, 'a.md')).toMatchObject({ ok: true, hash: sha('new') })
            expect(entryOn(await indexOf(page.store), 'a.md')?.ws).toBe(SCOPE)

            // The switch goes off: the undo is refused as not consented, and the folder keeps what the model wrote.
            expect(await switchOf(false)).toBe(200)
            expect(await page.run(() => page.undo.precheckFolderUndo(SCOPE, NODE_CANON, { kind: 'reply', run: 'r1' }))).toEqual({ kind: 'refused', reason: 'not-consented' })
            expect(await switchOf(true)).toBe(200)
            expect(await backend.hash(NODE_CANON, 'a.md')).toMatchObject({ ok: true, hash: sha('new') })

            const undone = await page.run(() => page.undo.precheckFolderUndo(SCOPE, NODE_CANON, { kind: 'reply', run: 'r1' }))
            expect(undone).toMatchObject({ kind: 'done', result: { restored: 1, stop: null } })
            expect(await backend.hash(NODE_CANON, 'a.md')).toMatchObject({ ok: true, hash: sha('old') })
        } finally {
            restoreNodeGlobals(target, os)
        }
    }, LONG)

    function restoreNodeGlobals(target: Record<string, unknown>, os: unknown): void {
        delete (globalThis as { __NODE__?: boolean }).__NODE__
        if (os !== undefined) {
            target.__TAURI_OS_PLUGIN_INTERNALS__ = os
        }
    }
})

describe('W2-T7 only a version conflict is retried', () => {
    test('an index write that fails for another reason is attempted once and the failure surfaces, leaving no entry and no copy', async () => {
        fake.file('a.md', 'old')
        const page = await newPage()
        const write = page.store.write.bind(page.store)
        let indexAttempts = 0
        page.store.write = async (key, bytes, condition) => {
            if (key === INDEX) {
                indexAttempts++
                throw new Error('the disk is full')
            }
            return await write(key, bytes, condition)
        }
        const result = await page.run(() => page.undo.journaledWrite(replaceInput('a.md', 'old', 'new')))
        expect(result).toMatchObject({ ok: false, kind: 'copy-failed' })
        expect(indexAttempts).toBe(1)
        expect(await indexOf(page.store)).toEqual({ v: 1, entries: [] })
        expect(await page.store.list(FOLDER_UNDO_BLOB_PREFIX)).toEqual([])
        expect(fake.dump().files['a.md'].text).toBe('old')
    }, LONG)
})

let plantedSerial = 0

/** A done replace entry of workspace `ws` as another writer left it in the index, without a copy unless `over` names one. */
function planted(ws: string, rel: string, at: number, over: { preKey?: string, size?: number } = {}): FolderUndoEntry {
    plantedSerial++
    const id = newEntryId(at, plantedSerial.toString(16).padStart(16, '0'))
    return {
        id, at, state: 'done', run: 'rS', conv: 'c1', ws, rootKey: 'rk-seed', op: 'replace', rel, preKey: null, preHash: sha('old'),
        postHash: sha('new'), mode: null, tmp: null, size: 0, ...over,
    }
}

/** Appends `entries` to the shared index with a conditional write. */
async function plantEntries(store: ByteStore, entries: FolderUndoEntry[]): Promise<void> {
    const { bytes, version } = await store.read(INDEX)
    const held = bytes === null ? [] : (await indexOf(store)).entries
    await store.write(INDEX, encodeIndex([...held, ...entries]), version === null ? 'unconditional' : { ifVersion: version })
}

/** A small stored copy for `entry`, which then names it. */
async function withCopy(store: ByteStore, entry: FolderUndoEntry): Promise<FolderUndoEntry> {
    const key = blobKeyOf(entry.id)
    await store.write(key, enc('seed'), 'unconditional')
    return { ...entry, preKey: key }
}

async function copyExists(store: ByteStore, key: string): Promise<boolean> {
    return (await store.read(key)).bytes !== null
}

const idsOfWorkspace = (index: FolderUndoIndex, ws: string): string[] => index.entries.filter((entry) => entry.ws === ws).map((entry) => entry.id)

describe('caps per workspace on the shared journal', () => {
    test('(RR) an assistant passing 50 changes loses its own oldest, and another assistant keeps its entry, copy and Undo', async () => {
        const Y = 'dddddddd-4444-4444-8444-44444444444d'
        const X = 'eeeeeeee-5555-4555-8555-55555555555e'
        const scope = (id: string) => `assistant:${id}`
        const canon = (id: string) => `node-workspace:${id}`
        const TMP = '.rt-0123456789abcdef.tmp'
        const target = globalThis.window as unknown as Record<string, unknown>
        const os = target.__TAURI_OS_PLUGIN_INTERNALS__
        delete target.__TAURI_OS_PLUGIN_INTERNALS__
        ;(globalThis as { __NODE__?: boolean }).__NODE__ = true
        try {
            for (const id of [Y, X]) {
                const switched = await fetch(`${fixture.baseUrl}/api/workspace/${id}/switch`, {
                    method: 'PUT', headers: { 'content-type': 'application/json', 'risu-auth': await realClockAuth(fixture)() }, body: JSON.stringify({ on: true }),
                })
                expect(switched.status).toBe(200)
            }
            const page = await newPage()
            const node = await import('../folderBackendNode')
            node.setNodeFolderSourceForTests({ origin: fixture.baseUrl, authHeader: realClockAuth(fixture) })
            const backend = node.createNodeFolderBackend()
            const replace = async (id: string, rel: string, run: string) => {
                expect(await backend.write(canon(id), rel, enc('old'), 'absent', TMP)).toMatchObject({ ok: true })
                expect(await page.run(() => page.undo.journaledWrite({
                    ws: scope(id), conv: 'c1', run, canon: canon(id), undo: 'keep', signal: new AbortController().signal,
                    op: { op: 'replace', rel, bytes: enc('new'), preHash: sha('old'), preImage: enc('old') },
                }))).toMatchObject({ ok: true, settled: true })
            }
            await replace(Y, 'y.md', 'ry')
            const now = await serverNow()
            const seeded = Array.from({ length: 50 }, (_, n) => planted(scope(X), `seed${n}.md`, now + n))
            seeded[0] = await withCopy(page.store, seeded[0])
            await plantEntries(page.store, seeded)
            await replace(X, 'x.md', 'rx')

            const index = await indexOf(page.store)
            const kept = entryOn(index, 'y.md')
            expect(kept?.ws).toBe(scope(Y))
            expect(await blobPresent(page.store, kept)).toBe(true)
            expect(idsOfWorkspace(index, scope(X))).toEqual([...seeded.slice(1).map((entry) => entry.id), entryOn(index, 'x.md')?.id])
            expect(await copyExists(page.store, seeded[0].preKey as string)).toBe(false)

            const undone = await page.run(() => page.undo.precheckFolderUndo(scope(Y), canon(Y), { kind: 'reply', run: 'ry' }))
            expect(undone).toMatchObject({ kind: 'done', result: { restored: 1, stop: null } })
            expect(await backend.hash(canon(Y), 'y.md')).toMatchObject({ ok: true, hash: sha('old') })
        } finally {
            delete (globalThis as { __NODE__?: boolean }).__NODE__
            if (os !== undefined) {
                target.__TAURI_OS_PLUGIN_INTERNALS__ = os
            }
        }
    }, LONG)

    test('(RR) a page load over two full workspaces leaves the index as it was', async () => {
        const page = await newPage()
        const now = await serverNow()
        const entries = ['wsX', 'wsY'].flatMap((ws) => Array.from({ length: 50 }, (_, n) => planted(ws, `${ws}-${n}.md`, now - 100_000 + n)))
        await page.store.write(INDEX, encodeIndex(entries), 'unconditional')
        const orphan = await plantOrphan(page.store, 3 * HOUR)
        const before = (await page.store.read(INDEX)).bytes
        await page.run(() => page.undo.folderJournalAtBoot())
        // The swept orphan shows the launch work ran.
        expect(await copyExists(page.store, orphan)).toBe(false)
        expect((await page.store.read(INDEX)).bytes).toEqual(before)
    }, LONG)

    test('(RR) the byte cap counts one workspace only', async () => {
        const page = await newPage()
        const now = await serverNow()
        const MIB = 1024 * 1024
        const y = await withCopy(page.store, planted('wsY', 'y.md', now - 3000, { size: 1024 }))
        const first = await withCopy(page.store, planted('wsX', 'x1.md', now - 2000, { size: 26 * MIB }))
        const second = await withCopy(page.store, planted('wsX', 'x2.md', now - 1000, { size: 26 * MIB }))
        await page.store.write(INDEX, encodeIndex([y, first, second]), 'unconditional')
        await page.run(() => page.undo.folderJournalAtBoot())
        expect((await indexOf(page.store)).entries.map((entry) => entry.id)).toEqual([y.id, second.id])
        expect(await copyExists(page.store, first.preKey as string)).toBe(false)
        expect(await copyExists(page.store, y.preKey as string)).toBe(true)
        expect(await copyExists(page.store, second.preKey as string)).toBe(true)
    }, LONG)

    test('(RR) a caps pass that meets the write of another page selects again over what that page added', async () => {
        fake.file('a.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        const now = await serverNow()
        const seeded = Array.from({ length: 50 }, (_, n) => planted('wsX', `seed${n}.md`, now - 100_000 + n))
        for (let n = 0; n < 4; n++) {
            seeded[n] = await withCopy(pageA.store, seeded[n])
        }
        await pageA.store.write(INDEX, encodeIndex(seeded), 'unconditional')
        const hold = pageA.holdStore(INDEX, (bytes) => {
            const decoded = decodeIndex(bytes)
            return decoded.kind === 'ok' && !decoded.index.entries.some((entry) => entry.id === seeded[0].id)
        })
        const writeA = pageA.run(() => pageA.undo.journaledWrite({ ...replaceInput('a.md', 'old', 'new', 'rA'), ws: 'wsX' }))
        await hold.arrived
        const added = [planted('wsX', 'b1.md', now), planted('wsX', 'b2.md', now + 1)]
        const other = planted('wsY', 'by.md', now + 2)
        await plantEntries(pageB.store, [...added, other])
        hold.release()
        expect(await writeA).toMatchObject({ ok: true })
        const index = await indexOf(pageA.store)
        const own = entryOn(index, 'a.md')?.id
        expect(idsOfWorkspace(index, 'wsX')).toEqual([...seeded.slice(3).map((entry) => entry.id), own, ...added.map((entry) => entry.id)])
        expect(idsOfWorkspace(index, 'wsY')).toEqual([other.id])
        for (let n = 0; n < 3; n++) {
            expect(await copyExists(pageA.store, seeded[n].preKey as string)).toBe(false)
        }
        expect(await copyExists(pageA.store, seeded[3].preKey as string)).toBe(true)
    }, LONG)

    test('an entry an open Undo choice names is not protected: the caps link removes it as the oldest of its full workspace', async () => {
        fake.file('a.md', 'old').file('b.md', 'old')
        const page = await newPage()
        expect((await page.run(() => page.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        expect(await page.run(() => page.undo.journaledWrite(replaceInput('a.md', 'old', 'new', 'r1')))).toMatchObject({ ok: true })
        fake.file('a.md', 'other')
        const pre = await page.run(() => page.undo.precheckFolderUndo('ws1', CANON, { kind: 'reply', run: 'r1' }))
        expect(pre.kind).toBe('choose')
        if (pre.kind !== 'choose') {
            return
        }
        const shown = entryOn(await indexOf(page.store), 'a.md') as FolderUndoEntry
        const now = await serverNow()
        const seeded = Array.from({ length: 49 }, (_, n) => planted('ws1', `seed${n}.md`, now + n))
        seeded[0] = await withCopy(page.store, seeded[0])
        await plantEntries(page.store, seeded)
        expect(await page.run(() => page.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'r2')))).toMatchObject({ ok: true })
        const index = await indexOf(page.store)
        expect(idsOfWorkspace(index, 'ws1')).toEqual([...seeded.map((entry) => entry.id), entryOn(index, 'b.md')?.id])
        expect(await blobPresent(page.store, shown)).toBe(false)
        expect(await copyExists(page.store, seeded[0].preKey as string)).toBe(true)
        await page.run(async () => page.undo.cancelFolderUndo(pre.ticket))
    }, LONG)
})

const DAY = 24 * HOUR

/** Runs `fn` while the server runs with these Undo limits, and restarts it without them afterwards, whether or not `fn` failed. */
async function withServerLimits(env: Record<string, string>, fn: () => Promise<void>): Promise<void> {
    await fixture.restart({ env })
    try {
        await fn()
    } finally {
        await fixture.restart({ env: {} })
    }
}

/** Answers this page's caps read with `body`, or fails it when `body` is null. */
function stubCaps(page: Page, body: Record<string, unknown> | null): void {
    page.nodeStorage.setNodeCapsSourceForTests({
        url: `${fixture.baseUrl}/api/caps`,
        authHeader: realClockAuth(fixture),
        fetch: async () => {
            if (body === null) {
                throw new TypeError('down')
            }
            return new Response(JSON.stringify(body), { status: 200 })
        },
    })
}

/** `count` done entries of `ws`, oldest first, ending at `now`. */
function series(ws: string, prefix: string, count: number, now: number): FolderUndoEntry[] {
    return Array.from({ length: count }, (_, n) => planted(ws, `${prefix}${n}.md`, now - (count - n) * 1000))
}

const idsOf = (entries: readonly FolderUndoEntry[]): string[] => entries.map((entry) => entry.id)

describe('the Undo limits of the server', () => {
    test('(RR) a raised changes limit keeps 60, and the next change evicts one, the oldest', async () => {
        await withServerLimits({ RISU_WORKSPACE_UNDO_MAX_CHANGES: '60' }, async () => {
            fake.file('a.md', 'old')
            const page = await newPage()
            const seeded = series('ws1', 'seed', 60, await serverNow())
            seeded[0] = await withCopy(page.store, seeded[0])
            seeded[1] = await withCopy(page.store, seeded[1])
            await plantEntries(page.store, seeded)
            expect(await page.run(() => page.undo.journaledWrite(replaceInput('a.md', 'old', 'new')))).toMatchObject({ ok: true })
            const index = await indexOf(page.store)
            expect(idsOf(index.entries)).toEqual([...idsOf(seeded.slice(1)), entryOn(index, 'a.md')?.id])
            expect(await copyExists(page.store, seeded[0].preKey as string)).toBe(false)
            expect(await copyExists(page.store, seeded[1].preKey as string)).toBe(true)
        })
    }, LONG)

    test('(RR) a page load removes nothing that is inside a raised changes limit', async () => {
        await withServerLimits({ RISU_WORKSPACE_UNDO_MAX_CHANGES: '60' }, async () => {
            const page = await newPage()
            await page.store.write(INDEX, encodeIndex(series('wsX', 'x', 60, await serverNow())), 'unconditional')
            const orphan = await plantOrphan(page.store, 3 * HOUR)
            const before = (await page.store.read(INDEX)).bytes
            await page.run(() => page.undo.folderJournalAtBoot())
            // The swept orphan shows the launch work ran.
            expect(await copyExists(page.store, orphan)).toBe(false)
            expect((await page.store.read(INDEX)).bytes).toEqual(before)
        })
    }, LONG)

    test('(RR) a lowered changes limit brings every workspace to its newest ones at a page load', async () => {
        await withServerLimits({ RISU_WORKSPACE_UNDO_MAX_CHANGES: '20' }, async () => {
            const page = await newPage()
            const now = await serverNow()
            const x = series('wsX', 'x', 30, now)
            const y = series('wsY', 'y', 25, now)
            x[0] = await withCopy(page.store, x[0])
            y[0] = await withCopy(page.store, y[0])
            y[5] = await withCopy(page.store, y[5])
            await page.store.write(INDEX, encodeIndex([...x, ...y]), 'unconditional')
            await page.run(() => page.undo.folderJournalAtBoot())
            const index = await indexOf(page.store)
            expect(idsOfWorkspace(index, 'wsX')).toEqual(idsOf(x.slice(10)))
            expect(idsOfWorkspace(index, 'wsY')).toEqual(idsOf(y.slice(5)))
            expect(await copyExists(page.store, x[0].preKey as string)).toBe(false)
            expect(await copyExists(page.store, y[0].preKey as string)).toBe(false)
            expect(await copyExists(page.store, y[5].preKey as string)).toBe(true)
        })
    }, LONG)

    test('(RR) a lowered changes limit brings every workspace to its newest ones at one file change', async () => {
        await withServerLimits({ RISU_WORKSPACE_UNDO_MAX_CHANGES: '20' }, async () => {
            fake.file('a.md', 'old')
            const page = await newPage()
            const now = await serverNow()
            const x = series('wsX', 'x', 30, now)
            const y = series('wsY', 'y', 25, now)
            await page.store.write(INDEX, encodeIndex([...x, ...y]), 'unconditional')
            expect(await page.run(() => page.undo.journaledWrite({ ...replaceInput('a.md', 'old', 'new'), ws: 'wsX' }))).toMatchObject({ ok: true })
            const index = await indexOf(page.store)
            expect(idsOfWorkspace(index, 'wsX')).toEqual([...idsOf(x.slice(11)), entryOn(index, 'a.md')?.id])
            expect(idsOfWorkspace(index, 'wsY')).toEqual(idsOf(y.slice(5)))
        })
    }, LONG)

    test('(RR) the days limit follows the setting in both directions at a page load', async () => {
        const bootOver = async (page: Page, ages: number[]): Promise<boolean[]> => {
            const now = await serverNow()
            const entries = ages.map((age, n) => planted('wsX', `d${n}.md`, now - age * DAY))
            await page.store.write(INDEX, encodeIndex(entries), 'unconditional')
            await page.run(() => page.undo.folderJournalAtBoot())
            const left = new Set(idsOf((await indexOf(page.store)).entries))
            return entries.map((entry) => left.has(entry.id))
        }
        await withServerLimits({ RISU_WORKSPACE_UNDO_MAX_DAYS: '60' }, async () => {
            expect(await bootOver(await newPage(), [61, 40])).toEqual([false, true])
        })
        await withServerLimits({ RISU_WORKSPACE_UNDO_MAX_DAYS: '10' }, async () => {
            expect(await bootOver(await newPage(), [20, 9])).toEqual([false, true])
        })
    }, LONG)

    test('(RR) the byte limit follows the setting', async () => {
        await withServerLimits({ RISU_WORKSPACE_UNDO_MAX_BYTES: '5242880' }, async () => {
            const page = await newPage()
            const now = await serverNow()
            const SIZE = 3 * 1024 * 1024
            const older = await withCopy(page.store, planted('wsX', 'x1.md', now - 2000, { size: SIZE }))
            const newer = await withCopy(page.store, planted('wsX', 'x2.md', now - 1000, { size: SIZE }))
            await page.store.write(INDEX, encodeIndex([older, newer]), 'unconditional')
            await page.run(() => page.undo.folderJournalAtBoot())
            expect(idsOf((await indexOf(page.store)).entries)).toEqual([newer.id])
            expect(await copyExists(page.store, older.preKey as string)).toBe(false)
            expect(await copyExists(page.store, newer.preKey as string)).toBe(true)
        })
    }, LONG)

    test('(RR) a page whose caps read fails evicts nothing at a file change', async () => {
        fake.file('a.md', 'old')
        const page = await newPage()
        stubCaps(page, null)
        const seeded = series('ws1', 'seed', 52, await serverNow())
        await plantEntries(page.store, seeded)
        expect(await page.run(() => page.undo.journaledWrite(replaceInput('a.md', 'old', 'new')))).toMatchObject({ ok: true })
        const index = await indexOf(page.store)
        expect(idsOf(index.entries)).toEqual([...idsOf(seeded), entryOn(index, 'a.md')?.id])
    }, LONG)

    test('(RR) a partial answer trims and evicts nothing at a page load, which still sweeps', async () => {
        const page = await newPage()
        stubCaps(page, { workspace: 1, workspaceUndo: { changes: 200 } })
        const now = await serverNow()
        const seeded = series('wsX', 'x', 51, now)
        await page.store.write(INDEX, encodeIndex([planted('wsX', 'old.md', now - 40 * DAY), ...seeded]), 'unconditional')
        const orphan = await plantOrphan(page.store, 3 * HOUR)
        const before = (await page.store.read(INDEX)).bytes
        await page.run(() => page.undo.folderJournalAtBoot())
        expect(await copyExists(page.store, orphan)).toBe(false)
        expect((await page.store.read(INDEX)).bytes).toEqual(before)
    }, LONG)

    test('(CG) a server answer without the field keeps the fixed limits', async () => {
        const page = await newPage()
        const now = await serverNow()
        stubCaps(page, { workspace: 1, now })
        const seeded = series('wsX', 'x', 52, now)
        await page.store.write(INDEX, encodeIndex(seeded), 'unconditional')
        await page.run(() => page.undo.folderJournalAtBoot())
        expect(idsOf((await indexOf(page.store)).entries)).toEqual(idsOf(seeded.slice(2)))
    }, LONG)

    test('(RR) the Undo list shows every change a raised limit keeps', async () => {
        const ID = 'ffffffff-6666-4666-8666-66666666666f'
        const SCOPE = `assistant:${ID}`
        const NODE_CANON = `node-workspace:${ID}`
        const target = globalThis.window as unknown as Record<string, unknown>
        const os = target.__TAURI_OS_PLUGIN_INTERNALS__
        await withServerLimits({ RISU_WORKSPACE_UNDO_MAX_CHANGES: '60' }, async () => {
            delete target.__TAURI_OS_PLUGIN_INTERNALS__
            ;(globalThis as { __NODE__?: boolean }).__NODE__ = true
            try {
                const switched = await fetch(`${fixture.baseUrl}/api/workspace/${ID}/switch`, {
                    method: 'PUT', headers: { 'content-type': 'application/json', 'risu-auth': await realClockAuth(fixture)() }, body: JSON.stringify({ on: true }),
                })
                expect(switched.status).toBe(200)
                const page = await newPage()
                const node = await import('../folderBackendNode')
                node.setNodeFolderSourceForTests({ origin: fixture.baseUrl, authHeader: realClockAuth(fixture) })
                const rootKey = await page.undo.folderRootKey(NODE_CANON)
                await plantEntries(page.store, series(SCOPE, 'n', 60, await serverNow()).map((entry) => ({ ...entry, rootKey })))
                const listed = await page.run(() => page.undo.listFolderUndo(SCOPE, NODE_CANON))
                expect(listed.status).toBe('ok')
                expect(listed.items).toHaveLength(60)
            } finally {
                delete (globalThis as { __NODE__?: boolean }).__NODE__
                if (os !== undefined) {
                    target.__TAURI_OS_PLUGIN_INTERNALS__ = os
                }
            }
        })
    }, LONG)
})

describe('older changes lost to another page (#2888)', () => {
    async function write(page: Page, rel: string, run: string) {
        fake.file(rel, 'old')
        expect(await page.run(() => page.undo.journaledWrite(replaceInput(rel, 'old', 'new', run)))).toMatchObject({ ok: true })
    }
    const reply = (page: Page, run: string) => page.run(() => page.undo.precheckFolderUndo('ws1', CANON, { kind: 'reply', run }))

    async function boundPage(): Promise<Page> {
        const page = await newPage()
        expect((await page.run(() => page.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        return page
    }

    test('(RR) N1 a change another page evicted is known', async () => {
        const pageA = await boundPage()
        const pageB = await newPage()
        await write(pageA, 'a.md', 'rA')
        const now = await serverNow()
        await plantEntries(pageA.store, Array.from({ length: 49 }, (_, n) => planted('ws1', `seed${n}.md`, now + n)))
        await write(pageB, 'b.md', 'rB')
        expect(entryOn(await indexOf(pageA.store), 'a.md')).toBeUndefined()
        await write(pageA, 'c.md', 'rA')
        expect((await reply(pageA, 'rA')).kind).toBe('older-gone')
    }, LONG)

    test('(RR) N2 a limit the operator lowered is known', async () => {
        await withServerLimits({ RISU_WORKSPACE_UNDO_MAX_CHANGES: '2' }, async () => {
            const page = await boundPage()
            for (const rel of ['a.md', 'b.md', 'c.md']) {
                await write(page, rel, 'r1')
            }
            expect((await indexOf(page.store)).entries).toHaveLength(2)
            expect((await reply(page, 'r1')).kind).toBe('older-gone')
        })
    }, LONG)

    test('(RR, CG) N3 an index rewritten in the 0.1.4 encoder\'s shape: new links are read, two-part ids are silent', async () => {
        const page = await boundPage()
        for (const rel of ['a.md', 'b.md', 'c.md']) {
            await write(page, rel, 'r1')
        }
        const held = (await indexOf(page.store)).entries
        // The producer's shape: `JSON.stringify({ v, entries })`, ids kept as they are, and an old tab's own two-part entry.
        const rootKey = held[0].rootKey
        const oldTab: FolderUndoEntry = { ...planted('ws1', 'd.md', Date.now()), run: 'r-old', rootKey }
        fake.file('d.md', 'new')
        await page.store.write(INDEX, enc(JSON.stringify({ v: 1, entries: [...held.slice(1), oldTab] })), 'unconditional')
        expect((await reply(page, 'r1')).kind).toBe('older-gone')
        expect((await reply(page, 'r-old')).kind).not.toBe('older-gone')
    }, LONG)

    test('(CG) N4 forced index conflicts during an append leave one entry whose copy key matches its id', async () => {
        const page = await boundPage()
        await write(page, 'a.md', 'r1')
        page.conflictWrites(INDEX, 2)
        await write(page, 'b.md', 'r1')
        const entries = (await indexOf(page.store)).entries.filter((entry) => entry.rel === 'b.md')
        expect(entries).toHaveLength(1)
        expect(entries[0].preKey).toBe(blobKeyOf(entries[0].id))
        expect((await reply(page, 'r1')).kind).toBe('done')
    }, LONG)
})

describe('a panel whose changes another page removes (#2951)', () => {
    test('(RR) T6 the answer restores nothing when another page\'s write removed a change the panel needs', async () => {
        fake.file('a.md', 'v0').file('b.md', 'old')
        const pageA = await newPage()
        const pageB = await newPage()
        expect((await pageA.run(() => pageA.consent.bindFolder('ws1', CANON))).ok).toBe(true)
        expect(await pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'v0', 'v1', 'r1')))).toMatchObject({ ok: true })
        expect(await pageA.run(() => pageA.undo.journaledWrite(replaceInput('a.md', 'v1', 'v2', 'r1')))).toMatchObject({ ok: true })
        const steps = (await indexOf(pageA.store)).entries
        const now = await serverNow()
        await plantEntries(pageA.store, Array.from({ length: 48 }, (_, n) => planted('ws1', `seed${n}.md`, now + n)))
        fake.file('a.md', 'mine')
        const pre = await pageA.run(() => pageA.undo.precheckFolderUndo('ws1', CANON, { kind: 'reply', run: 'r1' }))
        if (pre.kind !== 'choose') {
            throw new Error(`expected choose, got ${pre.kind}`)
        }
        expect(await pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'r2')))).toMatchObject({ ok: true })
        expect((await indexOf(pageA.store)).entries.map((entry) => entry.id)).not.toContain(steps[0].id)
        const answer = await pageA.run(() => pageA.undo.executeFolderUndo(pre.ticket, 'restore-anyway'))
        expect(fake.dump().files['a.md'].text).toBe('mine')
        expect(answer).toEqual({ refused: 'changes-gone' })
    }, LONG)
})

describe('an Undo takes no room in a full shared workspace', () => {
    test('(RR) an Undo from one page removes nothing, and the next change from another removes only the oldest', async () => {
        await withServerLimits({ RISU_WORKSPACE_UNDO_MAX_CHANGES: '20' }, async () => {
            const pageA = await newPage()
            const pageB = await newPage()
            expect((await pageA.run(() => pageA.consent.bindFolder('ws1', CANON))).ok).toBe(true)
            const now = await serverNow()
            const others = Array.from({ length: 15 }, (_, n) => planted('ws1', `seed${n}.md`, now + n))
            const second = series('wsY', 'y', 20, now)
            await pageA.store.write(INDEX, encodeIndex([...others, ...second]), 'unconditional')
            for (let n = 0; n < 5; n++) {
                fake.file(`r${n}.md`, 'old')
                expect(await pageA.run(() => pageA.undo.journaledWrite(replaceInput(`r${n}.md`, 'old', 'new', 'rA')))).toMatchObject({ ok: true })
            }
            expect(await pageA.run(() => pageA.undo.precheckFolderUndo('ws1', CANON, { kind: 'reply', run: 'rA' }))).toMatchObject({ kind: 'done', result: { restored: 5 } })
            const of = async (ws: string) => idsOfWorkspace(await indexOf(pageA.store), ws)
            expect(await of('ws1')).toHaveLength(25)
            expect((await of('ws1')).slice(0, 15)).toEqual(idsOf(others))
            await pageB.run(() => pageB.undo.folderJournalAtBoot())
            expect(await of('ws1')).toHaveLength(25)
            fake.file('b.md', 'old')
            expect(await pageB.run(() => pageB.undo.journaledWrite(replaceInput('b.md', 'old', 'new', 'rB')))).toMatchObject({ ok: true })
            expect((await of('ws1')).slice(0, 14)).toEqual(idsOf(others.slice(1)))
            expect(await of('ws1')).toHaveLength(25)
            expect(await of('wsY')).toEqual(idsOf(second))
        })
    }, LONG)
})
