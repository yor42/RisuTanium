/**
 * The user's auto-approve choice at the gate and in its file: the real `authorizeToolCall`, grants, choice and approval log
 * over an in-memory byte store, with a stub approver. Ask is the state without a choice, so the Ask rows also stand for an
 * old chat or assistant that never had one.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStepVia } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RunSubject } from '../../chatOrigin'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { AUTO_APPROVE_KEY, effectiveAutoApprove, plainChatKey, readAutoApprove, releaseAutoApprove, resetAutoApproveForTests, setAutoApprove, type AutoApproveMode } from '../autoApprove.svelte'
import { addToolGrant, clearToolGrantsForRestore, lookupToolGrant, resetToolGrantsForTests } from '../toolGrants'
import { allowanceKey, hasAllowance } from '../toolAllowance.svelte'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'

const WS = 'internal:workspace'
const THIRD = 'https://srv.example/mcp'
const STDIO = 'stdio:{"command":"x"}'
const CHAT = { kind: 'chat', id: 'utility:c1' } as const
const ASSISTANT = { kind: 'assistant', id: 'as1' } as const
const WRITE = { path: 'notes.md', text: 'x' }
let store: MemoryByteStore
const vias: ToolStepVia[] = []

function loopFor(controller?: AbortController): ToolLoopState {
    const loop = newToolLoop(controller?.signal ?? null)
    loop.workspace = { id: 'ws1' }
    loop.conversation = { key: CHAT.id, mode: 'utility', assistantId: ASSISTANT.id }
    loop.advertised = new Set(['write_file', 'edit_file', 'delete_file', 'move_file', 'read_file'].map((name) => advertisedToolKey(name, WS))
        .concat(advertisedToolKey('remote_tool', THIRD), advertisedToolKey('t', STDIO)))
    return loop
}
const call = (loop: ToolLoopState, name: string, args: unknown, url = WS) => authorizeToolCall(name, args, { mcpURL: url, toolLoop: loop, onVia: (via) => { vias.push(via) } })
const log = async () => { await flushAudit(); return (await listAudit()).reverse().map((entry) => `${entry.dec}:${entry.src ?? '-'}`) }
const putFile = (value: unknown) => { store.files.set(AUTO_APPROVE_KEY, new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))) }

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    vias.length = 0
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    resetAutoApproveForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(async () => { await flushAudit() })

const CALLS: Array<[string, string, unknown, string, 'file' | 'other']> = [
    ['a workspace write', 'write_file', WRITE, WS, 'file'],
    ['an instruction file write', 'write_file', { path: 'AGENTS.md', text: 'x' }, WS, 'file'],
    ['a workspace delete', 'delete_file', { path: 'notes.md' }, WS, 'file'],
    ['an overwriting move', 'move_file', { from: 'a.md', to: 'b.md', overwrite: true }, WS, 'file'],
    ['a server tool', 'remote_tool', {}, THIRD, 'other'],
    ['a local program tool', 't', {}, STDIO, 'other'],
]

describe('which calls each choice answers', () => {
    test.each(CALLS)('%s: Ask asks, files answers for file changes only, everything answers', async (_label, name, args, url, kind) => {
        const asks = async (mode: AutoApproveMode | null): Promise<number> => {
            h.asked.length = 0
            await setAutoApprove(CHAT, mode)
            expect(await call(loopFor(), name, args, url)).toBeNull()
            return h.asked.length
        }
        expect(await asks(null)).toBe(1)
        expect(await asks('ask')).toBe(1)
        expect(await asks('files')).toBe(kind === 'file' ? 0 : 1)
        expect(await asks('everything')).toBe(0)
        expect(vias).toEqual(['dialog', 'dialog', kind === 'file' ? 'auto' : 'dialog', 'auto'])
    })

    test('an automatic approval saves no permission and is logged as the setting', async () => {
        await setAutoApprove(CHAT, 'files')
        const loop = loopFor()
        await call(loop, 'write_file', WRITE)
        expect(await log()).toEqual(['auto:settings'])
        expect(await lookupToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe('none')
        expect(hasAllowance(loop, allowanceKey('ws1', 'workspace-write'))).toBe(false)
    })

    test('a saved approval still answers first, and a tool that was not offered is still refused', async () => {
        await setAutoApprove(CHAT, 'everything')
        await addToolGrant('ws1', WS, 'write_file')
        await call(loopFor(), 'write_file', WRITE)
        expect(vias).toEqual(['grant'])
        const loop = loopFor()
        loop.advertised = new Set()
        expect(await call(loop, 'delete_file', { path: 'notes.md' })).not.toBeNull()
        expect(h.asked).toHaveLength(0)
    })

    test('a stop while the choice is read runs nothing', async () => {
        await setAutoApprove(CHAT, 'everything')
        const controller = new AbortController()
        const read = store.read.bind(store)
        vi.spyOn(store, 'read').mockImplementation(async (key) => {
            if (key === AUTO_APPROVE_KEY) {
                controller.abort()
            }
            return await read(key)
        })
        expect(await call(loopFor(controller), 'write_file', WRITE)).not.toBeNull()
        expect(vias).toEqual([])
        expect(h.asked).toHaveLength(0)
    })

    test.each(['AGENTS.md', 'other.md'])('arguments rewritten to %s while the choice is read ask instead', async (path) => {
        await setAutoApprove(CHAT, 'everything')
        const args = { path: 'notes.md', text: 'x' }
        const read = store.read.bind(store)
        vi.spyOn(store, 'read').mockImplementation(async (key) => {
            if (key === AUTO_APPROVE_KEY) {
                args.path = path
            }
            return await read(key)
        })
        await call(loopFor(), 'write_file', args)
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
    })
})

describe('whose choice counts', () => {
    test('the chat follows its assistant until it has its own choice, and again once that is removed', async () => {
        await setAutoApprove(ASSISTANT, 'files')
        await call(loopFor(), 'write_file', WRITE)
        await setAutoApprove(CHAT, 'ask')
        await call(loopFor(), 'write_file', WRITE)
        await setAutoApprove(CHAT, null)
        await call(loopFor(), 'write_file', WRITE)
        expect(vias).toEqual(['auto', 'dialog', 'auto'])
    })

    test('another chat, another assistant and a run with no conversation ask', async () => {
        await setAutoApprove(CHAT, 'everything')
        const other = loopFor()
        other.conversation = { key: 'hybrid:c1', mode: 'hybrid', assistantId: 'as2' }
        await call(other, 'write_file', WRITE)
        const none = loopFor()
        none.conversation = undefined
        await call(none, 'write_file', WRITE)
        expect(vias).toEqual(['dialog', 'dialog'])
    })

    test('a helper run follows the run it belongs to', async () => {
        await setAutoApprove(CHAT, 'files')
        const child: ToolLoopState = { ...loopFor(), conversation: undefined, parent: loopFor() }
        await call(child, 'write_file', WRITE)
        expect(vias).toEqual(['auto'])
    })

    test('an ordinary chat follows the choice of its own character and chat only', async () => {
        await setAutoApprove({ kind: 'chat', id: plainChatKey('A', 'c9') }, 'everything')
        const plain = async (chaId: string) => {
            const loop = loopFor()
            loop.conversation = undefined
            const subject = { origin: { chaId, chatId: 'c9' } } as unknown as RunSubject
            await authorizeToolCall('remote_tool', {}, { mcpURL: THIRD, toolLoop: loop, subject, onVia: (via) => { vias.push(via) } })
        }
        await plain('A')
        await plain('B')
        expect(vias).toEqual(['auto', 'dialog'])
    })
})

describe('switching back to Ask', () => {
    test('counts from the next call of the same run', async () => {
        await setAutoApprove(CHAT, 'everything')
        const loop = loopFor()
        await call(loop, 'write_file', WRITE)
        await setAutoApprove(CHAT, 'ask')
        await call(loop, 'write_file', WRITE)
        expect(vias).toEqual(['auto', 'dialog'])
    })

    test('counts at once, before the write lands, and also when the write fails', async () => {
        await setAutoApprove(CHAT, 'everything')
        vi.spyOn(store, 'write').mockImplementation(async (key) => { throw new Error(`disk full: ${key}`) })
        const saving = setAutoApprove(CHAT, 'ask')
        expect(await effectiveAutoApprove(CHAT.id, null)).toBe('ask')
        expect(await saving).toBe('held')
        await call(loopFor(), 'write_file', WRITE)
        expect(vias).toEqual(['dialog'])
    })

    test('quick changes keep the last one', async () => {
        await Promise.all([setAutoApprove(CHAT, 'everything'), setAutoApprove(CHAT, 'files'), setAutoApprove(CHAT, 'ask')])
        resetAutoApproveForTests()
        expect((await readAutoApprove(CHAT.id, null)).chat).toBe('ask')
    })
})

describe('the file', () => {
    test.each<[string, unknown]>([
        ['damaged bytes', '{nope'],
        ['an unknown mode', { v: 1, choices: { 'chat:utility:c1': 'all' } }],
        ['no version', { choices: { 'chat:utility:c1': 'everything' } }],
        ['a newer version', { v: 2, choices: { 'chat:utility:c1': 'everything' } }],
    ])('%s means Ask', async (_label, value) => {
        putFile(value)
        await call(loopFor(), 'write_file', WRITE)
        expect(vias).toEqual(['dialog'])
    })

    test('a file that cannot be read means Ask', async () => {
        await setAutoApprove(CHAT, 'everything')
        const read = store.read.bind(store)
        vi.spyOn(store, 'read').mockImplementation(async (key) => {
            if (key === AUTO_APPROVE_KEY) {
                throw new Error('unreadable')
            }
            return await read(key)
        })
        await call(loopFor(), 'write_file', WRITE)
        expect(vias).toEqual(['dialog'])
    })

    test('a newer file is never overwritten; the choice holds for this session', async () => {
        putFile({ v: 2, choices: {} })
        const before = store.files.get(AUTO_APPROVE_KEY)
        expect(await setAutoApprove(CHAT, 'files')).toBe('held')
        expect(store.files.get(AUTO_APPROVE_KEY)).toEqual(before)
        expect(await effectiveAutoApprove(CHAT.id, null)).toBe('files')
    })

    test('an Ask that could not be saved still holds after a restore that stopped because nothing can be written', async () => {
        await setAutoApprove(CHAT, 'everything')
        vi.spyOn(store, 'write').mockImplementation(async (key) => { throw new Error(`disk full: ${key}`) })
        expect(await setAutoApprove(CHAT, 'ask')).toBe('held')
        expect((await clearToolGrantsForRestore()).ok).toBe(false)
        expect(await effectiveAutoApprove(CHAT.id, null)).toBe('ask')
    })

    test('a restore or import empties it, and a choice made meanwhile is not taken', async () => {
        await setAutoApprove(CHAT, 'everything')
        await setAutoApprove(ASSISTANT, 'files')
        await clearToolGrantsForRestore()
        expect(await setAutoApprove(CHAT, 'everything')).toBe('refused')
        expect(await effectiveAutoApprove(CHAT.id, ASSISTANT.id)).toBe('ask')
        releaseAutoApprove()
        expect(await effectiveAutoApprove(CHAT.id, ASSISTANT.id)).toBe('ask')
        expect(JSON.parse(new TextDecoder().decode(store.files.get(AUTO_APPROVE_KEY)))).toEqual({ v: 1, choices: {} })
    })
})
