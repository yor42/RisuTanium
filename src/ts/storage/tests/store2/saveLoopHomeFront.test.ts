/**
 * What the sticky front of the live tracker does once nothing is selected (Home, or a boot at selection -1), through the
 * real `saveDb()` loop, the real change effects and the real write hook over a reactive `DBState`. The selection effect
 * reports what it fronts; the snapshot trim drops the sticky front when it reports nothing selected and no run is live.
 * The counter wraps `normalizeCharacter` of the codec (the one read of a character's live data a full encode makes) by
 * `chaId`. A mocked success here is not evidence of native backend behaviour.
 *
 * Labels: reproducer (fails on the base for the defect itself), guard (passes with or without the change).
 * On the base the Home-time rows (R1-R5) fail because the character left stays the sticky front and is read whole at every
 * later marked pass; they also pin that a mark made on Home is named in its own window and not made sticky again. R3b and
 * R6 are the producers that name a character while nothing was ever selected. R8, R8b and R9 fail on the base because the
 * selection effect keeps the tuple of the character left across Home, so selecting it again is `content` and it is read
 * whole; G7, G9 (`home`), G10, G12 and G13 pin that a change made while nothing is selected is still stored, G9
 * (`direct`) a hook-missed write while another character is selected, G8 a change made in the re-selection's own
 * window, and B1 the first selection after a boot at -1.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { createWorldKit, nextCommit, settled, sleepReal, until, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit, type Store2StartOptions } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { PARK_CHECK_MAX_MS } from 'src/ts/storage/store2/saveLoop'
import type { Database } from 'src/ts/storage/database.svelte'

vi.setConfig({ testTimeout: 60_000 })

const reads = vi.hoisted(() => new Map<string, number>())
/** The write hook's sink of the page: `drop` loses the owner marks of `id`, `fallback` turns them into the hook-error mark. */
const sinkControl = vi.hoisted(() => ({ mode: 'pass' as 'pass' | 'drop' | 'fallback', id: '', dropped: 0, delivered: 0 }))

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
    sinkControl.mode = 'pass'
    sinkControl.id = ''
    sinkControl.dropped = 0
    sinkControl.delivered = 0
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
        const selectedChaId = () => untrack(() => (DBState.db.characters as Entry[] | undefined)?.[get(selectedCharID)]?.chaId)
        installDbWriteHook(DBState, {
            selectedChaId,
            sink: (mark) => {
                if (sinkControl.mode !== 'pass' && mark.kind === 'owner' && String(mark.id) === sinkControl.id) {
                    sinkControl.dropped += 1
                    if (sinkControl.mode === 'fallback') {
                        sinkControl.delivered += 1
                        markDbWrite({ kind: 'fallback', cause: 'error', id: selectedChaId() })
                    }
                    return
                }
                markDbWrite(mark)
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

/** Each character with its own `firstMsgIndex` and the greetings it points into, as the generator shapes them. */
function fixture(): Database {
    const db = buildSmall(4)
    const cs = db.characters as unknown as Entry[]
    cs[0].alternateGreetings = ['a greeting']
    cs[0].firstMsgIndex = 0
    cs[1].alternateGreetings = ['x greeting 1', 'x greeting 2']
    cs[1].firstMsgIndex = 1
    cs[2].firstMsgIndex = -1
    cs[3].alternateGreetings = ['z greeting']
    cs[3].firstMsgIndex = 0
    return db
}

/** `fixture()` with the second character replaced by a group of the shape `createNewGroup` makes. */
function groupFixture(): Database {
    const db = fixture()
    const cs = db.characters as unknown as Entry[]
    cs[1] = {
        type: 'group',
        name: 'group',
        firstMessage: '',
        chats: [
            { id: 'group-chat-1', message: [], note: '', name: 'Chat 1', localLore: [] },
            { id: 'group-chat-2', message: [], note: '', name: 'Chat 2', localLore: [] },
        ],
        chatFolders: [],
        chatPage: 0,
        viewScreen: 'none',
        globalLore: [],
        characters: [String(cs[0].chaId)],
        autoMode: false,
        useCharacterLore: true,
        emotionImages: [],
        customscript: [],
        chaId: String(cs[1].chaId),
        firstMsgIndex: -1,
        characterTalks: [],
        characterActive: [],
        realmId: '',
    }
    return db
}

/** A page that boots at selection -1 and whose idle net never runs: only marked passes read a character. */
async function quietPage(options: Partial<Store2StartOptions> = {}, db: Database = fixture()): Promise<Page> {
    const page = await startPage(db, { idleNet: { intervalMs: 1_000_000_000 }, ...options })
    await settled(page.w)
    return page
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

/** Home: the selection becomes -1. */
async function goHome(page: Page): Promise<void> {
    await nextCommit(page.w, () => {
        page.stores.selectedCharID.set(-1)
        flushSync()
    })
}

/** A setting write: a marked pass that names no character. */
async function settingWrite(page: Page, value: string): Promise<void> {
    await nextCommit(page.w, () => {
        page.db.username = value
        flushSync()
    })
}

async function storedCharacters(page: Page): Promise<Entry[]> {
    return (await page.k.saved()).characters as unknown as Entry[]
}

const chaIdOf = (page: Page, index: number): string => String(characters(page.db)[index].chaId)

describe('the sticky front once nothing is selected', () => {
    test('R1 reproducer: the character left on Home is not read at the next selection', async () => {
        const page = await quietPage()
        const x = chaIdOf(page, 1)
        const a = chaIdOf(page, 0)
        await switchCharacter(page, 0)
        await switchCharacter(page, 1)
        reads.clear()
        await goHome(page)
        // The window in which the run ends still carries the character it left.
        expect(reads.get(x) ?? 0).toBe(0)
        reads.clear()
        await switchCharacter(page, 0)
        expect(reads.get(x) ?? 0).toBe(0)
        expect(reads.get(a) ?? 0).toBe(0)
    })

    test('R2 reproducer: a setting pass on Home does not read the character left', async () => {
        const page = await quietPage()
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await goHome(page)
        reads.clear()
        await settingWrite(page, 'home user')
        expect(reads.get(x) ?? 0).toBe(0)
    })

    test('R3 reproducer: a hook write to the character left, made on Home, is named in its own pass and not at the next selection', async () => {
        const page = await quietPage()
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await goHome(page)
        reads.clear()
        await nextCommit(page.w, () => {
            characters(page.db)[1].personality = 'after home'
            flushSync()
        })
        expect(reads.get(x) ?? 0).toBe(1)
        expect((await storedCharacters(page))[1].personality).toBe('after home')
        reads.clear()
        // The first selection of a character reads it once, so only the character left is asserted.
        await switchCharacter(page, 0)
        expect(reads.get(x) ?? 0).toBe(0)
    })

    test('R3b reproducer: a hook write made while nothing was ever selected is named in its own pass and not afterwards', async () => {
        const page = await quietPage()
        const y = chaIdOf(page, 2)
        await nextCommit(page.w, () => {
            characters(page.db)[2].personality = 'boot hook'
            flushSync()
        })
        expect(reads.get(y) ?? 0).toBe(1)
        expect((await storedCharacters(page))[2].personality).toBe('boot hook')
        reads.clear()
        await settingWrite(page, 'after boot hook')
        expect(reads.get(y) ?? 0).toBe(0)
    })

    test('R4 reproducer: an explicit mark made on Home (the put-back shape) is named once, and neither it nor the character left is read later', async () => {
        const page = await quietPage()
        const x = chaIdOf(page, 1)
        const y = chaIdOf(page, 2)
        await switchCharacter(page, 1)
        await goHome(page)
        reads.clear()
        await nextCommit(page.w, () => {
            page.w.marks.markCharacterForSave(y)
        })
        expect(reads.get(y) ?? 0).toBe(1)
        reads.clear()
        await settingWrite(page, 'after mark')
        expect(reads.get(y) ?? 0).toBe(0)
        expect(reads.get(x) ?? 0).toBe(0)
    })

    test('R5 reproducer: a failed pass on Home folds its marks back once, and a later pass does not read the character', async () => {
        const failures = { left: 0 }
        const page = await quietPage({
            hooks: {
                before: (name) => {
                    if (name === 'commitOrdinary' && failures.left > 0) {
                        failures.left -= 1
                        throw new Error('commit fault')
                    }
                },
            },
        })
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await goHome(page)
        failures.left = 1
        characters(page.db)[1].personality = 'folded back'
        flushSync()
        await until(async () => (await storedCharacters(page))[1].personality === 'folded back', 'the retry', 20000)
        await settled(page.w)
        reads.clear()
        await settingWrite(page, 'after fold')
        expect(failures.left).toBe(0)
        expect(reads.get(x) ?? 0).toBe(0)
    })

    test('R6 reproducer: an explicit mark made before any selection is named once and not afterwards', async () => {
        const page = await quietPage()
        const y = chaIdOf(page, 2)
        await nextCommit(page.w, () => {
            page.w.marks.markCharacterForSave(y)
        })
        expect(reads.get(y) ?? 0).toBe(1)
        reads.clear()
        await settingWrite(page, 'boot home')
        expect(reads.get(y) ?? 0).toBe(0)
    })

    test('R7 reproducer: a group left on Home is not read at the next selection', async () => {
        const page = await quietPage({}, groupFixture())
        const group = chaIdOf(page, 1)
        await switchCharacter(page, 0)
        await switchCharacter(page, 1)
        await goHome(page)
        reads.clear()
        await switchCharacter(page, 0)
        expect(reads.get(group) ?? 0).toBe(0)
    })

    test('U5b guard: a snapshot folded back never takes the signal of its window', async () => {
        const page = await quietPage()
        const bare = (): import('src/ts/storage/risuSave').toSaveType => ({
            character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false,
        })
        const live = bare()
        live.fronted = null
        const folded = bare()
        folded.fronted = 'folded'
        page.w.api.mergeUnsavedChanges(live, folded)
        expect(live.fronted).toBeNull()
    })

    test('G1 guard: a character left by a direct switch is not read', async () => {
        const page = await quietPage()
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 0)
        await switchCharacter(page, 1)
        await switchCharacter(page, 0)
        reads.clear()
        await settingWrite(page, 'control')
        expect(reads.get(x) ?? 0).toBe(0)
    })

    test('R8 reproducer: Home and then the same character again does not read it, and its lastInteraction is stored', async () => {
        const page = await quietPage()
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await goHome(page)
        reads.clear()
        await switchCharacter(page, 1)
        await settled(page.w)
        expect((await storedCharacters(page))[1].lastInteraction).toBe(characters(page.db)[1].lastInteraction)
        expect(reads.get(x) ?? 0).toBe(0)
    })

    // The file's static `flushSync` import does not flush the effects under test, so it cannot separate two selections
    // inside one action: only the world's own `flushSync` makes the selection effect run for Home before the re-selection.
    test('R8b reproducer: Home and back to the same character inside one window does not read it', async () => {
        const page = await quietPage()
        const { flushSync: worldFlush } = await import('svelte')
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await settled(page.w)
        reads.clear()
        const mine = ++stamp
        await nextCommit(page.w, () => {
            page.stores.selectedCharID.set(-1)
            worldFlush()
            characters(page.db)[1].lastInteraction = mine
            page.stores.selectedCharID.set(1)
            worldFlush()
        })
        await settled(page.w)
        expect((await storedCharacters(page))[1].lastInteraction).toBe(mine)
        expect(reads.get(x) ?? 0).toBe(0)
    })

    test('R9 reproducer: Home and then the same group again does not read it', async () => {
        const page = await quietPage({}, groupFixture())
        const group = chaIdOf(page, 1)
        await switchCharacter(page, 0)
        await switchCharacter(page, 1)
        await goHome(page)
        reads.clear()
        await switchCharacter(page, 1)
        await settled(page.w)
        expect(reads.get(group) ?? 0).toBe(0)
    })

    test('B1 guard: the first selection after a boot at no selection reads the character once and stores it', async () => {
        const page = await quietPage()
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await settled(page.w)
        expect(reads.get(x) ?? 0).toBe(1)
        expect((await storedCharacters(page))[1].lastInteraction).toBe(characters(page.db)[1].lastInteraction)
    })

    test('G7 guard: a hook write made on Home is stored after the same character is selected again', async () => {
        const page = await quietPage()
        await switchCharacter(page, 1)
        await goHome(page)
        await nextCommit(page.w, () => {
            characters(page.db)[1].personality = 'home write'
            flushSync()
        })
        await switchCharacter(page, 1)
        await settled(page.w)
        expect((await storedCharacters(page))[1].personality).toBe('home write')
    })

    test('G8 guard: a write made in the window of the re-selection is stored, and the character is read', async () => {
        const page = await quietPage()
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await goHome(page)
        reads.clear()
        await nextCommit(page.w, () => {
            characters(page.db)[1].personality = 'same window'
            page.stores.selectedCharID.set(1)
            characters(page.db)[1].lastInteraction = ++stamp
            flushSync()
        })
        await settled(page.w)
        expect(reads.get(x) ?? 0).toBe(1)
        expect((await storedCharacters(page))[1].personality).toBe('same window')
    })

    // The idle net runs with no hold (`backstopMs: 0`), so G9, G9d and G10 do not exercise the production hold.
    test.each(['home', 'direct'] as const)('G9 guard: a hook-missed write to the character, then the same character again (%s), is stored by the idle net', async (via) => {
        const page = await quietPage({ idleNet: { intervalMs: 50, backstopMs: 0, quiet: null } })
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        if (via === 'home') {
            await goHome(page)
        } else {
            await switchCharacter(page, 0)
        }
        sinkControl.mode = 'drop'
        sinkControl.id = x
        characters(page.db)[1].personality = 'missed by the hook'
        flushSync()
        sinkControl.mode = 'pass'
        expect(sinkControl.dropped).toBeGreaterThanOrEqual(1)
        await switchCharacter(page, 1)
        await until(async () => (await storedCharacters(page))[1].personality === 'missed by the hook', 'the net verdict', 10_000)
    })

    test('G10 guard: a hook-error fallback write on Home, then the same character again, is stored by the idle net', async () => {
        const page = await quietPage({ idleNet: { intervalMs: 50, backstopMs: 0, quiet: null } })
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await goHome(page)
        sinkControl.mode = 'fallback'
        sinkControl.id = x
        characters(page.db)[1].personality = 'hook error'
        flushSync()
        sinkControl.mode = 'pass'
        expect(sinkControl.dropped).toBeGreaterThanOrEqual(1)
        await switchCharacter(page, 1)
        await until(async () => (await storedCharacters(page))[1].personality === 'hook error', 'the net verdict', 10_000)
    })

    test('G12 guard: a failed Home pass folds its marks back, and a re-selection before the retry still stores the write', async () => {
        const failures = { left: 0 }
        const page = await quietPage({
            hooks: {
                before: (name) => {
                    if (name === 'commitOrdinary' && failures.left > 0) {
                        failures.left -= 1
                        throw new Error('commit fault')
                    }
                },
            },
        })
        await switchCharacter(page, 1)
        await goHome(page)
        failures.left = 1
        characters(page.db)[1].personality = 'folded back'
        flushSync()
        await until(() => failures.left === 0, 'the failed Home pass')
        await switchCharacter(page, 1)
        await until(async () => (await storedCharacters(page))[1].personality === 'folded back', 'the retry', 20000)
        await settled(page.w)
        expect(failures.left).toBe(0)
    })

    test('G13 guard: another character at the same index after Home is stored equal to live, the one left is not, and no reload is asked', async () => {
        const page = await quietPage()
        await switchCharacter(page, 2)
        await switchCharacter(page, 1)
        const x = chaIdOf(page, 1)
        await goHome(page)
        await nextCommit(page.w, () => {
            characters(page.db).splice(1, 1)
            flushSync()
        })
        const y = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await settled(page.w)
        const stored = await storedCharacters(page)
        expect(stored.some((entry) => String(entry.chaId) === x)).toBe(false)
        const live = characters(page.db)[1]
        const entry = stored.find((candidate) => String(candidate.chaId) === y)
        expect(entry?.lastInteraction).toBe(live.lastInteraction)
        expect(entry?.personality).toBe(live.personality)
        expect(page.k.peer.reloads).toBe(0)
    })

    test.each(['after', 'inside', 'selection'] as const)('G3 guard: a write to the character left is stored when it comes %s the Home pass or the next selection', async (when) => {
        {
            const page = await quietPage()
            await switchCharacter(page, 1)
            const value = `written ${when}`
            if (when === 'after') {
                await goHome(page)
                await nextCommit(page.w, () => {
                    characters(page.db)[1].personality = value
                    flushSync()
                })
                await switchCharacter(page, 0)
            } else if (when === 'inside') {
                await nextCommit(page.w, () => {
                    page.stores.selectedCharID.set(-1)
                    characters(page.db)[1].personality = value
                    flushSync()
                })
                await switchCharacter(page, 0)
            } else {
                await goHome(page)
                await nextCommit(page.w, () => {
                    page.stores.selectedCharID.set(0)
                    characters(page.db)[0].lastInteraction = ++stamp
                    characters(page.db)[1].personality = value
                    flushSync()
                })
            }
            await settled(page.w)
            expect((await storedCharacters(page))[1].personality).toBe(value)
        }
    })

    test('G4 guard: a change to the character left that the hook missed is stored by the idle net after Home', async () => {
        const page = await quietPage({ idleNet: { intervalMs: 50, backstopMs: 0, quiet: null } })
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await goHome(page)
        sinkControl.mode = 'drop'
        sinkControl.id = x
        characters(page.db)[1].personality = 'missed by the hook'
        flushSync()
        sinkControl.mode = 'pass'
        // The hook lost the mark and delivered none, so only the net can store the write.
        expect(sinkControl.dropped).toBeGreaterThanOrEqual(1)
        await switchCharacter(page, 0)
        await until(async () => (await storedCharacters(page))[1].personality === 'missed by the hook', 'the net verdict', 10_000)
    })

    test('G5 guard: a write whose hook mark turned into the hook-error fallback is stored by the idle net after Home', async () => {
        const page = await quietPage({ idleNet: { intervalMs: 50, backstopMs: 0, quiet: null } })
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await goHome(page)
        sinkControl.mode = 'fallback'
        sinkControl.id = x
        characters(page.db)[1].personality = 'hook error'
        flushSync()
        sinkControl.mode = 'pass'
        expect(sinkControl.dropped).toBeGreaterThanOrEqual(1)
        await switchCharacter(page, 0)
        await until(async () => (await storedCharacters(page))[1].personality === 'hook error', 'the net verdict', 10_000)
    })

    test('G6 guard: a front deleted on Home is not stored, and no reload is asked', async () => {
        const page = await quietPage()
        const x = chaIdOf(page, 1)
        await switchCharacter(page, 1)
        await nextCommit(page.w, () => {
            page.stores.selectedCharID.set(-1)
            characters(page.db).splice(1, 1)
            flushSync()
        })
        await switchCharacter(page, 0)
        await settled(page.w)
        const stored = await storedCharacters(page)
        expect(stored.some((entry) => String(entry.chaId) === x)).toBe(false)
        expect(page.k.peer.reloads).toBe(0)
    })
})
