/**
 * `groupOrder` name matching (#1000): punctuation touching a member name, and a Korean particle after it,
 * must not defeat the match. Members use talkness 0 so only the name rule can place a member; when no name
 * matches, the fallback picks one member through `Math.random`, which each test pins.
 *
 * Labels: [reproducer] fails on the pre-fix base; [guard] passes before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const names = vi.hoisted(() => ({ byId: new Map<string, string>() }))

vi.mock('../../util', () => ({ findCharacterbyId: (id: string) => ({ name: names.byId.get(id) ?? '' }) }))
vi.mock('../../alert', () => ({}))
vi.mock('src/lang', () => ({}))
vi.mock('../../storage/database.svelte', () => ({}))
vi.mock('../../stores.svelte', () => ({}))
vi.mock('../coldCharacterAccess', () => ({}))
vi.mock('../groupMembers', () => ({}))

import { groupOrder } from '../group'

function members(list: string[]) {
    names.byId = new Map(list.map((name, i) => [`m${i}`, name]))
    return list.map((_, index) => ({ id: `m${index}`, talkness: 0, index }))
}
const ids = (order: { id: string }[]) => order.map((c) => c.id)

beforeEach(() => {
    // Fallback pick (no name matched) lands on the LAST member, so a missed match is visible as that id.
    vi.spyOn(Math, 'random').mockReturnValue(0.999)
})
afterEach(() => vi.restoreAllMocks())

describe('groupOrder name match', () => {
    test('[guard] a bare, case-insensitive name still matches', () => {
        const chars = members(['Mira', 'Joss'])
        expect(ids(groupOrder(chars, 'so mira what now'))).toEqual(['m0'])
        expect(ids(groupOrder(chars, 'so MIRA what now'))).toEqual(['m0'])
    })

    test.each([
        ['Mira, what now', 'comma'],
        ['what now, Mira?', 'question mark'],
        ['thanks Mira.', 'full stop'],
        ['(Mira) what now', 'brackets'],
        ['“Mira” what now', 'curly double quotes'],
        ['‘Mira’ what now', 'curly single quotes'],
        ['"Mira" what now', 'straight quotes'],
        ['Mira! wait', 'exclamation'],
        ['hi,Mira', 'no space after comma'],
    ])('[reproducer] %s (%s) selects the named member, not the fallback', (text) => {
        const chars = members(['Mira', 'Joss'])
        expect(ids(groupOrder(chars, text))).toEqual(['m0'])
    })

    test('[reproducer] several punctuated names keep input order', () => {
        const chars = members(['Mira', 'Joss', 'Bex'])
        expect(ids(groupOrder(chars, 'Bex, then Mira?'))).toEqual(['m2', 'm0'])
    })

    test('[reproducer] a name with a space matches any one of its words through punctuation', () => {
        const chars = members(['Mira Vale', 'Joss'])
        expect(ids(groupOrder(chars, 'Vale, listen'))).toEqual(['m0'])
        expect(ids(groupOrder(chars, 'Mira. listen'))).toEqual(['m0'])
    })

    test('[reproducer] a name that punctuation splits into two words selects its member once', () => {
        const chars = members(['R2-D2', 'Joss'])
        expect(ids(groupOrder(chars, 'R2-D2, report'))).toEqual(['m0'])
        expect(ids(groupOrder(chars, 'Joss, Joss, come here'))).toEqual(['m1'])
    })

    test('[guard] a word that only starts with the name does not match', () => {
        const chars = members(['Mira', 'Joss'])
        expect(ids(groupOrder(chars, 'Miranda, hello'))).toEqual(['m1'])
    })

    test('[reproducer] Korean punctuation after the name matches', () => {
        const chars = members(['민아', '준호'])
        expect(ids(groupOrder(chars, '민아, 그 밧줄 좀 건네줄래?'))).toEqual(['m0'])
        expect(ids(groupOrder(chars, '어떻게 생각해, 민아?'))).toEqual(['m0'])
    })

    test.each(['민아는', '민아가', '민아야', '민아에게', '민아한테', '민아를', '민아의'])(
        '[reproducer] Korean particle in %s matches the name',
        (word) => {
            const chars = members(['민아', '준호'])
            expect(ids(groupOrder(chars, `${word} 어떻게 생각해`))).toEqual(['m0'])
        },
    )

    test('[guard] member "민" is not selected by the exact word "민아" of another member', () => {
        const chars = members(['민', '민아', '준호'])
        expect(ids(groupOrder(chars, '민아 어디야'))).toEqual(['m1'])
    })

    test('[reproducer] "민아는" selects member 민아, never the shorter member 민', () => {
        const chars = members(['민', '민아', '준호'])
        expect(ids(groupOrder(chars, '민아는 어디야'))).toEqual(['m1'])
    })

    test('[guard] a one-syllable name is not matched through a particle', () => {
        const chars = members(['하', '준호'])
        expect(ids(groupOrder(chars, '하는 중이야'))).toEqual(['m1'])
        expect(ids(groupOrder(chars, '하 어디야'))).toEqual(['m0'])
    })

    test('[guard] the particle rule does not apply to non-Hangul words', () => {
        const chars = members(['Mir', 'Joss'])
        expect(ids(groupOrder(chars, 'Mira is here'))).toEqual(['m1'])
    })
})

describe('groupOrder regression scenes (#993 harness templates, synthetic names)', () => {
    const en = ['{N}, could you hand me that rope?', 'What do you think, {N}?', 'Thanks for waiting, {N}.']
    const ko = ['{N}, 그 밧줄 좀 건네줄래?', '{N}은 어떻게 생각해?', '기다려 줘서 고마워, {N}.']

    test.each(en.map((t) => [t]))('[reproducer] en: %s', (template) => {
        const chars = members(['Mira', 'Joss', 'Tamsin'])
        expect(ids(groupOrder(chars, template.replace('{N}', 'Mira')))).toEqual(['m0'])
    })

    test.each(ko.map((t) => [t]))('[reproducer] ko: %s', (template) => {
        const chars = members(['민아', '준호', '서윤'])
        expect(ids(groupOrder(chars, template.replace('{N}', '민아')))).toEqual(['m0'])
    })
})
