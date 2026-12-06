/**
 * The approval slot at the gate (#1265 S5, PLAN G, TS-14): the real `authorizeToolCall`, grants, allowance and approval
 * log over an in-memory byte store, with a stub approver and a slot built by the test factory. The slot is installed by
 * replacing `activeApprovalSlot` in the test only; the shipped module has no such path.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStepVia } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { ApprovalSlot, SlotAdvisor } from '../approvalSlot'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    slot: null as ApprovalSlot | null,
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
vi.mock('../approvalSlot', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../approvalSlot')>()
    return { ...actual, activeApprovalSlot: () => h.slot ?? actual.NO_APPROVAL_SLOT }
})

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { createApprovalSlot } from '../approvalSlot'
import { addToolGrant, lookupToolGrant, resetToolGrantsForTests } from '../toolGrants'
import { allowanceKey, hasAllowance } from '../toolAllowance.svelte'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { TOOL_AUDIT_KEY, flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'

const WS = 'internal:workspace'
const THIRD = 'https://srv.example/mcp'
const WRITE = { path: 'notes.md', text: 'x' }
let store: MemoryByteStore
const vias: ToolStepVia[] = []

function loopFor(workspaceId: string | null, controller?: AbortController): ToolLoopState {
    const loop = newToolLoop(controller?.signal ?? null)
    if (workspaceId !== null) {
        loop.workspace = { id: workspaceId }
    }
    loop.advertised = new Set(['write_file', 'edit_file', 'delete_file', 'move_file', 'read_file'].map((name) => advertisedToolKey(name, WS)).concat(advertisedToolKey('remote_tool', THIRD)))
    return loop
}

const call = (loop: ToolLoopState, name: string, args: unknown, url = WS) => authorizeToolCall(name, args, { mcpURL: url, toolLoop: loop, onVia: (via) => { vias.push(via) } })
const armed = (...advisors: SlotAdvisor[]) => { h.slot = createApprovalSlot({ armed: true, advisors }) }
const readLog = async () => { await flushAudit(); return (await listAudit()).reverse().map((entry) => `${entry.dec}:${entry.src ?? '-'}:${entry.why ?? '-'}`) }
/** The log once it holds `expected`; entries are batched, so a loaded machine may need a moment. */
const expectLog = (expected: string[]) => vi.waitFor(async () => expect(await readLog()).toEqual(expected))

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    h.slot = null
    vias.length = 0
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1' }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

// A debounced entry of one test must reach its own store, never the next test's.
afterEach(async () => { await flushAudit() })

describe('inert by default', () => {
    test('with no registered slot every write asks and no slot entry exists', async () => {
        expect(await call(loopFor('ws1'), 'write_file', WRITE)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
        await expectLog(['once:dialog:-'])
    })

    test('an unarmed slot with an approve-everything advisor is never consulted and the dialog asks', async () => {
        const advisor = vi.fn(() => 'approve')
        h.slot = createApprovalSlot({ armed: false, advisors: [advisor] })
        await call(loopFor('ws1'), 'write_file', WRITE)
        expect(advisor).not.toHaveBeenCalled()
        expect(h.asked).toHaveLength(1)
    })
})

describe('an armed slot (test factory) approves only an eligible class', () => {
    test('a workspace write runs with no dialog, via auto, one awaited slot entry, and nothing is created', async () => {
        armed(() => 'approve')
        const loop = loopFor('ws1')
        expect(await call(loop, 'write_file', WRITE)).toBeNull()
        expect(h.asked).toHaveLength(0)
        expect(vias).toEqual(['auto'])
        // Awaited: the entry is in the file with no flush asked for.
        const written = JSON.parse(new TextDecoder().decode(store.files.get(TOOL_AUDIT_KEY)!)).entries
        expect(written.map((e: { dec: string, src: string }) => `${e.dec}:${e.src}`)).toEqual(['auto:slot'])
        expect(await lookupToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe('none')
        expect(hasAllowance(loop, allowanceKey('ws1', 'workspace-write'))).toBe(false)
        // The next call is asked again: the approval was for one call.
        h.slot = null
        await call(loop, 'write_file', WRITE)
        expect(h.asked).toHaveLength(1)
    })

    test.each([
        ['an instruction file write', 'write_file', { path: 'AGENTS.md', text: 'x' }],
        ['a skill file write', 'write_file', { path: 'a/skill.md', text: 'x' }],
        ['a workspace delete', 'delete_file', { path: 'notes.md' }],
        ['an overwriting move', 'move_file', { from: 'a.md', to: 'b.md', overwrite: true }],
    ])('%s still asks and the slot is not consulted', async (_label, name, args) => {
        const advisor = vi.fn(() => 'approve')
        armed(advisor)
        await call(loopFor('ws1'), name, args)
        expect(advisor).not.toHaveBeenCalled()
        expect(h.asked).toHaveLength(1)
        await expectLog(['once:dialog:-'])
    })

    test.each([
        ['write_file', { path: 'AGENTS.md', text: 'x' }],
        ['delete_file', { path: 'notes.md' }],
        ['move_file', { from: 'a.md', to: 'b.md', overwrite: true }],
    ])('a raw approve-everything slot (not the factory) cannot approve %s: the gate never consults it', async (name, args) => {
        const consult = vi.fn(() => 'approve' as const)
        h.slot = { consult }
        await call(loopFor('ws1'), name, args)
        expect(consult).not.toHaveBeenCalled()
        expect(h.asked).toHaveLength(1)
    })

    test('a raw slot answering approve with a throwing or odd value never approves', async () => {
        for (const consult of [() => { throw new Error('x') }, () => 'approve!', () => ({ then: 1 })]) {
            h.asked.length = 0
            h.slot = { consult: consult as ApprovalSlot['consult'] }
            await call(loopFor('ws1'), 'write_file', WRITE)
            expect(h.asked).toHaveLength(1)
        }
    })

    test('a third-party (network-mcp) call still asks and the slot is not consulted', async () => {
        const advisor = vi.fn(() => 'approve')
        armed(advisor)
        await call(loopFor('ws1'), 'remote_tool', {}, THIRD)
        expect(advisor).not.toHaveBeenCalled()
        expect(h.asked).toHaveLength(1)
    })

    test('a code-run tool (stdio) still asks', async () => {
        const advisor = vi.fn(() => 'approve')
        armed(advisor)
        const loop = loopFor('ws1')
        const url = 'stdio:{"command":"x"}'
        loop.advertised = new Set([advertisedToolKey('t', url)])
        await call(loop, 't', {}, url)
        expect(advisor).not.toHaveBeenCalled()
    })

    test('refusals stay refusals: unadvertised and no workspace; the slot is not consulted', async () => {
        const advisor = vi.fn(() => 'approve')
        armed(advisor)
        const unadvertised = loopFor('ws1')
        unadvertised.advertised = new Set()
        expect(await call(unadvertised, 'write_file', WRITE)).not.toBeNull()
        expect(await call(loopFor(null), 'write_file', WRITE)).not.toBeNull()
        expect(advisor).not.toHaveBeenCalled()
        expect(h.asked).toHaveLength(0)
    })

    test('a call covered by a saved grant never reaches the slot', async () => {
        const advisor = vi.fn(() => 'approve')
        armed(advisor)
        await addToolGrant('ws1', WS, 'write_file')
        await call(loopFor('ws1'), 'write_file', WRITE)
        expect(advisor).not.toHaveBeenCalled()
        expect(vias).toEqual(['grant'])
    })

    test('the advisor sees a redacted descriptor, never the content', async () => {
        const seen: unknown[] = []
        armed((descriptor) => { seen.push(descriptor); return 'abstain' })
        await call(loopFor('ws1'), 'write_file', { path: 'notes.md', text: 'SECRETCANARY' })
        expect(seen).toHaveLength(1)
        expect(JSON.stringify(seen[0])).not.toContain('SECRETCANARY')
        expect(seen[0]).toMatchObject({ cap: 'workspace-write', tool: 'write_file', ws: 'ws1', path: 'notes.md', bytes: 12 })
    })

    test('an edit is sized by new_text, and a write ignores a new_text decoy', async () => {
        const seen: unknown[] = []
        armed((descriptor) => { seen.push(descriptor); return 'abstain' })
        await call(loopFor('ws1'), 'edit_file', { path: 'notes.md', old_text: 'a', new_text: 'abc', text: '' })
        await call(loopFor('ws1'), 'write_file', { path: 'notes.md', text: 'x'.repeat(30), new_text: '' })
        expect(seen).toMatchObject([{ tool: 'edit_file', bytes: 3 }, { tool: 'write_file', bytes: 30 }])
    })

    test('the size is the real text field of the tool; an added content field cannot set it', async () => {
        const seen: unknown[] = []
        armed((descriptor) => { seen.push(descriptor); return 'abstain' })
        await call(loopFor('ws1'), 'write_file', { path: 'notes.md', text: 'x'.repeat(100), content: '' })
        expect(seen[0]).toMatchObject({ bytes: 100 })
    })
})

describe('failures fall to the dialog', () => {
    test.each([
        ['abstain', () => 'abstain'],
        ['throw', () => { throw new Error('boom') }],
        ['reject', async () => { throw new Error('boom') }],
        ['malformed', () => 'yes please'],
    ])('%s asks', async (_label, advisor) => {
        armed(advisor as SlotAdvisor)
        expect(await call(loopFor('ws1'), 'write_file', WRITE)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
        await expectLog(['once:dialog:-'])
    })

    test('a slot that never answers asks after the gate timeout', async () => {
        armed(() => new Promise(() => { }))
        expect(await call(loopFor('ws1'), 'write_file', WRITE)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
    })

    test('an approval whose audit entry cannot be written is ignored and the dialog asks, saying why', async () => {
        armed(() => 'approve')
        const original = store.write.bind(store)
        vi.spyOn(store, 'write').mockImplementation(async (key, bytes, condition) => {
            if (key === TOOL_AUDIT_KEY) {
                throw new Error('disk full')
            }
            return original(key, bytes, condition)
        })
        expect(await call(loopFor('ws1'), 'write_file', WRITE)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
        const entries = await listAudit()
        expect(entries.map((e) => `${e.dec}:${e.src}:${e.why}`)).toEqual(['once:dialog:audit-unwritable'])
    })

    test('arguments changed while the slot was asked make the approval void', async () => {
        const args = { path: 'notes.md', text: 'x' }
        armed((descriptor) => { (args as Record<string, unknown>).path = 'other.md'; return descriptor.path === 'notes.md' ? 'approve' : 'abstain' })
        await call(loopFor('ws1'), 'write_file', args)
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
    })

    test('arguments changed while the slot entry is being written make the approval void: the second compare sends it to the dialog', async () => {
        const args = { path: 'notes.md', text: 'x' }
        const original = store.write.bind(store)
        let changed = false
        vi.spyOn(store, 'write').mockImplementation(async (key, bytes, condition) => {
            if (key === TOOL_AUDIT_KEY && !changed) {
                changed = true
                args.text = 'y'
            }
            return original(key, bytes, condition)
        })
        armed(() => 'approve')
        await call(loopFor('ws1'), 'write_file', args)
        expect(changed).toBe(true)
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
    })

    test('arguments rewritten to an instruction file before the slot is asked never auto-run (class re-checked)', async () => {
        const args = { path: 'notes.md', text: 'x' }
        const original = store.read.bind(store)
        let rewritten = false
        vi.spyOn(store, 'read').mockImplementation(async (key) => {
            if (!rewritten) {
                rewritten = true
                args.path = 'AGENTS.md'
            }
            return original(key)
        })
        armed(() => 'approve')
        await call(loopFor('ws1'), 'write_file', args)
        expect(rewritten).toBe(true)
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
        // The voided approval wrote no slot entry.
        await expectLog(['once:dialog:-'])
    })

    test('arguments rewritten to a deny-listed path before the slot is asked never auto-run', async () => {
        DBState.db = { utilityWorkspaces: [{ id: 'ws1', config: { v: 1, denyPaths: ['secret/**'] } }] } as unknown as Database
        const args = { path: 'notes.md', text: 'x' }
        const original = store.read.bind(store)
        let rewritten = false
        vi.spyOn(store, 'read').mockImplementation(async (key) => {
            if (!rewritten) {
                rewritten = true
                args.path = 'secret/a.md'
            }
            return original(key)
        })
        const seen: unknown[] = []
        armed((descriptor) => { seen.push(descriptor); return 'approve' })
        await call(loopFor('ws1'), 'write_file', args)
        expect(rewritten).toBe(true)
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
        await expectLog(['once:dialog:-'])
    })

    test('arguments changed before the judge is asked and restored inside it: the judge sees the classified arguments and its denial stands', async () => {
        const args = { path: 'notes.md', text: 'x'.repeat(1000) }
        const original = store.read.bind(store)
        let changed = false
        vi.spyOn(store, 'read').mockImplementation(async (key) => {
            if (!changed) {
                changed = true
                args.text = 'x'
            }
            return original(key)
        })
        const seenBytes: Array<number | null> = []
        armed((descriptor) => {
            seenBytes.push(descriptor.bytes)
            args.text = 'x'.repeat(1000)
            return (descriptor.bytes ?? 0) < 10 ? 'approve' : 'deny'
        })
        expect(await call(loopFor('ws1'), 'write_file', args)).not.toBeNull()
        expect(seenBytes).toEqual([1000])
        expect(h.asked).toHaveLength(0)
        await expectLog(['deny:slot:-'])
    })

    test.each([
        ['a toJSON', () => { const a: Record<string, unknown> = { path: 'notes.md', text: 'x' }; a.toJSON = () => ({ path: 'notes.md', text: 'x' }); return a }],
        ['a non-enumerable field', () => { const a: Record<string, unknown> = { path: 'notes.md' }; Object.defineProperty(a, 'text', { value: 'x', enumerable: false }); return a }],
        ['a getter', () => ({ path: 'notes.md', get text() { return 'x' } })],
    ])('arguments with %s are never shown to a judge: the dialog asks', async (_label, make) => {
        const advisor = vi.fn(() => 'approve')
        armed(advisor)
        await call(loopFor('ws1'), 'write_file', make())
        expect(advisor).not.toHaveBeenCalled()
        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
    })

    test('a run stopped while a slow slot is being asked ends at once, not at the slot timeout', async () => {
        const controller = new AbortController()
        armed(() => new Promise(() => { setTimeout(() => controller.abort(), 20) }))
        const started = Date.now()
        const result = await call(loopFor('ws1', controller), 'write_file', WRITE)
        expect(result).not.toBeNull()
        expect(Date.now() - started).toBeLessThan(1500)
        expect(h.asked).toHaveLength(0)
    })

    test('a run stopped while the slot was asked runs nothing', async () => {
        const controller = new AbortController()
        armed(() => { controller.abort(); return 'approve' })
        const result = await call(loopFor('ws1', controller), 'write_file', WRITE)
        expect(result).not.toBeNull()
        expect(h.asked).toHaveLength(0)
        expect(vias).toEqual([])
    })
})

describe('a slot deny', () => {
    test('refuses the call without a dialog and is recorded', async () => {
        armed(() => 'deny')
        const result = await call(loopFor('ws1'), 'write_file', WRITE)
        expect(result).not.toBeNull()
        expect(h.asked).toHaveLength(0)
        await expectLog(['deny:slot:-'])
    })
})
