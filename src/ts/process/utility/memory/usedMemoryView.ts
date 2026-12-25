import { tokenize } from '../../memory/chroMemory/lexical'
import { conversationTitle } from '../conversations/conversationTitle'
import type { UsedMemoryItem, UsedMemoryMember } from '../conversations/usedMemory'
import { noteStandingNow, turnStandingNow, type MemoryReader, type Place } from './memorySources'

/**
 * What a reply's stored used-memory member shows now: one row per stored item, in stored order, resolved against the live data
 * and never written back. A row exposes where its source stands (`in`, `left-out`, `off` or `gone`), what kind of source it is
 * and the words of the asking text the source still contains. It never exposes source text, and a `gone` row exposes nothing
 * of its source: no title, no origin, no words.
 */

export const MAX_MATCHED_WORDS = 5

export type UsedStatus = 'in' | 'left-out' | 'off' | 'gone'

export type UsedOrigin =
    | { kind: 'note' }
    | { kind: 'turn', role: 'user' | 'assistant', title: string, at: number }

export interface UsedRow {
    item: UsedMemoryItem
    status: UsedStatus
    origin: UsedOrigin | null
    words: string[]
}

/** The tokens of the asking text that also occur in the source text, in query order, each once, at most `MAX_MATCHED_WORDS`. */
function matchedWords(askingText: string, sourceText: string): string[] {
    const present = new Set(tokenize(sourceText))
    const out: string[] = []
    for (const word of tokenize(askingText)) {
        if (present.has(word) && !out.includes(word)) {
            out.push(word)
            if (out.length >= MAX_MATCHED_WORDS) {
                break
            }
        }
    }
    return out
}

function resolveItem(item: UsedMemoryItem, reader: MemoryReader, askingText: string): UsedRow {
    if (item.k === 'note') {
        const standing = noteStandingNow(reader, item.id, item.h)
        if (standing.kind === 'gone') {
            return { item, status: 'gone', origin: null, words: [] }
        }
        return { item, status: standing.kind, origin: { kind: 'note' }, words: matchedWords(askingText, standing.record.text) }
    }
    const standing = turnStandingNow(reader, item.c, item.t, item.h)
    if (standing.kind === 'gone') {
        return { item, status: 'gone', origin: null, words: [] }
    }
    const turn = standing.conversation.turns.find((candidate) => candidate.id === item.t)
    const at = turn !== undefined && typeof turn.at === 'number' && Number.isFinite(turn.at) ? turn.at : standing.conversation.record.createdAt
    return {
        item,
        status: standing.kind,
        origin: { kind: 'turn', role: standing.source.role, title: conversationTitle(standing.conversation), at },
        words: matchedWords(askingText, standing.source.text),
    }
}

/**
 * The rows of one stored member. The reader is the member's own owner at the asking chat's live `place`, so a casual member of a
 * reply whose chat was bound since then still resolves as the casual owner saw it.
 */
export function resolveUsedMemory(member: UsedMemoryMember, askingText: string, place: Place): UsedRow[] {
    const reader: MemoryReader = { owner: member.owner, place }
    return member.items.map((item) => resolveItem(item, reader, askingText))
}
