import { describe, expect, test } from 'vitest'
import { sameChatFields } from '../../store2/codec/scoped'
import type { ChatEntry } from '../../store2/format'

/**
 * The slice and the whole verdict compare a chat's entry with the acknowledged one by position, so the cid is part of the
 * comparison: two chats at one position that name the same Refs are still not the same chat when their cids differ.
 */
describe('sameChatFields compares the cid with the Refs', () => {
    const held = (): ChatEntry => ({ cid: 'a', core: ['core-key', 10, 111], chunks: [['chunk-key-0', 20, 222, 3], ['chunk-key-1', 30, 333, 4]], alt: [['alt-key', 5, 555, 1]] })

    test('guard: an entry equals its copy', () => {
        expect(sameChatFields(held(), held())).toBe(true)
    })

    test('a different cid at the same position with identical Refs is a different chat', () => {
        expect(sameChatFields(held(), { ...held(), cid: 'b' })).toBe(false)
    })

    test('a different core, chunk or alternative Ref is a different chat', () => {
        expect(sameChatFields(held(), { ...held(), core: ['core-key-2', 10, 111] })).toBe(false)
        expect(sameChatFields(held(), { ...held(), chunks: [['chunk-key-0', 20, 222, 3], ['chunk-key-1', 30, 334, 4]] })).toBe(false)
        expect(sameChatFields(held(), { ...held(), chunks: [['chunk-key-0', 20, 222, 3]] })).toBe(false)
        expect(sameChatFields(held(), { ...held(), alt: [['alt-key', 5, 556, 1]] })).toBe(false)
        expect(sameChatFields(held(), { cid: 'a', core: held().core, chunks: held().chunks })).toBe(false)
    })
})
