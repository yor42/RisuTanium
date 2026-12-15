/**
 * What an unchanged pass made after a taint (`viewBasisReset`) leaves behind. The real unmocked save loop, change effects,
 * write hook, residency and encoder run over an in-memory store2 backend (see `store2SaveKit.ts`); a mocked success here is
 * not evidence of native backend behaviour. The characters are production-shaped: each carries its own `firstMsgIndex`
 * (`characterFormatUpdate` sets it), because a character whose stored core is split can never hold a view basis.
 *
 * R1, R2 and J1 are regression reproducers: the pass that follows an unchanged tainted pass must view the characters that
 * pass re-proved, not encode them whole. In R1, R2 and J1 `a` is the selected character, whose view-only edit is a chat
 * switch (`chatPage`); b and c are unselected residents, whose view-only edit is a `lastInteraction` write. G1-G3, J2
 * and ATK1-3 are compatibility guards that pass before and after: a resident the tainted pass only carried stays
 * unproven, and a write that lands in the window between the pass's read and the loop's unchanged exit is still saved.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeCharacter, makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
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

/** Writes the hook reports are dropped while this is set: the unattributed write the taint exists for. */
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
    // The factory runs inside the world's own module graph: the state, the hook and the marks it reports to must be that graph's copies.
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
    tainted: boolean
    unchanged: boolean
    encoded: string[]
    viewed: string[]
}

type IdleNet = { intervalMs: number, moduleIntervalMs: number, backstopMs: number } | null

const characters = (db: Entry): Entry[] => db.characters as Entry[]

function shaped(chaId: string, extraChats = 0): Record<string, unknown> {
    const c = makeCharacter(chaId)
    c.firstMsgIndex = -1
    for (let i = 0; i < extraChats; i++) {
        (c.chats as Entry[]).push({ id: `${chaId}-chat-${i + 2}`, message: [], note: '', name: '', localLore: [] })
    }
    return c
}

/** Three production-shaped residents a, b, c; a's view-only edit is proven `viewed` before the test's own step. */
async function startPage(idleNet: IdleNet = null, selectA = false) {
    const ids = ['a', 'b', 'c']
    const stored = makeDb('p', [])
    ;(stored as { characters: unknown[] }).characters = ids.map((id) => shaped(id, selectA && id === 'a' ? 1 : 0))
    const live = makeDb('p', [])
    ;(live as { characters: unknown[] }).characters = ids.map((id) => shaped(id, selectA && id === 'a' ? 1 : 0))
    h.db = live as unknown as Entry
    const k: Store2Kit = await startStore2({ db: stored as unknown as Database, idleNet })
    const w: World = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    w.start()
    await sleepReal(150)
    const passes: Pass[] = []
    const hooks: { mid: (() => void) | null } = { mid: null }
    const realPlan = k.encoder.plan.bind(k.encoder)
    k.encoder.plan = async (db: Database, request: SavePassRequest): Promise<SavePlan> => {
        const plan = await realPlan(db, request)
        passes.push({
            marked: [...request.marked], viewOnly: request.viewOnly === undefined ? null : [...request.viewOnly],
            tainted: request.viewBasisReset === true, unchanged: plan.unchanged, encoded: [...plan.encoded], viewed: [...plan.viewed],
        })
        // Runs after the plan's read and before the loop's unchanged exit: the window between the plan and the settle.
        if (request.viewBasisReset === true && hooks.mid !== null) {
            const mid = hooks.mid
            hooks.mid = null
            mid()
        }
        return plan
    }
    const db = h.db
    const idx = (id: string) => characters(db).findIndex((c) => c.chaId === id)
    for (const id of ['a', 'b', 'c']) {
        characters(db)[idx(id)].name = id + '1'
        await settled(w)
    }
    const from = passes.length
    if (selectA) {
        // The writes a character switch makes: the selection and the character's `lastInteraction`.
        stores.selectedCharID.set(idx('a'))
    }
    characters(db)[idx('a')].lastInteraction = 1111
    await settled(w)
    const proven = passes.slice(from).some((p) => p.viewed.includes('a') && !p.encoded.includes('a'))
    expect(proven, 'precondition: the basis is proven').toBe(true)
    return { w, k, passes, db, idx, hooks }
}

type Page = Awaited<ReturnType<typeof startPage>>

/** The step that taints the next pass; every kind but 'placedCloneChanged' leaves the pass unchanged. */
async function taint(page: Page, kind: 'placedClone' | 'placedCloneChanged' | 'listWhole' | 'silent'): Promise<Pass[]> {
    const from = page.passes.length
    const { db, idx } = page
    if (kind === 'placedClone' || kind === 'placedCloneChanged') {
        const plain = JSON.parse(JSON.stringify(characters(db)[idx('b')])) as Entry
        if (kind === 'placedCloneChanged') { plain.name = 'b-changed' }
        characters(db)[idx('b')] = plain
    } else if (kind === 'listWhole') {
        ;(db as { characters: Entry[] }).characters = [...characters(db)]
    } else {
        hookState.suppressed = true
        ;((characters(db)[idx('c')].chats as Entry[])[0]).note = 'SILENT'
        hookState.suppressed = false
        ;(db as { characters: Entry[] }).characters = [...characters(db)]
    }
    await settled(page.w)
    return page.passes.slice(from)
}

async function viewEdit(page: Page, id: string, value: number): Promise<Pass[]> {
    const from = page.passes.length
    characters(page.db)[page.idx(id)].lastInteraction = value
    await settled(page.w)
    return page.passes.slice(from)
}

/** The view-only edit of the selected character: a chat switch writes `chatPage` and nothing else. */
async function pageEdit(page: Page, id: string, chatPage: number): Promise<Pass[]> {
    const from = page.passes.length
    characters(page.db)[page.idx(id)].chatPage = chatPage
    await settled(page.w)
    return page.passes.slice(from)
}

async function savedOf(page: Page, id: string): Promise<Entry> {
    const savedDb = await page.k.saved()
    return (savedDb.characters as unknown as Entry[]).find((c) => c.chaId === id) as Entry
}

describe('an unchanged tainted pass gives back the view bases it re-proved', () => {
    test('R1: a placed clone, then an unchanged tainted pass: a and b are viewed by their next view-only passes', async () => {
        const page = await startPage(null, true)
        const t = await taint(page, 'placedClone')
        expect(t.some((p) => p.tainted && p.unchanged)).toBe(true)
        const s3 = await pageEdit(page, 'a', 1)
        expect(s3.flatMap((p) => p.viewed)).toEqual(['a'])
        expect((await savedOf(page, 'a')).chatPage).toBe(1)
        const s4 = await viewEdit(page, 'b', 3333)
        expect(s4.flatMap((p) => p.viewed)).toEqual(['b'])
        expect((await savedOf(page, 'b')).lastInteraction).toBe(3333)
    })

    test('R2: a list copy, then an unchanged tainted pass: a is viewed by its next view-only pass', async () => {
        const page = await startPage(null, true)
        const t = await taint(page, 'listWhole')
        expect(t.some((p) => p.tainted && p.unchanged)).toBe(true)
        const s3 = await pageEdit(page, 'a', 1)
        expect(s3.flatMap((p) => p.viewed)).toEqual(['a'])
        expect((await savedOf(page, 'a')).chatPage).toBe(1)
    })

    test('J1: with the idle net running, the view pass after an unchanged tainted list copy views a and no later pass encodes it', async () => {
        const page = await startPage({ intervalMs: 100, moduleIntervalMs: 1_000_000_000, backstopMs: 30_000 }, true)
        const t = await taint(page, 'listWhole')
        expect(t.some((p) => p.tainted && p.unchanged)).toBe(true)
        const after = page.passes.length
        const s3 = await pageEdit(page, 'a', 1)
        await sleepReal(300)
        await settled(page.w)
        expect(s3.flatMap((p) => p.viewed)).toEqual(['a'])
        expect(page.passes.slice(after).flatMap((p) => p.encoded)).not.toContain('a')
        expect((await savedOf(page, 'a')).chatPage).toBe(1)
    })

    test('G1: an unattributed chat write on carried c, then a view-only edit of c: c is encoded whole and the saved note equals the live one', async () => {
        const page = await startPage()
        const t = await taint(page, 'silent')
        expect(t.some((p) => p.tainted && p.unchanged)).toBe(true)
        const s3 = await viewEdit(page, 'c', 2222)
        expect(s3.flatMap((p) => p.encoded)).toContain('c')
        const saved = await savedOf(page, 'c')
        expect(((saved.chats as Entry[])[0]).note).toBe('SILENT')
    })

    test('G2: after a list copy, carried c is encoded whole on its view-only pass', async () => {
        const page = await startPage()
        await taint(page, 'listWhole')
        const s3 = await viewEdit(page, 'c', 2222)
        expect(s3.flatMap((p) => p.encoded)).toContain('c')
        expect((await savedOf(page, 'c')).lastInteraction).toBe(2222)
    })

    test('J2: with the idle net running, carried c is encoded whole after an unchanged tainted list copy and the saved value equals the live one', async () => {
        const page = await startPage({ intervalMs: 100, moduleIntervalMs: 1_000_000_000, backstopMs: 30_000 })
        await taint(page, 'listWhole')
        const s3 = await viewEdit(page, 'c', 2222)
        await sleepReal(300)
        await settled(page.w)
        expect(s3.flatMap((p) => p.encoded)).toContain('c')
        expect((await savedOf(page, 'c')).lastInteraction).toBe(2222)
    })

    test('G3: a committing tainted pass leaves carried c without a basis', async () => {
        const page = await startPage()
        const t = await taint(page, 'placedCloneChanged')
        expect(t.some((p) => p.tainted && !p.unchanged)).toBe(true)
        const s3 = await viewEdit(page, 'c', 2222)
        expect(s3.flatMap((p) => p.encoded)).toContain('c')
    })

    test('ATK1: a hooked chat write to a between the plan and the unchanged exit is saved by the next pass', async () => {
        const page = await startPage()
        page.hooks.mid = () => { ((characters(page.db)[page.idx('a')].chats as Entry[])[0]).note = 'MID' }
        const t = await taint(page, 'listWhole')
        expect(t.some((p) => p.tainted && p.unchanged)).toBe(true)
        const saved = await savedOf(page, 'a')
        expect(((saved.chats as Entry[])[0]).note).toBe('MID')
        await viewEdit(page, 'a', 2222)
        const again = await savedOf(page, 'a')
        expect(((again.chats as Entry[])[0]).note).toBe('MID')
        expect(again.lastInteraction).toBe(2222)
    })

    test('ATK2: a hooked chat write to a in the window, with a view edit in the same window, is saved', async () => {
        const page = await startPage()
        page.hooks.mid = () => {
            ((characters(page.db)[page.idx('a')].chats as Entry[])[0]).note = 'MID2'
            characters(page.db)[page.idx('a')].lastInteraction = 4444
        }
        await taint(page, 'listWhole')
        const saved = await savedOf(page, 'a')
        expect(((saved.chats as Entry[])[0]).note).toBe('MID2')
        expect(saved.lastInteraction).toBe(4444)
    })

    test('ATK3: an unattributed write to a in the window plus a taint-causing list write, then a view edit of a, is saved', async () => {
        const page = await startPage()
        page.hooks.mid = () => {
            hookState.suppressed = true
            ;((characters(page.db)[page.idx('a')].chats as Entry[])[0]).note = 'MIDSILENT'
            hookState.suppressed = false
            ;(page.db as { characters: Entry[] }).characters = [...characters(page.db)]
        }
        await taint(page, 'listWhole')
        await viewEdit(page, 'a', 5555)
        const saved = await savedOf(page, 'a')
        expect(((saved.chats as Entry[])[0]).note).toBe('MIDSILENT')
        expect(saved.lastInteraction).toBe(5555)
    })
})
