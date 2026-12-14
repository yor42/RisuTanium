/**
 * The explicit write hook (`dbWriteHook.ts`) on a store2 page: the real, unmocked `saveDb()` loop and the real change
 * effects over a reactive `DBState` on which the stores mock calls `installDbWriteHook` itself, as `stores.svelte.ts`
 * does in the application. The store is an in-memory store2 backend (see `store2SaveKit.ts`). A mocked success here is
 * not evidence of native backend behaviour.
 *
 * Labels: guard (passes with or without the change it names), mechanism (fails when the named rule is removed),
 * accepted-behaviour pin (holds only with the hook installed).
 * - T16 (mechanism): a store2 residency load puts the character into its slot with no mark and no pass; a field write
 *   inside the quiet scope, and the same placement on the legacy branch, still mark.
 * - T18b (guard plus one mechanism assertion): a resident, non-selected character put back by the store2 net holds its
 *   id once, takes exactly one pass, and the page is quiet after it; the swap raises no `newChar:` mark of the hook.
 * - T19b (accepted-behaviour pin): a character that streams while not selected holds the debounce for a third
 *   character's edit until the stream ends; one pass then writes both.
 * - SC1 (mechanism): the install-time self-check records a callback that nothing reaches.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeCharacter, makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, nextCommit, settled, sleepReal, until, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit, type Store2StartOptions } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall, chat, message, mulberry32, prosePool } from 'src/ts/storage/tests/store2/codecFixtures'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import type { SavePassRequest } from 'src/ts/storage/store2/saveEncoder'
import type { SavePassMeterHandle } from 'src/ts/storage/store2/savePassMeter'
import { stubFromEntry } from 'src/ts/storage/store2/codec'
import type { Store2BootUi } from 'src/ts/storage/store2/bootDispatch'
import { buildColdStub } from 'src/ts/process/tests/coldStubFixture'
import type { Database } from 'src/ts/storage/database.svelte'
import type { toSaveType } from 'src/ts/storage/risuSave'

vi.setConfig({ testTimeout: 40_000 })

/** The measurement switch: off except inside the T11 describe, whose rows read the save pass meter for the branch the encoder took. */
const measure = vi.hoisted(() => ({ on: false }))

vi.mock('src/ts/process/memory/measureFlag', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/process/memory/measureFlag')>()
    return {
        ...original,
        get MEASURE() {
            return measure.on
        },
    }
})

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

type Entry = Record<string, unknown>

/** Every mark the installed hook reported, as its label, in order; reset for each test. */
const hookMarks: string[] = []
/** The tracker the loop was given by `installCharacterSaveMarks`; the loop's own, so a test reads what a pass will take. */
const captured: { tracker: toSaveType | null } = { tracker: null }
/**
 * Which attribution layers name chats for the narrowing rows (T11): 'both' is the production wiring; 'hook' suppresses the tree's chat
 * parts (its notes name the core only); 'tree' suppresses the hook's (its owner marks name the core only). The hook stays installed
 * and live in every mode, and the tree's cover recording is untouched.
 */
const seam: { mode: 'both' | 'hook' | 'tree' } = { mode: 'both' }
const units = new Map<string, unknown>()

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
    hookMarks.length = 0
    captured.tracker = null
    seam.mode = 'both'
    units.clear()
    // The real effects: `saveLoopMocks.svelte.ts` replaces them, and the identity tracker is one of the nets the hook sits beside.
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    vi.doMock('src/ts/storage/characterSaveMarks', async (importOriginal) => {
        const original = await importOriginal<typeof import('src/ts/storage/characterSaveMarks')>()
        return {
            ...original,
            noteTreeEvidence: (...args: Parameters<typeof original.noteTreeEvidence>) => {
                const [tracker, id, evidence, part] = args
                original.noteTreeEvidence(tracker, id, evidence, seam.mode === 'hook' && part !== undefined && part.chats.length > 0 ? { chats: [] } : part)
            },
            installCharacterSaveMarks: (target: Parameters<typeof original.installCharacterSaveMarks>[0]) => {
                captured.tracker = target.tracker
                original.installCharacterSaveMarks(target)
            },
        }
    })
    // The factory runs inside the world's own module graph: the state, the hook, the patched runtime and the marks
    // it reports to must be that graph's copies. The root is a state proxy, what `$state({ db })` compiles to.
    vi.doMock('src/ts/stores.svelte', async () => {
        const { proxy } = await import('svelte/internal/client')
        const { untrack } = await import('svelte')
        const { get, writable } = await import('svelte/store')
        const { installDbWriteHook, describeDbWriteMark } = await import('src/ts/storage/dbWriteHook')
        const { markDbWrite } = await import('src/ts/storage/characterSaveMarks')
        const DBState = proxy({ db: {} as Entry })
        const selectedCharID = writable(-1)
        installDbWriteHook(DBState, {
            selectedChaId: () => untrack(() => (DBState.db.characters as Entry[] | undefined)?.[get(selectedCharID)]?.chaId),
            sink: (mark) => {
                hookMarks.push(describeDbWriteMark(mark))
                markDbWrite(seam.mode === 'tree' && mark.kind === 'owner' && mark.view !== true ? { ...mark, part: { chats: [] } } : mark)
            },
        })
        return {
            DBState,
            selectedCharID,
            selIdState: { selId: -1 },
            alertStore: writable({ type: 'none', msg: '' }),
            MobileGUI: writable(false),
            botMakerMode: writable(false),
            loadedStore: writable(false),
            LoadingStatusState: { text: '' },
            ReloadGUIPointer: writable(0),
            bodyIntercepterStore: writable(null),
            savingStoppedReason: writable(null),
            frozenSaveKeysStore: writable([]),
        } as unknown as typeof import('src/ts/stores.svelte')
    })
    // The reader of the legacy units: a map. The entity tests unmock it for the real reader.
    vi.doMock('src/ts/process/coldstorage.svelte', async () => {
        const { noteReadSize } = await import('src/ts/process/memory/restoredBytes')
        return {
            getColdStorageItem: vi.fn(),
            writeColdStorageUnit: async (key: string, value: unknown) => {
                units.set(key, JSON.parse(JSON.stringify(value)))
                return 'written'
            },
            readColdStorageItem: async (key: string) => {
                const unit = units.get(key)
                if (unit === undefined) {
                    return { status: 'missing' }
                }
                const json = JSON.stringify(unit)
                const result = { status: 'ok', value: JSON.parse(json) }
                noteReadSize(result, json.length)
                return result
            },
        }
    })
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(() => {
    worlds.parkAll()
    vi.doUnmock('src/ts/storage/characterSaveMarks')
    vi.doUnmock('src/ts/storage/svelteStatePatch')
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
})

interface Page {
    w: World
    k: Store2Kit
    /** The database the loop and the change effects read: a reactive proxy. */
    db: Entry
    stores: typeof import('src/ts/stores.svelte')
    flush(): void
}

interface PageOptions extends Partial<Store2StartOptions> {
    /** The database the page runs on, when it differs from the one the store was seeded from. */
    live?: Database
    /** Runs after the page is arranged and before the loop starts. */
    beforeStart?: (page: Page) => void
    /** False leaves the loop unstarted: nothing is installed to receive marks, the hook still reports them. */
    startLoop?: boolean
}

const characters = (db: Entry): Entry[] => db.characters as Entry[]

/** Starts the loop of a store2 session over a reactive `DBState` carrying the hook, as the application runs it. */
async function startPage(db: Database, options: PageOptions = {}): Promise<Page> {
    const { beforeStart, live, startLoop, ...kitOptions } = options
    h.db = (live ?? db) as unknown as Entry
    const k = await startStore2({ db, ...kitOptions })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    const { flushSync } = await import('svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    const page: Page = { w, k, db: h.db, stores, flush: flushSync }
    beforeStart?.(page)
    if (startLoop !== false) {
        w.start()
        await sleepReal(150)
    }
    hookMarks.length = 0
    return page
}

const small = () => buildSmall(4)

describe('T16: a store2 residency load installs the character in its slot without a mark or a pass', () => {
    interface ArchivedPage extends Page {
        slot(): Entry
        /** Restores the archived character 'x' in place, as `changeChar` does, and lets the loop settle. */
        restore(): Promise<{ status: string }>
    }

    /** A page whose list holds the archived character 'x'; `entity` stores it as a store2 entity, else as a legacy unit. */
    async function startArchived(entity: boolean, options: PageOptions = {}): Promise<ArchivedPage> {
        const full = makeCharacter('x')
        full.chats = [{ id: 'x-chat', message: [{ role: 'char', data: 'hello from the unit', time: 1 }], note: '', name: '', localLore: [] }]
        const live = makeDb('p', ['y'])
        let page: Page
        if (entity) {
            // The real cold-storage reader serves the load; it pulls in the chat pipeline for `doingChat` only.
            vi.doUnmock('src/ts/process/coldstorage.svelte')
            vi.doMock('src/ts/process/index.svelte', async () => {
                const { writable } = await import('svelte/store')
                return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
            })
            const stored = makeDb('p', ['y'])
            ;(stored.characters as unknown[]).unshift(JSON.parse(JSON.stringify(full)))
            page = await startPage(stored as unknown as Database, {
                ...options,
                live: live as unknown as Database,
                stubs: ['x'],
                beforeStart: (started) => {
                    // The page holds the stub of the entity the seeded tree holds for the character.
                    const u = started.k.context.previous.entities.get('x#0') as string
                    const entry = started.k.residency.entryOf(u)
                    if (entry === null) {
                        throw new Error('The seeded tree holds no entity for the character.')
                    }
                    characters(started.db).unshift(stubFromEntry(entry) as Entry)
                },
            })
        } else {
            units.set('unit-x', { character: full })
            ;(live.characters as unknown[]).unshift(buildColdStub(full as never, 'unit-x', []))
            page = await startPage(makeDb('p', ['y']) as unknown as Database, { ...options, live: live as unknown as Database, startLoop: false })
        }
        const slot = () => characters(page.db).find((c) => c.chaId === 'x')!
        return {
            ...page,
            slot,
            restore: async () => {
                const { restoreColdCharacter } = await import('src/ts/process/coldCharacterRestore')
                const outcome = await restoreColdCharacter(slot() as never, { byChaId: true, quiet: true })
                page.flush()
                return outcome
            },
        }
    }

    test('the load of an archived character marks nothing: no hook mark, no scheduled save', async () => {
        const open = await startArchived(true)
        await settled(open.w)
        hookMarks.length = 0
        const marksBefore = open.w.api.getSaveMarkCount()

        const outcome = await open.restore()
        await sleepReal(200)
        await settled(open.w)

        expect(outcome.status).toBe('restored')
        expect(open.slot().coldstorage).toBeUndefined()
        expect(hookMarks).toEqual([])
        expect(open.w.api.getSaveMarkCount()).toBe(marksBefore)

        // Positive control: the hook is live on this page, so the silence above is the quiet scope, not a dead hook.
        characters(open.db).find((c) => c.chaId === 'y')!.name = 'y renamed'
        expect(hookMarks).toContain('char:y')
        expect(open.w.api.getSaveMarkCount()).toBeGreaterThan(marksBefore)
    })

    test('the same placement on the legacy branch is marked: the quiet scope is for a store2 entity load only', async () => {
        const open = await startArchived(false)

        const outcome = await open.restore()

        expect(outcome.status).toBe('restored')
        expect(open.slot().coldstorage).toBeUndefined()
        expect(hookMarks).toContain('newChar:x')
    })

    test('a field write inside the quiet scope still marks; only the placement is silent', async () => {
        const page = await startPage(small())
        const { withQuietCharacterInstall } = await import('src/ts/storage/dbWriteHook')
        const replacement = JSON.parse(JSON.stringify(characters(page.db)[1])) as Entry
        const chaId = String(replacement.chaId)
        const marksBefore = page.w.api.getSaveMarkCount()

        withQuietCharacterInstall(() => { characters(page.db)[1] = replacement })
        expect(hookMarks).toEqual([])
        expect(page.w.api.getSaveMarkCount()).toBe(marksBefore)

        withQuietCharacterInstall(() => { characters(page.db)[1].personality = 'edited inside the scope' })
        expect(hookMarks).toContain('char:' + chaId)
        expect(page.w.api.getSaveMarkCount()).toBeGreaterThan(marksBefore)
    })
})

describe('T18b: a resident character put back by the store2 net takes one pass and the page is quiet after it', () => {
    const idleNet = { intervalMs: 100, moduleIntervalMs: 1_000_000_000, backstopMs: 30_000 }

    test('its id is held once, one pass commits, then two idle intervals pass with no mark and no write', async () => {
        const full = makeCharacter('x')
        full.chats = [{ id: 'x-chat', message: [{ role: 'char', data: 'hello from the unit', time: 1 }], note: '', name: '', localLore: [] }]
        const stored = makeDb('p', ['y'])
        ;(stored.characters as unknown[]).unshift(JSON.parse(JSON.stringify(full)))
        const live = makeDb('p', ['y'])
        // The real reader and the real put-back; the page loads 'x' as a store2 entity and puts it back once the user moves on.
        vi.doUnmock('src/ts/process/coldstorage.svelte')
        vi.doMock('src/ts/process/index.svelte', async () => {
            const { writable } = await import('svelte/store')
            return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
        })
        const page = await startPage(stored as unknown as Database, {
            idleNet,
            live: live as unknown as Database,
            stubs: ['x'],
            beforeStart: (started) => {
                const u = started.k.context.previous.entities.get('x#0') as string
                const entry = started.k.residency.entryOf(u)
                if (entry === null) {
                    throw new Error('The seeded tree holds no entity for the character.')
                }
                characters(started.db).unshift(stubFromEntry(entry) as Entry)
            },
        })
        const slot = () => characters(page.db).find((c) => c.chaId === 'x')!
        const indexOfX = () => characters(page.db).findIndex((c) => c.chaId === 'x')
        const { restoreColdCharacter } = await import('src/ts/process/coldCharacterRestore')
        const { startCharacterPutBack } = await import('src/ts/process/memory/characterPutBack')
        const stop = startCharacterPutBack()
        try {
            await settled(page.w)
            expect((await restoreColdCharacter(slot() as never, { byChaId: true, quiet: true })).status).toBe('restored')
            page.stores.selectedCharID.set(indexOfX())
            page.flush()
            await sleepReal(100)
            await settled(page.w)
            expect(typeof slot().coldstorage, 'the selected character stays loaded').toBe('undefined')

            let commits = 0
            const countCommits = (): void => { page.w.api.afterNextSaveCommit(() => { commits += 1; countCommits() }) }
            countCommits()
            let scans = 0
            const realScan = page.k.encoder.netScan.bind(page.k.encoder)
            page.k.encoder.netScan = (scanned, trust) => { scans += 1; return realScan(scanned, trust) }
            hookMarks.length = 0

            page.stores.selectedCharID.set(-1)
            page.flush()
            await until(() => typeof slot().coldstorage === 'string', 'the character to be put back')

            // The swap is quiet for the hook; the put-back's own mark asks for the pass, and the tracker holds the id once.
            expect(hookMarks.filter((mark) => mark === 'newChar:x')).toHaveLength(0)
            expect(captured.tracker!.character.filter((id) => id === 'x')).toHaveLength(1)
            const commitsAtSwap = commits
            await until(() => commits > commitsAtSwap, 'the pass the swap asks for')
            await settled(page.w)
            expect(commits).toBe(commitsAtSwap + 1)

            const marksAfterPass = page.w.api.getSaveMarkCount()
            page.k.counted.reset()
            const scansAfterPass = scans
            await until(() => scans >= scansAfterPass + 2, 'two idle intervals to pass', 20_000)
            expect(commits).toBe(commitsAtSwap + 1)
            expect(page.w.api.getSaveMarkCount()).toBe(marksAfterPass)
            expect(page.k.counted.writeCalls()).toBe(0)
        } finally {
            stop()
        }
    })
})

describe('T19b: a character that streams while not selected holds the debounce for a third character\'s edit', () => {
    test('nothing is written during the stream; when it ends one pass writes both edits', async () => {
        const page = await startPage(small())
        await settled(page.w)
        let commits = 0
        const countCommits = (): void => { page.w.api.afterNextSaveCommit(() => { commits += 1; countCommits() }) }
        countCommits()
        const streaming = characters(page.db)[2]
        const third = characters(page.db)[3]
        const message = ((streaming.chats as Entry[])[0].message as Entry[])[0]

        // A token every 100 ms: each write marks the streaming character and restarts the 500 ms debounce.
        let tokens = 0
        const timer = setInterval(() => { tokens += 1; message.data = 'streamed ' + tokens }, 100)
        try {
            await sleepReal(300)
            third.personality = 'third character edit'
            await sleepReal(900)
            // The stream has run well past the debounce, yet the pass the debounce asks for has not started.
            expect(tokens).toBeGreaterThanOrEqual(8)
            expect(commits).toBe(0)
            expect(page.w.api.isSaveClean()).toBe(false)
            expect(page.w.api.hasUnsavedSaveMarks()).toBe(true)
            const during = (await page.k.saved()).characters as unknown as Entry[]
            expect(during[3].personality).not.toBe('third character edit')
            expect(((during[2].chats as Entry[])[0].message as Entry[])[0].data).not.toBe(message.data)
        } finally {
            clearInterval(timer)
        }

        await until(() => commits > 0, 'the pass after the stream ended', 5000)
        await settled(page.w)
        expect(commits).toBe(1)
        const after = (await page.k.saved()).characters as unknown as Entry[]
        expect(after[3].personality).toBe('third character edit')
        expect(((after[2].chats as Entry[])[0].message as Entry[])[0].data).toBe(message.data)
    })
})

describe('SC1: the install-time self-check records a write callback that nothing reaches', () => {
    const selfCheckRecords = () => (window.__risuTaniumErrors ?? []).filter((record) => record.site === 'dbWriteHook.selfCheck')

    test('a live hook records nothing; with the callback unregistered the check reports it', async () => {
        await startPage(small())
        const hook = await import('src/ts/storage/dbWriteHook')
        const patch = await import('src/ts/storage/svelteStatePatch')
        expect(selfCheckRecords()).toEqual([])
        expect(hook.selfCheckDbWriteHook()).toBe(true)
        expect(selfCheckRecords()).toEqual([])

        patch.setStateWriteHook(null)
        expect(hook.selfCheckDbWriteHook()).toBe(false)
        expect(selfCheckRecords()).toHaveLength(1)
        expect(selfCheckRecords()[0].message).toContain('did not observe')
    })

    test('installDbWriteHook runs the check itself: a runtime that never calls the callback is recorded at boot', async () => {
        // A patched runtime whose registration is dropped stands for a build that shipped the stock runtime.
        vi.doMock('src/ts/storage/svelteStatePatch', async (importOriginal) => ({
            ...(await importOriginal<typeof import('src/ts/storage/svelteStatePatch')>()),
            setStateWriteHook: () => { },
        }))
        const db = small()
        h.db = db as unknown as Record<string, unknown>
        const k = await startStore2({ db })
        await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
        expect(selfCheckRecords()).toHaveLength(1)
    })
})

// #1589. E-R is a regression reproducer: on the base the second and third marked character-edit passes each frame the
// 30,000-key statics once; with the change they frame it zero times. The page boots through the real `dispatchStore2Boot`
// (the production `staticsWatch` wiring of `bootDispatch.ts`), not through `store2Boot`, whose encoder has no watch.
// The counter is the global `TextEncoder.encode` of an input the size of the statics frame: the world has its own copy of
// the hashing module, so a spy on the test file's copy would see nothing.
describe('E-R: marked character-edit passes over a 30,000-key statics', () => {
    const FRAME_FLOOR = 200_000

    function bigStatics(): Entry {
        const statics: Entry = { messages: 12, imports: 3 }
        for (let i = 2; i < 30_000; i++) {
            statics[`d|2026-01-${String(i % 28 + 1).padStart(2, '0')}|k${i}`] = i
        }
        return statics
    }

    /** The page boots through the real dispatch over the seeded store; the loop then runs over the database the boot returned. */
    async function startDispatchedPage(db: Database): Promise<Page> {
        h.db = db as unknown as Entry
        const k = await startStore2({ db, kind: 'tauri' })
        let booted: Database | null = null
        const w = await worlds.startWorld({
            kind: 'tauri',
            startLoop: false,
            boot: async () => {
                const { dispatchStore2Boot } = await import('src/ts/storage/store2/bootDispatch')
                const { createMemoryByteStore } = await import('src/ts/process/files/tests/memoryByteStore')
                const { fakeLists } = await import('src/ts/storage/tests/store2/codecFixtures')
                const ui: Store2BootUi = {
                    notice: () => { },
                    blocked: async () => { },
                    offerRestoreOrImport: async () => 'import',
                    confirmConvert: async () => false,
                    declined: async () => 'import',
                    confirmConvertWithout: async () => 'decline',
                    confirmFromBackup: async () => 'decline',
                    confirmIncomplete: async () => false,
                    confirmFlaggedOpen: async () => 'decline',
                    foreignMarker: async () => 'wait',
                    recovery: async () => { },
                    peer: k.peer,
                }
                const result = await dispatchStore2Boot({
                    store: createMemoryByteStore(),
                    upstreamMainFile: async () => false,
                    readColdStorageItem: async () => ({ status: 'missing' }),
                    listBackupTimes: async () => [],
                }, { ui, kind: 'tauri', backend: async () => k.counted.backend, lists: fakeLists })
                if (result.kind !== 'store2') {
                    throw new Error(`The boot answered ${result.kind}.`)
                }
                booted = result.database
            },
        })
        if (booted === null) {
            throw new Error('The dispatch handed back no database.')
        }
        const stores = await import('src/ts/stores.svelte')
        const { flushSync } = await import('svelte')
        ;(stores.DBState as { db: unknown }).db = booted
        h.db = (stores.DBState as { db: unknown }).db as Entry
        const page: Page = { w, k, db: h.db, stores, flush: flushSync }
        w.start()
        await sleepReal(150)
        hookMarks.length = 0
        return page
    }

    test('E-R the second and third pass take the statics from the memo: no statics-sized UTF-8 conversion', async () => {
        const seeded = small() as unknown as Entry
        seeded.statics = bigStatics()
        // With archiving on, the boot installs cold stubs and a field edit would not be a resident character's edit.
        seeded.archiveCharacters = false
        const page = await startDispatchedPage(seeded as unknown as Database)
        const hook = await import('src/ts/storage/dbWriteHook')
        expect(hook.isDbWriteHookLive()).toBe(true)
        await settled(page.w)

        let framed = 0
        const encode = globalThis.TextEncoder.prototype.encode
        vi.spyOn(globalThis.TextEncoder.prototype, 'encode').mockImplementation(function (this: TextEncoder, input?: string) {
            if (input !== undefined && input.length >= FRAME_FLOOR) framed++
            return encode.call(this, input)
        })
        let commits = 0
        const countCommits = (): void => { page.w.api.afterNextSaveCommit(() => { commits += 1; countCommits() }) }
        countCommits()

        const perPass: number[] = []
        for (const [index, text] of [[1, 'edit one'], [2, 'edit two'], [3, 'edit three']] as const) {
            framed = 0
            const before = commits
            characters(page.db)[index].personality = text
            await until(() => commits > before, 'the pass the character edit asks for', 8000)
            await settled(page.w)
            perPass.push(framed)
        }
        // The first pass after boot may take the statics either way; once a pass has read them, the next two must not.
        expect(perPass.slice(1)).toEqual([0, 0])
        const saved = (await page.k.saved()).characters as unknown as Entry[]
        expect(saved.find((c) => c.chaId === characters(page.db)[3].chaId)?.personality).toBe('edit three')

        // A statics write after the memo formed is still written by the next pass.
        ;(page.db.statics as Entry).messages = 13
        const before = commits
        characters(page.db)[1].personality = 'edit four'
        await until(() => commits > before, 'the pass after the statics write', 8000)
        await settled(page.w)
        expect(((await page.k.saved()).statics as unknown as Entry).messages).toBe(13)
    })

    // The boot composition (`dispatchStore2Boot` builds the deferred encoder facade) with the production idle-net constants:
    // a facade that drops the trust window would read every stub overlay on every scan.
    test('E1 the production chain hands the trust window to the scan: a trusted scanning slot reads fewer overlays than there are stubs', async () => {
        type MeterGlobal = { __risuSavePassMeter?: SavePassMeterHandle }
        measure.on = true
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'risu-measure-savepass' ? 'on' : null })
        try {
            const page = await startDispatchedPage(buildSmall(20))
            const hook = await import('src/ts/storage/dbWriteHook')
            expect(hook.isDbWriteHookLive()).toBe(true)
            // The meter installs itself when the first pass starts: one statics write makes it.
            ;(page.db.statics as Entry).messages = 99
            await until(() => (globalThis as MeterGlobal).__risuSavePassMeter !== undefined, 'the meter to install', 8000)
            const meter = (globalThis as MeterGlobal).__risuSavePassMeter
            if (meter === undefined) {
                throw new Error('The save pass meter is not installed.')
            }
            await until(() => meter.verdicts().slotTimings.some(timing => timing.scanStubs !== null && timing.scanStubs >= 16), 'a scanning slot over 16 stubs', 12_000)
            await until(
                () => meter.verdicts().slotTimings.some(timing => timing.scanTrusted === true && timing.scanStubsRead !== null && timing.scanStubs !== null && timing.scanStubsRead < timing.scanStubs),
                'a trusted scanning slot that skipped overlays', 12_000,
            )
            expect(page.w).toBeDefined()
        } finally {
            measure.on = false
            vi.unstubAllGlobals()
            delete (globalThis as MeterGlobal).__risuSavePassMeter
        }
    })
})

describe('T11: the narrowed encode end to end (real tree, hook, loop and encoder)', () => {
    const CHAT_COUNT = 4

    /** `buildSmall(3)` whose first character holds four chats, the second of which has an alternative. */
    function fourChats(): Database {
        const db = buildSmall(3)
        const slot = (db.characters as unknown as Entry[])[0]
        const chats = slot.chats as Entry[]
        const rng = mulberry32(77)
        const pool = prosePool(rng, 10, 100, 200)
        while (chats.length < CHAT_COUNT) {
            chats.push(chat(rng, chats.length, [message(rng, pool, 0, 150), message(rng, pool, 1, 150)]))
        }
        chats[1].alt = [{ role: 'char', data: 'an alternative', time: 3 }]
        return db
    }

    interface Window {
        page: Page
        chaId: string
        character: Entry
        chats: Entry[]
        request: SavePassRequest | undefined
        /** Which chats the pass's narrow spec says must be read; null when the pass named no spec. */
        mustRead: boolean[] | null
    }

    /** Boots the page, selects the character, lands a whole warm pass, then runs `edit` as one window and reads the narrowing of its pass. */
    async function windowOf(mode: 'both' | 'hook' | 'tree', edit: (chats: Entry[], character: Entry) => void): Promise<Window> {
        seam.mode = mode
        const requests: SavePassRequest[] = []
        const page = await startPage(fourChats(), {
            lists: createListDerivation(),
            beforeStart: (started) => {
                const real = started.k.context.encoder
                const spy = Object.create(real) as typeof real
                spy.plan = async (db, request) => {
                    requests.push(request)
                    return real.plan(db, request)
                }
                started.k.context.encoder = spy
            },
        })
        page.stores.selectedCharID.set(0)
        page.flush()
        await settled(page.w)
        const character = characters(page.db)[0]
        const chaId = String(character.chaId)
        await nextCommit(page.w, () => { character.personality = 'a warm-up edit'; page.flush() })
        await settled(page.w)
        requests.length = 0
        meterOf().reset()
        const chats = character.chats as Entry[]
        await nextCommit(page.w, () => { edit(chats, character); page.flush() })
        await settled(page.w)
        const request = requests.find(one => one.marked.has(chaId))
        const spec = request?.narrow?.get(chaId)
        const keyOf = request?.chatKeyOf
        const mustRead = spec === undefined || keyOf === undefined ? null : chats.map(one => spec.mustRead(one, keyOf(one)))
        return { page, chaId, character, chats, request, mustRead }
    }

    /**
     * Every character's saved chats equal its live chats. An alternative list spliced to empty is written without `alt`
     * (the chat codec emits `alt` only when non-empty, on the whole encode as well), so an empty `alt` is dropped from both sides.
     */
    async function expectSavedEqualsLive(w: Window): Promise<void> {
        const dropEmptyAlt = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (key, inner: unknown) => key === 'alt' && Array.isArray(inner) && inner.length === 0 ? undefined : inner))
        const savedAll = (await w.page.k.saved()).characters as unknown as Entry[]
        const chatsByChaId = (list: Entry[]) => list.map(one => ({ chaId: one.chaId, chats: dropEmptyAlt(one.chats) }))
        expect(chatsByChaId(savedAll)).toEqual(chatsByChaId(characters(w.page.db)))
    }

    type MeterGlobal = { __risuSavePassMeter?: SavePassMeterHandle }

    /** The meter of the page's save passes (a measurement-build counter, switched on for these rows); its pass records are the encoder's own account of the branch it took. */
    function meterOf(): SavePassMeterHandle {
        const found = (globalThis as MeterGlobal).__risuSavePassMeter
        if (found === undefined) {
            throw new Error('The save pass meter is not installed.')
        }
        return found
    }

    /** What the encoder did since the meter was last reset: passes that read a character narrowed, and the chats they carried and read. */
    function narrowedPasses(): { passes: number, carried: number, read: number } {
        const narrowed = meterOf().all().filter(record => record.split?.narrowed === true)
        return {
            passes: narrowed.length,
            carried: narrowed.reduce((sum, record) => sum + (record.split?.carried ?? 0), 0),
            read: narrowed.reduce((sum, record) => sum + (record.split?.read ?? 0), 0),
        }
    }

    /** The branch the encoder took: one narrowed pass that carried and read the given chat counts, or `null`: no narrowed pass, the whole character is read. */
    function expectBranch(expected: { carried: number, read: number } | null): void {
        const taken = narrowedPasses()
        if (expected === null) {
            expect(taken, 'the encoder reads the whole character').toEqual({ passes: 0, carried: 0, read: 0 })
        } else {
            expect(taken, 'the encoder carries the unchanged chats').toEqual({ passes: 1, ...expected })
        }
    }

    beforeEach(() => {
        measure.on = true
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'risu-measure-savepass' ? 'on' : null })
    })

    afterEach(() => {
        measure.on = false
        vi.unstubAllGlobals()
        delete (globalThis as MeterGlobal).__risuSavePassMeter
    })

    const MODES = ['both', 'hook', 'tree'] as const
    const liveDb = () => h.db as unknown as Entry
    const loreEntry = { key: 'k', content: 'c', comment: '', mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false }
    const pushedChat = () => ({ id: 'pushed-chat', message: [{ role: 'user', data: 'hi', time: 1 }], note: '', name: 'pushed', localLore: [] })
    /** `changed` is the chat the spec must name (the predicate rows); `branch` is what the encoder is expected to have done. */
    const rows: { label: string, edit: (chats: Entry[], character: Entry) => void, changed?: number, branch: 'one' | 'core' | 'whole' }[] = [
        { label: 'a message edit', changed: 2, branch: 'one', edit: (chats) => { ((chats[2].message as Entry[])[1]).data = 'an edited reply' } },
        { label: 'an alternative edit', changed: 1, branch: 'one', edit: (chats) => { ((chats[1].alt as Entry[])[0]).data = 'an edited alternative' } },
        { label: 'a chat field', changed: 3, branch: 'one', edit: (chats) => { chats[3].name = 'a renamed chat' } },
        { label: 'a message push', branch: 'one', edit: (chats) => { (chats[2].message as Entry[]).push({ role: 'user', data: 'pushed', time: 9 }) } },
        { label: 'a message splice', branch: 'one', edit: (chats) => { (chats[2].message as Entry[]).splice(0, 1) } },
        { label: 'a message replace', branch: 'one', edit: (chats) => { chats[2].message = [{ role: 'user', data: 'replaced', time: 9 }] } },
        { label: 'a message new field', branch: 'one', edit: (chats) => { ((chats[0].message as Entry[])[0]).chatId = 'x-new' } },
        { label: 'an alternative splice to empty', branch: 'one', edit: (chats) => { (chats[1].alt as Entry[]).splice(0, 1) } },
        { label: 'a tail-state field (st)', branch: 'one', edit: (chats) => { chats[2].lastMemory = 'a memory' } },
        { label: 'a chat new field', branch: 'one', edit: (chats) => { chats[3].scriptstate = { a: 1 } } },
        { label: 'a chat field deleted', branch: 'one', edit: (chats) => { delete chats[3].note } },
        { label: 'a chat id rename', branch: 'one', edit: (chats) => { chats[2].id = 'renamed-id' } },
        { label: 'a chat local lore push', branch: 'one', edit: (chats) => { (chats[2].localLore as Entry[]).push({ ...loreEntry }) } },
        { label: 'a core field', branch: 'core', edit: (_chats, character) => { character.personality = 'a new personality' } },
        { label: 'a lore entry', branch: 'core', edit: (_chats, character) => { character.globalLore = [...((character.globalLore as Entry[] | undefined) ?? []), { ...loreEntry }] } },
        { label: 'a script', branch: 'core', edit: (_chats, character) => { character.customscript = [{ comment: 'c', in: 'a', out: 'b', type: 'editinput', flag: '', ableFlag: false }] } },
        { label: 'a chat push', branch: 'whole', edit: (chats) => { chats.push(pushedChat()) } },
        { label: 'a chat splice', branch: 'whole', edit: (chats) => { chats.splice(1, 1) } },
        { label: 'a chat reorder', branch: 'whole', edit: (chats) => { chats.reverse() } },
        { label: 'a chat slot replaced', branch: 'whole', edit: (chats) => { chats[2] = JSON.parse(JSON.stringify(chats[2])) as Entry; (chats[2].message as Entry[])[0].data = 'replaced slot' } },
        { label: 'the chats list replaced', branch: 'whole', edit: (chats, character) => { character.chats = [...chats].reverse() } },
        { label: 'the chat page', branch: 'whole', edit: (_chats, character) => { character.chatPage = 2 } },
        { label: 'a chat moved to another character', branch: 'whole', edit: (chats) => { (characters(liveDb())[1].chats as Entry[]).push(chats.pop() as Entry) } },
    ]
    for (const row of rows) {
        for (const mode of MODES) {
            test(`${row.label} (${mode}): the encoder takes the ${row.branch === 'whole' ? 'whole-read' : 'narrowed'} branch and the saved chats equal the live ones`, async () => {
                const w = await windowOf(mode, row.edit)
                if (row.label !== 'the chat page') {
                    // `chatPage` is a view position no pass names the character for; its saved chats still equal the live ones.
                    expect(w.request, 'a pass named the character').toBeDefined()
                }
                if (row.changed !== undefined) {
                    expect(w.mustRead, 'the pass carries a narrow spec').not.toBeNull()
                    expect(w.mustRead).toEqual(w.chats.map((_, index) => index === row.changed))
                }
                if (row.branch === 'whole') {
                    expectBranch(null)
                } else {
                    // A core edit leaves every chat carried; every chat edit leaves the other chats carried.
                    expectBranch(row.branch === 'core' ? { carried: CHAT_COUNT, read: 0 } : { carried: CHAT_COUNT - 1, read: 1 })
                }
                await expectSavedEqualsLive(w)
            })
        }
    }

    const twoWindow: { label: string, first: (chats: Entry[]) => void, second: (chats: Entry[]) => void, branch: { carried: number, read: number } }[] = [
        { label: 'X then Y', branch: { carried: 2, read: 2 }, first: (chats) => { ((chats[2].message as Entry[])[0]).data = 'X edit' }, second: (chats) => { ((chats[3].message as Entry[])[0]).data = 'Y edit' } },
        { label: 'a message shared by two chats, edited through the first', branch: { carried: 2, read: 2 }, first: (chats) => { (chats[3].message as Entry[]).push((chats[2].message as Entry[])[0]) }, second: (chats) => { ((chats[2].message as Entry[])[0]).data = 'shared edit' } },
        { label: 'a message shared by two chats, edited through the second', branch: { carried: 2, read: 2 }, first: (chats) => { (chats[3].message as Entry[]).push((chats[2].message as Entry[])[0]) }, second: (chats) => { const list = chats[3].message as Entry[]; list[list.length - 1].data = 'shared edit 2' } },
        { label: 'a chat moved to another index, then edited there', branch: { carried: 3, read: 1 }, first: (chats) => { chats.unshift(chats.splice(3, 1)[0]) }, second: (chats) => { ((chats[0].message as Entry[])[0]).data = 'edited after move' } },
        { label: 'a chat moved to another index, then the old slot edited', branch: { carried: 3, read: 1 }, first: (chats) => { chats.unshift(chats.splice(3, 1)[0]) }, second: (chats) => { ((chats[3].message as Entry[])[0]).data = 'edited old slot' } },
        // The edited character is read whole (its shape changed in the first window); the one narrowed pass is the source character, three chats carried.
        { label: 'a chat moved to another character, then edited there', branch: { carried: 3, read: 0 }, first: (chats) => { (characters(liveDb())[1].chats as Entry[]).push(chats.pop() as Entry) }, second: () => { const other = characters(liveDb())[1].chats as Entry[]; ((other[other.length - 1].message as Entry[])[0]).data = 'edited in other' } },
        { label: 'a chat object shared by two characters, then edited', branch: { carried: 3, read: 1 }, first: (chats) => { (characters(liveDb())[1].chats as Entry[]).push(chats[2]) }, second: (chats) => { ((chats[2].message as Entry[])[0]).data = 'edited shared chat' } },
        { label: 'a slot replaced by a copy, then the copy edited', branch: { carried: 3, read: 1 }, first: (chats) => { chats[2] = JSON.parse(JSON.stringify(chats[2])) as Entry }, second: (chats) => { ((chats[2].message as Entry[])[0]).data = 'edited new slot' } },
        { label: 'a slot replaced by another chat object, then edited', branch: { carried: 2, read: 2 }, first: (chats) => { chats[1] = chats[2] }, second: (chats) => { ((chats[1].message as Entry[])[0]).data = 'edited aliased' } },
    ]
    for (const row of twoWindow) {
        for (const mode of MODES) {
            test(`${row.label} (${mode}): the second window carries from the first, and the saved chats equal the live ones`, async () => {
                const w = await windowOf(mode, row.first)
                await expectSavedEqualsLive(w)
                meterOf().reset()
                await nextCommit(w.page.w, () => { row.second(w.character.chats as Entry[]); w.page.flush() })
                await settled(w.page.w)
                await expectSavedEqualsLive(w)
                expectBranch(row.branch)
            })
        }
    }
})