// @vitest-environment jsdom

/**
 * A Utility or Hybrid run holds the Android keep-alive (#2195). RR = regression reproducer (red on the base, where no
 * run begins an in-flight token), CG = compatibility guard (passes before and after).
 * REAL: the conversation engine, the conversation writer, the run registry and the in-flight registry. MOCKED: the model
 * request (a script that can hide the page or open a wait), the tokenizer, `DBState`, the save request, the prompts, the
 * save hold and the reply notifications (spies). The approval card itself is covered by the toolAuthorize suite: here the
 * request stands in for it through `toolLoop.onUserWait`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    hold: vi.fn(),
    notify: vi.fn(),
    cancel: vi.fn(),
    settleThrows: false,
    appendFails: false,
    onToken: undefined as undefined | (() => void),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../../../tokenizer', () => ({
    tokenizeNum: async (text: string) => {
        h.onToken?.()
        return new Array<number>(text.length).fill(0)
    },
}))
vi.mock('../../hiddenReplySaveGuard', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../hiddenReplySaveGuard')>()),
    holdHiddenReplySave: h.hold,
}))
vi.mock('../../../android/replyNotifications.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../android/replyNotifications.svelte')>()),
    notifyReply: h.notify,
    cancelReplyNotification: h.cancel,
}))
vi.mock('../conversations/conversationStore', async (importOriginal) => {
    const original = await importOriginal<typeof import('../conversations/conversationStore')>()
    return {
        ...original,
        appendUserTurn: (...args: Parameters<typeof original.appendUserTurn>) => (h.appendFails ? { ok: false as const, reason: 'absent' as const } : original.appendUserTurn(...args)),
        settleAssistantTurn: (...args: Parameters<typeof original.settleAssistantTurn>) => {
            if (h.settleThrows) {
                throw new Error('settle failed')
            }
            return original.settleAssistantTurn(...args)
        },
    }
})
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import { inFlightKinds, resetInFlightForTest, subscribeInFlight, takeRunOutcome } from '../../inFlightWork'
import type { ToolLoopState } from '../../request/toolLoop'
import { resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    compactUtilityNow, newUtilityConversation, sendUtility, setUtilityPrompts, setUtilityWorkspace, stopUtility, utilityConversation, utilitySelection,
} from '../utilityConversation.svelte'
import { setInTray } from '../../../desktopShell/trayState.svelte'
import { abortAllUtilityRuns } from '../utilityRuns.svelte'

type Arg = {
    formated: Array<{ role: string, content: string }>
    useStreaming: boolean
    usageSink?: (entry: UsageSinkEntry) => void
    toolLoop?: ToolLoopState
}

const saveNow = vi.fn()
const prompts = {
    confirmDeleteOldest: vi.fn(async () => true),
    confirmCap: vi.fn(async () => false),
}

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
    }
}

function setVisibility(state: 'hidden' | 'visible'): void {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
}

const hasUtility = () => inFlightKinds().includes('utility')

beforeEach(async () => {
    resetInFlightForTest()
    setVisibility('visible')
    h.request.mockReset()
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.hold.mockReset()
    h.notify.mockReset()
    h.cancel.mockReset()
    h.settleThrows = false
    h.appendFails = false
    h.onToken = undefined
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    prompts.confirmCap.mockReset()
    prompts.confirmCap.mockResolvedValue(false)
    saveNow.mockReset()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    setUtilityWorkspace(null)
    takeRunOutcome()
})

afterEach(() => {
    setVisibility('visible')
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
    resetInFlightForTest()
})

describe('T1: the run holds a utility token while its request is pending', () => {
    test('(RR) a streamed run without a workspace', async () => {
        const seen: boolean[] = []
        h.request.mockImplementation(async () => {
            seen.push(hasUtility())
            return { type: 'success', result: 'reply' }
        })

        expect((await sendUtility('p1', 'hello')).status).toBe('sent')

        expect(seen).toEqual([true])
        expect(inFlightKinds()).toEqual([])
    })

    test('(RR) a workspace run, whose request offers tools', async () => {
        setUtilityWorkspace('w1')
        const seen: Array<{ streaming: boolean, live: boolean }> = []
        h.request.mockImplementation(async (arg: Arg) => {
            seen.push({ streaming: arg.useStreaming, live: hasUtility() })
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect(seen).toEqual([{ streaming: true, live: true }])
        expect(inFlightKinds()).toEqual([])
    })

    test('(RR) T1b: the token is begun while the page is visible, before the first wait of the run', async () => {
        h.limit.mockReturnValue(100_000)
        // The tokenizer is the first awaited dependency after the stale check; the page hides there.
        h.onToken = () => {
            h.onToken = undefined
            setVisibility('hidden')
        }
        const seen: boolean[] = []
        h.request.mockImplementation(async () => {
            seen.push(hasUtility())
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect(h.onToken).toBeUndefined()
        expect(seen).toEqual([true])
    })

    test('(RR) a stopped run records the stopped outcome of the card', async () => {
        h.request.mockImplementation(async (_arg: Arg, _kind: string, signal: AbortSignal) => {
            abortAllUtilityRuns()
            expect(signal.aborted).toBe(true)
            return { type: 'success', result: 'partial' }
        })

        await sendUtility('p1', 'hello')

        expect(utilityConversation.turns.at(-1)?.state).toBe('stopped')
        expect(takeRunOutcome()).toEqual({ outcome: 'stopped', target: null, count: 1 })
    })

    test('(RR) the in-app Stop path is the same abort', async () => {
        h.request.mockImplementation(async () => {
            stopUtility()
            return { type: 'success', result: 'partial' }
        })

        await sendUtility('p1', 'hello')

        expect(takeRunOutcome()).toEqual({ outcome: 'stopped', target: null, count: 1 })
    })
})

describe('T3: a run that ends hidden holds the save before its token ends', () => {
    test('(RR) the save hold is taken while the utility token is still live', async () => {
        const seen: string[][] = []
        h.hold.mockImplementation(() => { seen.push(inFlightKinds()) })
        h.request.mockImplementation(async () => {
            setVisibility('hidden')
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect(seen).toEqual([['utility']])
        expect(inFlightKinds()).toEqual([])
    })

    test('(CG) a run that ends visible takes no save hold', async () => {
        await sendUtility('p1', 'hello')

        expect(h.hold).not.toHaveBeenCalled()
    })
})

describe('T7: a user wait of a hidden run', () => {
    test('(RR) releases the token at once, posts needs-you under the utility key (the approval itself: toolAuthorize T9)', async () => {
        const trace: Array<number | boolean> = []
        const signals: AbortSignal[] = []
        h.request.mockImplementation(async (arg: Arg, _kind: string, signal: AbortSignal) => {
            signals.push(signal)
            setVisibility('hidden')
            const end = arg.toolLoop!.onUserWait!()
            trace.push(hasUtility())
            trace.push(h.notify.mock.calls.length)
            end()
            trace.push(h.cancel.mock.calls.length)
            trace.push(hasUtility())
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect(trace).toEqual([false, 1, 1, false])
        // A hidden wait releases the keep-alive only: the run itself goes on and completes.
        expect(signals[0].aborted).toBe(false)
        expect(utilityConversation.turns.at(-1)?.state).toBe('done')
        expect(h.notify.mock.calls[0][0]).toBe('utility:needs-you')
        expect(h.cancel.mock.calls[0][0]).toBe('utility:needs-you')
    })

    test('(RR) a wait open at the hide releases, and the return takes the token again', async () => {
        const trace: boolean[] = []
        h.request.mockImplementation(async (arg: Arg) => {
            const end = arg.toolLoop!.onUserWait!()
            trace.push(hasUtility())
            setVisibility('hidden')
            trace.push(hasUtility())
            setVisibility('visible')
            trace.push(hasUtility())
            end()
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect(trace).toEqual([true, false, true])
        expect(h.notify).toHaveBeenCalledTimes(1)
        expect(h.cancel).toHaveBeenCalled()
    })
})

describe('T7b: the cap questions of a hidden page post needs-you', () => {
    test('(RR) the pre-send question', async () => {
        h.request.mockImplementation(async (arg: Arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: { input: 600_000, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
            return { type: 'success', result: 'reply' }
        })
        await sendUtility('p1', 'first')
        h.notify.mockClear()
        let seen: { notified: number, live: boolean } | null = null
        prompts.confirmCap.mockImplementation(async () => {
            setVisibility('hidden')
            seen = { notified: h.notify.mock.calls.length, live: hasUtility() }
            return false
        })

        const second = await sendUtility('p1', 'second')

        expect(second).toMatchObject({ status: 'refused', reason: 'cap-stopped' })
        expect(seen).toEqual({ notified: 1, live: false })
        expect(h.notify.mock.calls[0][0]).toBe('utility:needs-you')
        expect(h.cancel).toHaveBeenCalled()
    })

    test('(RR) the pre-send delete-oldest question', async () => {
        await sendUtility('p1', 'first')
        await newUtilityConversation(async () => true)
        ;(DBState.db as unknown as { utilityHistoryLimits: unknown }).utilityHistoryLimits = { count: 1 }
        h.notify.mockClear()
        h.cancel.mockClear()
        let seen: { notified: number, live: boolean } | null = null
        prompts.confirmDeleteOldest.mockImplementationOnce(async () => {
            setVisibility('hidden')
            seen = { notified: h.notify.mock.calls.length, live: hasUtility() }
            return false
        })

        await sendUtility('p1', 'second')

        expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(1)
        expect(seen).toEqual({ notified: 1, live: false })
        expect(h.notify.mock.calls[0][0]).toBe('utility:needs-you')
        expect(h.cancel).toHaveBeenCalled()
    })

    test('(RR) the in-run question', async () => {
        let notified = 0
        prompts.confirmCap.mockImplementation(async () => {
            notified = h.notify.mock.calls.length
            return false
        })
        h.request.mockImplementation(async (arg: Arg) => {
            ;(arg as unknown as { usageProgress: (soFar: { input: number, output: number, cacheRead: number, cacheWrite: number }) => void })
                .usageProgress?.({ input: 600_000, output: 0, cacheRead: 0, cacheWrite: 0 })
            setVisibility('hidden')
            await arg.toolLoop!.budget!()
            return { type: 'success', result: 'partial' }
        })

        await sendUtility('p1', 'hello')

        expect(notified).toBe(1)
    })
})

describe('T8: refusals and throws leave no token', () => {
    function trackBegins(): { begins: () => number, stop: () => void } {
        let count = 0
        let had = false
        const stop = subscribeInFlight(() => {
            const now = hasUtility()
            if (now && !had) {
                count += 1
            }
            had = now
        })
        return { begins: () => count, stop }
    }

    test('(CG) busy, empty, a missing preset and a throwing preparation begin no token', async () => {
        const log = trackBegins()
        utilityConversation.runId = 'someone-else'
        expect(await sendUtility('p1', 'hello')).toMatchObject({ status: 'refused', reason: 'busy' })
        utilityConversation.runId = null
        expect(await sendUtility('p1', '   ')).toMatchObject({ status: 'refused', reason: 'empty' })
        expect(await sendUtility('nope', 'hello')).toMatchObject({ status: 'refused', reason: 'preset-gone' })
        ;(DBState as unknown as { db: unknown }).db = {
            get taskPresets(): never {
                throw new Error('preparation failed')
            },
        }
        await expect(sendUtility('p1', 'hello')).rejects.toThrow('preparation failed')
        utilityConversation.preparing = false

        expect(log.begins()).toBe(0)
        expect(inFlightKinds()).toEqual([])
        log.stop()
    })
})

describe('T8b: a refusal after the token began ends it', () => {
    test('(RR) a refused write of the user turn leaves no token, though no assistant turn exists yet', async () => {
        await sendUtility('p1', 'first')
        h.appendFails = true
        const during: boolean[] = []
        const stop = subscribeInFlight(() => { during.push(hasUtility()) })

        const second = await sendUtility('p1', 'second')
        stop()

        expect(second).toMatchObject({ status: 'refused', reason: 'stale' })
        expect(during).toContain(true)
        expect(hasUtility()).toBe(false)
        expect(inFlightKinds()).toEqual([])
    })
})

describe('T15: a throwing settle still ends the token', () => {
    test('(CG) settleAssistantTurn throws', async () => {
        h.settleThrows = true

        await expect(sendUtility('p1', 'hello')).rejects.toThrow('settle failed')

        expect(inFlightKinds()).toEqual([])
    })
})

describe('T14: Compact now holds the keep-alive', () => {
    test('(RR) the summary request runs under a utility token, which ends with the run', async () => {
        for (let index = 0; index < 2; index++) {
            await sendUtility('p1', `U${index}${'u'.repeat(198)}`)
        }
        const seen: boolean[] = []
        h.request.mockImplementation(async () => {
            seen.push(hasUtility())
            return { type: 'success', result: 'SUMMARY' }
        })

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(seen).toEqual([true])
        expect(inFlightKinds()).toEqual([])
    })

    test('(RR) a hidden Compact now takes the save hold before its token ends', async () => {
        for (let index = 0; index < 2; index++) {
            await sendUtility('p1', `U${index}${'u'.repeat(198)}`)
        }
        const seen: string[][] = []
        h.hold.mockImplementation(() => { seen.push(inFlightKinds()) })
        h.request.mockImplementation(async () => {
            setVisibility('hidden')
            return { type: 'success', result: 'SUMMARY' }
        })

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(seen).toEqual([['utility']])
    })

    test('(RR) a throwing save hold of a hidden Compact now still ends the token', async () => {
        for (let index = 0; index < 2; index++) {
            await sendUtility('p1', `U${index}${'u'.repeat(198)}`)
        }
        h.hold.mockImplementation(() => { throw new Error('hold failed') })
        h.request.mockImplementation(async () => {
            setVisibility('hidden')
            return { type: 'success', result: 'SUMMARY' }
        })

        await expect(compactUtilityNow('p1')).rejects.toThrow('hold failed')

        expect(hasUtility()).toBe(false)
        expect(inFlightKinds()).toEqual([])
    })
})

describe('#2560: the owner of a run offers Stop on its approval card', () => {
    test('(RR) the root loop carries onStop, and calling it aborts the signal of that run', async () => {
        const seen: { offered: boolean, before: boolean, after: boolean }[] = []
        h.request.mockImplementation(async (arg: Arg, _kind: string, signal: AbortSignal) => {
            const stop = arg.toolLoop!.onStop
            const before = signal.aborted
            stop?.()
            seen.push({ offered: stop !== undefined, before, after: signal.aborted })
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect(seen).toEqual([{ offered: true, before: false, after: true }])
    })
})

describe('T25: the tray never reaches the keep-alive or the save hold', () => {
    const real = (globalThis as { Notification?: unknown }).Notification
    afterEach(() => {
        setInTray(false)
        Object.defineProperty(globalThis, 'Notification', { configurable: true, writable: true, value: real })
    })

    /** A run with one user wait, in the tray from `from`; what the keep-alive did. */
    async function observe(from: 'never' | 'the run' | 'the wait') {
        h.hold.mockClear()
        h.notify.mockClear()
        const seen: boolean[] = []
        h.request.mockImplementation(async (arg: Arg) => {
            if (from === 'the run') setInTray(true)
            const end = arg.toolLoop!.onUserWait!()
            if (from === 'the wait') setInTray(true)
            seen.push(hasUtility())
            end()
            seen.push(hasUtility())
            return { type: 'success', result: 'reply' }
        })
        await sendUtility('p1', 'hello')
        const result = { seen, hold: h.hold.mock.calls.length, notify: h.notify.mock.calls.length, left: inFlightKinds() }
        setInTray(false)
        takeRunOutcome()
        return result
    }

    test('a wait in the tray, or a tray hide during a wait, holds the token and takes no save hold, like a run without the tray', async () => {
        const visible = await observe('never')
        expect(visible).toEqual({ seen: [true, true], hold: 0, notify: 0, left: [] })
        expect(await observe('the run')).toEqual(visible)
        expect(await observe('the wait')).toEqual(visible)
    })

    test('a wait in the tray posts the desktop notice through the run', async () => {
        const posted: string[] = []
        Object.defineProperty(globalThis, 'Notification', {
            configurable: true,
            writable: true,
            value: class {
                static permission = 'granted'
                constructor(title: string) { posted.push(title) }
                close() {}
            },
        })
        setInTray(true)
        h.request.mockImplementation(async (arg: Arg) => {
            const end = arg.toolLoop!.onUserWait!()
            await new Promise((resolve) => setTimeout(resolve, 0))
            end()
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect(posted).toHaveLength(1)
    })
})
