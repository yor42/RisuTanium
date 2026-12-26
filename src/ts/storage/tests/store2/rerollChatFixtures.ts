/**
 * Test-only: a chat grown turn by turn the way the app grows it, so every reroll parks a copy of the memory as it was at
 * that turn (`detachTail`). The counts follow the heavy tier of `Agents/Tools/save-gen/reroll-memory-size.harness.ts`.
 * The memory is HypaV3 summaries, or HypaV2 main chunks and paragraph chunks. All content is seeded synthetic text.
 */
import { detachTail } from '../../../process/chatTree'
import type { Chat, Message } from '../../database.svelte'
import { mulberry32, uuidLike, type Obj } from './codecFixtures'

export type MemoryShape = 'hypaV3' | 'hypaV2'

export interface RerollTier {
    messages: number
    rerolls: number
    user: number
    reply: number
    summary: number
    vars: number
}

export const HEAVY: RerollTier = { messages: 1000, rerolls: 150, user: 250, reply: 1800, summary: 900, vars: 50 }

const PER_SUMMARY = 6
const RAW_TAIL = 40

export interface Grown {
    chat: Chat
    rng: () => number
    text: (bytes: number) => string
    tier: RerollTier
    shape: MemoryShape
}

/** Prose-like text: a skewed draw from made-up words. `wide` draws two-byte characters. */
export function writerOf(rng: () => number, wide = false): (bytes: number) => string {
    const syllables = wide
        ? ['가', '렌', '토', '밀', '샤', '보', '엘', '니', '두', '프', '라', '겐', '우', '리', '벡', '야', '움', '초', '펜', '타']
        : ['ka', 'ren', 'to', 'mil', 'sha', 'vor', 'el', 'ni', 'dus', 'pra', 'gen', 'ou', 'lith', 'bex', 'yar', 'um', 'cho', 'fen', 'ri', 'sta']
    const words = Array.from({ length: 2000 }, () => Array.from({ length: 1 + Math.floor(rng() * 3) }, () => syllables[Math.floor(rng() * syllables.length)]).join(''))
    return (bytes) => {
        const parts: string[] = []
        for (let length = 0; length < bytes;) {
            const word = words[Math.floor(rng() ** 2.5 * words.length)]
            parts.push(word)
            length += word.length + 1
        }
        return parts.join(' ').slice(0, bytes)
    }
}

function messageOf(grown: Grown, role: 'user' | 'char', bytes: number): Message {
    const size = Math.round(bytes * (0.5 + grown.rng()))
    return { role, data: grown.text(size), time: 1_700_000_000_000 + grown.chat.message.length * 60_000, chatId: uuidLike(grown.rng) } as Message
}

/** What a send does to the memory before the reply: a summary when one is due. */
export function remember(grown: Grown): void {
    const { chat, rng, tier } = grown
    const due = (count: number) => (count + 1) * PER_SUMMARY + RAW_TAIL <= chat.message.length
    const memos = (count: number) => chat.message.slice(count * PER_SUMMARY, count * PER_SUMMARY + PER_SUMMARY).map(m => m.chatId ?? '')
    const length = (): number => Math.round(tier.summary * (0.7 + 0.6 * rng()))
    if (grown.shape === 'hypaV3') {
        const data = chat.hypaV3Data ??= { summaries: [], categories: [{ id: '', name: 'Unclassified' }] }
        while (due(data.summaries.length)) {
            data.summaries.push({ text: grown.text(length()), chatMemos: memos(data.summaries.length), isImportant: false })
        }
        data.metrics = { lastImportantSummaries: [], lastRecentSummaries: [data.summaries.length - 1], lastSimilarSummaries: [], lastRandomSummaries: [Math.floor(rng() * data.summaries.length)] }
        return
    }
    const data = chat.hypaV2Data ??= { chunks: [], mainChunks: [], lastMainChunkID: 0 }
    while (due(data.mainChunks.length)) {
        const summary = grown.text(length())
        const chatMemos = memos(data.mainChunks.length)
        const id = data.mainChunks.length
        data.mainChunks.push({ id, text: summary, chatMemos, lastChatMemo: chatMemos.at(-1) ?? '' } as never)
        for (let n = 0; n < 3; n++) {
            data.chunks.push({ mainChunkID: id, text: summary.slice(n * 300, n * 300 + 300) } as never)
        }
        data.lastMainChunkID = id
    }
}

export function reply(grown: Grown): void {
    const { chat, rng, tier } = grown
    chat.message.push(messageOf(grown, 'char', tier.reply))
    const state = chat.scriptstate ??= {}
    for (let i = 0; i < 3; i++) {
        state[`$variable_${Math.floor(rng() * tier.vars)}`] = grown.text(20)
    }
}

/** A send and its reply. */
export function turn(grown: Grown): void {
    grown.chat.message.push(messageOf(grown, 'user', grown.tier.user))
    remember(grown)
    reply(grown)
}

/** The last reply rerolled, as the reroll arrow does it. */
export function reroll(grown: Grown): void {
    detachTail(grown.chat, grown.chat.message.length - 1)
    remember(grown)
    reply(grown)
}

export function grow(tier: RerollTier = HEAVY, shape: MemoryShape = 'hypaV3', seed = 2961, wide = false): Grown {
    const rng = mulberry32(seed)
    const chat = { message: [], note: '', name: 'Chat 1', localLore: [], id: uuidLike(rng), scriptstate: {} } as unknown as Chat
    const grown: Grown = { chat, rng, text: writerOf(rng, wide), tier, shape }
    for (let i = 0; i < tier.vars; i++) {
        chat.scriptstate![`$variable_${i}`] = grown.text(20)
    }
    const replies = tier.messages / 2
    const wanted = Array.from({ length: replies }, () => 0)
    for (let n = 0; n < tier.rerolls; n++) {
        wanted[Math.floor(rng() * replies)]++
    }
    for (let at = 0; at < replies; at++) {
        turn(grown)
        for (let n = 0; n < wanted[at]; n++) {
            reroll(grown)
        }
    }
    return grown
}

/** The chat as the store reads it: plain JSON, with the HypaV2 memo sets as empty objects. */
export function plainChat(chat: Chat): Obj {
    return JSON.parse(JSON.stringify(chat)) as Obj
}

export function recordsOf(chat: Obj): Obj[] {
    return chat.alt as Obj[]
}
