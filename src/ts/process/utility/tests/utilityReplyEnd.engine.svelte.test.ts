/**
 * The engine reports each finished reply once, after the run's keep-alive has ended, for both modes and every surface, and
 * reports nothing for a reply that was stopped, failed, blank or refused. REAL: the conversation engine, the writer, the
 * assistant store, the in-flight registry and the reply end door. MOCKED: the request and `DBState`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ request: vi.fn() }))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true, isAndroidTransport: () => false }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../model/modellist', async () => {
    const types = await import('../../../model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
        isResolvedModelId: (id: string) => id === 'gpt4o',
    }
})

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { inFlightKinds } from '../../inFlightWork'
import { createAssistant } from '../assistants/assistantStore'
import { getSavedConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import { newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityPrompts, stopUtility, utilityConversation, type SendSurface } from '../utilityConversation.svelte'
import { onUtilityReplyEnd, type UtilityReplyEnd } from '../utilityReplyEnd'

interface Heard {
    end: UtilityReplyEnd
    inFlight: string[]
    stored: string | undefined
    open: string
}

let heard: Heard[] = []
let removers: Array<() => void> = []
let assistantId = ''

function listen(): void {
    removers.push(onUtilityReplyEnd((end) => {
        heard.push({
            end,
            inFlight: inFlightKinds(),
            stored: getSavedConversation(end.conversationId)?.turns.at(-1)?.content,
            open: end.openConversationId(),
        })
    }))
}

beforeEach(async () => {
    heard = []
    h.request.mockReset().mockResolvedValue({ type: 'success', result: 'fixed' })
    DBState.db = {
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', persona: 'VOICE', model: 'gpt4o' }],
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
    } as never
    setPageStorageMode({ kind: 'store2' })
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: () => { }, fetchLogRedactor: () => (_field, text) => text })
    const made = createAssistant({ presetId: 'p1' })
    assistantId = (made as { id?: string }).id ?? ''
    expect(assistantId).not.toBe('')
    await newUtilityConversation(async () => true)
    utilityConversation.mode = 'utility'
    listen()
})

afterEach(() => {
    for (const remove of removers.splice(0)) {
        remove()
    }
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
    utilityConversation.mode = 'utility'
    vi.restoreAllMocks()
})

async function startHybrid(): Promise<void> {
    await newUtilityConversation(async () => true)
    utilityConversation.mode = 'hybrid'
    expect(setUtilityAssistant(assistantId)).toBe(true)
}

describe('R6: the end of a finished reply', () => {
    test.each<[string, 'utility' | 'hybrid', SendSurface | undefined]>([
        ['a Utility send with no surface', 'utility', undefined],
        ['a Hybrid send with no surface', 'hybrid', undefined],
        ['a Hybrid screen send', 'hybrid', 'hybrid'],
        ['a Quick Chat send', 'hybrid', 'quick-chat'],
    ])('%s is reported once, after the stored reply and the release of the in-flight work', async (_name, mode, surface) => {
        if (mode === 'hybrid') {
            await startHybrid()
        }

        const result = await sendUtility('p1', 'broken', surface === undefined ? undefined : { surface })

        expect(result).toEqual({ status: 'sent', saved: true })
        expect(heard).toHaveLength(1)
        expect(heard[0].end).toMatchObject({ conversationId: utilityConversation.conversationId, mode, assistantId: mode === 'hybrid' ? assistantId : null })
        expect(heard[0].inFlight).toEqual([])
        expect(heard[0].stored).toBe('fixed')
        expect(heard[0].open).toBe(utilityConversation.conversationId)
    })

    test('a failed reply is not reported', async () => {
        h.request.mockResolvedValue({ type: 'fail', result: 'no' })

        await sendUtility('p1', 'broken')

        expect(utilityConversation.turns.at(-1)?.state).toBe('failed')
        expect(heard).toEqual([])
    })

    test('a blank reply is not reported', async () => {
        h.request.mockResolvedValue({ type: 'success', result: '  \n ' })

        await sendUtility('p1', 'broken')

        expect(heard).toEqual([])
    })

    test('a stopped reply that already has text is not reported', async () => {
        h.request.mockResolvedValue({ type: 'streaming', result: new ReadableStream<Record<string, string>>({ start(c) { c.enqueue({ '0': 'par' }) } }) })

        const sending = sendUtility('p1', 'broken')
        await vi.waitFor(() => expect(utilityConversation.turns.at(-1)?.content).toBe('par'))
        stopUtility()
        await sending

        expect(utilityConversation.turns.at(-1)).toMatchObject({ state: 'stopped', content: 'par' })
        expect(heard).toEqual([])
    })

    test('a refused send is not reported', async () => {
        const result = await sendUtility('p1', '   ')

        expect(result.status).toBe('refused')
        expect(heard).toEqual([])
    })

    test('a throwing listener leaves the result of the send as it is', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => { })
        removers.push(onUtilityReplyEnd(() => { throw new Error('listener') }))

        const result = await sendUtility('p1', 'broken')

        expect(result).toEqual({ status: 'sent', saved: true })
        expect(utilityConversation.turns.at(-1)).toMatchObject({ role: 'assistant', content: 'fixed', state: 'done' })
        expect(error).toHaveBeenCalledWith('A reply end listener failed:', expect.any(Error))
    })
})
