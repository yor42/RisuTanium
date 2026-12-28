// @vitest-environment node

/**
 * The runner's resume of a waiting call. REAL: the runner, the claim port, the tool loop of a scheduled run, the gate, the
 * grants store, the approval log, the folder client and journal, the entry and header builders, the runner's transport, the
 * page intake and a real `server.cjs`. FAKE: the model (the request seam plays the provider's tool round), the folder behind
 * the wire, the assistant folder's resolution, the clock and the sleeps, and, per test, single answers or held requests on the
 * way to the server.
 */
import { spawn as realSpawn, spawnSync as realSpawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import * as nodeFs from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { fileURLToPath, URL as NodeUrl } from 'node:url'
import type { ToolLoopState } from '../../../request/toolLoop'
import { rig as runRig } from './scheduledRunRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null, runner: false }))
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
vi.mock('../runnerPage', async (importOriginal) => ({ ...(await importOriginal<typeof import('../runnerPage')>()), isRunnerPage: () => h.runner }))
// Whether this page is a Node server's is read at each call; the folder wire of this rig is the desktop's.
vi.mock('../../../mcp/nodePrograms', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../mcp/nodePrograms')>()), isNodeProgramsPage: () => h.runner }))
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
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { addFolderTierGrant } from '../../../mcp/toolGrants'
import { folderRootKey, replyUndoState } from '../../../mcp/folder/folderUndo'
import { FOLDER_UNDO_INDEX_KEY } from '../../../mcp/folder/folderUndoPlan'
import { TOOL_AUDIT_KEY } from '../../../mcp/toolAudit'
import { FolderClient } from '../../../mcp/folderclient'
import { startUtilityRun } from '../../utilityRuns.svelte'
import { getSavedConversation } from '../../conversations/conversationStore'
import { createNodeIntakeHost, nodeIntakeSeams } from '../nodeIntakeHost'
import { createScheduleIntake } from '../scheduleIntake'
import { startRunnerPoll } from '../nodeRunnerPoll'
import { requestRunnerReload, runnerTicketReleased, setRunnerTicketProbe } from '../runnerPage'
import { abortScheduledRuns } from '../scheduleClaimRegistry'
import { setSchedulePaused } from '../scheduleStore'
import { readSchedules } from '../scheduleList'
import { scheduledReplyRun } from '../scheduleToolReport'
import { schedRunId } from '../schedTools'
import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { setNodeCapsLimit, setNodeCapsSourceForTests } from '../../../../storage/nodeStorage'
import { setNodeFolderRequestLimit, setNodeFolderSourceForTests } from '../../../mcp/folder/folderBackendNode'
import { unattendedLoopFor } from '../unattendedRun'
import { CONVERSATION_ID, ITEM_ID, NOW, SLOT, SLOT_AT } from './scheduledRunHarness'
import {
    ASSISTANT, MARK, createPauseRig, isClaim, isFinish, keyOf, pass, reply, write, type Hook,
} from './nodeRunnerPauseRig'
import { setNodeProgramsSourceForTests } from '../../../mcp/nodePrograms'
import { addStdio, pickOf } from './runServicesRig'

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
    vi.useRealTimers()
    await rig.afterEach()
    resetRestoreInProgressForTests()
}, 60_000)

const OTHER_ASSISTANT = '99999999-2222-4333-8444-555555555555'
/** The approved call: stored, then answered `once`. */
async function approved(): Promise<string> {
    const key = await rig.pause()
    await rig.answer(key)
    return key
}
const onlyRecord = async () => {
    const records = await rig.records()
    expect(records).toHaveLength(1)
    return records[0].header
}
const callOf = async () => (await onlyRecord()).blob.call
const readKey = (url: string, init: RequestInit, key: string) => url.endsWith(`/api/schedule/pauses/${key}`) && (init.method ?? 'GET') === 'GET'

/** Imports the landing records into the page's conversation with the real intake, as the attended page does. */
async function importRecords(): Promise<void> {
    setNodeRunnerTransportForTests({ fetch: (url, init) => fetch(`${rig.server.baseUrl}${url}`, { ...init, signal: undefined }), authHeader: () => rig.server.authHeader() })
    let marks = 0
    let committed = 0
    const commit = {
        getMarkCount: () => marks, getCommittedMarkCount: () => committed, afterNextCommit: () => { },
        requestSaveNow: () => { marks += 1; committed = marks }, isStopped: () => false, onStopped: () => () => { },
        setTimer: (callback: () => void) => setTimeout(callback, 0) as unknown as number, clearTimer: (handle: number) => clearTimeout(handle), now: () => Date.now(),
    }
    const intake = createScheduleIntake({
        ...nodeIntakeSeams(), host: createNodeIntakeHost(),
        commitDeps: () => commit,
        stamp: () => ({ known: true, stamp: 'stamp-1' }),
        proveDead: async (judge) => ({ current: true, value: judge() }),
        emit: () => { },
    })
    await intake.start('visible')
}
const turns = () => getSavedConversation(CONVERSATION_ID)!.turns

describe('R1: an approved call runs once and lands', () => {
    test('one write, no further model request, a record with the path and none of the content, the pair imported and Undo offered', async () => {
        await rig.start()
        const key = await approved()
        const sent = rig.providerRequests()
        const slots = rig.runSlots()

        await rig.harness.seams.port.snapshot([])
        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(1)
        expect(rig.fileText('a.txt')).toBe(`${MARK}\n`)
        expect(rig.providerRequests()).toBe(sent)
        expect(rig.claims()).toBe(1)
        expect(rig.runSlots()).toBe(slots + 1)
        expect(await rig.listed()).toEqual([])
        const header = await onlyRecord()
        expect(header.key).toBe(key)
        expect(header.needs).toEqual(['tool-outcomes', 'paused-call'])
        expect(header.blob.tools).toMatchObject({ ran: 1 })
        expect(header.blob.call).toEqual({ name: 'folder_write', summary: 'a.txt', outcome: 'ran' })
        expect(JSON.stringify(header)).not.toContain(MARK)
        expect((await rig.decisions()).filter((dec) => dec === 'once')).toHaveLength(1)

        await importRecords()

        const imported = turns()
        const answer = imported.at(-1)!
        expect(answer).toMatchObject({ role: 'assistant', content: '', steps: [{ name: 'folder_write', summary: 'a.txt', outcome: 'ran' }] })
        expect(JSON.stringify(imported)).not.toContain(MARK)
        const run = schedRunId(ITEM_ID, SLOT, SLOT_AT)
        expect(scheduledReplyRun(imported, answer.id)).toBe(run)
        expect(await replyUndoState('ws1', folders.canon, run)).toBe('available')
    })

    test('a waiting call that nobody answered is left alone and no run slot is taken', async () => {
        await rig.start()
        await rig.pause()
        const slots = rig.runSlots()

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(0)
        expect(rig.runSlots()).toBe(slots)
        expect(await rig.records()).toEqual([])
        expect(await rig.listed()).toHaveLength(1)
    })

    test('a full outbox leaves an approved entry untouched, and it runs once there is room', async () => {
        await rig.start()
        await approved()
        rig.outboxFull = true

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(0)
        expect(rig.writes()).toEqual([])
        rig.outboxFull = false
        await rig.runner!.trigger()
        expect(rig.writes()).toHaveLength(1)
    })

    test('a busy conversation leaves an approved entry untouched', async () => {
        await rig.start()
        await approved()
        const busy = startUtilityRun(CONVERSATION_ID)!

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(0)
        expect(await rig.records()).toEqual([])
        busy.end()
    })

    test('a saving page that is parked leaves an approved entry untouched', async () => {
        await rig.start()
        await approved()
        runRig.parked = true

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(0)
        expect(await rig.records()).toEqual([])
    })

    test('with the global switch off nothing is claimed', async () => {
        await rig.start()
        await approved()
        rig.harness.put({ ...rig.harness.file(), runs: { on: false } })

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(0)
        expect(await rig.records()).toEqual([])
    })
})

describe('R2: the recorded call and nothing else', () => {
    test('a file that changed since the pause: refused mismatch and no write', async () => {
        await rig.start()
        await approved()
        rig.folder.fake.file('a.txt', 'newer\n')

        await rig.runner!.trigger()

        expect(rig.writes()).toEqual([])
        expect(rig.fileText('a.txt')).toBe('newer\n')
        expect(await callOf()).toMatchObject({ outcome: 'refused', reason: 'mismatch' })
    })

    test('a conversation that now belongs to another assistant: refused and no write', async () => {
        await rig.start({ round: async (loop) => { await write(loop, { path: 'new.txt', text: `${MARK}\n` }) } })
        await approved()
        ;(DBState.db.utilityAssistants as unknown[]).push({ v: 1, id: OTHER_ASSISTANT, presetId: 'p1', name: 'Other' })
        ;(getSavedConversation(CONVERSATION_ID)!.record as { assistantId?: string }).assistantId = OTHER_ASSISTANT

        await rig.runner!.trigger()

        expect(rig.writes()).toEqual([])
        expect(await callOf()).toMatchObject({ outcome: 'refused', reason: 'schedule' })
    })

    test('an Undo that was offered and cannot be now: refused mismatch and no write', async () => {
        await rig.start()
        await approved()
        rig.folder.store.files.set(FOLDER_UNDO_INDEX_KEY, new TextEncoder().encode('not an index'))

        await rig.runner!.trigger()

        expect(rig.writes()).toEqual([])
        expect(await callOf()).toMatchObject({ outcome: 'refused', reason: 'mismatch' })
    })
})

describe('R3: a revoke between the claim and the ask', () => {
    test('a grants write after the claim: refused revoked and no write', async () => {
        await rig.start()
        await approved()
        rig.setHook(async (url, _init, forward) => {
            const response = await forward()
            if (isClaim(url)) {
                await rig.writeGrants()
            }
            return response
        })

        await rig.runner!.trigger()

        expect(rig.writes()).toEqual([])
        expect(await callOf()).toMatchObject({ outcome: 'refused', reason: 'revoked' })
        expect(await rig.listed()).toEqual([])
    })
})

describe('R4: a claim that is not confirmed', () => {
    test.each<[string, () => Promise<Response>]>([
        ['refused', async () => reply(409, { code: 'pause-state' })],
        ['a 500', async () => reply(500, { error: 'x' })],
        ['no answer', async () => { throw new Error('timed out') }],
    ])('a claim answered with %s: nothing runs, no run slot is taken and a later entry is claimed in the same pass', async (_name, answer) => {
        await rig.start()
        await rig.addItem('r2')
        await rig.runner!.trigger()
        const first = keyOf()
        const second = keyOf('r2')
        await rig.answer(first)
        await rig.answer(second)
        const slots = rig.runSlots()
        rig.setHook(async (url, _init, forward) => (url.includes(first) && isClaim(url) ? answer() : forward()))

        await rig.runner!.trigger()

        expect(rig.claims()).toBe(2)
        expect(rig.writes()).toHaveLength(1)
        expect(rig.runSlots()).toBe(slots + 1)
        expect((await rig.records()).map((record) => record.header.key)).toEqual([second])
        expect(await rig.listed()).toEqual([first])
    })

    test('a claim answered with a failure writes nothing', async () => {
        await rig.start()
        await approved()
        rig.setHook(async (url, _init, forward) => (isClaim(url) ? reply(500, { error: 'x' }) : forward()))
        const slots = rig.runSlots()

        await rig.runner!.trigger()

        expect(rig.writes()).toEqual([])
        expect(rig.runSlots()).toBe(slots)
        expect(await rig.records()).toEqual([])
    })

    test('a claim this runner does not know ends as error interrupted and never runs', async () => {
        await rig.start()
        await approved()
        rig.setHook(async (url, init, forward) => {
            const response = await forward()
            if (isClaim(url)) {
                throw new Error('lost')
            }
            return response
        })
        await rig.runner!.trigger()
        rig.setHook(pass)

        await rig.newRunner().trigger()

        expect(rig.writes()).toEqual([])
        expect(await callOf()).toEqual({ name: 'folder_write', summary: 'a.txt', outcome: 'error', reason: 'interrupted' })
        expect(await rig.listed()).toEqual([])
    })
})

describe('R5: a deny and a deadline', () => {
    const gateCalls = (): { count: () => number } => {
        let calls = 0
        rig.loopFor = async (run) => {
            calls += 1
            return unattendedLoopFor(run)
        }
        return { count: () => calls }
    }

    test('a saved deny, with a permission added later, never reaches the gate', async () => {
        await rig.start()
        const key = await rig.pause()
        await rig.answer(key, 'deny')
        expect(await addFolderTierGrant('ws1', await folderRootKey(folders.canon))).toBe(true)
        const gate = gateCalls()
        const slots = rig.runSlots()

        await rig.runner!.trigger()

        expect(gate.count()).toBe(0)
        expect(rig.writes()).toEqual([])
        expect(rig.claims()).toBe(0)
        expect(rig.runSlots()).toBe(slots)
        const header = await onlyRecord()
        expect(header.blob.call).toEqual({ name: 'folder_write', summary: 'a.txt', outcome: 'denied', reason: 'user' })
        expect(JSON.stringify(header)).not.toContain(MARK)
        await importRecords()
        expect(turns().at(-1)).toMatchObject({ steps: [{ summary: 'a.txt', outcome: 'denied', reason: 'user' }] })
        expect(JSON.stringify(turns())).not.toContain(MARK)
    })

    test('approved in time but past the deadline: denied expired, no claim, no gate call', async () => {
        await rig.start()
        const key = await approved()
        await rig.expire(key)
        const gate = gateCalls()

        await rig.runner!.trigger()

        expect(gate.count()).toBe(0)
        expect(rig.claims()).toBe(0)
        expect(rig.writes()).toEqual([])
        const header = await onlyRecord()
        expect(header.blob.call).toEqual({ name: 'folder_write', summary: 'a.txt', outcome: 'denied', reason: 'expired' })
        expect(JSON.stringify(header)).not.toContain(MARK)
        await importRecords()
        expect(JSON.stringify(turns())).not.toContain(MARK)
    })

    test('an unanswered call past its deadline lands as denied expired', async () => {
        await rig.start()
        await rig.expire(await rig.pause())

        await rig.runner!.trigger()

        expect(await callOf()).toMatchObject({ outcome: 'denied', reason: 'expired' })
    })
})

describe('R9 and R12: no saved permission applies to a resume', () => {
    test('a permission added after the pause is not consulted and not counted down', async () => {
        await rig.start()
        await approved()
        expect(await addFolderTierGrant('ws1', await folderRootKey(folders.canon))).toBe(true)

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(1)
        const decisions = await rig.decisions()
        expect(decisions).toContain('once')
        expect(decisions).not.toContain('covered')
    })

    test('a permission covers the file and the file changed since the pause: nothing is written and the newer content stays', async () => {
        await rig.start()
        await approved()
        expect(await addFolderTierGrant('ws1', await folderRootKey(folders.canon))).toBe(true)
        rig.folder.fake.file('a.txt', 'newer\n')

        await rig.runner!.trigger()

        expect(rig.writes()).toEqual([])
        expect(rig.fileText('a.txt')).toBe('newer\n')
    })
})

describe('R10 and R13: a schedule that changed', () => {
    const item = () => (DBState.db.utilitySchedules as unknown as Array<Record<string, unknown>>)[0]

    async function refusedAsSchedule(): Promise<void> {
        await rig.runner!.trigger()
        expect(rig.writes()).toEqual([])
        expect(rig.claims()).toBe(0)
        expect(await callOf()).toEqual({ name: 'folder_write', summary: 'a.txt', outcome: 'refused', reason: 'schedule' })
        expect(await rig.listed()).toEqual([])
    }

    test('saved again with the same content, so only the arm time differs', async () => {
        await rig.start()
        await approved()
        await rig.arm(ITEM_ID, NOW - 1000)
        await refusedAsSchedule()
        await importRecords()
        expect(turns().at(-1)).toMatchObject({ steps: [{ outcome: 'refused', reason: 'schedule' }] })
    })

    test('changed and armed again at the same time, so only the hash differs', async () => {
        await rig.start()
        await approved()
        item().text = 'other words'
        await rig.arm(ITEM_ID, NOW - 3 * 3_600_000)
        await refusedAsSchedule()
    })

    test('paused with its time of change left as it was', async () => {
        await rig.start()
        await approved()
        item().paused = true
        await refusedAsSchedule()
    })

    test('disarmed', async () => {
        await rig.start()
        await approved()
        rig.harness.put({ ...rig.harness.file(), arms: {} })
        await refusedAsSchedule()
    })

    test('deleted', async () => {
        await rig.start()
        await approved()
        DBState.db.utilitySchedules = [] as unknown as typeof DBState.db.utilitySchedules
        await refusedAsSchedule()
    })

    test('files turned off on the arm', async () => {
        await rig.start()
        await approved()
        await rig.arm(ITEM_ID, NOW - 3 * 3_600_000, { tools: true, files: false })
        await refusedAsSchedule()
    })

    test('tools turned off on the arm', async () => {
        await rig.start()
        await approved()
        await rig.arm(ITEM_ID, NOW - 3 * 3_600_000, { tools: false, files: false })
        await refusedAsSchedule()
    })

    test('a list this page cannot read is later, not refused', async () => {
        await rig.start()
        await approved()
        const list = DBState.db.utilitySchedules
        DBState.db.utilitySchedules = { broken: true } as unknown as typeof list

        await rig.runner!.trigger()

        expect(await rig.records()).toEqual([])
        expect(rig.claims()).toBe(0)
        DBState.db.utilitySchedules = [{ id: ITEM_ID }] as unknown as typeof list
        await rig.runner!.trigger()
        expect(await rig.records()).toEqual([])
    })

    test('a runner whose stamp differs from the recorded one: refused and the record carries the current stamp', async () => {
        await rig.start()
        await approved()
        rig.stamp = 'stamp-2'

        await rig.runner!.trigger()

        const header = await onlyRecord()
        expect(header.blob.call).toMatchObject({ outcome: 'refused', reason: 'schedule' })
        expect(header.blob.stamp).toBe('stamp-2')
        expect(rig.writes()).toEqual([])
    })

    test('paused and resumed between two passes: the call never runs', async () => {
        await rig.start()
        await approved()
        const view = () => (readSchedules(DBState.db.utilitySchedules) as { items: Parameters<typeof setSchedulePaused>[0][] }).items[0]
        expect(setSchedulePaused(view(), true).ok).toBe(true)
        expect(setSchedulePaused(view(), false).ok).toBe(true)
        await refusedAsSchedule()
    })
})

describe('R11: a server without the capability', () => {
    test('a pause item runs as deny and no pause request is sent', async () => {
        await rig.start()
        rig.setHook(async (url, _init, forward) => (url.endsWith('/api/caps') ? reply(200, { scheduleOutbox: 1 }) : forward()))

        await rig.runner!.trigger()

        expect(rig.requests.filter((sent) => sent.url.includes('/api/schedule/pauses'))).toEqual([])
        expect(rig.harness.ledger()).toMatchObject({ state: 'done' })
        const sent = await rig.records()
        expect(sent.map((record) => record.header.kind)).toEqual(['reply'])
        expect(sent[0].header.blob.tools).toMatchObject({ exceptions: [{ tool: 'folder_write', reason: 'no-row', n: 1 }] })
        expect(rig.writes()).toEqual([])
    })
})

describe('R14: a claim whose answer was lost', () => {
    test('the next pass claims again with the same id and writes once', async () => {
        await rig.start()
        await approved()
        const ids: unknown[] = []
        let lost = true
        rig.setHook(async (url, init, forward) => {
            if (!isClaim(url)) {
                return forward()
            }
            ids.push(JSON.parse(init.body as string).claim)
            const response = await forward()
            if (lost) {
                lost = false
                throw new Error('lost')
            }
            return response
        })

        await rig.runner!.trigger()
        expect(rig.writes()).toEqual([])
        expect(await rig.records()).toEqual([])
        await rig.runner!.trigger()

        expect(ids).toHaveLength(2)
        expect(ids[1]).toBe(ids[0])
        expect(rig.writes()).toHaveLength(1)
        expect(await callOf()).toMatchObject({ outcome: 'ran' })
    })
})

describe('R15: exits before and after the claim', () => {
    /** Does `after` as soon as the claim has been answered. */
    function afterClaim(change: () => Promise<void> | void): void {
        rig.setHook(async (url, _init, forward) => {
            const response = await forward()
            if (isClaim(url)) {
                await change()
            }
            return response
        })
    }

    async function endedOnce(outcome: string, reason: string): Promise<void> {
        await rig.runner!.trigger()
        expect(rig.writes()).toEqual([])
        const header = await onlyRecord()
        expect(header.blob.call).toMatchObject({ outcome, reason })
        expect(header.blob).not.toHaveProperty('tools')
        expect(await rig.listed()).toEqual([])
        await rig.runner!.trigger()
        expect(rig.claims()).toBe(1)
    }

    test('the schedule is disarmed after the claim: refused schedule', async () => {
        await rig.start()
        await approved()
        afterClaim(() => { rig.harness.put({ ...rig.harness.file(), arms: {} }) })
        await endedOnce('refused', 'schedule')
    })

    test('the folder cannot be had: refused unavailable and no added row', async () => {
        await rig.start()
        await approved()
        afterClaim(() => { folders.missing = true })
        await endedOnce('refused', 'unavailable')
    })

    test('the loop has no tool of the recorded name: refused unavailable', async () => {
        await rig.start()
        await approved()
        rig.loopFor = async (run) => {
            const loop = await unattendedLoopFor(run)
            return loop === null ? null : { ...loop, tools: loop.tools?.filter((tool) => tool.name !== 'folder_write') }
        }
        await endedOnce('refused', 'unavailable')
    })

    test('the loop cannot be built: refused unavailable', async () => {
        await rig.start()
        await approved()
        rig.loopFor = async () => { throw new Error('cannot build') }
        await endedOnce('refused', 'unavailable')
    })

    test('the folder is turned off after the claim, so no tool comes: refused revoked', async () => {
        await rig.start()
        await approved()
        afterClaim(async () => {
            folders.missing = true
            expect((await rig.viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on: false })).status).toBe(200)
        })
        await endedOnce('refused', 'revoked')
        expect((await rig.viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on: true })).status).toBe(200)
    })

    test('the gate answers workspace-off after the folder was turned off: refused revoked', async () => {
        await rig.start()
        await approved()
        rig.loopFor = async (run) => {
            const loop = await unattendedLoopFor(run)
            delete loop!.state.folder
            return loop
        }
        afterClaim(async () => {
            expect((await rig.viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on: false })).status).toBe(200)
        })
        await endedOnce('refused', 'revoked')
        expect((await rig.viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on: true })).status).toBe(200)
    })

    test('the approval log cannot be written: refused log-unwritable', async () => {
        await rig.start()
        await approved()
        const store = rig.folder.store
        const writeStore = store.write.bind(store)
        afterClaim(() => {
            store.write = async (key, bytes, condition) => {
                if (key === TOOL_AUDIT_KEY) {
                    throw new Error('the log cannot be written')
                }
                return writeStore(key, bytes, condition)
            }
        })
        await endedOnce('refused', 'log-unwritable')
    })
})

describe('R16: a run cut off, and the hold', () => {
    const poll = (): (() => void) => startRunnerPoll({
        held: rig.held, abort: abortScheduledRuns, intervalMs: 10, read: async () => ({ kind: 'doc', doc: rig.harness.file(), rev: 1 }),
    })
    const switchOff = () => { rig.harness.put({ ...rig.harness.file(), runs: { on: false } }) }
    const settled = () => new Promise<void>((resolve) => { setTimeout(resolve, 80) })

    test('a switch-off while the write is on its way: the call may have run, and one write was sent', async () => {
        await rig.start()
        await approved()
        const held = rig.folder.holdWire('folder_write')
        const stop = poll()

        const run = rig.runner!.trigger()
        await vi.waitFor(() => { expect(rig.writes()).toHaveLength(1) })
        switchOff()
        await settled()
        held.release()
        await run
        stop()

        expect(await callOf()).toMatchObject({ outcome: 'error', reason: 'interrupted' })
        expect(rig.writes()).toHaveLength(1)
    })

    /** Clears the schedule data on the server, as a restore does. */
    async function restoreOnServer(): Promise<void> {
        const { rev } = JSON.parse(await readFile(join(rig.server.saveDir, '__schedule-state.json'), 'utf8')) as { rev: number }
        const body = { kind: 'restore-clear', ifRev: rev, writeId: randomUUID().replaceAll('-', ''), doc: {} }
        expect((await rig.viewer('PUT', '/api/schedule/state', body)).status).toBe(200)
    }
    const afterClaim = (then: () => void | Promise<void>, otherwise: Hook = pass): Hook => async (url, init, forward) => {
        const answer = await otherwise(url, init, forward)
        if (isClaim(url)) {
            await then()
        }
        return answer
    }
    const listedClasses = async (): Promise<string[]> =>
        ((await (await rig.viewer('GET', '/api/schedule/pauses')).json()) as { items: { class: string }[] }).items.map((item) => item.class)

    test('a restore on the server before the dispatch: no write, no record, the entry dropped and never claimed again', async () => {
        await rig.start()
        await approved()
        rig.setHook(afterClaim(restoreOnServer))
        const before = rig.harness.clock.now

        await rig.runner!.trigger()

        // The record the server refused as stale is dropped, so nothing waits for it.
        expect(rig.harness.clock.now - before).toBeLessThan(5_000)
        expect(rig.finishes()).toBe(1)
        expect(rig.writes()).toEqual([])
        expect(await rig.records()).toEqual([])
        expect(await listedClasses()).toEqual(['dropped'])

        await rig.runner!.trigger()

        expect(rig.finishes()).toBe(1)
        expect(rig.claims()).toBe(1)
        expect(rig.writes()).toEqual([])
        expect(rig.held()).toEqual([])
    })

    test('a restore that stops the run while the finish gets no answer: the delivery ends at once', async () => {
        await rig.start()
        await approved()
        const unanswered: Hook = async (url, _init, forward) => (isFinish(url) ? reply(500, { error: 'x' }) : forward())
        rig.setHook(afterClaim(async () => {
            await restoreOnServer()
            abortScheduledRuns('restore')
        }, unanswered))
        const before = rig.harness.clock.now

        await rig.runner!.trigger()

        expect(rig.harness.clock.now - before).toBeLessThan(5_000)
        expect(rig.writes()).toEqual([])
        expect(await rig.records()).toEqual([])
        expect(await listedClasses()).toEqual(['dropped'])
    })

    test('a stop between the claim and the try: stopped, no loop and no write', async () => {
        await rig.start()
        await approved()
        let loops = 0
        rig.loopFor = async (run) => {
            loops += 1
            return unattendedLoopFor(run)
        }
        rig.setHook(afterClaim(() => abortScheduledRuns('cancelled')))

        await rig.runner!.trigger()

        expect(loops).toBe(0)
        expect(rig.writes()).toEqual([])
        expect(await callOf()).toMatchObject({ outcome: 'stopped' })
    })

    test('a switch-off before the dispatch: stopped and no write', async () => {
        await rig.start()
        await approved()
        const held = rig.hold(isClaim)
        const stop = poll()

        const run = rig.runner!.trigger()
        await held.reached()
        switchOff()
        await settled()
        held.release()
        await run
        stop()

        expect(await callOf()).toEqual({ name: 'folder_write', summary: 'a.txt', outcome: 'stopped' })
        expect(rig.writes()).toEqual([])
    })

    test('the minutes limit before the dispatch: stopped and no write', async () => {
        await rig.start({ caps: { minutes: 1 } })
        const key = await approved()
        let fresh = 0
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        let reached: () => void = () => { }
        const arrived = new Promise<void>((resolve) => { reached = resolve })
        rig.setHook(async (url, init, forward) => {
            // The second read of the entry is the approver's own, inside the try.
            if (readKey(url, init, key) && ++fresh === 2) {
                reached()
                await gate
            }
            return forward()
        })
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

        const run = rig.runner!.trigger()
        await arrived
        await vi.advanceTimersByTimeAsync(61_000)
        vi.useRealTimers()
        release()
        await run

        expect(await callOf()).toMatchObject({ outcome: 'stopped' })
        expect(rig.writes()).toEqual([])
    })

    test('a page reload asked for while the claim is on its way, or during the try, waits for the hold', async () => {
        await rig.start()
        await approved()
        const reload = vi.fn()
        vi.spyOn(globalThis.location, 'reload').mockImplementation(reload)
        setRunnerTicketProbe(() => rig.held().length > 0)
        const claim = rig.hold(isClaim)
        const writing = rig.folder.holdWire('folder_write')

        const run = rig.runner!.trigger()
        await claim.reached()
        expect(rig.held()).toHaveLength(1)
        requestRunnerReload('idle')
        expect(reload).not.toHaveBeenCalled()
        claim.release()
        await vi.waitFor(() => { expect(rig.writes()).toHaveLength(1) })
        expect(rig.held()).toHaveLength(1)
        runnerTicketReleased()
        expect(reload).not.toHaveBeenCalled()
        writing.release()
        await run

        expect(rig.held()).toEqual([])
        runnerTicketReleased()
        expect(reload).toHaveBeenCalledTimes(1)
        setRunnerTicketProbe(() => false)
    })
})

describe('R17: a claim whose answer was lost, and then', () => {
    async function lostClaim(): Promise<string> {
        await rig.start()
        const key = await approved()
        let lost = true
        rig.setHook(async (url, _init, forward) => {
            const response = await forward()
            if (isClaim(url) && lost) {
                lost = false
                throw new Error('lost')
            }
            return response
        })
        await rig.runner!.trigger()
        return key
    }

    async function ends(outcome: string, reason: string): Promise<void> {
        const slots = rig.runSlots()
        await rig.runner!.trigger()
        expect(rig.writes()).toEqual([])
        expect(await callOf()).toMatchObject({ outcome, reason })
        expect(await rig.listed()).toEqual([])
        expect(rig.claims()).toBe(1)
        expect(rig.runSlots()).toBe(slots)
    }

    test('the deadline passes: denied expired', async () => {
        const key = await lostClaim()
        await rig.expire(key)
        await ends('denied', 'expired')
    })

    test('the schedule is paused: refused schedule', async () => {
        await lostClaim()
        ;(DBState.db.utilitySchedules as unknown as Array<Record<string, unknown>>)[0].paused = true
        await ends('refused', 'schedule')
    })

    test('the folder is turned off: refused revoked', async () => {
        await lostClaim()
        expect((await rig.viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on: false })).status).toBe(200)
        await ends('refused', 'revoked')
        expect((await rig.viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on: true })).status).toBe(200)
    })
})

describe('R18: the page changes while the claim is on its way', () => {
    test.each<[string, string, () => () => void]>([
        ['saving parks', 'unavailable', () => { runRig.parked = true; return () => { runRig.parked = false } }],
        ['a restore begins', 'unavailable', () => { const restore = beginRestoreRun(); return () => { void restore; resetRestoreInProgressForTests() } }],
        ['the run slot of the conversation is taken', 'unavailable', () => { const taken = startUtilityRun(CONVERSATION_ID)!; return () => taken.end() }],
        ['the model of the preset is changed', 'schedule', () => { (DBState.db.taskPresets as unknown as Array<{ model: string }>)[0].model = 'gpt35'; return () => { } }],
    ])('%s: no loop, no write, one record refused %s', async (_name, reason, change) => {
        await rig.start()
        await approved()
        let loops = 0
        rig.loopFor = async (run) => {
            loops += 1
            return unattendedLoopFor(run)
        }
        const held = rig.hold(isClaim)

        const run = rig.runner!.trigger()
        await held.reached()
        const undo = change()
        held.release()
        await run
        undo()

        expect(loops).toBe(0)
        expect(rig.writes()).toEqual([])
        expect(await callOf()).toMatchObject({ outcome: 'refused', reason })
        expect(await rig.listed()).toEqual([])
    })
})

describe('R19: a finish the server cannot take', () => {
    test('outbox full, locked and failing until the window passes, then accepted: one record ran and one write', async () => {
        await rig.start()
        await approved()
        const answers = [reply(409, { code: 'schedule-outbox-full' }), reply(423, { code: 'schedule-lock' }), reply(500, { error: 'x' })]
        let blocked = true
        let calls = 0
        rig.setHook(async (url, _init, forward) => (blocked && isFinish(url) ? answers[calls++ % 3].clone() : forward()))
        const before = rig.harness.clock.now

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(1)
        expect(rig.harness.clock.now - before).toBeGreaterThanOrEqual(240_000)
        expect(calls).toBeGreaterThan(10)
        expect(await rig.records()).toEqual([])
        expect(rig.held()).toEqual([])

        blocked = false
        await rig.runner!.trigger()

        expect(await callOf()).toMatchObject({ outcome: 'ran' })
        expect(rig.writes()).toHaveLength(1)
        expect(rig.claims()).toBe(1)
    })
})

describe('R21: a read a resume needs gives no answer', () => {
    /** Makes the `from`-th read of the resume's authority after the claim, and the `times` after it, answer nothing. */
    function failAuthority(from: number, times: number): void {
        const port = rig.seams.port
        const snapshot = port.snapshot.bind(port)
        let n = 0
        vi.spyOn(port, 'snapshot').mockImplementation(async (items) => {
            if (rig.claims() === 0) {
                return snapshot(items)
            }
            n += 1
            return n >= from && n < from + times ? { ok: false, reason: 'failed' } as Awaited<ReturnType<typeof snapshot>> : snapshot(items)
        })
    }

    test.each<[string, number, string[]]>([
        ['of the loop build', 1, []],
        ['of the gate', 2, []],
        // The log lists the newest entry first.
        ['after the log entry', 3, ['revoked', 'once']],
    ])('the authority read %s, three times: refused unavailable and no write', async (_name, from, log) => {
        await rig.start()
        await approved()
        failAuthority(from, 3)

        await rig.runner!.trigger()

        expect(rig.writes()).toEqual([])
        expect(await callOf()).toMatchObject({ outcome: 'refused', reason: 'unavailable' })
        expect(await rig.listed()).toEqual([])
        expect((await rig.decisions()).filter((dec) => dec === 'once' || dec === 'revoked')).toEqual(log)
        await rig.runner!.trigger()
        expect(rig.claims()).toBe(1)
    })

    test.each([1, 2, 3])('the authority read %s fails twice and then answers: one write', async (from) => {
        await rig.start()
        await approved()
        failAuthority(from, 2)

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(1)
        expect(await callOf()).toMatchObject({ outcome: 'ran' })
    })

    test.each<[number, string, number]>([[3, 'refused', 0], [2, 'ran', 1]])('the approver\'s read of the entry fails %s times: %s', async (times, outcome, writes) => {
        await rig.start()
        const key = await approved()
        let reads = 0
        rig.setHook(async (url, init, forward) => {
            // The first read of the entry comes before the claim.
            if (readKey(url, init, key) && rig.claims() === 1 && reads < times) {
                reads += 1
                return reply(500, { error: 'x' })
            }
            return forward()
        })

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(writes)
        expect(await callOf()).toMatchObject(outcome === 'ran' ? { outcome } : { outcome, reason: 'unavailable' })
        expect(await rig.listed()).toEqual([])
    })

    test('a readable switch off at the authority read: stopped', async () => {
        await rig.start()
        await approved()
        rig.setHook(async (url, _init, forward) => {
            const response = await forward()
            if (isClaim(url)) {
                rig.harness.put({ ...rig.harness.file(), runs: { on: false } })
            }
            return response
        })

        await rig.runner!.trigger()

        expect(await callOf()).toEqual({ name: 'folder_write', summary: 'a.txt', outcome: 'stopped' })
        expect(rig.writes()).toEqual([])
    })

    test('a folder client that throws after the dispatch: one record error and no second dispatch', async () => {
        await rig.start()
        await approved()
        const call = vi.spyOn(FolderClient.prototype, 'callTool').mockRejectedValue(new Error('the client broke'))

        await rig.runner!.trigger()
        await rig.runner!.trigger()

        expect(call).toHaveBeenCalledTimes(1)
        expect(await callOf()).toEqual({ name: 'folder_write', summary: 'a.txt', outcome: 'error' })
        expect(await rig.listed()).toEqual([])
    })
})

/**
 * The page as a Node server serves it, from now on: the assistant folders are the server's, asked over scripted routes that
 * answer only for the routes in `answered`. Every other request is left open until it is given up.
 */
function nodeFolders(answered: Record<string, unknown>) {
    const limit = 40
    const seen = { routes: [] as string[], open: 0, maxOpen: 0, aborted: 0 }
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
    folders.actual = true
    // The desktop wire of the rig's folder goes, or the page would not be a Node page.
    rig.folder.dispose()
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    setNodeCapsSourceForTests({ fetch: async () => json({ workspace: 1 }), authHeader: async () => 't' })
    setNodeCapsLimit(limit)
    setNodeFolderRequestLimit(limit)
    setNodeFolderSourceForTests({
        authHeader: async () => 't',
        fetch: async (url, init) => {
            const route = url.split('/').at(-1) as string
            seen.routes.push(route)
            if (route in answered) {
                return json(answered[route])
            }
            seen.maxOpen = Math.max(seen.maxOpen, ++seen.open)
            return await new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => {
                    seen.open -= 1
                    seen.aborted += 1
                    reject(new Error('aborted'))
                })
            })
        },
    })
    return seen
}

function leaveNodeFolders(): void {
    Reflect.deleteProperty(globalThis, '__NODE__')
    setNodeCapsSourceForTests()
    setNodeCapsLimit(null)
    setNodeFolderSourceForTests()
    setNodeFolderRequestLimit(null)
}

describe('R16: a folder read that never answers during a resume', () => {
    afterEach(leaveNodeFolders)

    test('the preview is given up at the request limit: refused, no write and the run ends', async () => {
        await rig.start()
        await approved()
        const seen = nodeFolders({ bound: { on: [ASSISTANT] }, check: { ok: true } })

        await rig.runner!.trigger()

        expect(seen.aborted).toBeGreaterThan(0)
        expect(seen.open).toBe(0)
        expect(seen.routes).not.toContain('write')
        expect(rig.writes()).toEqual([])
        expect(await callOf()).toMatchObject({ outcome: 'refused' })
        expect(await rig.listed()).toEqual([])
        expect(rig.held()).toEqual([])
    })
})

describe('R20: many approved entries that cannot run, and a due schedule', () => {
    afterEach(leaveNodeFolders)

    const ids = [ITEM_ID, 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8']
    const DUE = 'r9'
    const assistantOf = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-2222-4333-8444-555555555555`
    const ledger = (id: string) => (rig.harness.file().ledger as Record<string, unknown> | undefined)?.[id]

    /** Eight stored and approved calls, the eighth approved last, and a ninth schedule that falls due afterwards. */
    async function eightApproved(assistants: string[]): Promise<void> {
        await rig.start()
        const db = DBState.db as unknown as { utilityAssistants: unknown[] }
        for (const id of new Set(assistants)) {
            if (id !== ASSISTANT) {
                db.utilityAssistants.push({ v: 1, id, presetId: 'p1', name: 'Other' })
                expect((await rig.viewer('PUT', `/api/workspace/${id}/switch`, { on: true })).status).toBe(200)
            }
        }
        for (const [n, id] of ids.entries()) {
            if (id !== ITEM_ID) {
                await rig.addItem(id, {}, { id: `c-${id}`, assistantId: assistants[n] })
            }
        }
        await rig.addItem(DUE, { tools: undefined, onException: undefined, pauseHours: undefined, trigger: { kind: 'wall', time: { h: 12, m: 5 }, repeat: { kind: 'daily' } } }, { id: `c-${DUE}`, assistantId: ASSISTANT })
        await rig.runner!.trigger()
        expect(await rig.listed()).toHaveLength(8)
        for (const id of ids) {
            await rig.answer(keyOf(id))
            await new Promise<void>((resolve) => { setTimeout(resolve, 5) })
        }
        // The ninth schedule, due at 12:05, is five seconds away.
        rig.harness.clock.now = NOW + 5 * 60_000 - 5_000
    }

    /**
     * Starts a new runner and lets its own triggers and timers work for ten minutes; no pass is asked for here. The ninth
     * schedule falls due during the first try and runs after it, before another.
     */
    async function runTenMinutes(): Promise<void> {
        const claimsAtDueRun: number[] = []
        rig.setRound(async () => { claimsAtDueRun.push(rig.claims()) })
        rig.runner!.stop()
        rig.runner = rig.newRunner()
        const realDelay = globalThis.setTimeout
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        /** Moves the page's clock and timers together, and lets the server's answers arrive between the steps. */
        const elapse = async (ms: number): Promise<void> => {
            for (let passed = 0; passed < ms; passed += 250) {
                await new Promise<void>((resolve) => { realDelay(resolve, 1) })
                rig.harness.clock.now += 250
                await vi.advanceTimersByTimeAsync(250)
            }
        }
        const first = rig.hold(isClaim)

        const started = rig.runner.start()
        await first.reached()
        await elapse(5_000)
        first.release()
        await elapse(10 * 60_000 - 5_000)
        await started
        rig.runner.stop()
        vi.useRealTimers()

        expect(await rig.listed()).toEqual([])
        expect(claimsAtDueRun).toEqual([1])
        expect(ledger(DUE)).toMatchObject({ state: 'done' })
    }
    const callsByItem = async () => new Map((await rig.records())
        .filter((record) => record.header.blob.call !== undefined)
        .map((record) => [record.header.key, record.header.blob.call]))

    test('seven whose folder is missing and a younger one that can start: one try each and the eighth writes once', async () => {
        await eightApproved([...Array<string>(7).fill(ASSISTANT), OTHER_ASSISTANT])
        folders.missingFor.add(ASSISTANT)
        const slots = rig.runSlots()

        await runTenMinutes()

        // Eight resumes and the due schedule.
        expect(rig.runSlots()).toBe(slots + 9)
        expect(rig.claims()).toBe(8)
        expect(rig.writes()).toHaveLength(1)
        const calls = await callsByItem()
        expect([...calls.keys()].sort()).toEqual(ids.map((id) => keyOf(id)).sort())
        for (const id of ids.slice(0, 7)) {
            expect(calls.get(keyOf(id))).toMatchObject({ outcome: 'refused', reason: 'unavailable' })
        }
        expect(calls.get(keyOf('r8'))).toMatchObject({ outcome: 'ran' })
    }, 60_000)

    test('eight over five assistants whose folder never answers: every request given up, one open at a time, one try each', async () => {
        const assistants = [ASSISTANT, assistantOf(2), assistantOf(3), assistantOf(4), assistantOf(6)]
        await eightApproved(ids.map((_id, n) => assistants[n % assistants.length]))
        const seen = nodeFolders({})
        const slots = rig.runSlots()

        await runTenMinutes()

        expect(rig.runSlots()).toBe(slots + 9)
        expect(rig.claims()).toBe(8)
        expect(seen.routes.length).toBeGreaterThanOrEqual(8)
        expect(seen.aborted).toBe(seen.routes.length)
        expect(seen.maxOpen).toBe(1)
        const calls = await callsByItem()
        expect(calls.size).toBe(8)
        for (const id of ids) {
            expect(calls.get(keyOf(id))).toMatchObject({ outcome: 'refused', reason: 'unavailable' })
        }
    }, 60_000)
})

/**
 * A run with a picked program that stops at a file change, asks, goes on and replies. FAKE besides the rig: whether the page is
 * the runner's, and the request sender of the programs, which calls the server's program module directly.
 */
describe('R16: a run with a program that pauses and goes on', () => {
    const requireModule = createRequire(import.meta.url)
    const serverDir = fileURLToPath(new NodeUrl('../../../../../../server/node', import.meta.url))
    const SERVER_PROGRAM = fileURLToPath(new NodeUrl('../../../mcp/tests/fixtures/syntheticMcpServer.cjs', import.meta.url))
    type Answer = { status: number, body: unknown }
    type Route = (body: unknown, from: { runner: boolean }) => Answer | Promise<Answer>
    type Programs = { setRun: Route, start: Route, send: Route, follow: Route, stop: Route, stopAll: () => void }
    const { createMcpPrograms } = requireModule(join(serverDir, 'mcpPrograms.cjs')) as { createMcpPrograms: (deps: object) => Programs }
    const launch = requireModule(join(serverDir, 'mcpProgramLaunch.cjs')) as { programHash: (command: string, args: string[], pairs: [string, string][]) => string }

    let programs: Programs
    let dir: string
    let children: number[]

    beforeEach(async () => {
        h.runner = true
        children = []
        dir = nodeFs.mkdtempSync(join(tmpdir(), 'risu-run-resume-'))
        programs = createMcpPrograms({
            enabled: true, saveDir: dir, fs: nodeFs,
            spawn: (file: string, args: string[], options: object) => {
                const child = realSpawn(file, args, options)
                // The server also spawns the tools it ends a tree with.
                if (args.includes(SERVER_PROGRAM)) {
                    children.push(child.pid!)
                }
                return child
            },
            spawnSync: realSpawnSync, kill: (pid: number, signal: string) => process.kill(pid, signal), env: process.env,
            platform: process.platform, execPath: process.execPath, homedir: dir, tmpdir: dir, log: () => {},
        })
        const hash = launch.programHash('node', [SERVER_PROGRAM], [['SYN_NO_CHILD', '1']])
        expect(await programs.setRun({ owner: `run:${ITEM_ID}`, hashes: [hash], add: true }, { runner: false })).toMatchObject({ status: 200 })
        const handlers: Record<string, Route> = { start: programs.start, send: programs.send, follow: programs.follow, stop: programs.stop }
        setNodeProgramsSourceForTests({
            authHeader: async () => 'auth',
            fetch: async (url, init) => {
                const answer = await handlers[url.slice(url.lastIndexOf('/') + 1)](JSON.parse(String(init.body)), { runner: true })
                return new Response(JSON.stringify(answer.body), { status: answer.status })
            },
        })
    })

    afterEach(() => {
        programs.stopAll()
        nodeFs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        setNodeProgramsSourceForTests()
        h.runner = false
    })

    const gone = (pid: number): boolean => {
        try {
            process.kill(pid, 0)
            return false
        } catch {
            return true
        }
    }

    test('each part starts its own process, and the part that goes on replies', async () => {
        await rig.start({ goesOn: true })
        addStdio('one', 'Prog', { command: 'node', args: [SERVER_PROGRAM], env: [['SYN_NO_CHILD', '1']] })
        const file = rig.harness.file() as { arms: Record<string, { auth: { services?: unknown[] } }> }
        file.arms[ITEM_ID].auth.services = [pickOf('one')]
        rig.harness.put(file)

        await approved()
        expect(children).toHaveLength(1)

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(1)
        expect(rig.providerRequests()).toBe(2)
        expect(children).toHaveLength(2)
        expect(children[1]).not.toBe(children[0])
        await vi.waitFor(() => expect(children.every(gone)).toBe(true), { timeout: 10_000 })
        const header = await onlyRecord()
        expect(JSON.stringify(header)).not.toContain('"why":"program"')
    }, 60_000)
})
