/**
 * The approval log at the gate (#1265 S4, MC-7194): the real `authorizeToolCall`, the real grants store, the real allowance
 * and the real log over an in-memory byte store, with a stub approver. Every decision that needed a policy is one entry; a
 * call that needed none is not logged; a dialog-approved call still runs when the log cannot be written.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    beforeAnswer: null as (() => void) | null,
    auditRequired: new Set<string>(),
    notices: [] as string[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { h.notices.push(text) } }))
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
// The shipped table has no class with a no-dialog cover that requires its audit entry, so a test says which class does.
vi.mock('../toolCapability', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../toolCapability')>()
    return { ...actual, capabilityFlags: (cap: string) => ({ ...actual.capabilityFlags(cap), ...(h.auditRequired.has(cap) ? { auditRequired: true } : {}) }) }
})

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { addToolGrant, resetToolGrantsForTests, revokeAllToolGrants, revokeToolGrant, removeWorkspaceToolGrants } from '../toolGrants'
import { allowanceClasses, allowanceKey, endAllowance, grantAllowance } from '../toolAllowance.svelte'
import { noteActiveConversation, resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { TOOL_AUDIT_KEY, flushAudit, listAudit, resetToolAuditForTests, type AuditEntry } from '../toolAudit'
import { reportToolStep } from '../../request/toolLoop'

const WS = 'internal:workspace'
const THIRD = 'https://srv.example/mcp'
const CREDENTIAL_URL = 'https://u:CANARY@srv.example/mcp?k=CANARY'
const GRANTS_KEY = 'consent/workspace-tool-grants.json'
const ALL = ['list_files', 'read_file', 'write_file', 'edit_file', 'delete_file', 'move_file']
const WRITE = { path: 'notes.md', text: 'x' }
let store: MemoryByteStore

function loopFor(workspaceId: string | null, controller?: AbortController): ToolLoopState {
    const loop = newToolLoop(controller?.signal ?? null)
    if (workspaceId !== null) {
        loop.workspace = { id: workspaceId }
    }
    loop.advertised = new Set([...ALL.map((name) => advertisedToolKey(name, WS)), advertisedToolKey('remote_tool', THIRD), advertisedToolKey('write_file', THIRD), advertisedToolKey('read_file', 'internal:folder'), advertisedToolKey('remote_tool', CREDENTIAL_URL)])
    return loop
}

const call = (loop: ToolLoopState, name: string, args: unknown, url = WS) => authorizeToolCall(name, args, { mcpURL: url, toolLoop: loop })

/** The log as the file holds it after every pending entry is flushed. */
async function logged(): Promise<AuditEntry[]> {
    await flushAudit()
    await vi.waitFor(async () => expect((await listAudit()).length).toBeGreaterThanOrEqual(0))
    return (await listAudit()).reverse()
}

const decisions = (entries: AuditEntry[]) => entries.map((entry) => `${entry.dec}:${entry.src ?? '-'}:${entry.why ?? '-'}`)

beforeEach(() => {
    vi.useRealTimers()
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    h.beforeAnswer = null
    h.auditRequired.clear()
    h.notices.length = 0
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }, { id: 'ws2' }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('what is logged', () => {
    test('acceptance 2: an always answer is one entry and the next write is exactly one covered grant entry', async () => {
        const loop = loopFor('ws1')
        h.answer = 'always'
        expect(await call(loop, 'write_file', { path: 'notes.md', content: 'abc' })).toBeNull()
        h.answer = 'deny'
        expect(await call(loop, 'write_file', { path: 'notes.md', content: 'abc' })).toBeNull()

        const entries = await logged()
        expect(decisions(entries)).toEqual(['always:dialog:-', 'covered:grant:-'])
        expect(entries[1]).toMatchObject({ tool: 'write_file', cap: 'workspace-write', ws: 'ws1', srv: WS, tgt: 'notes.md', n: 3 })
    })

    test('a read and a free call that go through are not logged', async () => {
        await call(loopFor('ws1'), 'read_file', { path: 'a.md' })
        await call(loopFor('ws1'), 'list_files', {})
        expect(await logged()).toEqual([])
    })

    test('every refusal is an entry with its reason, no source and the class when known, read classes included', async () => {
        const loop = loopFor('ws1')
        loop.advertised = new Set([advertisedToolKey('read_file', WS)])
        await call(loop, 'write_file', WRITE)
        await call(loop, 'read_file', { path: 'a.md' })
        await call(loopFor(null), 'read_file', { path: 'a.md' })
        await authorizeToolCall('read_file', {}, { toolLoop: loop })
        await call(loopFor('ws1'), 'read_file', { path: 'a.md' }, 'internal:folder')

        const entries = await logged()
        expect(decisions(entries)).toEqual(['refused:-:unadvertised', 'refused:-:no-workspace', 'refused:-:no-server', 'refused:-:no-folder'])
        expect(entries[0]).toMatchObject({ cap: 'workspace-write', srv: WS })
        expect(entries[2]).toMatchObject({ cap: null, srv: null })
        expect(entries[3]).toMatchObject({ srv: 'internal:folder' })
    })

    test('TS-7: a refused unadvertised tool name is clipped to 64 code points and its tail never reaches the file', async () => {
        const name = `${'t'.repeat(64)}CANARY-TAIL`
        await call(loopFor('ws1'), name, {})
        await flushAudit()
        const bytes = new TextDecoder().decode(store.files.get(TOOL_AUDIT_KEY)!)
        expect(bytes).not.toContain('CANARY-TAIL')
        expect((await listAudit())[0].tool).toBe('t'.repeat(64))
    })

    test('a deny, a once and an un-offered widening answer are logged as the user decided', async () => {
        const loop = loopFor('ws1')
        h.answer = 'deny'
        await call(loop, 'write_file', WRITE)
        h.answer = 'once'
        await call(loop, 'write_file', WRITE)
        h.answer = 'server'
        await call(loop, 'write_file', WRITE)

        expect(decisions(await logged())).toEqual(['deny:dialog:-', 'once:dialog:-', 'deny:dialog:-'])
    })

    test('a third-party server answer is logged with the server host only', async () => {
        const loop = loopFor('ws1')
        loop.conversation = { key: 'utility:c1', mode: 'utility' }
        noteActiveConversation('utility:c1')
        h.answer = 'server'
        await call(loop, 'remote_tool', { secret: 'CANARY' }, CREDENTIAL_URL)
        await call(loop, 'remote_tool', { secret: 'CANARY' }, CREDENTIAL_URL)

        const entries = await logged()
        expect(decisions(entries)).toEqual(['server:dialog:-', 'covered:server:-'])
        expect(entries.map((entry) => entry.srv)).toEqual(['https://srv.example', 'https://srv.example'])
        expect(entries[0]).toMatchObject({ conv: 'utility:c1', mode: 'utility', tgt: null })
        expect(new TextDecoder().decode(store.files.get(TOOL_AUDIT_KEY)!)).not.toContain('CANARY')
    })

    test('a third-party tool named write_file with a path argument logs no target and stores no redacted step text', async () => {
        const steps: ToolStep[] = []
        const loop = loopFor('ws1')
        loop.onStep = (step) => { steps.push(step) }
        await call(loop, 'write_file', { path: 'CANARY', content: 'CANARY' }, THIRD)
        reportToolStep(loop, 'write_file', { path: 'CANARY' }, 'ran', undefined, undefined, THIRD)

        const [entry] = await logged()
        expect(entry).toMatchObject({ tool: 'write_file', srv: 'https://srv.example', tgt: null })
        expect(steps.map((step) => step.redacted)).toEqual([''])
    })

    test('a planner error of a risuai write is not a policy decision and logs nothing', async () => {
        const loop = loopFor('ws1')
        loop.advertised = new Set([advertisedToolKey('risu-set-character-info', 'internal:risuai')])
        const result = await call(loop, 'risu-set-character-info', {}, 'internal:risuai')
        expect(result).not.toBeNull()
        expect(await logged()).toEqual([])
    // The first call loads the risuai planner and its stores on demand, which can take seconds on a loaded runner.
    }, 30_000)
})

describe('stop, allowance and grants', () => {
    test('acceptance 5: Stop during the dialog runs nothing, logs one stopped entry and creates no allowance', async () => {
        const controller = new AbortController()
        const loop = loopFor('ws1', controller)
        h.answer = 'run'
        h.beforeAnswer = () => controller.abort()
        const result = await call(loop, 'write_file', WRITE)

        expect(result).not.toBeNull()
        expect(allowanceClasses(loop)).toEqual([])
        endAllowance(loop)
        const entries = await logged()
        expect(decisions(entries)).toEqual(['stopped:-:-'])
    })

    test('a stop before the dialog is a stopped entry', async () => {
        const controller = new AbortController()
        controller.abort()
        await call(loopFor('ws1', controller), 'write_file', WRITE)
        expect(decisions(await logged())).toEqual(['stopped:-:-'])
    })

    test('endAllowance logs one revoked entry per live allowance and none when nothing was live', async () => {
        const loop = loopFor('ws1')
        endAllowance(loop)
        grantAllowance(loop, allowanceKey('ws1', 'workspace-write'))
        grantAllowance(loop, allowanceKey('ws1', 'workspace-delete'))
        endAllowance(loop)
        endAllowance(loop)
        await vi.waitFor(async () => expect((await logged()).length).toBe(2))
        const entries = await logged()
        expect(entries.map((entry) => `${entry.dec}:${entry.src}:${entry.cap}:${entry.ws}:${entry.tool}:${entry.srv}`).sort()).toEqual([
            'revoked:run:workspace-delete:ws1:null:internal:workspace',
            'revoked:run:workspace-write:ws1:null:internal:workspace',
        ])
    })

    test('a revoke, revoke-all and workspace removal each log a settings entry', async () => {
        await addToolGrant('ws1', WS, 'write_file')
        expect(await revokeToolGrant('ws1', WS, 'write_file')).toBe(true)
        expect(await revokeAllToolGrants()).toBe(true)
        expect(await removeWorkspaceToolGrants('ws2')).toBe(true)
        await vi.waitFor(async () => expect((await logged()).length).toBe(3))
        const entries = await logged()
        expect(entries.map((entry) => `${entry.dec}:${entry.src}:${entry.ws}:${entry.tool}`)).toEqual([
            'revoked:settings:ws1:write_file', 'revoked:settings:null:null', 'revoked:settings:ws2:null',
        ])
    })

    test('a saved grant that has expired is logged once per launch and an escalated call never logs it', async () => {
        const stale = { v: 2, grants: { ws1: { [WS]: { write_file: { at: 1, cap: 'workspace-write', exp: 5 } } } } }
        store.files.set(GRANTS_KEY, new TextEncoder().encode(JSON.stringify(stale)))
        await call(loopFor('ws1'), 'write_file', WRITE)
        await call(loopFor('ws1'), 'write_file', WRITE)
        await call(loopFor('ws1'), 'write_file', { path: 'AGENTS.md', text: 'x' })

        const entries = await logged()
        expect(decisions(entries)).toEqual(['expired:grant:-', 'once:dialog:-', 'once:dialog:-', 'once:dialog:-'])
    })

    test('a false addToolGrant is logged as once', async () => {
        store.files.set(GRANTS_KEY, new TextEncoder().encode('{not json'))
        const loop = loopFor('ws1')
        h.answer = 'always'
        // An unreadable grants file keeps grants in memory: the add is in effect, so the answer stays always.
        await call(loop, 'write_file', WRITE)
        expect(decisions(await logged())[0]).toBe('always:dialog:-')

        const original = store.write.bind(store)
        vi.spyOn(store, 'write').mockImplementation(async (key, bytes, condition) => {
            if (key === GRANTS_KEY) {
                throw new Error('disk full')
            }
            return original(key, bytes, condition)
        })
        resetToolGrantsForTests()
        store.files.delete(GRANTS_KEY)
        await call(loopFor('ws2'), 'write_file', WRITE)
        const entries = await logged()
        expect(entries[entries.length - 1]).toMatchObject({ dec: 'once', src: 'dialog' })
    })

    test('a stop that arrives while the always grant is being saved ends the call before it runs', async () => {
        const controller = new AbortController()
        const original = store.write.bind(store)
        vi.spyOn(store, 'write').mockImplementation(async (key, bytes, condition) => {
            if (key === GRANTS_KEY) {
                controller.abort()
            }
            return original(key, bytes, condition)
        })
        h.answer = 'always'

        const result = await call(loopFor('ws1', controller), 'write_file', WRITE)

        expect(result).not.toBeNull()
        expect((await logged()).map((entry) => entry.dec)).toContain('stopped')
    })
})

describe('an unwritable log (TS-7c) and a class that requires its entry (E1, E3)', () => {
    function breakAuditWrites(): { count: () => number } {
        const original = store.write.bind(store)
        let count = 0
        vi.spyOn(store, 'write').mockImplementation(async (key, bytes, condition) => {
            if (key === TOOL_AUDIT_KEY) {
                count++
                throw new Error('disk full')
            }
            return original(key, bytes, condition)
        })
        return { count: () => count }
    }

    test('a dialog-approved call still runs when the log cannot be written, with one notice', async () => {
        breakAuditWrites()
        expect(await call(loopFor('ws1'), 'write_file', WRITE)).toBeNull()
        expect(await call(loopFor('ws1'), 'write_file', WRITE)).toBeNull()
        await flushAudit()
        await vi.waitFor(() => expect(h.notices).toHaveLength(1))
    })

    test('a covered call of a class that requires its entry runs only after the entry is written', async () => {
        h.auditRequired.add('workspace-write')
        await addToolGrant('ws1', WS, 'write_file')
        const result = await call(loopFor('ws1'), 'write_file', WRITE)

        expect(result).toBeNull()
        // No flush was asked for: the entry was already in the file when the gate let the call through.
        const bytes = new TextDecoder().decode(store.files.get(TOOL_AUDIT_KEY)!)
        expect(JSON.parse(bytes).entries.map((entry: AuditEntry) => `${entry.dec}:${entry.src}`)).toEqual(['covered:grant'])
        expect(h.asked).toHaveLength(0)
    })

    test('when that entry cannot be written the call asks again with audit-unwritable, and later covers are skipped', async () => {
        h.auditRequired.add('workspace-write')
        await addToolGrant('ws1', WS, 'write_file')
        const loop = loopFor('ws1')
        grantAllowance(loop, allowanceKey('ws1', 'workspace-write'))
        const broken = breakAuditWrites()
        expect(await call(loop, 'write_file', WRITE)).toBeNull()

        expect(h.asked).toHaveLength(1)
        // One failed awaited write: the allowance and server covers after it were not tried.
        expect(broken.count()).toBe(1)
        const entries = await listAudit()
        expect(entries[0]).toMatchObject({ dec: 'once', src: 'dialog', why: 'audit-unwritable' })
    })

    test('a cover whose entry failed to write is never recorded by a later flush', async () => {
        h.auditRequired.add('workspace-write')
        await addToolGrant('ws1', WS, 'write_file')
        const original = store.write.bind(store)
        let failing = true
        vi.spyOn(store, 'write').mockImplementation(async (key, bytes, condition) => {
            if (key === TOOL_AUDIT_KEY && failing) {
                throw new Error('disk full')
            }
            return original(key, bytes, condition)
        })
        expect(await call(loopFor('ws1'), 'write_file', WRITE)).toBeNull()

        failing = false
        await flushAudit()
        const entries = await listAudit()
        expect(entries.map((entry) => entry.dec)).not.toContain('covered')
        expect(entries.find((entry) => entry.dec === 'once')).toMatchObject({ src: 'dialog', why: 'audit-unwritable' })
        const bytes = new TextDecoder().decode(store.files.get(TOOL_AUDIT_KEY)!)
        expect(JSON.parse(bytes).entries.map((entry: AuditEntry) => entry.dec)).toEqual(['once'])
    })

    test('a run stopped while the required entry is being written does not run, and a stopped entry follows', async () => {
        h.auditRequired.add('workspace-write')
        await addToolGrant('ws1', WS, 'write_file')
        const controller = new AbortController()
        const loop = loopFor('ws1', controller)
        const original = store.write.bind(store)
        vi.spyOn(store, 'write').mockImplementation(async (key, bytes, condition) => {
            if (key === TOOL_AUDIT_KEY) {
                controller.abort()
                return await new Promise(() => { })
            }
            return original(key, bytes, condition)
        })
        const result = await call(loop, 'write_file', WRITE)

        expect(result).not.toBeNull()
        expect(h.asked).toHaveLength(0)
        expect((await listAudit()).map((entry) => entry.dec)).toContain('stopped')
    })
})
