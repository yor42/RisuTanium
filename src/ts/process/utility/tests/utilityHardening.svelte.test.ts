/**
 * #1264: a Utility run with a workspace is capped by five consecutive failed tool calls as well as by the round budget,
 * the capped turn says which cap ended it, and Continue re-asks the same user message with a fresh budget.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { capResult, reportToolStep, roundLimitOf, TOOL_LOOP_MAX_CONSECUTIVE_ERRORS, TOOL_LOOP_MAX_ROUNDS, type ToolLoopState } from '../../request/toolLoop'
import { canContinueCapped } from '../conversations/conversationModel'
import { getSavedConversation } from '../conversations/conversationStore'
import { setToolRounds } from '../toolRounds'
import {
    continueUtility, newUtilityConversation, sendUtility, setUtilityWorkspace, utilityConversation,
} from '../utilityConversation.svelte'

type Arg = { toolLoop?: ToolLoopState, formated: Array<{ role: string, content: string }> }

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [] }],
    }
}

function lastTurn() {
    return utilityConversation.turns[utilityConversation.turns.length - 1]
}

/** A request whose provider reports `errors` failed calls through the run's loop and then ends the turn on the cap. */
function failsWithErrors(errors: number): void {
    h.request.mockImplementation(async (arg: Arg) => {
        for (let index = 0; index < errors; index++) {
            reportToolStep(arg.toolLoop, 'write_file', { path: 'a.md' }, 'error')
        }
        return arg.toolLoop?.capped ? capResult() : { type: 'success', result: 'done' }
    })
}

function failsOnRounds(): void {
    h.request.mockImplementation(async (arg: Arg) => {
        if (arg.toolLoop) {
            arg.toolLoop.capped = true
        }
        return capResult()
    })
}

beforeEach(async () => {
    h.request.mockReset()
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    setUtilityWorkspace('w1')
})

describe('the error cap of a Utility run', () => {
    test('a workspace run sets the consecutive error cap on its loop', async () => {
        h.request.mockResolvedValue({ type: 'success', result: 'done' })

        await sendUtility('p1', 'go')

        expect((h.request.mock.calls[0][0] as Arg).toolLoop?.maxConsecutiveErrors).toBe(TOOL_LOOP_MAX_CONSECUTIVE_ERRORS)
    })

    test('five failed calls in a row fail the turn with the error-cap text and mark it capped by errors', async () => {
        failsWithErrors(5)

        await sendUtility('p1', 'go')

        expect(lastTurn()).toMatchObject({
            state: 'failed',
            error: fillLang(language.utility.errorCapped, { errors: TOOL_LOOP_MAX_CONSECUTIVE_ERRORS }),
            capped: 'errors',
        })
    })

    test('four failed calls do not cap the turn', async () => {
        failsWithErrors(4)

        await sendUtility('p1', 'go')

        expect(lastTurn()).toMatchObject({ state: 'done', content: 'done' })
        expect(lastTurn().capped).toBeUndefined()
    })

    test('the round budget marks the turn capped by rounds and keeps the rounds text', async () => {
        failsOnRounds()

        await sendUtility('p1', 'go')

        expect(lastTurn()).toMatchObject({
            state: 'failed',
            error: fillLang(language.errors.toolLoopLimit, { rounds: TOOL_LOOP_MAX_ROUNDS }),
            capped: 'rounds',
        })
    })

    test('an ordinary failure is not marked capped', async () => {
        h.request.mockResolvedValue({ type: 'fail', result: 'boom' })

        await sendUtility('p1', 'go')

        expect(lastTurn()).toMatchObject({ state: 'failed', error: 'boom' })
        expect(lastTurn().capped).toBeUndefined()
    })
})

describe('continueUtility', () => {
    test('after a capped turn it re-asks the same user message with a fresh loop and leaves one pair', async () => {
        failsOnRounds()
        await sendUtility('p1', 'first')
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })

        await continueUtility('p1')

        expect(utilityConversation.turns).toEqual([
            { role: 'user', content: 'first' },
            { role: 'assistant', content: 'ok', state: 'done' },
        ])
        const first = h.request.mock.calls[0][0] as Arg
        const second = h.request.mock.calls[1][0] as Arg
        expect(second.toolLoop).not.toBe(first.toolLoop)
        expect(second.toolLoop?.capped).toBe(false)
        expect(second.toolLoop?.rounds).toBe(0)
        expect(second.formated.map((message) => message.role)).toEqual(['system', 'user'])
        expect(second.formated[1].content).toBe('first')
    })

    test('earlier turns stay in the prompt exactly as for a fresh send', async () => {
        h.request.mockResolvedValue({ type: 'success', result: 'one' })
        await sendUtility('p1', 'one')
        failsWithErrors(5)
        await sendUtility('p1', 'two')
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })

        await continueUtility('p1')

        const second = h.request.mock.calls[2][0] as Arg
        expect(second.formated.map((message) => message.content)).toEqual(['Fix it.', 'one', 'one', 'two'])
        expect(utilityConversation.turns).toHaveLength(4)
    })

    test('a continued turn that is capped again can be continued again', async () => {
        failsOnRounds()
        await sendUtility('p1', 'go')

        await continueUtility('p1')

        expect(lastTurn().capped).toBe('rounds')
        expect(utilityConversation.turns).toHaveLength(2)
    })

    test('it does nothing when the last turn is not capped', async () => {
        h.request.mockResolvedValue({ type: 'fail', result: 'boom' })
        await sendUtility('p1', 'go')

        await continueUtility('p1')

        expect(h.request).toHaveBeenCalledTimes(1)
        expect(utilityConversation.turns).toHaveLength(2)
    })

    test('it does nothing while a run is live', async () => {
        failsOnRounds()
        await sendUtility('p1', 'go')
        let release!: () => void
        h.request.mockImplementation(() => new Promise((resolve) => {
            release = () => resolve({ type: 'success', result: 'done' })
        }))
        const live = utilityConversation.turns.length
        utilityConversation.runId = 'live'

        await continueUtility('p1')

        expect(h.request).toHaveBeenCalledTimes(1)
        expect(utilityConversation.turns).toHaveLength(live)
        utilityConversation.runId = null
        release?.()
    })

    test('it does nothing on an empty conversation', async () => {
        await continueUtility('p1')

        expect(h.request).not.toHaveBeenCalled()
        expect(utilityConversation.turns).toEqual([])
    })
})

describe('the round limit of a Utility or Hybrid reply', () => {
    function loopOf(call: number): ToolLoopState {
        return (h.request.mock.calls[call][0] as Arg).toolLoop as ToolLoopState
    }

    test.each(['utility', 'hybrid'] as const)('S-T3 %s: the run root carries 25 when nothing is saved, the saved value, and a stored 400 as 250 without rewriting it', async (mode) => {
        h.request.mockResolvedValue({ type: 'success', result: 'done' })
        utilityConversation.mode = mode

        await sendUtility('p1', 'one')
        expect(loopOf(0).maxRounds).toBe(25)

        ;(DBState.db as unknown as { utilityToolRounds?: unknown }).utilityToolRounds = 40
        await sendUtility('p1', 'two')
        expect(loopOf(1).maxRounds).toBe(40)

        ;(DBState.db as unknown as { utilityToolRounds?: unknown }).utilityToolRounds = 400
        await sendUtility('p1', 'three')
        expect(loopOf(2).maxRounds).toBe(250)
        expect((DBState.db as unknown as { utilityToolRounds?: unknown }).utilityToolRounds).toBe(400)
    })

    test('S-T6 a rounds-capped turn at 40 stores the text naming 40 and is marked capped by rounds', async () => {
        ;(DBState.db as unknown as { utilityToolRounds?: unknown }).utilityToolRounds = 40
        failsOnRounds()

        await sendUtility('p1', 'go')

        expect(lastTurn()).toMatchObject({ state: 'failed', error: fillLang(language.errors.toolLoopLimit, { rounds: 40 }), capped: 'rounds' })
        expect(lastTurn().error).not.toContain('25')
        const saved = getSavedConversation(utilityConversation.conversationId)
        if (saved !== undefined) {
            expect(JSON.stringify(saved.turns)).toContain('40 rounds')
        }
    })

    test('S-T9 a change of the setting while a request is held does not move the live loop; the next send and Continue use it', async () => {
        ;(DBState.db as unknown as { utilityToolRounds?: unknown }).utilityToolRounds = 5
        let release!: () => void
        h.request.mockImplementation(() => new Promise((resolve) => {
            release = () => resolve({ type: 'success', result: 'done' })
        }))
        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))
        const live = loopOf(0)
        expect(live.maxRounds).toBe(5)

        expect(setToolRounds(8)).toEqual({ ok: true })

        expect(live.maxRounds).toBe(5)
        release()
        await sending
        expect(roundLimitOf(live)).toBe(5)

        failsOnRounds()
        await sendUtility('p1', 'again')
        expect(loopOf(1).maxRounds).toBe(8)
    })

    test('S-T8 Continue after a capped reply starts a fresh loop at the limit in effect then', async () => {
        ;(DBState.db as unknown as { utilityToolRounds?: unknown }).utilityToolRounds = 5
        failsOnRounds()
        await sendUtility('p1', 'go')
        expect(lastTurn()).toMatchObject({ capped: 'rounds', error: fillLang(language.errors.toolLoopLimit, { rounds: 5 }) })
        expect(canContinueCapped(lastTurn() as never)).toBe(true)
        setToolRounds(8)
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })

        await continueUtility('p1')

        const continued = loopOf(h.request.mock.calls.length - 1)
        expect(continued.maxRounds).toBe(8)
        expect(continued.rounds).toBe(0)
        expect(continued.capped).toBe(false)
    })
})
