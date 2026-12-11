// @vitest-environment node
/**
 * U-11 and the display helper: the memo and library-thumbnail menu entries are offered only for exactly one pick that is a
 * character or group; Remove appears only when the entry holds a thumbnail. (N) = new rule with a mutant that offers it for
 * several picks; (G) = guard.
 */
import { describe, expect, test } from 'vitest'
import { charMetaIndex } from '../../ts/characterMeta'
import { libraryThumbOf, metaMenuActions } from './charMetaMenu'

describe('metaMenuActions', () => {
    test('(N) one character pick offers Memo and Set, and Remove only with a thumbnail', () => {
        expect(metaMenuActions({ pickCount: 1, pickIsCharacter: true, hasThumb: false })).toEqual(['memo', 'log', 'thumbSet'])
        expect(metaMenuActions({ pickCount: 1, pickIsCharacter: true, hasThumb: true })).toEqual(['memo', 'log', 'thumbSet', 'thumbClear'])
    })

    test('(N) several picks offer none of them', () => {
        expect(metaMenuActions({ pickCount: 2, pickIsCharacter: true, hasThumb: true })).toEqual([])
        expect(metaMenuActions({ pickCount: 0, pickIsCharacter: true, hasThumb: false })).toEqual([])
    })

    test('(N) a folder pick offers none of them', () => {
        expect(metaMenuActions({ pickCount: 1, pickIsCharacter: false, hasThumb: false })).toEqual([])
    })
})

describe('libraryThumbOf', () => {
    const host = (meta: unknown) => ({ risutaniumCharMeta: meta, characters: [{ chaId: 'A' }, { chaId: 'B' }] })

    test('(G) a readable entry gives its thumb; a character without one gives undefined', () => {
        const index = charMetaIndex(host({ v: 1, entries: [{ chaId: 'A', thumb: 'assets/abc.jpg' }, { chaId: 'B', memo: 'm' }] }))
        expect(libraryThumbOf(index, 'A')).toBe('assets/abc.jpg')
        expect(libraryThumbOf(index, 'B')).toBeUndefined()
        expect(libraryThumbOf(index, 'Z')).toBeUndefined()
    })

    test('(G) an absent or unreadable meta gives undefined', () => {
        expect(libraryThumbOf(charMetaIndex(host(undefined)), 'A')).toBeUndefined()
        expect(libraryThumbOf(charMetaIndex(host({ v: 2, entries: [] })), 'A')).toBeUndefined()
    })
})
