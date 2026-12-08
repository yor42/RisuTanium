// @vitest-environment jsdom

/**
 * The "allowed for this reply" chip of the Utility header (#1265 S3). REAL: the chip, the Utility run owner, the tool gate
 * and the allowance store. MOCKED: the model request (it drives the gate with the run's own state), the approval dialog and
 * `DBState`. The chip is hidden without a live allowance, appears when the gate grants one, and End ends the allowance of
 * the run's own state, so the next write asks again.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { language } from 'src/lang'
import type { ToolDecision } from 'src/ts/process/mcp/toolApproval'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    store: null as ByteStore | null,
    asked: [] as string[],
    answer: 'run' as ToolDecision,
}))

vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/process/mcp/toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: { tool: string }): Promise<ToolDecision> => {
        h.asked.push(request.tool)
        return h.answer
    }),
}))

import { LLMFormat } from 'src/ts/model/types'
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { authorizeToolCall } from 'src/ts/process/mcp/toolAuthorize'
import { allowanceKey, grantAllowance, hasAllowance } from 'src/ts/process/mcp/toolAllowance.svelte'
import { resetToolGrantsForTests } from 'src/ts/process/mcp/toolGrants'
import type { ToolLoopState } from 'src/ts/process/request/toolLoop'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, sendUtility, setUtilityWorkspace } from 'src/ts/process/utility/utilityConversation.svelte'
import AllowanceChip from '../AllowanceChip.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
const WS = 'internal:workspace'

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(AllowanceChip, { target }), target })
    flushSync()
    return target
}

const tick = () => new Promise<void>((done) => setTimeout(done, 0))

beforeEach(async () => {
    h.request.mockReset()
    h.asked.length = 0
    h.answer = 'run'
    h.store = createMemoryByteStore()
    resetToolGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [] }],
    }
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    setUtilityWorkspace('w1')
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        void unmount(instance)
        target.remove()
    }
    setConversationHooks(null)
    resetConversationWriter()
})

describe('AllowanceChip', () => {
    test('hidden at first, shown when the gate grants an allowance, End hides it and the next write asks', async () => {
        const root = open()
        expect(root.querySelector('[data-testid="utility-allowance"]')).toBeNull()

        let loop: ToolLoopState | undefined
        let release: () => void = () => { }
        const held = new Promise<void>((done) => { release = done })
        h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => {
            loop = arg.toolLoop
            await authorizeToolCall('write_file', { path: 'a.md', text: 'x' }, { mcpURL: WS, toolLoop: loop })
            await held
            return { type: 'success', result: 'done' }
        })
        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        await tick()
        flushSync()

        const chip = root.querySelector('[data-testid="utility-allowance"]')
        expect(chip).not.toBeNull()
        expect(root.querySelector('[data-testid="utility-allowance-text"]')?.textContent).toBe(language.utility.allowance.chip(language.utility.allowance.writes))
        const end = root.querySelector<HTMLButtonElement>('[data-testid="utility-allowance-end"]')!
        expect(end.getAttribute('aria-label')).toBe(language.utility.allowance.endLabel)
        expect(end.className).toContain('min-h-11')

        end.click()
        flushSync()

        expect(root.querySelector('[data-testid="utility-allowance"]')).toBeNull()
        expect(hasAllowance(loop!, allowanceKey('w1', 'workspace-write'))).toBe(false)
        h.asked.length = 0
        h.answer = 'once'
        await authorizeToolCall('write_file', { path: 'b.md', text: 'x' }, { mcpURL: WS, toolLoop: loop })
        expect(h.asked).toEqual(['write_file'])
        release()
        await sending
        flushSync()
        expect(root.querySelector('[data-testid="utility-allowance"]')).toBeNull()
    })

    test('(T71) both server classes read "server tools" once, beside the file wording; End ends them', async () => {
        const root = open()
        let loop: ToolLoopState | undefined
        let release: () => void = () => { }
        const held = new Promise<void>((done) => { release = done })
        const hash = 'a'.repeat(64)
        h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => {
            loop = arg.toolLoop
            grantAllowance(loop, allowanceKey('w1', 'network-mcp', `wsmcp:http/s1/${hash}`))
            grantAllowance(loop, allowanceKey('w1', 'stdio-call', `wsmcp:stdio/s2/${hash}`))
            grantAllowance(loop, allowanceKey('w1', 'workspace-write'))
            await held
            return { type: 'success', result: 'done' }
        })
        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        await tick()
        flushSync()

        const text = root.querySelector('[data-testid="utility-allowance-text"]')?.textContent
        expect(text).toBe(language.utility.allowance.chip([language.utility.allowance.servers, language.utility.allowance.writes].join(', ')))
        expect(language.utility.allowance.servers).toBe('server tools')
        expect(text!.split(language.utility.allowance.servers)).toHaveLength(2)

        root.querySelector<HTMLButtonElement>('[data-testid="utility-allowance-end"]')!.click()
        flushSync()
        expect(root.querySelector('[data-testid="utility-allowance"]')).toBeNull()
        expect(hasAllowance(loop!, allowanceKey('w1', 'network-mcp', `wsmcp:http/s1/${hash}`))).toBe(false)
        release()
        await sending
    })

    test('the chip goes when the run ends', async () => {
        const root = open()
        h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => {
            await authorizeToolCall('write_file', { path: 'a.md', text: 'x' }, { mcpURL: WS, toolLoop: arg.toolLoop })
            return { type: 'success', result: 'done' }
        })

        await sendUtility('p1', 'go')
        flushSync()

        expect(root.querySelector('[data-testid="utility-allowance"]')).toBeNull()
    })
})
