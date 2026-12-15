/**
 * A tail placement of a new character no longer resets every view basis. The real unmocked save loop, change effects,
 * write hook, residency and encoder run over an in-memory store2 backend (see `store2SaveKit.ts`); a mocked success here is
 * not evidence of native backend behaviour. The characters are production-shaped: each carries its own `firstMsgIndex`,
 * because a character whose stored core is split can never hold a view basis.
 *
 * The held judgement is made when the placement is marked: the write hook flags a placement at the last slot, and the
 * loop's probe (`encoder.holdsChaId`) says whether the acknowledged encoding already holds that id. Only a definite "not
 * held" skips the taint.
 *
 * R1-R6 are regression reproducers: a new id at the tail must not make the window pass tainted, so a later view-only edit
 * of a carried resident is viewed, not encoded whole. R4 and R5 order an acknowledgement of the new id before the window's
 * own pass (an in-flight pass, an idle-net tick), which a judgement made at pass time would miss. J1 is a compatibility
 * guard that passes before and after (the net heals a hook-invisible drift). D1 pins the residual this change accepts.
 * G1-G9 are rule pins that pass before and after: a placement of a held id, a placement away from the tail, a put-back of
 * a known proxy and a shape change keep clearing every basis.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeCharacter, makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import type { SaveEncoder, SavePassRequest, SavePlan } from 'src/ts/storage/store2/saveEncoder'
import type { Database } from 'src/ts/storage/database.svelte'

vi.setConfig({ testTimeout: 60_000 })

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

// While set, the write hook's sink drops its marks: a write the hook cannot see.
const hookState = { suppressed: false }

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
    hookState.suppressed = false
    vi.clearAllMocks()
    h.broadcasts.length = 0
    h.channels.length = 0
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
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
            sink: (mark) => {
                if (hookState.suppressed) {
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
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
})

interface Pass {
    marked: string[]
    viewOnly: string[] | null
    net: string | null
    tainted: boolean
    encoded: string[]
    viewed: string[]
}

type IdleNet = { intervalMs: number, moduleIntervalMs: number, backstopMs: number } | null

const characters = (db: Entry): Entry[] => db.characters as Entry[]

function shaped(chaId: string): Entry {
    const c = makeCharacter(chaId)
    c.firstMsgIndex = -1
    return c
}

const clone = (e: Entry): Entry => JSON.parse(JSON.stringify(e)) as Entry

/** store2Boot, but the loop and the residency get the production facade (createDeferredSaveEncoder) over a deferred previous. */
function deferredBoot(kit: Store2Kit): (world: World) => Promise<void> {
    return async (world) => {
        const { activateStore2Save } = await import('src/ts/storage/store2/saveActive')
        const { registerResidency } = await import('src/ts/storage/store2/residencyActive')
        const { createResidency: createWorldResidency } = await import('src/ts/storage/store2/residency')
        const deferredModule = await import('src/ts/storage/store2/deferredPrevious')
        const { previous, lists, env } = kit.context
        const deferred = deferredModule.createDeferredPrevious({
            tree: { manifestKey: 'deferred-probe' } as never,
            compute: () => previous,
            hint: deferredModule.createMemoryPreviousHint(),
        })
        kit.encoder = deferredModule.createDeferredSaveEncoder(deferred, { lists, env }) as SaveEncoder
        const context = Object.assign(kit.context, { encoder: kit.encoder })
        kit.residency = createWorldResidency({ backend: kit.counted.backend, context })
        registerResidency(kit.residency)
        activateStore2Save(kit.context)
        world.pageMode.setPageStorageMode({ kind: 'store2' })
    }
}

async function startPage(idleNet: IdleNet = null, viaDeferred = false) {
    const ids = ['a', 'b', 'c']
    const stored = makeDb('p', [])
    ;(stored as { characters: unknown[] }).characters = ids.map((id) => shaped(id))
    const live = makeDb('p', [])
    ;(live as { characters: unknown[] }).characters = ids.map((id) => shaped(id))
    h.db = live as unknown as Entry
    const k: Store2Kit = await startStore2({ db: stored as unknown as Database, idleNet })
    const w: World = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: viaDeferred ? deferredBoot(k) : store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    w.start()
    await sleepReal(150)
    const passes: Pass[] = []
    // `pre` runs once inside the next pass, after its snapshot and before its read of the live list.
    const hooks: { pre: (() => void) | null } = { pre: null }
    const realPlan = k.encoder.plan.bind(k.encoder)
    k.encoder.plan = async (db: Database, request: SavePassRequest): Promise<SavePlan> => {
        if (hooks.pre !== null) { const pre = hooks.pre; hooks.pre = null; pre() }
        const plan = await realPlan(db, request)
        passes.push({
            marked: [...request.marked], viewOnly: request.viewOnly === undefined ? null : [...request.viewOnly],
            net: request.net === undefined ? null : String(request.net.chaId),
            tainted: request.viewBasisReset === true, encoded: [...plan.encoded], viewed: [...plan.viewed],
        })
        return plan
    }
    const db = h.db
    const idx = (id: string) => characters(db).findIndex((c) => c.chaId === id)
    for (const id of ['a', 'b', 'c']) {
        characters(db)[idx(id)].name = id + '1'
        await settled(w)
    }
    const from = passes.length
    characters(db)[idx('a')].lastInteraction = 1111
    await settled(w)
    const proven = passes.slice(from).some((p) => p.viewed.includes('a') && !p.encoded.includes('a'))
    expect(proven, 'precondition: the basis is proven').toBe(true)
    return { w, k, passes, db, idx, hooks }
}

type Page = Awaited<ReturnType<typeof startPage>>

async function viewEdit(page: Page, id: string, value: number): Promise<Pass[]> {
    const from = page.passes.length
    characters(page.db)[page.idx(id)].lastInteraction = value
    await settled(page.w)
    return page.passes.slice(from)
}

async function savedOf(page: Page, id: string): Promise<Entry> {
    const savedDb = await page.k.saved()
    return (savedDb.characters as unknown as Entry[]).find((c) => c.chaId === id) as Entry
}

async function act(page: Page, fn: () => void): Promise<Pass[]> {
    const from = page.passes.length
    fn()
    await settled(page.w)
    return page.passes.slice(from)
}

describe('reproducers: a new id at the tail keeps the carried residents viewable', () => {
    test('R1: push a new character, then a view-only edit of carried c', async () => {
        const page = await startPage()
        await act(page, () => { characters(page.db).push(shaped('n')) })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.viewed)).toEqual(['c'])
        expect((await savedOf(page, 'c')).lastInteraction).toBe(2222)
        expect(await savedOf(page, 'n')).toBeDefined()
    })

    test('R2: real producer createNewCharacter, then a view-only edit of carried c', async () => {
        const page = await startPage()
        vi.doMock('src/ts/parser/parser.svelte', () => ({ risuChatParser: vi.fn((t: string) => t ?? ''), hasher: vi.fn((s: string) => s), assetRegex: /{{asset:[^}]+}}/g, ParseMarkdown: vi.fn((s: string) => s), postTranslationParse: vi.fn((s: string) => s), callDynamicMacro: vi.fn() }))
        const { createNewCharacter } = await vi.importActual<typeof import('src/ts/characters')>('src/ts/characters')
        await act(page, () => { createNewCharacter() })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.viewed)).toEqual(['c'])
    })

    test('R3: two new characters in one window, then view c', async () => {
        const page = await startPage()
        await act(page, () => { characters(page.db).push(shaped('n1')); characters(page.db).push(shaped('n2')) })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.viewed)).toEqual(['c'])
        expect(await savedOf(page, 'n1')).toBeDefined()
        expect(await savedOf(page, 'n2')).toBeDefined()
    })

    test('R4: a create lands while a pass is in flight (after its snapshot, before its read); that pass acknowledges n first', async () => {
        const page = await startPage()
        page.hooks.pre = () => { characters(page.db).push(shaped('n')) }
        const t = await act(page, () => { characters(page.db)[page.idx('a')].name = 'a-content' })
        const s = await viewEdit(page, 'c', 2222)
        expect(t[0].encoded, 'precondition: the in-flight pass encoded n').toContain('n')
        expect(t[0].marked, 'precondition: the in-flight pass did not mark n').not.toContain('n')
        expect(t.find((p) => p.marked.includes('n'))?.tainted).toBe(false)
        expect(s.flatMap((p) => p.viewed)).toEqual(['c'])
        expect(await savedOf(page, 'n')).toBeDefined()
    })

    test('R5: idle net on (production order: a tick acknowledges n before the window pass), then view c', async () => {
        const page = await startPage({ intervalMs: 100, moduleIntervalMs: 1_000_000_000, backstopMs: 30_000 })
        const t = await act(page, () => { characters(page.db).push(shaped('n')) })
        const s = await viewEdit(page, 'c', 2222)
        const windowPass = t.findIndex((p) => p.marked.includes('n'))
        const tickFirst = t.findIndex((p) => p.net !== null && p.encoded.includes('n'))
        expect(tickFirst, 'precondition: a net tick encoded n before the window pass').toBeGreaterThanOrEqual(0)
        expect(tickFirst, 'precondition: the tick came before the window pass').toBeLessThan(windowPass)
        expect(t[windowPass].tainted).toBe(false)
        const viewPass = s.find((p) => p.viewOnly?.includes('c') === true)
        expect(viewPass?.encoded).not.toContain('c')
        expect(viewPass?.viewed).toContain('c')
    })

    test('R6: R1 through the production facade (createDeferredSaveEncoder)', async () => {
        const page = await startPage(null, true)
        await act(page, () => { characters(page.db).push(shaped('n')) })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.viewed)).toEqual(['c'])
    })
})

describe('residual: a drift the hook cannot see in the same window as a create', () => {
    test('J1 (guard, passes before and after): with the net on and a short backstop, a net pass reads c whole and saves the drift', async () => {
        const page = await startPage({ intervalMs: 100, moduleIntervalMs: 1_000_000_000, backstopMs: 400 })
        const from = page.passes.length
        await act(page, () => {
            hookState.suppressed = true
            ;((characters(page.db)[page.idx('c')].chats as Entry[])[0]).note = 'SILENT'
            hookState.suppressed = false
            characters(page.db).push(shaped('n'))
        })
        await viewEdit(page, 'c', 2222)
        await sleepReal(3000)
        await settled(page.w)
        const all = page.passes.slice(from)
        expect(all.some((p) => p.net === 'c' && p.marked.length === 0 && p.viewOnly === null && p.encoded.includes('c'))).toBe(true)
        expect(((await savedOf(page, 'c')).chats as Entry[])[0].note).toBe('SILENT')
    })

    test('D1: the same window with no net: c is viewed and the hook-invisible drift stays unsaved', async () => {
        const page = await startPage()
        await act(page, () => {
            hookState.suppressed = true
            ;((characters(page.db)[page.idx('c')].chats as Entry[])[0]).note = 'SILENT'
            hookState.suppressed = false
            characters(page.db).push(shaped('n'))
        })
        const s = await viewEdit(page, 'c', 2222)
        const savedNote = ((await savedOf(page, 'c')).chats as Entry[])[0].note
        expect(s.flatMap((p) => p.viewed)).toEqual(['c'])
        expect(savedNote).toBe('')
    })
})

describe('rule pins (pass before and after): these writes still clear every basis', () => {
    test('G1: push an untagged clone of a (held), then view c', async () => {
        const page = await startPage()
        await act(page, () => { characters(page.db).push(clone(characters(page.db)[page.idx('a')])) })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.encoded)).toContain('c')
    })

    test('G2: an untagged clone of c over the last slot, then view b', async () => {
        const page = await startPage()
        await act(page, () => { const l = characters(page.db); l[l.length - 1] = clone(l[page.idx('c')]) })
        const s = await viewEdit(page, 'b', 2222)
        expect(s.flatMap((p) => p.encoded)).toContain('b')
    })

    test('G3: overwrite the last slot with n, then put an untagged clone of c back, one window; view b', async () => {
        const page = await startPage()
        await act(page, () => { const l = characters(page.db); const c = clone(l[page.idx('c')]); l[l.length - 1] = shaped('n'); l[l.length - 1] = c })
        const s = await viewEdit(page, 'b', 2222)
        expect(s.flatMap((p) => p.encoded)).toContain('b')
    })

    test('G4: held clone then new id in one window, then view c', async () => {
        const page = await startPage()
        await act(page, () => { characters(page.db).push(clone(characters(page.db)[page.idx('a')])); characters(page.db).push(shaped('n')) })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.encoded)).toContain('c')
    })

    test("G4': new id then held clone in one window, then view c", async () => {
        const page = await startPage()
        await act(page, () => { characters(page.db).push(shaped('n')); characters(page.db).push(clone(characters(page.db)[page.idx('a')])) })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.encoded)).toContain('c')
    })

    test('G5: tagged put-back of a at the tail, then view c', async () => {
        const page = await startPage()
        await act(page, () => { const l = characters(page.db); l.push(l[page.idx('a')]) })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.encoded)).toContain('c')
    })

    test('G6: remove b then append n in one window, then view c', async () => {
        const page = await startPage()
        await act(page, () => { characters(page.db).splice(page.idx('b'), 1); characters(page.db).push(shaped('n')) })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.encoded)).toContain('c')
    })

    test('G7: append n then pop it in one window, then view c', async () => {
        const page = await startPage()
        await act(page, () => { characters(page.db).push(shaped('n')); characters(page.db).pop() })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.encoded)).toContain('c')
    })

    test('G8: overwrite middle slot b with a new id, then view c', async () => {
        const page = await startPage()
        await act(page, () => { characters(page.db)[page.idx('b')] = shaped('m') })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.encoded)).toContain('c')
    })

    test('G9: a held clone of a pushed while a pass is in flight still taints; view c', async () => {
        const page = await startPage()
        page.hooks.pre = () => { characters(page.db).push(clone(characters(page.db)[page.idx('a')])) }
        await act(page, () => { characters(page.db)[page.idx('b')].name = 'b-content' })
        const s = await viewEdit(page, 'c', 2222)
        expect(s.flatMap((p) => p.encoded)).toContain('c')
    })
})
