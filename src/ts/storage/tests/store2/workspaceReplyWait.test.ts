// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    /** The tool of every approval asked, in order. */
    asked: [] as string[],
    /** Holds an approval open when set; unset, every call is allowed once. */
    approve: null as null | (() => Promise<string>),
    store: null as unknown,
}))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertNormal: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    markIdentitySeen: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/process/request/request'), () => ({
    requestChatDataMain: h.request,
}) as unknown as typeof import('src/ts/process/request/request'))
vi.mock(import('src/ts/process/utility/utilityAvailable'), () => ({
    utilityAvailable: () => true,
    utilityAllowedIn: () => true,
}) as unknown as typeof import('src/ts/process/utility/utilityAvailable'))
vi.mock(import('src/ts/alertPrompts'), () => ({
    queueNotice: () => { },
}) as unknown as typeof import('src/ts/alertPrompts'))
vi.mock(import('src/ts/process/mcp/toolApproval'), () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: { tool: string }) => {
        h.asked.push(request.tool)
        return h.approve === null ? 'once' : await h.approve()
    }),
}) as unknown as typeof import('src/ts/process/mcp/toolApproval'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: async () => h.store,
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import { DBState } from 'src/ts/stores.svelte'
import { LLMFormat } from 'src/ts/model/types'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { callMCPTool } from 'src/ts/process/mcp/mcp'
import type { ToolLoopState } from 'src/ts/process/request/toolLoop'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { abortAllUtilityRuns, startUtilityRun } from 'src/ts/process/utility/utilityRuns.svelte'
import {
    newUtilityConversation, sendUtility, setUtilityMode, setUtilityPrompts, setUtilityWorkspace, stopUtility, utilityConversation,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { Database } from 'src/ts/storage/database.svelte'
import { setFastForwardHostForTest, type FastForwardOutcome } from 'src/ts/storage/store2/fastForward'
import { isSaveLoopParked } from 'src/ts/storage/store2/saveLoop'
import { chatsAt, conv, editTurn, listOf, ffSetup, ffTeardown, mergeWorld, peerCommits, resolver, signal, sleepMs } from './ffFixtures'
import { until } from './lineFixtures'

/**
 * A conflict question while a reply runs on the page: the real save loop, conversation engine, tool dispatch and page host.
 * Only the model request, the approval answer and the Utility availability are mocked. The page asks no question of any
 * kind, and is not parked, until no reply runs or is being prepared; silent merges do not wait.
 */

interface WsFile {
    id: string
    path: string
    text: string
    size: number
    mtime: number
}

const file = (id: string, path: string, text: string): WsFile => ({ id, path, text, size: text.length, mtime: 5 })
/** The workspace's files; empty while the store holds no workspace list. */
const files = (db: Database): WsFile[] => (db as unknown as { utilityWorkspaces?: Array<{ files: WsFile[] }> }).utilityWorkspaces?.[0]?.files ?? []
const textAt = (db: Database, path: string): string | undefined => files(db).find(item => item.path === path)?.text
/** The workspace itself, whose name belongs to its settings row. */
const settings = (db: Database): { name: string } => (db as unknown as { utilityWorkspaces: Array<{ name: string }> }).utilityWorkspaces[0]
const card = (db: Database): { personality: string } => (db.characters as unknown as Array<{ personality: string }>)[3]

type World = Awaited<ReturnType<typeof mergeWorld>>

async function world(): Promise<World> {
    setFastForwardHostForTest(null)
    const w = await mergeWorld({
        before: async (page) => {
            await page.commitEdit((db) => {
                Object.assign(db, {
                    customAPIFormat: LLMFormat.OpenAICompatible, useInstructPrompt: false,
                    taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'P' }],
                    utilityWorkspaces: [{ id: 'w1', name: 'First', createdAt: 1, config: { v: 1 }, files: [file('f1', 'notes.md', 'note'), file('f2', 'log.md', 'log')] }],
                })
            })
        },
    })
    ;(DBState as unknown as { db: unknown }).db = w.b.db
    setPageStorageMode({ kind: 'store2' })
    setConversationHooks({
        requestSaveNow: () => {
            w.world.state.dirty = true
            w.world.state.due = true
        },
        fetchLogRedactor: () => (_field, text) => text,
    })
    setUtilityPrompts({ confirmDeleteOldest: async () => true, confirmCap: async () => false })
    await newUtilityConversation(async () => true)
    return w
}

/** A world whose page is in `mode` with workspace `w1` chosen for the next send. */
async function replyWorld(mode: 'hybrid' | 'utility' = 'hybrid'): Promise<World> {
    const w = await world()
    expect(setUtilityMode(mode)).toBe(true)
    expect(setUtilityWorkspace('w1')).toBe(true)
    return w
}

/** The gates of the running row, opened after it so a failed row leaves no send being prepared behind. */
const openGates: Array<() => void> = []

function gate(): { wait: Promise<void>, open: () => void } {
    let open: () => void = () => { }
    const wait = new Promise<void>((resolve) => { open = resolve })
    openGates.push(() => open())
    return { wait, open: () => open() }
}

const send = (text = 'go') => sendUtility('p1', text, { surface: 'hybrid' })
const writeFile = (toolLoop: ToolLoopState, path: string, text: string) =>
    callMCPTool('write_file', { path, text }, { mcpURL: 'internal:workspace', toolLoop })
const lastTurn = () => utilityConversation.turns.at(-1)

/** Waits until the loop has acted on the outcome: it parked, or it deferred. */
async function acted(outcome: FastForwardOutcome): Promise<void> {
    await until(() => outcome.kind === 'deferred' || isSaveLoopParked(), 'the loop to act on the outcome', 8000)
}

async function committed(w: World, check: (db: Database) => boolean): Promise<void> {
    await until(async () => check((await w.page.freeze()).db), 'the commit', 8000)
}

beforeEach(() => {
    ffSetup()
    h.request.mockReset()
    h.asked.length = 0
    h.approve = null
    h.store = createMemoryByteStore()
    resetConversationWriter()
})

afterEach(async () => {
    abortAllUtilityRuns()
    openGates.splice(0).forEach(open => open())
    await until(() => !utilityConversation.preparing, 'no send being prepared', 8000)
    await newUtilityConversation(async () => true)
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
    ffTeardown()
})

describe('a workspace question while a reply runs', () => {
    test.each(['hybrid', 'utility'] as const)('RW1 %s: the reply finishes through its tool steps, then one question, and everything is committed', async (mode) => {
        const w = await replyWorld(mode)
        const held = resolver(w, () => 'both', { held: true })
        const between = gate()
        h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => {
            await writeFile(arg.toolLoop, 'notes.md', 'reply note')
            await between.wait
            await writeFile(arg.toolLoop, 'log.md', 'reply log')
            return { type: 'success', result: 'done' }
        })
        const sent = send()
        await until(() => textAt(w.b.db, 'notes.md') === 'reply note', 'the first write', 8000)

        const outcome = await peerCommits(w, (db) => { files(db)[0].text = 'peer note' })
        await acted(outcome)
        const during = { kind: outcome.kind, dialogs: held.calls.length, parked: isSaveLoopParked() }
        between.open()
        await sent

        expect({ state: lastTurn()?.state, error: lastTurn()?.error }).toEqual({ state: 'done', error: undefined })
        expect(textAt(w.b.db, 'log.md')).toBe('reply log')
        expect(during).toEqual({ kind: 'deferred', dialogs: 0, parked: false })
        await until(() => held.calls.length === 1, 'the dialog after the reply', 8000)
        held.release()
        await until(() => textAt(w.b.db, 'notes (Copy).md') === 'reply note' && textAt(w.b.db, 'notes.md') === 'peer note', 'the answer applied', 8000)
        await committed(w, db => textAt(db, 'log.md') === 'reply log' && textAt(db, 'notes (Copy).md') === 'reply note' && textAt(db, 'notes.md') === 'peer note')
        expect(held.calls).toHaveLength(1)
        expect(w.world.crashed).toEqual([])
    })

    test('RW2 an open approval holds the question and shows the waiting line; the dialog is over the reply\'s last text', async () => {
        const w = await replyWorld()
        const held = resolver(w, () => 'both', { held: true })
        const approval = gate()
        h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => {
            await writeFile(arg.toolLoop, 'notes.md', 'reply note')
            h.approve = async () => {
                await approval.wait
                return 'once'
            }
            await writeFile(arg.toolLoop, 'log.md', 'reply log')
            await writeFile(arg.toolLoop, 'notes.md', 'reply final')
            return { type: 'success', result: 'done' }
        })
        const sent = send()
        await until(() => h.asked.length === 2, 'the approval', 8000)

        const outcome = await peerCommits(w, (db) => { files(db)[0].text = 'peer note' })
        await acted(outcome)
        await w.page.commitEdit((db) => { files(db).push(file('f9', 'peer.md', 'later peer')) })
        signal(w.world)
        expect({ kind: outcome.kind, dialogs: held.calls.length, parked: isSaveLoopParked() }).toEqual({ kind: 'deferred', dialogs: 0, parked: false })
        expect(w.world.waitingLines.at(-1)).toBe('question')
        expect({ dialogs: held.calls.length, parked: isSaveLoopParked() }).toEqual({ dialogs: 0, parked: false })

        approval.open()
        await sent
        expect(lastTurn()?.state).toBe('done')
        await until(() => held.calls.length === 1, 'the dialog after the reply', 8000)
        expect(await send('again')).toMatchObject({ status: 'refused', reason: 'page-parked' })
        held.release()
        const settled = (db: Database): boolean => textAt(db, 'notes (Copy).md') === 'reply final'
            && textAt(db, 'notes.md') === 'peer note' && textAt(db, 'peer.md') === 'later peer'
        await until(() => settled(w.b.db), 'the answer applied', 8000)
        await committed(w, settled)
        expect(held.calls).toHaveLength(1)
        expect(w.world.crashed).toEqual([])
    })

    test('RW3 Stop ends the wait, also while the stopped reply never finishes', async () => {
        const w = await replyWorld()
        const held = resolver(w, () => 'theirs', { held: true })
        h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => {
            await writeFile(arg.toolLoop, 'notes.md', 'reply note')
            h.approve = () => new Promise<string>(() => { })
            await writeFile(arg.toolLoop, 'log.md', 'reply log')
            return { type: 'success', result: 'done' }
        })
        void send()
        await until(() => h.asked.length === 2, 'the approval', 8000)

        const outcome = await peerCommits(w, (db) => { files(db)[0].text = 'peer note' })
        await acted(outcome)
        expect({ kind: outcome.kind, dialogs: held.calls.length }).toEqual({ kind: 'deferred', dialogs: 0 })

        stopUtility()

        await until(() => held.calls.length === 1, 'the dialog after Stop', 8000)
        expect(utilityConversation.runId).not.toBeNull()
        held.release()
        await until(() => textAt(w.b.db, 'notes.md') === 'peer note', 'the answer applied', 8000)
        expect(w.world.crashed).toEqual([])
    })

    test('RW4 a send being prepared, here at its cost question, holds the question', async () => {
        const w = await replyWorld()
        const held = resolver(w, () => 'theirs', { held: true })
        const answered = gate()
        let asked = false
        setUtilityPrompts({
            confirmDeleteOldest: async () => true,
            confirmCap: async () => {
                asked = true
                await answered.wait
                return false
            },
        })
        utilityConversation.cap = { allowance: 0 }
        const sent = send()
        await until(() => asked, 'the cost question', 8000)
        expect(utilityConversation.preparing).toBe(true)
        files(w.b.db)[0].text = 'mine'

        const outcome = await peerCommits(w, (db) => { files(db)[0].text = 'peer note' })
        await acted(outcome)
        expect({ kind: outcome.kind, dialogs: held.calls.length }).toEqual({ kind: 'deferred', dialogs: 0 })

        answered.open()
        expect(await sent).toMatchObject({ status: 'refused', reason: 'cap-stopped' })
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        held.release()
        await until(() => textAt(w.b.db, 'notes.md') === 'peer note', 'the answer applied', 8000)
        expect(h.request).not.toHaveBeenCalled()
    })

    test('RW5 a run in another conversation holds every row and every silent part; one dialog follows', async () => {
        const w = await world()
        const held = resolver(w, () => 'mine', { held: true })
        const run = startUtilityRun('elsewhere')
        files(w.b.db)[0].text = 'mine'
        card(w.b.db).personality = 'mine card'

        const outcome = await peerCommits(w, (db) => {
            files(db)[0].text = 'peer note'
            files(db)[1].text = 'peer log'
            card(db).personality = 'peer card'
        })
        await acted(outcome)
        const runs = w.run.mock.calls.length
        await sleepMs(2500)

        expect({ kind: outcome.kind, dialogs: held.calls.length, more: w.run.mock.calls.length - runs, log: textAt(w.b.db, 'log.md') })
            .toEqual({ kind: 'deferred', dialogs: 0, more: 0, log: 'log' })
        run?.end()
        await until(() => held.calls.length === 1, 'the dialog after the run', 8000)
        expect(held.calls[0]).toHaveLength(2)
        held.release()
        await until(() => textAt(w.b.db, 'log.md') === 'peer log', 'the answer applied', 8000)
        expect(held.calls).toHaveLength(1)
        expect(w.world.crashed).toEqual([])
    })

    test('RW10 a settings row waits as a file row does', async () => {
        const w = await world()
        const held = resolver(w, () => 'theirs', { held: true })
        const run = startUtilityRun('elsewhere')
        settings(w.b.db).name = 'Mine'

        const outcome = await peerCommits(w, (db) => { settings(db).name = 'Theirs' })
        await acted(outcome)
        expect({ kind: outcome.kind, dialogs: held.calls.length, parked: isSaveLoopParked() }).toEqual({ kind: 'deferred', dialogs: 0, parked: false })

        run?.end()
        await until(() => held.calls.length === 1, 'the dialog after the run', 8000)
        expect(held.calls[0].map(record => record.id)).toEqual(['workspace:w1:settings'])
        held.release()
        await until(() => settings(w.b.db).name === 'Theirs', 'the answer applied', 8000)
        expect(w.world.crashed).toEqual([])
    })

    test('RW6 answers outlive a later wait: after it only the row the peer changed again is asked', async () => {
        const w = await world()
        const held = resolver(w, () => 'mine', { held: true })
        files(w.b.db)[0].text = 'mine'
        files(w.b.db)[1].text = 'mine log'
        await peerCommits(w, (db) => {
            files(db)[0].text = 'peer note'
            files(db)[1].text = 'peer log'
        })
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        expect(held.calls[0]).toHaveLength(2)
        await w.page.commitEdit((db) => { files(db)[0].text = 'peer note 2' })
        const run = startUtilityRun('elsewhere')

        const runs = w.run.mock.calls.length
        held.release()
        await until(() => w.run.mock.calls.length > runs, 'the run over the answers', 8000)
        const next = await w.run.mock.results[runs].value
        expect({ kind: next.kind, dialogs: held.calls.length }).toEqual({ kind: 'deferred', dialogs: 1 })

        run?.end()
        await until(() => held.calls.length === 2, 'the second dialog', 8000)
        expect(held.calls[1].map(record => record.id)).toEqual([held.calls[0][0].id])
        await until(() => textAt(w.b.db, 'notes.md') === 'mine' && textAt(w.b.db, 'log.md') === 'mine log' && !isSaveLoopParked(), 'the answers applied', 8000)
        expect(held.calls).toHaveLength(2)
        expect(w.world.crashed).toEqual([])
    })

    test('RW7 a character row beside a silent workspace merge waits for the run, and nothing applies until the answer', async () => {
        const w = await world()
        const held = resolver(w, () => 'mine', { held: true })
        const run = startUtilityRun('elsewhere')
        card(w.b.db).personality = 'mine card'

        const outcome = await peerCommits(w, (db) => {
            card(db).personality = 'peer card'
            files(db)[1].text = 'peer log'
        })

        await acted(outcome)
        await sleepMs(300)
        expect({ kind: outcome.kind, dialogs: held.calls.length, log: textAt(w.b.db, 'log.md') }).toEqual({ kind: 'deferred', dialogs: 0, log: 'log' })
        run?.end()
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        expect(held.calls[0]).toHaveLength(1)
        held.release()
        await until(() => textAt(w.b.db, 'log.md') === 'peer log', 'the answer applied', 8000)
    })

    test('RW8 a send right after Apply: the answer is applied during its reply, with one dialog', async () => {
        const w = await replyWorld()
        const held = resolver(w, () => 'theirs', { held: true })
        files(w.b.db)[0].text = 'mine'
        expect((await peerCommits(w, (db) => { files(db)[0].text = 'peer note' })).kind).toBe('conflict')
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        expect(await send('early')).toMatchObject({ status: 'refused', reason: 'page-parked' })
        const requested = gate()
        const reply = gate()
        h.request.mockImplementation(async () => {
            requested.open()
            await reply.wait
            return { type: 'success', result: 'done' }
        })
        // The next run starts only once the new reply is at its request, so the answer is applied during it.
        const fastForward = w.b.context.fastForward!
        w.b.context.fastForward = {
            ...fastForward,
            run: async (frame) => {
                await requested.wait
                return fastForward.run(frame)
            },
        }
        const runs = w.run.mock.calls.length
        held.release()
        await until(() => !isSaveLoopParked(), 'the page unparked', 8000)
        const sent = send()

        await until(() => w.run.mock.calls.length > runs, 'the run over the answer', 8000)
        const next = await w.run.mock.results[runs].value
        expect(utilityConversation.runId).not.toBeNull()
        expect(next).toMatchObject({ kind: 'applied' })
        expect(textAt(w.b.db, 'notes.md')).toBe('peer note')
        reply.open()
        expect(await sent).toMatchObject({ status: 'sent' })
        expect(held.calls).toHaveLength(1)
        expect(w.world.crashed).toEqual([])
    })
})

interface Slot { chaId: string, personality: string, chats: Array<{ message: Array<{ data: string }> }> }
const slots = (db: Database): Slot[] => db.characters as unknown as Slot[]
const setField = (db: Database, name: string, value: unknown): void => { Reflect.set(db, name, value) }
const metaOf = (db: Database, text: string): unknown => ({ v: 1, entries: [{ chaId: slots(db)[1].chaId, memo: text }] })
const loadoutOf = (name: string): unknown => ({ id: 'lo1', name })

interface Row { mine: (db: Database) => void, theirs: (db: Database) => void, before?: (db: Database) => void, ids: (w: World) => string[], landed: (db: Database) => boolean }

const rows: Record<string, Row> = {
    'a character': {
        mine: (db) => { slots(db)[3].personality = 'mine' }, theirs: (db) => { slots(db)[3].personality = 'peer' },
        ids: w => [`char:${slots(w.b.db)[3].chaId}:core`], landed: db => slots(db)[3].personality === 'peer',
    },
    'a chat': {
        mine: (db) => { slots(db)[2].chats[0].message[0].data = 'mine' }, theirs: (db) => { slots(db)[2].chats[0].message[0].data = 'peer' },
        ids: w => [`char:${slots(w.b.db)[2].chaId}:chat:${String(chatsAt(w.b.db, 2)[0].id)}`], landed: db => slots(db)[2].chats[0].message[0].data === 'peer',
    },
    'a settings field': {
        mine: (db) => { setField(db, 'language', 'de') }, theirs: (db) => { setField(db, 'language', 'es') },
        ids: () => ['config:language'], landed: db => Reflect.get(db, 'language') === 'es',
    },
    'the personas': {
        mine: (db) => { setField(db, 'personas', [{ name: 'Mine', note: '' }]) }, theirs: (db) => { setField(db, 'personas', [{ name: 'Peer', note: '' }]) },
        ids: () => ['personas'], landed: db => (Reflect.get(db, 'personas') as Array<{ name: string }>)[0].name === 'Peer',
    },
    'the bot presets': {
        mine: (db) => { setField(db, 'temperature', 11) }, theirs: (db) => { setField(db, 'temperature', 22) },
        ids: () => ['presets'], landed: db => Reflect.get(db, 'temperature') === 22,
    },
    'the loadouts': {
        mine: (db) => { setField(db, 'loadouts', [loadoutOf('mine')]) }, theirs: (db) => { setField(db, 'loadouts', [loadoutOf('peer')]) },
        ids: () => ['loadouts'], landed: db => JSON.stringify(Reflect.get(db, 'loadouts')).includes('peer'),
    },
    'a character entry of the meta field': {
        before: (db) => { setField(db, 'risutaniumCharMeta', metaOf(db, 'base')) },
        mine: (db) => { setField(db, 'risutaniumCharMeta', metaOf(db, 'mine')) },
        theirs: (db) => { setField(db, 'risutaniumCharMeta', metaOf(db, 'peer')) },
        ids: () => ['config:risutaniumCharMeta'], landed: db => JSON.stringify(Reflect.get(db, 'risutaniumCharMeta')).includes('peer'),
    },
    'another conversation': {
        before: (db) => { listOf(db).push(conv('A')) },
        mine: (db) => { editTurn(listOf(db), 'A', 'mine') }, theirs: (db) => { editTurn(listOf(db), 'A', 'peer') },
        ids: () => ['conversation:A'], landed: db => JSON.stringify(listOf(db)).includes('"peer"'),
    },
    'a character deleted there': {
        mine: (db) => { slots(db)[3].personality = 'mine' },
        theirs: (db) => { dropCharacter(db, 3) },
        ids: w => [`char:${slots(w.b.db)[3].chaId}:deletedThere`], landed: db => slots(db).length === 3,
    },
    'a character deleted here': {
        mine: (db) => { dropCharacter(db, 3) },
        theirs: (db) => { slots(db)[3].personality = 'peer' },
        ids: () => [':deletedHere'], landed: db => slots(db).length === 4,
    },
}

function dropCharacter(db: Database, index: number): void {
    const gone = slots(db)[index].chaId
    slots(db).splice(index, 1)
    setField(db, 'characterOrder', (Reflect.get(db, 'characterOrder') as unknown[]).filter(id => id !== gone))
}

describe('CW every question waits for a running reply', () => {
    test.each(Object.keys(rows))('CW1 %s', async (name) => {
        const row = rows[name]
        const w = await world()
        if (row.before !== undefined) {
            expect((await peerCommits(w, row.before)).kind).toBe('applied')
        }
        const held = resolver(w, () => 'theirs', { held: true })
        const run = startUtilityRun('elsewhere')
        const ids = row.ids(w)
        row.mine(w.b.db)

        const outcome = await peerCommits(w, row.theirs)
        await acted(outcome)
        await sleepMs(300)
        const during = { kind: outcome.kind, dialogs: held.calls.length, parked: isSaveLoopParked() }
        const lines = [...w.world.waitingLines]
        run?.end()
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        const asked = held.calls[0].map(record => record.id)
        expect(during).toEqual({ kind: 'deferred', dialogs: 0, parked: false })
        expect(asked).toHaveLength(1)
        expect(asked[0].endsWith(ids[0])).toBe(true)
        expect(lines.at(-1)).toBe('question')
        // The line goes with the question: nothing but the question's own value was shown, and it is off now.
        expect(w.world.waitingLines.lastIndexOf('question')).toBeLessThan(w.world.waitingLines.lastIndexOf(false))
        held.release()
        await until(() => row.landed(w.b.db), 'the answer applied', 8000)
        await until(() => !isSaveLoopParked(), 'unparked', 8000)
        expect(held.calls).toHaveLength(1)
        expect(w.world.crashed).toEqual([])
    })

    test.each(['hybrid', 'utility'] as const)('CW2 %s: the reply finishes through its tool steps beside a character row', async (mode) => {
        const w = await replyWorld(mode)
        const held = resolver(w, () => 'mine', { held: true })
        const between = gate()
        h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => {
            await writeFile(arg.toolLoop, 'notes.md', 'reply note')
            await between.wait
            await writeFile(arg.toolLoop, 'log.md', 'reply log')
            return { type: 'success', result: 'done' }
        })
        card(w.b.db).personality = 'mine card'
        const sent = send()
        await until(() => textAt(w.b.db, 'notes.md') === 'reply note', 'the first write', 8000)
        const outcome = await peerCommits(w, (db) => { card(db).personality = 'peer card' })
        await acted(outcome)
        w.world.mark(slots(w.b.db)[3].chaId)
        const during = { kind: outcome.kind, dialogs: held.calls.length, parked: isSaveLoopParked() }
        between.open()
        await sent
        expect({ state: lastTurn()?.state, error: lastTurn()?.error }).toEqual({ state: 'done', error: undefined })
        expect(during).toEqual({ kind: 'deferred', dialogs: 0, parked: false })
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        held.release()
        await committed(w, db => textAt(db, 'log.md') === 'reply log' && card(db).personality === 'mine card')
        expect(held.calls).toHaveLength(1)
    })

    test('CW3 a change of a character nobody asks about is taken during a reply, and no line shows', async () => {
        const w = await world()
        const run = startUtilityRun('elsewhere')
        const outcome = await peerCommits(w, (db) => { slots(db)[1].personality = 'peer' })
        expect(outcome.kind).toBe('applied')
        expect(w.world.waitingLines).not.toContain('question')
        run?.end()
    })

    test('CW4 one steady line: on with the wait, never off or replaced until the question, also past 30 s', async () => {
        const w = await world()
        const held = resolver(w, () => 'mine', { held: true })
        const run = startUtilityRun('elsewhere')
        w.world.hidden = true
        slots(w.b.db)[3].personality = 'mine'
        w.world.mark(slots(w.b.db)[3].chaId)
        await acted(await peerCommits(w, (db) => { slots(db)[3].personality = 'peer' }))
        const from = w.world.waitingLines.indexOf('question')
        expect(from).toBeGreaterThanOrEqual(0)
        const real = Date.now.bind(Date)
        vi.spyOn(Date, 'now').mockImplementation(() => real() + 31_000)
        await sleepMs(2500)
        expect(new Set(w.world.waitingLines.slice(from))).toEqual(new Set(['question']))
        run?.end()
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        expect(w.world.waitingLines.at(-1)).toBe(false)
        held.release()
    })

    test('CW6 the answers of a character and a settings row outlive a later wait; only the row changed again is asked', async () => {
        const w = await world()
        const held = resolver(w, () => 'mine', { held: true })
        slots(w.b.db)[3].personality = 'mine'
        setField(w.b.db, 'language', 'de')
        await peerCommits(w, (db) => {
            slots(db)[3].personality = 'peer'
            setField(db, 'language', 'es')
        })
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        expect(held.calls[0]).toHaveLength(2)
        await w.page.commitEdit((db) => { slots(db)[3].personality = 'peer 2' })
        const run = startUtilityRun('elsewhere')
        const runs = w.run.mock.calls.length
        held.release()
        await until(() => w.run.mock.calls.length > runs, 'the run over the answers', 8000)
        const next = await w.run.mock.results[runs].value
        w.world.mark(slots(w.b.db)[3].chaId)
        expect({ kind: next.kind, dialogs: held.calls.length }).toEqual({ kind: 'deferred', dialogs: 1 })
        run?.end()
        await until(() => held.calls.length === 2, 'the second dialog', 8000)
        expect(held.calls[1].map(record => record.id)).toEqual([`char:${slots(w.b.db)[3].chaId}:core`])
        await until(() => !isSaveLoopParked(), 'the answers applied', 8000)
        await committed(w, db => slots(db)[3].personality === 'mine' && Reflect.get(db, 'language') === 'de')
        expect(held.calls).toHaveLength(2)
    })
})

describe('HT a hidden page over a wait', () => {
    test('HT1 repeats no pass while the wait stands, and saves at its first request once the wait is over', async () => {
        const w = await world()
        expect(w.b.context.encoder.carriesModules()).toBe(true)
        // A wait without a question, so its end saves: the peer changed the conversation a reply is running in.
        await peerCommits(w, (db) => { listOf(db).push(conv('A')) })
        const run = startUtilityRun('A')
        w.world.hidden = true
        slots(w.b.db)[0].personality = 'edit of the hidden page'
        const outcome = await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'peer') })
        expect(outcome.kind).toBe('deferred')
        w.world.mark(slots(w.b.db)[0].chaId)
        await sleepMs(100)
        const runs = w.run.mock.calls.length
        // Shorter than the wait's own one-second re-check.
        await sleepMs(600)
        expect(w.run.mock.calls.length - runs).toBe(0)
        run?.end()
        w.world.mark(slots(w.b.db)[0].chaId)
        await committed(w, db => slots(db)[0].personality === 'edit of the hidden page')
    })

    test('HT2 a wait that is over never stands for the next reply', async () => {
        const w = await world()
        await peerCommits(w, (db) => { listOf(db).push(conv('A')) })
        const run = startUtilityRun('A')
        w.world.hidden = true
        await acted(await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'peer') }))
        const runs = w.run.mock.calls.length
        run?.end()
        w.world.mark(slots(w.b.db)[0].chaId)
        await until(() => w.run.mock.calls.length > runs, 'the pass after the wait', 8000)
        const next = startUtilityRun('A')
        w.world.hidden = false
        slots(w.b.db)[0].personality = 'saved during the next reply'
        const saved = w.world.state.saved
        w.world.mark(slots(w.b.db)[0].chaId)
        await sleepMs(20)
        w.world.mark(slots(w.b.db)[0].chaId)
        await until(() => w.world.state.saved > saved, 'the save during the next reply', 4000)
        next?.end()
    })
})

describe('HT3', () => {
    test('HT3 a module question and a waiting merge together: nothing is lost, and the module question holds the visible page afterwards', async () => {
        const w = await world()
        await peerCommits(w, (db) => { listOf(db).push(conv('A')) })
        const db = w.b.db as unknown as { modules: Array<Record<string, unknown>> }
        const full = JSON.parse(JSON.stringify(db.modules[0])) as Record<string, unknown>
        const entry = w.b.context.encoder.acknowledged().objects?.moduleIndex?.entries[0]
        const { moduleStubOf } = await import('src/ts/storage/store2/moduleStubMatch')
        db.modules.push({ ...full, name: 'second module of the same id' })
        db.modules[0] = moduleStubOf(entry!) as unknown as Record<string, unknown>
        const answered = gate()
        w.b.context.loadModuleStub = async () => ({ kind: 'deferred', settled: answered.wait })
        w.world.hidden = true
        const edit = (text: string): void => {
            slots(w.b.db)[0].personality = text
            w.world.tracker.modules = true
            w.world.mark(slots(w.b.db)[0].chaId)
        }
        edit('past the module question')
        await committed(w, saved => slots(saved)[0].personality === 'past the module question')

        const run = startUtilityRun('A')
        expect((await peerCommits(w, (peer) => { editTurn(listOf(peer), 'A', 'peer') })).kind).toBe('deferred')
        edit('during the reply')
        await sleepMs(300)
        const runs = w.run.mock.calls.length
        await sleepMs(1500)
        const more = w.run.mock.calls.length - runs
        const early = slots((await w.page.freeze()).db)[0].personality
        run?.end()
        edit('after the reply')
        await committed(w, saved => slots(saved)[0].personality === 'after the reply')
        await sleepMs(1500)
        w.world.hidden = false
        const saved = w.world.state.saved
        edit('visible under the module question')
        await sleepMs(300)
        expect({ early, more, savedVisible: w.world.state.saved - saved }).toEqual({ early: 'past the module question', more: 0, savedVisible: 0 })
        db.modules[0] = full
        answered.open()
        await committed(w, last => slots(last)[0].personality === 'visible under the module question')
        expect(w.world.crashed).toEqual([])
    })
})

describe('HT1b', () => {
    test('HT1b the first request after the wait saves on a hidden page whose re-check timer does not run', async () => {
        const w = await world()
        await peerCommits(w, (db) => { listOf(db).push(conv('A')) })
        const run = startUtilityRun('A')
        w.world.hidden = true
        const real = globalThis.setTimeout
        vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => ms === 1000 ? 0 : real(fn, ms, ...rest)) as unknown as typeof setTimeout)
        await acted(await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'peer') }))
        slots(w.b.db)[0].personality = 'the last edit'
        run?.end()
        w.world.mark(slots(w.b.db)[0].chaId)
        await committed(w, db => slots(db)[0].personality === 'the last edit')
    })
})
