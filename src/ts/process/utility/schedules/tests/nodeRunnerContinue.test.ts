// @vitest-environment node

/**
 * The part of a run that goes on after an allowed change. REAL: the runner, the claim port, the tool loop of a scheduled run, the
 * gate, the grants store, the approval log, the folder client and journal, the record builders, the runner's transport, the
 * page intake and a real `server.cjs`. FAKE: the model (the request seam plays the provider's tool round), the folder behind
 * the wire, the assistant folder's resolution, the clock and the sleeps, and, per test, single answers or held requests on the
 * way to the server.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolLoopState, ToolStep } from '../../../request/toolLoop'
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

import { addFolderTierGrant } from '../../../mcp/toolGrants'
import { folderRootKey } from '../../../mcp/folder/folderUndo'
import { callMCPTool } from '../../../mcp/mcp'
import { advertisedToolKey } from '../../../request/toolLoop'
import { addHttp, armOf, callsTo, originOf, resultOf, sentMethods, streamable, textResult, urlOf, wire } from './runServicesRig'
import { CONVERSATION_ID, ITEM_ID, NOW } from './scheduledRunHarness'
import { getSavedConversation } from '../../conversations/conversationStore'
import { SUMMARY_PREFIX } from '../../utilityPrompt'
import { outboxAppend } from '../nodeRunnerTransport'
import { sourceBetween } from '../runSummary'
import { schedRecordKey } from '../scheduleRecordKey'
import { basisOf, summaryHeader } from '../summaryRecord'
import type { ProviderRest } from './nodeRunnerPauseRig'
import { MARK, createPauseRig, reply, write } from './nodeRunnerPauseRig'

const rig = createPauseRig(h, folders)

beforeAll(rig.beforeAll, 120_000)
afterAll(rig.afterAll, 60_000)
beforeEach(async () => {
    folders.missing = false
    folders.missingFor.clear()
    folders.actual = false
    runRig.parked = false
    await rig.beforeEach()
}, 60_000)
afterEach(async () => {
    await rig.afterEach()
}, 60_000)

const SCHEDULE_TEXT = 'good morning'
const NOTE_DONE = '[Done earlier in this same task, before it waited for approval. Do not do it again:\n- folder_write a.txt: done\nContinue with what is left of the task.]'
const DONE_SUMMARY = { name: 'folder_write', summary: 'a.txt', outcome: 'ran' }

/** The approved call: stored, then answered `once`. */
async function approved(): Promise<string> {
    const key = await rig.pause()
    await rig.answer(key)
    return key
}
/** The first request writes the file; a later one only plays `next`. */
const thenNext = (next?: (loop: ToolLoopState) => Promise<void>) => async (loop: ToolLoopState): Promise<void> => {
    if (rig.providerRequests() === 1) {
        await write(loop)
    } else {
        await next?.(loop)
    }
}
const onlyRecord = async () => {
    const records = await rig.records()
    expect(records).toHaveLength(1)
    return records[0].header as typeof records[0]['header'] & { bodyBytes: number, blob: { call: { noReply?: string }, earlier?: unknown, tools: { ran: number, exceptions: Array<{ tool: string }> } } }
}

describe('T1: an allowed change runs, the run goes on and replies', () => {
    test('one write, one more request whose user turn is the message and the done note, one record with the reply and the step', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        const key = await approved()
        const stored = (await rig.full(key)).pause.run
        let toldBeforeRequest = -1
        rig.setResponse((request) => {
            if (request === 2) {
                toldBeforeRequest = rig.posts('continue')
            }
            return null
        })

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(1)
        expect(rig.fileText('a.txt')).toBe(`${MARK}\n`)
        expect(rig.providerRequests()).toBe(2)
        expect(rig.userTurn(1)).toBe(SCHEDULE_TEXT)
        expect(rig.userTurn(2)).toBe(`${SCHEDULE_TEXT}\n\n${NOTE_DONE}`)
        expect(toldBeforeRequest).toBe(1)
        expect(rig.claims()).toBe(1)
        expect(rig.finishes()).toBe(1)
        expect(await rig.listed()).toEqual([])
        expect(stored).toEqual({ asked: 1, rounds: 0, covers: 0, rows: [] })
        const header = await onlyRecord()
        expect(header.key).toBe(key)
        expect(header.needs).toEqual(['tool-outcomes', 'paused-call', 'paused-run'])
        expect(header.blob.call).toEqual(DONE_SUMMARY)
        expect(header.blob.earlier).toBeUndefined()
        expect(header.bodyBytes).toBe('Good morning!'.length)
        expect(header.blob.tools.ran).toBe(1)
        expect(JSON.stringify(header)).not.toContain(MARK)

        await rig.importRecords()
        const turns = rig.turns()
        expect(turns.at(-2)).toMatchObject({ role: 'user', content: SCHEDULE_TEXT })
        expect(turns.at(-1)).toMatchObject({ role: 'assistant', content: 'Good morning!', steps: [{ name: 'folder_write', summary: 'a.txt', outcome: 'ran' }] })
        const count = turns.length
        await rig.importRecords()
        expect(rig.turns()).toHaveLength(count)
    })

    test.each([['pause_turn', 'stopped'], ['end_turn', 'done']])('a continued reply that ends with %s is imported as %s', async (finishReason, state) => {
        await rig.start({ goesOn: true, round: thenNext() })
        await approved()
        rig.setResponse((request) => (request === 2 ? { type: 'success', result: 'words', finishReason } : null))

        await rig.runner!.trigger()
        await rig.importRecords()

        expect(rig.turns().at(-1)).toMatchObject({ role: 'assistant', content: 'words', state })
    })

    test('a run that does not go on keeps today\'s record: an untested format', async () => {
        await rig.start({ round: thenNext() })
        await approved()

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(1)
        expect(rig.posts('continue')).toBe(0)
        const header = await onlyRecord()
        expect(header.needs).toEqual(['tool-outcomes', 'paused-call'])
        expect(header.blob.call).toEqual(DONE_SUMMARY)
        expect(header.bodyBytes).toBe(0)
    })

    test('a server that cannot go on gets no run and the record of before', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        rig.setHook(async (url, _init, forward) => (url.endsWith('/api/caps') ? reply(200, { scheduleOutbox: 1, schedulePause: 1 }) : forward()))
        const key = await approved()
        expect((await rig.full(key)).pause.run).toBeUndefined()

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(1)
        expect(rig.posts('continue')).toBe(0)
        expect((await onlyRecord()).needs).toEqual(['tool-outcomes', 'paused-call'])
    })
})

describe('T4: the approval of the recorded call never reaches the continuation', () => {
    /** The file is put back first, so only the gate and the approver stand between the call and a second write. */
    const repeat = (args: unknown, steps: ToolStep[]) => async (loop: ToolLoopState): Promise<void> => {
        rig.folder.fake.file('a.txt', 'old\n')
        loop.onStep = (step) => { steps.push(step) }
        await write(loop, args)
    }

    test('equal arguments in another key order are refused as already done, even under a saved permission', async () => {
        const steps: ToolStep[] = []
        await rig.start({ goesOn: true, round: thenNext(repeat({ text: `${MARK}\n`, path: 'a.txt' }, steps)) })
        await approved()
        expect(await addFolderTierGrant('ws1', await folderRootKey(folders.canon))).toBe(true)

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(2)
        expect(rig.writes()).toHaveLength(1)
        expect(rig.fileText('a.txt')).toBe('old\n')
        expect(steps.map((step) => step.outcome)).toEqual(['refused'])
        expect((await onlyRecord()).blob.call).toEqual(DONE_SUMMARY)
    })

    test('other arguments become the next question: nothing runs on the old approval', async () => {
        const steps: ToolStep[] = []
        await rig.start({ goesOn: true, round: thenNext(repeat({ path: 'a.txt', text: 'second\n' }, steps)) })
        const key = await approved()

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(1)
        expect(rig.fileText('a.txt')).toBe('old\n')
        expect(steps.map((step) => step.outcome)).not.toContain('ran')
        expect(await rig.records()).toEqual([])
        expect(await rig.listed()).toEqual([key])
        const entry = await rig.full(key)
        expect(entry).toMatchObject({ state: 'waiting', question: 2 })
        expect(JSON.parse(entry.pause.ask.args)).toEqual({ path: 'a.txt', text: 'second\n' })
    })
})

describe('T5: a recorded call that is refused ends the run', () => {
    test('the file changed since the question: refused, no request and no continue', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        await approved()
        rig.folder.fake.file('a.txt', 'newer\n')

        await rig.runner!.trigger()

        expect(rig.writes()).toEqual([])
        expect(rig.providerRequests()).toBe(1)
        expect(rig.posts('continue')).toBe(0)
        const header = await onlyRecord()
        expect(header.needs).toEqual(['paused-call'])
        expect(header.blob.call).toMatchObject({ outcome: 'refused', reason: 'mismatch' })
    })
})

describe('T12: no request is sent without a clear answer to continue', () => {
    test.each([
        ['stored', true],
        ['not stored', false],
    ])('three lost answers, %s: the record says the change ran and why there is no reply', async (_label, stored) => {
        await rig.start({ goesOn: true, round: thenNext() })
        await approved()
        rig.setHook(async (url, _init, forward) => {
            if (!url.endsWith('/continue')) {
                return forward()
            }
            if (stored) {
                await forward()
            }
            throw new TypeError('lost')
        })

        await rig.runner!.trigger()

        expect(rig.posts('continue')).toBe(3)
        expect(rig.providerRequests()).toBe(1)
        expect(await rig.listed()).toEqual([])
        const header = await onlyRecord()
        expect(header.blob.call).toEqual({ ...DONE_SUMMARY, noReply: 'request-failed' })
        expect(header.needs).toContain('paused-run')
        expect(header.bodyBytes).toBe(0)

        await rig.importRecords()
        expect(rig.turns().at(-1)).toMatchObject({ role: 'assistant', content: '', steps: [{ name: 'folder_write', noReply: 'request-failed' }] })
    })
})

/** The run has a picked server, which needs its key for every connection. */
function pickServer(): void {
    addHttp('s1', 'Search', { slots: [{ slot: 'k', use: 'bearer' }] })
    wire.keys.set('mcp:s1:k', 'own-key-MARK')
    wire.handlers.set(originOf('s1'), streamable({ call: (call) => resultOf(call, textResult('TOOL-OUTPUT-MARK')) }))
    const file = rig.harness.file()
    const arms = file.arms as Record<string, Record<string, unknown>>
    arms[ITEM_ID].auth = { ...armOf('s1'), tools: true, files: true }
    rig.harness.put(file)
}
const useServer = (loop: ToolLoopState) => callMCPTool('a_tool', { q: 'ARGUMENT-MARK' }, { mcpURL: urlOf('s1'), toolLoop: loop })
const serverAndWrite = async (loop: ToolLoopState): Promise<void> => {
    await useServer(loop)
    await write(loop)
}
const toolCalls = () => callsTo('s1').filter((call) => call.rpc === 'tools/call').length
const initializes = () => sentMethods('s1').filter((method) => method === 'initialize').length

describe('T22: what the entry and the record hold', () => {
    test('a run with a server: no content outside the call, no token, header, address or output, and the listing has no run', async () => {
        await rig.start({ goesOn: true, round: async (loop) => { if (rig.providerRequests() === 1) await serverAndWrite(loop) } })
        pickServer()
        const key = await rig.pause()
        const entry = await rig.full(key)
        const run = JSON.stringify(entry.pause.run)
        expect(entry.pause.run).toMatchObject({ asked: 1, rows: [{ tool: 'a_tool', server: 'Search', outcome: 'called' }] })
        for (const hidden of [MARK, 'ARGUMENT-MARK', 'TOOL-OUTPUT-MARK', 'own-key-MARK', 'example.invalid', 'sk-PRIVATE-KEY-MARK']) {
            expect(run).not.toContain(hidden)
        }
        const { ask: _ask, ...rest } = entry.pause as typeof entry.pause & { ask: unknown }
        for (const hidden of [MARK, 'TOOL-OUTPUT-MARK', 'own-key-MARK', 'example.invalid', 'sk-PRIVATE-KEY-MARK']) {
            expect(JSON.stringify(rest)).not.toContain(hidden)
        }
        const listing = await (await rig.viewer('GET', '/api/schedule/pauses')).json() as { items: Array<{ pause: Record<string, unknown> }> }
        expect(listing.items.map((item) => Object.keys(item.pause)).flat()).not.toContain('run')

        await rig.answer(key)
        await rig.runner!.trigger()

        expect(rig.userTurn(2)).toContain('- a_tool Search: called')
        const record = JSON.stringify(await rig.records())
        for (const hidden of [MARK, 'ARGUMENT-MARK', 'TOOL-OUTPUT-MARK', 'own-key-MARK', '/mcp', 'sk-PRIVATE-KEY-MARK']) {
            expect(record).not.toContain(hidden)
        }
    })
})

describe('T23: a continuation builds its services anew', () => {
    test('the server is opened again with a new key read, and an equal call reaches it', async () => {
        await rig.start({ goesOn: true, round: async (loop) => { if (rig.providerRequests() === 1) await serverAndWrite(loop); else await useServer(loop) } })
        pickServer()
        await approved()
        expect(initializes()).toBe(1)
        const reads = wire.keyReads.length

        await rig.runner!.trigger()

        expect(initializes()).toBe(2)
        expect(wire.keyReads.length).toBeGreaterThan(reads)
        expect(toolCalls()).toBe(2)
    })

    test('a pick taken back while the question waits is not offered', async () => {
        let offered: boolean | null = null
        await rig.start({
            goesOn: true,
            round: async (loop) => {
                if (rig.providerRequests() === 1) {
                    await serverAndWrite(loop)
                    return
                }
                offered = loop.advertised?.has(advertisedToolKey('a_tool', urlOf('s1'))) === true
            },
        })
        pickServer()
        await approved()
        const file = rig.harness.file()
        const arms = file.arms as Record<string, Record<string, unknown>>
        arms[ITEM_ID].auth = { tools: true, files: true, services: [] }
        rig.harness.put(file)

        await rig.runner!.trigger()

        expect(offered).toBe(false)
        expect(initializes()).toBe(1)
    })
})

describe('a part that goes on with a summary waiting on the server', () => {
    test('R12 it sends the summary and not the turns it covers', async () => {
        await rig.start({ goesOn: true })
        const source = sourceBetween(getSavedConversation(CONVERSATION_ID)!, null, 0, 1)
        const body = Buffer.from('SUMMED', 'utf8')
        const blob = { conversationId: CONVERSATION_ID, through: source.through, basis: await basisOf(source), createdAt: NOW, modelKey: 'gpt4o', usage: null }
        const header = summaryHeader({ key: schedRecordKey(ITEM_ID, 's0', NOW, 9 as 1), restoreGen: 0, at: NOW, bodyBytes: body.length, blob })
        expect((await outboxAppend(header, body.toString('base64'))).status).toBe(200)
        const requests: string[][] = []
        rig.setResponse((_n: number, rest: ProviderRest) => {
            requests.push(rest.formated.slice(1).map((message) => message.content))
            return null
        })

        await approved()
        await rig.runner!.trigger()

        expect(requests.length).toBeGreaterThanOrEqual(2)
        const last = requests[requests.length - 1]
        expect(last.filter((content) => content.includes(SUMMARY_PREFIX) && content.includes('SUMMED'))).toHaveLength(1)
        expect(last).not.toContain('earlier question')
    })
})
