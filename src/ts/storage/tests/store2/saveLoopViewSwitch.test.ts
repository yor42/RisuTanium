/**
 * The view path of the marked pass (MC-9261) through the real `saveDb()` loop, the real change effects and the real write
 * hook over a reactive `DBState`, as `globalApi.saveStore2.viewState.svelte.test.ts` runs them. A chat switch of the
 * selected character writes `chatPage`; a character switch writes the selection and `lastInteraction`. Such a pass writes
 * the character's shard entry from the acknowledged one and never reads the character's body. The counter wraps
 * `normalizeCharacter` of the codec (the one read of a character's live data a full encode makes) by `chaId`. A mocked
 * success here is not evidence of native backend behaviour.
 *
 * Labels: reproducer (fails on the base for the defect itself), guard (passes with or without the change).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { createWorldKit, nextCommit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit, type Store2StartOptions } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { PARK_CHECK_MAX_MS } from 'src/ts/storage/store2/saveLoop'
import type { Database } from 'src/ts/storage/database.svelte'

vi.setConfig({ testTimeout: 40_000 })

const reads = vi.hoisted(() => new Map<string, number>())

vi.mock(import('src/ts/storage/store2/codec/split'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        normalizeCharacter: (...args: Parameters<typeof actual.normalizeCharacter>) => {
            const chaId = String((args[0] as { chaId?: unknown }).chaId ?? '')
            reads.set(chaId, (reads.get(chaId) ?? 0) + 1)
            return actual.normalizeCharacter(...args)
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
    reads.clear()
    h.broadcasts.length = 0
    h.channels.length = 0
    // The real effects: `saveLoopMocks.svelte.ts` replaces them.
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    // The factory runs inside the world's own module graph: the state, the hook and the marks are that graph's copies.
    vi.doMock('src/ts/stores.svelte', async () => {
        const { proxy } = await import('svelte/internal/client')
        const { untrack } = await import('svelte')
        const { get, writable } = await import('svelte/store')
        const { installDbWriteHook } = await import('src/ts/storage/dbWriteHook')
        const { markDbWrite } = await import('src/ts/storage/characterSaveMarks')
        const DBState = proxy({ db: {} as Entry })
        const selectedCharID = writable(-1)
        installDbWriteHook(DBState, {
            selectedChaId: () => untrack(() => (DBState.db.characters as Entry[] | undefined)?.[get(selectedCharID)]?.chaId),
            sink: (mark) => { markDbWrite(mark) },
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
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(() => {
    worlds.parkAll()
    vi.doUnmock('src/ts/storage/svelteStatePatch')
    vi.doMock('src/ts/parser/parser.svelte', () => ({ hasher: (text: string) => text }))
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
})

interface Page {
    w: World
    k: Store2Kit
    /** The database the loop and the change effects read: a reactive proxy. */
    db: Entry
    stores: typeof import('src/ts/stores.svelte')
}

/** The world's `sleep` shortens every wait; the judgement deadline keeps its length. */
async function honourCheckDeadline(): Promise<void> {
    const util = await import('src/ts/util')
    const sleep = vi.mocked(util.sleep)
    const shortened = sleep.getMockImplementation()
    sleep.mockImplementation((ms: number) => ms === PARK_CHECK_MAX_MS
        ? new Promise<void>((resolve) => setTimeout(resolve, ms))
        : (shortened ?? ((): Promise<void> => Promise.resolve()))(ms))
}

const characters = (db: Entry): Entry[] => db.characters as Entry[]

/** Starts the loop of a store2 session over a reactive `DBState` carrying the hook, as the application runs it. */
async function startPage(db: Database, options: Partial<Store2StartOptions> = {}): Promise<Page> {
    h.db = db as unknown as Entry
    const k = await startStore2({ db, ...options })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    await honourCheckDeadline()
    const stores = await import('src/ts/stores.svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    const page: Page = { w, k, db: h.db, stores }
    w.start()
    await sleepReal(150)
    return page
}

/** A page whose idle net never runs: only marked passes read a character. */
async function quietPage(): Promise<Page> {
    const page = await startPage(buildSmall(4), { idleNet: { intervalMs: 1_000_000_000 } })
    await settled(page.w)
    return page
}

/** The write `changeChatTo` makes, and the commit it causes. */
async function switchChat(page: Page, index: number, chatIndex: number): Promise<void> {
    await nextCommit(page.w, () => {
        characters(page.db)[index].chatPage = chatIndex
        flushSync()
    })
}

/** The writes a character switch makes: the selection and the character's `lastInteraction`. */
let stamp = 1_800_000_000_000
async function switchCharacter(page: Page, index: number): Promise<void> {
    await nextCommit(page.w, () => {
        page.stores.selectedCharID.set(index)
        characters(page.db)[index].lastInteraction = ++stamp
        flushSync()
    })
}

const chaIdOf = (page: Page, index: number): string => String(characters(page.db)[index].chaId)

describe('a switch of the selected character writes its entry from the acknowledged one', () => {
    test('T1 reproducer: a chat switch of the selected character reads no character body', async () => {
        const page = await quietPage()
        const b = chaIdOf(page, 1)
        // The selection, then a first chat switch that lands in full and records the basis of the character.
        await switchCharacter(page, 1)
        await switchChat(page, 1, 1)
        reads.clear()
        await switchChat(page, 1, 2)
        expect(reads.get(b) ?? 0).toBe(0)
        const stored = (await page.k.saved()).characters as unknown as Entry[]
        expect(stored[1].chatPage).toBe(2)
        expect(page.w.api.characterCommitVerdict(b)).toBe('absent')
        expect(page.k.peer.reloads).toBe(0)
    })

    test('T2 reproducer: switching back to a character that was written earlier this session reads it no more, and the character left is carried without a read', async () => {
        const page = await quietPage()
        const a = chaIdOf(page, 0)
        const b = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await switchCharacter(page, 0)
        reads.clear()
        await switchCharacter(page, 1)
        expect(reads.get(b) ?? 0).toBe(0)
        // The tree proved it tracked the character it left, so no write of this window names it.
        expect(reads.get(a) ?? 0).toBe(0)
        const stored = (await page.k.saved()).characters as unknown as Entry[]
        expect(JSON.parse(JSON.stringify(stored[0]))).toEqual(JSON.parse(JSON.stringify(characters(page.db)[0])))
        expect(stored[1].lastInteraction).toBe(characters(page.db)[1].lastInteraction)
    })

    test('T12c reproducer: a window that writes only another resident leaves the sticky front out of the pass, and the front is not read', async () => {
        const page = await quietPage()
        const front = chaIdOf(page, 1)
        const resident = chaIdOf(page, 2)
        await switchCharacter(page, 1)
        await nextCommit(page.w, () => {
            characters(page.db)[1].personality = 'front edit'
            flushSync()
        })
        reads.clear()
        await nextCommit(page.w, () => {
            characters(page.db)[2].personality = 'resident edit'
            page.w.marks.markCharacterForSave(resident)
            flushSync()
        })
        expect(reads.get(resident) ?? 0).toBe(1)
        expect(reads.get(front) ?? 0).toBe(0)
        const stored = (await page.k.saved()).characters as unknown as Entry[]
        expect(stored[2].personality).toBe('resident edit')
        expect(stored[1].personality).toBe('front edit')
    })

    test('T13 guard: a snapshot folded back keeps the live window state: its sticky front, window number and runs are not taken', async () => {
        const page = await quietPage()
        const tracker = (): import('src/ts/storage/risuSave').toSaveType => ({
            character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false,
        })
        const live = tracker()
        live.stickyFront = 'live-front'
        live.epoch = 7
        live.covers = []
        const folded = tracker()
        folded.character = ['folded-front', 'other']
        folded.stickyFront = 'folded-front'
        folded.epoch = 6
        folded.covers = [{ char: {}, sealed: true, open: 0, readyAt: 0, endedAt: null, families: new WeakMap() }]
        page.w.api.mergeUnsavedChanges(live, folded)
        expect(live.character).toEqual(['folded-front', 'other'])
        expect(live.stickyFront).toBe('live-front')
        expect(live.epoch).toBe(7)
        expect(live.covers).toEqual([])
    })

    // T9: a window the pass did not consume folds back; the chat ledger travels with it. Guards (the whole-array merge
    // before this change re-read every chat), except the no-evidence row, which is a reproducer of the id-level rule.
    describe('T9 the chat ledger of a folded-back window', () => {
        type Tracker = import('src/ts/storage/risuSave').toSaveType
        type ChatLedgerEntry = import('src/ts/storage/characterSaveMarks').ChatLedgerEntry
        const bare = (): Tracker => ({
            character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false,
        })
        const keys = { a: {}, b: {}, c: {}, d: {} }
        const setOf = (tracker: Tracker, id: string): object[] => [...(tracker.chats!.get(id) as Set<object>)]

        test('a set unions into the live set, WHOLE wins from either side, and a set with no live entry is copied', async () => {
            const page = await quietPage()
            const live = bare()
            live.character = ['X', 'Z']
            live.evidence = new Map([['X', 'content'], ['Z', 'content']])
            live.chats = new Map<string, ChatLedgerEntry>([['X', new Set([keys.a])], ['Z', 'whole']])
            const folded = bare()
            folded.character = ['X', 'Y', 'Z', 'W']
            folded.evidence = new Map([['X', 'content'], ['Y', 'content'], ['Z', 'content'], ['W', 'content']])
            folded.chats = new Map<string, ChatLedgerEntry>([['X', new Set([keys.b])], ['Y', 'whole'], ['Z', new Set([keys.c])], ['W', new Set([keys.d])]])
            page.w.api.mergeUnsavedChanges(live, folded)
            expect(setOf(live, 'X')).toEqual([keys.a, keys.b])
            expect(live.chats!.get('Y')).toBe('whole')
            expect(live.chats!.get('Z')).toBe('whole')
            expect(setOf(live, 'W')).toEqual([keys.d])
            // The folded window's own sets are never written through.
            expect(setOf(folded, 'X')).toEqual([keys.b])
        })

        test('an empty set stays a set: the core only', async () => {
            const page = await quietPage()
            const live = bare()
            const folded = bare()
            folded.character = ['X']
            folded.evidence = new Map([['X', 'content']])
            folded.chats = new Map([['X', new Set<object>()]])
            page.w.api.mergeUnsavedChanges(live, folded)
            expect(setOf(live, 'X')).toEqual([])
        })

        test('a folded-back id with no evidence at all becomes content, WHOLE', async () => {
            const page = await quietPage()
            const live = bare()
            const folded = bare()
            folded.character = ['N']
            page.w.api.mergeUnsavedChanges(live, folded)
            expect(live.evidence?.get('N')).toBe('content')
            expect(live.chats?.get('N')).toBe('whole')
        })

        test('content evidence with no ledger entry replays as WHOLE, and a view id makes no entry', async () => {
            const page = await quietPage()
            const live = bare()
            const folded = bare()
            folded.character = ['C', 'V']
            folded.evidence = new Map([['C', 'content'], ['V', 'view']])
            page.w.api.mergeUnsavedChanges(live, folded)
            expect(live.chats?.get('C')).toBe('whole')
            expect(live.evidence?.get('V')).toBe('view')
            expect(live.chats?.has('V') ?? false).toBe(false)
        })
    })
    test('T6 guard: what is stored after the view passes is the live database', async () => {
        const page = await quietPage()
        await switchCharacter(page, 1)
        await switchChat(page, 1, 1)
        await switchChat(page, 1, 2)
        await switchCharacter(page, 0)
        await switchCharacter(page, 1)
        const stored = (await page.k.saved()).characters as unknown as Entry[]
        const live = characters(page.db)
        for (const index of [0, 1, 2, 3]) {
            expect(stored[index].chatPage).toBe(live[index].chatPage)
            expect(stored[index].lastInteraction).toBe(live[index].lastInteraction)
        }
        expect(JSON.parse(JSON.stringify(stored[1]))).toEqual(JSON.parse(JSON.stringify(live[1])))
    })

    test('T4 guard: a view write and a content edit in one window are one full pass, in either order', async () => {
        const page = await quietPage()
        const b = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await switchChat(page, 1, 1)
        for (const contentFirst of [true, false]) {
            reads.clear()
            await nextCommit(page.w, () => {
                if (contentFirst) {
                    characters(page.db)[1].personality = `edited ${contentFirst}`
                }
                characters(page.db)[1].chatPage = contentFirst ? 2 : 0
                if (!contentFirst) {
                    characters(page.db)[1].personality = `edited ${contentFirst}`
                }
                flushSync()
            })
            expect(reads.get(b) ?? 0).toBe(1)
            const stored = (await page.k.saved()).characters as unknown as Entry[]
            expect(stored[1].personality).toBe(`edited ${contentFirst}`)
            expect(stored[1].chatPage).toBe(contentFirst ? 2 : 0)
        }
    })

    test('T5 guard: a page whose hook is uninstalled writes the character in full', async () => {
        const page = await quietPage()
        const b = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await switchChat(page, 1, 1)
        const hook = await import('src/ts/storage/dbWriteHook')
        hook.uninstallDbWriteHook()
        reads.clear()
        await switchChat(page, 1, 2)
        expect(reads.get(b) ?? 0).toBe(1)
        const stored = (await page.k.saved()).characters as unknown as Entry[]
        expect(stored[1].chatPage).toBe(2)
    })
})
