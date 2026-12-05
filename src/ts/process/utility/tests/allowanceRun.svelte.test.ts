// @vitest-environment jsdom

/**
 * "Allow for this reply" at the Utility run owner (#1265 S3, MC-7192): the allowance ends with the run however it ends,
 * survives a cost-cap continue, ends at once on New, is never shared with another run, and its `via` reaches the stored
 * turn while the allowance itself is never stored. REAL: the conversation engine, the run registry, the tool gate and the
 * allowance module. MOCKED: the model request (it drives the gate with the run's own tool-loop state, as a provider does),
 * the approval dialog (a stub), `DBState` (a plain object) and the save request.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolDecision } from '../../mcp/toolApproval'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    store: null as ByteStore | null,
    asked: [] as string[],
    answer: 'run' as ToolDecision,
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../mcp/toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: { tool: string }): Promise<ToolDecision> => {
        h.asked.push(request.tool)
        return h.answer
    }),
}))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { authorizeToolCall } from '../../mcp/toolAuthorize'
import { allowanceKey, hasAllowance } from '../../mcp/toolAllowance.svelte'
import { resetToolGrantsForTests } from '../../mcp/toolGrants'
import { reportToolStep, type ToolLoopState } from '../../request/toolLoop'
import { getSavedConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    endUtilityAllowance, getUtilityAllowance, newUtilityConversation, openUtilityConversation, sendUtility, setUtilityPrompts, setUtilityWorkspace,
    stopUtility, utilityConversation, type CapPrompt,
} from '../utilityConversation.svelte'

type Arg = {
    toolLoop?: ToolLoopState
    usageProgress?: (soFar: { input: number, output: number, cacheRead: number, cacheWrite: number }) => void
}

const WS = 'internal:workspace'
const KEY = allowanceKey('w1', 'workspace-write')
const saveNow = vi.fn()
const prompts = {
    confirmDeleteOldest: vi.fn(async () => true),
    confirmCap: vi.fn(async (_info: CapPrompt) => false),
}

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [] }],
    }
}

function loopOf(arg: Arg): ToolLoopState {
    const loop = arg.toolLoop
    if (loop === undefined) {
        throw new Error('the run sent no tool loop')
    }
    return loop
}

/** One write call through the real gate with the run's own state, as a provider's tool round makes it. */
const write = (arg: Arg, path = 'a.md') => authorizeToolCall('write_file', { path, text: 'x' }, { mcpURL: WS, toolLoop: loopOf(arg) })

function deferred(): { promise: Promise<void>, resolve: () => void } {
    let resolve: () => void = () => { }
    const promise = new Promise<void>((done) => { resolve = done })
    return { promise, resolve }
}

const tick = () => new Promise<void>((done) => setTimeout(done, 0))

beforeEach(async () => {
    h.request.mockReset()
    h.asked.length = 0
    h.answer = 'run'
    h.store = createMemoryByteStore()
    saveNow.mockReset()
    prompts.confirmCap.mockReset()
    prompts.confirmCap.mockResolvedValue(false)
    resetToolGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    await newUtilityConversation(async () => true)
    setUtilityWorkspace('w1')
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

describe('the allowance ends with the run', () => {
    test('(M6) it is gone after the run resolves, and the next run starts with none', async () => {
        let first: ToolLoopState | undefined
        h.request.mockImplementation(async (arg: Arg) => {
            first = loopOf(arg)
            await write(arg)
            expect(hasAllowance(first, KEY)).toBe(true)
            expect(getUtilityAllowance()).toEqual(['workspace-write'])
            return { type: 'success', result: 'done' }
        })

        await sendUtility('p1', 'go')

        expect(hasAllowance(first!, KEY)).toBe(false)
        expect(getUtilityAllowance()).toEqual([])

        h.asked.length = 0
        h.request.mockImplementation(async (arg: Arg) => {
            await write(arg)
            return { type: 'success', result: 'done' }
        })
        await sendUtility('p1', 'again')
        expect(h.asked).toEqual(['write_file'])
    })

    test('Stop during the request ends it', async () => {
        let loop: ToolLoopState | undefined
        const release = deferred()
        h.request.mockImplementation(async (arg: Arg) => {
            loop = loopOf(arg)
            await write(arg)
            await release.promise
            return { type: 'fail', result: 'Aborted', endsTurn: true }
        })

        const sending = sendUtility('p1', 'go')
        await tick()
        expect(getUtilityAllowance()).toEqual(['workspace-write'])
        stopUtility()
        release.resolve()
        await sending

        expect(hasAllowance(loop!, KEY)).toBe(false)
        expect(getUtilityAllowance()).toEqual([])
    })

    test('a request that throws ends it', async () => {
        let loop: ToolLoopState | undefined
        h.request.mockImplementation(async (arg: Arg) => {
            loop = loopOf(arg)
            await write(arg)
            throw new Error('boom')
        })

        await sendUtility('p1', 'go')

        expect(hasAllowance(loop!, KEY)).toBe(false)
    })

    test('New during the run empties the chip at once and ends the allowance before the run unwinds', async () => {
        let loop: ToolLoopState | undefined
        const release = deferred()
        h.request.mockImplementation(async (arg: Arg) => {
            loop = loopOf(arg)
            await write(arg)
            await release.promise
            return { type: 'success', result: 'late' }
        })

        const sending = sendUtility('p1', 'go')
        await tick()
        expect(getUtilityAllowance()).toEqual(['workspace-write'])

        await newUtilityConversation(async () => true)

        expect(getUtilityAllowance()).toEqual([])
        expect(hasAllowance(loop!, KEY)).toBe(false)
        release.resolve()
        await sending
    })
})

describe('opening another conversation', () => {
    test('(E5) ends the live allowance at once, before the aborted run unwinds', async () => {
        h.request.mockImplementation(async () => ({ type: 'success', result: 'first' }))
        await sendUtility('p1', 'first')
        const savedId = utilityConversation.conversationId
        await newUtilityConversation(async () => true)
        setUtilityWorkspace('w1')

        let loop: ToolLoopState | undefined
        const release = deferred()
        h.request.mockImplementation(async (arg: Arg) => {
            loop = loopOf(arg)
            await write(arg)
            await release.promise
            return { type: 'success', result: 'late' }
        })
        const sending = sendUtility('p1', 'second')
        await tick()
        expect(hasAllowance(loop!, KEY)).toBe(true)

        expect(await openUtilityConversation(savedId, async () => true)).toBe('opened')

        expect(hasAllowance(loop!, KEY)).toBe(false)
        expect(getUtilityAllowance()).toEqual([])
        release.resolve()
        await sending
    })
})

describe('the cost-cap question (TS-27, M30)', () => {
    test('Continue keeps the allowance in the same run', async () => {
        prompts.confirmCap.mockResolvedValue(true)
        const seen: boolean[] = []
        h.request.mockImplementation(async (arg: Arg) => {
            const loop = loopOf(arg)
            await write(arg)
            arg.usageProgress?.({ input: 600_000, output: 0, cacheRead: 0, cacheWrite: 0 })
            expect(await loop.budget!()).toBe('go')
            seen.push(hasAllowance(loop, KEY))
            h.asked.length = 0
            await write(arg, 'b.md')
            seen.push(h.asked.length === 0)
            return { type: 'success', result: 'done' }
        })

        await sendUtility('p1', 'go')

        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
        expect(seen).toEqual([true, true])
    })

    test('Stop at the question aborts the run and ends the allowance', async () => {
        prompts.confirmCap.mockResolvedValue(false)
        let loop: ToolLoopState | undefined
        h.request.mockImplementation(async (arg: Arg) => {
            loop = loopOf(arg)
            await write(arg)
            arg.usageProgress?.({ input: 600_000, output: 0, cacheRead: 0, cacheWrite: 0 })
            expect(await loop.budget!()).toBe('stop')
            return { type: 'success', result: 'partial' }
        })

        await sendUtility('p1', 'go')

        expect(hasAllowance(loop!, KEY)).toBe(false)
        expect(getUtilityAllowance()).toEqual([])
    })
})

describe('one allowance per run', () => {
    test('(F3) an aborted run that unwinds late does not clear the next run chip or its allowance', async () => {
        const releaseA = deferred()
        const releaseB = deferred()
        let loopB: ToolLoopState | undefined
        h.request.mockImplementationOnce(async (arg: Arg) => {
            await write(arg)
            await releaseA.promise
            return { type: 'success', result: 'late' }
        })
        h.request.mockImplementationOnce(async (arg: Arg) => {
            loopB = loopOf(arg)
            await write(arg)
            await releaseB.promise
            return { type: 'success', result: 'done' }
        })

        const sendingA = sendUtility('p1', 'a')
        await tick()
        await newUtilityConversation(async () => true)
        setUtilityWorkspace('w1')
        const sendingB = sendUtility('p1', 'b')
        await tick()
        expect(getUtilityAllowance()).toEqual(['workspace-write'])

        releaseA.resolve()
        await sendingA

        expect(getUtilityAllowance()).toEqual(['workspace-write'])
        h.asked.length = 0
        await authorizeToolCall('write_file', { path: 'c.md', text: 'x' }, { mcpURL: WS, toolLoop: loopB })
        expect(h.asked).toEqual([])
        releaseB.resolve()
        await sendingB
    })

    test('(F2) End on the chip ends the allowance of the raw run state: the next write asks again', async () => {
        const release = deferred()
        let loop: ToolLoopState | undefined
        h.request.mockImplementation(async (arg: Arg) => {
            loop = loopOf(arg)
            await write(arg)
            await release.promise
            return { type: 'success', result: 'done' }
        })

        const sending = sendUtility('p1', 'go')
        await tick()
        h.asked.length = 0
        h.answer = 'once'

        endUtilityAllowance()

        expect(getUtilityAllowance()).toEqual([])
        expect(hasAllowance(loop!, KEY)).toBe(false)
        await authorizeToolCall('write_file', { path: 'z.md', text: 'x' }, { mcpURL: WS, toolLoop: loop })
        expect(h.asked).toEqual(['write_file'])
        release.resolve()
        await sending
    })

    test('a workspace is fixed for the run: another conversation with another workspace is not covered', async () => {
        ;(DBState as unknown as { db: { utilityWorkspaces: unknown[] } }).db.utilityWorkspaces.push({ id: 'w2', name: 'W2', createdAt: 1, files: [] })
        h.request.mockImplementation(async (arg: Arg) => {
            await write(arg)
            return { type: 'success', result: 'done' }
        })
        await sendUtility('p1', 'go')
        await newUtilityConversation(async () => true)
        setUtilityWorkspace('w2')
        h.asked.length = 0

        await sendUtility('p1', 'go')

        expect(h.asked).toEqual(['write_file'])
    })
})

describe('the step via is stored, the allowance never is (TS-11 persistence)', () => {
    test('a ran step with via run lands in the stored turn; reopening and sending again prompts', async () => {
        h.request.mockImplementation(async (arg: Arg) => {
            await write(arg)
            reportToolStep(loopOf(arg), 'write_file', { path: 'a.md', text: 'x' }, 'ran', undefined, 'run', 'internal:workspace')
            return { type: 'success', result: 'done' }
        })
        await sendUtility('p1', 'go')
        const id = utilityConversation.conversationId

        const stored = getSavedConversation(id)!
        const turn = stored.turns.at(-1)!
        expect(turn.steps).toEqual([{ name: 'write_file', summary: 'a.md', outcome: 'ran', via: 'run' }])
        expect(JSON.stringify(stored)).not.toMatch(/allowance|epoch/i)

        await newUtilityConversation(async () => true)
        expect(await openUtilityConversation(id, async () => true)).toBe('opened')
        h.asked.length = 0
        h.request.mockImplementation(async (arg: Arg) => {
            await write(arg)
            return { type: 'success', result: 'done' }
        })

        await sendUtility('p1', 'again')

        expect(h.asked).toEqual(['write_file'])
    })
})
