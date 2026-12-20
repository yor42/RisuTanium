/**
 * T-BUD1 and T-PAGE1: every page stays within its byte budget, the pages cover the data without overlap, and every
 * field clip holds.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({
    vaultKnownPlaintexts: () => [],
}))

import {
    CLIP_ID_NAME_BYTES, CLIP_PREVIEW_BYTES, CLIP_SNIPPET_CODE_POINTS, ENTRY_MAX_BYTES, PAGE_BUDGET,
    clipBytes, clipCodePoints, takeEntriesWithinBytes, takeWithinBytes,
} from '../appDataPage'
import { partText, searchOffsets } from '../appDataText'
import { admittedSourceOf, makeCharacter, makeChat } from './fixtures'

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length

describe('takeWithinBytes', () => {
    test('T-BUD1 pages of 200k control characters and emoji fit the budget, never split a code point and cover the text once', () => {
        const text = `${'\u0001'.repeat(100000)}\u{1F600}${'\u0001'.repeat(100000)}\u{1F600}`
        let offset = 0
        let joined = ''
        let pages = 0
        for (;;) {
            const page = takeWithinBytes(text, offset, PAGE_BUDGET)
            expect(bytes(page.text) - 2).toBeLessThanOrEqual(PAGE_BUDGET)
            expect(page.offset).toBe(offset)
            joined += page.text
            pages++
            if (page.next === null) {
                break
            }
            expect(page.next).toBeGreaterThan(offset)
            offset = page.next
        }
        expect(joined).toBe(text)
        expect(pages).toBeGreaterThan(20)
    })

    test('a lone surrogate costs its six-byte escape and an offset past the end gives an empty last page', () => {
        const page = takeWithinBytes('\ud800a', 0, 6)
        expect(page.text).toBe('\ud800')
        expect(page.next).toBe(1)
        expect(takeWithinBytes('abc', 9, 10)).toMatchObject({ text: '', next: null, total: 3 })
    })

    test('a budget below one code point still advances', () => {
        expect(takeWithinBytes('abc', 0, 0)).toMatchObject({ text: 'a', next: 1 })
    })
})

describe('clips and entry pages', () => {
    test('T-PAGE1 thirty lore entries of control characters page within budget, each entry clipped and every entry seen once', async () => {
        const quotes = '"'.repeat(3000)
        const owner = makeCharacter({
            globalLore: Array.from({ length: 30 }, (_, at) => ({
                key: quotes, secondkey: '', insertorder: at, comment: `c${at}`, content: '\u0001'.repeat(6000), mode: 'normal' as const, alwaysActive: false, selective: false,
            })),
        })
        const source = await admittedSourceOf(owner, 'lorebook')
        const entries = Array.from({ length: 30 }, (_, index) => {
            const preview = clipBytes(partText(source, 'lorebook', index), CLIP_PREVIEW_BYTES)
            return { index, preview: preview.text, truncated: preview.truncated }
        })
        expect(entries.every((entry) => entry.truncated)).toBe(true)
        expect(entries.every((entry) => bytes(entry.preview) - 2 <= CLIP_PREVIEW_BYTES)).toBe(true)
        expect(entries.every((entry) => bytes(entry) <= ENTRY_MAX_BYTES)).toBe(true)
        const seen: number[] = []
        let start = 0
        let pages = 0
        for (;;) {
            const page = takeEntriesWithinBytes(entries, start, PAGE_BUDGET)
            expect(bytes(page.taken)).toBeLessThanOrEqual(PAGE_BUDGET)
            seen.push(...page.taken.map((entry) => entry.index))
            pages++
            if (page.next === null) {
                break
            }
            start = page.next
        }
        expect(seen).toEqual(Array.from({ length: 30 }, (_, at) => at))
        expect(pages).toBeGreaterThan(1)
    })

    test('T-PAGE1 thirty long messages page the same way', async () => {
        const owner = makeCharacter({ chats: [makeChat(Array.from({ length: 30 }, () => '\u0001'.repeat(6000)))] })
        const source = await admittedSourceOf(owner, 'chat')
        const entries = Array.from({ length: 30 }, (_, index) => ({ index, preview: clipBytes(partText(source, 'chat', index), CLIP_PREVIEW_BYTES).text }))
        let start = 0
        let count = 0
        for (;;) {
            const page = takeEntriesWithinBytes(entries, start, PAGE_BUDGET)
            expect(bytes(page.taken)).toBeLessThanOrEqual(PAGE_BUDGET)
            count += page.taken.length
            if (page.next === null) {
                break
            }
            start = page.next
        }
        expect(count).toBe(30)
    })

    test('T-PAGE1 sixty list rows and sixty hits, one with a 12000-character name, stay within budget under the id, name and snippet clips', () => {
        const rows = Array.from({ length: 60 }, (_, at) => {
            const name = at === 7 ? '\u0001'.repeat(12000) : `Name ${at}`
            const clipped = clipBytes(name, CLIP_ID_NAME_BYTES)
            return { kind: 'character', id: `cha-${at}`, name: clipped.text, truncated: clipped.truncated }
        })
        expect(rows[7].truncated).toBe(true)
        expect(bytes(rows[7].name) - 2).toBeLessThanOrEqual(CLIP_ID_NAME_BYTES)
        const hits = Array.from({ length: 60 }, (_, at) => {
            const snippet = clipCodePoints('\u0001'.repeat(2000), CLIP_SNIPPET_CODE_POINTS)
            return { kind: 'character', id: `cha-${at}`, part: 'info', at, snippet: snippet.text, truncated: snippet.truncated }
        })
        expect(Array.from(hits[0].snippet)).toHaveLength(CLIP_SNIPPET_CODE_POINTS)
        const lists: (readonly object[])[] = [rows, hits]
        for (const list of lists) {
            let start = 0
            let count = 0
            for (;;) {
                const page = takeEntriesWithinBytes(list, start, PAGE_BUDGET)
                expect(bytes(page.taken)).toBeLessThanOrEqual(PAGE_BUDGET)
                count += page.taken.length
                if (page.next === null) {
                    break
                }
                start = page.next
            }
            expect(count).toBe(60)
        }
    })

    test('an entry larger than the budget is still taken alone', () => {
        const page = takeEntriesWithinBytes(['x'.repeat(100), 'y'], 0, 10)
        expect(page).toEqual({ taken: ['x'.repeat(100)], next: 1 })
        expect(takeEntriesWithinBytes([], 0, 10)).toEqual({ taken: [], next: null })
    })

    test('a hit snippet read from the redacted text starts at the hit', () => {
        const text = 'one two three'
        const [at] = searchOffsets(text, 'TWO')
        expect(takeWithinBytes(text, at, 3).text).toBe('two')
    })
})
