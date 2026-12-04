/**
 * The v2 grants at the tool gate (MC-7195, MC-7197): the real `authorizeToolCall` and the real grants store over an
 * in-memory byte store with a stub approver, bytes written like the real encoders. (N) = new-rule test proven by mutants;
 * (G) = compatibility guard that passes before and after.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from 'src/ts/stores.svelte'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as Array<{ tool: string, url: string, view?: { offerAlways: boolean, offerServer?: boolean } }>,
    answer: 'once' as ToolDecision,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))

import { authorizeToolCall } from '../toolAuthorize'
import { listToolGrants, resetToolGrantsForTests } from '../toolGrants'
import { addServerConversationGrant, hasServerConversationGrant, noteActiveConversation, noteVisibleChat, resetServerChatGrantsForTests } from '../serverChatGrants.svelte'

const WS = 'internal:workspace'
const KEY = 'consent/workspace-tool-grants.json'
const HTTP = 'https://mcp.example.invalid/rpc'
const STDIO = 'stdio:{"command":"fake-server"}'
let store: MemoryByteStore

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

function workspaceLoop(): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.advertised = new Set(['write_file', 'edit_file', 'delete_file', 'move_file'].map(name => advertisedToolKey(name, WS)))
    return loop
}

const call = (name: string, args: unknown) => authorizeToolCall(name, args, { mcpURL: WS, toolLoop: workspaceLoop() })

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    resetToolGrantsForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('a v1 file at the gate (TS-10)', () => {
    // v1 as the shipped encoder wrote it.
    const v1 = () => encode({ v: 1, grants: { ws1: { write_file: { at: 1 }, move_file: { at: 2 } } } })

    test('(G) an ordinary write and an ordinary move are covered; an overwriting move still asks and is not offered always', async () => {
        store.files.set(KEY, v1())

        expect(await call('write_file', { path: 'a.txt', text: 'x' })).toBeNull()
        expect(await call('move_file', { from: 'a.txt', to: 'b.txt' })).toBeNull()
        expect(h.asked).toEqual([])

        await call('move_file', { from: 'a.txt', to: 'b.txt', overwrite: true })
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.offerAlways).toBe(false)
    })

    test('(N) a v1 grant of an instruction-file write does not cover it', async () => {
        store.files.set(KEY, v1())
        await call('write_file', { path: 'AGENTS.md', text: 'x' })
        expect(h.asked).toHaveLength(1)
    })
})

describe('stale grants and escalated calls at the gate (TS-22)', () => {
    test('(N) an expired grant asks, offers always, is listed as stale, and a new always replaces it', async () => {
        store.files.set(KEY, encode({ v: 2, grants: { ws1: { [WS]: { write_file: { at: 1, cap: 'workspace-write', exp: Date.now() - 1000 } } } } }))

        h.answer = 'always'
        expect(await call('write_file', { path: 'a.txt', text: 'x' })).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.offerAlways).toBe(true)

        expect((await listToolGrants()).map(row => row.status)).toEqual(['active'])
        h.answer = 'deny'
        expect(await call('write_file', { path: 'b.txt', text: 'y' })).toBeNull()
        expect(h.asked).toHaveLength(1)
    })

    test('(N) a grant whose class differs from the base class now asks and stays listed as stale', async () => {
        store.files.set(KEY, encode({ v: 2, grants: { ws1: { [WS]: { write_file: { at: 1, cap: 'workspace-delete', exp: null } } } } }))

        await call('write_file', { path: 'a.txt', text: 'x' })

        expect(h.asked).toHaveLength(1)
        expect((await listToolGrants()).map(row => row.status)).toEqual(['stale'])
    })

    test('(N) an escalated call prompts and leaves the row active with its bytes unchanged', async () => {
        const original = encode({ v: 2, grants: { ws1: { [WS]: { write_file: { at: 1, cap: 'workspace-write', exp: null } } } } })
        store.files.set(KEY, original.slice())

        await call('write_file', { path: 'AGENTS.md', text: 'x' })
        h.answer = 'always'
        await call('write_file', { path: 'sub/SKILL.md', text: 'x' })

        expect(h.asked).toHaveLength(2)
        expect(h.asked.every(request => request.view?.offerAlways === false)).toBe(true)
        expect((await listToolGrants()).map(row => row.status)).toEqual(['active'])
        expect(store.files.get(KEY)).toEqual(original)
        expect(store.writes).toEqual([])
        // The ordinary call is still covered.
        expect(await call('write_file', { path: 'notes.md', text: 'x' })).toBeNull()
        expect(h.asked).toHaveLength(2)
    })
})

describe('a server grant for a conversation (TS-6)', () => {
    const loopFor = (key: string | undefined): ToolLoopState => {
        const loop = newToolLoop(null)
        if (key !== undefined) {
            loop.conversation = { key, mode: 'utility' }
        }
        return loop
    }
    const run = (url: string, name: string, loop: ToolLoopState) => authorizeToolCall(name, {}, { mcpURL: url, toolLoop: loop })

    test.each([['a third-party http server', HTTP], ['a stdio server', STDIO]])('(N) %s: offered for the active conversation, then covered for it', async (_label, url) => {
        noteActiveConversation('utility:c1')
        h.answer = 'server'

        expect(await run(url, 'any_tool', loopFor('utility:c1'))).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.offerServer).toBe(true)

        h.answer = 'deny'
        expect(await run(url, 'other_tool', loopFor('utility:c1'))).toBeNull()
        expect(h.asked).toHaveLength(1)
    })

    test('(N) the grant is for that server only', async () => {
        noteActiveConversation('utility:c1')
        h.answer = 'server'
        await run(HTTP, 'any_tool', loopFor('utility:c1'))

        await run(STDIO, 'any_tool', loopFor('utility:c1'))

        expect(h.asked).toHaveLength(2)
    })

    test('(N) a second conversation asks again', async () => {
        noteActiveConversation('utility:c1')
        h.answer = 'server'
        await run(HTTP, 'any_tool', loopFor('utility:c1'))

        noteActiveConversation('utility:c2')
        await run(HTTP, 'any_tool', loopFor('utility:c2'))

        expect(h.asked).toHaveLength(2)
        expect(hasServerConversationGrant('utility:c1', HTTP)).toBe(false)
    })

    test('(N) a run whose key is not the active conversation is not offered a server option, and a server answer is a denial recording nothing', async () => {
        noteActiveConversation('utility:c1')
        h.answer = 'server'

        const result = await run(HTTP, 'any_tool', loopFor('utility:other'))

        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: any_tool' })
        expect(h.asked[0].view?.offerServer ?? false).toBe(false)
        expect(addServerConversationGrant('utility:other', HTTP)).toBe(false)
    })

    test('(N) no key and no chat origin: no server option, and a server answer is a denial', async () => {
        h.answer = 'server'

        const result = await run(HTTP, 'any_tool', loopFor(undefined))

        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: any_tool' })
        expect(h.asked[0].view).toBeUndefined()
    })

    test('(N) leaving the conversation, or any change of the active conversation, ends the grant', async () => {
        noteActiveConversation('utility:c1')
        h.answer = 'server'
        await run(HTTP, 'any_tool', loopFor('utility:c1'))

        noteActiveConversation(null)
        noteActiveConversation('utility:c1')
        h.answer = 'once'
        await run(HTTP, 'any_tool', loopFor('utility:c1'))

        expect(h.asked).toHaveLength(2)
    })

    test('(N) the conversation grant is never persisted', async () => {
        noteActiveConversation('utility:c1')
        h.answer = 'server'
        await run(HTTP, 'any_tool', loopFor('utility:c1'))

        expect(store.writes).toEqual([])
    })

    test('(G) a run with a chat origin and no conversation keeps the chat-on-screen grant', async () => {
        noteVisibleChat('cha:chat')
        h.answer = 'server'
        const loop = newToolLoop(null)
        const subject = { origin: { chaId: 'cha', chatId: 'chat' } } as never

        expect(await authorizeToolCall('any_tool', {}, { mcpURL: HTTP, toolLoop: loop, subject })).toBeNull()
        h.answer = 'deny'
        expect(await authorizeToolCall('other_tool', {}, { mcpURL: HTTP, toolLoop: loop, subject })).toBeNull()

        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.offerServer).toBe(true)
    })

    test('(N) a conversation run is not covered by the chat grant of its origin', async () => {
        noteVisibleChat('cha:chat')
        h.answer = 'server'
        const subject = { origin: { chaId: 'cha', chatId: 'chat' } } as never
        await authorizeToolCall('any_tool', {}, { mcpURL: HTTP, toolLoop: newToolLoop(null), subject })

        noteActiveConversation('utility:c1')
        const loop = loopFor('utility:c1')
        await authorizeToolCall('any_tool', {}, { mcpURL: HTTP, toolLoop: loop, subject })

        expect(h.asked).toHaveLength(2)
    })
})
