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
import { newConversationRecord } from '../../conversations/conversationStore'
import { LLMFormat } from 'src/ts/model/types'
import { createScheduleIntake, replayScheduledBody, type IntakeSeams } from '../scheduleIntake'
import type { HostFailedRun } from '../scheduleClaimPort'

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

describe('T19: a stored body that ended in a server error settles as failed in the intake, with the real replay', () => {
    const SLOT = '2026-12-19T07:00'
    const SLOT_AT = 1_766_000_000_000
    const data = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`
    const chat = { kind: 'openai-chat-stream', deepSeekThinkingOutput: false, extractJson: null, jsonSchema: false, multiGen: false }

    const gemini = {
        kind: 'gemini-stream', extractJson: null, jsonSchema: false, streamThoughts: false, saveSignatures: false,
        signatureSource: 'gemini-x', signatureFormat: LLMFormat.GoogleCloud,
    }
    const geminiError = { error: { code: 503, message: 'overloaded', status: 'UNAVAILABLE' } }

    test.each([
        ['Gemini, error only', gemini, data(geminiError)],
        ['Gemini, text then error', gemini, data({ candidates: [{ content: { parts: [{ text: 'half' }] } }] }) + data(geminiError)],
        ['Gemini, text then bare error', gemini, data({ candidates: [{ content: { parts: [{ text: 'half' }] } }] }) + JSON.stringify(geminiError, null, 2)],
        ['Gemini, bare error only', gemini, JSON.stringify(geminiError, null, 2)],
        ['chat, error only', chat, data({ error: { message: 'overloaded', code: 503 } })],
        ['chat, text then error', chat, data({ choices: [{ index: 0, delta: { content: 'half' } }] }) + data({ error: { message: 'overloaded' } })],
        ['Responses, error only', { kind: 'openai-responses-stream', extractJson: null, jsonSchema: false },
            data({ type: 'response.failed', response: { error: { message: 'overloaded' } } })],
        ['Claude, error only', { kind: 'anthropic-stream' },
            sse('error', { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })],
    ])('%s', async (_name, readRule, body) => {
        const bytes = encoder.encode(body)
        const failures: HostFailedRun[] = []
        const consumed: string[] = []
        const acked: string[] = []
        let imported = 0
        const blob = JSON.stringify({
            v: 1, kind: 'sched', id: 'r1', slot: SLOT, slotAt: SLOT_AT, stamp: 's1', conversationId: 'c1', text: 'ping', readRule,
        })
        const seams: IntakeSeams = {
            host: {
                listOutcomes: async () => ({ kind: 'ok', value: [{ claimKey: 'ck1', id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'done', at: SLOT_AT + 5 }] }),
                outboxList: async () => ({ kind: 'ok', value: { items: [{ key: 'k1', state: 'terminal', outcome: 'done', status: 200, detail: null, blob }], next: null } }),
                outboxRead: async (_key, offset, len) => ({ kind: 'ok', value: { b64: btoa(String.fromCharCode(...bytes.subarray(offset, offset + len))), total: bytes.length } }),
                outboxConsume: async (key) => {
                    consumed.push(key)
                    return { kind: 'ok', value: { result: 'removed', flushed: true } }
                },
                ack: async (keys) => {
                    acked.push(...keys)
                    return { kind: 'ok', value: true }
                },
            },
            now: () => SLOT_AT + 60_000,
            commitDeps: () => ({
                getMarkCount: () => 0, getCommittedMarkCount: () => 0, afterNextCommit: () => { }, requestSaveNow: () => { },
                isStopped: () => false, onStopped: () => () => { }, setTimer: () => 0, clearTimer: () => { }, now: () => SLOT_AT,
            }),
            sealed: () => false,
            restoring: () => false,
            cannotSave: () => null,
            root: () => h.db,
            stamp: () => ({ known: true, stamp: 's1' }),
            runIds: () => new Set(['r1']),
            saved: (id) => ({
                id, turns: [],
                record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), mode: 'utility' },
            }),
            busyOn: () => false,
            importPair: () => {
                imported += 1
                return { ok: true }
            },
            reload: () => { },
            addUsage: () => { },
            replay: replayScheduledBody,
            recordFailedRun: async (run) => {
                failures.push(run)
                return { ok: true, wrote: false, reports: [] }
            },
            deliver: () => true,
            emit: () => { },
        }
        const intake = createScheduleIntake(seams)
        await intake.start('visible')
        expect({ held: intake.held(), imported, consumed, acked }).toEqual({ held: 0, imported: 0, consumed: ['k1'], acked: ['ck1'] })
        expect(failures).toHaveLength(1)
    })
})
