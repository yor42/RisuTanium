// @vitest-environment node

/**
 * The import of the runner's suggestion cards on an attended Node page, against the real `server/node/server.cjs` outbox:
 * records built by the real header builder from drafts the real tools made, appended by the runner key and taken, read and
 * consumed by the attended key. The intake, the conversation writer, the card apply and its writers, the Studio history
 * service, the state file over a memory store and the "Always" list are real; the save loop, the tree proof and the page states
 * are switches this file sets.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'

const dbRef = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))
const page = vi.hoisted(() => ({
    store: null as ByteStore | null, marks: 0, committed: 0, covers: true, current: true,
    /** A run is live in chat `c1`. */
    busy: false, reloads: [] as string[],
    editor: { open: false, value: '', mode: 'default', language: 'markdown' },
    /** Runs when a closed character is loaded for a card; `refused` fails that load. */
    load: null as null | ((chaId: string) => Promise<'refused' | void>),
    /** A store read that fails now. */
    failRead: null as null | ((key: string) => boolean),
    /** What the page's tree answers: run before each proof. */
    peerSaved: false,
    summaries: [] as unknown[][],
}))

// The real server fixture needs the node environment, where the page modules still need a DOM.
await vi.hoisted(async () => {
    const { Window } = await import('happy-dom')
    const window = new Window({ url: 'http://localhost/' })
    Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true })
    Object.assign(globalThis, {
        window: globalThis, addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window),
        location: window.location, requestAnimationFrame: window.requestAnimationFrame.bind(window), document: window.document, localStorage: window.localStorage,
        matchMedia: window.matchMedia.bind(window), CustomEvent: window.CustomEvent, HTMLElement: window.HTMLElement, Node: window.Node,
    })
})

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => new Proxy({} as ByteStore, {
            get: (_target, name) => {
                if (name === 'then') {
                    return undefined
                }
                return (...args: unknown[]) => {
                    if (name === 'read' && page.failRead?.(String(args[0])) === true) {
                        return Promise.reject(new Error('read failed'))
                    }
                    const store = page.store as unknown as Record<string, (...rest: unknown[]) => unknown>
                    return store[name as string](...args)
                }
            },
        }),
        getAppStoreKind: async () => 'tauri',
    }
})
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('src/ts/characterMetaLog', () => ({ logChange: vi.fn(), logChanges: vi.fn() }))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: dbRef, popUpEditorStore: page.editor,
        CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: -1 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
        alertStore: writable({ type: 'none', msg: '' }), settingsOpen: writable(false), MobileGUI: writable(false),
        botMakerMode: writable(false), loadedStore: writable(false), LoadingStatusState: { text: '' },
        bodyIntercepterStore: writable(null), savingStoppedReason: writable(null), MobileGUIStack: writable([]),
        OpenRealmStore: writable(null), clearCharEmotionCache: () => { },
    }
})
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({
    addUsageTo: vi.fn(),
    reloadOpenConversation: (conversationId: string) => { page.reloads.push(conversationId) },
    utilityCannotSave: () => null,
    utilityConversation: {},
    shownTurnOf: (turn: unknown) => turn,
    labelledTurn: (turn: unknown) => turn,
    carriesSummaryText: () => true,
    readsAppDataFor: (id: string) => (dbRef.db.utilityAssistants as Array<{ id: string, readsAppData?: boolean }>).find((each) => each.id === id)?.readsAppData === true,
}))
vi.mock('src/ts/process/utility/schedules/runNotes', () => ({ runPromptMessages: vi.fn() }))
vi.mock('src/ts/process/utility/utilityRuns.svelte', () => ({ utilityRunLive: (conversationId: string) => page.busy && conversationId === 'c1' }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/store2/baselineStamp', () => ({ bootBaselineStamp: () => ({ known: true, stamp: 's1' }) }))
vi.mock('src/ts/globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(), getCommittedSaveMarkCount: () => page.committed, getSaveMarkCount: () => page.marks, isSavingStopped: () => false,
    onSavingStopped: () => () => { },
    requestSaveNow: () => {
        if (page.covers) {
            page.marks += 1
            page.committed = page.marks
        }
    },
}))
vi.mock('src/ts/studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('src/ts/storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => false,
    isSaveLoopParked: () => false,
    withCurrentTree: async (judge: () => unknown) => (page.current && !page.peerSaved ? { current: true, value: judge() } : { current: false }),
}))
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertToast: vi.fn() }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: () => 1, postUndoToast: () => 1, toastHost: { postTask: () => 7, updateTask: () => { }, endTask: () => { } },
}))
vi.mock('src/ts/studio/history/studioHistoryService.svelte', async (importOriginal) => {
    const { createOwnerHistoryService } = await import('src/ts/studio/history/ownerHistory.svelte')
    const { createClaimDouble, createMemoryStudioStore } = await import('src/ts/studio/history/tests/studioStoreDoubles')
    const { createFakeClock } = await import('src/ts/studio/history/tests/historyTestKit.test-helpers')
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }), claim: createClaimDouble(), clock: createFakeClock(1000), pageSession: 'p1',
        getVisitId: () => '', getMarkCount: () => 0, registerLeaveFlush: () => () => { },
        openModuleId: (await import('src/ts/studio/assets/openModuleForm.svelte')).moduleWriteTargetId,
    })
    return { ...(await importOriginal<typeof import('src/ts/studio/history/studioHistoryService.svelte')>()), loadStudioHistoryService: async () => service }
})
vi.mock('src/ts/process/coldCharacterAccess', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/coldCharacterAccess')>()
    return {
        ...actual,
        restoreArchivedForWriteQuiet: async (chaId: string) => {
            if (await page.load?.(chaId) === 'refused') {
                return { status: 'refused' as const }
            }
            return await actual.restoreArchivedForWriteQuiet(chaId)
        },
    }
})
vi.mock('../summaryIntake', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../summaryIntake')>()
    return {
        ...actual,
        importSummaries: async (...args: Parameters<typeof actual.importSummaries>) => {
            page.summaries.push([...args[0]])
            await actual.importSummaries(...args)
        },
    }
})

import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair } from 'src/ts/storage/tests/nodeScheduleKeys'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { applyHybridCard, undoHybridCard } from 'src/ts/iris/irisCardApply'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { loadStudioHistoryService } from 'src/ts/studio/history/studioHistoryService.svelte'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { selIdState } from 'src/ts/stores.svelte'
import { presetNamed } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import type { Database } from 'src/ts/storage/database.svelte'
import { assignPresetIds } from 'src/ts/storage/presetMeta'
import { ASSISTANT, EPOCH, unattendedRun } from 'src/ts/iris/tests/unattendedKit.test-helpers'
import { addReadGrant, APPDATA_READ_GRANTS_KEY } from '../../../mcp/appdata/appDataReadGrants'
import { newConversationRecord } from '../../conversations/conversationStore'
import type { Conversation, Turn } from '../../conversations/conversationModel'
import { irisCardsMember, readIrisCardShapes, type IrisCardDraft, type PendingIrisItem } from '../../conversations/irisCards'
import { cardsHeader } from '../cardsRecord'
import { buildPauseEntry } from '../pausedCall'
import { overtakenCards } from '../cardsOrder'
import { importCards, resetCardsIntakeForTests, startCards, type CardsIntakeSeams } from '../cardsIntake'
import { createNodeIntakeHost, nodeIntakeSeams, resetNodeIntakeForTests, startNodeScheduleIntake } from '../nodeIntakeHost'
import { outboxAppend, pauseAnswer, pauseClaim, pauseContinue, pauseCreate, pauseFinish, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { makeArm } from '../scheduleArmHash'
import { createScheduleIntake } from '../scheduleIntake'
import { CARDS_ATTEMPT, schedRecordKey } from '../scheduleRecordKey'
import { SCHEDULE_STATE_KEY } from '../scheduleState'

const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const SECOND_PAGE = '00000000-0000-4000-8000-000000000002'

let fixture: NodeServerFixture
let runnerToken: () => Promise<string>
const faults = { consume: 0, bodyOf: '' as string, listHold: null as null | Promise<void> }
/** Each test uses keys of its own: the server's takes live in memory. */
let slot = 0

function transport(token: () => Promise<string>): void {
    setNodeRunnerTransportForTests({
        fetch: async (url, init) => {
            const path = String(url)
            const method = (init as RequestInit | undefined)?.method
            if (method === 'DELETE' && faults.consume > 0) {
                faults.consume -= 1
                return new Response('{}', { status: 500 })
            }
            if (faults.bodyOf !== '' && path.includes(`${encodeURIComponent(faults.bodyOf)}/body`)) {
                return new Response('{}', { status: 500 })
            }
            if (method === 'GET' && path.startsWith('/api/schedule/outbox?') && faults.listHold !== null) {
                await faults.listHold
            }
            return fetch(`${fixture.baseUrl}${url}`, init)
        },
        authHeader: token,
    })
}

beforeAll(async () => {
    fixture = await startNodeServer({ env: { ...FAST_RUNNER_POLL } })
    const runner = await createKeyPair()
    await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
    runnerToken = () => runner.token()
    const put = await fetch(`${fixture.baseUrl}/api/schedule/state`, {
        method: 'PUT',
        headers: { 'risu-auth': await fixture.authHeader(), 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} }),
    })
    expect(put.status).toBe(200)
}, 60_000)

afterAll(async () => {
    setNodeRunnerTransportForTests(null)
    await fixture?.stop()
}, 60_000)

type Row = Record<string, unknown>

const replyKey = (n: number): string => schedRecordKey('r1', SLOT, SLOT_AT + slot * 100 + n, 1)
const cardsKey = (n: number): string => schedRecordKey('r1', SLOT, SLOT_AT + slot * 100 + n, CARDS_ATTEMPT)

const mk = (chaId: string): Row => ({
    type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', backgroundHTML: '',
    chatPage: 0, chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    globalLore: [], customscript: [], alternateGreetings: ['g0'], triggerscript: [],
})

const chat = (id: string, replies: number[], content = 'pong'): Conversation => ({
    id,
    record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), mode: 'utility' } as Conversation['record'],
    turns: replies.flatMap((n): Turn[] => [
        { id: `${replyKey(n)}/u`, role: 'user', content: 'ping', at: 2 },
        { id: `${replyKey(n)}/a`, role: 'assistant', content, at: 2, state: 'done' },
    ]),
})

const db = (): Row => dbRef.db as Row
const character = (chaId: string): Row => (db().characters as Row[]).find((row) => row.chaId === chaId)!
const persona = (): unknown => (db().personas as Row[])[0].personaPrompt
const conversation = (id = 'c1'): Conversation => (db().utilityConversations as Conversation[]).find((each) => each.id === id)!
const replyOf = (n: number, id = 'c1'): Turn => conversation(id).turns.find((turn) => turn.id === `${replyKey(n)}/a`)!

/** What each card of the reply `n` reads as: its decision, or the reason it waits for. */
function cards(n: number, id = 'c1'): string[] {
    const read = readIrisCardShapes(replyOf(n, id))
    return read.kind !== 'items' ? [] : read.items.map((shape) => shape.kind === 'pending' ? `pending:${shape.item.left ?? ''}`
        : shape.kind === 'decided' ? shape.item.outcome : 'unknown')
}

/** The state file: the schedules' switch and the arms. */
async function writeState(over: { on?: boolean, arms?: Row } = {}): Promise<void> {
    const arms = over.arms ?? { r1: makeArm('h1', SLOT_AT, { tools: true, files: false, appData: true }) }
    await page.store!.write(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, runs: { on: over.on ?? true }, arms })), 'unconditional')
}

beforeEach(async () => {
    slot += 1
    const outbox = join(fixture.saveDir, '__schedule-outbox')
    for (const name of existsSync(outbox) ? readdirSync(outbox) : []) {
        rmSync(join(outbox, name))
    }
    Object.assign(page, { store: createMemoryByteStore(), marks: 0, committed: 0, covers: true, current: true, busy: false, reloads: [], load: null, failRead: null, peerSaved: false, summaries: [] })
    page.editor.open = false
    Object.assign(faults, { consume: 0, bodyOf: '', listHold: null })
    resetNodeIntakeForTests()
    resetCardsIntakeForTests()
    resetStudioScreenForTests()
    selIdState.selId = -1
    setPageStorageMode({ kind: 'store2' })
    transport(() => fixture.authHeader())
    dbRef.db = {
        utilitySchedules: [{ v: 1, id: 'r1', action: 'run', target: { kind: 'conversation', conversationId: 'c1' }, trigger: { kind: 'daily', at: '08:00' }, createdAt: 1, updatedAt: 1, text: 'ping' }],
        utilityConversations: [chat('c1', [1, 2, 3]), chat('c2', [1, 2, 3])],
        utilityAssistants: [
            { v: 1, id: ASSISTANT, name: 'A', presetId: 'p1', readsAppData: true, readsEpoch: EPOCH },
            { v: 1, id: 'as-2', name: 'B', presetId: 'p1', readsAppData: true, readsEpoch: EPOCH },
        ],
        characters: [mk('C'), mk('D')], characterOrder: ['C', 'D'], modules: [], enabledModules: [],
        personas: [{ id: 'p', name: 'Me', personaPrompt: 'old persona', note: '', icon: '' }],
        selectedPersona: 0, botPresets: [], botPresetsId: 0, loadouts: [], plugins: [], temperature: 80, username: 'Me', personaPrompt: 'old persona',
    }
    await writeState()
    await addReadGrant(ASSISTANT, 'C', EPOCH)
    await addReadGrant(ASSISTANT, 'D', EPOCH)
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
    resetCardsIntakeForTests()
})

type Call = (tool: string, args: unknown) => Promise<string>

/** The cards a run would hold after calling the real tools. */
async function draftsOf(work: (call: Call) => Promise<unknown>): Promise<IrisCardDraft[]> {
    const run = unattendedRun()
    await work(run.call)
    expect(run.held.items().length).toBeGreaterThan(0)
    return run.held.items()
}

const describeOf = (chaId: string, description: string) => async (call: Call): Promise<void> => {
    await call('app_open_character', { id: chaId })
    await call('iris-propose-character-edit', { description })
}
const personaOf = (description: string) => (call: Call) => call('iris-propose-persona-edit', { persona: 'p', description })

async function post(header: string, body: string): Promise<void> {
    transport(runnerToken)
    expect((await outboxAppend(header, Buffer.from(body).toString('base64'))).status).toBe(200)
    transport(() => fixture.authHeader())
}

type Over = { chat?: string, createdAt?: number, body?: string, assistantId?: string, schedule?: string, edit?: (header: Row & { blob: Row }) => void }

/** A cards record as the runner builds it, for the reply `n`. */
async function append(n: number, drafts: IrisCardDraft[], over: Over = {}): Promise<void> {
    const body = over.body ?? JSON.stringify(irisCardsMember(drafts))
    let line = cardsHeader({
        key: cardsKey(n), restoreGen: 0, at: n * 1000, bodyBytes: Buffer.byteLength(body),
        blob: {
            conversationId: over.chat ?? 'c1', reply: replyKey(n), schedule: over.schedule ?? 'r1', armHash: 'h1',
            assistantId: over.assistantId ?? ASSISTANT, readsEpoch: EPOCH, createdAt: over.createdAt ?? n * 1000,
        },
    })
    if (over.edit !== undefined) {
        const parsed = JSON.parse(line) as Row & { blob: Row }
        over.edit(parsed)
        line = JSON.stringify(parsed)
    }
    await post(line, body)
}

/** One page: its own listing of the server now. */
async function pageOf(by?: string): Promise<{ items: unknown[], seams: CardsIntakeSeams }> {
    const real = createNodeIntakeHost()
    await real.listOutcomes()
    const items = real.takeSummaries()
    const host = by === undefined ? real : { ...real, outboxTake: (key: string, _by: string, gen: number, free?: boolean) => real.outboxTake(key, by, gen, free) }
    const seams: CardsIntakeSeams = {
        ...nodeIntakeSeams(host), host,
        currentTree: async (judge) => (page.current && !page.peerSaved ? { current: true, value: judge() } : { current: false }),
        conversationGone: (id) => !(db().utilityConversations as Array<{ id: string }>).some((each) => each.id === id),
        again: vi.fn(),
    }
    return { items, seams }
}

const run = async (by?: string): Promise<CardsIntakeSeams> => {
    const { items, seams } = await pageOf(by)
    await importCards(items, seams)
    return seams
}

async function remaining(): Promise<string[]> {
    const host = createNodeIntakeHost()
    await host.listOutcomes()
    return (host.takeSummaries() as Array<{ key: string }>).map((item) => item.key).sort()
}

const keys = (...n: number[]): string[] => n.map(cardsKey).sort()

/** Holds the load of character `chaId`: `reached` settles when a card gets there, `release` lets it go on. */
function barrier(chaId: string): { reached: Promise<void>, release: () => void } {
    let arrive: () => void
    let release: () => void
    const reached = new Promise<void>((resolve) => { arrive = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    page.load = async (loaded) => {
        if (loaded === chaId) {
            arrive()
            await gate
        }
    }
    return { reached, release: () => release() }
}

const both = async (call: Call): Promise<void> => {
    await describeOf('C', 'new C')(call)
    await describeOf('D', 'new D')(call)
}

describe('T6: a page applies the cards of a record and removes it', () => {
    test('a persona and a character card in one pass; Undo gives the old values', async () => {
        await append(1, await draftsOf(async (call) => {
            await personaOf('new persona')(call)
            await describeOf('C', 'new C')(call)
        }))

        await run()

        expect(cards(1)).toEqual(['applied', 'applied'])
        expect([persona(), character('C').desc]).toEqual(['new persona', 'new C'])
        expect(await remaining()).toEqual([])
        expect(page.reloads).toContain('c1')
        expect(await undoHybridCard('c1', `${replyKey(1)}/a`, 1)).not.toBe('ignored')
        // The history undoes the character that is open in the Studio.
        selIdState.selId = 0
        studioScreen.chaId = 'C'
        expect((await loadStudioHistoryService()).undo(characterOwnerKey('C'))).toMatchObject({ ok: true })
        expect([persona(), character('C').desc]).toEqual(['old persona', 'd0'])
    }, 60_000)

    test('the intake pass of the page starts the cards, and the summary importer gets none', async () => {
        await append(1, await draftsOf(personaOf('new persona')))

        await startNodeScheduleIntake('visible')

        await vi.waitFor(async () => expect(await remaining()).toEqual([]), { timeout: 10_000 })
        expect(persona()).toBe('new persona')
        expect(page.summaries).toEqual([])
    }, 60_000)
})

describe('T7: two pages', () => {
    test('the page without the take applies nothing and keeps the record; nothing is made twice afterwards', async () => {
        await append(1, await draftsOf(both))
        const held = barrier('D')
        const first = run()
        await held.reached
        page.load = null
        const before = conversation()

        await Promise.race([run(SECOND_PAGE), new Promise((_resolve, reject) => setTimeout(() => reject(new Error('the second page waited for the first')), 3000))])

        expect(conversation()).toBe(before)
        expect(await remaining()).toEqual(keys(1))
        held.release()
        await first
        const after = conversation()
        await run(SECOND_PAGE)
        expect(conversation()).toBe(after)
        expect(cards(1)).toEqual(['applied', 'applied'])
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('T8: a part edited between the run and the visit', () => {
    test('that card stays with its reason, the other is applied, and the record is removed', async () => {
        await append(1, await draftsOf(both))
        character('C').desc = 'edited by hand'

        await run()

        expect(cards(1)).toEqual(['pending:changed', 'applied'])
        expect([character('C').desc, character('D').desc]).toEqual(['edited by hand', 'new D'])
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('T9: a permission that is clearly off since the run', () => {
    test.each<[string, () => Promise<void>]>([
        ['the arm no longer reads app data', () => writeState({ arms: { r1: makeArm('h1', SLOT_AT, { tools: true, files: false }) } })],
        ['the schedule was edited', () => writeState({ arms: { r1: makeArm('h2', SLOT_AT, { tools: true, files: false, appData: true }) } })],
        ['the schedules are off', () => writeState({ on: false })],
    ])('%s: every card stays for the permission and the record is removed', async (_label, change) => {
        await append(1, await draftsOf(both))
        await change()

        await run()

        expect(cards(1)).toEqual(['pending:permission', 'pending:permission'])
        expect(character('C').desc).toBe('d0')
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('turned off between two cards: the first is made, the second stays', async () => {
        await append(1, await draftsOf(both))
        page.load = async (chaId) => {
            if (chaId === 'C') {
                await writeState({ on: false })
            }
        }

        await run()

        expect(cards(1)).toEqual(['applied', 'pending:permission'])
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('T10: a page that replaces one that stopped midway', () => {
    const createThenDescribe = async (call: Call): Promise<void> => {
        await call('iris-propose-character-create', { name: 'Mira' })
        await describeOf('C', 'new C')(call)
    }
    const names = (): unknown[] => (db().characters as Row[]).map((row) => row.name)

    test('the next page applies only the second card', async () => {
        await append(1, await draftsOf(createThenDescribe))
        page.load = async (chaId) => {
            if (chaId === 'C') {
                page.current = false
            }
        }
        await run()
        expect(cards(1)).toEqual(['applied', 'pending:'])
        expect(await remaining()).toEqual(keys(1))
        page.load = null
        page.current = true
        resetCardsIntakeForTests()

        await run()

        expect(cards(1)).toEqual(['applied', 'applied'])
        expect(names().filter((name) => name === 'Mira')).toHaveLength(1)
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('a page that does not see what the earlier holder saved writes nothing', async () => {
        await append(1, await draftsOf(createThenDescribe))
        const { items, seams } = await pageOf()
        const before = conversation()
        const take = seams.host.outboxTake
        seams.host = { ...seams.host, outboxTake: async (key, by, gen, free) => {
            const answer = await take(key, by, gen, free)
            // The earlier holder's save landed just before the take was given.
            page.peerSaved = true
            return answer
        } }

        await importCards(items, seams)

        expect(conversation()).toBe(before)
        expect(await remaining()).toEqual(keys(1))
    }, 60_000)
})

describe('T11: a busy app', () => {
    test('later: nothing is written, a fresh list is asked for after 15 s, and the newer record did not overtake', async () => {
        await append(1, await draftsOf(personaOf('first')))
        await append(2, await draftsOf(describeOf('C', 'new C')), { chat: 'c2' })
        page.busy = true
        const timers = vi.spyOn(globalThis, 'setTimeout')

        const seams = await run()

        // The transport's own timeouts share the delay; the retry is the last one armed.
        const retry = timers.mock.calls.filter((call) => call[1] === 15_000).at(-1)
        expect(retry).toBeDefined()
        expect(seams.again).not.toHaveBeenCalled()
        expect(character('C').desc).toBe('d0')
        expect(await remaining()).toEqual(keys(1, 2))
        ;(retry![0] as () => void)()
        expect(seams.again).toHaveBeenCalledTimes(1)
        page.busy = false
        await run()
        expect([persona(), character('C').desc]).toEqual(['first', 'new C'])
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('an open popup editor leaves the record for later, and the next record waits', async () => {
        await append(1, await draftsOf(personaOf('first')))
        await append(2, await draftsOf(describeOf('C', 'new C')), { chat: 'c2' })
        page.load = async () => { page.editor.open = true }
        await append(3, await draftsOf(describeOf('D', 'new D')), { chat: 'c2' })

        await run()

        expect(cards(2, 'c2')).toEqual(['pending:editor'])
        expect(await remaining()).toEqual(keys(2, 3))
        expect(character('D').desc).toBe('d0')
    }, 60_000)
})

describe('T12: a permission that cannot be asked stops the cards without a word', () => {
    const three = async (call: Call): Promise<void> => {
        await describeOf('C', 'new C')(call)
        await describeOf('D', 'new D')(call)
        await personaOf('new persona')(call)
    }

    /** The first pass stops after card 1; the second makes the rest. */
    async function stopsThenGoesOn(broken: () => void, mended: () => void = () => { }): Promise<void> {
        await append(1, await draftsOf(three))
        broken()
        await run()
        expect(cards(1)).toEqual(['applied', 'pending:', 'pending:'])
        expect(await remaining()).toEqual(keys(1))
        page.failRead = null
        page.load = null
        mended()
        await run()
        expect(cards(1)).toEqual(['applied', 'applied', 'applied'])
        expect(await remaining()).toEqual([])
    }

    const first = (): boolean => cards(1)[0] === 'applied'

    test('the state file cannot be read at the second card', async () => {
        await stopsThenGoesOn(() => { page.failRead = (key) => key === SCHEDULE_STATE_KEY && first() })
    }, 60_000)

    test('the "Always" list cannot be read at the second card', async () => {
        await stopsThenGoesOn(() => { page.failRead = (key) => key === APPDATA_READ_GRANTS_KEY && first() })
    }, 60_000)

    test('a character cannot be loaded and asking again fails too', async () => {
        await stopsThenGoesOn(() => {
            page.load = async (chaId) => {
                if (chaId === 'D') {
                    page.failRead = (key) => key === SCHEDULE_STATE_KEY
                    return 'refused'
                }
            }
        })
    }, 60_000)

    test('a character cannot be loaded but asking again works: the card is left as failed and the record removed', async () => {
        await append(1, await draftsOf(three))
        page.load = async (chaId) => chaId === 'D' ? 'refused' : undefined

        await run()

        expect(cards(1)).toEqual(['applied', 'pending:failed', 'applied'])
        expect(await remaining()).toEqual([])
    }, 60_000)

    test.each<[string, () => void]>([
        ['the body of a later record answers 500', () => { faults.bodyOf = cardsKey(2) }],
        ['the "Always" list of a later record cannot be read', () => { page.failRead = (key) => key === APPDATA_READ_GRANTS_KEY }],
        ['the state of a later record cannot be read', () => { page.failRead = (key) => key === SCHEDULE_STATE_KEY }],
    ])('%s: nothing is written and both records stay', async (_label, broken) => {
        await append(1, await draftsOf(personaOf('first')))
        await append(2, await draftsOf(personaOf('second')), { chat: 'c2' })
        const before = conversation()
        broken()

        await run()

        expect(conversation()).toBe(before)
        expect(await remaining()).toEqual(keys(1, 2))
        faults.bodyOf = ''
        page.failRead = null
        await run()
        expect(persona()).toBe('second')
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('the body of a later record is lost on the way: the same', async () => {
        await append(1, await draftsOf(personaOf('first')))
        await append(2, await draftsOf(personaOf('second')), { chat: 'c2' })
        const { items, seams } = await pageOf()
        const read = seams.host.outboxRead
        seams.host = { ...seams.host, outboxRead: (key, offset, len) => key === cardsKey(2) ? Promise.resolve({ kind: 'unavailable' }) : read(key, offset, len) }

        await importCards(items, seams)

        expect(cards(1)).toEqual([])
        expect(await remaining()).toEqual(keys(1, 2))
    }, 60_000)
})

describe('T13: cards that cannot be stored', () => {
    test('a turn with no room for them: the reply is unchanged and the record is removed', async () => {
        db().utilityHistoryLimits = { turnBytes: 16 * 1024 }
        db().utilityConversations = [chat('c1', [1], 'x'.repeat(16_300))]
        await append(1, await draftsOf(personaOf('new persona')))
        const before = conversation()

        await run()

        expect(conversation()).toBe(before)
        expect(persona()).toBe('old persona')
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('a body this build cannot read: the record stays and the reply is unchanged', async () => {
        await append(1, [], { body: '{"v":9,"items":[]}' })
        const before = conversation()

        await run()

        expect(conversation()).toBe(before)
        expect(await remaining()).toEqual(keys(1))
    }, 60_000)

    test('a reply turn that is gone removes the record; a reply that is only not imported yet keeps it', async () => {
        const drafts = await draftsOf(personaOf('new persona'))
        db().utilityConversations = [chat('c1', [])]
        await append(1, drafts)

        await run()

        expect(await remaining()).toEqual([])
        await append(2, drafts)
        await post(JSON.stringify({ v: 1, kind: 'reply', key: replyKey(2), restoreGen: 0, at: 1, bodyBytes: 4, blob: {} }), 'pong')
        await run()
        expect(await remaining()).toEqual(keys(2))
    }, 60_000)
})

describe('when a record leaves the outbox', () => {
    test('a save that is not confirmed keeps the record; the next pass removes it and makes nothing twice', async () => {
        await append(1, await draftsOf(async (call) => { await call('iris-propose-character-create', { name: 'Mira' }) }))
        page.covers = false

        await run()

        expect(cards(1)).toEqual(['applied'])
        expect(await remaining()).toEqual(keys(1))
        page.covers = true
        await run()

        expect((db().characters as Row[]).filter((row) => row.name === 'Mira')).toHaveLength(1)
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('the take is lost after the last card: the record is not removed by this page', async () => {
        await append(1, await draftsOf(personaOf('new persona')))
        const { items, seams } = await pageOf()
        const take = seams.host.outboxTake
        seams.host = {
            ...seams.host,
            outboxTake: async (key, by, gen, free) => cards(1)[0] === 'applied' ? { kind: 'ok', value: { result: 'busy' } } : await take(key, by, gen, free),
        }

        await importCards(items, seams)

        expect(cards(1)).toEqual(['applied'])
        expect(await remaining()).toEqual(keys(1))
    }, 60_000)

    test('a deleted chat removes the record only on a current tree', async () => {
        await append(1, await draftsOf(personaOf('new persona')), { chat: 'zz' })
        page.current = false
        await run()
        expect(await remaining()).toEqual(keys(1))
        page.current = true
        await run()
        expect(await remaining()).toEqual([])
        expect(persona()).toBe('old persona')
    }, 60_000)
})

describe('T14: a build that does not know the kind', () => {
    test('the record is a stray it never consumes, and a reply beside it imports', async () => {
        db().utilityConversations = [chat('c1', [])]
        await append(1, await draftsOf(personaOf('new persona')))
        await post(JSON.stringify({
            v: 1, kind: 'reply', key: replyKey(1), restoreGen: 0, at: 1, bodyBytes: 4,
            blob: { v: 1, kind: 'sched', id: 'r1', slot: SLOT, slotAt: SLOT_AT, conversationId: 'c1', stamp: 's1', text: 'ping', preset: null, format: 'gpt4o', readRule: { kind: 'node-text', v: 1, usage: null } },
        }), 'pong')
        const real = createNodeIntakeHost()
        await real.listOutcomes()
        const [record] = real.takeSummaries() as Array<{ key: string, header: { blob: unknown } }>
        const consumed: string[] = []
        const intake = createScheduleIntake({
            ...nodeIntakeSeams(real),
            host: {
                ...real,
                // What an older build's listing makes of the record: the item of any kind it has no reader for.
                outboxList: async (cursor, limit) => {
                    const answer = await real.outboxList(cursor, limit)
                    return answer.kind !== 'ok' ? answer : {
                        kind: 'ok', value: { ...answer.value, items: [...answer.value.items, { key: record.key, state: 'terminal', outcome: 'done', status: 200, blob: JSON.stringify(record.header.blob) }] },
                    }
                },
                outboxConsume: (key) => { consumed.push(key); return real.outboxConsume(key) },
            },
        })

        const count = await intake.start('visible')

        expect(conversation().turns.map((turn) => turn.content)).toEqual(['ping', 'pong'])
        expect(consumed).toEqual([replyKey(1)])
        expect(count?.unreadable).toBe(1)
        expect(await remaining()).toEqual(keys(1))
    }, 60_000)
})

describe('T23, T24, T25: newest wins', () => {
    test('three runs change one description in two chats: the third is made, two say so, all records are removed', async () => {
        await append(1, await draftsOf(describeOf('C', 'first')))
        await append(2, await draftsOf(describeOf('C', 'second')), { chat: 'c2' })
        await append(3, await draftsOf(describeOf('C', 'third')))

        await run()

        expect(character('C').desc).toBe('third')
        expect([cards(1), cards(2, 'c2'), cards(3)]).toEqual([['pending:overtaken'], ['pending:overtaken'], ['applied']])
        expect(await remaining()).toEqual([])
    }, 60_000)

    test.each<[string, (drafts: IrisCardDraft[]) => Promise<void>]>([
        ['has a body this build cannot read', (drafts) => append(2, drafts, { chat: 'c2', body: '{' })],
        ['waits behind a record of its chat that cannot be read', async (drafts) => {
            await append(3, drafts, { chat: 'c2', createdAt: 1500, edit: (header) => { header.blob.v = 2 } })
            await append(2, drafts, { chat: 'c2' })
        }],
        ['has no reply', async (drafts) => {
            db().utilityConversations = [chat('c1', [1]), chat('c2', [])]
            await append(2, drafts, { chat: 'c2' })
        }],
        ['belongs to a schedule that is off', (drafts) => append(2, drafts, { chat: 'c2', schedule: 'r2' })],
        ['belongs to an assistant without "Always" for the character', (drafts) => append(2, drafts, { chat: 'c2', assistantId: 'as-2' })],
    ])('the newest record %s: the older card is made', async (_label, appendNewest) => {
        await append(1, await draftsOf(describeOf('C', 'older')))

        await appendNewest(await draftsOf(describeOf('C', 'newest')))
        await run()

        expect(cards(1)).toEqual(['applied'])
        expect(character('C').desc).toBe('older')
    }, 60_000)

    test('an older record that could not be removed is not applied over the newer one by the next pass', async () => {
        await append(1, await draftsOf(describeOf('C', 'older')))
        await append(2, await draftsOf(describeOf('C', 'newer')), { chat: 'c2' })
        faults.consume = 1

        await run()

        expect(character('C').desc).toBe('newer')
        expect(await remaining()).toEqual(keys(1))
        await run()
        expect(character('C').desc).toBe('newer')
        expect(cards(1)).toEqual(['pending:overtaken'])
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('T30: a take that is lost', () => {
    test('after card 1: nothing more is written, and the record is not removed', async () => {
        await append(1, await draftsOf(both))
        const { items, seams } = await pageOf()
        const take = seams.host.outboxTake
        let lost = false
        let after: { conversation: Conversation, marks: number }
        seams.host = { ...seams.host, outboxTake: async (key, by, gen, free) => {
            if (cards(1)[0] === 'applied') {
                if (!lost) {
                    lost = true
                    // The save the card's own write asked for has gone out by now.
                    await new Promise((resolve) => setTimeout(resolve, 100))
                    after = { conversation: conversation(), marks: page.marks }
                }
                return { kind: 'ok', value: { result: 'busy' } }
            }
            return await take(key, by, gen, free)
        } }

        await importCards(items, seams)

        expect(cards(1)).toEqual(['applied', 'pending:'])
        expect(conversation()).toBe(after!.conversation)
        expect(page.marks).toBe(after!.marks)
        expect(await remaining()).toEqual(keys(1))
    }, 60_000)

    test('45 s pass while the second card loads its character: it is not applied and gets no reason', async () => {
        await append(1, await draftsOf(both))
        const real = Date.now.bind(Date)
        let ahead = 0
        vi.spyOn(Date, 'now').mockImplementation(() => real() + ahead)
        page.load = async (chaId) => {
            if (chaId === 'D') {
                ahead = 46_000
            }
        }

        await run()

        expect(cards(1)).toEqual(['applied', 'pending:'])
        expect(character('D').desc).toBe('d0')
        expect(await remaining()).toEqual(keys(1))
    }, 60_000)
})

describe('T31: a second intake pass starts during an apply', () => {
    test('all cards are applied, none says permission, and the record is removed', async () => {
        await append(1, await draftsOf(both))
        const held = barrier('D')
        await startNodeScheduleIntake('visible')
        await held.reached
        let release: () => void
        faults.listHold = new Promise<void>((resolve) => { release = resolve })
        const second = startNodeScheduleIntake('report')

        await new Promise((resolve) => setTimeout(resolve, 100))
        held.release()

        await vi.waitFor(() => expect(cards(1)).toEqual(['applied', 'applied']), { timeout: 10_000 })
        // Asked past the transport: the record leaves while the second listing is still held.
        await vi.waitFor(async () => {
            const listed = await fetch(`${fixture.baseUrl}/api/schedule/outbox`, { headers: { 'risu-auth': await fixture.authHeader() } })
            expect((await listed.json() as { items: unknown[] }).items).toEqual([])
        }, { timeout: 5_000 })
        faults.listHold = null
        release!()
        await second
    }, 60_000)
})

describe('the passes of one page', () => {
    test('a call during a pass runs once more, and an empty list does not replace the list that waits', async () => {
        await append(1, await draftsOf(both))
        const first = await pageOf()
        const held = barrier('D')
        const running = startCards(first.items, first.seams)
        await held.reached
        await append(2, await draftsOf(personaOf('new persona')), { chat: 'c2' })
        const newer = await pageOf()

        void startCards(newer.items, newer.seams)
        void startCards([], newer.seams)
        page.load = null
        held.release()
        await running

        expect(persona()).toBe('new persona')
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('the bodies of the later records are read before the take is asked for', async () => {
        await append(1, await draftsOf(personaOf('first')))
        await append(2, await draftsOf(personaOf('second')), { chat: 'c2' })
        const { items, seams } = await pageOf()
        const asked: string[] = []
        const { outboxRead, outboxTake } = seams.host
        seams.host = {
            ...seams.host,
            outboxRead: (key, offset, len) => { asked.push(`read ${key}`); return outboxRead(key, offset, len) },
            outboxTake: (key, by, gen, free) => { asked.push(`take ${key}`); return outboxTake(key, by, gen, free) },
        }

        await importCards(items, seams)

        expect(asked.indexOf(`read ${cardsKey(2)}`)).toBeLessThan(asked.indexOf(`take ${cardsKey(1)}`))
    }, 60_000)
})

describe('T33: letting go of the take', () => {
    test('a page whose tree is not current lets go: a second page gets it at once and applies', async () => {
        await append(1, await draftsOf(personaOf('new persona')))
        page.current = false
        await run()
        expect(persona()).toBe('old persona')
        page.current = true

        await run(SECOND_PAGE)

        expect(persona()).toBe('new persona')
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('a page that applied a card keeps the take, also over a later pass that writes nothing', async () => {
        await append(1, await draftsOf(both))
        page.load = async (chaId) => {
            if (chaId === 'D') {
                page.editor.open = true
            }
        }
        await run()
        expect(cards(1)).toEqual(['applied', 'pending:editor'])
        page.load = null
        page.editor.open = false
        page.current = false
        await run()
        page.current = true

        await run(SECOND_PAGE)

        expect(cards(1)).toEqual(['applied', 'pending:editor'])
        expect(await remaining()).toEqual(keys(1))
    }, 60_000)
})

describe('T34: two runs that change a whole list', () => {
    test('two added greetings: the first is made, the second stays as changed, both records are removed', async () => {
        const greeting = (text: string) => draftsOf(async (call) => {
            await call('app_open_character', { id: 'C' })
            await call('iris-propose-greeting-edit', { changes: [{ op: 'add', text }] })
        })
        await append(1, await greeting('g1'))
        await append(2, await greeting('g2'))

        await run()

        expect(character('C').alternateGreetings).toEqual(['g0', 'g1'])
        expect([cards(1), cards(2)]).toEqual([['applied'], ['pending:changed']])
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('two entries of one preset prompt template: the same', async () => {
        const entry = (text: string): Row => ({ type: 'plain', type2: 'normal', text, role: 'system', name: text })
        db().botPresets = [presetNamed('A'), presetNamed('B')]
        assignPresetIds(dbRef.db as unknown as Database)
        ;(db().botPresets as Row[])[1].promptTemplate = [entry('one'), entry('two')]
        const ids = (db().botPresets as Array<{ id: string }>).map((preset) => preset.id)
        const change = (index: number, text: string) => draftsOf((call) => call('iris-propose-preset-template-edit', { preset: ids[1], changes: [{ op: 'change', index, type: 'plain', text }] }))
        await append(1, await change(0, 'ONE'))
        await append(2, await change(1, 'TWO'))

        await run()

        expect((db().botPresets as Array<{ promptTemplate: Array<{ text: string }> }>)[1].promptTemplate.map((row) => row.text)).toEqual(['ONE', 'two'])
        expect([cards(1), cards(2)]).toEqual([['applied'], ['pending:changed']])
        expect(await remaining()).toEqual([])
    }, 60_000)
})

describe('T22: which cards a later run leaves behind', () => {
    const pending = (drafts: IrisCardDraft[]): PendingIrisItem[] => drafts.map((draft, at) => ({ ...draft, n: at + 1, state: 'pending' }))
    const made = async (work: (call: Call) => Promise<unknown>): Promise<PendingIrisItem[]> => pending(await draftsOf(work))
    const left = (own: PendingIrisItem[], ...later: PendingIrisItem[][]): number[] => [...overtakenCards(own, later)]

    const characterEdit = (chaId: string, args: Row) => async (call: Call): Promise<void> => {
        await call('app_open_character', { id: chaId })
        await call('iris-propose-character-edit', args)
    }

    test('the same value of the same owner is left; another value or another owner is not', async () => {
        const description = await made(describeOf('C', 'one'))

        expect(left(description, await made(describeOf('C', 'two')))).toEqual([1])
        expect(left(description, await made(characterEdit('C', { name: 'N' })))).toEqual([])
        expect(left(description, await made(describeOf('D', 'two')))).toEqual([])
        expect(left(await made(personaOf('one')), await made(personaOf('two')))).toEqual([1])
        expect(left(await made(personaOf('one')), description)).toEqual([])
    }, 60_000)

    test('one shared value is enough, also when the older card sets more', async () => {
        const nameAndDescription = await made(characterEdit('C', { name: 'N', description: 'one' }))

        expect(left(nameAndDescription, await made(describeOf('C', 'two')))).toEqual([1])
    }, 60_000)

    test('a card that is left claims nothing: the oldest of a chain of three is made', async () => {
        const oldest = await made(describeOf('C', 'one'))
        const middle = await made(characterEdit('C', { name: 'M', description: 'two' }))
        const newest = await made(characterEdit('C', { name: 'N' }))

        expect(left(middle, newest)).toEqual([1])
        expect(left(oldest, middle, newest)).toEqual([])
    }, 60_000)

    test('two cards of one reply do not compete, and a card already left stays left', async () => {
        const two = await made(async (call) => {
            await personaOf('one')(call)
            await personaOf('two')(call)
        })

        expect(two).toHaveLength(2)
        expect(left(two)).toEqual([])
        expect(left([{ ...two[0], left: 'overtaken' }])).toEqual([1])
        expect(left(two, [{ ...two[0], left: 'overtaken' }])).toEqual([])
    }, 60_000)

    test('lists, a new character and a move to the trash neither are left nor leave another', async () => {
        const greeting = async (call: Call): Promise<void> => {
            await call('app_open_character', { id: 'C' })
            await call('iris-propose-greeting-edit', { changes: [{ op: 'add', text: 'g1' }] })
        }
        for (const work of [greeting, (call: Call) => call('iris-propose-character-create', { name: 'Mira' }), (call: Call) => call('iris-propose-character-delete', { id: 'D' })]) {
            const card = await made(work)
            expect(left(card, await made(work))).toEqual([])
        }
    }, 60_000)

    test('creator notes are one value per language, and a module switched on is a value', async () => {
        character('C').creatorNotes = '\n# `en`\nhello\n# `ko`\nannyeong'
        const notes = (language: string) => made(characterEdit('C', { creatorNotes: { text: 'n', language } }))
        expect(left(await notes('ko'), await notes('en'))).toEqual([])
        expect(left(await notes('ko'), await notes('ko'))).toEqual([1])

        db().modules = [{ id: 'm1', name: 'Module', description: '' }]
        const on = () => made((call) => call('iris-propose-settings-edit', { enableModules: ['m1'] }))
        expect(left(await on(), await on())).toEqual([1])
    }, 60_000)
})

/** The server takes only an assistant id of the outbox key's form. */
const PAUSING = '33333333-2222-4333-8444-555555555555'

/**
 * A waiting call of the run that replied `n`, with its suggestions, as the runner stores it; `finish` ends it. Without a reply
 * the finish posts no claim. With one, the question is denied, claimed and continued first. The record is the server's.
 */
async function pausedRun(n: number, drafts: IrisCardDraft[], over: { chat?: string } = {}): Promise<{ finish: (replied: boolean) => Promise<void> }> {
    const key = replyKey(n)
    const assistants = db().utilityAssistants as Array<{ id: string }>
    if (!assistants.some((each) => each.id === PAUSING)) {
        assistants.push({ v: 1, id: PAUSING, name: 'P', presetId: 'p1', readsAppData: true, readsEpoch: EPOCH } as { id: string })
        await addReadGrant(PAUSING, 'C', EPOCH)
        await addReadGrant(PAUSING, 'D', EPOCH)
    }
    const built = buildPauseEntry({
        blob: { kind: 'sched', v: 1, id: 'r1', slot: SLOT, slotAt: SLOT_AT + slot * 100 + n, conversationId: over.chat ?? 'c1', stamp: 's1', text: 'ping' },
        arm: { hash: 'h1', at: SLOT_AT }, itemAt: 1, assistant: PAUSING,
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'a.txt', text: 'x' }, pre: 'absent' },
        request: { summary: 'write a.txt', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null }, external: null,
    })!
    const pause = { ...built, run: { asked: 1, rounds: 1, covers: 0, rows: [] }, cards: { readsEpoch: EPOCH, member: irisCardsMember(drafts) } }
    transport(runnerToken)
    expect((await pauseCreate({ key, restoreGen: 0, hours: 24, pause })).status).toBe(200)
    transport(() => fixture.authHeader())
    return {
        finish: async (replied) => {
            if (replied) {
                expect((await pauseAnswer(key, { question: 1, d: 'deny' })).status).toBe(200)
            }
            transport(runnerToken)
            if (replied) {
                expect((await pauseClaim(key, 'claim')).status).toBe(200)
                expect((await pauseContinue(key, 'claim')).status).toBe(200)
            }
            const header = JSON.stringify({
                v: 1, kind: 'reply', key, restoreGen: 0, at: n * 1000, needs: replied ? ['paused-call', 'paused-run'] : ['paused-call'], bodyBytes: replied ? 4 : 0,
                blob: { ...built.blob, call: { name: 'folder_write', summary: 'a.txt', outcome: 'denied', reason: replied ? 'user' : 'expired' } },
            })
            const answer = replied ? await pauseFinish(key, 'claim', header, Buffer.from('pong').toString('base64')) : await pauseFinish(key, null, header)
            expect(answer.status).toBe(200)
            transport(() => fixture.authHeader())
        },
    }
}

describe('P14, P15: the records of paused runs', () => {
    test('P14. a run without a reply: its cards are stored pending and none is made; Apply by hand then works', async () => {
        await (await pausedRun(1, await draftsOf(both))).finish(false)

        await run()

        expect(cards(1)).toEqual(['pending:', 'pending:'])
        expect([character('C').desc, character('D').desc]).toEqual(['d0', 'd0'])
        expect(await remaining()).toEqual([])
        // A tap applies to the open character.
        selIdState.selId = 0
        expect(await applyHybridCard('c1', `${replyKey(1)}/a`, 1)).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(character('C').desc).toBe('new C')
    }, 60_000)

    test('P15. a newer record without a reply never makes an older card stay', async () => {
        await append(1, await draftsOf(describeOf('C', 'older')))
        await (await pausedRun(2, await draftsOf(describeOf('C', 'newest')), { chat: 'c2' })).finish(false)

        await run()

        expect([cards(1), cards(2, 'c2')]).toEqual([['applied'], ['pending:']])
        expect(character('C').desc).toBe('older')
        expect(await remaining()).toEqual([])
    }, 60_000)

    test('P15. of two paused runs, the one that asked later is made, whichever finished last', async () => {
        const first = await pausedRun(1, await draftsOf(describeOf('C', 'asked first')))
        await new Promise((resolve) => setTimeout(resolve, 20))
        const second = await pausedRun(2, await draftsOf(describeOf('C', 'asked later')), { chat: 'c2' })

        await second.finish(true)
        await new Promise((resolve) => setTimeout(resolve, 20))
        await first.finish(true)
        await run()

        expect(character('C').desc).toBe('asked later')
        expect([cards(1), cards(2, 'c2')]).toEqual([['pending:overtaken'], ['applied']])
        expect(await remaining()).toEqual([])
    }, 60_000)

    test.each<[string, () => Promise<void>]>([
        ['the schedules are off', () => writeState({ on: false })],
        ['the assistant has another reads epoch', async () => { (db().utilityAssistants as Array<{ id: string, readsEpoch: string }>).find((each) => each.id === PAUSING)!.readsEpoch = 'later' }],
        ['"Always" is removed', async () => {
            await page.store!.write(APPDATA_READ_GRANTS_KEY, new TextEncoder().encode('{"v":1,"assistants":{}}'), 'unconditional')
        }],
    ])('P16. %s: the cards of a paused run stay for the permission and the record is removed', async (_label, change) => {
        await (await pausedRun(1, await draftsOf(describeOf('C', 'new C')))).finish(true)
        await change()

        await run()

        expect(cards(1)).toEqual(['pending:permission'])
        expect(character('C').desc).toBe('d0')
        expect(await remaining()).toEqual([])
    }, 60_000)
})
