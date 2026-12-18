// @vitest-environment jsdom

/**
 * The Utility token cap and usage accumulation (#1266 S3). (R) = regression reproducer for the rule it names.
 * REAL: the conversation engine, the conversation writer, the run registry and the cap and usage model. MOCKED: the
 * model request (it feeds `usageSink` and `usageProgress` as the real capture would), `DBState` (a plain object), the
 * save request (a spy) and the prompts (stubs). The real provider capture is covered by `usageSink.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import type { ToolLoopState } from '../../request/toolLoop'
import { delegateSinkOf, type DelegateSink } from '../../mcp/delegateSink'
import { setSubTasksEnabled } from '../subTasksPref.svelte'
import type { Conversation, Placeholder } from '../conversations/conversationModel'
import { getSavedConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    deleteSavedConversation, getUtilityUsage, newUtilityConversation, openUtilityConversation, sendUtility, setUtilityCap, setUtilityPrompts,
    utilityConversation, type CapPrompt, type DeleteOldestPrompt,
} from '../utilityConversation.svelte'

type Arg = {
    toolLoop?: ToolLoopState
    usageSink?: (entry: UsageSinkEntry) => void
    usageProgress?: (soFar: { input: number, output: number, cacheRead: number, cacheWrite: number }) => void
}
type Db = Record<string, unknown> & { utilityConversations?: Array<Conversation | Placeholder> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [],
    }
}

const tokens = (input: number) => ({ input, output: 0, cacheRead: 0, cacheWrite: 0 })

/** A request that reports `spend` tokens through the sink, as a settled attempt does. */
function spends(spend: number, modelKey = 'm'): void {
    h.request.mockImplementation(async (arg: Arg) => {
        arg.usageSink?.({ modelKey, reported: tokens(spend), estimated: null })
        return { type: 'success', result: 'reply' }
    })
}

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async (_info: CapPrompt) => false),
}

beforeEach(async () => {
    h.request.mockReset()
    saveNow.mockReset()
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    prompts.confirmCap.mockReset()
    prompts.confirmCap.mockResolvedValue(false)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    await newUtilityConversation(async () => true)
    spends(0)
})

afterEach(() => {
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

const openId = () => utilityConversation.conversationId
const record = () => getSavedConversation(openId())!.record

describe('T16: the pre-send cap gate', () => {
    test('(R) a conversation over its cap asks, and Stop sends nothing, adds no turn and keeps the draft to the screen', async () => {
        spends(600_000)
        expect((await sendUtility('p1', 'first')).status).toBe('sent')
        expect(h.request).toHaveBeenCalledTimes(1)
        const turnsBefore = getSavedConversation(openId())!.turns.length

        const second = await sendUtility('p1', 'second')

        expect(second).toEqual({ status: 'refused', reason: 'cap-stopped', message: '' })
        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
        expect(prompts.confirmCap.mock.calls[0][0]).toEqual({ phase: 'pre-send', used: 600_000, limit: 500_000, run: expect.any(Array) })
        expect(h.request).toHaveBeenCalledTimes(1)
        expect(utilityConversation.turns).toHaveLength(2)
        expect(getSavedConversation(openId())!.turns).toHaveLength(turnsBefore)
        expect(utilityConversation.preparing).toBe(false)
    })

    test('with the cap off the same conversation asks nothing and sends again', async () => {
        expect(setUtilityCap(0)).toBe(true)
        spends(600_000)

        await sendUtility('p1', 'first')
        await sendUtility('p1', 'second')

        expect(prompts.confirmCap).not.toHaveBeenCalled()
        expect(h.request).toHaveBeenCalledTimes(2)
    })

    test('used exactly at the limit asks; one below does not (the gate is >=)', async () => {
        spends(500_000)
        await sendUtility('p1', 'first')
        expect((await sendUtility('p1', 'second')).status).toBe('refused')
        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)

        await newUtilityConversation(async () => true)
        prompts.confirmCap.mockClear()
        spends(499_999)
        await sendUtility('p1', 'first')
        expect((await sendUtility('p1', 'second')).status).toBe('sent')
        expect(prompts.confirmCap).not.toHaveBeenCalled()
    })

    test('without an installed prompt the dialog answers Stop: the gate never auto-continues', async () => {
        setUtilityPrompts({ confirmDeleteOldest: async () => true })
        spends(600_000)
        await sendUtility('p1', 'first')

        expect(await sendUtility('p1', 'second')).toMatchObject({ status: 'refused', reason: 'cap-stopped' })
        expect(h.request).toHaveBeenCalledTimes(1)
    })
})

describe('T27: Continue, edit and the allowance', () => {
    test('Continue sets allowance = used + cap and the next ask comes at that limit, not an added or a cumulative one', async () => {
        spends(1_200_000)
        await sendUtility('p1', 'one')
        prompts.confirmCap.mockResolvedValue(true)
        spends(499_999)

        expect((await sendUtility('p1', 'two')).status).toBe('sent')
        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
        expect(record().cap).toEqual({ allowance: 1_700_000 })

        spends(1)
        expect((await sendUtility('p1', 'three')).status).toBe('sent')
        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
        expect(getUtilityUsage().used).toBe(1_700_000)

        expect((await sendUtility('p1', 'four')).status).toBe('sent')
        expect(prompts.confirmCap).toHaveBeenCalledTimes(2)
        expect(prompts.confirmCap.mock.calls[1][0]).toEqual({ phase: 'pre-send', used: 1_700_000, limit: 1_700_000, run: expect.any(Array) })
        expect(record().cap).toEqual({ allowance: 2_200_000 })
    })

    test('an edit recomputes the allowance from the usage now; 0 removes the cap; a bad value changes nothing', async () => {
        spends(1_200_000)
        await sendUtility('p1', 'one')

        expect(setUtilityCap(300_000)).toBe(true)
        expect(record().cap).toEqual({ tokens: 300_000, allowance: 1_500_000 })
        expect(getUtilityUsage()).toMatchObject({ limit: 1_500_000, capTokens: 300_000 })
        expect(setUtilityCap(1.5)).toBe(false)
        expect(setUtilityCap(-1)).toBe(false)
        expect(setUtilityCap(Number.NaN)).toBe(false)
        expect(record().cap).toEqual({ tokens: 300_000, allowance: 1_500_000 })

        expect(setUtilityCap(0)).toBe(true)
        expect(record().cap).toEqual({ tokens: 0 })
        expect(getUtilityUsage().limit).toBeNull()
        await sendUtility('p1', 'two')
        expect(prompts.confirmCap).not.toHaveBeenCalled()
    })

    test('a read-only conversation refuses a cap edit', async () => {
        utilityConversation.readOnly = 'mode'

        expect(setUtilityCap(1000)).toBe(false)
        expect(utilityConversation.cap).toEqual({})
    })
})

describe('in-run budget', () => {
    /** A request that stands in for a provider's tool round: it reports progress, then asks the loop's budget. */
    function toolRound(progress: number[], seen: Array<'go' | 'stop'>): void {
        h.request.mockImplementation(async (arg: Arg) => {
            for (const sum of progress) {
                arg.usageProgress?.(tokens(sum))
                seen.push(await arg.toolLoop!.budget!())
                if (seen.at(-1) === 'stop') {
                    return { type: 'success', result: 'partial text' }
                }
            }
            return { type: 'success', result: 'done' }
        })
    }

    test('Stop ends the turn as stopped, never sets capped, and the dialog carries the run signal', async () => {
        const seen: Array<'go' | 'stop'> = []
        toolRound([600_000], seen)

        const result = await sendUtility('p1', 'go')

        expect(result.status).toBe('sent')
        expect(seen).toEqual(['stop'])
        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
        const info = prompts.confirmCap.mock.calls[0][0]
        expect(info).toMatchObject({ phase: 'in-run', used: 600_000, limit: 500_000 })
        expect(info.signal).toBeInstanceOf(AbortSignal)
        const last = utilityConversation.turns.at(-1)!
        expect(last.state).toBe('stopped')
        expect(last.capped).toBeUndefined()
        const stored = getSavedConversation(openId())!.turns.at(-1)!
        expect(stored).toMatchObject({ state: 'stopped' })
        expect(stored.capped).toBeUndefined()
        expect(utilityConversation.runId).toBeNull()
    })

    test('Continue keeps the run and moves the allowance to used + cap; the next ask comes at that limit', async () => {
        prompts.confirmCap.mockResolvedValue(true)
        const seen: Array<'go' | 'stop'> = []
        toolRound([600_000, 1_099_999, 1_100_000], seen)

        await sendUtility('p1', 'go')

        expect(seen).toEqual(['go', 'go', 'go'])
        expect(prompts.confirmCap).toHaveBeenCalledTimes(2)
        expect(prompts.confirmCap.mock.calls[1][0]).toMatchObject({ phase: 'in-run', used: 1_100_000, limit: 1_100_000 })
        expect(record().cap).toEqual({ allowance: 1_600_000 })
        expect(utilityConversation.turns.at(-1)!.state).toBe('done')
    })

    test('below the limit it never asks, and an off cap never asks', async () => {
        const seen: Array<'go' | 'stop'> = []
        toolRound([100, 499_999], seen)
        await sendUtility('p1', 'a')
        expect(seen).toEqual(['go', 'go'])

        await newUtilityConversation(async () => true)
        setUtilityCap(0)
        toolRound([9_000_000], seen)
        await sendUtility('p1', 'b')
        expect(prompts.confirmCap).not.toHaveBeenCalled()
    })

    test('the run counts earlier usage of the conversation plus the progress of the attempt in flight', async () => {
        spends(300_000)
        await sendUtility('p1', 'first')
        const seen: Array<'go' | 'stop'> = []
        toolRound([199_999, 200_000], seen)

        await sendUtility('p1', 'second')

        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
        expect(prompts.confirmCap.mock.calls[0][0]).toMatchObject({ phase: 'in-run', used: 500_000 })
    })

    test('a conversation that was replaced mid-run stops without asking', async () => {
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        let verdict: 'go' | 'stop' | null = null
        h.request.mockImplementation(async (arg: Arg) => {
            await gate
            verdict = await arg.toolLoop!.budget!()
            return { type: 'success', result: 'x' }
        })

        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        await newUtilityConversation(async () => true)
        release()
        await sending

        expect(verdict).toBe('stop')
        expect(prompts.confirmCap).not.toHaveBeenCalled()
    })
})

describe('a budget that throws', () => {
    test('ends the run as stopped, never as a rounds cap', async () => {
        prompts.confirmCap.mockRejectedValue(new Error('dialog failed'))
        const seen: Array<'go' | 'stop'> = []
        h.request.mockImplementation(async (arg: Arg) => {
            arg.usageProgress?.(tokens(600_000))
            seen.push(await arg.toolLoop!.budget!())
            return { type: 'success', result: 'x' }
        })

        await sendUtility('p1', 'go')

        expect(seen).toEqual(['stop'])
        const last = utilityConversation.turns.at(-1)!
        expect(last.state).toBe('stopped')
        expect(last.capped).toBeUndefined()
        expect(utilityConversation.runId).toBeNull()
    })
})

describe('T28: a pending cap dialog never continues on its own', () => {
    test('toggling visibility neither resolves the dialog nor lets the run go on; only Yes does', async () => {
        let answer: (value: boolean) => void = () => {}
        prompts.confirmCap.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))
        const seen: Array<'go' | 'stop'> = []
        h.request.mockImplementation(async (arg: Arg) => {
            arg.usageProgress?.(tokens(600_000))
            seen.push(await arg.toolLoop!.budget!())
            return { type: 'success', result: 'x' }
        })

        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(prompts.confirmCap).toHaveBeenCalledTimes(1))
        for (const hidden of [true, false, true, false]) {
            Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
            document.dispatchEvent(new Event('visibilitychange'))
        }
        await new Promise((resolve) => setTimeout(resolve, 10))

        expect(seen).toEqual([])
        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
        expect(utilityConversation.runId).not.toBeNull()

        answer(true)
        await sending

        expect(seen).toEqual(['go'])
    })
})

describe('persistence', () => {
    test('a saved conversation keeps its usage and cap in the record', async () => {
        spends(1000, 'a')
        await sendUtility('p1', 'one')
        spends(50, 'b')
        await sendUtility('p1', 'two')
        setUtilityCap(250_000)

        expect(record().usage).toEqual({ byModel: [
            { modelKey: 'a', i: 1000, o: 0, cr: 0, cw: 0, ei: 0, eo: 0 },
            { modelKey: 'b', i: 50, o: 0, cr: 0, cw: 0, ei: 0, eo: 0 },
        ] })
        expect(record().cap).toEqual({ tokens: 250_000, allowance: 251_050 })
    })

    test('carried nested members reach the record as plain JSON: structured-cloneable, with no undefined member', async () => {
        db().utilityConversations = [{
            id: 'deep', turns: [], record: {
                mode: 'utility', workspaceId: null, preset: null, title: 't', createdAt: 1, updatedAt: 1,
                usage: { byModel: [{ modelKey: 'm', i: 10, nested: { a: [1, { b: 2 }] } }], top: { x: { y: 1 } } },
                cap: { tokens: 5_000_000, deep: { z: [1, { w: 2 }] } },
            },
        }]
        expect(await openUtilityConversation('deep', async () => true)).toBe('opened')
        spends(5)

        await sendUtility('p1', 'one')
        expect(setUtilityCap(2000)).toBe(true)

        const undefinedMembers = (value: unknown, path = ''): string[] => {
            if (typeof value !== 'object' || value === null) {
                return []
            }
            return Object.entries(value).flatMap(([key, member]) => member === undefined ? [path + '/' + key] : undefinedMembers(member, path + '/' + key))
        }
        for (const stored of [record().usage, record().cap]) {
            expect(() => structuredClone(stored)).not.toThrow()
            expect(undefinedMembers(stored)).toEqual([])
        }
        expect(record().usage).toMatchObject({ top: { x: { y: 1 } }, byModel: [{ nested: { a: [1, { b: 2 }] }, i: 15 }] })
        expect(record().cap).toMatchObject({ deep: { z: [1, { w: 2 }] }, tokens: 2000 })
    })

    test('an unsaved conversation that becomes saved carries the usage it gathered', async () => {
        db().utilityConversations = [{
            id: 'old', record: { mode: 'utility', workspaceId: null, preset: null, title: 'old', createdAt: 1, updatedAt: 1 }, turns: [],
        }]
        db().utilityHistoryLimits = { count: 1 }
        prompts.confirmDeleteOldest.mockResolvedValueOnce(false)
        spends(1000)
        const first = await sendUtility('p1', 'unsaved')
        expect(first).toMatchObject({ status: 'sent', saved: false })
        expect(getSavedConversation(openId())).toBeUndefined()
        expect(getUtilityUsage().used).toBe(1000)

        // The saving send settles without reporting, so only the usage gathered while unsaved can reach the record.
        h.request.mockImplementation(async () => ({ type: 'fail', result: 'boom' }))
        const second = await sendUtility('p1', 'now saved')

        expect(second).toMatchObject({ status: 'sent', saved: true })
        expect(record().usage).toEqual({ byModel: [{ modelKey: 'm', i: 1000, o: 0, cr: 0, cw: 0, ei: 0, eo: 0 }] })
    })

    test('a cap edit made before the first send is written when the conversation is created', async () => {
        setUtilityCap(123_000)

        await sendUtility('p1', 'one')

        expect(record().cap).toEqual({ tokens: 123_000, allowance: 123_000 })
    })

    test('a sink that fires after the conversation was deleted does not bring it back', async () => {
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.request.mockImplementation(async (arg: Arg) => {
            await gate
            arg.usageSink?.({ modelKey: 'm', reported: tokens(5), estimated: null })
            return { type: 'success', result: 'x' }
        })
        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalled())
        const id = openId()

        expect(await deleteSavedConversation(id, async () => true)).toBe(true)
        release()
        await sending

        expect(getSavedConversation(id)).toBeUndefined()
        expect(db().utilityConversations ?? []).toHaveLength(0)
        expect(getUtilityUsage().used).toBe(0)
    })

    test('a sink that fires after the user moved on writes to the saved copy', async () => {
        spends(10)
        await sendUtility('p1', 'one')
        const id = openId()
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.request.mockImplementation(async (arg: Arg) => {
            await gate
            arg.usageSink?.({ modelKey: 'm', reported: tokens(5), estimated: null })
            return { type: 'success', result: 'x' }
        })
        const sending = sendUtility('p1', 'two')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(2))

        await newUtilityConversation(async () => true)
        release()
        await sending

        expect(getSavedConversation(id)!.record.usage).toEqual({ byModel: [{ modelKey: 'm', i: 15, o: 0, cr: 0, cw: 0, ei: 0, eo: 0 }] })
        expect(getUtilityUsage().used).toBe(0)
    })

    test('New resets usage and cap; opening a saved conversation loads them', async () => {
        spends(700)
        await sendUtility('p1', 'one')
        setUtilityCap(9000)
        const id = openId()

        await newUtilityConversation(async () => true)
        expect(utilityConversation.usage).toEqual({ byModel: [] })
        expect(utilityConversation.cap).toEqual({})
        expect(getUtilityUsage()).toMatchObject({ used: 0, limit: 500_000 })

        expect(await openUtilityConversation(id, async () => true)).toBe('opened')
        expect(getUtilityUsage()).toMatchObject({ used: 700, limit: 9700, capTokens: 9000 })
    })

    test('a record with a malformed usage or cap opens as empty and is not rewritten', async () => {
        db().utilityConversations = [{
            id: 'odd', record: { mode: 'utility', workspaceId: null, preset: null, title: 't', createdAt: 1, updatedAt: 1, usage: 'junk', cap: [1] },
            turns: [],
        }]

        expect(await openUtilityConversation('odd', async () => true)).toBe('opened')

        expect(getUtilityUsage()).toMatchObject({ used: 0, limit: 500_000 })
        expect(getSavedConversation('odd')!.record.usage).toBe('junk')
    })

    describe('carry of stored members this build does not know', () => {
        const base = { mode: 'utility', workspaceId: null, preset: null, title: 't', createdAt: 1, updatedAt: 1 }

        test('(R) a send and a cap edit keep unknown usage, row and cap members', async () => {
            db().utilityConversations = [{
                id: 'new', turns: [], record: {
                    ...base,
                    usage: { byModel: [{ modelKey: 'm', i: 10, r: 99 }], byPurpose: { x: 1 } },
                    cap: { tokens: 5_000_000, mode: 'hard' },
                },
            }]
            expect(await openUtilityConversation('new', async () => true)).toBe('opened')
            spends(5)

            await sendUtility('p1', 'one')
            expect(setUtilityCap(2000)).toBe(true)

            expect(getSavedConversation('new')!.record.usage).toEqual({
                byPurpose: { x: 1 },
                byModel: [{ r: 99, modelKey: 'm', i: 15, o: 0, cr: 0, cw: 0, ei: 0, eo: 0 }],
            })
            expect(getSavedConversation('new')!.record.cap).toEqual({ mode: 'hard', tokens: 2000, allowance: 2015 })

            expect(setUtilityCap(0)).toBe(true)
            expect(getSavedConversation('new')!.record.cap).toEqual({ mode: 'hard', tokens: 0 })
        })

        test('(R) an unreadable stored usage or cap is counted in memory and never written over', async () => {
            const usage = { v: 2, totals: [1, 2, 3] }
            db().utilityConversations = [{ id: 'odd', turns: [], record: { ...base, usage, cap: [1, 2] } }]
            const before = JSON.stringify({ usage, cap: [1, 2] })
            expect(await openUtilityConversation('odd', async () => true)).toBe('opened')
            spends(5)

            await sendUtility('p1', 'one')
            expect(setUtilityCap(2000)).toBe(true)

            const stored = getSavedConversation('odd')!.record
            expect(JSON.stringify({ usage: stored.usage, cap: stored.cap })).toBe(before)
            expect(getUtilityUsage().used).toBe(5)
        })

        describe.each([[[1, 2]], ['junk']])('(R) Continue over an unreadable stored cap %j leaves it unchanged', (storedCap) => {
            const openOver = async (usage: unknown) => {
                db().utilityConversations = [{
                    id: 'odd', turns: [], record: { ...base, ...(usage === undefined ? {} : { usage }), cap: storedCap },
                }]
                expect(await openUtilityConversation('odd', async () => true)).toBe('opened')
                prompts.confirmCap.mockResolvedValue(true)
            }

            test('pre-send', async () => {
                await openOver({ byModel: [{ modelKey: 'm', i: 600_000 }] })
                spends(5)

                expect((await sendUtility('p1', 'go')).status).toBe('sent')

                expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
                expect(prompts.confirmCap.mock.calls[0][0]).toMatchObject({ phase: 'pre-send', used: 600_000 })
                expect(getSavedConversation('odd')!.record.cap).toEqual(storedCap)
            })

            test('in-run', async () => {
                await openOver(undefined)
                const seen: Array<'go' | 'stop'> = []
                h.request.mockImplementation(async (arg: Arg) => {
                    arg.usageProgress?.(tokens(600_000))
                    seen.push(await arg.toolLoop!.budget!())
                    return { type: 'success', result: 'x' }
                })

                await sendUtility('p1', 'go')

                expect(seen).toEqual(['go'])
                expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
                expect(prompts.confirmCap.mock.calls[0][0]).toMatchObject({ phase: 'in-run', used: 600_000 })
                expect(getSavedConversation('odd')!.record.cap).toEqual(storedCap)
            })
        })

        test('(R) a sink after the user moved on does not write over an unreadable stored usage', async () => {
            db().utilityConversations = [{ id: 'odd', turns: [], record: { ...base, usage: 'junk' } }]
            expect(await openUtilityConversation('odd', async () => true)).toBe('opened')
            let release: () => void = () => {}
            const gate = new Promise<void>((resolve) => { release = resolve })
            h.request.mockImplementation(async (arg: Arg) => {
                await gate
                arg.usageSink?.({ modelKey: 'm', reported: tokens(5), estimated: null })
                return { type: 'success', result: 'x' }
            })
            const sending = sendUtility('p1', 'go')
            await vi.waitFor(() => expect(h.request).toHaveBeenCalled())

            await newUtilityConversation(async () => true)
            release()
            await sending

            expect(getSavedConversation('odd')!.record.usage).toBe('junk')
        })
    })

    test('an estimate shows as estimated in the usage view and counts toward used', async () => {
        h.request.mockImplementation(async (arg: Arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: null, estimated: { input: 40, output: 2 } })
            return { type: 'success', result: 'x' }
        })

        await sendUtility('p1', 'one')

        expect(getUtilityUsage()).toMatchObject({ used: 42, estimated: true })
        expect(getUtilityUsage().cost).toEqual({ kind: 'unknown' })
    })
})

describe('A-T7 a sub-task\'s spend counts against the conversation cap', () => {
    /** A request that stands in for the parent's tool round that called `delegate_task`: it reaches the owner's sink as the sub-task does. */
    function delegating(body: (sink: DelegateSink, loop: ToolLoopState) => Promise<void>): void {
        h.request.mockImplementation(async (arg: Arg) => {
            const sink = delegateSinkOf(arg.toolLoop)
            expect(sink, 'the run registered no sub-task sink').toBeDefined()
            await body(sink!, arg.toolLoop!)
            return { type: 'success', result: 'parent reply' }
        })
    }

    beforeEach(() => {
        setSubTasksEnabled(true)
    })

    afterEach(() => {
        setSubTasksEnabled(false)
    })

    test('(R) progress past the cap asks once; declining aborts the root signal the child shares', async () => {
        let asked: 'go' | 'stop' | null = null
        let signal: AbortSignal | null = null
        delegating(async (sink, loop) => {
            sink.progress(600_000)
            asked = await loop.budget!()
            signal = loop.signal
        })

        await sendUtility('p1', 'go')

        expect(asked).toBe('stop')
        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
        expect(prompts.confirmCap.mock.calls[0][0]).toMatchObject({ phase: 'in-run', used: 600_000, limit: 500_000 })
        expect(signal!.aborted).toBe(true)
        expect(utilityConversation.turns.at(-1)!.state).toBe('stopped')
    })

    test('(R) the child usage lands in the conversation and clears the in-flight count, so it is not counted twice', async () => {
        prompts.confirmCap.mockResolvedValue(true)
        const seen: Array<'go' | 'stop'> = []
        delegating(async (sink, loop) => {
            sink.progress(600_000)
            seen.push(await loop.budget!())
            sink.usage({ modelKey: 'm', reported: tokens(600_000), estimated: null })
            seen.push(await loop.budget!())
        })

        await sendUtility('p1', 'go')

        expect(seen).toEqual(['go', 'go'])
        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
        expect(record().usage).toEqual({ byModel: [{ modelKey: 'm', i: 600_000, o: 0, cr: 0, cw: 0, ei: 0, eo: 0 }] })
        expect(utilityConversation.lastPrompt).toBeNull()
    })
})
