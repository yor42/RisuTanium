/**
 * Saved Utility conversations over the real store2 save loop (Tauri kind, in-memory backend), the real change effects and the
 * real send pipeline, with the loop sleeps parked where a hidden page's timers would stop. What this pins: a send and a hide
 * put the whole conversation in the committed tree; every writer mutation reaches it, including an in-place nested write;
 * a persisted Continue removes the capped pair from the committed tree; the stored error is redacted by the real redactor.
 * Mocked store and request; not native WebView evidence.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { createWorldKit, settled, sleepReal, until, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import type { Database } from 'src/ts/storage/database.svelte'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'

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
const request = vi.hoisted(() => ({ main: vi.fn() }))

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
    vi.stubGlobal('safeStructuredClone', structuredClone)
    request.main.mockReset()
    request.main.mockResolvedValue({ type: 'success', result: 'reply' })
    h.broadcasts.length = 0
    h.channels.length = 0
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    vi.doMock('src/ts/process/request/request', () => ({ requestChatDataMain: request.main }))
    // The pipeline's import chain reaches the parser's template helpers, which the shared loop mock leaves out.
    vi.doMock('src/ts/parser/parser.svelte', async (importOriginal) => ({
        ...(await importOriginal<typeof import('src/ts/parser/parser.svelte')>()),
        hasher: (text: string) => text,
    }))
    vi.doMock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
        ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
        isDesktopTransport: () => true,
    }))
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
    Reflect.deleteProperty(document, 'visibilityState')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

function setVisibility(state: 'visible' | 'hidden'): void {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
}

async function startPage(db: Database): Promise<{ w: World, k: Store2Kit, db: Entry }> {
    const seeded = db as unknown as Entry
    seeded.customAPIFormat = 0
    seeded.useInstructPrompt = false
    seeded.taskPresets = [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }]
    seeded.utilityWorkspaces = []
    h.db = seeded
    const k = await startStore2({ db })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    // The page installs the write hook right after creating DBState; the mocked store has none, and the hook is what
    // marks a mutation that asks for no immediate save.
    const { installDbWriteHook } = await import('src/ts/storage/dbWriteHook')
    installDbWriteHook(stores.DBState, { selectedChaId: () => undefined })
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    w.start()
    await sleepReal(150)
    return { w, k, db: h.db }
}

/** The pipeline and the writer in the world's own graph, so they share the loop's reactive state and the installed hooks. */
async function modules() {
    await import('src/ts/globalApi.svelte')
    const store = await import('src/ts/process/utility/conversations/conversationStore')
    const pipeline = await import('src/ts/process/utility/utilityConversation.svelte')
    const hide = await import('src/ts/process/saveOnHide')
    const toolLoop = await import('src/ts/process/request/toolLoop')
    return { store, pipeline, hide, toolLoop }
}

const savedConversations = async (k: Store2Kit): Promise<Conversation[]> =>
    ((await k.saved()) as unknown as { utilityConversations?: Conversation[] }).utilityConversations ?? []

describe('saved Utility conversations against the real store2 loop', () => {
    test('T1: two sends and a hide commit the whole conversation under its id', async () => {
        const page = await startPage(buildSmall(4))
        const { pipeline, hide } = await modules()
        h.parked.add(page.w.id)
        await sleepReal(200)
        setVisibility('hidden')

        await pipeline.sendUtility('p1', 'first question')
        await pipeline.sendUtility('p1', 'second question')
        hide.flushPageBeforeLeaving()
        await until(async () => ((await savedConversations(page.k))[0]?.turns.length ?? 0) === 4, 'the conversation to commit', 4000)

        const stored = (await savedConversations(page.k))
        expect(stored).toHaveLength(1)
        expect(stored[0].id).toBe(pipeline.getUtilityConversationId())
        expect(stored[0].turns.map((turn) => turn.content)).toEqual(['first question', 'reply', 'second question', 'reply'])
        expect(stored[0].turns.map((turn) => turn.state ?? 'user')).toEqual(['user', 'done', 'user', 'done'])
        // Nothing of the conversation is left out. The loop itself does not report clean here: a send that waits for the store
        // or a reply lets it start a save in between, and its next sleep is parked.
        expect(stored[0]).toEqual(JSON.parse(JSON.stringify((page.db.utilityConversations as Conversation[])[0])))
    })

    test('T13: every writer mutation and an in-place nested write reach the committed tree after a hide', async () => {
        const page = await startPage(buildSmall(4))
        const { store, pipeline, hide } = await modules()
        await pipeline.sendUtility('p1', 'seed')
        const id = pipeline.getUtilityConversationId()
        await until(async () => (await savedConversations(page.k)).length === 1, 'the seed conversation to commit', 8000)
        await settled(page.w)
        h.parked.add(page.w.id)
        await sleepReal(200)
        setVisibility('hidden')

        store.writeRecordField(id, { key: 'usage', value: { input: 3, output: 4 } })
        store.writeRecordField(id, { key: 'lastPrompt', value: 'the last prompt' })
        const other = store.createConversation({
            id: 'kit-other', record: store.newConversationRecord({ workspaceId: null, preset: null, firstText: 'other', at: 5 }),
            turns: [{ id: 't1', role: 'user', content: 'other question', at: 5 }],
        })
        expect(other.ok).toBe(true)
        // An in-place nested write on a saved turn: the whole assignment is marked by the write hook, so it commits too.
        const live = (page.db.utilityConversations as Conversation[]).find((item) => item.id === id)!
        live.turns[0].content = 'seed edited in place'
        hide.flushPageBeforeLeaving()
        await until(async () => (await savedConversations(page.k)).length === 2, 'both conversations to commit', 4000)

        const stored = await savedConversations(page.k)
        const first = stored.find((item) => item.id === id)!
        expect(first.turns[0].content).toBe('seed edited in place')
        expect(first.record.lastPrompt).toBe('the last prompt')
        expect(first.record.usage).toEqual({ input: 3, output: 4 })
        expect(stored.find((item) => item.id === 'kit-other')!.turns[0].content).toBe('other question')

        expect(store.deleteConversation(id)).toBe(true)
        hide.flushPageBeforeLeaving()
        await until(async () => (await savedConversations(page.k)).length === 1, 'the delete to commit', 4000)
        expect((await savedConversations(page.k))[0].id).toBe('kit-other')
        expect(JSON.stringify(await savedConversations(page.k))).not.toContain('streaming')
    })

    test('T41: a persisted Continue commits without the capped pair', async () => {
        const page = await startPage(buildSmall(4))
        const { pipeline, toolLoop } = await modules()
        request.main.mockImplementationOnce(async (arg: { toolLoop?: { capped?: boolean } }) => {
            if (arg.toolLoop) {
                arg.toolLoop.capped = true
            }
            return toolLoop.capResult()
        })
        await pipeline.sendUtility('p1', 'go')
        await until(async () => (await savedConversations(page.k))[0]?.turns[1]?.state === 'failed', 'the capped turn to commit', 8000)
        const cappedIds = (await savedConversations(page.k))[0].turns.map((turn) => turn.id)
        request.main.mockResolvedValue({ type: 'success', result: 'fixed' })

        const result = await pipeline.continueUtility('p1')
        await until(async () => (await savedConversations(page.k))[0]?.turns[1]?.state === 'done', 'the continued turn to commit', 8000)

        expect(result).toMatchObject({ status: 'sent', saved: true })
        const turns = (await savedConversations(page.k))[0].turns
        expect(turns.map((turn) => turn.content)).toEqual(['go', 'fixed'])
        expect(turns.some((turn) => cappedIds.includes(turn.id))).toBe(false)
    })

    test('T62: a bind-later commits assistantId and boundLater, and the turns and updatedAt stay as committed', async () => {
        const page = await startPage(buildSmall(4))
        const { store, hide } = await modules()
        const made = store.createConversation({
            id: 'kit-bind', record: store.newConversationRecord({ workspaceId: null, preset: null, firstText: 'ask', at: 5 }),
            turns: [{ id: 't1', role: 'user', content: 'ask', at: 5 }, { id: 't2', role: 'assistant', content: 'answer', at: 6, state: 'done' }],
        })
        expect(made.ok).toBe(true)
        await until(async () => (await savedConversations(page.k)).length === 1, 'the conversation to commit', 8000)
        await settled(page.w)
        const committed = (await savedConversations(page.k))[0]
        h.parked.add(page.w.id)
        await sleepReal(200)
        setVisibility('hidden')

        expect(store.bindConversationAssistant('kit-bind', 'asst-1', 777)).toEqual({ ok: true })
        hide.flushPageBeforeLeaving()
        await until(async () => (await savedConversations(page.k))[0]?.record.assistantId === 'asst-1', 'the bind to commit', 4000)

        const stored = (await savedConversations(page.k))[0]
        expect(stored.record.boundLater).toEqual({ v: 1, at: 777, afterTurn: 't2' })
        expect(stored.record.updatedAt).toBe(committed.record.updatedAt)
        expect(stored.turns).toEqual(committed.turns)
    })

    test('T62b: a reply settled with a used-memory member commits it and a reload of the committed tree reads it back unchanged', async () => {
        const page = await startPage(buildSmall(4))
        const { store, hide } = await modules()
        const { readUsedMemory } = await import('src/ts/process/utility/conversations/usedMemory')
        h.parked.add(page.w.id)
        await sleepReal(200)
        setVisibility('hidden')
        const member = {
            v: 1,
            owner: { kind: 'assistant', assistantId: 'a-1' },
            total: 3,
            cross: 1,
            items: [{ k: 'note', id: 'n1', h: 'h1' }, { k: 'turn', c: 'c9', t: 't9', h: 'h2', x: 1 }],
        }
        expect(store.createConversation({ id: 'kit-mem', record: store.newConversationRecord({ workspaceId: null, preset: null, firstText: 'q', at: 5 }), turns: [] }).ok).toBe(true)
        expect(store.appendUserTurn('kit-mem', { id: 'u1', role: 'user', content: 'q', at: 6 }, null).ok).toBe(true)
        expect(store.settleAssistantTurn('kit-mem', { id: 'a1', role: 'assistant', content: 'r', at: 7, state: 'done', usedMemory: member }, 0).ok).toBe(true)
        hide.flushPageBeforeLeaving()
        await until(async () => ((await savedConversations(page.k)).find((item) => item.id === 'kit-mem')?.turns.length ?? 0) === 2, 'the conversation to commit', 4000)

        const turn = (await savedConversations(page.k)).find((item) => item.id === 'kit-mem')!.turns[1]
        expect(turn.usedMemory).toEqual(member)
        expect(readUsedMemory(turn)).toEqual({ kind: 'list', member })
    })

    test('T32: a failed turn is stored with the real redactor and the Bearer rule applied before the cut', async () => {
        const page = await startPage(buildSmall(4))
        const secret = 'sk-KITSECRET0123456789abcdefghij'
        page.db.openAIKey = secret
        const { pipeline } = await modules()
        request.main.mockResolvedValue({ type: 'fail', result: `bad key ${secret} header Authorization: Bearer abc.def-123 ${'z'.repeat(40_000)}` })

        await pipeline.sendUtility('p1', 'go')
        await until(async () => (await savedConversations(page.k))[0]?.turns[1]?.state === 'failed', 'the failed turn to commit', 8000)

        const stored = (await savedConversations(page.k))[0].turns[1]
        expect(stored.error).toBeDefined()
        expect(stored.error).not.toContain(secret)
        expect(stored.error).not.toContain('abc.def-123')
        expect(stored.error).toContain('Bearer [redacted]')
        expect(JSON.stringify(await savedConversations(page.k))).not.toContain(secret)
    })
})
