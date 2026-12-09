/**
 * `runScriptCall`: the argument rules and the per-call checks of an approved workspace script, against the real script reader,
 * the real approvals file and the real workspace writers over an in-memory byte store, with a recording host in place of the
 * Worker. Entries come from `addScript` and approvals from `approveScript` at the hash of the reader's copy; raw bytes are
 * used only for approvals files and entries a build of this app cannot write: a newer or damaged approvals file, an entry with
 * a character the reader holds back, and a name a later build reserves.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, type ToolLoopState } from '../../request/toolLoop'
import type { ScriptHost, ScriptRunRequest, ScriptRunResult } from '../script/scriptHost'
import type { ScriptDraft } from '../../utility/workspace/scriptRecords'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    runs: [] as ScriptRunRequest[],
    created: 0,
    /** Answers one host call; the default answers at once. */
    handler: null as null | ((req: ScriptRunRequest) => Promise<ScriptRunResult>),
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
// A later build reserves one more tool name; the real cleaner keeps the names of this build, so `addScript` still writes it.
vi.mock('../../utility/workspace/scriptRecords', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../utility/workspace/scriptRecords')>()
    return { ...actual, BUILT_IN_TOOL_NAMES: new Set([...actual.BUILT_IN_TOOL_NAMES, 'later_builtin']) }
})
vi.mock('../script/scriptHost', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../script/scriptHost')>()
    return {
        ...actual,
        createScriptHost: (): ScriptHost => {
            h.created++
            return {
                run: async (req) => {
                    h.runs.push(req)
                    return h.handler === null ? { kind: 'ok', text: 'three', cut: false } : await h.handler(req)
                },
            }
        },
    }
})
vi.mock('../scriptApprovals', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../scriptApprovals')>()
    return { ...actual, lookupScriptApproval: vi.fn(actual.lookupScriptApproval) }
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
const TYPED: ScriptDraft = {
    name: 'typed',
    description: 'One parameter of each type.',
    input: { type: 'object', properties: { s: { type: 'string' }, i: { type: 'integer' }, n: { type: 'number' }, f: { type: 'boolean' } } },
    source: 'return "x"',
}

let m: Modules
let store: MemoryByteStore
let loop: ToolLoopState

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

function configOf(): unknown {
    return (m.stores.DBState.db.utilityWorkspaces as unknown as Array<{ config?: unknown }>)[0].config
}

function readOf(name: string) {
    const read = m.records.readScripts(configOf()).entries.find((entry) => entry.script?.name === name)
    expect(read, name).toBeDefined()
    return read!
}

/** Adds a script with the real writer and approves it at the hash of the reader's copy of the stored entry. */
async function addApproved(draft: ScriptDraft = DRAFT): Promise<{ id: string, index: number }> {
    expect(m.config.addScript(WS, draft, 1).ok).toBe(true)
    const read = await approve(draft.name)
    return { id: read.script!.id, index: read.index }
}

async function approve(name: string) {
    const read = readOf(name)
    expect(await m.approvals.approveScript(WS, read.script!.id, await m.records.scriptHash(read.script!), 1)).toEqual({ ok: true })
    return read
}

const call = (name: string, args: unknown) => m.tool.runScriptCall(name, args, loop)

beforeEach(async () => {
    store = createMemoryByteStore()
    h.store = store
    h.runs.length = 0
    h.created = 0
    h.handler = null
    await load()
    loop = newToolLoop(new AbortController().signal)
    loop.workspace = { id: WS }
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('the arguments of a call', () => {
    test.each([
        ['an unknown key', { a: 1, b: 2, c: 3 }],
        ['a string for an integer', { a: '1', b: 2 }],
        ['a fraction for an integer', { a: 1.5, b: 2 }],
        ['an unsafe integer', { a: 2 ** 60, b: 2 }],
        ['a missing required key', { a: 1 }],
        ['an array', [1, 2]],
        ['a string', 'a=1'],
        ['a number', 5],
    ])('%s is refused as bad arguments and nothing runs', async (_label, args) => {
        await addApproved()

        const result = await call('add_two', args)

        expect(result.kind).toBe('bad-args')
        expect(h.runs).toHaveLength(0)
    })

    test.each([
        ['a number for a string', { s: 1 }],
        ['a string for a number', { n: '1' }],
        ['NaN for a number', { n: Number.NaN }],
        ['an infinite number', { n: Number.POSITIVE_INFINITY }],
        ['a string for a boolean', { f: 'true' }],
        ['a number for a boolean', { f: 1 }],
        ['null for a string', { s: null }],
    ])('%s is refused as bad arguments and nothing runs', async (_label, args) => {
        await addApproved(TYPED)

        const result = await call('typed', args)

        expect(result.kind).toBe('bad-args')
        expect(h.runs).toHaveLength(0)
    })

    test('arguments over 64 KiB are refused', async () => {
        await addApproved(TYPED)

        const result = await call('typed', { s: 'x'.repeat(70_000) })

        expect(result.kind).toBe('bad-args')
        expect(h.runs).toHaveLength(0)
    })

    test('every type is accepted at its own value', async () => {
        await addApproved(TYPED)

        const result = await call('typed', { s: 'x', i: 3, n: 2.5, f: false })

        expect(result.kind).toBe('ran')
        expect(h.runs[0].args).toEqual({ s: 'x', i: 3, n: 2.5, f: false })
    })

    test.each([undefined, null])('%s for a script with no required key reaches the host as an empty object', async (args) => {
        await addApproved(TYPED)

        const result = await call('typed', args)

        expect(result.kind).toBe('ran')
        expect(h.runs[0].args).toEqual({})
    })

    test('a parameter named __proto__ stays an own key of the host copy', async () => {
        // The writer refuses this key, so the entry is written with a clean name and the stored shape is then edited raw: a
        // stored entry with the key still reads and runs. The approval is created after the edit so its hash covers it.
        const input: ScriptDraft['input'] = { type: 'object', properties: { clean: { type: 'string' } } }
        expect(m.config.addScript(WS, { ...TYPED, name: 'proto', input }, 1).ok).toBe(true)
        const stored = (configOf() as { scripts: { entries: Array<{ input: { properties: object } }> } }).scripts.entries[0]
        delete (stored.input.properties as Record<string, unknown>).clean
        Object.defineProperty(stored.input.properties, '__proto__', { value: { type: 'string' }, enumerable: true, writable: true, configurable: true })
        await approve('proto')

        const result = await call('proto', JSON.parse('{"__proto__":"x"}'))

        expect(result.kind).toBe('ran')
        const args = h.runs[0].args
        expect(Object.hasOwn(args, '__proto__')).toBe(true)
        expect(Object.getPrototypeOf(args)).toBe(Object.prototype)
    })
})

describe('the entry and the approval are checked for every call', () => {
    test.each([
        ['source', { source: 'return "edited"' }],
        ['description', { description: 'Adds two other numbers.' }],
        ['input', { input: { type: 'object', properties: { a: { type: 'integer' }, b: { type: 'integer' } }, required: ['a'] } }],
        ['name', { name: 'renamed' }],
    ] as Array<[string, Partial<ScriptDraft>]>)('W2 a %s edit that lands while the approvals read is held is refused although that read still approves the old hash', async (_field, edit) => {
        const { index } = await addApproved()
        const lookup = vi.mocked(m.approvals.lookupScriptApproval)
        const before = lookup.mock.calls.length
        // The held read answers with the bytes captured before the edit: the old hash is still approved in them.
        const captured = store.files.get(m.approvals.SCRIPT_APPROVALS_KEY)!.slice()
        const original = store.read.bind(store)
        let arrived: () => void = () => { }
        const reached = new Promise<void>((resolve) => { arrived = resolve })
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        let held = false
        vi.spyOn(store, 'read').mockImplementation(async (key) => {
            if (key === m.approvals.SCRIPT_APPROVALS_KEY && !held) {
                held = true
                arrived()
                await gate
                return { bytes: captured.slice(), version: null }
            }
            return original(key)
        })

        const pending = call('add_two', { a: 1, b: 2 })
        await reached
        const expected = (configOf() as { scripts: { entries: unknown[] } }).scripts.entries[index]
        expect(m.config.updateScript(WS, index, expected, { ...DRAFT, ...edit }, 2).ok).toBe(true)
        release()
        const result = await pending

        expect(await lookup.mock.results[before].value).toBe(true)
        expect(result.kind).toBe('refused')
        expect(h.runs).toHaveLength(0)
    })

    test('W3 arguments the caller changes right after the call are not what runs', async () => {
        await addApproved()
        const args = { a: 1, b: 2 }

        const pending = call('add_two', args)
        args.a = 99
        Object.defineProperty(args, 'c', { value: 3, enumerable: true })
        const result = await pending

        expect(result.kind).toBe('ran')
        expect(h.runs[0].args).toEqual({ a: 1, b: 2 })
    })

    test('W0 a script renamed or removed after it was listed is refused', async () => {
        const { index } = await addApproved()
        const expected = (configOf() as { scripts: { entries: unknown[] } }).scripts.entries[index]
        expect(m.config.updateScript(WS, index, expected, { ...DRAFT, name: 'renamed' }, 2).ok).toBe(true)

        expect((await call('add_two', { a: 1, b: 2 })).kind).toBe('refused')

        const renamed = (configOf() as { scripts: { entries: unknown[] } }).scripts.entries[index]
        expect(m.config.removeScript(WS, index, renamed).ok).toBe(true)
        expect((await call('renamed', { a: 1, b: 2 })).kind).toBe('refused')
        expect(h.runs).toHaveLength(0)
    })

    test('a restore seals the approvals: the next call is refused', async () => {
        await addApproved()
        expect((await call('add_two', { a: 1, b: 2 })).kind).toBe('ran')

        await m.approvals.clearScriptApprovalsForRestore()

        expect((await call('add_two', { a: 1, b: 2 })).kind).toBe('refused')
        expect(h.runs).toHaveLength(1)
    })

    test.each([
        ['a newer file', '{"v":2,"approvals":{}}'],
        ['a damaged file', '{'],
    ])('%s approves nothing and keeps its bytes', async (_label, text) => {
        await addApproved()
        const bytes = new TextEncoder().encode(text)
        store.files.set(m.approvals.SCRIPT_APPROVALS_KEY, bytes.slice())

        expect((await call('add_two', { a: 1, b: 2 })).kind).toBe('refused')

        expect(Array.from(store.files.get(m.approvals.SCRIPT_APPROVALS_KEY)!)).toEqual(Array.from(bytes))
        expect(h.runs).toHaveLength(0)
    })

    test('a held entry approved at its own hash is refused', async () => {
        expect(m.config.addScript(WS, DRAFT, 1).ok).toBe(true)
        // No writer of this build produces a held entry: a character the reader holds back is put into the stored source.
        const entries = (configOf() as { scripts: { entries: Array<{ source: string }> } }).scripts.entries
        entries[0].source = `${entries[0].source}‮`
        expect(readOf('add_two').state).toBe('held')
        await approve('add_two')

        expect((await call('add_two', { a: 1, b: 2 })).kind).toBe('refused')
        expect(h.runs).toHaveLength(0)
    })

    test('a name a later build reserves is refused although it was approved', async () => {
        await addApproved({ ...DRAFT, name: 'later_builtin' })

        expect((await call('later_builtin', { a: 1, b: 2 })).kind).toBe('refused')
        expect(h.runs).toHaveLength(0)
    })

    test('an unknown name and a call with no workspace are refused', async () => {
        await addApproved()
        const bare = newToolLoop(null)

        expect((await call('nope', {})).kind).toBe('refused')
        expect((await m.tool.runScriptCall('add_two', { a: 1, b: 2 }, bare)).kind).toBe('refused')
    })
})

describe('calls run one after another', () => {
    test('a revoke while a later call waits for the earlier call is honoured by the later call', async () => {
        const { id } = await addApproved()
        let finish: () => void = () => { }
        h.handler = () => new Promise<ScriptRunResult>((resolve) => { finish = () => resolve({ kind: 'ok', text: 'one', cut: false }) })

        const first = call('add_two', { a: 1, b: 2 })
        await vi.waitFor(() => expect(h.runs).toHaveLength(1))
        h.handler = null
        const second = call('add_two', { a: 3, b: 4 })
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(await m.approvals.revokeScriptApproval(WS, id)).toEqual({ ok: true })
        finish()

        expect((await first).kind).toBe('ran')
        expect((await second).kind).toBe('refused')
        expect(h.runs).toHaveLength(1)
        expect(h.created).toBe(1)
    })

    test('a call that fails does not block the call behind it', async () => {
        await addApproved()
        h.handler = async () => { throw new Error('host failed') }

        const first = await call('add_two', { a: 1, b: 2 })
        h.handler = null
        const second = await call('add_two', { a: 3, b: 4 })

        expect(first).toEqual({ kind: 'failed', reason: 'unavailable' })
        expect(second.kind).toBe('ran')
    })

    test('a call stopped while it waits for its turn does not run', async () => {
        await addApproved()
        const controller = new AbortController()
        const stoppable = newToolLoop(controller.signal)
        stoppable.workspace = { id: WS }
        let finish: () => void = () => { }
        h.handler = () => new Promise<ScriptRunResult>((resolve) => { finish = () => resolve({ kind: 'ok', text: 'one', cut: false }) })

        const first = call('add_two', { a: 1, b: 2 })
        await vi.waitFor(() => expect(h.runs).toHaveLength(1))
        const second = m.tool.runScriptCall('add_two', { a: 3, b: 4 }, stoppable)
        controller.abort()
        finish()

        expect((await first).kind).toBe('ran')
        expect((await second).kind).toBe('stopped')
        expect(h.runs).toHaveLength(1)
    })
})
