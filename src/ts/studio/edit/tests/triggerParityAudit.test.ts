// TS35 parity audit: every type Studio can pick or read has an editor spec. The lists come from the production tables,
// so a type added to one table without a spec fails here instead of silently falling back to a link or a stub.
import { describe, expect, test } from 'vitest'
import { KNOWN_V2_TYPES, V1_EFFECT_TYPES } from '../../assets/referenceTargets'
import { V1_CONDITION_SPECS, V1_CONDITION_TYPES, V1_EFFECT_SPECS, V1_EFFECT_TYPES_ORDERED } from '../triggerV1Specs'
import { V2_EFFECT_SPECS, hasEffectSpec, pickerCategoriesOf } from '../triggerV2Specs'

const STRUCTURAL = ['v2Header', 'v2Else', 'v2EndIndent']

describe('TS35: spec parity', () => {
    const pickable = pickerCategoriesOf(() => true).flatMap((category) => category.types.map((entry) => entry.type))

    test('every pickable V2 type has a spec, and the picker lists each known non-structural type once', () => {
        expect(pickable.length).toBeGreaterThan(0)
        for (const type of pickable) expect(hasEffectSpec(type), type).toBe(true)
        expect(new Set(pickable).size).toBe(pickable.length)
        expect([...pickable].sort()).toEqual(KNOWN_V2_TYPES.filter((type) => !STRUCTURAL.includes(type)).sort())
    })

    test('every pickable entry reports itself editable', () => {
        for (const category of pickerCategoriesOf(() => true)) {
            for (const entry of category.types) expect(entry.editable, entry.type).toBe(true)
        }
    })

    test('the spec table holds no type the engine does not know, and no structural type', () => {
        for (const type of V2_EFFECT_SPECS.keys()) expect(KNOWN_V2_TYPES as readonly string[], type).toContain(type)
        for (const type of STRUCTURAL) expect(hasEffectSpec(type), type).toBe(false)
    })

    test('every V1 effect type has a spec and a place in the ordered list', () => {
        expect([...V1_EFFECT_TYPES].sort()).toEqual([...V1_EFFECT_TYPES_ORDERED].sort())
        expect(Object.keys(V1_EFFECT_SPECS).sort()).toEqual([...V1_EFFECT_TYPES].sort())
    })

    test('every V1 condition type has a spec', () => {
        expect(Object.keys(V1_CONDITION_SPECS).sort()).toEqual([...V1_CONDITION_TYPES].sort())
    })
})
