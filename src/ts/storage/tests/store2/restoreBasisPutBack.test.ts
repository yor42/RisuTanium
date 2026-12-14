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

/** A recorded pass with the request fields the net-turn tests read. */
interface PassRecord extends Recorded {
    viewOnly: string[] | null
    net: boolean
    netChaId: string | null
}

/**
 * A page whose store2 stub `x` is restored, beside the resident characters `ids`; every pass the loop plans is recorded.
 * `shape.firstMsgIndex` gives x the field every production character carries (`characterFormatUpdate` sets it): without it
 * the stored core is split, a split core is granted no view basis, and the view pass of a re-entry encodes x whole.
 */
async function putBackPage(ids: string[], shape: { firstMsgIndex?: number } = {}) {
    const full = makeCharacter('x')
    if (shape.firstMsgIndex !== undefined) {
        full.firstMsgIndex = shape.firstMsgIndex
    }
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
    const recorded: PassRecord[] = []
    const realPlan = page.k.encoder.plan.bind(page.k.encoder)
    page.k.encoder.plan = async (db: Database, request: SavePassRequest): Promise<SavePlan> => {
        const plan = await realPlan(db, request)
        recorded.push({
            marked: [...request.marked], viewBasisReset: request.viewBasisReset === true, encoded: [...plan.encoded], viewed: [...plan.viewed],
            viewOnly: request.viewOnly === undefined ? null : [...request.viewOnly], net: request.net !== undefined, netChaId: request.net?.chaId ?? null,
        })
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
    return { page, recorded, select, stop, slotOf, indexOf }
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

/** One net slot of the meter: the decision's start time, the judged resident and how the slot ended. */
interface NetSlotRecord {
    at: number | null
    chaId: string | null
    reason: string | null
}

describe('T-B13: re-entering a put-back character does not let a net turn encode it before the view pass', () => {
    test('reproducer: the turn inside the pending view debounce is held, the view pass views x, and no pass encodes x whole', async () => {
        // The meter records a slot only with this switch on; the measurement build flag is already on under vitest.
        localStorage.setItem('risu-measure-savepass', 'on')
        const { page, recorded, select, stop, slotOf, indexOf } = await putBackPage(['y', 'z'], { firstMsgIndex: -1 })
        const { restoreColdCharacter } = await import('src/ts/process/coldCharacterRestore')
        const scans: { residents: string[], unheld: boolean, stubsNeedFull: boolean }[] = []
        const realScan = page.k.encoder.netScan.bind(page.k.encoder)
        page.k.encoder.netScan = ((db: never, trust: never) => {
            const scan = realScan(db, trust)
            scans.push({ residents: [...scan.residents], unheld: scan.unheld, stubsNeedFull: scan.stubsNeedFull })
            return scan
        }) as typeof page.k.encoder.netScan
        // A pass that names x: x is view-only for the loop's pass, so it is in `viewOnly`, not in `marked`.
        const namesX = (pass: PassRecord): boolean => pass.marked.includes('x') || (pass.viewOnly ?? []).includes('x')
        let spy: { mockRestore(): void } | null = null
        try {
            // Phase 0: x is put back while y and z stay resident.
            await select('x')
            await select('y')
            let commits = 0
            const countCommits = (): void => { page.w.api.afterNextSaveCommit(() => { commits += 1; countCommits() }) }
            countCommits()
            page.stores.selectedCharID.set(indexOf('z'))
            page.flush()
            await until(() => typeof slotOf('x').coldstorage === 'string', 'x to be put back')
            const atSwap = scans.length
            const commitsAtSwap = commits
            await until(() => commits > commitsAtSwap, 'the pass the swap asks for')
            await settled(page.w)
            // S1: a scan after the swap without x, so the loop has pruned x's clean clock.
            await until(() => scans.slice(atSwap).some((scan) => !scan.residents.includes('x') && !scan.unheld && !scan.stubsNeedFull), 'S1: a scan that prunes x')

            // Phase 1: the clock is stepped one net slot at a time; the debounce is real and runs on its own timer.
            const meter = (globalThis as { __risuSavePassMeter?: { reset(): void, signalSlots(): NetSlotRecord[] } }).__risuSavePassMeter!
            meter.reset()
            let t = Date.now()
            spy = vi.spyOn(Date, 'now').mockImplementation(() => t)
            // The slot that started after the step: its decision start is read right after the loop stamps its cadence.
            const step = async (): Promise<NetSlotRecord> => {
                t += 100
                const stepped = performance.now()
                let found: NetSlotRecord | undefined
                await until(() => { found = meter.signalSlots().find((record) => record.at !== null && record.at > stepped); return found !== undefined }, 'a net slot after the step', 5000)
                return found!
            }
            await step()
            const atPhase1 = recorded.length
            expect((await restoreColdCharacter(slotOf('x') as never, { byChaId: true, quiet: true })).status, 'S2: x is restored').toBe('restored')
            expect(characters(page.db)[indexOf('x')].lastInteraction, 'S3: the view write changes the value').not.toBe(t)
            // The one view write `changeChar` makes, then the selection; no further write follows, because a write to the selected x is content.
            characters(page.db)[indexOf('x')].lastInteraction = t
            page.stores.selectedCharID.set(indexOf('x'))
            page.flush()
            const phase1Start = performance.now()
            let first: NetSlotRecord | undefined
            for (let i = 0; i < 8 && first === undefined; i++) {
                const record = await step()
                if (record.chaId === 'x') {
                    first = record
                }
            }
            const phase1Ms = Math.round(performance.now() - phase1Start)
            expect(first, 'S4: x gets a turn within the steps').toBeDefined()
            expect(recorded.slice(atPhase1).some((pass) => !pass.net && namesX(pass)), `S5: the view pass ran before x's turn (phase 1 took ${phase1Ms} ms)`).toBe(false)
            expect.soft(first!.reason, 'R2-a: the turn inside the debounce is held').toBe('verdictSkipped')

            // Phase 2: the clock is frozen, so only the real debounce can fire; the loop then runs the view pass.
            await until(() => recorded.slice(atPhase1).some((pass) => !pass.net && namesX(pass)), 'the view pass', 5000)
            await settled(page.w)
            const view = recorded.slice(atPhase1).find((pass) => !pass.net && namesX(pass))!
            expect(view.viewOnly, 'G12: a view-only pass').toContain('x')
            expect(view.viewed, 'G12: x is viewed').toContain('x')
            expect(view.encoded, 'G12: x is not encoded').not.toContain('x')

            // Phase 3: x's next turn judges it clean, as the view pass committed the new value.
            let next: NetSlotRecord | undefined
            for (let i = 0; i < 8 && next === undefined; i++) {
                const record = await step()
                if (record.chaId === 'x') {
                    next = record
                }
            }
            expect(next?.reason, 'R2-d').toBe('verdictClean')
            await settled(page.w)
            expect.soft(recorded.slice(atPhase1).filter((pass) => pass.netChaId === 'x'), 'R2-b: no net pass names x').toEqual([])
            expect.soft(recorded.slice(atPhase1).filter((pass) => pass.encoded.includes('x')), 'R3: no pass encodes x').toEqual([])
            const savedX = ((await page.k.saved()).characters as unknown as Entry[]).find((c) => c.chaId === 'x')
            expect(savedX?.lastInteraction, 'G12: the saved value is the live one').toBe(characters(page.db)[indexOf('x')].lastInteraction)
        } finally {
            spy?.mockRestore()
            localStorage.removeItem('risu-measure-savepass')
            delete (globalThis as { __risuSavePassMeter?: unknown }).__risuSavePassMeter
            stop()
        }
    }, 60_000)
})
