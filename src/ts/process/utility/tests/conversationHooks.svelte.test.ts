/**
 * Workspace hook rules at the send and reply events of a Utility or Hybrid conversation (#1270 H2b): the real conversation
 * engine, the real H1 mutators and reader, and the real tool audit over an in-memory byte store. MOCKED: the model request,
 * `DBState` (a plain object), the save request, the prompts and the audit's byte store.
 *
 * Every `config.hooks` is written by the real mutator `addHookRule` on the plain workspace record, so the stored shape is
 * the producer's; a newer or corrupt element is a mutator-written rule with one element changed by plain reassignment.
 *
 * (R) = regression reproducer: its first assertion is the base observable, so it fails by assertion before the hooks run at
 * the send path. (G) = compatibility guard: passes with and without the send-path hooks. (N) = new-behaviour row: it needs
 * the new code and is expected red before it. Expected texts are literals on purpose; nothing here imports the hook engine.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from '../../../storage/store/contract'
import type { UtilityWorkspace } from '../../../storage/database.svelte'
import type { UtilityWorkspaceConfig } from '../workspace/workspaceConfig'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    store: null as ByteStore | null,
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../alertPrompts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../alertPrompts')>()), queueNotice: () => { } }))
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../mcp/toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { authorizeToolCall } from '../../mcp/toolAuthorize'
import { resetToolGrantsForTests } from '../../mcp/toolGrants'
import { flushAudit, listAudit, resetToolAuditForTests } from '../../mcp/toolAudit'
import { advertisedToolKey, capResult, newToolLoop, reportToolStep, type ToolLoopState } from '../../request/toolLoop'
import type { Conversation, Placeholder, Turn } from '../conversations/conversationModel'
import { getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    continueUtility, getUtilityInstructions, newUtilityConversation, openUtilityConversation, sendUtility, setUtilityPrompts, setUtilityWorkspace,
    stopUtility, utilityConversation, type CapPrompt, type DeleteOldestPrompt,
} from '../utilityConversation.svelte'
import { addHookRule, setHookRuleOff, type HookRuleInput } from '../workspace/workspaceConfig'
import { getWorkspacePolicyView } from '../workspace/workspacePolicy'

type Obj = Record<string, unknown>
type Chat = { role: string, content: string }
type Arg = { toolLoop?: ToolLoopState, formated: Chat[], usageSink?: (entry: { modelKey: string, reported: Obj | null, estimated: Obj | null }) => void }
type Db = Record<string, unknown> & { utilityConversations?: Array<Conversation | Placeholder> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

const W = 'w1'
const HEAD = '\n\nWorkspace rules set by the user:\n'
const DENIED = (label: string, note?: string) => `Not sent: the workspace rule "${label}" blocks this message.${note === undefined ? '' : ` ${note}`}`
const NEWER = 'Update the app to use this workspace.'
const CORRUPT = "Workspace rules can't be checked: open Hooks to review them."
const CONFIG = "This workspace's settings can't be read."
const BASE_KEYS = ['t', 'seq', 'launch', 'run', 'conv', 'mode', 'ws', 'cap', 'tool', 'srv', 'dec', 'src', 'why', 'tgt', 'n']

let auditStore: MemoryByteStore

function seedDb(extra: Record<string, unknown> = {}): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'PERSONA' }],
        utilityWorkspaces: [{ id: W, name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
        ...extra,
    }
}

const turn = (id: string, role: 'user' | 'assistant', content: string): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}) })

function saved(id: string, turns: Turn[], updatedAt: number, record: Record<string, unknown> = {}): Conversation {
    return { id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), updatedAt, ...record }, turns }
}

function seedSaved(...list: Conversation[]): void {
    db().utilityConversations = list
}

function ok(content = 'reply'): void {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: content })
}

function failsOnRounds(): void {
    h.request.mockReset()
    h.request.mockImplementation(async (arg: Arg) => {
        if (arg.toolLoop) {
            arg.toolLoop.capped = true
        }
        return capResult()
    })
}

/** A request that reports `spend` tokens through the sink, as a settled attempt does. */
function spends(spend: number): void {
    h.request.mockReset()
    h.request.mockImplementation(async (arg: Arg) => {
        arg.usageSink?.({ modelKey: 'm', reported: { input: spend, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
        return { type: 'success', result: 'reply' }
    })
}

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async (_info: CapPrompt) => false),
}

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    saveNow.mockReset()
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    prompts.confirmCap.mockReset()
    prompts.confirmCap.mockResolvedValue(false)
    auditStore = createMemoryByteStore()
    h.store = auditStore
    resetToolAuditForTests()
    resetToolGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    await newUtilityConversation(async () => true)
    setUtilityWorkspace(W)
    ok()
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

const openId = () => utilityConversation.conversationId
const calls = () => h.request.mock.calls.map((call) => call[0] as Arg)
const lastArg = () => calls()[calls().length - 1]
const system = () => lastArg().formated[0].content
const decode = new TextDecoder()
const auditText = () => [...auditStore.files.values()].map((bytes) => decode.decode(bytes)).join('\n')

function workspace(): UtilityWorkspace {
    const found = (DBState.db.utilityWorkspaces ?? []).find((item) => item.id === W)
    if (found === undefined) {
        throw new Error('no workspace')
    }
    return found
}

function isObj(value: unknown): value is Obj {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rulesOf(): Obj[] {
    const config: unknown = workspace().config
    const hooks = isObj(config) ? config.hooks : undefined
    const rules = isObj(hooks) ? hooks.rules : undefined
    return Array.isArray(rules) ? rules.filter(isObj) : []
}

/** Writes a rule with the real mutator and returns the id it stored. */
function addRule(input: HookRuleInput): string {
    expect(addHookRule(W, input)).toEqual({ ok: true })
    const rules = rulesOf()
    const stored = rules[rules.length - 1].id
    if (typeof stored !== 'string') {
        throw new Error('the stored rule has no id')
    }
    return stored
}

/** Replaces one element of the stored list by plain reassignment, as another build would have left it. */
function changeRule(index: number, patch: Obj): void {
    const config = workspace().config as unknown as Obj
    const hooks = config.hooks as Obj
    const rules = rulesOf()
    rules[index] = { ...rules[index], ...patch }
    workspace().config = { ...config, hooks: { ...hooks, rules } } as unknown as UtilityWorkspaceConfig
}

function setConfig(config: unknown): void {
    workspace().config = config as UtilityWorkspaceConfig
}

async function freshConversation(): Promise<void> {
    seedDb()
    await newUtilityConversation(async () => true)
    setUtilityWorkspace(W)
    h.request.mockClear()
}

const DENY: HookRuleInput = { label: 'No secrets', on: 'before-send', do: 'deny', when: { textContains: ['blocked-word'] }, text: 'Ask me first.' }
const LITERAL = 'has Blocked-Word'
const ctx = (label: string, text: string, on: HookRuleInput['on'], when?: HookRuleInput['when']): HookRuleInput => ({ label, on, do: 'context', text, ...(when === undefined ? {} : { when }) })
const AFTER: HookRuleInput = ctx('After', 'Recap.', 'after-reply')
const LINE = '- After: Recap.'

describe('S1: a before-send deny rule refuses before anything is built', () => {
    test('(R) S1a a matching deny rule refuses with its label and note, sends nothing and stores nothing', async () => {
        addRule(DENY)

        const result = await sendUtility('p1', LITERAL)

        expect(result).toEqual({ status: 'refused', reason: 'hook-blocked', message: DENIED('No secrets', 'Ask me first.') })
        expect(h.request).not.toHaveBeenCalled()
        expect(utilityConversation.turns).toEqual([])
        expect(db().utilityConversations).toBeUndefined()
    })

    test('(R) S1b the refusal comes before the delete-oldest question', async () => {
        db().utilityHistoryLimits = { count: 1 }
        seedSaved(saved('old', [turn('t1', 'user', 'x')], 10))
        addRule(DENY)

        const result = await sendUtility('p1', LITERAL)

        expect(result).toMatchObject({ status: 'refused', reason: 'hook-blocked' })
        expect(prompts.confirmDeleteOldest).not.toHaveBeenCalled()
        expect(db().utilityConversations).toHaveLength(1)
    })

    test('(R) S1c the refusal comes before the cap question and leaves the cap alone', async () => {
        spends(600_000)
        expect((await sendUtility('p1', 'first')).status).toBe('sent')
        const capBefore = JSON.stringify(utilityConversation.cap)
        addRule(DENY)

        const result = await sendUtility('p1', LITERAL)

        expect(result).toMatchObject({ status: 'refused', reason: 'hook-blocked' })
        expect(prompts.confirmCap).not.toHaveBeenCalled()
        expect(JSON.stringify(utilityConversation.cap)).toBe(capBefore)
        expect(h.request).toHaveBeenCalledTimes(1)
    })

    test('(R) S1d a context rule before the deny rule in the list does not end the walk', async () => {
        addRule(ctx('C', 'Always.', 'before-send'))
        addRule({ ...DENY, label: 'D' })

        const result = await sendUtility('p1', LITERAL)

        expect(result).toEqual({ status: 'refused', reason: 'hook-blocked', message: DENIED('D', 'Ask me first.') })
        expect(h.request).not.toHaveBeenCalled()
    })

    test('(R) S1e the first matching deny rule names the refusal', async () => {
        addRule({ ...DENY, label: 'First', text: undefined })
        addRule({ ...DENY, label: 'Second', text: undefined })

        const result = await sendUtility('p1', LITERAL)

        expect(result).toEqual({ status: 'refused', reason: 'hook-blocked', message: DENIED('First') })
    })

    test('(R) S1f a key-shaped token is refused by the api-key detector, with no note', async () => {
        addRule({ label: 'Keys', on: 'before-send', do: 'deny', when: { detectors: ['api-key'] } })

        const refused = await sendUtility('p1', 'key sk-' + 'a'.repeat(24))

        expect(refused).toEqual({ status: 'refused', reason: 'hook-blocked', message: DENIED('Keys') })
        expect(h.request).not.toHaveBeenCalled()
    })

    test('(G) S1f a near-miss token is sent, on the base and after', async () => {
        addRule({ label: 'Keys', on: 'before-send', do: 'deny', when: { detectors: ['api-key'] } })

        const sent = await sendUtility('p1', 'task-sk-' + 'a'.repeat(24))

        expect(sent).toEqual({ status: 'sent', saved: true })
    })

    test('(R) S1g Continue of a capped turn is judged again and keeps the stored pair', async () => {
        failsOnRounds()
        expect((await sendUtility('p1', LITERAL)).status).toBe('sent')
        const before = JSON.stringify(getSavedConversation(openId())!.turns)
        ok()
        addRule(DENY)

        const result = await continueUtility('p1')

        expect(result).toMatchObject({ status: 'refused', reason: 'hook-blocked' })
        expect(h.request).not.toHaveBeenCalled()
        expect(JSON.stringify(getSavedConversation(openId())!.turns)).toBe(before)
    })

    test('(G) S1h before-send sees only the typed text, not the preset instructions or AGENTS.md', async () => {
        addRule({ ...DENY, when: { textContains: ['fix it'] } })
        addRule({ ...DENY, label: 'Brief', when: { textContains: ['be brief'] } })

        const result = await sendUtility('p1', 'hello')

        expect(result).toEqual({ status: 'sent', saved: true })
    })
})

describe('S2, S3 and S6: a workspace that cannot be read refuses the send', () => {
    const raw = (): Obj => {
        addRule(DENY)
        return rulesOf()[0]
    }

    test('(R) S2 each unreadable container refuses with its own words and sends nothing', async () => {
        const legs: Array<[string, () => void, string]> = [
            ['config newer', () => setConfig({ v: 2, hooks: { v: 1, rules: [raw()] } }), NEWER],
            ['config not an object', () => setConfig('x'), CONFIG],
            ['hooks newer', () => setConfig({ v: 1, hooks: { v: 2, rules: {} } }), NEWER],
            ['config corrupt', () => setConfig({ v: 1, denyTools: 'x', hooks: { v: 1, rules: [{ ...raw(), when: { textContains: [5] } }] } }), CONFIG],
        ]
        for (const [name, apply, message] of legs) {
            await freshConversation()
            apply()

            const result = await sendUtility('p1', 'hello')

            expect({ name, result }).toEqual({ name, result: { status: 'refused', reason: 'hooks-unreadable', message } })
            expect(h.request).not.toHaveBeenCalled()
            expect(db().utilityConversations).toBeUndefined()
        }
    })

    test('(R) S2 leg 5 Continue of a capped turn is refused too once the workspace is unreadable', async () => {
        failsOnRounds()
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        ok()
        setConfig({ v: 2, hooks: { v: 1, rules: [raw()] } })

        const result = await continueUtility('p1')

        expect(result).toEqual({ status: 'refused', reason: 'hooks-unreadable', message: NEWER })
        expect(h.request).not.toHaveBeenCalled()
    })

    test('(R) S3 a blocking rule on another event locks the send, newer or corrupt', async () => {
        addRule(ctx('Start', 'Be careful.', 'before-send'))
        addRule(ctx('T', 'x', 'after-tool-call'))
        changeRule(1, { do: 'deny' })
        const lock = getWorkspacePolicyView(W).hooks.lock
        expect(lock === 'newer' || lock === 'corrupt').toBe(true)

        const first = await sendUtility('p1', 'hello')

        expect(first).toEqual({ status: 'refused', reason: 'hooks-unreadable', message: lock === 'newer' ? NEWER : CORRUPT })

        changeRule(1, { do: 'allow' })
        const lockTwo = getWorkspacePolicyView(W).hooks.lock
        const second = await sendUtility('p1', 'hello')

        expect(second).toEqual({ status: 'refused', reason: 'hooks-unreadable', message: lockTwo === 'newer' ? NEWER : CORRUPT })
    })

    test('(G) S6 a config with no hooks block sends and carries no rule block', async () => {
        for (const config of [{ v: 2 }, { v: 1, denyTools: 'x' }]) {
            await freshConversation()
            setConfig(config)

            const result = await sendUtility('p1', 'hello')

            expect(result).toEqual({ status: 'sent', saved: true })
            expect(h.request).toHaveBeenCalledTimes(1)
            expect(system()).not.toContain('Workspace rules set by the user')
        }
    })
})

describe('S5 and S7: the system block', () => {
    test('(R) S5 a skipped context rule does not stop the readable ones from joining', async () => {
        addRule(ctx('Start', 'Be careful.', 'run-start'))
        addRule(ctx('Idle', 'x', 'run-start'))
        changeRule(1, { on: 'on-idle' })

        const result = await sendUtility('p1', 'hello')

        expect(result.status).toBe('sent')
        expect(getWorkspacePolicyView(W).hooks.skipped).toHaveLength(1)
        expect(system().endsWith(`${HEAD}- Start: Be careful.`)).toBe(true)
    })

    test('(R) S7a before-send context comes before run-start context, appended after the instructions', async () => {
        addRule(ctx('Send', 'S.', 'before-send'))
        addRule(ctx('Start', 'R.', 'run-start'))

        await sendUtility('p1', 'hello')

        expect(system().endsWith(`${HEAD}- Send: S.\n- Start: R.`)).toBe(true)
    })

    test('(R) S7b Hybrid keeps the persona first and the block last', async () => {
        utilityConversation.mode = 'hybrid'
        addRule(ctx('Send', 'S.', 'before-send'))
        addRule(ctx('Start', 'R.', 'run-start'))

        await sendUtility('p1', 'hello')

        expect(system().endsWith(`${HEAD}- Send: S.\n- Start: R.`)).toBe(true)
        expect(system().startsWith('PERSONA\n\nFix it.\n\n')).toBe(true)
    })

    test('(R) S7c the order is before-send, run-start, then the queued reply context', async () => {
        addRule(ctx('Send', 'S.', 'before-send'))
        addRule(ctx('Start', 'R.', 'run-start'))
        addRule(ctx('Q', 'Queued.', 'after-reply'))
        await sendUtility('p1', 'one')

        await sendUtility('p1', 'two')

        expect(system().endsWith(`${HEAD}- Send: S.\n- Start: R.\n- Q: Queued.`)).toBe(true)
    })

    test('(N) S7d the memory-only summary names the labels in order', async () => {
        addRule(ctx('Send', 'S.', 'before-send'))
        addRule(ctx('Start', 'R.', 'run-start'))
        addRule(ctx('Q', 'Queued.', 'after-reply'))
        await sendUtility('p1', 'one')
        await sendUtility('p1', 'two')

        expect(getUtilityInstructions()).toMatchObject({ hookLabels: ['Send', 'Start', 'Q'] })
    })
})

describe('S8: the queue slot', () => {
    test('(R) S8a after-reply context rides the next send once per reply', async () => {
        addRule(AFTER)
        await sendUtility('p1', 'one')
        expect(system()).not.toContain(LINE)

        await sendUtility('p1', 'two')
        expect(system().endsWith(`${HEAD}${LINE}`)).toBe(true)

        await sendUtility('p1', 'three')
        expect(system().endsWith(`${HEAD}${LINE}`)).toBe(true)

        expect(setHookRuleOff(W, 0, rulesOf()[0], true)).toEqual({ ok: true })
        await sendUtility('p1', 'four')
        // Send three's reply queued the line before the rule went off, so send four still carries it; send five does not.
        expect(system().endsWith(`${HEAD}${LINE}`)).toBe(true)
        await sendUtility('p1', 'five')
        expect(system()).not.toContain(LINE)
    })

    test('(N) S8b a refused send keeps the slot', async () => {
        addRule(AFTER)
        await sendUtility('p1', 'one')
        addRule(DENY)
        expect(await sendUtility('p1', LITERAL)).toMatchObject({ status: 'refused', reason: 'hook-blocked' })
        expect(setHookRuleOff(W, 1, rulesOf()[1], true)).toEqual({ ok: true })

        await sendUtility('p1', 'two')

        expect(system().endsWith(`${HEAD}${LINE}`)).toBe(true)
    })

    test('(N) S8d a superseded run queues nothing', async () => {
        addRule(ctx('End', 'E.', 'run-end'))
        seedSaved(saved('x', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'a')], 10, { workspaceId: W }))
        await openUtilityConversation('x', async () => true)
        await sendUtility('p1', 'control')
        let release!: () => void
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.request.mockReset()
        h.request.mockResolvedValue({ type: 'success', result: 'reply' })
        h.request.mockImplementationOnce(async () => {
            await gate
            return { type: 'success', result: 'late' }
        })
        const hung = sendUtility('p1', 'hang')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))
        // Control: the earlier run in this conversation did queue its run-end line, and this send carried it.
        expect(system()).toContain('- End: E.')
        await newUtilityConversation(async () => true)
        await openUtilityConversation('x', async () => true)
        release()
        await hung

        await sendUtility('p1', 'again')

        expect(system()).not.toContain('- End: E.')
    })

    test('(N) S8e opening another conversation clears the slot', async () => {
        seedSaved(saved('y', [turn('t1', 'user', 'q')], 10))
        addRule(AFTER)
        await sendUtility('p1', 'one')
        await sendUtility('p1', 'control')
        expect(system()).toContain(LINE)
        const own = openId()
        await openUtilityConversation('y', async () => true)
        await openUtilityConversation(own, async () => true)

        await sendUtility('p1', 'two')

        expect(system()).not.toContain(LINE)
    })

    test('(N) S8f the queued context is never persisted', async () => {
        addRule(AFTER)
        await sendUtility('p1', 'one')
        await sendUtility('p1', 'control')
        expect(system()).toContain(LINE)
        expect(db().utilityConversations).toBeDefined()

        const stored = JSON.stringify(db().utilityConversations)

        expect(stored).not.toContain('Recap.')
        expect(stored).not.toContain('After')
    })

    test('(N) S8g only a done reply queues after-reply context', async () => {
        addRule(AFTER)
        h.request.mockReset()
        h.request.mockResolvedValue({ type: 'fail', result: 'boom' })
        await sendUtility('p1', 'one')
        ok()

        await sendUtility('p1', 'two')

        expect(system()).not.toContain(LINE)
        await sendUtility('p1', 'three')
        // A done reply queued it for the third send only if send two replied done; it did.
        expect(system().endsWith(`${HEAD}${LINE}`)).toBe(true)
    })

    test('(N) S8h run-end rules follow the outcome', async () => {
        addRule({ label: 'Capped', on: 'run-end', do: 'context', text: 'Rounds.', when: { outcomes: ['capped-rounds'] } })
        failsOnRounds()
        await sendUtility('p1', 'one')
        ok()

        await sendUtility('p1', 'two')

        expect(system().endsWith(`${HEAD}- Capped: Rounds.`)).toBe(true)
    })

    test('(N) S8h a done rule does not fire on a capped run', async () => {
        addRule({ label: 'Done', on: 'run-end', do: 'context', text: 'Fine.', when: { outcomes: ['done'] } })
        failsOnRounds()
        await sendUtility('p1', 'one')
        ok()

        await sendUtility('p1', 'two')

        expect(system()).not.toContain('- Done: Fine.')
    })

    test('(N) S8i the 2000 code point cap leaves out the line that does not fit and tries the later one', async () => {
        const sizes: Array<[string, string, number]> = [['L1', 'a', 900], ['L2', 'b', 900], ['L3', 'c', 900], ['L4', 'd', 100]]
        for (const [label, letter, size] of sizes) {
            addRule(ctx(label, letter.repeat(size), 'after-reply'))
        }
        await sendUtility('p1', 'one')

        await sendUtility('p1', 'two')

        const sent = system()
        expect(sent).toContain(`- L1: ${'a'.repeat(900)}`)
        expect(sent).toContain(`- L2: ${'b'.repeat(900)}`)
        expect(sent).not.toContain('- L3:')
        expect(sent).toContain(`- L4: ${'d'.repeat(100)}`)
    })
})

describe('S10: no message, reply or tool text reaches the audit or the stored list through a hook', () => {
    test('(N) S10 canaries stay out of the audit bytes; the reply is stored once in its own turn', async () => {
        addRule(DENY)
        addRule({ label: 'Reply', on: 'after-reply', do: 'context', text: 'Seen.', when: { textContains: ['canary-reply'] } })
        expect(await sendUtility('p1', 'CANARY-MSG blocked-word')).toMatchObject({ status: 'refused', reason: 'hook-blocked' })
        h.request.mockReset()
        h.request.mockImplementation(async (arg: Arg) => {
            reportToolStep(arg.toolLoop, 'write_file', { path: 'n.md', text: 'CANARY-WRITE' }, 'ran', undefined, undefined, 'internal:workspace')
            return { type: 'success', result: 'CANARY-REPLY' }
        })
        await sendUtility('p1', 'plain')
        await flushAudit()

        const stored = JSON.stringify(db().utilityConversations)
        const audit = auditText()

        expect(audit).not.toContain('CANARY-MSG')
        expect(audit).not.toContain('CANARY-REPLY')
        expect(audit).not.toContain('CANARY-WRITE')
        expect(stored).not.toContain('CANARY-MSG')
        expect(stored).not.toContain('CANARY-WRITE')
        expect(stored.split('CANARY-REPLY')).toHaveLength(2)
    })

    test('(G) S10 a before-tool-call deny through the real gate keeps the write_file text out of the audit bytes', async () => {
        const WS = 'internal:workspace'
        addRule({ label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] } })
        const loop = newToolLoop(null)
        loop.workspace = { id: W }
        loop.advertised = new Set([advertisedToolKey('write_file', WS)])

        const result = await authorizeToolCall('write_file', { path: 'n.md', text: 'CANARY-TOOL-TEXT' }, { mcpURL: WS, toolLoop: loop })
        await flushAudit()

        expect(JSON.stringify(result)).toContain('not allowed by a workspace rule')
        expect(auditText()).toContain('before-tool-call:')
        expect(auditText()).not.toContain('CANARY-TOOL-TEXT')
    })
})

describe('S11 leg 1: a workspace without hooks sends as before', () => {
    test('(G) the sent prompt is exactly the base array and the summary has no hookLabels key', async () => {
        await sendUtility('p1', 'hello')

        expect(lastArg().formated).toEqual(BASE_FORMATED)
        expect(getUtilityInstructions()).not.toHaveProperty('hookLabels')
    })
})

describe('S12: the refusal is audited by key only', () => {
    async function hookEntries() {
        await flushAudit()
        return (await listAudit()).filter((entry) => entry.why === 'hook')
    }

    test('(N) S12 a deny refusal writes one entry with the rule id and the conversation key', async () => {
        const id = addRule(DENY)
        await sendUtility('p1', LITERAL)

        const entries = await hookEntries()

        expect(entries).toHaveLength(1)
        expect(entries[0]).toMatchObject({ dec: 'refused', src: null, why: 'hook', tool: null, cap: null, srv: null, run: null, tgt: null, n: null, ws: W, mode: 'utility', conv: `utility:${openId()}`, hook: `before-send:${id}` })
        expect(Object.keys(entries[0]).sort()).toEqual([...BASE_KEYS, 'hook'].sort())
        expect(auditText()).not.toContain('blocked-word')
    })

    test('(N) S12 a locked workspace writes the locked key', async () => {
        setConfig({ v: 2, hooks: { v: 1, rules: [] } })
        await sendUtility('p1', 'hello')

        const entries = await hookEntries()

        expect(entries.map((entry) => entry.hook)).toEqual(['before-send:locked'])
    })

    test('(N) S12 Hybrid carries its own mode and key', async () => {
        utilityConversation.mode = 'hybrid'
        addRule(DENY)
        await sendUtility('p1', LITERAL)

        const entries = await hookEntries()

        expect(entries[0]).toMatchObject({ mode: 'hybrid', conv: `hybrid:${openId()}` })
    })
})

describe('S13: the event facts reach the rules', () => {
    async function openHybrid(): Promise<void> {
        utilityConversation.mode = 'hybrid'
        await newUtilityConversation(async () => true)
        setUtilityWorkspace(W)
    }

    test('(N) S13a a before-send deny scoped to Hybrid sends in Utility and refuses in Hybrid', async () => {
        addRule({ label: 'Hybrid only', on: 'before-send', do: 'deny', when: { modes: ['hybrid'] } })
        expect(await sendUtility('p1', 'hello')).toEqual({ status: 'sent', saved: true })

        await openHybrid()

        expect(await sendUtility('p1', 'hello')).toEqual({ status: 'refused', reason: 'hook-blocked', message: DENIED('Hybrid only') })
    })

    test('(N) S13b an after-reply rule judges the reply text, not the typed message', async () => {
        addRule({ label: 'Reply', on: 'after-reply', do: 'context', text: 'Seen.', when: { textContains: ['magic'] } })
        ok('the MAGIC reply')
        await sendUtility('p1', 'one')

        await sendUtility('p1', 'two')

        expect(system().endsWith(`${HEAD}- Reply: Seen.`)).toBe(true)
    })

    test('(G) S13b the typed message alone never fires an after-reply text rule', async () => {
        addRule({ label: 'Reply', on: 'after-reply', do: 'context', text: 'Seen.', when: { textContains: ['magic'] } })
        ok('a plain reply')
        await sendUtility('p1', 'magic in the message')

        await sendUtility('p1', 'two')

        expect(system()).not.toContain('- Reply:')
    })

    test('(N) S13c a stopped run queues its run-end rule for the next send', async () => {
        addRule({ label: 'Halted', on: 'run-end', do: 'context', text: 'Stopped.', when: { outcomes: ['stopped'] } })
        let release!: () => void
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.request.mockReset()
        h.request.mockResolvedValue({ type: 'success', result: 'reply' })
        h.request.mockImplementationOnce(async () => {
            await gate
            return { type: 'success', result: 'late' }
        })
        const hung = sendUtility('p1', 'hang')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))
        stopUtility()
        release()
        await hung

        await sendUtility('p1', 'next')

        expect(system().endsWith(`${HEAD}- Halted: Stopped.`)).toBe(true)
    })

    test('(N) S13d a run-start rule scoped to Hybrid joins in Hybrid and not in Utility', async () => {
        addRule(ctx('Hybrid start', 'H.', 'run-start', { modes: ['hybrid'] }))
        await sendUtility('p1', 'hello')
        expect(system()).not.toContain('- Hybrid start:')

        await openHybrid()
        await sendUtility('p1', 'hello')

        expect(system().endsWith(`${HEAD}- Hybrid start: H.`)).toBe(true)
    })

    test('(N) S13e the queue holds 2000 code points in all: a run-end line that does not fit stays out', async () => {
        addRule(ctx('A1', 'a'.repeat(900), 'after-reply'))
        addRule(ctx('A2', 'b'.repeat(900), 'after-reply'))
        addRule(ctx('E', 'e'.repeat(900), 'run-end', { outcomes: ['done'] }))
        await sendUtility('p1', 'one')

        await sendUtility('p1', 'two')

        expect(system()).toContain(`- A1: ${'a'.repeat(900)}`)
        expect(system()).toContain(`- A2: ${'b'.repeat(900)}`)
        expect(system()).not.toContain('- E:')
    })

    test('(N) S13f run-start rules obey the 2000 code point cap too', async () => {
        const sizes: Array<[string, string, number]> = [['L1', 'a', 900], ['L2', 'b', 900], ['L3', 'c', 900], ['L4', 'd', 100]]
        for (const [label, letter, size] of sizes) {
            addRule(ctx(label, letter.repeat(size), 'run-start'))
        }

        await sendUtility('p1', 'one')

        const sent = system()
        expect(sent).toContain(`- L1: ${'a'.repeat(900)}`)
        expect(sent).toContain(`- L2: ${'b'.repeat(900)}`)
        expect(sent).not.toContain('- L3:')
        expect(sent).toContain(`- L4: ${'d'.repeat(100)}`)
    })

    test('(N) S13g a conversation without a workspace carries no rules block, in Utility and Hybrid', async () => {
        addRule(ctx('Start', 'R.', 'run-start'))
        await sendUtility('p1', 'control')
        expect(system()).toContain('Workspace rules set by the user:')

        for (const mode of ['utility', 'hybrid'] as const) {
            utilityConversation.mode = mode
            await newUtilityConversation(async () => true)
            setUtilityWorkspace(null)
            expect(await sendUtility('p1', 'hello')).toMatchObject({ status: 'sent' })

            expect(system()).not.toContain('Workspace rules set by the user:')
        }
    })
})

// The exact array the base sends for `sendUtility('p1', 'hello')` over the seeded workspace; captured by running the base.
const BASE_FORMATED: Chat[] = [
    { role: 'system', content: 'Fix it.\n\nAGENTS.md (AGENTS.md):\nBe brief.' },
    { role: 'user', content: 'hello' },
]
