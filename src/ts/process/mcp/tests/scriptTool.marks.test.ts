/**
 * The exit-record marks of `runScriptCall`: the start mark sits synchronously between the entry re-check and the run, each
 * started call gets exactly one end mark of its class, a stop before the start writes the unstarted mark, and a call that
 * never reaches the run writes nothing. The host object is a recording stub of `__risuTaniumExitMarks`; the rest is the
 * real script tool over an in-memory byte store with a recording host in place of the Worker.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, type ToolLoopState } from '../../request/toolLoop'
import type { ScriptHost, ScriptRunRequest, ScriptRunResult } from '../script/scriptHost'
import type { ScriptDraft } from '../../utility/workspace/scriptRecords'

type Mark = { call: number, kind: number, used: number, limit: number }

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    runs: [] as ScriptRunRequest[],
    handler: null as null | ((req: ScriptRunRequest) => Promise<ScriptRunResult>),
    /** Ordered events of one call: reads of the script block, marks, the run and the microtasks they queued. */
    log: [] as string[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../utility/workspace/scriptRecords', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../utility/workspace/scriptRecords')>()
    return {
        ...actual,
        readScripts: (...args: Parameters<typeof actual.readScripts>) => {
            h.log.push('read')
            queueMicrotask(() => h.log.push('micro-read'))
            return actual.readScripts(...args)
        },
    }
})
vi.mock('../script/scriptHost', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../script/scriptHost')>()
    return {
        ...actual,
        createScriptHost: (): ScriptHost => ({
            run: async (req) => {
                h.log.push('run')
                h.runs.push(req)
                return h.handler === null ? { kind: 'ok', text: 'three', cut: false } : await h.handler(req)
            },
        }),
    }
})

type Modules = {
    tool: typeof import('../scriptTool')
    approvals: typeof import('../scriptApprovals')
    config: typeof import('../../utility/workspace/workspaceConfig')
    records: typeof import('../../utility/workspace/scriptRecords')
    stores: typeof import('src/ts/stores.svelte')
}

const WS = 'w'
const DRAFT: ScriptDraft = {
    name: 'add_two',
    description: 'Adds two numbers.',
    input: { type: 'object', properties: { a: { type: 'integer' }, b: { type: 'integer' } }, required: ['a', 'b'] },
    source: 'local args = ...\nreturn tostring(args.a + args.b)',
}

let m: Modules
let loop: ToolLoopState
let marks: Mark[]
let throwingMark = false
let heapGetter: () => unknown

function stubBridge(): void {
    vi.stubGlobal('__risuTaniumExitMarks', {
        mark(call: number, kind: number, used: number, limit: number) {
            h.log.push(`mark:${kind}`)
            marks.push({ call, kind, used, limit })
            queueMicrotask(() => h.log.push('micro-mark'))
            if (throwingMark) {
                throw new Error('bridge gone')
            }
        },
    })
}

/** The real `performance` with a `memory` property read through `getter`, so other users of the clock keep working. */
function stubHeap(getter: () => unknown): void {
    const real = globalThis.performance
    vi.stubGlobal('performance', new Proxy(real, {
        get: (target, prop) => prop === 'memory' ? getter() : bindIfFunction(Reflect.get(target, prop, target), target),
    }))
}

function bindIfFunction(value: unknown, target: object): unknown {
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
}

async function load(): Promise<void> {
    vi.resetModules()
    m = {
        tool: await import('../scriptTool'),
        approvals: await import('../scriptApprovals'),
        config: await import('../../utility/workspace/workspaceConfig'),
        records: await import('../../utility/workspace/scriptRecords'),
        stores: await import('src/ts/stores.svelte'),
    }
    m.approvals.resetScriptApprovalsForTests()
    ;(m.stores.DBState as unknown as { db: Database }).db = {
        utilityWorkspaces: [{ id: WS, name: 'WS', createdAt: 1, files: [] }],
    } as unknown as Database
}

async function addApproved(draft: ScriptDraft = DRAFT): Promise<void> {
    expect(m.config.addScript(WS, draft, 1).ok).toBe(true)
    await approve(draft.name)
}

async function approve(name: string): Promise<void> {
    const config = (m.stores.DBState.db.utilityWorkspaces as unknown as Array<{ config?: unknown }>)[0].config
    const read = m.records.readScripts(config).entries.find((entry) => entry.script?.name === name)
    expect(read, name).toBeDefined()
    expect(await m.approvals.approveScript(WS, read!.script!.id, await m.records.scriptHash(read!.script!), 1)).toEqual({ ok: true })
}

const call = (name: string, args: unknown) => m.tool.runScriptCall(name, args, loop)

beforeEach(async () => {
    h.store = createMemoryByteStore()
    h.runs.length = 0
    h.handler = null
    marks = []
    throwingMark = false
    heapGetter = () => ({ usedJSHeapSize: 1000, jsHeapSizeLimit: 4000 })
    await load()
    loop = newToolLoop(new AbortController().signal)
    loop.workspace = { id: WS }
    vi.spyOn(console, 'error').mockImplementation(() => { })
    stubBridge()
    stubHeap(() => heapGetter())
    h.log.length = 0
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('T-V1 the start mark sits between the re-check and the run', () => {
    test('the last read, the start mark and the run are adjacent, and the microtasks they queue fire after the run', async () => {
        await addApproved()
        h.log.length = 0

        const result = await call('add_two', { a: 1, b: 2 })

        expect(result.kind).toBe('ran')
        const lastRead = h.log.lastIndexOf('read')
        expect(h.log.slice(lastRead, lastRead + 3)).toEqual(['read', 'mark:0', 'run'])
        expect(h.log.slice(lastRead + 3, lastRead + 5).sort()).toEqual(['micro-mark', 'micro-read'])
    })
})

describe('T-V2 one end mark per class', () => {
    test('a result that ran writes start then ran with the same ordinal and the heap fields', async () => {
        await addApproved()

        await call('add_two', { a: 1, b: 2 })

        expect(marks).toEqual([
            { call: 1, kind: 0, used: 1000, limit: 4000 },
            { call: 1, kind: 1, used: 1000, limit: 4000 },
        ])
    })

    test.each([
        ['stopped', 2],
        ['time-cap', 3],
        ['memory-cap', 4],
        ['lua-error', 5],
        ['bad-result', 6],
        ['unavailable', 7],
    ] as const)('a host refusal %s writes end kind %i', async (reason, kind) => {
        await addApproved()
        h.handler = async () => ({ kind: 'refused', reason })

        await call('add_two', { a: 1, b: 2 })

        expect(marks.map((mark) => [mark.call, mark.kind])).toEqual([[1, 0], [1, kind]])
    })

    test('a run that rejects writes unavailable, the call still fails as unavailable, and the next call has the next ordinal', async () => {
        await addApproved()
        h.handler = async () => { throw new Error('worker gone') }

        const result = await call('add_two', { a: 1, b: 2 })
        h.handler = null
        await call('add_two', { a: 1, b: 2 })

        expect(result).toEqual({ kind: 'failed', reason: 'unavailable' })
        expect(marks.map((mark) => [mark.call, mark.kind])).toEqual([[1, 0], [1, 7], [2, 0], [2, 1]])
    })
})

describe('T-V3 stops before the start and calls that never run', () => {
    test('a stop before the call is taken writes only the unstarted mark', async () => {
        await addApproved()
        const controller = new AbortController()
        loop = newToolLoop(controller.signal)
        loop.workspace = { id: WS }
        controller.abort()

        const result = await call('add_two', { a: 1, b: 2 })

        expect(result).toEqual({ kind: 'stopped' })
        expect(marks).toEqual([{ call: 0, kind: 8, used: 1000, limit: 4000 }])
        expect(h.runs).toHaveLength(0)
    })

    test('a stop while the call waits for its turn writes only the unstarted mark', async () => {
        await addApproved()
        const controller = new AbortController()
        loop = newToolLoop(controller.signal)
        loop.workspace = { id: WS }

        const pending = call('add_two', { a: 1, b: 2 })
        controller.abort()
        const result = await pending

        expect(result).toEqual({ kind: 'stopped' })
        expect(marks.map((mark) => [mark.call, mark.kind])).toEqual([[0, 8]])
        expect(h.runs).toHaveLength(0)
    })

    test('refused, bad-args, unknown-name and no-workspace calls write nothing', async () => {
        await addApproved()
        expect(m.config.addScript(WS, { ...DRAFT, name: 'unapproved' }, 2).ok).toBe(true)

        expect((await call('add_two', { a: 'x' })).kind).toBe('bad-args')
        expect((await call('nope', {})).kind).toBe('refused')
        expect((await call('unapproved', { a: 1, b: 2 })).kind).toBe('refused')
        loop.workspace = undefined
        expect((await call('add_two', { a: 1, b: 2 })).kind).toBe('refused')

        expect(marks).toEqual([])
        expect(h.runs).toHaveLength(0)
    })
})

describe('T-V4 a failing or missing bridge never changes a call', () => {
    test('with no bridge the call runs and the heap getter is never accessed', async () => {
        await addApproved()
        vi.unstubAllGlobals()
        const getter = vi.fn(() => ({ usedJSHeapSize: 1, jsHeapSizeLimit: 2 }))
        stubHeap(getter)

        const result = await call('add_two', { a: 1, b: 2 })

        expect(result.kind).toBe('ran')
        expect(h.runs).toHaveLength(1)
        expect(getter).not.toHaveBeenCalled()
    })

    test('a throwing mark is swallowed and the call runs', async () => {
        await addApproved()
        throwingMark = true

        const result = await call('add_two', { a: 1, b: 2 })

        expect(result.kind).toBe('ran')
        expect(h.runs).toHaveLength(1)
    })

    test('a throwing heap getter still lets the call reach the run', async () => {
        await addApproved()
        heapGetter = () => { throw new Error('no heap') }

        const result = await call('add_two', { a: 1, b: 2 })

        expect(result.kind).toBe('ran')
        expect(h.runs).toHaveLength(1)
        expect(marks).toEqual([])
    })
})

describe('T-V5 the heap fields', () => {
    test('a missing heap value is sent as -1', async () => {
        await addApproved()
        heapGetter = () => undefined

        await call('add_two', { a: 1, b: 2 })

        expect(marks.map((mark) => [mark.used, mark.limit])).toEqual([[-1, -1], [-1, -1]])
    })
})
