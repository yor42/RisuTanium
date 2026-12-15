// @vitest-environment node
/**
 * The persona module set leaf: reader, limits, canonical writers, the resolution rule and the memo. Feature acceptance for a
 * new module (the import fails before it exists). Literals are in `personaModuleSetFixtures.ts` and equal writer output.
 */
import { describe, expect, test } from 'vitest'
import {
    PERSONA_REF_MAX_UNITS,
    PERSONA_SET_REFS_MAX,
    commitPersonaModuleSets,
    copyPersonaModuleSet,
    importPersonaModuleSets,
    modulePersonaIdOf,
    notInstalledCount,
    personaSetRefsFor,
    personaSetRefsForChat,
    planPersonaSetImport,
    readPersonaModuleSets,
    removeImportedPersonaSets,
    setPersonaModule,
} from '../personaModuleSets'
import { MODULE_PRESET_REFS_MAX, MODULE_REF_MAX_UNITS } from '../modulePresets'
import {
    PID_P,
    PID_Q,
    PID_R,
    SET_P_M1,
    SET_PQ,
    SET_PQ_UNSORTED,
    SET_PQ_UNSORTED_CANONICAL,
    SET_Q_M2,
    SET_R_M3,
    UNREADABLE_VALUES,
} from './personaModuleSetFixtures'

type Host = { risutaniumPersonaModules?: unknown, personas: { id?: string }[] }
const personas = () => [{ id: PID_P }, { id: PID_Q }, { id: PID_R }]
const hostOf = (value?: unknown): Host => ({ personas: personas(), ...(value === undefined ? {} : { risutaniumPersonaModules: value }) })
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

describe('limits', () => {
    test('the limits equal the module preset limits', () => {
        expect(PERSONA_SET_REFS_MAX).toBe(MODULE_PRESET_REFS_MAX)
        expect(PERSONA_REF_MAX_UNITS).toBe(MODULE_REF_MAX_UNITS)
    })
})

describe('the reader', () => {
    test('null and undefined are absent', () => {
        expect(readPersonaModuleSets(null)).toEqual({ kind: 'absent' })
        expect(readPersonaModuleSets(undefined)).toEqual({ kind: 'absent' })
    })

    test.each(UNREADABLE_VALUES)('unreadable: %s', (_title, value) => {
        expect(readPersonaModuleSets(value)).toEqual({ kind: 'unreadable' })
        expect(personaSetRefsFor(value, PID_P)).toEqual([])
    })

    test('M6: an unknown key makes the value unreadable', () => {
        expect(readPersonaModuleSets({ ...SET_P_M1, extra: 1 }).kind).toBe('unreadable')
    })

    test('M7: a duplicate persona is unreadable', () => {
        expect(readPersonaModuleSets({ v: 1, sets: [{ persona: PID_P, modules: [] }, { persona: PID_P, modules: [] }] }).kind).toBe('unreadable')
    })

    test('M8: refs at the limits read, one past them do not', () => {
        const refs = Array.from({ length: PERSONA_SET_REFS_MAX }, (_, i) => `r${i}`)
        expect(readPersonaModuleSets({ v: 1, sets: [{ persona: PID_P, modules: refs }] }).kind).toBe('readable')
        expect(readPersonaModuleSets({ v: 1, sets: [{ persona: PID_P, modules: [...refs, 'extra'] }] }).kind).toBe('unreadable')
        expect(readPersonaModuleSets({ v: 1, sets: [{ persona: PID_P, modules: ['x'.repeat(PERSONA_REF_MAX_UNITS)] }] }).kind).toBe('readable')
        expect(readPersonaModuleSets({ v: 1, sets: [{ persona: PID_P, modules: ['x'.repeat(PERSONA_REF_MAX_UNITS + 1)] }] }).kind).toBe('unreadable')
    })

    test('M36: any entry or ref order reads', () => {
        expect(readPersonaModuleSets(SET_PQ_UNSORTED).kind).toBe('readable')
        expect(personaSetRefsFor(SET_PQ_UNSORTED, PID_P)).toEqual(['m9', 'm1'])
    })

    test('an empty modules list is readable and entries may outnumber personas', () => {
        const value = { v: 1, sets: [{ persona: PID_P, modules: [] }, { persona: 'gone-1', modules: ['a'] }, { persona: 'gone-2', modules: ['b'] }] }
        expect(readPersonaModuleSets(value).kind).toBe('readable')
        expect(personaSetRefsFor(value, 'gone-2')).toEqual(['b'])
    })

    test('the refs of an absent person or entry are a shared frozen empty list', () => {
        const a = personaSetRefsFor(SET_P_M1, PID_Q)
        expect(a).toEqual([])
        expect(Object.isFrozen(a)).toBe(true)
        expect(personaSetRefsFor(undefined, PID_P)).toBe(a)
        expect(personaSetRefsFor(SET_P_M1, undefined)).toBe(a)
    })

    test('M37: the same root and persona give the same frozen instance', () => {
        const value = clone(SET_PQ)
        const first = personaSetRefsFor(value, PID_P)
        expect(Object.isFrozen(first)).toBe(true)
        expect(personaSetRefsFor(value, PID_P)).toBe(first)
        expect(personaSetRefsFor(clone(SET_PQ), PID_P)).not.toBe(first)
    })

    test('a string is classified without a memo (not a weak key)', () => {
        expect(readPersonaModuleSets('x').kind).toBe('unreadable')
        expect(readPersonaModuleSets('x').kind).toBe('unreadable')
    })
})

describe('commitPersonaModuleSets', () => {
    test('M9: an unreadable candidate is refused and assigns nothing', () => {
        const host: { risutaniumPersonaModules?: unknown } = {}
        expect(commitPersonaModuleSets(host, { v: 1, sets: [], extra: 1 })).toBe('invalid')
        expect('risutaniumPersonaModules' in host).toBe(false)
        expect(commitPersonaModuleSets(host, clone(SET_P_M1))).toBe('written')
        expect(host.risutaniumPersonaModules).toEqual(SET_P_M1)
    })
})

describe('setPersonaModule', () => {
    test('T2: writer output from absent equals the fixture literal', () => {
        const host = hostOf()
        expect(setPersonaModule(host, PID_P, { id: 'm1' }, true)).toBe('written')
        expect(host.risutaniumPersonaModules).toEqual(SET_P_M1)
        expect(setPersonaModule(host, PID_Q, { id: 'm2' }, true)).toBe('written')
        expect(host.risutaniumPersonaModules).toEqual(SET_PQ)
    })

    test('M35: entries and refs are stored sorted whatever the write order', () => {
        const host = hostOf()
        setPersonaModule(host, PID_Q, { id: 'm2' }, true)
        setPersonaModule(host, PID_P, { id: 'b' }, true)
        setPersonaModule(host, PID_P, { id: 'a' }, true)
        expect(host.risutaniumPersonaModules).toEqual({ v: 1, sets: [{ persona: PID_P, modules: ['a', 'b'] }, { persona: PID_Q, modules: ['m2'] }] })
    })

    test('M10: a write replaces the root and does not edit the old one; the stored arrays are not the memo arrays', () => {
        const host = hostOf(clone(SET_P_M1))
        const before = host.risutaniumPersonaModules
        const beforeJson = JSON.stringify(before)
        const memoRefs = personaSetRefsFor(before, PID_P)
        expect(setPersonaModule(host, PID_P, { id: 'm5' }, true)).toBe('written')
        expect(host.risutaniumPersonaModules).not.toBe(before)
        expect(JSON.stringify(before)).toBe(beforeJson)
        const stored = (host.risutaniumPersonaModules as { sets: { modules: string[] }[] }).sets[0].modules
        expect(stored).not.toBe(memoRefs)
        expect(Object.isFrozen(stored)).toBe(false)
        expect(Object.isFrozen(host.risutaniumPersonaModules)).toBe(false)
    })

    test('adding a ref a stored ref already matches (id or namespace) is unchanged', () => {
        const host = hostOf({ v: 1, sets: [{ persona: PID_P, modules: ['ns-a'] }] })
        const stored = host.risutaniumPersonaModules
        expect(setPersonaModule(host, PID_P, { id: 'm-x', namespace: 'ns-a' }, true)).toBe('unchanged')
        expect(setPersonaModule(host, PID_P, { id: 'ns-a' }, true)).toBe('unchanged')
        expect(host.risutaniumPersonaModules).toBe(stored)
    })

    test('M18: off removes the id ref and the namespace ref', () => {
        const host = hostOf({ v: 1, sets: [{ persona: PID_P, modules: ['m1', 'ns-a', 'z'] }] })
        expect(setPersonaModule(host, PID_P, { id: 'm1', namespace: 'ns-a' }, false)).toBe('written')
        expect(host.risutaniumPersonaModules).toEqual({ v: 1, sets: [{ persona: PID_P, modules: ['z'] }] })
    })

    test('M19: off drops an entry that empties', () => {
        const host = hostOf(clone(SET_PQ))
        expect(setPersonaModule(host, PID_P, { id: 'm1' }, false)).toBe('written')
        expect(host.risutaniumPersonaModules).toEqual(SET_Q_M2)
    })

    test('off with no entry or no matching ref is unchanged', () => {
        const host = hostOf(clone(SET_P_M1))
        const stored = host.risutaniumPersonaModules
        expect(setPersonaModule(host, PID_Q, { id: 'm1' }, false)).toBe('unchanged')
        expect(setPersonaModule(host, PID_P, { id: 'other' }, false)).toBe('unchanged')
        expect(host.risutaniumPersonaModules).toBe(stored)
    })

    test('M25: an id outside the ref limits is invalid; a missing id never becomes an entry', () => {
        const host = hostOf()
        expect(setPersonaModule(host, PID_P, { id: '' }, true)).toBe('invalid')
        expect(setPersonaModule(host, PID_P, { id: 'x'.repeat(1025) }, true)).toBe('invalid')
        expect(setPersonaModule(host, PID_P, { id: undefined as unknown as string }, true)).toBe('invalid')
        expect('risutaniumPersonaModules' in host).toBe(false)
    })

    test('M8: the 2001st ref is refused', () => {
        const refs = Array.from({ length: PERSONA_SET_REFS_MAX }, (_, i) => `r${i}`)
        const host = hostOf({ v: 1, sets: [{ persona: PID_P, modules: refs }] })
        expect(setPersonaModule(host, PID_P, { id: 'one-more' }, true)).toBe('tooMany')
        expect((host.risutaniumPersonaModules as { sets: { modules: string[] }[] }).sets[0].modules.length).toBe(PERSONA_SET_REFS_MAX)
    })

    test('gone: no persona holds the id', () => {
        const host = hostOf()
        expect(setPersonaModule(host, 'nobody', { id: 'm1' }, true)).toBe('gone')
        expect('risutaniumPersonaModules' in host).toBe(false)
    })

    test('M11: an unreadable value is refused and left identical', () => {
        const bad = { v: 9, sets: [] }
        const host = hostOf(bad)
        expect(setPersonaModule(host, PID_P, { id: 'm1' }, true)).toBe('unreadable')
        expect(setPersonaModule(host, PID_P, { id: 'm1' }, false)).toBe('unreadable')
        expect(host.risutaniumPersonaModules).toBe(bad)
    })

    test('E6: a no-op toggle on a readable unsorted value writes nothing; a real change writes canonical order', () => {
        const host = hostOf(clone(SET_PQ_UNSORTED))
        const stored = host.risutaniumPersonaModules
        expect(setPersonaModule(host, PID_P, { id: 'm1' }, true)).toBe('unchanged')
        expect(host.risutaniumPersonaModules).toBe(stored)
        expect(setPersonaModule(host, PID_P, { id: 'absent-id' }, false)).toBe('unchanged')
        expect(host.risutaniumPersonaModules).toBe(stored)
        expect(setPersonaModule(host, PID_Q, { id: 'q2' }, true)).toBe('written')
        expect(host.risutaniumPersonaModules).toEqual({ v: 1, sets: [SET_PQ_UNSORTED_CANONICAL.sets[0], { persona: PID_Q, modules: ['m2', 'q2'] }] })
    })
})

describe('copyPersonaModuleSet', () => {
    test('copied: the entry is stored for the target, found by persona', () => {
        const host = hostOf(clone(SET_P_M1))
        expect(copyPersonaModuleSet(host, PID_P, PID_Q)).toBe('copied')
        expect(host.risutaniumPersonaModules).toEqual({ v: 1, sets: [{ persona: PID_P, modules: ['m1'] }, { persona: PID_Q, modules: ['m1'] }] })
    })

    test('absent, present, gone and unreadable', () => {
        const absent = hostOf(clone(SET_Q_M2))
        expect(copyPersonaModuleSet(absent, PID_P, PID_R)).toBe('absent')
        expect(absent.risutaniumPersonaModules).toEqual(SET_Q_M2)

        const present = hostOf(clone(SET_PQ))
        const stored = present.risutaniumPersonaModules
        expect(copyPersonaModuleSet(present, PID_P, PID_Q)).toBe('present')
        expect(present.risutaniumPersonaModules).toBe(stored)

        expect(copyPersonaModuleSet(hostOf(clone(SET_P_M1)), PID_P, 'nobody')).toBe('gone')

        const bad = { v: 3 }
        const unreadable = hostOf(bad)
        expect(copyPersonaModuleSet(unreadable, PID_P, PID_Q)).toBe('unreadable')
        expect(unreadable.risutaniumPersonaModules).toBe(bad)
    })
})

describe('personaSetRefsForChat', () => {
    const db = () => ({ risutaniumPersonaModules: clone(SET_PQ), personas: personas(), selectedPersona: 1 })

    test('the bound persona set wins, an unbound or absent chat reads the selected persona set', () => {
        const bound = personaSetRefsForChat(db(), { bindedPersona: PID_P })
        const selected = personaSetRefsForChat(db(), {})
        expect(bound).toEqual(personaSetRefsFor(SET_PQ, PID_P))
        expect(selected).toEqual(personaSetRefsFor(SET_PQ, PID_Q))
        expect(bound.length).toBeGreaterThan(0)
        expect(selected.length).toBeGreaterThan(0)
        expect(bound).not.toEqual(selected)
        expect(personaSetRefsForChat(db(), undefined)).toEqual(selected)
    })

    test('a missing host or field gives no refs', () => {
        expect(personaSetRefsForChat(undefined, { bindedPersona: PID_P })).toEqual([])
        expect(personaSetRefsForChat({ personas: personas(), selectedPersona: 0 }, {})).toEqual([])
    })
})

describe('modulePersonaIdOf', () => {
    const list = [{ id: PID_P }, { id: PID_Q }, { id: PID_R }]

    test('a bound persona that some persona holds wins over the selected one', () => {
        expect(modulePersonaIdOf({ bindedPersona: PID_P }, list, 1)).toBe(PID_P)
    })

    test('no chat, unbound and a dead binding follow the selected persona', () => {
        expect(modulePersonaIdOf(undefined, list, 1)).toBe(PID_Q)
        expect(modulePersonaIdOf(null, list, 2)).toBe(PID_R)
        expect(modulePersonaIdOf({}, list, 1)).toBe(PID_Q)
        expect(modulePersonaIdOf({ bindedPersona: '' }, list, 1)).toBe(PID_Q)
        expect(modulePersonaIdOf({ bindedPersona: 'removed' }, list, 1)).toBe(PID_Q)
    })

    test('a selected persona without an id, or an out-of-range index, gives none', () => {
        expect(modulePersonaIdOf(undefined, [{}], 0)).toBeUndefined()
        expect(modulePersonaIdOf(undefined, list, 9)).toBeUndefined()
        expect(modulePersonaIdOf(undefined, undefined, 0)).toBeUndefined()
    })
})

describe('notInstalledCount', () => {
    test('counts refs no row matches; a stub counts as installed', () => {
        const rows = [{ id: 'a' }, { id: 'b', namespace: 'ns' }]
        expect(notInstalledCount(rows, ['a', 'ns', 'gone', 'also-gone'])).toBe(2)
        expect(notInstalledCount(rows, [])).toBe(0)
    })
})

describe('module-manager import: importPersonaModuleSets', () => {
    const entry = (persona: string, modules: string[]): { persona: string, modules: string[] } => ({ persona, modules })
    const refs = (count: number): string[] => Array.from({ length: count }, (_unused, at) => 'm' + at)

    test('writes the sets of held personas in canonical order, with sorted refs (new rule)', () => {
        const host = hostOf()
        const result = importPersonaModuleSets(host, [entry(PID_Q, ['m2']), entry(PID_P, ['m9', 'm1'])])
        expect(result.status).toBe('written')
        expect(host.risutaniumPersonaModules).toEqual(SET_PQ_UNSORTED_CANONICAL)
        expect(result.written).toEqual([entry(PID_Q, ['m2']), entry(PID_P, ['m9', 'm1'])])
    })

    test('a persona that already has a set is kept, never replaced (M7)', () => {
        const stored = clone(SET_P_M1)
        const host = hostOf(stored)
        const result = importPersonaModuleSets(host, [entry(PID_P, ['other']), entry(PID_Q, ['m2'])])
        expect(result.kept).toBe(1)
        expect(host.risutaniumPersonaModules).toEqual(SET_PQ)
        expect(stored).toEqual(SET_P_M1)
    })

    test('an id no persona holds is gone and not imported (M8)', () => {
        const host = hostOf()
        const result = importPersonaModuleSets(host, [entry('persona-deleted', ['m1']), entry(PID_P, ['m1'])])
        expect(result.gone).toBe(1)
        expect(host.risutaniumPersonaModules).toEqual(SET_P_M1)
    })

    test('2000 refs are written and 2001 are counted tooMany (new rule)', () => {
        const host = hostOf()
        const result = importPersonaModuleSets(host, [entry(PID_P, refs(2000)), entry(PID_Q, refs(2001))])
        expect(result.tooMany).toBe(1)
        expect(result.written.map((one) => one.persona)).toEqual([PID_P])
    })

    test('an unreadable root stays the same object and nothing is written (new rule)', () => {
        const hostile = { v: 2, sets: [] }
        const host = hostOf(hostile)
        const result = importPersonaModuleSets(host, [entry(PID_P, ['m1'])])
        expect(result.status).toBe('unreadable')
        expect(result.written).toEqual([])
        expect(host.risutaniumPersonaModules).toBe(hostile)
        expect(planPersonaSetImport(host, [entry(PID_P, ['m1'])]).unreadable).toBe(true)
    })

    test('the plan is pure and counts what would be written (new rule)', () => {
        const host = hostOf(clone(SET_P_M1))
        const before = JSON.stringify(host)
        const plan = planPersonaSetImport(host, [entry(PID_P, ['x']), entry(PID_Q, ['m2']), entry('nobody', ['m3'])])
        expect(JSON.stringify(host)).toBe(before)
        expect([plan.kept, plan.gone, plan.write.length]).toEqual([1, 1, 1])
    })

    test('no change when every candidate is kept or gone (new rule)', () => {
        const host = hostOf(clone(SET_P_M1))
        expect(importPersonaModuleSets(host, [entry(PID_P, ['x'])]).status).toBe('unchanged')
    })
})

describe('module-manager import: removeImportedPersonaSets', () => {
    const written = [{ persona: PID_P, modules: ['m1', 'm9'] }, { persona: PID_Q, modules: ['m2'] }]

    test('removes entries whose refs are unchanged, in any order (new rule)', () => {
        const host = hostOf({ v: 1, sets: [{ persona: PID_P, modules: ['m1', 'm9'] }, { persona: PID_Q, modules: ['m2'] }, { persona: PID_R, modules: ['m3'] }] })
        const result = removeImportedPersonaSets(host, [{ persona: PID_P, modules: ['m9', 'm1'] }, written[1]])
        expect(result).toEqual({ status: 'written', kept: [], removed: [PID_P, PID_Q] })
        expect(host.risutaniumPersonaModules).toEqual(SET_R_M3)
    })

    test('an edited entry is kept and named, a missing one is ignored (M32)', () => {
        const host = hostOf({ v: 1, sets: [{ persona: PID_P, modules: ['m1', 'm9', 'm10'] }] })
        const result = removeImportedPersonaSets(host, written)
        expect(result.kept).toEqual([PID_P])
        expect(result.removed).toEqual([])
        expect(result.status).toBe('unchanged')
        expect(host.risutaniumPersonaModules).toEqual({ v: 1, sets: [{ persona: PID_P, modules: ['m1', 'm9', 'm10'] }] })
    })

    test('an unreadable root is untouched (new rule)', () => {
        const hostile = { v: 3 }
        const host = hostOf(hostile)
        expect(removeImportedPersonaSets(host, written).status).toBe('unreadable')
        expect(host.risutaniumPersonaModules).toBe(hostile)
    })
})
