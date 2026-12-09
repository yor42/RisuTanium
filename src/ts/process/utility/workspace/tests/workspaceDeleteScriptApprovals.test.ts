/**
 * Deleting a workspace through the model takes its script approvals with it, and no other workspace's; a newer or corrupt
 * approvals file is left as it is and the delete still completes. The real model, the real mutators and the real approvals
 * store over an in-memory byte store. The delete and the script mutators call the approvals store without waiting, so every
 * approvals assertion first awaits a call on the approvals chain (`removeWorkspaceScriptApprovals('zz')`), which settles only
 * after every step queued before it.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selectedCharID: { subscribe: () => () => { } } }))

import { DBState } from 'src/ts/stores.svelte'
import type { Database } from 'src/ts/storage/database.svelte'
import { approveScript, removeWorkspaceScriptApprovals, resetScriptApprovalsForTests, SCRIPT_APPROVALS_KEY } from 'src/ts/process/mcp/scriptApprovals'
import { addScript, removeScript } from '../workspaceConfig'
import { createWorkspace, deleteWorkspace, deleteWorkspaceSettled } from '../workspaceModel.svelte'

const HASH = '931b725c0952f3f44273d527d98dfde14d8b9e93ae8389759bba6442c824a82f'
const OTHER = 'a'.repeat(64)
const AT = 1700000000000
const flush = async (): Promise<boolean> => await removeWorkspaceScriptApprovals('zz')

let store: MemoryByteStore
const bytes = (): number[] => Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)
const approvalWrites = (from: number): string[] => store.writes.slice(from).filter(key => key === SCRIPT_APPROVALS_KEY)
const stored = (): { approvals: Record<string, Record<string, unknown>> } => JSON.parse(new TextDecoder().decode(store.files.get(SCRIPT_APPROVALS_KEY)!))

const NEWER = new TextEncoder().encode(`{"v":2,"approvals":{"ws1":{"aaaaaaaa":{"hash":"${HASH}","at":${AT}}}}}`)
const CORRUPT: [string, Uint8Array][] = [
    ['broken json', new TextEncoder().encode('{')],
    ['an array', new TextEncoder().encode('[]')],
    ['approvals as an array', new TextEncoder().encode('{"v":1,"approvals":[]}')],
    ['a non-object workspace value', new TextEncoder().encode(`{"v":1,"approvals":{"ws1":"x"}}`)],
    ['invalid UTF-8', new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])],
]

function twoWorkspaces(): { a: string, b: string } {
    const env = { now: () => 1, newId: (() => { let n = 0; return () => `ws${++n}` })() }
    return { a: createWorkspace('A', env), b: createWorkspace('B', env) }
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetScriptApprovalsForTests()
    DBState.db = {} as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('deleteWorkspace and the script approvals', () => {
    test('removes the deleted workspace\'s approvals and keeps the others', async () => {
        const { a, b } = twoWorkspaces()
        await approveScript(a, 'aaaaaaaa', HASH, AT)
        await approveScript(b, 'aaaaaaaa', HASH, AT)
        const otherBefore = JSON.stringify(stored().approvals[b])

        expect(deleteWorkspace(a)).toBe(true)
        expect(await flush()).toBe(true)

        expect(Object.hasOwn(stored().approvals, a)).toBe(false)
        expect(JSON.stringify(stored().approvals[b])).toBe(otherBefore)
    })

    test('a newer file stays as it is and the delete completes', async () => {
        const { a } = twoWorkspaces()
        store.files.set(SCRIPT_APPROVALS_KEY, NEWER)
        const n = store.writes.length

        expect(await deleteWorkspaceSettled(a)).toBe(true)
        expect(await flush()).toBe(false)

        expect(DBState.db.utilityWorkspaces?.some(workspace => workspace.id === a)).toBe(false)
        expect(bytes()).toEqual(Array.from(NEWER))
        expect(approvalWrites(n)).toEqual([])
    })

    test.each(CORRUPT)('a corrupt file (%s) stays as it is and the delete completes', async (_name, content) => {
        const { a } = twoWorkspaces()
        store.files.set(SCRIPT_APPROVALS_KEY, content)
        const n = store.writes.length

        expect(await deleteWorkspaceSettled(a)).toBe(true)
        expect(await flush()).toBe(false)

        expect(DBState.db.utilityWorkspaces?.some(workspace => workspace.id === a)).toBe(false)
        expect(bytes()).toEqual(Array.from(content))
        expect(approvalWrites(n)).toEqual([])
    })

    test('an absent file stays absent', async () => {
        const { a } = twoWorkspaces()

        expect(deleteWorkspace(a)).toBe(true)
        expect(await flush()).toBe(true)

        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
        expect(approvalWrites(0)).toEqual([])
    })
})

describe('removeScript and a newer or corrupt approvals file', () => {
    function oneScript(): { id: string, entry: unknown } {
        const { a } = twoWorkspaces()
        expect(addScript(a, {
            name: 'add_two', description: 'Adds.', input: { type: 'object', properties: {} }, source: 'return 1',
        }, AT)).toEqual({ ok: true })
        const config = DBState.db.utilityWorkspaces?.find(workspace => workspace.id === a)?.config as unknown as { scripts: { entries: unknown[] } }
        return { id: a, entry: JSON.parse(JSON.stringify(config.scripts.entries[0])) }
    }

    test.each<[string, Uint8Array]>([['a newer file', NEWER], ...CORRUPT])('over %s the entry is removed, the approvals bytes are kept and nothing is written', async (_name, content) => {
        const { id, entry } = oneScript()
        store.files.set(SCRIPT_APPROVALS_KEY, content)
        const n = store.writes.length

        expect(removeScript(id, 0, entry)).toEqual({ ok: true })
        expect(await flush()).toBe(false)

        const config = DBState.db.utilityWorkspaces?.find(workspace => workspace.id === id)?.config as unknown as { scripts: { entries: unknown[] } }
        expect(config.scripts.entries).toEqual([])
        expect(bytes()).toEqual(Array.from(content))
        expect(approvalWrites(n)).toEqual([])
    })

    test('over an ok file the removed script\'s approval goes and another workspace\'s stays', async () => {
        const { id, entry } = oneScript()
        const scriptId = (entry as { id: string }).id
        await approveScript(id, scriptId, OTHER, AT)
        await approveScript('elsewhere', scriptId, OTHER, AT)

        expect(removeScript(id, 0, entry)).toEqual({ ok: true })
        expect(await flush()).toBe(true)

        expect(Object.keys(stored().approvals)).toEqual(['elsewhere'])
    })
})
