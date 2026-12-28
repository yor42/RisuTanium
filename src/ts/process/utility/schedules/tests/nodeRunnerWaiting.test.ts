// @vitest-environment node

/**
 * The next scheduled run over the replies that wait on the server (T14, T15, T17, T23, T29): what its request holds, and when it
 * waits instead. REAL: the runner, the claim port, the reader of waiting replies, the runner's transport, the page intake and a
 * real `server.cjs`. FAKE: the model (the request seam answers), the folder behind the wire, the assistant folder's resolution,
 * the proof of a current tree, the clock and the sleeps.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolLoopState } from '../../../request/toolLoop'
import { getSavedConversation } from '../../conversations/conversationStore'
import { COMPACTION_INSTRUCTIONS, SUMMARY_PREFIX } from '../../utilityPrompt'
import { startUtilityRun } from '../../utilityRuns.svelte'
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
// The catalog is not loaded here; a window the runner knows lets it find a request too long.
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))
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

import { createPauseRig, keyOf, reply, type ProviderRest } from './nodeRunnerPauseRig'
import { CONVERSATION_ID } from './scheduledRunHarness'

const rig = createPauseRig(h, folders)
const DAY = 86_400_000

beforeAll(rig.beforeAll, 120_000)
afterAll(rig.afterAll, 60_000)
beforeEach(async () => {
    runRig.parked = false
    await rig.beforeEach()
}, 60_000)
afterEach(async () => {
    await rig.afterEach()
}, 60_000)

/** The contents of every request after the system prompt, in the order sent. */
let sent: string[][] = []

/** Answers request `n` with `reply n`; with `play` the first request plays the tool round instead. */
function answering(play: (n: number) => boolean = () => false): void {
    sent = []
    rig.setResponse((n: number, rest: ProviderRest) => {
        sent.push(rest.formated.slice(1).map((message) => message.content))
        return play(n) ? null : { type: 'success', result: `reply ${n}` }
    })
}

const nextSlot = (): void => { rig.harness.clock.now += DAY }
const nothing = async (): Promise<void> => { }
const isList = (url: string): boolean => url.startsWith('/api/schedule/outbox?')
const removals = (): number => rig.requests.filter((request) => request.method === 'DELETE').length
const EARLIER = ['earlier question', 'earlier answer']

describe('a slot run while the earlier reply still waits', () => {
    test('T14 the second request holds the first schedule message and reply before its own, and nothing is written or removed', async () => {
        const runner = await rig.start({ round: nothing })
        answering()
        await runner.trigger()
        const before = JSON.stringify(rig.turns())
        nextSlot()
        await runner.trigger()
        expect(sent).toHaveLength(2)
        expect(sent[1]).toEqual([...EARLIER, 'good morning', 'reply 1', 'good morning'])
        expect(JSON.stringify(rig.turns())).toBe(before)
        expect(removals()).toBe(0)
        expect(await rig.records()).toHaveLength(2)
    })

    test('T15 the request built from the records equals the one after a page imported them, a paused record without text included', async () => {
        const runner = await rig.start()
        answering((n) => n === 1)
        await rig.pause(runner)
        await rig.answer(keyOf(), 'deny')
        await runner.trigger()
        rig.setRound(nothing)
        for (let day = 0; day < 4; day++) {
            nextSlot()
            await runner.trigger()
        }
        expect(sent).toHaveLength(5)
        const records = await rig.records()
        expect(records).toHaveLength(5)
        await rig.importRecords()
        const imported = rig.turns().map((turn) => turn.content as string).filter((content) => content !== '')
        // The last reply is the answer to the request compared here.
        expect(sent[4]).toEqual(imported.slice(0, -1))
        expect(sent[4].filter((content) => content.startsWith('reply '))).toEqual(['reply 2', 'reply 3', 'reply 4'])
    })

    test('T17 two pages that import while the runner reads leave one pair in the save and one in the request', async () => {
        const runner = await rig.start({ round: nothing })
        answering()
        await runner.trigger()
        const held = rig.hold((url) => url.includes('/body?'))
        nextSlot()
        const second = runner.trigger()
        await held.reached()
        await Promise.all([rig.importRecords(), rig.importRecords()])
        rig.useRunnerTransport()
        held.release()
        await second
        expect(rig.turns().map((turn) => turn.content)).toEqual([...EARLIER, 'good morning', 'reply 1'])
        expect(sent[1]).toEqual([...EARLIER, 'good morning', 'reply 1', 'good morning'])
    })
})

describe('a summary made by the runner', () => {
    test('E1 the next run sends it unpaid, and a page stores it with both replies', async () => {
        const runner = await rig.start({ round: nothing })
        const requests: Array<{ summary: boolean, contents: string[] }> = []
        rig.setResponse((n: number, rest: ProviderRest) => {
            const summary = rest.formated[0].content === COMPACTION_INSTRUCTIONS
            requests.push({ summary, contents: rest.formated.slice(1).map((message) => message.content) })
            return { type: 'success', result: summary ? 'SUMMED' : `reply ${n}` }
        })
        // Over 80% of the window while the stored turns are sent in full, and nowhere else.
        rig.seams.estimate = async (messages) => (messages[0].content !== COMPACTION_INSTRUCTIONS
            && messages.some((message) => message.content === 'earlier question') ? 120_000 : 10)

        await runner.trigger()
        nextSlot()
        await runner.trigger()

        expect(requests.map((request) => request.summary)).toEqual([true, false, false])
        for (const request of requests.slice(1)) {
            expect(request.contents.filter((content) => content.includes(SUMMARY_PREFIX) && content.includes('SUMMED'))).toHaveLength(1)
            expect(request.contents).not.toContain('earlier question')
        }
        expect(await rig.records()).toHaveLength(3)

        await rig.importRecords()

        expect(getSavedConversation(CONVERSATION_ID)!.record.compaction).toMatchObject({ summary: 'SUMMED', through: 't2' })
        expect(rig.turns().map((turn) => turn.content)).toEqual([...EARLIER, 'good morning', 'reply 2', 'good morning', 'reply 3'])
        expect(await rig.records()).toHaveLength(0)
    })
})

describe('a run that goes on after an answer', () => {
    /** A run asked in slot 1, slot 2 ran while the question waited, and the question is answered. */
    async function askedThenAnother(answer: 'once' | 'deny') {
        const runner = await rig.start({ goesOn: true })
        answering((n) => n === 1)
        await rig.pause(runner)
        rig.setRound(nothing)
        nextSlot()
        await runner.trigger()
        expect(sent).toHaveLength(2)
        await rig.answer(keyOf(), answer)
        return runner
    }

    test.each(['once', 'deny'] as const)('T23 (%s) holds a reply that landed while the question waited', async (answer) => {
        const runner = await askedThenAnother(answer)
        await runner.trigger()
        expect(sent).toHaveLength(3)
        expect(sent[2].slice(0, -1)).toEqual([...EARLIER, 'good morning', 'reply 2'])
        expect(removals()).toBe(0)
    })

    test.each(['once', 'deny'] as const)('T23 (%s) with no list the answered call is not claimed, and a later pass goes on', async (answer) => {
        const runner = await askedThenAnother(answer)
        rig.setHook(async (url, _init, forward) => (isList(url) ? reply(500, {}) : forward()))
        await runner.trigger()
        expect(rig.claims()).toBe(0)
        expect(sent).toHaveLength(2)
        rig.setHook(async (_url, _init, forward) => forward())
        await runner.trigger()
        expect(rig.claims()).toBe(1)
        expect(sent).toHaveLength(3)
    })

    /** As `askedThenAnother`, but the reply that waits used `tokens`, and the conversation's cap is 1000. */
    async function askedThenSpent(answer: 'once' | 'deny', tokens: number) {
        const runner = await rig.start({ goesOn: true })
        sent = []
        rig.setResponse((n: number, rest: ProviderRest) => {
            sent.push(rest.formated.slice(1).map((message) => message.content))
            if (n === 1) {
                return null
            }
            if (n === 2) {
                rest.usageSink?.({ modelKey: 'gpt4o', reported: { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
            }
            return { type: 'success', result: `reply ${n}` }
        })
        await rig.pause(runner)
        rig.setRound(nothing)
        nextSlot()
        await runner.trigger()
        expect(sent).toHaveLength(2)
        ;(getSavedConversation(CONVERSATION_ID)!.record as Record<string, unknown>).cap = { tokens: 1000 }
        await rig.answer(keyOf(), answer)
        return runner
    }

    const landed = async () => (await rig.records()).find((record) => record.header.key === keyOf())!.header.blob.call

    test.each(['once', 'deny'] as const)('(%s) waiting usage that reaches the token cap: no request, and the call lands with the reason', async (answer) => {
        const runner = await askedThenSpent(answer, 1000)
        await runner.trigger()
        expect(sent).toHaveLength(2)
        expect(rig.claims()).toBe(1)
        expect(rig.writes()).toHaveLength(answer === 'once' ? 1 : 0)
        expect(await landed()).toMatchObject({ noReply: 'conversation-cap' })
    })

    test.each(['once', 'deny'] as const)('(%s) waiting usage one token under the cap: the run goes on', async (answer) => {
        const runner = await askedThenSpent(answer, 999)
        await runner.trigger()
        expect(sent).toHaveLength(3)
        expect(await landed()).not.toHaveProperty('noReply')
    })

    test.each(['once', 'deny'] as const)('(%s) a conversation that becomes busy while the replies are read: not claimed, and a later pass goes on', async (answer) => {
        const runner = await askedThenAnother(answer)
        const other: { run: ReturnType<typeof startUtilityRun> } = { run: null }
        rig.setHook(async (url, _init, forward) => {
            if (url.includes('/body?')) {
                other.run ??= startUtilityRun(CONVERSATION_ID)
            }
            return forward()
        })
        await runner.trigger()
        expect(other.run).not.toBeNull()
        expect(rig.claims()).toBe(0)
        expect(sent).toHaveLength(2)
        other.run!.end()
        await runner.trigger()
        expect(rig.claims()).toBe(1)
        expect(sent).toHaveLength(3)
    })

    test('an approved change whose run ends with it is not held back by a list that cannot be read', async () => {
        const runner = await rig.start()
        answering((n) => n === 1)
        await rig.pause(runner)
        await rig.answer(keyOf())
        rig.setHook(async (url, _init, forward) => (isList(url) ? reply(500, {}) : forward()))
        await runner.trigger()
        expect(rig.claims()).toBe(1)
        expect(rig.writes()).toHaveLength(1)
        expect(rig.finishes()).toBe(1)
    })

    test('T29 the note of the continuation counts when the oldest waiting reply is left out', async () => {
        const runner = await rig.start({ goesOn: true })
        answering((n) => n === 1)
        await rig.pause(runner)
        rig.setRound(nothing)
        for (let day = 0; day < 2; day++) {
            nextSlot()
            await runner.trigger()
        }
        await rig.answer(keyOf())
        // Too long only with the continuation's own message and both waiting replies.
        rig.seams.estimate = async (messages) => (messages.at(-1)!.content !== 'good morning'
            && messages.filter((message) => message.content.startsWith('reply ')).length > 1 ? 10_000_000 : 0)
        await runner.trigger()
        expect(sent).toHaveLength(4)
        expect(sent[3].slice(0, -1)).toEqual([...EARLIER, 'good morning', 'reply 3'])
        expect(removals()).toBe(0)
    })
})
