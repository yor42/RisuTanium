/**
 * The listing of a workspace's approved scripts (`listWorkspaceScriptTools`): a script is offered only when its entry reads `ok`,
 * its name is not a built-in tool name, and the approvals file, read now, holds the hash of the entry as stored. Entries come
 * from `addScript`, approvals from `approveScript` at the hash of the reader's copy, over an in-memory byte store. Raw writes
 * are used only for what a build of this app cannot write: a newer or damaged approvals file, a newer or damaged block, a
 * held entry, a name a later build reserves, and more entries than this build's write cap.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import type { ScriptDraft } from '../workspace/scriptRecords'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
// A later build reserves one more tool name; the real cleaner keeps the names of this build, so `addScript` still writes it.
vi.mock('../workspace/scriptRecords', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../workspace/scriptRecords')>()
    return { ...actual, BUILT_IN_TOOL_NAMES: new Set([...actual.BUILT_IN_TOOL_NAMES, 'later_builtin']) }
})

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import { approveScript, clearScriptApprovalsForRestore, resetScriptApprovalsForTests, SCRIPT_APPROVALS_KEY } from '../../mcp/scriptApprovals'
import { addScript, updateScript } from '../workspace/workspaceConfig'
import { readScripts, scriptHash } from '../workspace/scriptRecords'
import { listWorkspaceScriptTools, SCRIPT_TOOLS_PER_RUN } from '../runScriptTools'

const WS = 'w'
const DRAFT: ScriptDraft = {
    name: 'add_two',
    description: 'Adds two numbers.',
    input: { type: 'object', properties: { a: { type: 'integer' }, b: { type: 'integer' } }, required: ['a', 'b'] },
    source: 'local args = ...\nreturn tostring(args.a + args.b)',
}

let store: MemoryByteStore

type StoredScripts = { v: number, entries: Array<Record<string, unknown>> }

const configOf = (): { scripts?: StoredScripts | string } => (DBState.db.utilityWorkspaces as unknown as Array<{ config: { scripts?: StoredScripts | string } }>)[0].config
const storedScripts = (): StoredScripts => configOf().scripts as StoredScripts
const approvalReads = (): number => store.reads.filter((key) => key === SCRIPT_APPROVALS_KEY).length

function readOf(name: string) {
    const read = readScripts(configOf()).entries.find((entry) => entry.script?.name === name)
    expect(read, name).toBeDefined()
    return read!
}

async function approve(name: string, workspaceId = WS): Promise<string> {
    const read = readOf(name)
    expect(await approveScript(workspaceId, read.script!.id, await scriptHash(read.script!), 1)).toEqual({ ok: true })
    return read.script!.id
}

async function addApproved(draft: ScriptDraft = DRAFT): Promise<string> {
    expect(addScript(WS, draft, 1).ok).toBe(true)
    return await approve(draft.name)
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetScriptApprovalsForTests()
    DBState.db = { utilityWorkspaces: [{ id: WS, name: 'WS', createdAt: 1, files: [] }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('what a run offers', () => {
    test('an approved ok script is offered with its name, description, schema and the script client', async () => {
        await addApproved()

        const listing = await listWorkspaceScriptTools(WS)

        expect(listing.tools).toEqual([{ name: 'add_two', description: 'Adds two numbers.', inputSchema: DRAFT.input, mcpURL: 'internal:script' }])
        expect([...listing.names]).toEqual(['add_two'])
    })

    test('an unapproved script, one approved under another workspace and one edited after its approval are not offered', async () => {
        expect(addScript(WS, DRAFT, 1).ok).toBe(true)
        expect((await listWorkspaceScriptTools(WS)).tools).toEqual([])

        await approve('add_two', 'other')
        expect((await listWorkspaceScriptTools(WS)).tools).toEqual([])

        const id = await approve('add_two')
        expect((await listWorkspaceScriptTools(WS)).tools).toHaveLength(1)
        const expected = storedScripts().entries[0]
        const oldHash = await scriptHash(readOf('add_two').script!)
        expect(updateScript(WS, 0, expected, { ...DRAFT, source: 'return "edited"' }, 2).ok).toBe(true)
        // The edit's own revoke is best effort: an approval at the old hash is put back to show the hash alone refuses it.
        await vi.waitFor(async () => expect(await listWorkspaceScriptTools(WS)).toMatchObject({ tools: [] }))
        expect(await approveScript(WS, id, oldHash, 3)).toEqual({ ok: true })

        expect((await listWorkspaceScriptTools(WS)).tools).toEqual([])
    })

    test.each([
        ['a newer block', (): void => { storedScripts().v = 2 }],
        ['a damaged block', (): void => { configOf().scripts = 'damaged' }],
        ['a damaged entry', (): void => { delete storedScripts().entries[0].source }],
        ['an unreadable config', (): void => { (DBState.db.utilityWorkspaces as unknown as Array<{ config: unknown }>)[0].config = 5 }],
    ])('%s is not offered although it was approved before', async (_label, damage) => {
        await addApproved()
        damage()

        expect((await listWorkspaceScriptTools(WS)).tools).toEqual([])
    })

    test('a held entry approved at its own hash is not offered', async () => {
        expect(addScript(WS, DRAFT, 1).ok).toBe(true)
        // No writer of this build produces a held entry: a character the reader holds back is put into the stored source.
        storedScripts().entries[0].source = `${String(storedScripts().entries[0].source)}‮`
        expect(readOf('add_two').state).toBe('held')
        await approve('add_two')

        const listing = await listWorkspaceScriptTools(WS)

        expect(listing.tools).toEqual([])
        expect(listing.names.size).toBe(0)
    })

    test('a name a later build reserves, and a name of this build, are not offered although approved', async () => {
        await addApproved({ ...DRAFT, name: 'later_builtin' })
        await addApproved({ ...DRAFT, name: 'other_tool' })
        // A name this build refuses to write, put into the stored entry as a later or hand-edited block could.
        storedScripts().entries[1].name = 'read_file'
        await approve('read_file')

        const listing = await listWorkspaceScriptTools(WS)

        expect([...listing.names]).toEqual([])
    })

    test('a restore seal, a newer approvals file and a damaged approvals file offer nothing', async () => {
        await addApproved()
        const approved = store.files.get(SCRIPT_APPROVALS_KEY)!.slice()

        store.files.set(SCRIPT_APPROVALS_KEY, new TextEncoder().encode('{"v":2,"approvals":{}}'))
        expect((await listWorkspaceScriptTools(WS)).tools).toEqual([])
        store.files.set(SCRIPT_APPROVALS_KEY, new TextEncoder().encode('{'))
        expect((await listWorkspaceScriptTools(WS)).tools).toEqual([])
        store.files.set(SCRIPT_APPROVALS_KEY, approved)
        expect((await listWorkspaceScriptTools(WS)).tools).toHaveLength(1)
        await clearScriptApprovalsForRestore()
        expect((await listWorkspaceScriptTools(WS)).tools).toEqual([])
    })

    test('no more than the cap are offered when a block holds more entries than this build writes', async () => {
        for (let index = 0; index < SCRIPT_TOOLS_PER_RUN; index++) {
            await addApproved({ ...DRAFT, name: `tool_${index}` })
        }
        // A later build writes a larger block: a 17th entry is appended raw and approved at the hash of the reader's copy.
        const seventeenth = { ...storedScripts().entries[0], id: 'zzzzzzzz', name: 'tool_extra' }
        storedScripts().entries.push(seventeenth)
        await approve('tool_extra')
        expect(readScripts(configOf()).entries).toHaveLength(SCRIPT_TOOLS_PER_RUN + 1)

        const listing = await listWorkspaceScriptTools(WS)

        expect(listing.tools).toHaveLength(SCRIPT_TOOLS_PER_RUN)
        expect(listing.names.has('tool_extra')).toBe(false)
    })

    test('a throwing approvals read and a throwing workspace list give an empty result and no rejection', async () => {
        await addApproved()
        store.failRead = (key) => key === SCRIPT_APPROVALS_KEY ? new Error('read failed') : null
        expect((await listWorkspaceScriptTools(WS)).tools).toEqual([])
        store.failRead = null

        const db = DBState.db as unknown as Record<string, unknown>
        Object.defineProperty(db, 'utilityWorkspaces', { get: () => { throw new Error('hostile') }, configurable: true })
        const listing = await listWorkspaceScriptTools(WS)

        expect(listing.tools).toEqual([])
        expect(listing.names.size).toBe(0)
    })

    test('names holds only the offered scripts: an unapproved script reserves nothing', async () => {
        expect(addScript(WS, { ...DRAFT, name: 'fetch_x' }, 1).ok).toBe(true)
        await addApproved()

        const listing = await listWorkspaceScriptTools(WS)

        expect([...listing.names]).toEqual(['add_two'])
    })
})

describe('a workspace that has nothing to offer reads no approvals', () => {
    test('a workspace without scripts, an unknown workspace and a block with only a held entry make no approvals read', async () => {
        expect(await listWorkspaceScriptTools(WS)).toEqual({ tools: [], names: new Set(), notices: [] })
        expect(await listWorkspaceScriptTools('missing')).toEqual({ tools: [], names: new Set(), notices: [] })

        expect(addScript(WS, DRAFT, 1).ok).toBe(true)
        storedScripts().entries[0].source = `${String(storedScripts().entries[0].source)}‮`
        expect(await listWorkspaceScriptTools(WS)).toEqual({ tools: [], names: new Set(), notices: [] })

        expect(approvalReads()).toBe(0)
    })
})

describe('the notice for an approvals file that keeps every script from being offered', () => {
    const NEWER = '{"v":2,"approvals":{}}'
    const put = (text: string): void => { store.files.set(SCRIPT_APPROVALS_KEY, new TextEncoder().encode(text)) }

    test.each([
        ['a damaged file', '{', 'corrupt'],
        ['a newer file', NEWER, 'newer'],
    ] as const)('an ok, unreserved, unique script and %s give exactly one notice', async (_label, bytes, status) => {
        expect(addScript(WS, DRAFT, 1).ok).toBe(true)
        put(bytes)

        const listing = await listWorkspaceScriptTools(WS)

        expect(listing.tools).toEqual([])
        expect(listing).toMatchObject({ notices: [{ key: `scriptApprovals:${status}` }] })
        expect(listing.notices).toHaveLength(1)
        expect(listing.notices[0].text).toBe(language.utility.scripts.notice[status])
    })

    test('a script offered, an ok file, no file, a seal and a failed read give no notice', async () => {
        await addApproved()
        expect((await listWorkspaceScriptTools(WS)).notices).toEqual([])

        // An offered listing makes one approvals read for its one candidate and no status read.
        const before = approvalReads()
        await listWorkspaceScriptTools(WS)
        expect(approvalReads() - before).toBe(1)

        store.files.delete(SCRIPT_APPROVALS_KEY)
        expect((await listWorkspaceScriptTools(WS)).notices).toEqual([])
        put('{"v":1,"approvals":{}}')
        expect((await listWorkspaceScriptTools(WS)).notices).toEqual([])

        store.failRead = (key) => key === SCRIPT_APPROVALS_KEY ? new Error('read failed') : null
        expect((await listWorkspaceScriptTools(WS)).notices).toEqual([])
        store.failRead = null

        put('{')
        await clearScriptApprovalsForRestore()
        expect((await listWorkspaceScriptTools(WS)).notices).toEqual([])
    })

    test('a workspace with only held, reserved, newer or duplicate-name entries, or none, gives no notice', async () => {
        put('{')
        expect((await listWorkspaceScriptTools(WS)).notices).toEqual([])

        expect(addScript(WS, DRAFT, 1).ok).toBe(true)
        storedScripts().entries[0].source = `${String(storedScripts().entries[0].source)}\u202E`
        expect((await listWorkspaceScriptTools(WS)).notices).toEqual([])

        storedScripts().entries[0].source = 'return 1'
        storedScripts().entries[0].name = 'read_file'
        expect((await listWorkspaceScriptTools(WS)).notices).toEqual([])

        storedScripts().entries[0].name = 'add_two'
        storedScripts().entries.push({ ...storedScripts().entries[0], id: 'zzzzzzzz' })
        expect((await listWorkspaceScriptTools(WS)).notices).toEqual([])

        storedScripts().entries.pop()
        storedScripts().entries[0].extra = true
        expect((await listWorkspaceScriptTools(WS)).notices).toEqual([])
    })
})
