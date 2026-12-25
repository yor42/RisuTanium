// @vitest-environment happy-dom
/**
 * The start of a Node scheduled run's loop when its assistant folder could not be had (MC-16536 to MC-16538): the run reports it
 * once, unless the server says the assistant's switch is off. REAL: `unattendedLoopFor` and the folder resolution, over the
 * page's two request seams (capabilities and folder routes). FAKE: the server's answers. (NR) = new rule; (CG) = compatibility guard.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { LoopRun, RunLoop } from '../scheduledRun'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { setNodeCapsSourceForTests } from 'src/ts/storage/nodeStorage'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { setNodeFolderSourceForTests } from 'src/ts/process/mcp/folder/folderBackendNode'
import { resetFolderConsentForTests } from 'src/ts/process/mcp/folder/folderConsent'
import { unattendedLoopFor } from '../unattendedRun'

const ASSISTANT = 'aaaaaaaa-1111-4111-8111-11111111111a'
const ROW = { tool: 'folder', cap: null, outcome: 'denied', reason: 'folder-missing', n: 1 }
const FILES = { tools: true, files: true }
const NO_FILES = { tools: true, files: false }

type Answer = () => Promise<Response>
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })
const reply = (body: unknown, status = 200): Answer => async () => json(body, status)
/** A request that never got an answer. */
const lost: Answer = async () => { throw new Error('timeout') }
/** The first request takes `first`, every later one `then`. */
function once(first: Answer, then: Answer): Answer {
    let n = 0
    return async () => (n++ === 0 ? first() : then())
}

const switchOn = reply({ ok: true, on: [ASSISTANT] })
const switchOff = reply({ ok: true, on: [] })
/** A server that refused its workspace location at start: no capability and a 404 on the folder routes. */
const capsWithoutWorkspace = reply({ now: 1 })
const locationRefused = reply({ ok: false, code: 'workspace-unavailable' }, 404)

let caps: Answer
let bound: Answer
let check: Answer
let asked: string[]

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    h.store = createMemoryByteStore()
    resetFolderConsentForTests()
    setPageStorageMode({ kind: 'store2' })
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    asked = []
    caps = reply({ workspace: 1 })
    bound = switchOn
    check = reply({ ok: true })
    setNodeCapsSourceForTests({ fetch: async () => { asked.push('caps'); return await caps() }, authHeader: async () => 't' })
    setNodeFolderSourceForTests({
        origin: 'http://h', authHeader: async () => 't', fetch: async (url) => {
            const route = url.split('/').at(-1) as string
            asked.push(route)
            return await (route === 'bound' ? bound() : check())
        },
    })
})

afterEach(() => {
    setNodeFolderSourceForTests()
    setNodeCapsSourceForTests()
    Reflect.deleteProperty(globalThis, '__NODE__')
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

async function loopOf(auth: { tools: boolean, files: boolean } = FILES, over: Partial<LoopRun> = {}): Promise<RunLoop> {
    const run: LoopRun = {
        id: 'r1', slot: '2026-12-19T11:55', slotAt: 1797681300000, mode: 'utility', conversationId: 'c1', assistantId: ASSISTANT, tokensLeft: null, policy: 'deny',
        signal: new AbortController().signal,
        copy: { id: 'p1', name: 'F', instructions: '', model: 'gpt4o', persona: '', connectionPin: null, parameterOverrides: {}, thinkingOverrides: {} } as unknown as LoopRun['copy'],
        request: async () => ({ type: 'fail', result: 'x' }),
        readAuth: async () => auth as unknown as Awaited<ReturnType<LoopRun['readAuth']>>,
        usage: () => { },
        end: () => { },
        ...over,
    }
    return (await unattendedLoopFor(run))!
}

const rowsOf = (loop: RunLoop) => loop.report!().rows
const hasFolderTools = (loop: RunLoop): boolean => loop.tools!.some((tool) => tool.name.startsWith('folder_'))

describe('a run that may use files and got no folder', () => {
    test.each<[string, () => void]>([
        ['the check answers io', () => { check = reply({ ok: false, code: 'io' }, 409) }],
        ['the check answers root-missing', () => { check = reply({ ok: false, code: 'root-missing' }, 409) }],
        ['the check gets no answer', () => { check = lost }],
        ['the switch read gets no answer', () => { bound = lost }],
        ['the switch read answers 500', () => { bound = reply({}, 500) }],
        ['the switch read fails once and then lists the assistant', () => { bound = once(lost, switchOn) }],
        ['both reads get no answer', () => { caps = lost; bound = lost }],
        ['the capabilities read gets no answer with the switch on', () => { caps = lost }],
        ['the capabilities read answers 500 with the switch on', () => { caps = reply({}, 500) }],
        ['the workspace location was refused at server start', () => { caps = capsWithoutWorkspace; bound = locationRefused }],
        ['the location is refused behind an older healthy capabilities answer', () => { bound = locationRefused }],
    ])('(NR) %s: no folder tool and one folder-missing row', async (_label, set) => {
        set()

        const loop = await loopOf()

        expect(hasFolderTools(loop)).toBe(false)
        expect(rowsOf(loop)).toEqual([ROW])
    })

    test('(NR) under the skip policy the row is stored as skipped', async () => {
        check = lost

        const loop = await loopOf(FILES, { policy: 'skip' })

        expect(rowsOf(loop)).toEqual([{ ...ROW, outcome: 'skipped' }])
    })
})

describe('a run that reports nothing about a folder', () => {
    test.each<[string, () => void, { tools: boolean, files: boolean }, Partial<LoopRun>]>([
        ['the switch is off', () => { bound = switchOff }, FILES, {}],
        ['the switch is off and the capabilities read failed', () => { caps = lost; bound = switchOff }, FILES, {}],
        ['the switch is off after a failed first read', () => { bound = once(lost, switchOff) }, FILES, {}],
        ['file use is off', () => { check = lost }, NO_FILES, {}],
        ['file use is off and the location was refused', () => { caps = capsWithoutWorkspace; bound = locationRefused }, NO_FILES, {}],
        ['the run has no assistant', () => { check = lost }, FILES, { assistantId: null }],
        ['the run is already stopped', () => { check = lost }, FILES, { signal: AbortSignal.abort() }],
    ])('(CG) %s', async (_label, set, auth, over) => {
        set()

        const loop = await loopOf(auth, over)

        expect(hasFolderTools(loop)).toBe(false)
        expect(rowsOf(loop)).toEqual([])
    })

    test('(CG) a bound folder offers its tools, records nothing and asks the switches once', async () => {
        const loop = await loopOf()

        expect(loop.tools!.some((tool) => tool.name === 'folder_read')).toBe(true)
        expect(rowsOf(loop)).toEqual([])
        expect(asked).toEqual(['caps', 'bound', 'check'])
    })

    test('(CG) a run with file use off asks no folder question', async () => {
        await loopOf(NO_FILES)

        expect(asked).toEqual([])
    })
})
