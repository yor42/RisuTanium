import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as { utilityWorkspaces?: unknown } }))
vi.mock('../../../../stores.svelte', () => ({ DBState: state }))
vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))

import { addHookRule, type ConfigMutationResult, type HookRuleInput } from '../workspaceConfig'
import { getWorkspacePolicyView } from '../workspacePolicy'
import type { CompiledRule, HooksRead } from '../hookRules'
import {
    HOOK_CONTEXT_MAX, HOOK_SYSTEM_BLOCK_HEADER, evaluateBeforeSend, fitHookContext, hookContextAt, hookSystemBlock, hookRefuses, hookToolAuditKey, hookWorkspaceIdOf, withAfterToolContext,
    type HookToolRefusal,
} from '../hookEngine'
import { hookDeniedContent, hookLockedContent, newToolLoop, type ToolLoopState } from '../../../request/toolLoop'
import type { RPCToolCallContent } from '../../../mcp/mcplib'

// The pure units of the tool-event hook engine. Rules are written by the real H1 mutators, never hand-built.

type Obj = Record<string, unknown>

const DENY_NOTE = 'Tool write_file is not allowed by a workspace rule.\nNote from the user: Ask me first.'
const LOCKED = (name: string) => `Tool ${name} is not allowed: this workspace's rules can't be read.`

function seedWorkspaces(...ids: string[]): void {
    state.db = { utilityWorkspaces: ids.map(id => ({ id, name: id, createdAt: 1, files: [], config: { v: 1 } })) }
}

function configOf(id: string): Obj {
    const list = state.db.utilityWorkspaces as { id: string, config: Obj }[]
    return list.find(record => record.id === id)!.config
}

function rulesOf(id: string): Obj[] {
    return (configOf(id).hooks as { rules: Obj[] }).rules
}

function write(id: string, input: HookRuleInput): string {
    const result: ConfigMutationResult = addHookRule(id, input)
    expect(result.ok).toBe(true)
    return rulesOf(id)[rulesOf(id).length - 1].id as string
}

function loopOf(workspaceId?: string, folderWorkspaceId?: string): ToolLoopState {
    const loop = newToolLoop(null)
    if (workspaceId !== undefined) {
        loop.workspace = { id: workspaceId }
    }
    if (folderWorkspaceId !== undefined) {
        loop.folder = { workspaceId: folderWorkspaceId, canon: 'C:\\work\\root' }
    }
    return loop
}

function text(parts: RPCToolCallContent[]): string {
    const first = parts[0]
    return first.type === 'text' ? first.text : ''
}

beforeEach(() => {
    seedWorkspaces('ws-1', 'ws-2')
})

describe('hookWorkspaceIdOf', () => {
    test('a folder tool follows the folder, every other tool the run workspace', () => {
        const loop = loopOf('ws-1', 'ws-2')
        expect(hookWorkspaceIdOf('internal:folder', loop)).toBe('ws-2')
        expect(hookWorkspaceIdOf('internal:workspace', loop)).toBe('ws-1')
        expect(hookWorkspaceIdOf('https://srv.example/mcp', loop)).toBe('ws-1')
        expect(hookWorkspaceIdOf('internal:workspace', undefined)).toBeUndefined()
        expect(hookWorkspaceIdOf('internal:folder', loopOf('ws-1'))).toBeUndefined()
    })
})

describe('hookRefuses', () => {
    const DENY_WRITE: HookRuleInput = { label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, text: 'Ask me first.' }

    test('absent hooks refuse nothing', () => {
        expect(hookRefuses(getWorkspacePolicyView('ws-1'), 'write_file', 'workspace-write', 'workspace-write')).toBeNull()
    })

    test('a matching deny rule names its id and note; the first match in list order wins', () => {
        const first = write('ws-1', DENY_WRITE)
        write('ws-1', { label: 'Second', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, text: 'Other.' })
        expect(hookRefuses(getWorkspacePolicyView('ws-1'), 'write_file', 'workspace-write', 'workspace-write')).toEqual({ kind: 'denied', ruleId: first, note: 'Ask me first.' })
        expect(hookRefuses(getWorkspacePolicyView('ws-1'), 'read_file', 'read', 'read')).toBeNull()
    })

    test('an off rule refuses nothing', () => {
        write('ws-1', DENY_WRITE)
        rulesOf('ws-1')[0].off = true
        expect(hookRefuses(getWorkspacePolicyView('ws-1'), 'write_file', 'workspace-write', 'workspace-write')).toBeNull()
    })

    test('a class rule matches on the base class when the call class differs', () => {
        const id = write('ws-1', { label: 'No reads', on: 'before-tool-call', do: 'deny', when: { classes: ['read'] } })
        expect(hookRefuses(getWorkspacePolicyView('ws-1'), 'x', 'workspace-write', 'read')).toEqual({ kind: 'denied', ruleId: id, note: null })
    })

    test('a rule this build cannot read locks the call, before any rule is judged (newer)', () => {
        write('ws-1', DENY_WRITE)
        rulesOf('ws-1').push({ ...rulesOf('ws-1')[0], on: 'before-compaction', id: 'zzzzzzzz' })
        expect(hookRefuses(getWorkspacePolicyView('ws-1'), 'write_file', 'workspace-write', 'workspace-write')).toEqual({ kind: 'locked' })
        expect(hookRefuses(getWorkspacePolicyView('ws-1'), 'read_file', 'read', 'read')).toEqual({ kind: 'locked' })
    })

    test('a rule this build cannot read locks the call (corrupt: a duplicate id)', () => {
        write('ws-1', DENY_WRITE)
        rulesOf('ws-1').push({ ...rulesOf('ws-1')[0] })
        expect(hookRefuses(getWorkspacePolicyView('ws-1'), 'write_file', 'workspace-write', 'workspace-write')).toEqual({ kind: 'locked' })
    })

    test('an exception while judging refuses the call', () => {
        const view = getWorkspacePolicyView('ws-1')
        const throwing = { ...view, get hooks(): never { throw new Error('x') } }
        expect(hookRefuses(throwing as typeof view, 'write_file', 'workspace-write', 'workspace-write')).toEqual({ kind: 'error' })
    })
})

describe('W5u the after-tool context follows the folder workspace for a folder tool', () => {
    const CONTEXT: HookRuleInput = { label: 'F', on: 'after-tool-call', do: 'context', when: { tools: ['folder_read'] }, text: 'G' }

    test('the folder workspace supplies the rule, not the run workspace', () => {
        write('ws-2', CONTEXT)
        const result = withAfterToolContext([{ type: 'text', text: 'E' }], 'folder_read', { path: 'a' }, 'internal:folder', loopOf('ws-1', 'ws-2'), 'error')
        expect(result).toEqual([{ type: 'text', text: 'E\n\n[Workspace rule: F] G' }])
    })

    test('a rule only on the run workspace adds nothing to a folder call', () => {
        seedWorkspaces('ws-1', 'ws-2')
        write('ws-1', CONTEXT)
        const input: RPCToolCallContent[] = [{ type: 'text', text: 'E' }]
        const result = withAfterToolContext(input, 'folder_read', { path: 'a' }, 'internal:folder', loopOf('ws-1', 'ws-2'), 'error')
        expect(result).toBe(input)
    })
})

describe('withAfterToolContext', () => {
    const CONTEXT: HookRuleInput = { label: 'L', on: 'after-tool-call', do: 'context', when: { tools: ['fs_write_file'] }, text: 'T' }

    test('only a call that ran or failed gets context, and a run without a workspace gets none', () => {
        write('ws-1', CONTEXT)
        const input: RPCToolCallContent[] = [{ type: 'text', text: 'E' }]
        for (const outcome of ['stopped', 'refused', 'denied'] as const) {
            expect(withAfterToolContext(input, 'fs_write_file', {}, 'internal:workspace', loopOf('ws-1'), outcome)).toBe(input)
        }
        expect(withAfterToolContext(input, 'fs_write_file', {}, undefined, loopOf('ws-1'), 'ran')).toBe(input)
        expect(withAfterToolContext(input, 'fs_write_file', {}, 'internal:workspace', loopOf(), 'ran')).toBe(input)
    })

    test('the context goes to the first text part of a new array and the input is not changed', () => {
        write('ws-1', CONTEXT)
        const image: RPCToolCallContent = { type: 'image', mimeType: 'image/png', data: 'AA==' }
        const input: RPCToolCallContent[] = [image, { type: 'text', text: 'E' }]
        const frozen = Object.freeze(input.map(part => Object.freeze({ ...part }))) as RPCToolCallContent[]
        const result = withAfterToolContext(frozen, 'fs_write_file', {}, 'internal:workspace', loopOf('ws-1'), 'ran')
        expect(result).not.toBe(frozen)
        expect(result).toHaveLength(2)
        expect(result[0]).toBe(frozen[0])
        expect(text(result.slice(1))).toBe('E\n\n[Workspace rule: L] T')
        expect(frozen[1]).toEqual({ type: 'text', text: 'E' })
    })

    test('a result with no text part gets one prepended', () => {
        write('ws-1', CONTEXT)
        const image: RPCToolCallContent = { type: 'image', mimeType: 'image/png', data: 'AA==' }
        const result = withAfterToolContext([image], 'fs_write_file', {}, 'internal:workspace', loopOf('ws-1'), 'ran')
        expect(result).toEqual([{ type: 'text', text: '[Workspace rule: L] T' }, image])
    })

    test('a rule limited to the error outcome adds nothing to a call that ran', () => {
        write('ws-1', { ...CONTEXT, when: { tools: ['fs_write_file'], outcomes: ['error'] } })
        const input: RPCToolCallContent[] = [{ type: 'text', text: 'E' }]
        expect(withAfterToolContext(input, 'fs_write_file', {}, 'internal:workspace', loopOf('ws-1'), 'ran')).toBe(input)
        expect(text(withAfterToolContext(input, 'fs_write_file', {}, 'internal:workspace', loopOf('ws-1'), 'error'))).toContain('[Workspace rule: L] T')
    })

    test('a locked block adds nothing', () => {
        write('ws-1', CONTEXT)
        rulesOf('ws-1').push({ ...rulesOf('ws-1')[0], on: 'before-compaction', do: 'deny', id: 'zzzzzzzz' })
        const input: RPCToolCallContent[] = [{ type: 'text', text: 'E' }]
        expect(withAfterToolContext(input, 'fs_write_file', {}, 'internal:workspace', loopOf('ws-1'), 'ran')).toBe(input)
    })

    test('a result that is not an array is returned as it is', () => {
        write('ws-1', CONTEXT)
        const odd = undefined as unknown as RPCToolCallContent[]
        expect(withAfterToolContext(odd, 'fs_write_file', {}, 'internal:workspace', loopOf('ws-1'), 'ran')).toBeUndefined()
    })
})

describe('W11 caps and cleaning at use', () => {
    test('a deny note of 3000 points is read as 1000 points', () => {
        write('ws-1', { label: 'D', on: 'before-tool-call', do: 'deny', when: { tools: ['t'] }, text: 'n' })
        rulesOf('ws-1')[0].text = 'n'.repeat(3000)
        const refused = hookRefuses(getWorkspacePolicyView('ws-1'), 't', 'workspace-write', 'workspace-write')
        expect(refused?.kind).toBe('denied')
        expect(refused?.kind === 'denied' ? Array.from(refused.note ?? '').length : 0).toBe(1000)
    })

    test('control and bidi characters of a note and a label are cleaned', () => {
        const dirty = 'a‮b⁦c\u0007d'
        write('ws-1', { label: 'D', on: 'before-tool-call', do: 'deny', when: { tools: ['t'] }, text: 'n' })
        rulesOf('ws-1')[0].text = dirty
        rulesOf('ws-1')[0].label = dirty
        const refused = hookRefuses(getWorkspacePolicyView('ws-1'), 't', 'workspace-write', 'workspace-write')
        expect(refused?.kind === 'denied' ? refused.note : null).not.toMatch(/[‮⁦\u0007]/)
        write('ws-2', { label: 'C', on: 'after-tool-call', do: 'context', when: { tools: ['t'] }, text: 'x' })
        rulesOf('ws-2')[0].label = dirty
        rulesOf('ws-2')[0].text = dirty
        const out = withAfterToolContext([{ type: 'text', text: 'E' }], 't', {}, 'internal:workspace', loopOf('ws-2'), 'ran')
        expect(text(out)).not.toMatch(/[‮⁦\u0007]/)
        expect(text(out)).toContain('[Workspace rule: ')
    })

    test('context pieces are kept whole in order and a later short one still fits', () => {
        for (const [label, length] of [['A', 900], ['B', 900], ['C', 900], ['D', 40]] as const) {
            write('ws-1', { label, on: 'after-tool-call', do: 'context', when: { tools: ['t'] }, text: 'x' })
            rulesOf('ws-1')[rulesOf('ws-1').length - 1].text = 'x'.repeat(length)
        }
        const out = withAfterToolContext([{ type: 'text', text: '' }], 't', {}, 'internal:workspace', loopOf('ws-1'), 'ran')
        const body = text(out).slice('\n\n'.length)
        expect(body).toBe([
            `[Workspace rule: A] ${'x'.repeat(900)}`,
            `[Workspace rule: B] ${'x'.repeat(900)}`,
            `[Workspace rule: D] ${'x'.repeat(40)}`,
        ].join('\n\n'))
        expect(Array.from(body).length).toBeLessThanOrEqual(HOOK_CONTEXT_MAX)
    })
})

describe('fitHookContext', () => {
    test('keeps pieces in order, counts the separator and skips a whole piece rather than stopping', () => {
        expect(fitHookContext(['aaaa', 'bbbbbbbb', 'cc'], '--', 10)).toEqual(['aaaa', 'cc'])
        expect(fitHookContext(['aaaa', 'bb'], '--', 8)).toEqual(['aaaa', 'bb'])
        expect(fitHookContext(['aaaa', 'bb'], '--', 7)).toEqual(['aaaa'])
        expect(fitHookContext([], '--')).toEqual([])
    })

    test('counts code points, not UTF-16 units', () => {
        expect(fitHookContext(['\u{1F600}\u{1F600}', '\u{1F600}'], '', 3)).toEqual(['\u{1F600}\u{1F600}', '\u{1F600}'])
    })
})

describe('W15 model text and audit keys', () => {
    test('the deny text carries the note only when there is one', () => {
        expect(text(hookDeniedContent('write_file', 'Ask me first.'))).toBe(DENY_NOTE)
        const plain = text(hookDeniedContent('x', null))
        expect(plain).toBe('Tool x is not allowed by a workspace rule.')
        expect(plain).not.toContain('Note from the user')
        expect(plain).not.toContain('null')
    })

    test('the locked text names nothing of the rules', () => {
        expect(text(hookLockedContent('write_file'))).toBe(LOCKED('write_file'))
    })

    test('the audit key has three forms', () => {
        const denied: HookToolRefusal = { kind: 'denied', ruleId: 'abcd1234', note: null }
        expect(hookToolAuditKey(denied)).toBe('before-tool-call:abcd1234')
        expect(hookToolAuditKey({ kind: 'locked' })).toBe('before-tool-call:locked')
        expect(hookToolAuditKey({ kind: 'error' })).toBe('before-tool-call:error')
    })
})

describe('W13 the engine can never allow or grant', () => {
    const source = readFileSync('src/ts/process/utility/workspace/hookEngine.ts', 'utf8')

    test('it imports only the rule matcher, the policy view, the capability classifier and types', () => {
        const specifiers = [...source.matchAll(/^import (type )?[^\n]*? from '([^']+)'/gm)].map(match => ({ typeOnly: match[1] !== undefined, from: match[2] }))
        expect(specifiers.filter(entry => !entry.typeOnly).map(entry => entry.from).sort()).toEqual(
            ['../../mcp/toolCapability', './hookRules', './workspacePolicy'].sort(),
        )
        for (const entry of specifiers.filter(entry => entry.typeOnly)) {
            expect(['../../request/toolLoop', '../../mcp/mcplib']).toContain(entry.from)
        }
        expect(source).not.toMatch(/toolGrants|toolAllowance|serverChatGrants|approvalSlot|toolApproval|alert/)
    })
})

describe('before-send and run-event units', () => {
    function readOf(rules: CompiledRule[], extra: Partial<HooksRead> = {}): HooksRead {
        return { state: 'ok', rules, skipped: [], blocking: [], ...extra }
    }

    function ruleOf(over: Partial<CompiledRule>): CompiledRule {
        return { index: 0, id: 'abcd1234', label: 'L', on: 'before-send', do: 'context', text: 'T.', off: false, when: {}, ...over }
    }

    test('evaluateBeforeSend returns locked per lock and defaults to corrupt', () => {
        for (const lock of ['newer', 'corrupt', 'config'] as const) {
            expect(evaluateBeforeSend(readOf([], { state: 'locked', lock }), { text: 'x', mode: 'utility' })).toEqual({ kind: 'locked', lock })
        }
        expect(evaluateBeforeSend(readOf([], { state: 'locked' }), { text: 'x', mode: 'utility' })).toEqual({ kind: 'locked', lock: 'corrupt' })
        expect(evaluateBeforeSend(readOf([], { state: 'absent' }), { text: 'x', mode: 'utility' })).toEqual({ kind: 'go', context: [] })
    })

    test('evaluateBeforeSend returns error when a rule needs a fact it was not given', () => {
        const needsOutcome = ruleOf({ when: { outcomes: ['done'] } })
        expect(evaluateBeforeSend(readOf([needsOutcome]), { text: 'x', mode: 'utility' })).toEqual({ kind: 'error' })
    })

    test('evaluateBeforeSend names the first deny even after a context rule and caps the context', () => {
        const deny = ruleOf({ id: 'deny0001', label: 'D', do: 'deny', text: null })
        const context = ruleOf({ id: 'ctx00001', label: 'C' })
        expect(evaluateBeforeSend(readOf([context, deny]), { text: 'x', mode: 'utility' })).toEqual({ kind: 'denied', ruleId: 'deny0001', label: 'D', note: null })
        const big = ['a', 'b', 'c'].map((label, index) => ruleOf({ id: `big0000${index}`, label, text: 'x'.repeat(900) }))
        const decision = evaluateBeforeSend(readOf(big), { text: 'x', mode: 'utility' })
        expect(decision.kind === 'go' ? decision.context.map(item => item.label) : null).toEqual(['a', 'b'])
    })

    test('hookContextAt returns nothing for absent or locked rules and when judging throws', () => {
        const start = ruleOf({ on: 'run-start' })
        expect(hookContextAt(readOf([start], { state: 'absent' }), 'run-start', { mode: 'utility' })).toEqual([])
        expect(hookContextAt(readOf([start], { state: 'locked', lock: 'newer' }), 'run-start', { mode: 'utility' })).toEqual([])
        const needsOutcome = ruleOf({ on: 'run-start', when: { outcomes: ['done'] } })
        expect(hookContextAt(readOf([needsOutcome]), 'run-start', { mode: 'utility' })).toEqual([])
        expect(hookContextAt(readOf([start]), 'run-start', { mode: 'utility' })).toEqual([{ label: 'L', line: '- L: T.' }])
    })

    test('hookContextAt applies the 2000 code point cap to run-start lines', () => {
        const sizes: Array<[string, number]> = [['L1', 900], ['L2', 900], ['L3', 900], ['L4', 100]]
        const rules = sizes.map(([label, size], index) => ruleOf({ index, id: `cap0000${index}`, label, on: 'run-start', text: 'x'.repeat(size) }))
        expect(hookContextAt(readOf(rules), 'run-start', { mode: 'utility' }).map(item => item.label)).toEqual(['L1', 'L2', 'L4'])
    })

    test('hookSystemBlock is empty for no items and keeps the heading and line order otherwise', () => {
        expect(hookSystemBlock([])).toBe('')
        expect(hookSystemBlock([{ label: 'A', line: '- A: 1' }, { label: 'B', line: '- B: 2' }])).toBe(`${HOOK_SYSTEM_BLOCK_HEADER}\n- A: 1\n- B: 2`)
    })
})
