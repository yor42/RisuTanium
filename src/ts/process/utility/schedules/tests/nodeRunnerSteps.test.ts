// @vitest-environment node

/**
 * The tool steps of a scheduled run, from the calls to the stored turn: the record of an ordinary run (T1, T3, T4), a run that
 * asks and goes on (T2, T3), the entry of a waiting call near its limits (T6) and records written before steps existed (T9).
 * REAL: the runner, the claim port, the tool loop of a scheduled run, the gate, the folder client, the record builders, the
 * runner's transport, the page intake and a real `server.cjs`. FAKE: the model (the request seam plays the provider's tool
 * round), the folder behind the wire, the assistant folder's resolution, the clock and the sleeps.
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

import { readFileSync } from 'node:fs'
import { callMCPTool } from '../../../mcp/mcp'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { DELEGATE_URL } from '../../../mcp/delegateclient'
import { outboxAppend } from '../nodeRunnerTransport'
import { setSubTasksEnabled } from '../../subTasksPref.svelte'
import { createPauseRig, FOLDER, MARK, reply, write } from './nodeRunnerPauseRig'
import type { Step } from '../../conversations/conversationModel'
import { landingHeader, type PauseEntry } from '../pausedCall'
import type { ToolsMember } from '../schedTools'

const rig = createPauseRig(h, folders)

beforeAll(rig.beforeAll, 120_000)
afterAll(rig.afterAll, 60_000)
beforeEach(async () => {
    runRig.parked = false
    setSubTasksEnabled(false)
    await rig.beforeEach()
}, 60_000)
afterEach(async () => {
    await rig.afterEach()
}, 60_000)

/** The line a run without a tool call sent before records held steps (captured from a run of that build). */
const PLAIN_LINE = '{"v":1,"kind":"reply","key":"75ba2ecf-5f91-59b5-98ee-85d38b0236c5","restoreGen":0,"at":1797681600000,"bodyBytes":13,"blob":{"kind":"sched","v":1,"id":"r1","slot":"2026-12-19T11:55","slotAt":1797681300000,"conversationId":"c1","stamp":"stamp-1","text":"good morning","preset":{"id":"p1","name":"Fixer"},"format":"gemini-3.5-flash-vertex","readRule":{"kind":"node-text","v":1,"usage":null}}}'
const fixture = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf-8').trim()

const read = (loop: ToolLoopState, path: string) => callMCPTool('folder_read', { path }, { mcpURL: FOLDER, toolLoop: loop })
const ran = (name: string, summary: string) => ({ name, summary, outcome: 'ran' })
/** The steps of the record a turn was imported from, without the `via` the gate gives a call. */
const bare = (steps: readonly Step[] | undefined) => (steps ?? []).map(({ via: _via, ...step }) => step)

type Line = { key: string, blob: Record<string, unknown> & { steps?: { rows: Step[], omitted?: number } } }

/** The header lines the runner posted, to the outbox and as landing records. */
function watchLines(): Line[] {
    const lines: Line[] = []
    rig.setHook(async (url, init, forward) => {
        if ((url.endsWith('/outbox') && init.method === 'POST') || url.endsWith('/finish')) {
            lines.push(JSON.parse((JSON.parse(String(init.body)) as { header: string }).header) as Line)
        }
        return forward()
    })
    return lines
}

const files = (...paths: string[]) => paths.forEach((path) => rig.folder.fake.file(path, 'x\n'))

describe('T1: a run that used tools', () => {
    test('two file calls, a refused one and one without a file are on the imported turn, with name, path and outcome and nothing else', async () => {
        await rig.start({ itemExtra: { onException: 'deny' }, round: async (loop) => {
            await read(loop, 'a.txt')
            await read(loop, 'b.txt')
            await write(loop)
            await callMCPTool('calculate', { expression: '1+1' }, { mcpURL: 'internal:pure', toolLoop: loop })
        } })
        files('b.txt')
        const lines = watchLines()

        await rig.runner!.trigger()

        expect(rig.writes()).toEqual([])
        const [line] = lines
        expect(Object.keys(line.blob).at(-1)).toBe('steps')
        expect(line.blob.steps!.rows.map((row) => row.name)).toEqual(['folder_read', 'folder_read', 'folder_write', 'calculate'])
        expect(JSON.stringify(line.blob.steps)).not.toContain(MARK)
        await rig.importRecords()
        const turn = rig.turns().at(-1)!
        expect(turn).toMatchObject({ role: 'assistant', content: 'Good morning!' })
        expect(bare(turn.steps)).toStrictEqual([
            ran('folder_read', 'a.txt'),
            ran('folder_read', 'b.txt'),
            { name: 'folder_write', summary: 'a.txt', outcome: 'denied' },
            // A call that names no file keeps no input.
            ran('calculate', ''),
        ])
        expect(turn.stepsOmitted).toBeUndefined()
    })
})

describe('T2: a run that asked twice', () => {
    test('each asked call is marked once and every other call is listed once, over all three parts', async () => {
        await rig.start({ goesOn: true, round: async (loop) => {
            const n = rig.providerRequests()
            await read(loop, `f${n}.txt`)
            if (n === 1) {
                await write(loop)
            } else if (n === 2) {
                await write(loop, { path: 'b.txt', text: 'second' })
            }
        } })
        files('f1.txt', 'f2.txt', 'f3.txt')

        const key = await rig.pause()
        await rig.answer(key, 'once')
        await rig.runner!.trigger()
        expect((await rig.full(key)).pause.blob.steps).toMatchObject({ rows: [{ summary: 'f1.txt' }, { summary: 'f2.txt' }] })
        await rig.answer(key, 'deny')
        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(3)
        await rig.importRecords()
        const turn = rig.turns().at(-1)!
        expect(bare(turn.steps)).toStrictEqual([
            { ...ran('folder_write', 'a.txt'), asked: true },
            { name: 'folder_write', summary: 'b.txt', outcome: 'denied', reason: 'user', asked: true },
            ran('folder_read', 'f1.txt'),
            ran('folder_read', 'f2.txt'),
            ran('folder_read', 'f3.txt'),
        ])
        expect(turn.stepsOmitted).toBeUndefined()
    })
})

describe('T3: no call is listed twice', () => {
    test('a call the server does not store is an ordinary step of the run that goes on', async () => {
        await rig.start({ round: async (loop) => {
            await read(loop, 'a.txt')
            await write(loop)
        } })
        const lines: Line[] = []
        rig.setHook(async (url, init, forward) => {
            if (url.endsWith('/api/schedule/pauses') && init.method === 'POST') {
                return reply(400, { code: 'schedule-pause-refused' })
            }
            if (url.endsWith('/outbox') && init.method === 'POST') {
                lines.push(JSON.parse((JSON.parse(String(init.body)) as { header: string }).header) as Line)
            }
            return forward()
        })

        await rig.runner!.trigger()

        expect(await rig.listed()).toEqual([])
        expect(lines).toHaveLength(1)
        expect(bare(lines[0].blob.steps!.rows)).toStrictEqual([ran('folder_read', 'a.txt'), { name: 'folder_write', summary: 'a.txt', outcome: 'denied' }])
    })

    test('a stop while the question is stored keeps the earlier calls and not the asked one', async () => {
        await rig.start({ goesOn: true, round: async (loop) => {
            await read(loop, 'a.txt')
            await write(loop)
        } })
        const lines = watchLines()
        const forward = rig.hold((url, init) => url.endsWith('/api/schedule/pauses') && init.method === 'POST', async (url, init, next) => {
            if (url.endsWith('/finish')) {
                lines.push(JSON.parse((JSON.parse(String(init.body)) as { header: string }).header) as Line)
            }
            return next()
        })

        const running = rig.runner!.trigger()
        await forward.reached()
        abortAllUtilityRuns()
        forward.release()
        await running

        expect(lines).toHaveLength(1)
        expect(lines[0].blob.call).toMatchObject({ name: 'folder_write', outcome: 'stopped' })
        expect(bare(lines[0].blob.steps!.rows)).toStrictEqual([ran('folder_read', 'a.txt')])
    })

    test('a sub-task is one step, whatever it calls itself', async () => {
        setSubTasksEnabled(true)
        await rig.start({ round: async (loop) => {
            if (rig.providerRequests() === 1) {
                await callMCPTool('delegate_task', { task: 'add' }, { mcpURL: DELEGATE_URL, toolLoop: loop })
            } else {
                await callMCPTool('calculate', { expression: '1+1' }, { mcpURL: 'internal:pure', toolLoop: loop })
            }
        } })
        const lines = watchLines()

        await rig.runner!.trigger()

        expect(rig.providerRequests()).toBe(2)
        expect(rig.steps.map((step) => step.name)).toContain('calculate')
        expect(lines[0].blob.steps!.rows.map((row) => row.name)).toEqual(['delegate_task'])
    })
})

describe('T4: a run without tools', () => {
    test('sends the line an earlier build sent, byte for byte', async () => {
        await rig.start({ round: async () => { } })
        const lines: string[] = []
        rig.setHook(async (url, init, forward) => {
            if (url.endsWith('/outbox') && init.method === 'POST') {
                lines.push((JSON.parse(String(init.body)) as { header: string }).header)
            }
            return forward()
        })

        await rig.runner!.trigger()

        expect(lines).toEqual([PLAIN_LINE])
    })
})

describe('T6: a waiting call near its limits, on the real server', () => {
    /** 80 reads of files with long names: more than the steps member may take. */
    const paths = Array.from({ length: 80 }, (_value, at) => `${'p'.repeat(110)}${String(at).padStart(2, '0')}.txt`)
    const readAll = async (loop: ToolLoopState) => {
        for (const path of paths) {
            await read(loop, path)
        }
        await write(loop)
    }

    // A control character takes six bytes in the record, so these are the longest messages a schedule can send.
    test.each<[string, string, boolean]>([
        ['a message that leaves no room for a step: the call waits and lands without them', '\u0001'.repeat(4000), false],
        ['a message that leaves room for some: they are cut to the entry and the landing line', '\u0001'.repeat(2500), true],
        ['a short message: the steps are cut by their own limit', 'good morning', true],
    ])('%s', async (_name, text, withRows) => {
        await rig.start({ itemExtra: { text }, round: readAll })
        files(...paths)
        const lines = watchLines()

        const key = await rig.pause()
        const stored = (await rig.full(key)).pause.blob as { steps?: { rows: Step[], omitted?: number } }
        if (withRows) {
            expect(stored.steps!.rows.length).toBeGreaterThan(0)
            expect(stored.steps!.rows.length + stored.steps!.omitted!).toBe(80)
        } else {
            expect(stored.steps).toBeUndefined()
        }
        await rig.answer(key)
        await rig.runner!.trigger()

        expect(rig.writes()).toHaveLength(1)
        expect(await rig.listed()).toEqual([])
        const [line] = lines
        expect(line.blob.call).toMatchObject({ outcome: 'ran' })
        if (withRows) {
            expect(line.blob.steps).toEqual(stored.steps)
        }
        expect(await rig.records()).toHaveLength(1)
    })
})

describe('T9: records written before steps existed', () => {
    async function imported(line: string): Promise<void> {
        const answer = await outboxAppend(line, Buffer.from('Good morning!', 'utf-8').toString('base64'))
        expect(answer.status).toBe(200)
        await rig.importRecords()
    }

    test('a reply record imports as before: no step and no count', async () => {
        await rig.start()
        await imported(PLAIN_LINE)

        const turn = rig.turns().at(-1)!
        expect(turn).toMatchObject({ role: 'assistant', content: 'Good morning!' })
        expect(turn.steps).toBeUndefined()
        expect(turn.stepsOmitted).toBeUndefined()
    })

    test('a landing record imports its asked call unmarked, with nothing else', async () => {
        await rig.start({ goesOn: true })
        await imported(fixture('pauseStepsRecord.json'))

        const turn = rig.turns().at(-1)!
        expect(turn).toMatchObject({ role: 'assistant', content: 'Good morning!' })
        expect(turn.steps).toStrictEqual([ran('folder_write', 'a.txt')])
        expect(turn.stepsOmitted).toBeUndefined()
    })

    test('the stored entry of then is answered and lands as that build would have, with no step', async () => {
        const entry = JSON.parse(fixture('pauseStepsEntry.json')) as { pause: PauseEntry }
        const landed = JSON.parse(fixture('pauseStepsRecord.json')) as { key: string, restoreGen: number, at: number, blob: { stamp: string, tools: ToolsMember } }
        const header = landingHeader({
            key: landed.key, restoreGen: landed.restoreGen, at: landed.at, stamp: landed.blob.stamp,
            entry: { ...entry.pause, tools: landed.blob.tools }, outcome: 'ran', bodyBytes: 13,
        })
        expect(header).toBe(fixture('pauseStepsRecord.json'))
    })
})
