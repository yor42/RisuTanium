/**
 * `saveDb()` over an active store2 session: the real, unmocked `saveDb()` dispatches to the store2 loop, the real
 * change effects watch a reactive `DBState`, and the store is an in-memory store2 backend (see `store2SaveKit.ts`).
 * A page without a session runs the loop it always ran. A mocked success here is not evidence of native backend
 * behaviour.
 *
 * Labels: new behaviour (a property the store2 loop is built to have), guard (passes with or without the change),
 * mutant (a recorded temporary edit that turns the named test red).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, nextCommit, settled, sleepReal, until, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, createPeerDouble, peerCommit, type Store2Kit, type Store2StartOptions } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { buildColdStub } from 'src/ts/process/tests/coldStubFixture'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import type { ActiveStream } from 'src/ts/process/activeStreams'
import type { Database, character } from 'src/ts/storage/database.svelte'

vi.setConfig({ testTimeout: 40_000 })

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
    h.broadcasts.length = 0
    h.channels.length = 0
    // The real effects: `saveLoopMocks.svelte.ts` replaces them, and an edit is noticed only by them.
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    // The kit gives each world a fresh module graph with its own copy of Svelte's runtime; the state and the effects
    // must share one runtime, so the factory runs inside the world's graph.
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
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(() => {
    worlds.parkAll()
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
    /** Runs after the page is arranged and before the loop starts (the boot window is open only then). */
    beforeStart?: (page: Page) => Promise<void> | void
}

function characters(db: Entry): Entry[] {
    return db.characters as Entry[]
}

/** Starts the loop of a store2 session over a reactive `DBState`, as the application runs it. */
async function startPage(db: Database, options: PageOptions = {}): Promise<Page> {
    const { beforeStart, live, ...kitOptions } = options
    h.db = (live ?? db) as unknown as Entry
    const k = await startStore2({ db, ...kitOptions })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    const { flushSync } = await import('svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    const page: Page = { w, k, db: h.db, stores, flush: flushSync }
    await beforeStart?.(page)
    w.start()
    await sleepReal(150)
    return page
}

/** Runs `action` and waits for the pass it causes; answers the unit types the store gained. */
async function commitAfter(page: Page, action: () => void): Promise<string[]> {
    await settled(page.w)
    const mark = page.k.memory.snapshot()
    await nextCommit(page.w, () => {
        action()
        page.flush()
    })
    return page.k.writtenSince(mark)
}

const small = () => buildSmall(4)

type PageMode = Parameters<World['pageMode']['setPageStorageMode']>[0]

/** A store2 page whose loop is not started: the store is seeded, the session is active and the page mode is `store2`. */
async function unstartedPage(): Promise<{ w: World, k: Store2Kit }> {
    const db = small()
    h.db = db as unknown as Entry
    const k = await startStore2({ db })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    return { w, k }
}

describe('saveDb: read-only returns first, an active save runs, every other page refuses', () => {
    /** A page whose store2 session was dropped again, with the page mode `mode`. */
    async function pageWithoutActiveSave(mode: PageMode): Promise<{ w: World, k: Store2Kit }> {
        const page = await unstartedPage()
        const { resetStore2SaveForTest } = await import('src/ts/storage/store2/saveActive')
        resetStore2SaveForTest()
        page.w.pageMode.setPageStorageMode(mode)
        return page
    }

    /** What `saveDb()` did within a moment: it rejected, it resolved, or it is still running. */
    async function outcomeOfSaveDb(w: World): Promise<Error | 'resolved' | 'pending'> {
        return Promise.race([
            w.api.saveDb().then(() => 'resolved' as const, (error: unknown) => error instanceof Error ? error : new Error(String(error))),
            sleepReal(1500).then(() => 'pending' as const),
        ])
    }

    function expectNoWrite({ w, k }: { w: World, k: Store2Kit }): void {
        expect(w.store.ops.filter(op => op.kind === 'write' || op.kind === 'delete')).toEqual([])
        expect(k.counted.writeCalls()).toBe(0)
    }

    test('reproducer: an unset page with no active save rejects naming the mode, and writes nothing', async () => {
        const page = await pageWithoutActiveSave({ kind: 'unset' })
        const outcome = await outcomeOfSaveDb(page.w)
        expect(outcome).toBeInstanceOf(Error)
        expect((outcome as Error).message).toMatch(/unset/)
        expectNoWrite(page)
    })

    test('reproducer: a store2 page after the active save was reset rejects naming the mode, and writes nothing', async () => {
        const page = await pageWithoutActiveSave({ kind: 'store2' })
        const outcome = await outcomeOfSaveDb(page.w)
        expect(outcome).toBeInstanceOf(Error)
        expect((outcome as Error).message).toMatch(/store2/)
        expectNoWrite(page)
    })

    test('guard: a read-only page resolves at once and writes nothing, whatever the active save', async () => {
        const page = await pageWithoutActiveSave({ kind: 'read-only', reason: 'backend-unavailable' })
        expect(await outcomeOfSaveDb(page.w)).toBe('resolved')
        expectNoWrite(page)
    })

    test('guard: an active save runs whatever the page mode says, so the dispatch tests no mode before it', async () => {
        const page = await startPage(small(), {
            beforeStart: ({ w }) => { w.pageMode.setPageStorageMode({ kind: 'unset' }) },
        })
        await commitAfter(page, () => {
            characters(page.db)[2].personality = 'saved by an active save on an unset page'
            page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
        })
        expect((await page.k.saved()).characters[2]).toMatchObject({ personality: 'saved by an active save on an unset page' })
    })
})

describe('new behaviour: the seam dispatches to the store2 loop only with an active session', () => {
    test('a session is active, saves go to the store2 backend and nothing is written to the byte store', async () => {
        const page = await startPage(small())
        const { getActiveStore2Save } = await import('src/ts/storage/store2/saveActive')
        expect(getActiveStore2Save()).not.toBeNull()
        await commitAfter(page, () => {
            characters(page.db)[2].personality = 'edited'
            page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
        })
        expect(page.k.counted.writeCalls()).toBeGreaterThan(0)
        expect(page.w.store.ops.filter(op => op.kind === 'write' || op.kind === 'delete')).toEqual([])
        expect((await page.k.saved()).characters[2]).toMatchObject({ personality: 'edited' })
        // The commit is announced to the other tabs with the epoch of the commit key.
        expect(h.broadcasts).toHaveLength(1)
        expect(h.broadcasts[0]).toMatchObject({ epoch: (await page.k.commitKey()).epoch })
    })
})

describe('new behaviour: every mark path reaches the encoder (the edit is in the store afterwards)', () => {
    test('1. an effect: a field of the selected character (6b)', async () => {
        const page = await startPage(small())
        await settled(page.w)
        page.stores.selectedCharID.set(0)
        page.flush()
        await commitAfter(page, () => {
            characters(page.db)[0].personality = 'selected edit'
        })
        expect((await page.k.saved()).characters[0]).toMatchObject({ personality: 'selected edit' })
    })

    test('2. the identity tracker: a replaced element', async () => {
        const page = await startPage(small())
        await commitAfter(page, () => {
            const replaced = JSON.parse(JSON.stringify(characters(page.db)[1])) as Entry
            replaced.personality = 'replaced element'
            characters(page.db)[1] = replaced
        })
        expect((await page.k.saved()).characters[1]).toMatchObject({ personality: 'replaced element' })
    })

    test('3. markCharacterForSave: an in-place edit of a character that is not selected', async () => {
        const page = await startPage(small())
        await commitAfter(page, () => {
            characters(page.db)[2].personality = 'explicitly marked'
            page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
        })
        expect((await page.k.saved()).characters[2]).toMatchObject({ personality: 'explicitly marked' })
    })

    test('4. the boot window: an import that wrote before it closed counts as unsaved work, and a pass runs for it', async () => {
        // A page's first-run effects ask for a pass of their own, so the boot window's answer shows only as one more
        // request than the same page makes without it.
        const plain = await startPage(small())
        const baseline = plain.w.api.getSaveMarkCount()
        worlds.parkAll()
        const page = await startPage(small(), {
            beforeStart: async () => {
                const { markBootWrite } = await import('src/ts/bootWindow')
                markBootWrite()
            },
        })
        expect(page.w.api.getSaveMarkCount()).toBe(baseline + 1)
    })
    test('5. the full-reload flag: every resident character is written', async () => {
        const page = await startPage(small())
        await commitAfter(page, () => {
            characters(page.db)[3].personality = 'whole-resident edit'
            page.w.api.requiresFullEncoderReload.state = true
            // A mark of an id no character holds only asks for a pass.
            page.w.marks.markCharacterForSave('no-such-character')
        })
        expect((await page.k.saved()).characters[3]).toMatchObject({ personality: 'whole-resident edit' })
        expect(page.w.api.requiresFullEncoderReload.state).toBe(false)
    })

    test('6. the live character check: a repair of the list sets the full-reload flag and the pass writes the repaired list', async () => {
        const page = await startPage(small())
        await settled(page.w)
        characters(page.db)[1].personality = 'edit beside a repair'
        ;(page.db.characters as unknown[]).push(null)
        page.flush()
        await until(async () => ((await page.k.saved()).characters[1] as unknown as Entry).personality === 'edit beside a repair', 'the repaired pass', 6000)
        expect((await page.k.saved()).characters).toHaveLength(4)
    })

    test.each([
        ['an empty list', []],
        ['null', null],
    ])('6b. the live character check: %s pushed into the live list is dropped, the selection keeps its character and the person is told once', async (_label, junk) => {
        const page = await startPage(small())
        await settled(page.w)
        const { alertToast } = await import('src/ts/alert')
        page.stores.selectedCharID.set(2)
        const told = vi.mocked(alertToast).mock.calls.length
        ;(page.db.characters as unknown[]).splice(1, 0, junk)
        page.flush()
        await until(() => !(page.db.characters as unknown[]).includes(junk), 'the entry to be dropped', 6000)
        await settled(page.w)
        expect(characters(page.db).map(c => c.chaId)).toEqual(small().characters.map(c => c.chaId))
        const { get } = await import('svelte/store')
        // The selected character moved up by the one entry that was dropped before it.
        expect(get(page.stores.selectedCharID)).toBe(1)
        expect(vi.mocked(alertToast).mock.calls.length).toBe(told + 1)
        expect((await page.k.saved()).characters).toHaveLength(4)
    })

    test('6c. the live character check: an unarchived character with no id is given a new id and the pass writes it', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const added = JSON.parse(JSON.stringify(characters(page.db)[0])) as Entry
        added.name = 'added without an id'
        added.chaId = ''
        ;(page.db.characters as unknown[]).push(added)
        page.flush()
        await until(() => typeof characters(page.db)[4].chaId === 'string' && characters(page.db)[4].chaId !== '', 'the character to get an id', 6000)
        await settled(page.w)
        expect(characters(page.db)[4].chaId).toMatch(/^[0-9a-f-]{36}$/)
        expect((await page.k.saved()).characters).toHaveLength(5)
    })

    test('7. save now: a request ends the debounce and the pass runs at once', async () => {
        const page = await startPage(small())
        await settled(page.w)
        characters(page.db)[2].personality = 'requested now'
        page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
        page.w.api.requestSaveNow()
        // Well inside the 500 ms debounce.
        await until(async () => ((await page.k.saved()).characters[2] as unknown as Entry).personality === 'requested now', 'the immediate pass', 300)
    })
})

describe('ported rows: save-clean, commit callbacks and the character order on a store2 page', () => {
    const unflushedCommits = { on: false }
    const commitHold: { gate: Promise<void> | null, held: number } = { gate: null, held: 0 }

    beforeEach(() => {
        unflushedCommits.on = false
        commitHold.gate = null
        commitHold.held = 0
    })

    test('guard: a callback registered for the next commit is not called by a failed pass, the page is not clean meanwhile, and the pass that commits calls it once', async () => {
        const page = await startPage(small(), {
            hooks: { flushed: (name) => name === 'commitOrdinary' && unflushedCommits.on ? false : undefined },
        })
        await settled(page.w)
        const { saveFailureStore } = await import('src/ts/storage/store2/saveFailure')
        const { get } = await import('svelte/store')
        const callback = vi.fn()
        unflushedCommits.on = true
        page.w.api.afterNextSaveCommit(callback)
        characters(page.db)[0].personality = 'unflushed edit'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        await until(() => get(saveFailureStore) !== null, 'the recorded failure', 20000)
        expect(callback).not.toHaveBeenCalled()
        expect(page.w.api.isSaveClean()).toBe(false)

        unflushedCommits.on = false
        await until(() => page.w.api.isSaveClean(), 'a clean page after the retry', 20000)
        expect(callback).toHaveBeenCalledTimes(1)
        expect((await page.k.saved()).characters[0]).toMatchObject({ personality: 'unflushed edit' })
        characters(page.db)[0].personality = 'a later edit'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        await settled(page.w)
        expect(callback).toHaveBeenCalledTimes(1)
    })

    // A commit that throws before it applies takes the failed-pass path, which folds the pass's snapshot back into the
    // live marks; without the fold-back the retry has nothing to save and the edit never reaches the store.
    test('guard: an edit whose commit throws before it applies is folded back into the marks and saved by the retry', async () => {
        const failures = { left: 0 }
        const page = await startPage(small(), {
            hooks: {
                before: (name) => {
                    if (name === 'commitOrdinary' && failures.left > 0) {
                        failures.left -= 1
                        throw new Error('commit fault')
                    }
                },
            },
        })
        await settled(page.w)
        failures.left = 1
        // The tracker keeps its first character mark after a snapshot, so the second one is what only the fold-back restores.
        characters(page.db)[1].personality = 'first mark'
        page.w.marks.markCharacterForSave(characters(page.db)[1].chaId)
        characters(page.db)[2].personality = 'folded back edit'
        page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
        await until(async () => ((await page.k.saved()).characters[2] as unknown as Entry).personality === 'folded back edit', 'the retry that saves the edit', 20000)
        expect(failures.left).toBe(0)
    })

    test('guard: an edit marked while a commit is in flight is not clean when that commit lands, only after the next pass commits it', async () => {
        const page = await startPage(small(), {
            hooks: {
                before: async (name) => {
                    if (name === 'commitOrdinary' && commitHold.gate !== null) {
                        commitHold.held += 1
                        await commitHold.gate
                    }
                },
            },
        })
        await settled(page.w)
        const commitCalls = () => page.k.counted.writes.filter(write => write.call === 'commitOrdinary').length
        const before = commitCalls()
        let release: () => void = () => {}
        commitHold.gate = new Promise<void>((resolve) => { release = resolve })
        characters(page.db)[2].personality = 'in flight'
        page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
        await until(() => commitHold.held === 1, 'the held commit', 6000)
        expect(page.w.api.isSaveClean()).toBe(false)

        characters(page.db)[2].personality = 'edited during the commit'
        page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
        commitHold.gate = null
        release()
        let cleanBeforeSecondCommit = false
        const sampler = setInterval(() => {
            if (page.w.api.isSaveClean() && commitCalls() < before + 2) {
                cleanBeforeSecondCommit = true
            }
        }, 1)
        try {
            await until(() => page.w.api.isSaveClean() && commitCalls() >= before + 2, 'a clean page after the second commit', 20000)
        } finally {
            clearInterval(sampler)
        }
        expect(cleanBeforeSecondCommit).toBe(false)
        expect(((await page.k.saved()).characters[2] as unknown as Entry).personality).toBe('edited during the commit')
    })

    test('guard: the page is not clean while a full encoder reload is requested', async () => {
        const page = await startPage(small())
        await settled(page.w)
        expect(page.w.api.isSaveClean()).toBe(true)
        page.w.api.requiresFullEncoderReload.state = true
        expect(page.w.api.isSaveClean()).toBe(false)
        page.w.api.requiresFullEncoderReload.state = false
        expect(page.w.api.isSaveClean()).toBe(true)
    })

    test('guard: requestSaveNow before the loop has installed its scheduler counts no mark and writes nothing', async () => {
        const { w, k } = await unstartedPage()
        const marks = w.api.getSaveMarkCount()
        const writes = k.counted.writeCalls()
        expect(() => w.api.requestSaveNow()).not.toThrow()
        await sleepReal(50)
        expect(w.api.getSaveMarkCount()).toBe(marks)
        expect(k.counted.writeCalls()).toBe(writes)
        worlds.parkAll()
    })

    test('guard: a Symbol id of a character is never appended to the order, and the order stays usable', async () => {
        const page = await startPage(small())
        const plain = small()
        ;(plain.characters[1] as unknown as Entry).chaId = Symbol('id')
        expect(() => page.w.api.checkCharOrder(plain)).not.toThrow()
        expect(() => page.w.api.checkCharOrder(plain)).not.toThrow()
        expect((plain.characterOrder as unknown[]).every((item) => typeof item === 'string')).toBe(true)
        expect(plain.characterOrder).toHaveLength(3)
    })

    test('guard: entries of the order that are neither an id nor a folder with a list are skipped, not a crash', async () => {
        const page = await startPage(small())
        const plain = small()
        const ids = plain.characters.map((entry) => entry.chaId)
        plain.characterOrder = [{}, 5, { id: 'F', name: 'F', data: 'not a list' }, ids[0]] as unknown as Database['characterOrder']
        expect(() => page.w.api.checkCharOrder(plain)).not.toThrow()
        expect(plain.characterOrder).toEqual(ids)
    })

    test('guard: a well-formed list is not touched, and a mark saves exactly the marked character', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const list = page.db.characters
        const before = [...characters(page.db)]
        const mark = page.k.memory.snapshot()
        await nextCommit(page.w, () => {
            characters(page.db)[2].personality = 'marked edit'
            page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
            page.flush()
        })
        expect(page.db.characters).toBe(list)
        expect(characters(page.db).every((entry, index) => entry === before[index])).toBe(true)
        expect(page.k.writtenSince(mark)).toEqual(['characterCore', 'manifest', 'shard'])
    })
})

describe('new behaviour: the hide path saves the last edit', () => {
    test('an edit made before the page is hidden is saved at once, and the modules are carried', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const { installSaveOnHide } = await import('src/ts/process/saveOnHide')
        const chaId = String(characters(page.db)[2].chaId)
        const streams: ActiveStream[] = [{ chaId, replyChatId: 'reply' }]
        const doc = { addEventListener: vi.fn(), removeEventListener: vi.fn(), visibilityState: 'hidden' as DocumentVisibilityState }
        const handlers: EventListenerOrEventListenerObject[] = []
        const win = { addEventListener: (_type: string, handler: EventListenerOrEventListenerObject) => { handlers.push(handler) }, removeEventListener: vi.fn() }
        installSaveOnHide({
            doc,
            win,
            kinds: () => ['chat'],
            streams: () => streams,
            unsaved: page.w.api.hasUnsavedSaveMarks,
            mark: page.w.marks.markCharacterForSave,
            saveNow: page.w.api.requestSaveNow,
        })
        const mark = page.k.memory.snapshot()
        // The reply streamed so far: an in-place edit of a character that is not selected, with no mark of its own.
        characters(page.db)[2].personality = 'last words'
        page.flush()
        ;(handlers[0] as EventListener)(new Event('pagehide'))
        // Well inside the 500 ms debounce.
        await until(async () => ((await page.k.saved()).characters[2] as unknown as Entry).personality === 'last words', 'the pass at hide', 300)
        // Guard: the pass carried the modules (no module effect flagged them), so only the character and its shard changed.
        expect(page.k.writtenSince(mark)).toEqual(['characterCore', 'manifest', 'shard'])
    })
})

/** Makes `document.visibilityState` read `hidden` until the returned function is called. */
function hideDocument(): () => void {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    return () => { delete (document as { visibilityState?: unknown }).visibilityState }
}

describe('new behaviour: the page hide saves an unsaved edit with no chat in flight', () => {
    test('reproducer: an edit marked just before pagehide is saved inside the debounce', async () => {
        const page = await startPage(small())
        await settled(page.w)
        // Installed before the edit: nothing awaits between the mark and the hide, so the debounce cannot run first.
        const { startSaveOnHide } = await import('src/ts/process/saveOnHide')
        const stop = startSaveOnHide()
        try {
            characters(page.db)[2].personality = 'hidden edit'
            page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
            page.flush()
            window.dispatchEvent(new Event('pagehide'))
            // Well inside the 500 ms debounce.
            await until(async () => ((await page.k.saved()).characters[2] as unknown as Entry).personality === 'hidden edit', 'the pass at hide', 300)
        } finally {
            stop()
        }
    })

    test('guard: a hide with nothing unsaved leaves the mark count and the store alone', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const { startSaveOnHide } = await import('src/ts/process/saveOnHide')
        const stop = startSaveOnHide()
        try {
            const marks = page.w.api.getSaveMarkCount()
            const writes = page.k.counted.writeCalls()
            window.dispatchEvent(new Event('pagehide'))
            await sleepReal(200)
            expect(page.w.api.getSaveMarkCount()).toBe(marks)
            expect(page.w.api.isSaveClean()).toBe(true)
            expect(page.k.counted.writeCalls()).toBe(writes)
        } finally {
            stop()
        }
    })

    test('guard: a hide while only the first-run debounce is pending does not count as a save request', async () => {
        // The page's first-run effects start a debounce that marks nothing dirty; the hide must not turn it into one.
        const page = await startPage(small())
        const { startSaveOnHide } = await import('src/ts/process/saveOnHide')
        const stop = startSaveOnHide()
        try {
            expect(page.w.api.hasUnsavedSaveMarks()).toBe(false)
            expect(page.w.api.isSaveClean()).toBe(false)
            const marks = page.w.api.getSaveMarkCount()
            window.dispatchEvent(new Event('pagehide'))
            expect(page.w.api.getSaveMarkCount()).toBe(marks)
        } finally {
            stop()
        }
    })

    test('visibilitychange then pagehide with one edit make one commit that carries it, and nothing is written after', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const { startSaveOnHide } = await import('src/ts/process/saveOnHide')
        const stop = startSaveOnHide()
        const show = hideDocument()
        try {
            const before = page.k.counted.writes.length
            characters(page.db)[2].personality = 'twice hidden'
            page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
            page.flush()
            document.dispatchEvent(new Event('visibilitychange'))
            window.dispatchEvent(new Event('pagehide'))
            await until(async () => ((await page.k.saved()).characters[2] as unknown as Entry).personality === 'twice hidden', 'the pass at hide', 300)
            await settled(page.w)
            const afterCommit = page.k.counted.writes.length
            await sleepReal(700)
            const { COMMIT_KEY } = await import('src/ts/storage/store2/format/keys')
            const commits = page.k.counted.writes.slice(before).filter(write => write.key === COMMIT_KEY)
            expect(commits).toHaveLength(1)
            expect(page.k.counted.writes.length).toBe(afterCommit)
        } finally {
            show()
            stop()
        }
    })

    test('guard: the unsaved state is false before the loop starts, true from a mark until the snapshot that took it, and false after', async () => {
        const unstarted = await unstartedPage()
        expect(unstarted.w.api.hasUnsavedSaveMarks()).toBe(false)
        expect(unstarted.w.api.isSaveClean()).toBe(false)
        worlds.parkAll()

        const page = await startPage(small())
        await settled(page.w)
        expect(page.w.api.hasUnsavedSaveMarks()).toBe(false)
        await nextCommit(page.w, () => {
            characters(page.db)[2].personality = 'unsaved then saved'
            page.w.marks.markCharacterForSave(characters(page.db)[2].chaId)
            expect(page.w.api.hasUnsavedSaveMarks()).toBe(true)
        })
        expect(page.w.api.hasUnsavedSaveMarks()).toBe(false)
    })

    test('guard: a read-only page never reports unsaved edits', async () => {
        h.db = makeDb('base', ['alpha', 'beta'])
        const w = await worlds.startWorld({ legacyReadOnly: true })
        h.db!.mainPrompt = 'edited'
        w.marks.markCharacterForSave('alpha')
        expect(w.api.hasUnsavedSaveMarks()).toBe(false)
    })
})

/** Counts the idle net's verdict calls and its slots (one `netScan` each) on the encoder the loop runs. */
function watchNet(page: Page): { verdicts: string[], scans: () => number } {
    const encoder = page.k.encoder
    const verdicts: string[] = []
    let scans = 0
    const realVerdict = encoder.verdictOfYielding.bind(encoder)
    const realScan = encoder.netScan.bind(encoder)
    encoder.verdictOfYielding = async (slot, pause) => {
        verdicts.push(String((slot as { chaId?: unknown }).chaId))
        return realVerdict(slot, pause)
    }
    encoder.netScan = (scanned, trust) => {
        scans += 1
        return realScan(scanned, trust)
    }
    return { verdicts, scans: () => scans }
}

describe('new behaviour: the net backstop on the real port (hidden page and Back)', () => {
    const idleNet = { intervalMs: 100, moduleIntervalMs: 1_000_000_000, backstopMs: 30_000 }

    /** Waits until every resident has been verdicted once and then at least two slots passed with no further verdict: the skip is live. */
    async function reachSkipControl(page: Page, watch: ReturnType<typeof watchNet>): Promise<void> {
        const residents = characters(page.db).length
        await until(() => watch.verdicts.length >= residents, 'every resident verdicted once', 20_000)
        const verdicts = watch.verdicts.length
        const scans = watch.scans()
        await until(() => watch.scans() >= scans + 2, 'two slots to pass', 20_000)
        expect(watch.verdicts.length).toBe(verdicts)
    }

    test('the page reports hidden with no event: the next turns verdict every resident although their clocks are fresh', async () => {
        let watch: ReturnType<typeof watchNet> | null = null
        const page = await startPage(small(), { idleNet, beforeStart: (started) => { watch = watchNet(started) } })
        const net = watch as unknown as ReturnType<typeof watchNet>
        await reachSkipControl(page, net)
        const show = hideDocument()
        try {
            const before = net.verdicts.length
            await until(() => net.verdicts.length >= before + characters(page.db).length, 'a verdict for every resident while hidden', 20_000)
            expect(new Set(net.verdicts.slice(before)).size).toBe(characters(page.db).length)
        } finally {
            show()
        }
    })

    test('the Back press on a clean page sweeps the net: every resident is verdicted at its next turn, and the page is not dirtied', async () => {
        let watch: ReturnType<typeof watchNet> | null = null
        const page = await startPage(small(), { idleNet, beforeStart: (started) => { watch = watchNet(started) } })
        const net = watch as unknown as ReturnType<typeof watchNet>
        await reachSkipControl(page, net)
        await settled(page.w)
        const { flushPageBeforeLeaving } = await import('src/ts/process/saveOnHide')
        const marks = page.w.api.getSaveMarkCount()
        const before = net.verdicts.length
        flushPageBeforeLeaving()
        expect(page.w.api.getSaveMarkCount()).toBe(marks)
        expect(page.w.api.hasUnsavedSaveMarks()).toBe(false)
        await until(() => net.verdicts.length >= before + characters(page.db).length, 'a verdict for every resident after the sweep', 20_000)
        expect(new Set(net.verdicts.slice(before)).size).toBe(characters(page.db).length)
        expect(page.w.api.getSaveMarkCount()).toBe(marks)
        expect(page.w.api.hasUnsavedSaveMarks()).toBe(false)
        // The request is taken once: the clocks set by the sweep's verdicts are fresh again and the next slots skip.
        const verdicts = net.verdicts.length
        const scans = net.scans()
        await until(() => net.scans() >= scans + 2, 'two slots to pass after the sweep', 20_000)
        expect(net.verdicts.length).toBe(verdicts)
    })
})

describe('new behaviour: the reply hold on the real port', () => {
    async function storedPersonality(page: Page, index: number): Promise<unknown> {
        return ((await page.k.saved()).characters[index] as unknown as Entry).personality
    }

    test('a registered owner is not verdicted for two rotations; after removal a marked pass writes its edit', async () => {
        let watch: ReturnType<typeof watchNet> | null = null
        const idleNet = { intervalMs: 100, moduleIntervalMs: 1_000_000_000, backstopMs: 0 }
        const page = await startPage(small(), { idleNet, beforeStart: (started) => { watch = watchNet(started) } })
        const net = watch as unknown as ReturnType<typeof watchNet>
        await until(() => net.verdicts.length >= characters(page.db).length, 'every resident verdicted once', 20_000)
        await settled(page.w)
        const { addActiveStream } = await import('src/ts/process/activeStreams')
        const id = String(characters(page.db)[2].chaId)
        const remove = addActiveStream({ chaId: id, replyChatId: 'reply' })
        try {
            // Not the selected character: an in-place edit raises no mark.
            characters(page.db)[2].personality = 'held on the real page'
            page.flush()
            const before = net.verdicts.length
            const scans = net.scans()
            await until(() => net.scans() >= scans + 2 * characters(page.db).length, 'two rotations', 20_000)
            expect(net.verdicts.slice(before)).not.toContain(id)
            expect(await storedPersonality(page, 2)).not.toBe('held on the real page')
        } finally {
            remove()
        }
        page.w.marks.markCharacterForSave(id)
        await until(async () => await storedPersonality(page, 2) === 'held on the real page', 'the marked pass after the stream', 2_000)
    })

    test('the leave flush writes a held owner while marks keep restarting the debounce', async () => {
        const idleNet = { intervalMs: 100, moduleIntervalMs: 1_000_000_000, backstopMs: 30_000 }
        const page = await startPage(small(), { idleNet })
        await settled(page.w)
        const { addActiveStream } = await import('src/ts/process/activeStreams')
        const { flushPageBeforeLeaving } = await import('src/ts/process/saveOnHide')
        const id = String(characters(page.db)[2].chaId)
        const remove = addActiveStream({ chaId: id, replyChatId: 'reply' })
        page.w.marks.markCharacterForSave(id)
        await settled(page.w)
        const timer = setInterval(() => page.w.marks.markCharacterForSave(id), 100)
        try {
            characters(page.db)[2].personality = 'leaving mid-stream'
            page.w.marks.markCharacterForSave(id)
            page.flush()
            flushPageBeforeLeaving()
            await until(async () => await storedPersonality(page, 2) === 'leaving mid-stream', 'the leave flush', 2_000)
        } finally {
            clearInterval(timer)
            remove()
        }
    })
})

describe('new behaviour: a no-change pass writes nothing', () => {
    test('a mark with no edit commits no unit and no commit key, and callbacks still fire', async () => {
        const page = await startPage(small())
        await settled(page.w)
        page.k.counted.reset()
        await nextCommit(page.w, () => page.w.marks.markCharacterForSave(characters(page.db)[1].chaId))
        expect(page.k.counted.writeCalls()).toBe(0)
        expect(h.broadcasts).toEqual([])
    })
})

describe('guard: dependency closure through the real loop, each field changes the expected units and nothing else', () => {
    const cases: Array<[string, (db: Entry) => void, string[]]> = [
        ['a preset (6a is not a config-only mapping)', db => { ((db.botPresets as Entry[])[1]).temperature = 999 }, ['manifest', 'preset']],
        ['pluginV2', db => { ((db.pluginV2 as Entry[])[0]).enabled = false }, ['manifest', 'plugin']],
        ['plugins', db => { ((db.plugins as Entry[])[1]).version = 9 }, ['manifest', 'plugin']],
        ['characterOrder', db => { (db.characterOrder as string[]).reverse() }, ['manifest', 'order']],
        ['statics', db => { db.statics = { messages: 99 } }, ['manifest', 'statics']],
        ['loadouts', db => { db.loadouts = [{ name: 'one' }] }, ['loadouts', 'manifest']],
        ['a plugin storage value', db => { ((db.pluginCustomStorage as Entry)['plugin-3'] as Entry).counter = 77 }, ['manifest', 'pluginStorageBucket', 'pluginStorageValue']],
        ['a config field', db => { db.username = 'Someone Else' }, ['configRoot', 'manifest']],
        ['a module (flagged by its effect)', db => { ((db.modules as Entry[])[1]).description = 'flagged edit' }, ['manifest', 'module', 'moduleBucket']],
    ]
    test.each(cases)('%s', async (_label, mutate, expected) => {
        const page = await startPage(small())
        const written = await commitAfter(page, () => mutate(page.db))
        expect(written).toEqual(expected)
    })

    const owned: Array<[string, (character: Entry) => void, string[]]> = [
        ['a character core field', character => { character.personality = 'new personality' }, ['characterCore', 'manifest', 'shard']],
        ['a lore entry', character => { ((character.globalLore as Entry[])[0]).content = 'new lore' }, ['lore', 'manifest', 'shard']],
        ['a script', character => { character.customscript = [{ comment: 'x', in: 'a', out: 'b', type: 'editinput' }] }, ['manifest', 'scripts', 'shard']],
        ['a chat message', character => { ((((character.chats as Entry[])[0]).message as Entry[])[0]).data = 'edited message' }, ['chatChunk', 'manifest', 'shard']],
        ['a chat core field', character => { (character.chats as Entry[])[0].note = 'a note' }, ['chatCore', 'manifest', 'shard']],
    ]
    test.each(owned)('a marked character: %s', async (_label, mutate, expected) => {
        const page = await startPage(small())
        const written = await commitAfter(page, () => {
            mutate(characters(page.db)[0])
            page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        })
        expect(written).toEqual(expected)
    })

    test('a chat lore entry written through the Studio chat writer saves the chat core unit', async () => {
        const page = await startPage(small())
        // The setters are loaded inside the page's module graph, so they write the page's reactive database.
        const { applyChatWrites } = await import('src/ts/studio/edit/studioSetters')
        const chat = (characters(page.db)[0].chats as Entry[])[0]
        const written = await commitAfter(page, () => {
            applyChatWrites(chat as never, [{ op: 'objInsert', list: 'lore', index: 0, entry: { id: 'lore-1', key: 'k', comment: 'c', content: 'chat lore', mode: 'normal', insertorder: 100, alwaysActive: false, selective: false } }])
            page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        })
        expect(written).toEqual(['chatCore', 'manifest', 'shard'])
        expect(JSON.stringify(chat.localLore)).toContain('chat lore')
    })
    test('a stub\'s trashTime writes its shard and the manifest and encodes no character', async () => {
        const db = small()
        const live = JSON.parse(JSON.stringify(db)) as Database
        const source = JSON.parse(JSON.stringify(characters(live as unknown as Entry)[1])) as Entry
        characters(live as unknown as Entry)[1] = buildColdStub(source as unknown as character, 'unit-key', ['chat-a']) as unknown as Entry
        const page = await startPage(db, {
            live,
            // The stub names the entity the seeded tree holds for the character, which is the only stub a pass carries.
            beforeStart: (started) => {
                const stub = characters(started.db)[1]
                stub.coldstorage = started.k.context.previous.entities.get(`${String(stub.chaId)}#0`)
            },
        })
        const written = await commitAfter(page, () => {
            characters(page.db)[1].trashTime = 1234
            page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        })
        expect(written).toEqual(['manifest', 'shard'])
    })
})
describe('new behaviour: a stub that shares its id with a resident character', () => {
    async function sharedPage(loadStub: (chaId: string) => Promise<boolean>): Promise<Page> {
        const db = small()
        const live = JSON.parse(JSON.stringify(db)) as Database
        const full = JSON.parse(JSON.stringify(characters(live as unknown as Entry)[1])) as Entry
        const slots = characters(live as unknown as Entry)
        slots[1] = buildColdStub(full as unknown as character, 'unit-key', ['chat-a']) as unknown as Entry
        slots.push(JSON.parse(JSON.stringify(full)) as Entry)
        const holder: { page: Page | null } = { page: null }
        holder.page = await startPage(db, {
            live,
            loadStub: async (chaId) => {
                const loaded = await loadStub(chaId)
                if (loaded && holder.page !== null) {
                    characters(holder.page.db)[1] = JSON.parse(JSON.stringify(full)) as Entry
                }
                return loaded
            },
        })
        return holder.page
    }

    test('the stub is loaded and the retried pass saves', async () => {
        const loaded: string[] = []
        const page = await sharedPage(async (chaId) => { loaded.push(chaId); return true })
        await commitAfter(page, () => {
            characters(page.db)[0].personality = 'saved with the retry'
            page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        })
        expect(loaded.length).toBeGreaterThanOrEqual(1)
        expect((await page.k.saved()).characters[0]).toMatchObject({ personality: 'saved with the retry' })
    })

    // Compatibility guard (it also holds on the red base, where the verdict already exists): the put-back leaves a shared id
    // alone twice over. The engine refuses a chaId with two holders (`characterPutBackStore2.svelte.test.ts`), and the
    // verdict answers `unknown` for an id whose handle `#1` the acknowledged encoding holds.
    test('after the retry saved both holders, the verdict is unknown for each, so neither could be unloaded', async () => {
        const page = await sharedPage(async () => true)
        await commitAfter(page, () => {
            characters(page.db)[0].personality = 'saved with the retry'
            page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        })
        const shared = characters(page.db)[1].chaId
        const holders = characters(page.db).filter((slot) => slot.chaId === shared)

        expect(holders.length).toBe(2)
        expect(page.k.residency.verdict(holders[0] as unknown as character)).toBe('unknown')
        expect(page.k.residency.verdict(holders[1] as unknown as character)).toBe('unknown')
    })

    test('a stub that stays unloaded blocks the save and the person is told through the save-failure path', async () => {
        const page = await sharedPage(async () => false)
        const { alertError, alertToast } = await import('src/ts/alert')
        characters(page.db)[0].personality = 'blocked edit'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        await until(() => vi.mocked(alertError).mock.calls.length >= 1, 'the error alert after the fifth failed pass', 8000)
        expect(vi.mocked(alertToast)).toHaveBeenCalledWith('Failed to save data, retrying…')
        expect(String(vi.mocked(alertError).mock.calls[0][0])).toContain('held by more than one character')
        expect(page.k.counted.writeCalls()).toBe(0)
    })
})

describe('new behaviour: a commit the storage could not confirm is reported in plain words with the technical text apart', () => {
    test('the toast at the first failure and, after the fifth, an error alert whose sub-message carries the technical text', async () => {
        const page = await startPage(small(), {
            // The backend reports every commit as written but not flushed: the loop's own not-flushed route, not a thrown error.
            hooks: { flushed: (name) => name === 'commitOrdinary' ? false : undefined },
        })
        const { alertToast, alertStore } = await import('src/ts/alert')
        const { language } = await import('src/lang')
        const setAlert = vi.spyOn(alertStore, 'set')
        characters(page.db)[0].personality = 'unflushed edit'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        await until(() => setAlert.mock.calls.some(([alert]) => alert.type === 'error'), 'the error alert after the fifth failed pass', 20000)
        expect(vi.mocked(alertToast)).toHaveBeenCalledWith(language.saveNotFlushed)
        const shown = setAlert.mock.calls.map(([alert]) => alert).find((alert) => alert.type === 'error')
        expect(shown).toMatchObject({ type: 'error', msg: language.saveNotFlushed })
        expect(shown?.submsg).toContain('did not confirm')
    })
})
describe('new behaviour: a body the Node server refuses as too large stops this tab and tells the person', () => {
    const REFUSED_BYTES = 3 * 1024 * 1024

    /** A page whose backend refuses the first write once `gate.on` is set; the seed is written before that. */
    async function pageThatRefuses(): Promise<{ page: Page, gate: { on: boolean } }> {
        const gate = { on: false }
        const page = await startPage(small(), {
            kind: 'node',
            // The committer of the kit belongs to this file's module graph and sorts a backend error with instanceof;
            // the loop runs in the world's graph. The page gets a committer of its own graph, so both agree on the class.
            beforeStart: async ({ k }) => {
                const { createCommitter } = await import('src/ts/storage/store2/commit')
                k.context.session = { ...k.context.session, committer: createCommitter(k.counted.backend, { owner: k.committer.owner, env: k.context.env }) }
            },
            hooks: {
                before: async (name) => {
                    if (!gate.on || (name !== 'commitOrdinary' && name !== 'putUnit')) {
                        return
                    }
                    // The error class of the page's own module graph: the loop recognises the refusal with instanceof.
                    const { Store2PayloadTooLargeError } = await import('src/ts/storage/store2/backend/errors')
                    const { UNIT_TYPE } = await import('src/ts/storage/store2/format')
                    throw new Store2PayloadTooLargeError('The Node server answered 413.', 'store2/example', REFUSED_BYTES, UNIT_TYPE.chatChunk)
                },
            },
        })
        await settled(page.w)
        return { page, gate }
    }

    test('a refused body stops saving with the size message, and the page stays unsaved without another write', async () => {
        const { page, gate } = await pageThatRefuses()
        const { alertToast } = await import('src/ts/alert')
        const { language } = await import('src/lang')
        const { NODE_BODY_LIMIT_BYTES } = await import('src/ts/storage/nodeBodyLimit')
        const { storeAssetLimitBytes } = await import('src/ts/storage/assetLimit')
        const { get } = await import('svelte/store')
        gate.on = true
        characters(page.db)[0].personality = 'too large to send'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        await until(() => get(page.stores.savingStoppedReason) === 'too-large', 'the saving stop', 8000)
        const label = language.saveUnitLabel('chatPart', REFUSED_BYTES)
        expect(vi.mocked(alertToast)).toHaveBeenCalledWith(language.savingStoppedTooLargeBlockMessage(label, NODE_BODY_LIMIT_BYTES, storeAssetLimitBytes()))
        expect(page.w.api.isSaveClean()).toBe(false)
        const writes = page.k.counted.writeCalls()
        await sleepReal(300)
        expect(page.k.counted.writeCalls()).toBe(writes)
    })
})

describe('new behaviour: the save-failure store records save-pass failures only', () => {
    async function storeValue(): Promise<unknown> {
        const { saveFailureStore } = await import('src/ts/storage/store2/saveFailure')
        const { get } = await import('svelte/store')
        return get(saveFailureStore)
    }

    test('a failed save pass sets the class and the counted attempt', async () => {
        const page = await startPage(small(), {
            hooks: { flushed: (name) => name === 'commitOrdinary' ? false : undefined },
        })
        expect(await storeValue()).toBeNull()
        characters(page.db)[0].personality = 'unflushed edit'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        await until(async () => (await storeValue()) !== null, 'the recorded failure', 20000)
        expect(await storeValue()).toMatchObject({ class: 'not-flushed' })
        const { attempts } = (await storeValue()) as { attempts: number }
        expect(attempts).toBeGreaterThanOrEqual(1)
    })

    test('the next saved pass clears it', async () => {
        const gate = { unflushed: true }
        const page = await startPage(small(), {
            hooks: { flushed: (name) => name === 'commitOrdinary' && gate.unflushed ? false : undefined },
        })
        characters(page.db)[0].personality = 'unflushed edit'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        await until(async () => (await storeValue()) !== null, 'the recorded failure', 20000)
        gate.unflushed = false
        await until(async () => (await storeValue()) === null, 'the clearing saved pass', 20000)
    })

    test('a throw of the peer hand-off handler is shown but never recorded', async () => {
        const peer = createPeerDouble('export-first')
        peer.exportFails = true
        const page = await startPage(small(), { kind: 'node', peer })
        await settled(page.w)
        const { alertError } = await import('src/ts/alert')
        const key = await peerCommit(page.k, (peerDb) => { (peerDb.characters as unknown as Entry[])[3].personality = 'the peer edit' })
        characters(page.db)[0].personality = 'my edit'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        h.channels.at(-1)!.onmessage?.({ data: { sessionID: 'a peer tab', epoch: key.epoch } })
        await until(() => vi.mocked(alertError).mock.calls.length >= 1, 'the failure shown for the export throw', 8000)
        expect(page.k.peer.exports.length).toBeGreaterThanOrEqual(1)
        expect(await storeValue()).toBeNull()
    })
})

describe('new behaviour: a peer\'s commit parks the page and the person decides', () => {
    function broadcastFromPeer(epoch: string | null) {
        h.channels.at(-1)!.onmessage?.({ data: epoch === null ? 'a peer tab' : { sessionID: 'a peer tab', epoch } })
    }

    test('with unsaved edits: Reload is first and the default, and Save mine is offered', async () => {
        const page = await startPage(small(), { peer: createPeerDouble('reload') })
        await settled(page.w)
        const key = await peerCommit(page.k, (peerDb) => { (peerDb.characters as unknown as Entry[])[3].personality = 'the peer edit' })
        characters(page.db)[0].personality = 'my edit'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        broadcastFromPeer(key.epoch)
        await until(() => page.k.peer.asked.length >= 1, 'the prompt', 6000)
        expect(page.k.peer.asked[0]).toMatchObject({ reason: 'peer-commit', unsaved: true, offers: ['reload', 'save-mine'] })
        await until(() => page.k.peer.reloads === 1, 'the reload', 4000)
        expect(page.k.counted.writeCalls()).toBe(0)
    })

    test('without unsaved edits: the page is told once and offered the reload action', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const key = await peerCommit(page.k, (peerDb) => { (peerDb.characters as unknown as Entry[])[3].personality = 'the peer edit' })
        broadcastFromPeer(key.epoch)
        await until(() => page.k.peer.clean.length >= 1, 'the notice', 6000)
        expect(page.k.peer.clean[0]).toMatchObject({ unsaved: false, offers: ['reload'] })
        expect(page.k.peer.asked).toEqual([])
    })

    test('typed text is reported as drafts and never as a dirty edit: the page asks nothing and the live state follows the registrations', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const key = await peerCommit(page.k, (peerDb) => { (peerDb.characters as unknown as Entry[])[3].personality = 'the peer edit' })
        broadcastFromPeer(key.epoch)
        await until(() => page.k.peer.clean.length >= 1, 'the notice', 6000)
        const live = page.k.peer.live[0]
        // The page's module graph is rebuilt per test, so the registry is imported after the page started.
        const { COMPOSER_DRAFT_KIND, registerDraft, unregisterDraft } = await import('src/ts/localDrafts')
        expect(live()).toEqual({ parked: true, dirty: false, drafts: false })
        registerDraft('composer-under-test', COMPOSER_DRAFT_KIND)
        try {
            expect(live()).toEqual({ parked: true, dirty: false, drafts: true })
            // Several loop iterations later the draft has still not routed the tab to the unsaved question.
            await sleepReal(60)
            expect(page.k.peer.asked).toEqual([])
        } finally {
            unregisterDraft('composer-under-test')
        }
        expect(live()).toEqual({ parked: true, dirty: false, drafts: false })
    })

    test('on Node: Reload or export this tab first, never Save mine', async () => {
        const page = await startPage(small(), { kind: 'node' })
        await settled(page.w)
        const key = await peerCommit(page.k, (peerDb) => { (peerDb.characters as unknown as Entry[])[3].personality = 'the peer edit' })
        characters(page.db)[0].personality = 'my edit'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        broadcastFromPeer(key.epoch)
        await until(() => page.k.peer.asked.length >= 1, 'the prompt', 6000)
        expect(page.k.peer.asked[0].offers).toEqual(['reload', 'export-first'])
    })
})

describe('new behaviour: a character that cannot be saved is skipped, noticed once, and keeps the page not clean', () => {
    const unreadable = (): Entry => ({ toJSON() { throw new Error('toJSON fault') } })

    async function toastsOf(message: string): Promise<number> {
        const { alertToast } = await import('src/ts/alert')
        return vi.mocked(alertToast).mock.calls.filter(([shown]) => shown === message).length
    }

    test('reproducer: the rest is saved, one notice says the latest changes are lost on close, the page is not clean until it is fixed', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const { alertError } = await import('src/ts/alert')
        const offender = characters(page.db)[1]
        const saved = String(characters(page.db)[1].personality)

        await nextCommit(page.w, () => {
            offender.personality = unreadable()
            characters(page.db)[2].personality = 'edited next to the unsavable one'
            page.w.marks.markCharacterForSave(String(offender.chaId))
            page.w.marks.markCharacterForSave(String(characters(page.db)[2].chaId))
            page.flush()
        }, false)
        const { language } = await import('src/lang')
        const notice = language.saveCharacterUnsavedNotice(`"${String(offender.name)}"`)
        await until(async () => (await toastsOf(notice)) >= 1, 'the notice', 4000)
        expect((await page.k.saved()).characters[2]).toMatchObject({ personality: 'edited next to the unsavable one' })
        expect((await page.k.saved()).characters[1]).toMatchObject({ personality: saved })

        // Passes that retry the character stay quiet, and the page does not count as saved.
        await sleepReal(400)
        expect(await toastsOf(notice)).toBe(1)
        expect(vi.mocked(alertError)).not.toHaveBeenCalled()
        expect(page.w.api.isSaveClean()).toBe(false)
        expect(page.w.api.hasUnsavedSaveMarks()).toBe(false)
        expect(notice).toContain('lost if the tab closes or reloads')

        // Fixing it saves it and the page is clean again.
        await nextCommit(page.w, () => {
            offender.personality = 'fixed'
            page.w.marks.markCharacterForSave(String(offender.chaId))
            page.flush()
        }, false)
        await until(() => page.w.api.isSaveClean(), 'a clean page after the fix', 6000)
        expect((await page.k.saved()).characters[1]).toMatchObject({ personality: 'fixed' })
        expect(await toastsOf(notice)).toBe(1)
    })

    test('reproducer: a character never saved says it is not being saved, and its place in the order is cleaned the way a deleted character\'s is', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const fresh = { ...(JSON.parse(JSON.stringify(characters(page.db)[0])) as Entry), chaId: 'never-saved-character', name: 'Never saved', personality: unreadable() }

        await nextCommit(page.w, () => {
            characters(page.db).push(fresh)
            ;(page.db.characterOrder as unknown[]).push('never-saved-character', { id: 'folder-of-one', name: 'Folder', data: ['never-saved-character'] })
            characters(page.db)[2].personality = 'edited next to the new one'
            page.w.marks.markCharacterForSave(String(characters(page.db)[2].chaId))
            page.flush()
        }, false)
        const { language } = await import('src/lang')
        const notice = language.saveCharacterNeverSavedNotice('"Never saved"')
        await until(async () => (await toastsOf(notice)) >= 1, 'the notice', 4000)
        expect(notice).toContain('is not being saved')
        const saved = await page.k.saved()
        expect(saved.characters).toHaveLength(4)
        expect(saved.characters[2]).toMatchObject({ personality: 'edited next to the new one' })
        expect(page.w.api.isSaveClean()).toBe(false)

        // The saved order still names the character; boot's repair removes it, and its folder once the folder is empty.
        const order = saved.characterOrder as unknown[]
        expect(order).toContain('never-saved-character')
        page.w.api.checkCharOrder(saved)
        page.w.api.checkCharOrder(saved)
        expect(saved.characterOrder).not.toContain('never-saved-character')
        expect((saved.characterOrder as unknown[]).some(entry => typeof entry === 'object' && entry !== null)).toBe(false)
    })

    test('new behaviour: deleting the unsavable character makes the page clean again', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const offender = characters(page.db)[1]
        const { language } = await import('src/lang')
        const notice = language.saveCharacterUnsavedNotice(`"${String(offender.name)}"`)

        await nextCommit(page.w, () => {
            offender.personality = unreadable()
            characters(page.db)[2].personality = 'edited next to the unsavable one'
            page.w.marks.markCharacterForSave(String(offender.chaId))
            page.w.marks.markCharacterForSave(String(characters(page.db)[2].chaId))
            page.flush()
        }, false)
        await until(async () => (await toastsOf(notice)) >= 1, 'the notice', 4000)
        expect(page.w.api.isSaveClean()).toBe(false)

        await nextCommit(page.w, () => {
            characters(page.db).splice(1, 1)
            characters(page.db)[1].personality = 'edited after the deletion'
            page.w.marks.markCharacterForSave(String(characters(page.db)[1].chaId))
            page.flush()
        }, false)
        await until(() => page.w.api.isSaveClean(), 'a clean page after the deletion', 6000)
    })

    test('new behaviour: with two unsavable characters the page stays not clean until both are fixed', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const first = characters(page.db)[1]
        const second = characters(page.db)[3]
        const { language } = await import('src/lang')
        const firstNotice = language.saveCharacterUnsavedNotice(`"${String(first.name)}"`)
        const secondNotice = language.saveCharacterUnsavedNotice(`"${String(second.name)}"`)

        await nextCommit(page.w, () => {
            first.personality = unreadable()
            second.personality = unreadable()
            characters(page.db)[2].personality = 'edited between the unsavable ones'
            page.w.marks.markCharacterForSave(String(first.chaId))
            page.w.marks.markCharacterForSave(String(second.chaId))
            page.w.marks.markCharacterForSave(String(characters(page.db)[2].chaId))
            page.flush()
        }, false)
        await until(async () => (await toastsOf(firstNotice)) >= 1 && (await toastsOf(secondNotice)) >= 1, 'both notices', 4000)
        expect(page.w.api.isSaveClean()).toBe(false)

        // Only the second one is still unsavable: the count follows the whole set, not the characters named this time.
        await nextCommit(page.w, () => {
            first.personality = 'fixed'
            page.w.marks.markCharacterForSave(String(first.chaId))
            page.flush()
        }, false)
        await sleepReal(400)
        expect(page.w.api.isSaveClean()).toBe(false)

        await nextCommit(page.w, () => {
            second.personality = 'fixed too'
            page.w.marks.markCharacterForSave(String(second.chaId))
            page.flush()
        }, false)
        await until(() => page.w.api.isSaveClean(), 'a clean page after both fixes', 6000)
    })

    test('a character whose name cannot be read is still named in the notice, by its id', async () => {
        const live = small()
        let armed = false
        const slot = live.characters[1] as unknown as Entry
        const name = slot.name
        Object.defineProperty(slot, 'name', {
            configurable: true,
            enumerable: true,
            get() {
                if (armed) {
                    throw new Error('name getter fault')
                }
                return name
            },
        })
        const page = await startPage(small(), { live })
        await settled(page.w)
        const { language } = await import('src/lang')
        const chaId = String(characters(page.db)[1].chaId)
        const { alertError } = await import('src/ts/alert')

        armed = true
        await nextCommit(page.w, () => {
            characters(page.db)[2].personality = 'edited beside the unreadable name'
            page.w.marks.markCharacterForSave(chaId)
            page.w.marks.markCharacterForSave(String(characters(page.db)[2].chaId))
            page.flush()
        }, false)
        await until(async () => (await toastsOf(language.saveCharacterUnsavedNotice(`"${chaId}"`))) >= 1, 'the notice by id', 4000)
        expect(vi.mocked(alertError)).not.toHaveBeenCalled()
        expect((await page.k.saved()).characters[2]).toMatchObject({ personality: 'edited beside the unreadable name' })
    })
})

describe('new behaviour: a module stub the pass cannot encode keeps the page unsaved without a pass or a mark of its own', () => {
    test('the page port holds the dirty flag after the degraded pass: unsaved marks, not clean, and neither a mark nor a further pass or commit follows', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const entry = page.k.context.previous.objects?.moduleIndex?.entries[0]
        if (entry === undefined) {
            throw new Error('The seeded tree holds no module index.')
        }
        const encoder = page.k.context.encoder
        if (encoder === undefined) {
            throw new Error('The page holds no encoder.')
        }
        const plan = encoder.plan.bind(encoder)
        let plans = 0
        encoder.plan = async (planDb, request) => {
            plans += 1
            return plan(planDb, request)
        }
        ;(page.db.modules as Entry[])[0] = { ...(moduleStubOf(entry) as unknown as Entry), name: 'Edited module' }
        page.flush()
        // The edit's own change effects have counted their marks by now; the degraded pass runs after this point.
        const marksAfterFlush = page.w.api.getSaveMarkCount()
        await until(() => page.k.peer.edited.length === 1, 'the edited-stub announcement', 6000)
        await sleepReal(100)
        const marks = page.w.api.getSaveMarkCount()
        expect(marks).toBe(marksAfterFlush)
        const plansAfterPass = plans
        const writesAfterPass = page.k.counted.writes.length
        await sleepReal(900)
        expect(page.w.api.hasUnsavedSaveMarks()).toBe(true)
        expect(page.w.api.isSaveClean()).toBe(false)
        expect(page.w.api.getSaveMarkCount()).toBe(marks)
        expect(plans).toBe(plansAfterPass)
        expect(page.k.counted.writes.length).toBe(writesAfterPass)
    })
})

describe('new behaviour: one character with an unusable id does not suspend order pruning on store2', () => {
    test('a removed character leaves the order once checkCharOrder runs, while another character carries an unusable id', async () => {
        const page = await startPage(small())
        await settled(page.w)
        const ids = characters(page.db).map(c => String(c.chaId))
        await nextCommit(page.w, () => {
            characters(page.db)[0].chaId = 'config'
            characters(page.db)[1].personality = 'edit beside the unusable id'
            page.w.marks.markCharacterForSave(ids[1])
            page.flush()
        }, false)
        const gone = ids[2]
        ;(page.db.characters as unknown[]).splice(2, 1)
        page.w.api.checkCharOrder()
        const order = page.stores.DBState.db.characterOrder as unknown[]
        expect(order).not.toContain(gone)
    })
})

describe('guard: restoring a trashed character carries the restore into the saved state', () => {
    test('the real restore of a non-selected trashed character marks it, so the committed character holds no trashTime', async () => {
        // The shared mocks stub `src/ts/characters`; the real module is needed here, and the stub returns afterwards.
        vi.doUnmock('src/ts/characters')
        // Modules the restore never touches, kept out of the real module's import graph.
        vi.doMock('src/ts/process/index.svelte', async () => ({ doingChat: (await import('svelte/store')).writable(false) }))
        vi.doMock('src/ts/process/coldCharacterRestore', () => ({ findChaIdHolders: vi.fn(() => []), restoreColdCharacter: vi.fn() }))
        vi.doMock('src/ts/plugins/apiV3/v3.svelte', async () => ({ customV3ProviderMetaStore: (await import('svelte/store')).writable({}), loadV3Plugins: vi.fn() }))
        vi.doMock('src/ts/characterCards', () => ({ importCharacter: vi.fn() }))
        vi.doMock('src/ts/translator/translator', () => ({ translateHTML: vi.fn() }))
        try {
            const db = small()
            characters(db as unknown as Entry)[2].trashTime = 1_700_000_000_000
            const page = await startPage(db)
            await settled(page.w)
            expect((await page.k.saved()).characters[2].trashTime).toBe(1_700_000_000_000)
            // The function runs in the page's own module graph, so its mark reaches the loop's tracker.
            const { restoreCharacterFromTrash } = await import('src/ts/characters')
            // Resolved by reference: the world's shared mocks replace the id lookup of `src/ts/util`.
            const trashed = characters(page.db)[2] as unknown as character
            await commitAfter(page, () => restoreCharacterFromTrash(trashed))
            expect(characters(page.db)[2].trashTime).toBeUndefined()
            expect((await page.k.saved()).characters[2].trashTime).toBeUndefined()
        } finally {
            vi.doMock('src/ts/characters', () => ({ updateLorebooks: vi.fn((v: unknown) => v) }))
        }
    })
})

describe('new behaviour: the trash origin rides the store2 commit and survives a reload', () => {
    test('trashing a character that is not selected commits trashOrigins with the root, and a restore over the saved database goes back to the folder', async () => {
        // The shared mocks stub `src/ts/characters`; the real module is needed here, and the stub returns afterwards.
        vi.doUnmock('src/ts/characters')
        // Modules the trash and restore never touch, kept out of the real module's import graph.
        vi.doMock('src/ts/process/index.svelte', async () => ({ doingChat: (await import('svelte/store')).writable(false) }))
        vi.doMock('src/ts/process/coldCharacterRestore', () => ({ findChaIdHolders: vi.fn(() => []), restoreColdCharacter: vi.fn() }))
        vi.doMock('src/ts/plugins/apiV3/v3.svelte', async () => ({ customV3ProviderMetaStore: (await import('svelte/store')).writable({}), loadV3Plugins: vi.fn() }))
        vi.doMock('src/ts/characterCards', () => ({ importCharacter: vi.fn() }))
        vi.doMock('src/ts/translator/translator', () => ({ translateHTML: vi.fn() }))
        try {
            const db = small()
            const ids = characters(db as unknown as Entry).map(c => String(c.chaId))
            db.characterOrder = [ids[0], { id: 'f1', name: 'F', color: '', data: [ids[1], ids[2], ids[3]] }]
            const page = await startPage(db)
            await settled(page.w)
            const { trashCharacters, restoreCharacterFromTrash } = await import('src/ts/characters')
            // Resolved by reference: the world's shared mocks replace the id lookup of `src/ts/util`.
            const target = characters(page.db)[2] as unknown as character
            let pending: Promise<number> | undefined
            await commitAfter(page, () => { pending = trashCharacters({ characters: [target], folders: [] }) })
            expect(await pending).toBe(1)

            const saved = await page.k.saved()
            const savedRoot = saved as unknown as Record<string, unknown>
            expect(savedRoot.trashOrigins).toEqual([{ chaId: ids[2], t: saved.characters[2].trashTime, folder: 'f1', after: { char: ids[1] } }])

            // A reload: the saved database becomes the live one, and the character is restored from it.
            const reloaded = JSON.parse(JSON.stringify(saved)) as Database
            ;(page.stores.DBState as { db: unknown }).db = reloaded
            const trashedAfterReload = (page.stores.DBState as { db: Database }).db.characters[2]
            restoreCharacterFromTrash(trashedAfterReload)

            const live = JSON.parse(JSON.stringify((page.stores.DBState as { db: Database }).db)) as Database
            expect(live.characterOrder).toEqual([ids[0], { id: 'f1', name: 'F', color: '', data: [ids[1], ids[2], ids[3]] }])
            expect((live as unknown as Record<string, unknown>).trashOrigins).toEqual([])
        } finally {
            vi.doMock('src/ts/characters', () => ({ updateLorebooks: vi.fn((v: unknown) => v) }))
        }
    })
})

describe('the draft unit is not framed again for an unchanged list (#609)', () => {
    test('a mark with no edit after the boot read frames the draft unit once, then never, and writes nothing', async () => {
        const drafts = [0, 1, 2].map(e => ({
            cha: `c${e}`,
            chat: `k${e}`,
            shown: true,
            drafts: [0, 1, 2, 3].map(i => ({ m: `id:${e}${i}`, text: 'a'.repeat(3000) + i, bh: '0123456789abcdef0123456789abcdef', at: 1_700_000_000_000 + i })),
        }))
        const seed = { ...buildSmall(1), chatDrafts: drafts } as unknown as Database
        const seen: Array<{ framed: number, unchanged: boolean }> = []
        const page = await startPage(seed, {
            stubs: [],
            beforeStart: async (started) => {
                // The world's own module graph: the encoder hashes through this copy of the hash class.
                const { Sha256 } = await import('src/ts/assetHash')
                let framed = 0
                const update = Sha256.prototype.update
                vi.spyOn(Sha256.prototype, 'update').mockImplementation(function (this: InstanceType<typeof Sha256>, data: Uint8Array) {
                    if (data.length >= 10_000) framed++
                    return update.call(this, data)
                })
                const encoder = started.k.encoder
                const realPlan = encoder.plan.bind(encoder)
                encoder.plan = async (db, request) => {
                    const before = framed
                    const plan = await realPlan(db, request)
                    seen.push({ framed: framed - before, unchanged: plan.unchanged })
                    return plan
                }
            },
        })
        await settled(page.w)
        page.k.counted.reset()
        for (let i = 0; i < 3; i++) {
            await nextCommit(page.w, () => page.w.marks.markCharacterForSave(characters(page.db)[0].chaId))
        }
        expect(seen.length).toBeGreaterThanOrEqual(3)
        expect(seen.every(plan => plan.unchanged)).toBe(true)
        expect(page.k.counted.writeCalls()).toBe(0)
        expect.soft(seen.map(plan => plan.framed)).toEqual([1, ...seen.slice(1).map(() => 0)])
    })
})

describe('a save whose server gives no answer', () => {
    /** A page whose every store2 write and read fails like a fetch to a stopped server while `gate.down` is set. */
    async function pageWithServer(isNodeServer: boolean, options: PageOptions = {}, reason: () => Error = () => new TypeError('Failed to fetch')): Promise<{ page: Page, gate: { down: boolean, refused: number } }> {
        const gate = { down: false, refused: 0 }
        vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer, isIOS: () => false }))
        const page = await startPage(small(), {
            ...options,
            hooks: {
                before: async () => {
                    if (gate.down) {
                        gate.refused += 1
                        const { Store2BackendFailureError } = await import('src/ts/storage/store2/backend/errors')
                        const cause = reason()
                        throw new Store2BackendFailureError(cause.message, { cause })
                    }
                },
            },
        })
        await settled(page.w)
        return { page, gate }
    }

    async function failure(): Promise<{ attempts: number, notice?: string } | null> {
        const { saveFailureStore } = await import('src/ts/storage/store2/saveFailure')
        const { get } = await import('svelte/store')
        return get(saveFailureStore)
    }

    test('reproducer: on the Node server it is told once, no dialog comes, and the edit is saved with a short word once the server is back', async () => {
        const { page, gate } = await pageWithServer(true)
        const { alertError, alertToast } = await import('src/ts/alert')
        const { language } = await import('src/lang')
        gate.down = true
        const mark = page.k.memory.snapshot()
        characters(page.db)[0].personality = 'edited while the server is away'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        await until(async () => ((await failure())?.attempts ?? 0) >= 6, 'the sixth failed pass', 25000)
        expect(vi.mocked(alertError)).not.toHaveBeenCalled()
        expect(vi.mocked(alertToast).mock.calls).toEqual([[language.saveServerUnreachable]])
        expect((await failure())?.notice).toBe('unreachable')
        expect(page.w.api.isSaveClean()).toBe(false)
        gate.down = false
        await until(async () => (await failure()) === null, 'the pass that saves', 15000)
        expect(page.k.writtenSince(mark).length).toBeGreaterThan(0)
        expect(vi.mocked(alertToast).mock.calls).toEqual([[language.saveServerUnreachable], [language.saveServerBack]])
    })

    test('new behaviour: with nothing unsaved a failed idle check tells nothing, so no notice outlasts the outage', async () => {
        const { gate } = await pageWithServer(true, { idleNet: { intervalMs: 100 } })
        const { alertError, alertToast } = await import('src/ts/alert')
        gate.down = true
        await until(async () => gate.refused > 0 && (await failure()) !== null, 'a failed idle check', 38000)
        gate.down = false
        expect((await failure())?.notice).toBeUndefined()
        expect(vi.mocked(alertToast)).not.toHaveBeenCalled()
        expect(vi.mocked(alertError)).not.toHaveBeenCalled()
    })

    test('new behaviour: on the Node server another error is shown as it is once, then its notice stands', async () => {
        const { page, gate } = await pageWithServer(true, {}, () => new Error('the server answered 500'))
        const { alertError, alertToast } = await import('src/ts/alert')
        const { language } = await import('src/lang')
        gate.down = true
        characters(page.db)[0].personality = 'edited while the server fails'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        await until(async () => ((await failure())?.attempts ?? 0) >= 7, 'the seventh failed pass', 25000)
        expect(vi.mocked(alertError)).toHaveBeenCalledTimes(1)
        expect(vi.mocked(alertToast).mock.calls).toEqual([[language.saveRetrying]])
        expect((await failure())?.notice).toBe('failing')
    })

    test('guard: on another page the raw error is still shown at every pass from the fifth on, with no notice', async () => {
        const { page, gate } = await pageWithServer(false)
        const { alertError, alertToast } = await import('src/ts/alert')
        const { language } = await import('src/lang')
        gate.down = true
        characters(page.db)[0].personality = 'edited while the storage fails'
        page.w.marks.markCharacterForSave(characters(page.db)[0].chaId)
        await until(() => vi.mocked(alertError).mock.calls.length >= 2, 'the second raw error', 25000)
        expect(vi.mocked(alertToast).mock.calls).toEqual([[language.saveRetrying]])
        expect((await failure())?.notice).toBeUndefined()
    })
})
