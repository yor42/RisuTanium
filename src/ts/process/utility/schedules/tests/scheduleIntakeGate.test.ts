/**
 * The intake's replay of a stored stream body (A1-T28, A1-T31 readRule): the real stream readers under the rule the host recorded,
 * with no run subject behind them. Gemini signatures are never saved, and the usage the stream reported comes back.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db, setDatabase: vi.fn() }))
vi.mock('src/ts/stores.svelte', () => ({
    get DBState() { return { db: h.db } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    bodyIntercepterStore: writable(null),
}))
vi.mock('src/ts/process/files/inlays', () => ({ saveInlayedSignature: vi.fn(async () => '') }))
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({
    addUsageTo: vi.fn(), reloadOpenConversation: vi.fn(), utilityCannotSave: () => null, utilityConversation: {},
}))
vi.mock('src/ts/process/utility/utilityRuns.svelte', () => ({ utilityRunLive: () => false }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/commitWait', () => ({ productionRunCommitDeps: vi.fn(), saveAndWait: vi.fn() }))

import { saveInlayedSignature } from 'src/ts/process/files/inlays'
import { LLMFormat } from 'src/ts/model/types'
import { replayScheduledBody } from '../scheduleIntake'

const encoder = new TextEncoder()
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

beforeEach(() => {
    vi.mocked(saveInlayedSignature).mockClear()
})

describe('replayScheduledBody', () => {
    test('an Anthropic stream gives its text under the recorded kind', async () => {
        const body = sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Good morning' } })
        const replayed = await replayScheduledBody({ kind: 'anthropic-stream' }, encoder.encode(body))
        expect(replayed.modelText).toBe('Good morning')
    })

    test('a Gemini stream with a thought signature gives only its text, saves no signature, and reports the usage', async () => {
        const body = 'data: ' + JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'gm', thoughtSignature: 'SIG' }] } }],
            usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7 },
        }) + '\n\n'
        const replayed = await replayScheduledBody({
            kind: 'gemini-stream', extractJson: null, jsonSchema: false, streamThoughts: false, saveSignatures: false,
            signatureSource: 'gemini-x', signatureFormat: LLMFormat.GoogleCloud,
        }, encoder.encode(body))
        expect(replayed.modelText).toBe('gm')
        expect(saveInlayedSignature).not.toHaveBeenCalled()
        expect(replayed.usage).toMatchObject({ input: 5, output: 7 })
    })

    test('a body read under the wrong kind gives no text, so the recorded kind is what selects the reader', async () => {
        const body = sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Good morning' } })
        const replayed = await replayScheduledBody({ kind: 'openai-responses-stream', extractJson: null, jsonSchema: false }, encoder.encode(body))
        expect(replayed.modelText).toBe('')
    })
})