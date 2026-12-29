// @vitest-environment node

/**
 * The suggestion cards of a scheduled run on the Node runner: the record it posts after the reply, what that record holds, and
 * the ends that post none. REAL: the runner, the claim port, the tool loop of a scheduled run, the gate, the app-data and Iris
 * clients, the "Always" list, the store2 placeholders of closed characters, the record builders, the runner's transport and a
 * real `server.cjs`. FAKE: the model (the request seam plays the provider's tool round), the store the page reads the "Always"
 * list from (memory; the server's own route for the runner's key is asserted apart), the clock and the sleeps.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolLoopState } from '../../../request/toolLoop'
import { rig as runRig } from './scheduledRunRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
// The real server fixture needs the node environment, where the page modules and the folder wire still need a DOM.
await vi.hoisted(async () => {
    const { Window } = await import('happy-dom')
    const page = new Window({ url: 'http://localhost/' })
    Object.defineProperty(globalThis, 'navigator', { value: page.navigator, configurable: true })
    Object.assign(globalThis, {
        window: globalThis, addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
        location: page.location, requestAnimationFrame: page.requestAnimationFrame.bind(page), document: page.document, localStorage: page.localStorage, matchMedia: page.matchMedia.bind(page),
        CustomEvent: page.CustomEvent, HTMLElement: page.HTMLElement, Node: page.Node,
    })
})

/** The schedule state lives in the run harness's store, everything else (consent, journal, approval log) in the folder rig's. */
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    const pick = (key: unknown): ByteStore => (key === 'consent/schedule-state.json' ? runRig.store : h.store) as ByteStore
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => new Proxy({} as ByteStore, {
            get: (_target, name) => {
                if (name === 'then') {
                    return undefined
                }
                return (...args: unknown[]) => {
                    const store = pick(args[0]) as unknown as Record<string, (...rest: unknown[]) => unknown>
                    return store[name as string](...args)
                }
            },
        }),
        getAppStoreKind: async () => runRig.kind,
    }
})
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../request/request', () => ({ requestChatDataMain: runRig.request, requestChatData: runRig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: -1 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
        popUpEditorStore: { open: false, value: '', mode: 'default', language: 'markdown' }, savingStoppedReason: writable(null),
    }
})
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => runRig.stopped,
    isSaveLoopParked: () => runRig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../../../network/untrustedFetch', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../network/untrustedFetch')>()),
    libraryNativeFetch: (await import('./runServicesRig')).fetchSeam,
    nodeLibraryCaps: async () => ({ ok: true, workspace: true, libraryProxy: true, privateProxy: false, serverClockOffset: 0 }),
    nodeLibraryAvailable: async () => true,
}))
/**
 * What the assistant's folder resolves to: the rig's folder, or nothing for a folder that cannot be had. With `actual` set the
 * page's own resolution runs.
 */
const folders = vi.hoisted(() => ({ canon: '', missing: false, missingFor: new Set<string>(), actual: false }))
vi.mock('../../runScope', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../runScope')>()
    return {
        ...actual,
        resolveRunScopeFolders: async (input: Parameters<typeof actual.resolveRunScopeFolders>[0]) => {
            if (folders.actual) {
                return await actual.resolveRunScopeFolders(input)
            }
            const missing = folders.missing || folders.missingFor.has(input.assistantId ?? '')
            return {
                folder: null, folderState: null,
                assistantFolder: input.files && !missing ? { workspaceId: 'ws1', canon: folders.canon, policyWorkspaceId: null } : null,
                assistantState: missing ? 'missing' : null, missing,
            }
        },
    }
})
vi.mock('../../../../connections/keyAccess', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../connections/keyAccess')>()),
    // Loaded at the call: the services rig imports modules that import this one.
    connectionKey: async (carrier: { id: string }) => (await import('./runServicesRig')).connectionKey(carrier),
}))
vi.mock('../../../../alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../alert')>()), alertToast: vi.fn() }))

import { Buffer } from 'node:buffer'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { DBState } from '../../../../stores.svelte'
import { callMCPTool } from '../../../mcp/mcp'
import { addReadGrant, APPDATA_READ_GRANTS_KEY } from '../../../mcp/appdata/appDataReadGrants'
import { putBackCharacters } from '../../../../iris/tests/unattendedKit.test-helpers'
import { resetResidencyForTest } from '../../../../storage/store2/residencyActive'
import { setSubTasksEnabled } from '../../subTasksPref.svelte'
import { turnBudget, turnBytes, type Turn } from '../../conversations/conversationModel'
import { IRIS_CARDS_KEY, irisCardReserve } from '../../conversations/irisCards'
import { readCardsBody, readCardsRecord } from '../cardsRecord'
import { abortScheduledRuns } from '../scheduleClaimRegistry'
import type { ScheduleArmAuth } from '../scheduleState'
import { schedRecordKey } from '../scheduleRecordKey'
import { ASSISTANT, createPauseRig, reply, write } from './nodeRunnerPauseRig'
import { ITEM_ID, NOW, SLOT, SLOT_AT } from './scheduledRunHarness'

const rig = createPauseRig(h, folders)
const EPOCH = 'e1'
const CARDS_KEY = schedRecordKey(ITEM_ID, SLOT, SLOT_AT, 11)

beforeAll(rig.beforeAll, 120_000)
afterAll(rig.afterAll, 60_000)
beforeEach(async () => {
    runRig.parked = false
    setSubTasksEnabled(false)
    await rig.beforeEach()
}, 60_000)
afterEach(async () => {
    resetResidencyForTest()
    await rig.afterEach()
}, 60_000)

type Row = Record<string, unknown>

const mk = (chaId: string): Row => ({
    type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', backgroundHTML: '',
    chatPage: 0, chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    globalLore: [], customscript: [], alternateGreetings: ['g0'], triggerscript: [],
})

const app = (loop: ToolLoopState, tool: string, args: unknown) => callMCPTool(tool, args, { mcpURL: tool.startsWith('app_') ? 'internal:appdata' : 'internal:iris', toolLoop: loop })
const textOf = (parts: Awaited<ReturnType<typeof app>>) => parts.map((part) => part.type === 'text' ? part.text : '').join('')

type Options = { onException?: string, goesOn?: boolean, db?: Record<string, unknown>, round: (loop: ToolLoopState) => Promise<void> }

/** An armed run with app data on; C is "Always" allowed, D is not. Both characters are closed (store2 placeholders). */
async function start(options: Options): Promise<void> {
    await rig.start({ itemExtra: { onException: options.onException ?? 'deny' }, round: options.round, ...(options.goesOn === true ? { goesOn: true } : {}) })
    Object.assign(DBState.db as unknown as Row, {
        utilityAssistants: [{ v: 1, id: ASSISTANT, presetId: 'p1', name: 'Fixer', readsAppData: true, readsEpoch: EPOCH }],
        characters: [mk('C'), mk('D')], characterOrder: ['C', 'D'], modules: [], enabledModules: [],
        personas: [{ id: 'p', name: 'Me', personaPrompt: 'old persona', note: '', icon: '' }],
        selectedPersona: 0, botPresets: [], botPresetsId: 0, loadouts: [], plugins: [], ...options.db,
    })
    await putBackCharacters()
    await addReadGrant(ASSISTANT, 'C', EPOCH)
    const auth: ScheduleArmAuth = { tools: true, files: true, appData: true }
    await rig.arm(ITEM_ID, NOW - 3 * 3_600_000, auth)
}

type Line = { key: string, kind: string, needs?: string[], bodyBytes: number, restoreGen: number, blob: Row }
const lines = async (): Promise<Line[]> => (await rig.records()).map((record) => record.header as unknown as Line)

async function bodyOf(key: string): Promise<Uint8Array> {
    const answer = await (await rig.viewer('GET', `/api/schedule/outbox/${key}/body?offset=0&len=65536`)).json() as { b64: string }
    return new Uint8Array(Buffer.from(answer.b64, 'base64'))
}

const suggest: Options['round'] = async (loop) => {
    await app(loop, 'app_open_character', { id: 'C' })
    await app(loop, 'iris-propose-character-edit', { description: 'new C' })
    await app(loop, 'iris-propose-persona-edit', { persona: 'p', description: 'new persona' })
}

describe('T1: a run that proposes changes posts its cards after the reply', () => {
    test('the reply record and a cards record; the closed "Always" character and the persona are in it, the other character is refused', async () => {
        const out: string[] = []
        await start({ round: async (loop) => {
            out.push(textOf(await app(loop, 'app_open_character', { id: 'D' })))
            await suggest(loop)
        } })
        const before = JSON.stringify(DBState.db.personas)
        const posted: string[] = []
        rig.setHook(async (url, init, forward) => {
            if (url.endsWith('/outbox') && init.method === 'POST') {
                posted.push((JSON.parse((JSON.parse(String(init.body)) as { header: string }).header) as { kind: string }).kind)
            }
            return forward()
        })

        await rig.runner!.trigger()

        expect(posted).toEqual(['reply', 'cards'])

        const stored = await lines()
        expect(stored.map((line) => line.kind).sort()).toEqual(['cards', 'reply'])
        expect(out[0]).toContain('that character is not allowed')
        const cards = stored.find((line) => line.kind === 'cards')!
        const reply = stored.find((line) => line.kind === 'reply')!
        expect(cards.key).toBe(CARDS_KEY)
        expect(cards.needs).toEqual(['cards'])
        expect(cards.blob).toMatchObject({ kind: 'sched-cards', conversationId: 'c1', reply: reply.key, schedule: ITEM_ID, assistantId: ASSISTANT, readsEpoch: EPOCH })
        const body = await bodyOf(cards.key)
        expect(body.length).toBe(cards.bodyBytes)
        const read = readCardsBody(body)!
        expect(read.items.map((item) => [item.tool, item.target])).toEqual([
            ['iris-propose-character-edit', { k: 'character', id: 'C' }],
            ['iris-propose-persona-edit', { k: 'persona', id: 'p' }],
        ])
        expect(readCardsRecord({ key: cards.key, class: 'deliver', header: cards })).toMatchObject({ key: CARDS_KEY, restoreGen: 0 })
        // The reply's body is the text alone, and the hidden page wrote no setting and no turn.
        expect(new TextDecoder().decode(await bodyOf(reply.key))).toBe('Good morning!')
        expect(JSON.stringify(DBState.db.personas)).toBe(before)
        expect(rig.turns().filter((turn) => turn.role === 'assistant')).toHaveLength(1)
    })

    test('the runner key reads the "Always" list from the server\'s own store', async () => {
        const hex = Buffer.from(APPDATA_READ_GRANTS_KEY, 'utf-8').toString('hex')
        const bytes = '{"v":1,"assistants":{}}'
        const headers: Record<string, string> = { 'risu-auth': await rig.server.authHeader(), 'file-path': hex, 'content-type': 'application/octet-stream' }
        expect((await fetch(`${rig.server.baseUrl}/api/write`, { method: 'POST', headers, body: bytes })).status).toBe(200)
        const answer = await fetch(`${rig.server.baseUrl}/api/read`, { headers: { 'risu-auth': await rig.runnerToken(), 'file-path': hex } })

        expect(answer.status).toBe(200)
        expect(await answer.text()).toBe(bytes)
    })
})

describe('T13, the runner\'s half: cards the server refuses', () => {
    test('the run is still done and the reply record is unchanged', async () => {
        await start({ round: suggest })
        rig.setHook(async (url, init, forward) => {
            const isCards = url.endsWith('/outbox') && init.method === 'POST' && String(init.body).includes('sched-cards')
            return isCards ? reply(413, { code: 'schedule-outbox-too-large' }) : forward()
        })

        await rig.runner!.trigger()

        const stored = await lines()
        expect(stored.map((line) => line.kind)).toEqual(['reply'])
        expect(new TextDecoder().decode(await bodyOf(stored[0].key))).toBe('Good morning!')
        expect(rig.harness.ledger()).toMatchObject({ state: 'done' })
    })
})

const createPerson = (name: string) => async (loop: ToolLoopState) => app(loop, 'iris-propose-character-create', { name })
const describeC = (description: string) => async (loop: ToolLoopState) => {
    await app(loop, 'app_open_character', { id: 'C' })
    return app(loop, 'iris-propose-character-edit', { description })
}
const describePersona = (description: string) => (loop: ToolLoopState) => app(loop, 'iris-propose-persona-edit', { persona: 'p', description })
const writeFile = (path: string) => (loop: ToolLoopState) => write(loop, { path, text: `${path}\n` })

/** A run whose part `n` (counted by its request) does the steps of `parts[n - 1]`; a later request does nothing. */
const inParts = (...parts: ((loop: ToolLoopState) => Promise<unknown>)[][]) => async (loop: ToolLoopState): Promise<void> => {
    for (const step of parts[rig.providerRequests() - 1] ?? []) {
        await step(loop)
    }
}

const entryOf = async (key: string): Promise<{ pause: { cards?: { member: { items: unknown[] } } } }> =>
    JSON.parse(await readFile(join(rig.server.saveDir, '__schedule-pauses', `${key}.json`), 'utf8'))

/** The one cards record, read as a page reads it. */
async function cardsRecord(): Promise<{ replied: boolean, tools: string[] }> {
    const [line, ...rest] = (await lines()).filter((each) => each.kind === 'cards')
    expect(rest).toEqual([])
    expect(line).toBeDefined()
    expect(line!.key).toBe(CARDS_KEY)
    const read = readCardsRecord({ key: line!.key, class: 'deliver', header: line })!
    return { replied: read.replied, tools: readCardsBody(await bodyOf(line!.key))!.items.map((item) => item.tool) }
}

const PERSONA = 'iris-propose-persona-edit'
const CHARACTER = 'iris-propose-character-edit'
const CREATE = 'iris-propose-character-create'

async function pausing(round: Options['round'], over: Partial<Options> = {}): Promise<string> {
    await start({ goesOn: true, onException: 'pause', round, ...over })
    await rig.runner!.trigger()
    return (await rig.listed())[0]!
}

describe('P9: a paused run keeps its suggestions and the part that goes on adds to them', () => {
    test.each(['once', 'deny'] as const)('answered %s: one record with every card after the reply', async (decision) => {
        const key = await pausing(inParts([describePersona('first'), writeFile('a.txt')], [createPerson('Mira')]))
        expect((await lines()).map((line) => line.kind)).not.toContain('cards')
        const before = JSON.stringify(DBState.db.personas)
        const characters = (DBState.db.characters as unknown[]).length

        await rig.answer(key, decision)
        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(2)
        expect(rig.userTurn(2)).toContain('Suggested earlier in this same task')
        expect(await cardsRecord()).toEqual({ replied: true, tools: [PERSONA, CREATE] })
        expect(JSON.stringify(DBState.db.personas)).toBe(before)
        expect(DBState.db.characters).toHaveLength(characters)
    }, 60_000)
})

describe('P10: the suggestions of every part, over a server restart and a new runner', () => {
    test('three questions, each part adding a card, all in one record', async () => {
        const key = await pausing(inParts(
            [describePersona('first'), writeFile('a.txt')], [createPerson('Mira'), writeFile('b.txt')], [describeC('third'), writeFile('c.txt')],
        ))
        await rig.server.halt()
        await rm(join(rig.server.saveDir, '__schedule.lock'), { force: true })
        await rig.server.restart()
        const runner = rig.newRunner()

        for (let question = 1; question <= 3; question++) {
            await rig.answer(key, 'deny')
            await runner.trigger()
        }

        expect(rig.providerRequests()).toBe(4)
        expect(await cardsRecord()).toEqual({ replied: true, tools: [PERSONA, CREATE, CHARACTER] })
    }, 90_000)

    test('a middle part with reading off keeps the cards before it, and the next part adds to them', async () => {
        const reads = (on: boolean) => { (DBState.db as unknown as { utilityAssistants: Row[] }).utilityAssistants[0]!.readsAppData = on }
        const key = await pausing(inParts(
            [describePersona('first'), writeFile('a.txt')], [writeFile('b.txt')], [createPerson('Mira')],
        ))
        reads(false)
        await rig.answer(key, 'deny')
        await rig.runner!.trigger()
        reads(true)
        await rig.answer(key, 'deny')
        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(3)
        expect(await cardsRecord()).toEqual({ replied: true, tools: [PERSONA, CREATE] })
    }, 60_000)
})

describe('P11: a paused run that ends without a reply leaves its cards, to be stored only', () => {
    const paused = [describePersona('first'), writeFile('a.txt')]
    const nothingChanged = () => expect((DBState.db as unknown as { personas: { personaPrompt: string }[] }).personas[0]!.personaPrompt).toBe('old persona')

    async function ends(tools: string[]): Promise<void> {
        expect((await lines()).map((line) => line.kind).sort()).toEqual(['cards', 'reply'])
        expect(await cardsRecord()).toEqual({ replied: false, tools })
        nothingChanged()
    }

    test('no answer in time', async () => {
        const key = await pausing(inParts(paused))
        await rig.expire(key)
        await rig.runner!.trigger()
        await ends([PERSONA])
    }, 60_000)

    test('the schedule edited while it waits', async () => {
        const key = await pausing(inParts(paused))
        const schedule = (DBState.db as unknown as { utilitySchedules: { text: string, updatedAt: number }[] }).utilitySchedules[0]!
        schedule.text = 'edited'
        schedule.updatedAt += 1
        await rig.answer(key, 'deny')
        await rig.runner!.trigger()
        await ends([PERSONA])
    }, 60_000)

    test('a model the run cannot go on with', async () => {
        const key = await pausing(inParts(paused), { goesOn: false })
        await rig.answer(key, 'once')
        await rig.runner!.trigger()
        await ends([PERSONA])
    }, 60_000)

    test('the provider fails after a second suggestion', async () => {
        const key = await pausing(inParts(paused, [createPerson('Mira'), async () => { throw new Error('provider down') }]))
        await rig.answer(key, 'deny')
        await rig.runner!.trigger()
        await ends([PERSONA, CREATE])
    }, 60_000)

    test('the runner replaced while a part ran', async () => {
        const key = await pausing(inParts(paused))
        await rig.answer(key, 'deny')
        await rig.editEntry(key, (entry) => {
            entry.state = 'continuing'
            entry.claim = { id: 'a-runner-that-is-gone', at: 1 }
        })
        await rig.newRunner().trigger()
        await ends([PERSONA])
    }, 60_000)

    test('a stop while the question is being stored', async () => {
        await start({ goesOn: true, onException: 'pause', round: inParts(paused) })
        const held = rig.hold((url, init) => init.method === 'POST' && url.endsWith('/schedule/pauses'))
        const pass = rig.runner!.trigger()
        await held.reached()
        abortScheduledRuns('cancelled')
        await new Promise<void>((resolve) => { setTimeout(resolve, 100) })
        held.release()
        await pass

        expect(await rig.listed()).toEqual([])
        await ends([PERSONA])
    }, 60_000)
})

describe('P12: with the turn limit off, a waiting run still keeps its cards small enough', () => {
    test('a suggestion past half a megabyte is refused for its size, and the entry holds the others, sent in one create', async () => {
        const out: string[] = []
        const creates = ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => async (loop: ToolLoopState) => {
            out.push(textOf(await app(loop, 'iris-propose-character-create', { name, description: name.repeat(99_000) })))
        })
        const db = { utilityHistoryLimits: { turnBytes: 0 }, irisHigherLimits: true, irisCardLimit: 10, irisPendingCreateLimit: 10 }
        const key = await pausing(inParts([...creates, writeFile('a.txt')]), { db })

        expect(out.at(-1)).toContain('too large to keep')
        expect((await entryOf(key)).pause.cards?.member.items).toHaveLength(out.length - 1)
        expect(rig.requests.filter((sent) => sent.method === 'POST' && sent.url.endsWith('/schedule/pauses'))).toHaveLength(1)
    }, 60_000)
})

describe('P13: the reply of a paused run leaves room for its cards', () => {
    const replyText = async (): Promise<string> => {
        const reply = (await lines()).find((line) => line.kind === 'reply')!
        return new TextDecoder().decode(await bodyOf(reply.key))
    }
    const limitOf = (turnBytes: number) => { (DBState.db as unknown as Row).utilityHistoryLimits = { turnBytes } }

    test('a long reply is cut so that it and the cards fit one turn', async () => {
        const limit = 32 * 1024
        const key = await pausing(inParts([describePersona('x'.repeat(8 * 1024)), writeFile('a.txt')]), { db: { utilityHistoryLimits: { turnBytes: limit } } })
        rig.setResponse((request) => request === 2 ? { type: 'success', result: 'r'.repeat(40 * 1024) } : null)
        await rig.answer(key, 'deny')
        await rig.runner!.trigger()

        const content = await replyText()
        const member = JSON.parse(new TextDecoder().decode(await bodyOf(CARDS_KEY))) as Row
        const turn: Turn = { id: '00000000-0000-4000-8000-000000000000', role: 'assistant', content, at: NOW, state: 'done', truncated: true, [IRIS_CARDS_KEY]: member as never }
        expect(content.length).toBeGreaterThan(1024)
        expect(turnBytes(turn) + irisCardReserve(turn)).toBeLessThanOrEqual(turnBudget(limit))
    }, 60_000)

    test('a limit lowered below the cards during the pause still leaves a reply', async () => {
        const key = await pausing(inParts([describePersona('x'.repeat(30 * 1024)), writeFile('a.txt')]))
        limitOf(16 * 1024)
        await rig.answer(key, 'deny')
        await rig.runner!.trigger()

        expect(await replyText()).toBe('Good morning!')
    }, 60_000)
})
