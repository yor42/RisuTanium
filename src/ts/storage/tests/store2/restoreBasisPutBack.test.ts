/**
 * T-B10 (regression reproducer): what the put-back of a restored character asks for. The
 * real unmocked save loop, change effects, write hook, residency and put-back run over an in-memory store2 backend (see
 * `store2SaveKit.ts`); a mocked success here is not evidence of native backend behaviour (MC-11714).
 *
 * The put-back swaps the character for its own stub inside a quiet scope, so the hook reports no `placed` mark and the
 * loop passes no view-evidence taint (`viewBasisReset`): the one pass the put-back's own mark asks for carries the stub
 * and no basis is reset (T-B10, T-B12). A placement of anything else still taints (G1 in
 * `characterPutBackQuiet.svelte.test.ts` and the hook's own tests).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeCharacter, makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, settled, sleepReal, until, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { stubFromEntry } from 'src/ts/storage/store2/codec'
import type { SavePassRequest, SavePlan } from 'src/ts/storage/store2/saveEncoder'
import type { Database } from 'src/ts/storage/database.svelte'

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

/** Every mark the installed hook reported, as its label, in order; reset for each test. */
const hookMarks: string[] = []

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
    // The real effects: `saveLoopMocks.svelte.ts` replaces them, and the identity tracker is one of the nets the hook sits beside.
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    // The factory runs inside the world's own module graph: the state, the hook and the marks it reports to must be that graph's copies.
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
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
})

interface Page {
    w: World
    k: Store2Kit
    db: Entry
    stores: typeof import('src/ts/stores.svelte')
    flush(): void
}

const characters = (db: Entry): Entry[] => db.characters as Entry[]

async function startPage(db: Database, live: Database, idleNet: { intervalMs: number, moduleIntervalMs: number, backstopMs: number }, stubIds: string[] = ['x']): Promise<Page> {
    h.db = live as unknown as Entry
    const k = await startStore2({ db, idleNet, stubs: stubIds })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    const { flushSync } = await import('svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    for (const stubId of [...stubIds].reverse()) {
        const u = k.context.previous.entities.get(`${stubId}#0`) as string
        const entry = k.residency.entryOf(u)
        if (entry === null) {
            throw new Error('The seeded tree holds no entity for the character.')
        }
        characters(h.db).unshift(stubFromEntry(entry) as Entry)
    }
    w.start()
    await sleepReal(150)
    hookMarks.length = 0
    return { w, k, db: h.db, stores, flush: flushSync }
}

interface Recorded {
    marked: string[]
    viewBasisReset: boolean
    encoded: string[]
    viewed: string[]
}

describe('T-B10: the put-back of a restored character', () => {
    test('the put-back raises no placement mark and an untainted follow-up pass that never names the character', async () => {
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
        const page = await startPage(stored as unknown as Database, live as unknown as Database, { intervalMs: 100, moduleIntervalMs: 1_000_000_000, backstopMs: 30_000 })
        const slot = () => characters(page.db).find((c) => c.chaId === 'x')!
        const indexOfX = () => characters(page.db).findIndex((c) => c.chaId === 'x')
        const recorded: Recorded[] = []
        const realPlan = page.k.encoder.plan.bind(page.k.encoder)
        page.k.encoder.plan = async (db: Database, request: SavePassRequest): Promise<SavePlan> => {
            const plan = await realPlan(db, request)
            recorded.push({ marked: [...request.marked], viewBasisReset: request.viewBasisReset === true, encoded: [...plan.encoded], viewed: [...plan.viewed] })
            return plan
        }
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
            recorded.length = 0
            hookMarks.length = 0

            page.stores.selectedCharID.set(-1)
            page.flush()
            await until(() => typeof slot().coldstorage === 'string', 'the character to be put back')
            const commitsAtSwap = commits
            await until(() => commits > commitsAtSwap, 'the pass the swap asks for')
            await settled(page.w)

            expect(hookMarks.filter((mark) => mark === 'newChar:x')).toHaveLength(0)
            const followUp = recorded.filter((plan) => plan.marked.includes('x'))
            expect(followUp).toHaveLength(1)
            expect(followUp[0].viewBasisReset).toBe(false)
            expect(followUp[0].encoded).not.toContain('x')
            expect(followUp[0].viewed).not.toContain('x')
            expect(recorded.flatMap((plan) => plan.viewed)).not.toContain('x')
        } finally {
            stop()
        }
    })
})

/** A page whose store2 stub `x` is restored, beside the resident characters `ids`; every pass the loop plans is recorded. */
async function putBackPage(ids: string[]) {
    const full = makeCharacter('x')
    full.chats = [{ id: 'x-chat', message: [{ role: 'char', data: 'hello from the unit', time: 1 }], note: '', name: '', localLore: [] }]
    const stored = makeDb('p', ids)
    ;(stored.characters as unknown[]).unshift(JSON.parse(JSON.stringify(full)))
    const live = makeDb('p', ids)
    vi.doUnmock('src/ts/process/coldstorage.svelte')
    vi.doMock('src/ts/process/index.svelte', async () => {
        const { writable } = await import('svelte/store')
        return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
    })
    const page = await startPage(stored as unknown as Database, live as unknown as Database, { intervalMs: 100, moduleIntervalMs: 1_000_000_000, backstopMs: 30_000 })
    const slotOf = (chaId: string) => characters(page.db).find((c) => c.chaId === chaId)!
    const indexOf = (chaId: string) => characters(page.db).findIndex((c) => c.chaId === chaId)
    const recorded: Recorded[] = []
    const realPlan = page.k.encoder.plan.bind(page.k.encoder)
    page.k.encoder.plan = async (db: Database, request: SavePassRequest): Promise<SavePlan> => {
        const plan = await realPlan(db, request)
        recorded.push({ marked: [...request.marked], viewBasisReset: request.viewBasisReset === true, encoded: [...plan.encoded], viewed: [...plan.viewed] })
        return plan
    }
    const { restoreColdCharacter } = await import('src/ts/process/coldCharacterRestore')
    const { startCharacterPutBack } = await import('src/ts/process/memory/characterPutBack')
    const stop = startCharacterPutBack()
    await settled(page.w)
    expect((await restoreColdCharacter(slotOf('x') as never, { byChaId: true, quiet: true })).status).toBe('restored')
    const select = async (chaId: string) => {
        page.stores.selectedCharID.set(indexOf(chaId))
        page.flush()
        await sleepReal(100)
        await settled(page.w)
    }
    return { page, recorded, select, stop }
}

describe('T-B12: the follow-up of a put-back does not encode the selected character whole', () => {
    test('reproducer: with y and z resident and z selected, the pass for x\'s put-back carries z', async () => {
        const { page, recorded, select, stop } = await putBackPage(['y', 'z'])
        try {
            await select('x')
            await select('y')
            let commits = 0
            const countCommits = (): void => { page.w.api.afterNextSaveCommit(() => { commits += 1; countCommits() }) }
            countCommits()
            recorded.length = 0
            // Moving on to z takes x out of the keep-set; its put-back follows the next commit.
            page.stores.selectedCharID.set(characters(page.db).findIndex((c) => c.chaId === 'z'))
            page.flush()
            await until(() => typeof characters(page.db).find((c) => c.chaId === 'x')!.coldstorage === 'string', 'x to be put back')
            const commitsAtSwap = commits
            await until(() => commits > commitsAtSwap, 'the pass the swap asks for')
            await settled(page.w)

            const followUp = recorded.filter((plan) => plan.marked.includes('x'))
            expect(followUp).toHaveLength(1)
            expect(followUp[0].viewBasisReset).toBe(false)
            expect(followUp[0].encoded).not.toContain('z')
        } finally {
            stop()
        }
    })
})
