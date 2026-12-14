import { describe, expect, test } from 'vitest'
import { classifyConfig } from '../../store2/fastForward/delta'

/**
 * Peer merge of `risutaniumModulePresets` (guards that pass before and after the change): the field is decided whole, like
 * every config root field. One side changed, that side; both changed differently, park; both changed alike, nothing.
 */

const BASE = { v: 1, presets: [{ name: 'Lean', modules: ['a'] }], defaultMobile: 'Lean' }
const MINE = { v: 1, presets: [{ name: 'Lean', modules: ['a', 'b'] }], defaultMobile: 'Lean' }
const THEIRS = { v: 1, presets: [{ name: 'Lean', modules: ['a'] }, { name: 'Pc', modules: [] }], defaultMobile: 'Lean', defaultDesktop: 'Pc' }
const FIELD = 'risutaniumModulePresets'

describe('classifyConfig on risutaniumModulePresets', () => {
    test('guard: only the peer changed it, so the peer value is taken whole', () => {
        const decided = classifyConfig({ [FIELD]: BASE }, { [FIELD]: BASE }, { [FIELD]: THEIRS })
        expect(decided.take.get(FIELD)).toEqual(THEIRS)
        expect(decided.park).toEqual([])
    })

    test('guard: only this page changed it, so nothing is taken', () => {
        const decided = classifyConfig({ [FIELD]: BASE }, { [FIELD]: MINE }, { [FIELD]: BASE })
        expect(decided.take.size).toBe(0)
        expect(decided.park).toEqual([])
    })

    test('guard: both changed it differently, so it is parked', () => {
        const decided = classifyConfig({ [FIELD]: BASE }, { [FIELD]: MINE }, { [FIELD]: THEIRS })
        expect(decided.park).toEqual([FIELD])
        expect(decided.take.has(FIELD)).toBe(false)
    })

    test('guard: both changed it to the same value, so nothing is decided', () => {
        const decided = classifyConfig({ [FIELD]: BASE }, { [FIELD]: THEIRS }, { [FIELD]: THEIRS })
        expect(decided.take.size).toBe(0)
        expect(decided.park).toEqual([])
    })

    test('guard: a peer that created the field on a page without it is taken', () => {
        const decided = classifyConfig({}, {}, { [FIELD]: THEIRS })
        expect(decided.take.get(FIELD)).toEqual(THEIRS)
    })
})
