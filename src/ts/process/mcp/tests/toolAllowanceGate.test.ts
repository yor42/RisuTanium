/**
 * "Allow for this reply" at the gate (#1265 S3, MC-7192): the real `authorizeToolCall` with the real grants store over an
 * in-memory byte store, the real allowance module, a stub approver and a run state built like the Utility run owner
 * builds it. An allowance covers write and delete of the run's own workspace for that run's state only; the run answer is
 * honoured only when the dialog offered it.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStepVia } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    beforeAnswer: null as (() => void) | null,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        h.beforeAnswer?.()
        return h.answer
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { resetToolGrantsForTests, revokeAllToolGrants, revokeToolGrant, addToolGrant } from '../toolGrants'
import { allowanceClasses, allowanceKey, bumpAllowanceEpoch, endAllowance, grantAllowance, hasAllowance } from '../toolAllowance.svelte'
import { noteActiveConversation, resetServerChatGrantsForTests } from '../serverChatGrants.svelte'

const WS = 'internal:workspace'
const THIRD = 'https://srv.example/mcp'
const ALL = ['list_files', 'read_file', 'write_file', 'edit_file', 'delete_file', 'move_file', 'new_tool']

function loopFor(workspaceId: string | null, controller?: AbortController): ToolLoopState {
    const loop = newToolLoop(controller?.signal ?? null)
    if (workspaceId !== null) {
        loop.workspace = { id: workspaceId }
    }
    loop.advertised = new Set([...ALL.map(name => advertisedToolKey(name, WS)), advertisedToolKey('remote_tool', THIRD)])
    return loop
}

const vias: ToolStepVia[] = []
const call = (loop: ToolLoopState, name: string, args: unknown, url = WS) =>
    authorizeToolCall(name, args, { mcpURL: url, toolLoop: loop, onVia: via => { vias.push(via) } })

const WRITE = { path: 'notes.md', text: 'x' }

beforeEach(() => {
    h.store = createMemoryByteStore()
    h.asked.length = 0
    h.answer = 'once'
    h.beforeAnswer = null
    vias.length = 0
    resetToolGrantsForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }, { id: 'ws2' }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('a run answer creates an allowance for that run (TS-11)', () => {
    test('the next write and edit skip the dialog, with via run', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        expect(await call(loop, 'write_file', WRITE)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
        h.answer = 'deny'

        expect(await call(loop, 'write_file', { path: 'other.md', text: 'y' })).toBeNull()
        expect(await call(loop, 'edit_file', { path: 'other.md', old_text: 'a', new_text: 'b' })).toBeNull()

        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog', 'run', 'run'])
    })

    test('the dialog offers run with the class named, and never offers run and server together', async () => {
        const loop = loopFor('ws1')
        await call(loop, 'write_file', WRITE)
        await call(loop, 'delete_file', { path: 'a.md' })
        await call(loop, 'remote_tool', {}, THIRD)

        expect(h.asked[0].view).toMatchObject({ offerRun: true, runClass: 'workspace-write' })
        expect(h.asked[1].view).toMatchObject({ offerRun: true, runClass: 'workspace-delete' })
        for (const request of h.asked) {
            expect(request.view?.offerRun === true && request.view?.offerServer === true).toBe(false)
        }
    })

    test('an instruction-file write, an overwriting move and a delete after a writes allowance still prompt', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'write_file', WRITE)
        h.answer = 'once'
        h.asked.length = 0

        await call(loop, 'write_file', { path: 'AGENTS.md', text: 'x' })
        await call(loop, 'move_file', { from: 'a.md', to: 'b.md', overwrite: true })
        await call(loop, 'delete_file', { path: 'a.md' })

        expect(h.asked).toHaveLength(3)
        expect(h.asked[0].view?.instructionTarget).toBe(true)
        expect(h.asked.map(request => request.view?.offerRun)).toEqual([undefined, undefined, true])
    })

    test('a second run state, another workspace and an ended allowance are not covered', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'write_file', WRITE)
        h.answer = 'once'
        h.asked.length = 0

        await call(loopFor('ws1'), 'write_file', WRITE)
        expect(h.asked).toHaveLength(1)

        // The allowance of ws1 does not cover a call that names ws2 (the key carries the workspace).
        expect(hasAllowance(loop, allowanceKey('ws2', 'workspace-write'))).toBe(false)
        const other = loopFor('ws1')
        grantAllowance(other, allowanceKey('ws1', 'workspace-write'))
        other.workspace = { id: 'ws2' }
        await call(other, 'write_file', WRITE)
        expect(h.asked).toHaveLength(2)

        endAllowance(loop)
        await call(loop, 'write_file', WRITE)
        expect(h.asked).toHaveLength(3)
    })

    test.each([
        ['a denied tool name', { v: 1, denyTools: ['write_file'] }, { path: 'a.md', text: 'x' }],
        ['a denied class', { v: 1, denyTools: ['workspace-write'] }, { path: 'a.md', text: 'x' }],
        ['a deny path', { v: 1, denyPaths: ['secret/**'] }, { path: 'secret/a.md', text: 'x' }],
    ])('(F1) %s refuses even while a writes allowance is live: deny-list content, no dialog, no via', async (_label, config, args) => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'write_file', WRITE)
        expect(allowanceClasses(loop)).toEqual(['workspace-write'])
        DBState.db = { utilityWorkspaces: [{ id: 'ws1', config }, { id: 'ws2' }] } as unknown as Database
        h.asked.length = 0
        vias.length = 0

        const result = await call(loop, 'write_file', args)

        expect(result).toEqual([{ type: 'text', text: 'Tool write_file is not allowed in this workspace.' }])
        expect(h.asked).toEqual([])
        expect(vias).toEqual([])
    })

    test('(F2) a delete answer covers deletes only: a write prompts afterwards, a second delete does not', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'delete_file', { path: 'a.md' })
        expect(allowanceClasses(loop)).toEqual(['workspace-delete'])
        h.answer = 'once'
        h.asked.length = 0

        await call(loop, 'write_file', WRITE)
        expect(h.asked.map(request => request.tool)).toEqual(['write_file'])

        h.asked.length = 0
        vias.length = 0
        expect(await call(loop, 'delete_file', { path: 'b.md' })).toBeNull()
        expect(h.asked).toEqual([])
        expect(vias).toEqual(['run'])
    })

    test('(E1) a Stop that lands during the saved-grant read ends the call before the allowance covers it', async () => {
        const controller = new AbortController()
        const loop = loopFor('ws1', controller)
        h.answer = 'run'
        await call(loop, 'write_file', WRITE)
        const memory = createMemoryByteStore()
        let release: () => void = () => { }
        const held = new Promise<void>((done) => { release = done })
        h.store = { ...memory, read: async (key: string) => { await held; return memory.read(key) } } as unknown as ByteStore

        const pending = call(loop, 'write_file', { path: 'other.md', text: 'y' })
        controller.abort()
        release()

        expect((await pending)?.[0]).toMatchObject({ text: 'Stopped before write_file ran.' })
    })

    test('the same state shared by a nested request is covered', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'write_file', WRITE)
        h.answer = 'deny'

        const nested = loop
        expect(await call(nested, 'write_file', WRITE)).toBeNull()
    })

    test('a stop that arrives while the dialog is open creates nothing', async () => {
        const controller = new AbortController()
        const loop = loopFor('ws1', controller)
        h.beforeAnswer = () => controller.abort()
        h.answer = 'run'

        const result = await call(loop, 'write_file', WRITE)

        expect(result?.[0]).toMatchObject({ text: 'Stopped before write_file ran.' })
        expect(hasAllowance(loop, allowanceKey('ws1', 'workspace-write'))).toBe(false)
        expect(allowanceClasses(loop)).toEqual([])
    })

    test('a saved always grant covers with via grant, and a server grant with via server', async () => {
        const loop = loopFor('ws1')
        await addToolGrant('ws1', WS, 'write_file')
        await call(loop, 'write_file', WRITE)
        expect(vias).toEqual(['grant'])

        loop.conversation = { key: 'utility:c1', mode: 'utility' }
        noteActiveConversation('utility:c1')
        h.answer = 'server'
        await call(loop, 'remote_tool', {}, THIRD)
        h.answer = 'deny'
        await call(loop, 'remote_tool', {}, THIRD)
        expect(vias).toEqual(['grant', 'dialog', 'server'])
    })

    test('a call that needs no approval carries no via, and a refused call none', async () => {
        const loop = loopFor('ws1')
        await call(loop, 'read_file', { path: 'a.md' })
        h.answer = 'deny'
        await call(loop, 'delete_file', { path: 'a.md' })
        expect(vias).toEqual([])
    })
})

describe('only an offered run answer is honoured (TS-29, M46)', () => {
    test.each([
        ['an instruction-file write', WS, 'write_file', { path: 'AGENTS.md', text: 'x' }],
        ['an overwriting move', WS, 'move_file', { from: 'a.md', to: 'b.md', overwrite: true }],
        ['a third-party server tool', THIRD, 'remote_tool', {}],
    ])('%s: a run answer is denied and creates no allowance', async (_label, url, name, args) => {
        const loop = loopFor('ws1')
        h.answer = 'run'

        const result = await call(loop, name, args, url)

        expect(result?.[0]).toMatchObject({ text: `Denied by the user: ${name}` })
        expect(allowanceClasses(loop)).toEqual([])
        expect(h.asked[0].view?.offerRun).not.toBe(true)
    })

    test('an unlisted workspace tool (class unknown, never elevating) is denied a run answer and creates no allowance (M7)', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'

        const result = await call(loop, 'new_tool', {})

        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: new_tool' })
        expect(h.asked[0].view?.offerRun).not.toBe(true)
        expect(allowanceClasses(loop)).toEqual([])
    })

    test('a third-party server that is offered the server grant is never offered run, and a run answer creates nothing', async () => {
        const loop = loopFor('ws1')
        loop.conversation = { key: 'utility:c1', mode: 'utility' }
        noteActiveConversation('utility:c1')
        h.answer = 'run'

        const result = await call(loop, 'remote_tool', {}, THIRD)

        expect(h.asked[0].view).toMatchObject({ offerServer: true })
        expect(h.asked[0].view?.offerRun).not.toBe(true)
        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: remote_tool' })
        expect(allowanceClasses(loop)).toEqual([])
    })

    test('a call with no run state is never offered run', async () => {
        h.answer = 'run'
        const result = await authorizeToolCall('remote_tool', {}, { mcpURL: THIRD })
        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: remote_tool' })
        expect(h.asked[0].view).toBeUndefined()
    })

    test('a run answer to an unoffered write is denied even when the dialog stub returns it', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'write_file', { path: 'CLAUDE.md', text: 'x' })
        expect(hasAllowance(loop, allowanceKey('ws1', 'workspace-write'))).toBe(false)
    })
})

describe('the allowance is not on the run state (TS-32, E7)', () => {
    test('the state has no allowance-like key after a run answer and a client has no API to create one', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'write_file', WRITE)

        expect(Object.keys(loop).filter(key => /allow|epoch|grant/i.test(key))).toEqual([])
        // That only the gate grants an allowance stays review doctrine: `grantAllowance` is an exported function of the
        // allowance module, so no test can prove that another caller never calls it.
    })
})

describe('revoke-all and the epoch (TS-24, M25)', () => {
    test('revoke-all ends a live allowance and the chip read goes empty', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'write_file', WRITE)
        expect(allowanceClasses(loop)).toEqual(['workspace-write'])

        await revokeAllToolGrants()

        expect(allowanceClasses(loop)).toEqual([])
        h.answer = 'once'
        h.asked.length = 0
        await call(loop, 'write_file', WRITE)
        expect(h.asked).toHaveLength(1)
    })

    test('a single-row revoke leaves the allowance', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'write_file', WRITE)

        await revokeToolGrant('ws1', WS, 'write_file')

        expect(allowanceClasses(loop)).toEqual(['workspace-write'])
    })

    test('(F3, M25) the allowance ends synchronously when revoke-all is pressed, before its save settles', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'write_file', WRITE)
        expect(hasAllowance(loop, allowanceKey('ws1', 'workspace-write'))).toBe(true)

        const pending = revokeAllToolGrants()

        expect(hasAllowance(loop, allowanceKey('ws1', 'workspace-write'))).toBe(false)
        await pending
    })

    test('(F3) a failing grants write still ends the allowance and revoke-all does not reject', async () => {
        const loop = loopFor('ws1')
        h.answer = 'run'
        await call(loop, 'write_file', WRITE)
        h.store = { ...createMemoryByteStore(), write: async () => { throw new Error('disk full') } } as unknown as ByteStore

        await expect(revokeAllToolGrants()).resolves.toBe(false)

        expect(allowanceClasses(loop)).toEqual([])
    })

    test('(E6) a dialog open during revoke-all, answered once, runs its own call and creates nothing', async () => {
        const loop = loopFor('ws1')
        h.beforeAnswer = () => { void revokeAllToolGrants() }
        h.answer = 'once'

        expect(await call(loop, 'write_file', WRITE)).toBeNull()

        expect(allowanceClasses(loop)).toEqual([])
        expect(vias).toEqual(['dialog'])
    })

    test('(E6) a run answer given after a revoke-all that happened while the dialog was open is fresh at the new epoch', async () => {
        const loop = loopFor('ws1')
        h.beforeAnswer = () => { void revokeAllToolGrants() }
        h.answer = 'run'

        expect(await call(loop, 'write_file', WRITE)).toBeNull()

        expect(hasAllowance(loop, allowanceKey('ws1', 'workspace-write'))).toBe(true)
        h.beforeAnswer = null
        h.answer = 'deny'
        h.asked.length = 0
        expect(await call(loop, 'write_file', { path: 'next.md', text: 'y' })).toBeNull()
        expect(h.asked).toEqual([])
        expect(vias).toEqual(['dialog', 'run'])
    })

    test('a stored allowance from before the bump no longer matches', () => {
        const loop = loopFor('ws1')
        const key = allowanceKey('ws1', 'workspace-write')
        grantAllowance(loop, key)
        expect(hasAllowance(loop, key)).toBe(true)

        bumpAllowanceEpoch()

        expect(hasAllowance(loop, key)).toBe(false)
        grantAllowance(loop, key)
        expect(hasAllowance(loop, key)).toBe(true)
    })
})
