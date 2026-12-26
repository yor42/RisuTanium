// @vitest-environment node

/**
 * The limits and failures of a run that goes on after an allowed change: why it has no reply, what the day is charged, how a
 * reply that the server cannot take yet is kept, and what a Stop or a restore leaves. REAL and FAKE as in nodeRunnerContinue.
 */
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolLoopState } from '../../../request/toolLoop'
import type { requestDataResponse } from '../../../request/request'
import type { UsageSinkEntry } from '../../../../usage/usageCapture'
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
vi.mock('../../../../alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../alert')>()), alertToast: vi.fn() }))

import { DBState } from '../../../../stores.svelte'
import { resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { folderCoversUsed, seedFolderCovers } from '../../../mcp/folder/folderTier'
import { appendUserTurn } from '../../conversations/conversationStore'
import { abortScheduledRuns } from '../scheduleClaimRegistry'
import { unattendedLoopFor } from '../unattendedRun'
import { CONVERSATION_ID, NOW, streamOf } from './scheduledRunHarness'
import { createPauseRig, reply, write, type ProviderRest } from './nodeRunnerPauseRig'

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
    resetRestoreInProgressForTests()
}, 60_000)

type Header = {
    needs?: string[]
    bodyBytes: number
    blob: { call: { outcome: string, noReply?: string }, readRule: { usage: { input: number, output: number } | null } }
}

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
const onlyRecord = async (): Promise<Header> => {
    const records = await rig.records()
    expect(records).toHaveLength(1)
    return records[0].header as unknown as Header
}
const ok = (result: string): requestDataResponse => ({ type: 'success', result })
const serverError = (): requestDataResponse => ({ type: 'fail', result: 'x', failByServerError: true })
const sink = (rest: ProviderRest, input: number, output: number): void => {
    rest.usageSink?.({ modelKey: 'gpt4o', reported: { input, output, cacheRead: 0, cacheWrite: 0 }, estimated: null } satisfies UsageSinkEntry)
}
const day = () => rig.harness.file().day as { runs: number, tokens: number }
const putDay = (value: unknown): void => { rig.harness.put({ ...rig.harness.file(), day: value }) }

/** The record of a change that ran with no reply for `noReply`, imported as one step with no text. */
async function expectNoReply(noReply: string): Promise<void> {
    expect(await rig.listed()).toEqual([])
    const header = await onlyRecord()
    expect(header.blob.call).toMatchObject({ outcome: 'ran', noReply })
    expect(header.needs).toContain('paused-run')
    expect(header.bodyBytes).toBe(0)
    await rig.importRecords()
    expect(rig.turns().at(-1)).toMatchObject({ role: 'assistant', content: '', steps: [{ name: 'folder_write', noReply }] })
}

describe('T16: a run that goes on and has no reply says why', () => {
    type Row = [label: string, noReply: string, requests: number, respond: (request: number, rest: ProviderRest) => requestDataResponse | null]
    const later = (make: (rest: ProviderRest) => requestDataResponse) => (request: number, rest: ProviderRest) => (request === 1 ? null : make(rest))
    test.each<Row>([
        ['the provider fails three times', 'provider-error', 4, later(serverError)],
        ['the request throws three times', 'request-failed', 4, later(() => { throw new TypeError('down') })],
        ['the provider breaks off a reply with a server error, its text dropped', 'provider-error', 4, later(() => ({ type: 'fail', result: 'x', failByServerError: true, keptText: 'HALF-REPLY' }))],
        ['the stream breaks off after some text', 'request-failed', 2, later(() => streamOf(['HALF-REPLY'], new Error('cut')))],
        ['the tool rounds are used up', 'rounds', 2, later((rest) => { rest.toolLoop.capped = true; return { type: 'fail', result: 'x' } })],
        ['the tool calls keep failing', 'tool-errors', 2, later((rest) => { rest.toolLoop.capped = true; rest.toolLoop.errorCapped = true; return { type: 'fail', result: 'x' } })],
        ['the reply is empty', 'empty-reply', 2, later(() => ok(' '))],
        ['the day is used up during the run', 'cap-tokens', 2, later((rest) => { sink(rest, 1_000_000_000, 0); return serverError() })],
    ])('%s', async (_label, noReply, requests, respond) => {
        await rig.start({ goesOn: true, round: thenNext() })
        await approved()
        rig.setResponse(respond)

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(requests)
        expect(JSON.stringify(await rig.records())).not.toContain('HALF-REPLY')
        await expectNoReply(noReply)
    })

    test.each<[label: string, noReply: string, arrange: () => void]>([
        ['the day is used up before the request', 'cap-tokens', () => { putDay({ ...day(), tokens: 1_000_000_000 }) }],
        ['the day cannot be read', 'interrupted', () => { putDay('broken') }],
        ['the conversation is full', 'conversation-full', () => {
            ;(DBState.db as unknown as { utilityHistoryLimits: unknown }).utilityHistoryLimits = { conversationBytes: 64 * 1024 }
            appendUserTurn(CONVERSATION_ID, { id: 'big', role: 'user', content: 'x'.repeat(70 * 1024), at: NOW - 1000 }, null)
        }],
        ['the tool loop cannot be built', 'request-failed', () => { rig.loopFor = async (run) => (run.earlier === undefined ? unattendedLoopFor(run) : Promise.reject(new Error('no loop'))) }],
    ])('%s: no request', async (_label, noReply, arrange) => {
        await rig.start({ goesOn: true, round: thenNext() })
        await approved()
        arrange()

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(1)
        expect(rig.writes()).toHaveLength(1)
        await expectNoReply(noReply)
    })
})

describe('T16: a run that is stopped', () => {
    /** Clears the schedule data on the server, as a restore does. */
    async function restoreOnServer(): Promise<void> {
        const { rev } = JSON.parse(await readFile(join(rig.server.saveDir, '__schedule-state.json'), 'utf8')) as { rev: number }
        const body = { kind: 'restore-clear', ifRev: rev, writeId: randomUUID().replaceAll('-', ''), doc: {} }
        expect((await rig.viewer('PUT', '/api/schedule/state', body)).status).toBe(200)
    }

    test('a Stop during the request: no text, and the record says stopped', async () => {
        await rig.start({ goesOn: true, round: thenNext(async () => { abortScheduledRuns('cancelled') }) })
        await approved()

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(2)
        await expectNoReply('stopped')
    })

    test('a Stop while the server is told: no request', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        await approved()
        rig.setHook(async (url, _init, forward) => {
            if (url.endsWith('/continue')) {
                abortScheduledRuns('cancelled')
            }
            return forward()
        })

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(1)
        await expectNoReply('stopped')
    })

    test('the switch turned off while the change is made: the change is recorded, the server is not told and no request is sent', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        await approved()
        const held = rig.folder.holdWire('folder_write')

        const run = rig.runner!.trigger()
        await vi.waitFor(() => { expect(rig.writes()).toHaveLength(1) })
        rig.harness.put({ ...rig.harness.file(), runs: { on: false } })
        held.release()
        await run

        expect(rig.posts('continue')).toBe(0)
        expect(rig.providerRequests()).toBe(1)
        expect((await onlyRecord()).blob.call).toMatchObject({ outcome: 'ran', noReply: 'stopped' })
    })

    test('a restore during the request: nothing more is sent and the day is not charged', async () => {
        const charges: boolean[] = []
        await rig.start({ goesOn: true, round: thenNext(async () => { await restoreOnServer(); abortScheduledRuns('restore') }) })
        await approved()
        rig.setPauses((pauses) => ({ ...pauses, chargeDay: (ticket, tokens, last, now) => { charges.push(last); return pauses.chargeDay(ticket, tokens, last, now) } }))

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(2)
        expect(rig.finishes()).toBe(0)
        expect(await rig.records()).toEqual([])
        expect(charges).toEqual([false])
    })
})

describe('T17: the limits go on from the first part', () => {
    test('the stored rounds and covers are the loop\'s at the question, and the continuation starts from the stored ones', async () => {
        const seen: number[] = []
        await rig.start({
            goesOn: true,
            round: async (loop) => {
                if (rig.providerRequests() === 1) {
                    loop.rounds = 2
                    seedFolderCovers(loop, 3)
                    await write(loop)
                    return
                }
                seen.push(loop.rounds, folderCoversUsed(loop))
            },
        })
        const key = await rig.pause()
        expect((await rig.full(key)).pause.run).toMatchObject({ rounds: 2, covers: 3 })
        await rig.editEntry(key, (entry) => {
            const pause = entry.pause as { run: { rounds: number, covers: number } }
            pause.run.rounds = 7
            pause.run.covers = 4
        })
        await rig.answer(key)

        await rig.runner!.trigger()

        expect(seen).toEqual([7, 4])
    })

    test('the day holds the tokens of both parts once, the run is counted once and the record carries the total usage', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        rig.setResponse((request, rest) => {
            if (request === 1) {
                sink(rest, 10, 5)
                return null
            }
            sink(rest, 100, 50)
            return ok('done')
        })
        await approved()
        expect(day()).toMatchObject({ runs: 1, tokens: 15 })

        await rig.runner!.trigger()

        expect(day()).toMatchObject({ runs: 1, tokens: 165 })
        expect((await onlyRecord()).blob.readRule.usage).toMatchObject({ input: 110, output: 55 })
    })

    test('a failed attempt is counted once, with the attempt that succeeded', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        rig.setResponse((request, rest) => {
            if (request === 1) {
                return null
            }
            sink(rest, request === 2 ? 100 : 20, 0)
            return request === 2 ? serverError() : ok('done')
        })
        await approved()
        const before = day().tokens

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(3)
        expect(day().tokens - before).toBe(120)
        expect((await onlyRecord()).blob.readRule.usage).toMatchObject({ input: 120 })
    })
})

describe('T18: a reply the server cannot take yet is kept', () => {
    const full: Parameters<typeof rig.setHook>[0] = async (url, _init, forward) => (url.endsWith('/finish') ? reply(409, { code: 'schedule-outbox-full' }) : forward())

    test('a full outbox keeps the record with its body over passes, and it lands once there is room', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        const key = await approved()
        rig.setHook(full)

        await rig.runner!.trigger()

        expect(await rig.records()).toEqual([])
        expect(await rig.listed()).toEqual([key])
        rig.setHook(async (_url, _init, forward) => forward())
        await rig.runner!.trigger()

        const header = await onlyRecord()
        expect(header.bodyBytes).toBe('Good morning!'.length)
        expect(header.blob.call.noReply).toBeUndefined()
        expect(rig.providerRequests()).toBe(2)
        await rig.importRecords()
        expect(rig.turns().at(-1)).toMatchObject({ content: 'Good morning!' })
    })

    test('a reply the server will not take lands without it, with the reason', async () => {
        await rig.start({ goesOn: true, round: thenNext() })
        await approved()
        rig.setHook(async (url, init, forward) => (url.endsWith('/finish') && String(init.body).includes('body64')
            ? reply(413, { code: 'schedule-outbox-too-large' })
            : forward()))

        await rig.runner!.trigger()

        await expectNoReply('not-delivered')
    })
})

describe('the last charge of the day never holds back a complete reply', () => {
    test('the reply is on the server when the day is charged, whatever the charge answers', async () => {
        /** The records on the server at each last charge. */
        const atCharge: number[] = []
        await rig.start({ goesOn: true, round: thenNext() })
        await approved()
        rig.setPauses((pauses) => ({
            ...pauses,
            chargeDay: async (ticket, tokens, last, now) => {
                if (!last) {
                    return pauses.chargeDay(ticket, tokens, last, now)
                }
                atCharge.push((await rig.records()).length)
                return { ok: false, reason: 'failed' }
            },
        }))

        await rig.runner!.trigger()

        expect(atCharge).toEqual([1])
        expect((await onlyRecord()).bodyBytes).toBe('Good morning!'.length)
    })
})
