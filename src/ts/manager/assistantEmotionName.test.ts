/** T19 (#2385): the rules a typed emotion name passes. NB = new behaviour, proven by scratch mutants. */
import { describe, expect, test, vi } from 'vitest'

// The name cleaner's module reaches the page stores, whose parser effects need a mounted page.
vi.mock('../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))

import { checkEmotionName } from './assistantEmotionName'

const stored = new Map([['Happy', 'k1'], ['done', 'k2']])

describe('checkEmotionName', () => {
    test('a name is cleaned of surrounding space and control characters', () => {
        expect(checkEmotionName('  Very \u0007Glad \n', stored)).toEqual({ ok: true, name: 'Very Glad' })
    })

    test('nothing left, or an object-prototype name, is invalid', () => {
        expect(checkEmotionName('   ', stored)).toEqual({ ok: false, reason: 'invalid' })
        expect(checkEmotionName('__proto__', stored)).toEqual({ ok: false, reason: 'invalid' })
    })

    test('a status name is refused whatever its case, also the default row', () => {
        for (const name of ['Done', 'DONE', 'Waiting-Approval', 'Default']) {
            expect(checkEmotionName(name, new Map()), name).toEqual({ ok: false, reason: 'status' })
        }
    })

    test('a stored name is refused whatever its case, naming the stored spelling', () => {
        expect(checkEmotionName('happy', stored)).toEqual({ ok: false, reason: 'taken', name: 'Happy' })
    })

    test('composed and decomposed forms are the same name', () => {
        expect(checkEmotionName('e\u0301tonne\u0301', new Map([['\u00e9tonn\u00e9', 'k']]))).toEqual({ ok: false, reason: 'taken', name: '\u00e9tonn\u00e9' })
    })
})
