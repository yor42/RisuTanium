import { beforeEach, describe, expect, test } from 'vitest'
import type { OpenAIChat } from '../../../index.svelte'
import { KEYWORD_QUERY_MESSAGES, createSendCapture, keywordQueryText, priorUserRefs, recordOf, type CapturedMessage } from '../records'
import { getLastChroMemoryTrace, resetChroMemoryShadowForTests, runChroMemorySafely, runChroMemoryShadow, type ShadowInput } from '../shadow'
import { buildSend, conceptEmbedder, deps, directIndexer, ltmOf } from './denseFixtures'

function refOf(i: number, role: 'user' | 'char', text: string): CapturedMessage {
    return { msg: { chatId: `c${i}`, role, data: text }, chatIndex: i, name: 'Bot', preWrap: text, data: text }
}

function captureOf(roles: Array<'user' | 'char'>): { capture: ReturnType<typeof createSendCapture>, refs: CapturedMessage[] } {
    const capture = createSendCapture()
    const refs = roles.map((r, i) => refOf(i, r, `m${i}`))
    refs.forEach((ref, i) => capture.add({ role: r2(roles[i]), content: ref.preWrap }, ref))
    return { capture, refs }
}
const r2 = (r: 'user' | 'char'): OpenAIChat['role'] => (r === 'user' ? 'user' : 'assistant')

beforeEach(() => resetChroMemoryShadowForTests())

describe('keyword query text', () => {
    test('the keyword rank reads the earlier messages oldest first, then the newest, newline-joined', () => {
        const priors = [refOf(2, 'user', 'first lead'), refOf(4, 'user', 'second lead')].map((r) => recordOf(r, 'User'))
        expect(keywordQueryText('newest', priors)).toBe('first lead\nsecond lead\nnewest')
        expect(keywordQueryText('newest', [])).toBe('newest')
    })

    test('an earlier message that is empty after its hidden parts are removed adds nothing', () => {
        const priors = [refOf(2, 'user', '<Thoughts>only thoughts</Thoughts>')].map((r) => recordOf(r, 'User'))
        expect(keywordQueryText('newest', priors)).toBe('newest')
    })

    test('prior user messages: the last two user-role messages before the newest, oldest first, never a character message', () => {
        const { capture, refs } = captureOf(['user', 'char', 'user', 'char', 'user', 'char', 'user'])
        expect(KEYWORD_QUERY_MESSAGES).toBe(3)
        expect(priorUserRefs(capture)).toEqual([refs[2], refs[4]])
    })

    test('prior user messages: a short chat yields what exists, and a lone message yields none', () => {
        expect(priorUserRefs(captureOf(['user', 'char', 'user']).capture)).toHaveLength(1)
        expect(priorUserRefs(captureOf(['user']).capture)).toEqual([])
        expect(priorUserRefs(createSendCapture())).toEqual([])
    })

    test('prior user messages: when the newest is a character message the two before it are still user messages', () => {
        const { capture, refs } = captureOf(['user', 'char', 'user', 'char'])
        expect(priorUserRefs(capture)).toEqual([refs[0], refs[2]])
    })
})

const ZEPHYR = 'Mira hid the zephyrwort token under the old bridge.'
const TEXTS = [
    'Entry 0: the rain item0 moved along near place0.',
    'Entry 1: the bread item1 moved along near place1.',
    ZEPHYR,
    'Entry 3: the music item3 moved along near place3.',
    'Entry 4: the garden item4 moved along near place4.',
    'Entry 5: the money item5 moved along near place5.',
    'Tail marker0 keeps going.',
    'Tail marker1 keeps going.',
    'Mira wants to talk about the zephyrwort again.',
    'Tail marker3 keeps going.',
    'And where is it now?',
]
const D0 = 6

describe('the keyword rank with earlier user messages', () => {
    async function send(over: { ltm?: unknown, chatId?: string } = {}) {
        const b = await buildSend({ texts: TEXTS, d0: D0, ltm: over.ltm ?? ltmOf({ budgetTokens: 400, retrieval: 'lexical' }), chatId: over.chatId })
        const placed = await runChroMemorySafely(b.args, deps().d)
        return { block: placed?.block ?? null, trace: getLastChroMemoryTrace() }
    }

    test('regression reproducer: a newest message with no indexed word still recalls the record its earlier user message names', async () => {
        const { block, trace } = await send()
        expect(trace?.query?.terms).toEqual(expect.arrayContaining(['zephyrwort', 'mira']))
        expect(block).toContain(ZEPHYR)
        expect(trace?.items.find((i) => i.source.chatId === 'c2')?.rank.lexical).toBe(1)
    })

    test('the newest message alone (no earlier ones supplied) keeps today\'s terms and order', async () => {
        const w = (() => {
            const chats: OpenAIChat[] = TEXTS.map((t, i) => ({ role: i % 2 ? 'assistant' : 'user', content: t }))
            const refs = TEXTS.map((t, i) => refOf(i, i % 2 ? 'char' : 'user', t))
            return { chats, refs }
        })()
        const input = (over: Partial<ShadowInput>): ShadowInput => ({
            chatKey: 'owner:chat', before: w.chats, kept: w.chats.slice(D0),
            recordOf: (chat) => { const i = w.chats.indexOf(chat); return i < 0 ? null : recordOf(w.refs[i], 'User') },
            queryRecord: () => recordOf(w.refs[w.refs.length - 1], 'User'),
            budgetTokens: 400, countVaries: false, tokenizerKey: 'tk', ...over,
        })
        const plain = await runChroMemoryShadow(input({}), deps().d)
        resetChroMemoryShadowForTests()
        const none = await runChroMemoryShadow(input({ priorQueryRecords: () => [] }), deps().d)
        expect(none.query).toEqual(plain.query)
        expect(none.items).toEqual(plain.items)
        expect(plain.query?.terms).toEqual([])
    })

    test('the vector query stays on the newest message alone', async () => {
        const embedder = conceptEmbedder()
        const indexer = directIndexer()
        const run = async () => {
            const b = await buildSend({ texts: TEXTS, d0: D0 })
            await runChroMemorySafely(b.args, deps({ embedder: () => ({ embedder, reason: null }), scheduleDense: indexer.schedule }).d)
            await indexer.idle()
        }
        await run()
        await run()
        expect(embedder.queries.length).toBeGreaterThan(0)
        for (const q of embedder.queries) expect(q).toBe('And where is it now?')
    })
})
