// @vitest-environment node

/**
 * The further questions of a run that went on: how they are stored and answered, the limit of three, the new files that need a
 * yes, and what an unclear or stopped store leaves. REAL and FAKE as in nodeRunnerContinue.
 */
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolLoopState, ToolStep } from '../../../request/toolLoop'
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

import { resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { addFolderTierGrant } from '../../../mcp/toolGrants'
import { folderRootKey, listFolderUndo, settleFolderJournalForTests } from '../../../mcp/folder/folderUndo'
import { abortScheduledRuns } from '../scheduleClaimRegistry'
import { startRunnerPoll } from '../nodeRunnerPoll'
import { schedRunId } from '../schedTools'
import { ITEM_ID, SLOT, SLOT_AT } from './scheduledRunHarness'
import { createPauseRig, isClaim, write, type Hook, type ProviderRest } from './nodeRunnerPauseRig'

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

const HOUR = 3_600_000
type Header = {
    needs?: string[]
    bodyBytes: number
    blob: {
        call: Record<string, unknown> & { outcome: string, noReply?: string }
        earlier?: Array<Record<string, unknown>>
        tools?: { ran: number, exceptions: Array<{ tool: string }> }
        readRule: { usage: { input: number, output: number } | null }
    }
}
const onlyRecord = async (): Promise<Header> => {
    const records = await rig.records()
    expect(records).toHaveLength(1)
    return records[0].header as unknown as Header
}
type Stored = { asked: number, rows: Array<{ path?: string, outcome: string }> }
const runOf = async (key: string) => (await rig.full(key)).pause.run as Stored

const change = (path: string, text = `${path}\n`) => (loop: ToolLoopState) => write(loop, { path, text })
/** Request `n` makes the changes of `plans[n - 1]`; a request past the plans makes none. */
const script = (...plans: Array<Array<(loop: ToolLoopState) => Promise<unknown>>>) => async (loop: ToolLoopState): Promise<void> => {
    for (const each of plans[rig.providerRequests() - 1] ?? []) {
        await each(loop)
    }
}
async function approve(key: string): Promise<void> {
    await rig.answer(key)
    await rig.runner!.trigger()
}
/** The first question, answered; the pass after it goes on. */
async function firstQuestion(): Promise<string> {
    const key = await rig.pause()
    await rig.answer(key)
    return key
}
const grant = async (): Promise<void> => { expect(await addFolderTierGrant('ws1', await folderRootKey(folders.canon))).toBe(true) }
const againUrl = (url: string): boolean => url.endsWith('/again')
const agains = () => rig.posts('again')
const sink = (rest: ProviderRest, input: number, output: number): void => {
    rest.usageSink?.({ modelKey: 'gpt4o', reported: { input, output, cacheRead: 0, cacheWrite: 0 }, estimated: null } satisfies UsageSinkEntry)
}
const poll = () => startRunnerPoll({
    held: rig.held, abort: abortScheduledRuns, intervalMs: 10, read: async () => ({ kind: 'doc', doc: rig.harness.file(), rev: 1 }),
})
const settled = () => new Promise<void>((resolve) => { setTimeout(resolve, 80) })
const switchOff = () => { rig.harness.put({ ...rig.harness.file(), runs: { on: false } }) }
async function restoreOnServer(): Promise<void> {
    const { rev } = JSON.parse(await readFile(join(rig.server.saveDir, '__schedule-state.json'), 'utf8')) as { rev: number }
    const body = { kind: 'restore-clear', ifRev: rev, writeId: randomUUID().replaceAll('-', ''), doc: {} }
    expect((await rig.viewer('PUT', '/api/schedule/state', body)).status).toBe(200)
}

describe('T6: three questions, then the call is skipped', () => {
    test('each has its own deadline and number, the fourth change is refused and reported in the reply record', async () => {
        await rig.start({
            goesOn: true,
            round: script([change('a.txt')], [change('b.txt')], [change('c.txt')], [change('d.txt')]),
        })
        const key = await rig.pause()
        const seen: Array<[number, number, number]> = []
        for (const question of [1, 2, 3]) {
            const entry = await rig.full(key) as Awaited<ReturnType<typeof rig.full>> & { firstQuestion?: number, expires: number }
            expect(entry.question).toBe(question)
            seen.push([entry.question, entry.firstQuestion ?? 1, (await runOf(key)).asked])
            if (question > 1) {
                expect(entry.expires - Date.now()).toBeGreaterThan(5 * HOUR - 60_000)
            }
            // An answer a minute before the deadline: the next question has the full time again.
            await rig.editEntry(key, (stored) => { stored.expires = Date.now() + 60_000 })
            await approve(key)
        }

        expect(seen).toEqual([[1, 1, 1], [2, 2, 2], [3, 3, 3]])
        expect(agains()).toBe(2)
        expect(rig.providerRequests()).toBe(4)
        expect(rig.writes()).toHaveLength(3)
        expect(rig.fileText('d.txt')).toBeUndefined()
        expect(rig.userTurn(4)).toContain('- folder_write a.txt: done\n- folder_write b.txt: done\n- folder_write c.txt: done')
        expect(await rig.listed()).toEqual([])
        const header = await onlyRecord()
        expect(header.blob.call).toEqual({ name: 'folder_write', summary: 'c.txt', outcome: 'ran' })
        expect(header.blob.earlier).toEqual([
            { name: 'folder_write', summary: 'a.txt', outcome: 'ran' },
            { name: 'folder_write', summary: 'b.txt', outcome: 'ran' },
        ])
        expect(header.blob.tools?.ran).toBe(3)
        expect(header.blob.tools?.exceptions).toMatchObject([{ tool: 'folder_write' }])
        expect(header.bodyBytes).toBeGreaterThan(0)
        await rig.importRecords()
        // The asked changes, then the refused fourth one as an ordinary step.
        expect(rig.turns().at(-1)?.steps?.map((step) => [step.summary, step.outcome, step.asked === true])).toEqual([
            ['a.txt', 'ran', true], ['b.txt', 'ran', true], ['c.txt', 'ran', true], ['d.txt', 'denied', false],
        ])
    })

    test('T10 row 8: a new runner leaves the second question to wait, and its deadline lands every step', async () => {
        await rig.start({ goesOn: true, round: script([change('a.txt')], [change('b.txt')]) })
        const key = await firstQuestion()
        await rig.runner!.trigger()
        const requests = rig.providerRequests()

        await rig.newRunner().trigger()

        expect(await rig.listed()).toEqual([key])
        await rig.expire(key)
        await rig.newRunner().trigger()
        expect(rig.providerRequests()).toBe(requests)
        expect(rig.writes()).toHaveLength(1)
        expect((await onlyRecord()).blob.call).toEqual({ name: 'folder_write', summary: 'b.txt', outcome: 'denied', reason: 'expired' })
    })
})

describe('T7: the second question gets no answer', () => {
    test('the first change is listed before it, with no reply and the usage of every part', async () => {
        await rig.start({ goesOn: true, round: script([change('a.txt')], [change('b.txt')]) })
        rig.setResponse((request, rest) => {
            sink(rest, request === 1 ? 10 : 100, request === 1 ? 5 : 50)
            return null
        })
        const key = await firstQuestion()
        await rig.runner!.trigger()
        await rig.expire(key)

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(2)
        expect(rig.writes()).toHaveLength(1)
        const header = await onlyRecord()
        expect(header.blob.earlier).toEqual([{ name: 'folder_write', summary: 'a.txt', outcome: 'ran' }])
        expect(header.blob.call).toEqual({ name: 'folder_write', summary: 'b.txt', outcome: 'denied', reason: 'expired' })
        expect(header.needs).toContain('paused-run')
        expect(header.bodyBytes).toBe(0)
        expect(header.blob.readRule.usage).toMatchObject({ input: 110, output: 55 })
        expect(header.blob.tools?.ran).toBe(1)
    })
})

describe('T8: after the run went on, another new file of the model\'s own needs a yes', () => {
    const asksSecond = async (key: string, path: string): Promise<void> => {
        expect(await rig.listed()).toEqual([key])
        const entry = await rig.full(key)
        expect(entry.question).toBe(2)
        expect(JSON.parse(entry.pause.ask.args)).toMatchObject({ path })
    }

    test('a first part that made such a file: the continuation\'s next new file is asked, although "Always" covers it', async () => {
        await rig.start({ goesOn: true, round: script([change('x.md'), change('tool.sh', 'echo\n')], [change('y.md')]) })
        rig.folder.fake.file('tool.sh', 'old\n')
        await grant()
        const key = await firstQuestion()

        await rig.runner!.trigger()

        expect(rig.fileText('y.md')).toBeUndefined()
        await asksSecond(key, 'y.md')
    })

    test('the approved change made such a file: the next one is asked', async () => {
        await rig.start({ goesOn: true, round: script([change('new.sh', 'echo\n')], [change('y.md')]) })
        await grant()
        const key = await firstQuestion()

        await rig.runner!.trigger()

        expect(rig.fileText('new.sh')).toBe('echo\n')
        expect(rig.fileText('y.md')).toBeUndefined()
        await asksSecond(key, 'y.md')
    })

    test('a file made in this part counts too: the first is written, the second is asked', async () => {
        await rig.start({ goesOn: true, round: script([change('tool.sh', 'echo\n')], [change('y.md'), change('z.md')]) })
        rig.folder.fake.file('tool.sh', 'old\n')
        await grant()
        const key = await firstQuestion()

        await rig.runner!.trigger()

        expect(rig.fileText('y.md')).toBe('y.md\n')
        expect(rig.fileText('z.md')).toBeUndefined()
        await asksSecond(key, 'z.md')
    })

    test('a name the message gives is written without a question', async () => {
        await rig.start({ goesOn: true, itemExtra: { text: 'good morning, write report.md' }, round: script([change('new.sh', 'echo\n')], [change('report.md')]) })
        await grant()
        await firstQuestion()

        await rig.runner!.trigger()

        expect(rig.fileText('report.md')).toBe('report.md\n')
        expect(await rig.listed()).toEqual([])
    })

    test('a first part under "Always" writes two files of its own without a question', async () => {
        await rig.start({ goesOn: true, round: script([change('p.md'), change('q.md')]) })
        await grant()

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(2)
        expect(await rig.listed()).toEqual([])
    })

    test('a first part under "Always" may write one file, another and the first again', async () => {
        await rig.start({ goesOn: true, round: script([change('a.txt', 'x\n'), change('a.txt', 'y\n'), change('a.txt', 'x\n')]) })
        await grant()

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(3)
        expect(rig.fileText('a.txt')).toBe('x\n')
    })
})

describe('T13: the next question gets no clear answer', () => {
    const lost = (stored: boolean, meanwhile: () => void | Promise<void> = () => { }): Hook => async (url, _init, forward) => {
        if (!againUrl(url)) {
            return forward()
        }
        await meanwhile()
        if (stored) {
            await forward()
        }
        throw new TypeError('lost')
    }
    const start = async (): Promise<string> => {
        await rig.start({ goesOn: true, round: script([change('a.txt')], [change('b.txt')]) })
        return firstQuestion()
    }

    test('stored: the question stays, nothing is finished, and it can be answered', async () => {
        const key = await start()
        rig.setHook(lost(true))

        await rig.runner!.trigger()

        expect(agains()).toBe(3)
        expect(rig.finishes()).toBe(0)
        expect(await rig.full(key)).toMatchObject({ state: 'waiting', question: 2 })
        rig.setHook(async (_url, _init, forward) => forward())
        await approve(key)
        expect(rig.fileText('b.txt')).toBe('b.txt\n')
    })

    test('not stored: nothing is sent in that pass, and the next one lands the run as cut off', async () => {
        const key = await start()
        rig.setHook(lost(false))

        await rig.runner!.trigger()

        expect(rig.finishes()).toBe(0)
        expect(await rig.listed()).toEqual([key])
        rig.setHook(async (_url, _init, forward) => forward())
        await rig.runner!.trigger()
        const header = await onlyRecord()
        expect(header.blob.call).toEqual({ name: 'folder_write', summary: 'a.txt', outcome: 'ran', noReply: 'interrupted' })
        expect(rig.providerRequests()).toBe(2)
    })

    test('stopped meanwhile and stored: the question ends as stopped', async () => {
        await start()
        rig.setHook(lost(true, () => abortScheduledRuns('cancelled')))

        await rig.runner!.trigger()

        expect(await rig.listed()).toEqual([])
        const header = await onlyRecord()
        expect(header.blob.call).toEqual({ name: 'folder_write', summary: 'b.txt', outcome: 'stopped', noReply: 'stopped' })
        expect(header.blob.earlier).toHaveLength(1)
    })

    test('stopped meanwhile and not stored: the finish is refused and lands in a later pass with the listed claim', async () => {
        const key = await start()
        rig.setHook(lost(false, () => abortScheduledRuns('cancelled')))

        await rig.runner!.trigger()

        expect(rig.finishes()).toBe(1)
        expect(await rig.records()).toEqual([])
        expect(await rig.listed()).toEqual([key])
        rig.setHook(async (_url, _init, forward) => forward())
        await rig.runner!.trigger()
        await rig.runner!.trigger()
        expect(await rig.listed()).toEqual([])
        expect((await onlyRecord()).blob.call).toMatchObject({ outcome: 'stopped', noReply: 'stopped' })
    })

    test('a clear refusal: the question is not stored, the change is refused and reported, and the run replies', async () => {
        await start()
        rig.setHook(async (url, _init, forward) => (againUrl(url) ? new Response(JSON.stringify({ code: 'pause-state' }), { status: 409 }) : forward()))

        await rig.runner!.trigger()

        expect(agains()).toBe(1)
        expect(rig.fileText('b.txt')).toBeUndefined()
        const header = await onlyRecord()
        expect(header.blob.tools?.exceptions).toMatchObject([{ tool: 'folder_write' }])
        expect(header.bodyBytes).toBeGreaterThan(0)
    })

    test('the switch turned off while the question is stored: the question ends as stopped', async () => {
        await start()
        const stop = poll()
        rig.setHook(async (url, _init, forward) => {
            if (againUrl(url)) {
                switchOff()
                await settled()
            }
            return forward()
        })

        await rig.runner!.trigger()
        stop()

        expect(await rig.listed()).toEqual([])
        expect((await onlyRecord()).blob.call).toMatchObject({ outcome: 'stopped', noReply: 'stopped' })
    })
})

describe('a later question, stopped while its change is made', () => {
    const toSecond = async (): Promise<string> => {
        await rig.start({ goesOn: true, round: script([change('a.txt')], [change('b.txt')]) })
        const key = await firstQuestion()
        await rig.runner!.trigger()
        await rig.answer(key)
        return key
    }

    test('the switch turned off while the change is made: no continue, no request, and the record says stopped', async () => {
        await toSecond()
        const held = rig.folder.holdWire('folder_write')
        const run = rig.runner!.trigger()
        await vi.waitFor(() => { expect(rig.writes()).toHaveLength(2) })
        switchOff()
        held.release()
        await run

        expect(rig.posts('continue')).toBe(1)
        expect(rig.providerRequests()).toBe(2)
        const header = await onlyRecord()
        expect(header.blob.call).toMatchObject({ outcome: 'ran', noReply: 'stopped' })
        expect(header.blob.earlier).toHaveLength(1)
    })

    test('a Stop before the change is sent: stopped, and the record says so', async () => {
        await toSecond()
        rig.setHook(async (url, _init, forward) => {
            const response = await forward()
            if (isClaim(url)) {
                abortScheduledRuns('cancelled')
            }
            return response
        })

        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(1)
        expect((await onlyRecord()).blob.call).toMatchObject({ outcome: 'stopped', noReply: 'stopped' })
    })
})

describe('T15: the stops of the hold', () => {
    type Cause = 'stop' | 'switch' | 'restore' | 'minutes'
    async function stopBy(cause: Cause): Promise<void> {
        if (cause === 'stop') {
            abortScheduledRuns('cancelled')
        } else if (cause === 'switch') {
            const stop = poll()
            switchOff()
            await settled()
            stop()
        } else if (cause === 'restore') {
            await restoreOnServer()
            abortScheduledRuns('restore')
        } else {
            await vi.advanceTimersByTimeAsync(61_000)
            vi.useRealTimers()
        }
    }
    const causes: Array<[Cause, string]> = [['stop', 'stopped'], ['switch', 'stopped'], ['restore', ''], ['minutes', 'timeout']]
    const start = async (cause: Cause, rounds: Parameters<typeof script>) => {
        await rig.start({ goesOn: true, caps: cause === 'minutes' ? { minutes: 1 } : undefined, round: script(...rounds) })
        await firstQuestion()
        if (cause === 'minutes') {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        }
    }

    test.each(causes)('%s during the request of the continuation', async (cause, noReply) => {
        await start(cause, [[change('a.txt')], [() => stopBy(cause)]])

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(2)
        if (cause === 'restore') {
            expect(rig.finishes()).toBe(0)
            expect(await rig.records()).toEqual([])
            return
        }
        const header = await onlyRecord()
        expect(header.blob.call).toMatchObject({ outcome: 'ran', noReply })
        expect(header.bodyBytes).toBe(0)
    })

    test.each(causes)('%s while the next question is stored', async (cause, noReply) => {
        await start(cause, [[change('a.txt')], [change('b.txt')]])
        rig.setHook(async (url, _init, forward) => {
            if (againUrl(url)) {
                await stopBy(cause)
            }
            return forward()
        })

        await rig.runner!.trigger()

        if (cause === 'restore') {
            expect(rig.finishes()).toBe(0)
            expect(await rig.records()).toEqual([])
            return
        }
        const header = await onlyRecord()
        expect(header.blob.call).toMatchObject({ outcome: 'stopped', noReply })
        expect(header.blob.earlier).toHaveLength(1)
        expect(await rig.listed()).toEqual([])
    })

    test('the first charge of the day leaves a Stop mark and the last one removes it', async () => {
        await rig.start({ goesOn: true, round: script([change('a.txt')]) })
        await firstQuestion()
        const mark = { [ITEM_ID]: { slot: SLOT, slotAt: SLOT_AT } }
        rig.harness.put({ ...rig.harness.file(), cancels: mark })
        const after: unknown[] = []
        rig.setPauses((pauses) => ({
            ...pauses,
            chargeDay: async (ticket, tokens, last, now) => {
                const result = await pauses.chargeDay(ticket, tokens, last, now)
                after.push(rig.harness.file().cancels)
                return result
            },
        }))

        await rig.runner!.trigger()

        expect(after[0]).toEqual(mark)
        expect(after.at(-1) ?? {}).toEqual({})
    })
})

describe('T33: Undo offers the changes of every part', () => {
    test('the journal of the run holds the change of the question and the one of the continuation', async () => {
        await rig.start({ goesOn: true, round: script([change('tool.sh', 'echo\n')], [change('b.txt')]) })
        rig.folder.fake.file('tool.sh', 'old\n')
        await grant()
        await firstQuestion()

        await rig.runner!.trigger()
        await settleFolderJournalForTests()

        const listing = await listFolderUndo('ws1', folders.canon)
        const run = schedRunId(ITEM_ID, SLOT, SLOT_AT)
        expect(listing.items.filter((item) => item.run === run)).toHaveLength(2)
    })
})
