// @vitest-environment node
/**
 * The persisted rules of `risutaniumModulePresets` (v1, frozen): what the reader accepts, the pinned name rule, the writers
 * that may assign the field and the apply rules. Labels: feature (the module is new; red evidence comes from the mutants
 * named in each title). The name vectors are literals: they never go through `ALIAS_MAX` or `isAlias` for their expectations.
 */
import { describe, expect, test } from 'vitest'
import {
    MODULE_PRESET_MAX, MODULE_PRESET_REFS_MAX, MODULE_REF_MAX_UNITS, applyModulePreset, bootModulePresetResult,
    commitModulePresets, defaultsNaming, deletePreset, installedRefs, readModulePresets, renamePreset, sameModuleSet,
    importModulePresets, planModulePresetImport, removeImportedModulePresets, savePreset, setDefault,
} from '../modulePresets'
import type { ModulePresetsHost } from '../modulePresets'

const preset = (name: string, modules: string[] = []): { name: string, modules: string[] } => ({ name, modules })
const root = (presets: unknown[], extra: Record<string, unknown> = {}): unknown => ({ v: 1, presets, ...extra })
const host = (enabled: string[] = [], stored?: unknown, modules: { id: string, namespace?: string }[] = []): ModulePresetsHost => ({
    enabledModules: enabled,
    modules,
    risutaniumModulePresets: stored,
})
const kind = (value: unknown): string => readModulePresets(value).kind

/** The 25 code points of the edge rule, written out. */
const EDGE_SPACE = [
    0x0009, 0x000A, 0x000B, 0x000C, 0x000D, 0x0020, 0x00A0, 0x1680,
    0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200A,
    0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF,
]

describe('T1 readModulePresets: the v1 shape', () => {
    test('null and undefined are absent; minimal and full values are readable', () => {
        expect(kind(null)).toBe('absent')
        expect(kind(undefined)).toBe('absent')
        expect(kind(root([]))).toBe('readable')
        expect(kind(root([preset('Lean', ['a', 'b']), preset('Full')], { defaultMobile: 'Lean', defaultDesktop: 'Full' }))).toBe('readable')
    })

    test.each([
        ['an unknown root key (M1)', root([], { x: 1 })],
        ['an unknown preset key (M1)', root([{ name: 'a', modules: [], x: 1 }])],
        ['a preset without modules', root([{ name: 'a' }])],
        ['a preset without name', root([{ modules: [] }])],
        ['another v', { v: 2, presets: [] }],
        ['no v', { presets: [] }],
        ['no presets key', { v: 1 }],
        ['presets not an array', { v: 1, presets: {} }],
        ['an array root', []],
        ['a string root', 'x'],
        ['101 presets (M4)', root(Array.from({ length: 101 }, (_unused, at) => preset('p' + at)))],
        ['2001 refs (M4)', root([preset('a', Array.from({ length: 2001 }, (_unused, at) => 'm' + at))])],
        ['an empty ref (M4)', root([preset('a', [''])])],
        ['a 1025-unit ref (M4)', root([preset('a', ['x'.repeat(1025)])])],
        ['a non-string ref', root([{ name: 'a', modules: [5] }])],
        ['a duplicate ref (M5)', root([preset('a', ['m', 'm'])])],
        ['a dangling default (M2)', root([preset('a')], { defaultMobile: 'b' })],
        ['a non-string default (M2)', root([preset('a')], { defaultDesktop: 5 })],
        ['an undefined default key (M2)', root([preset('a')], { defaultDesktop: undefined })],
        ['a default that differs from its preset by case', root([preset('Lean')], { defaultMobile: 'lean' })],
        ['a duplicate exact name', root([preset('a'), preset('a')])],
        ['a name with edge space', root([preset(' a')])],
        ['an empty name', root([preset('')])],
    ])('%s makes the whole value unreadable', (_title, value) => {
        expect(kind(value)).toBe('unreadable')
    })

    test('exact-distinct names, zero refs, the caps and a 1024-unit ref are readable (M3, M4)', () => {
        expect(kind(root([preset('Lean'), preset('lean')]))).toBe('readable')
        expect(kind(root([preset('a', [])]))).toBe('readable')
        expect(kind(root(Array.from({ length: 100 }, (_unused, at) => preset('p' + at))))).toBe('readable')
        expect(kind(root([preset('a', Array.from({ length: 2000 }, (_unused, at) => 'm' + at))]))).toBe('readable')
        expect(kind(root([preset('a', ['x'.repeat(1024)])]))).toBe('readable')
    })

    test('the exported caps are the literal numbers', () => {
        expect([MODULE_PRESET_MAX, MODULE_REF_MAX_UNITS, MODULE_PRESET_REFS_MAX]).toEqual([100, 1024, 2000])
    })
})

describe('T1n the pinned name rule (M6)', () => {
    const nameKind = (name: string): string => kind(root([preset(name)]))

    test('50 units pass and 51 do not', () => {
        expect(nameKind('a'.repeat(50))).toBe('readable')
        expect(nameKind('a'.repeat(51))).toBe('unreadable')
    })

    test('every code point of the literal edge set is refused at either edge', () => {
        for (const unit of EDGE_SPACE) {
            const space = String.fromCharCode(unit)
            expect(nameKind(`${space}a`), `leading U+${unit.toString(16)}`).toBe('unreadable')
            expect(nameKind(`a${space}`), `trailing U+${unit.toString(16)}`).toBe('unreadable')
        }
    })

    test('a control character or a bidi control inside the name is refused', () => {
        expect(nameKind('a\u0007b')).toBe('unreadable')
        expect(nameKind('a‮b')).toBe('unreadable')
        expect(nameKind('a⁦b')).toBe('unreadable')
        expect(nameKind('a b')).toBe('readable')
    })

    test('typing normalises: 49 letters plus an astral character keep 49 units and never split the pair', () => {
        const target = host(['m'])
        expect(savePreset(target, 'a'.repeat(49) + '\u{1F600}', false)).toBe('written')
        const stored = readModulePresets(target.risutaniumModulePresets)
        expect(stored.kind === 'readable' && stored.value.presets[0].name).toBe('a'.repeat(49))
    })

    test('typed edges are trimmed and controls become spaces', () => {
        const target = host(['m'])
        expect(savePreset(target, '　 Lean\tOne 　', false)).toBe('written')
        const stored = readModulePresets(target.risutaniumModulePresets)
        expect(stored.kind === 'readable' && stored.value.presets[0].name).toBe('Lean One')
    })
})

describe('T2 writers and commit', () => {
    const UNREADABLE = { v: 99, presets: [{ name: 'x', extra: true }] }

    test('M9: every writer returns unreadable and leaves the stored object itself in place', () => {
        const writers: Array<(target: ModulePresetsHost) => string> = [
            (target) => savePreset(target, 'N', true),
            (target) => renamePreset(target, 'a', 'b'),
            (target) => deletePreset(target, 'a'),
            (target) => setDefault(target, 'mobile', 'a'),
            (target) => setDefault(target, 'desktop', null),
        ]
        for (const write of writers) {
            const target = host(['m'], UNREADABLE)
            const before = JSON.stringify(UNREADABLE)
            expect(write(target)).toBe('unreadable')
            expect(target.risutaniumModulePresets).toBe(UNREADABLE)
            expect(JSON.stringify(target.risutaniumModulePresets)).toBe(before)
        }
    })

    test('M7: commit of an unreadable candidate is invalid and assigns nothing; a readable one is assigned', () => {
        const target: { risutaniumModulePresets?: unknown } = {}
        expect(commitModulePresets(target, UNREADABLE)).toBe('invalid')
        expect('risutaniumModulePresets' in target).toBe(false)
        const good = root([preset('a')])
        expect(commitModulePresets(target, good)).toBe('written')
        expect(target.risutaniumModulePresets).toBe(good)
    })

    test('M8: a write builds a new root and leaves the previous root and its entries untouched', () => {
        const stored = root([preset('a', ['x'])], { defaultMobile: 'a' })
        const json = JSON.stringify(stored)
        const target = host(['y'], stored)
        expect(savePreset(target, 'a', true)).toBe('written')
        expect(renamePreset(target, 'a', 'b')).toBe('written')
        expect(deletePreset(target, 'b')).toBe('written')
        expect(JSON.stringify(stored)).toBe(json)
        expect(target.risutaniumModulePresets).not.toBe(stored)
    })

    test('an absent field stays absent unless a write changes something; deleting the last preset leaves an empty root', () => {
        const target = host(['m'])
        expect(deletePreset(target, 'a')).toBe('gone')
        expect(setDefault(target, 'mobile', null)).toBe('unchanged')
        expect('risutaniumModulePresets' in target && target.risutaniumModulePresets !== undefined).toBe(false)
        expect(savePreset(target, 'a', false)).toBe('written')
        expect(deletePreset(target, 'a')).toBe('written')
        expect(target.risutaniumModulePresets).toEqual({ v: 1, presets: [] })
    })
})

describe('T3 save, rename, delete and defaults', () => {
    const stored = (target: ModulePresetsHost): { presets: { name: string, modules: string[] }[], defaultMobile?: string, defaultDesktop?: string } => {
        const read = readModulePresets(target.risutaniumModulePresets)
        if (read.kind !== 'readable') {
            throw new Error('not readable')
        }
        return read.value
    }

    test('M10: save of a folded-equal name asks first, then overwrite keeps the stored name and position', () => {
        const target = host(['x', 'y'], root([preset('Lean', ['old']), preset('Other', ['o'])]))
        expect(savePreset(target, 'lean', false)).toBe('exists')
        expect(stored(target).presets[0].modules).toEqual(['old'])
        expect(savePreset(target, 'lean', true)).toBe('written')
        expect(stored(target).presets.map((entry) => entry.name)).toEqual(['Lean', 'Other'])
        expect(stored(target).presets[0].modules).toEqual(['x', 'y'])
    })

    test('overwrite of the same set is unchanged; defaults are untouched by an overwrite', () => {
        const target = host(['x'], root([preset('Lean', ['x'])], { defaultMobile: 'Lean' }))
        expect(savePreset(target, 'Lean', true)).toBe('unchanged')
        target.enabledModules = ['z']
        expect(savePreset(target, 'Lean', true)).toBe('written')
        expect(stored(target).defaultMobile).toBe('Lean')
    })

    test('M11: the 101st preset is full and 2001 live refs are tooMany, writing nothing', () => {
        const hundred = Array.from({ length: 100 }, (_unused, at) => preset('p' + at))
        const full = host(['m'], root(hundred))
        expect(savePreset(full, 'extra', false)).toBe('full')
        expect(stored(full).presets).toHaveLength(100)
        expect(savePreset(full, 'p5', true)).toBe('written')

        const many = host(Array.from({ length: 2001 }, (_unused, at) => 'm' + at))
        expect(savePreset(many, 'big', false)).toBe('tooMany')
        expect(many.risutaniumModulePresets).toBeUndefined()
        const exact = host(Array.from({ length: 2000 }, (_unused, at) => 'm' + at))
        expect(savePreset(exact, 'big', false)).toBe('written')
    })

    test('live duplicates, empty strings, non-strings and over-long refs are dropped; order is kept', () => {
        const target = host(['b', 'a', 'b', '', 'x'.repeat(1025)])
        ;(target.enabledModules as unknown[]).push(5, null)
        expect(savePreset(target, 'S', false)).toBe('written')
        expect(stored(target).presets[0].modules).toEqual(['b', 'a'])
    })

    test('an empty typed name is invalid', () => {
        expect(savePreset(host(['m']), ' \t ', false)).toBe('invalid')
    })

    test('M12: rename moves both defaults; a clash is exists; a case-only rename of itself is allowed', () => {
        const target = host([], root([preset('Lean'), preset('Other')], { defaultMobile: 'Lean', defaultDesktop: 'Lean' }))
        expect(renamePreset(target, 'Lean', 'other')).toBe('exists')
        expect(renamePreset(target, 'Lean', 'LEAN')).toBe('written')
        expect(stored(target).defaultMobile).toBe('LEAN')
        expect(stored(target).defaultDesktop).toBe('LEAN')
        expect(renamePreset(target, 'LEAN', 'Slim')).toBe('written')
        expect(stored(target)).toMatchObject({ defaultMobile: 'Slim', defaultDesktop: 'Slim' })
        expect(renamePreset(target, 'Slim', 'Slim')).toBe('unchanged')
        expect(renamePreset(target, 'missing', 'x')).toBe('gone')
        expect(renamePreset(target, 'Slim', '  ')).toBe('invalid')
    })

    test('M13: delete clears each matching default and keeps the other', () => {
        const target = host([], root([preset('Lean'), preset('Other')], { defaultMobile: 'Lean', defaultDesktop: 'Other' }))
        expect(defaultsNaming(target, 'Lean')).toEqual({ mobile: true, desktop: false })
        expect(deletePreset(target, 'Lean')).toBe('written')
        const after = stored(target)
        expect('defaultMobile' in after).toBe(false)
        expect(after.defaultDesktop).toBe('Other')
        expect(deletePreset(target, 'Lean')).toBe('gone')
        expect(defaultsNaming(host([], { v: 3 }), 'Lean')).toEqual({ mobile: false, desktop: false })
    })

    test('setDefault is gone for an unknown name and removes the key with null', () => {
        const target = host([], root([preset('Lean')]))
        expect(setDefault(target, 'mobile', 'nope')).toBe('gone')
        expect(setDefault(target, 'mobile', 'lean')).toBe('gone')
        expect(setDefault(target, 'mobile', 'Lean')).toBe('written')
        expect(setDefault(target, 'mobile', 'Lean')).toBe('unchanged')
        expect(setDefault(target, 'mobile', null)).toBe('written')
        expect('defaultMobile' in stored(target)).toBe(false)
    })
})

describe('T4 apply', () => {
    const modules = [{ id: 'id-a' }, { id: 'id-b', namespace: 'ns-b' }, { id: 'id-c', namespace: '' }, { id: 'stub-d', namespace: 'ns-d' }]

    test('M14, M15: apply turns on only installed refs, in preset order, and counts the others', () => {
        const target = host(['x'], root([preset('P', ['ns-d', 'gone-1', 'id-a', 'ns-b', 'gone-2'])]), modules)
        const result = applyModulePreset(target, 'P')
        expect(result).toEqual({ kind: 'applied', before: ['x'], after: ['ns-d', 'id-a', 'ns-b'], missing: 2 })
        expect(target.enabledModules).toEqual(['ns-d', 'id-a', 'ns-b'])
    })

    test('an empty namespace never matches and a stub row counts as installed', () => {
        expect(installedRefs({ modules }, { modules: [''] })).toEqual({ refs: [], missing: 1 })
        expect(installedRefs({ modules }, { modules: ['ns-d'] })).toEqual({ refs: ['ns-d'], missing: 0 })
    })

    test('M16: a set-equal result is unchanged and the very same array stays in place', () => {
        const live = ['ns-b', 'id-a']
        const target = host(live, root([preset('P', ['id-a', 'ns-b', 'gone'])]), modules)
        expect(applyModulePreset(target, 'P')).toEqual({ kind: 'unchanged', missing: 1 })
        expect(target.enabledModules).toBe(live)
    })

    test('apply never edits the preset; unreadable and missing names report', () => {
        const stored = root([preset('P', ['id-a'])])
        const json = JSON.stringify(stored)
        const target = host([], stored, modules)
        applyModulePreset(target, 'P')
        expect(JSON.stringify(stored)).toBe(json)
        expect(applyModulePreset(target, 'nope')).toEqual({ kind: 'gone' })
        expect(applyModulePreset(host([], undefined, modules), 'P')).toEqual({ kind: 'gone' })
        expect(applyModulePreset(host([], { v: 7 }, modules), 'P')).toEqual({ kind: 'unreadable' })
    })

    test('sameModuleSet ignores order and duplicates', () => {
        expect(sameModuleSet(['a', 'b', 'a'], ['b', 'a'])).toBe(true)
        expect(sameModuleSet(['a'], ['a', 'b'])).toBe(false)
        expect(sameModuleSet([], [])).toBe(true)
    })

    test('M17: bootModulePresetResult picks the default of the device kind and is pure', () => {
        const stored = root([preset('Phone', ['id-a']), preset('Pc', ['id-b'])], { defaultMobile: 'Phone', defaultDesktop: 'Pc' })
        const target = host(['x'], stored, modules)
        expect(bootModulePresetResult(target, true)).toEqual(['id-a'])
        expect(bootModulePresetResult(target, false)).toEqual(['id-b'])
        expect(target.enabledModules).toEqual(['x'])
    })

    test('boot result is null for absent, unreadable, no default and a set-equal list', () => {
        expect(bootModulePresetResult(host(['x'], undefined, modules), true)).toBeNull()
        expect(bootModulePresetResult(host(['x'], { v: 9 }, modules), true)).toBeNull()
        expect(bootModulePresetResult(host(['x'], root([preset('P', ['id-a'])]), modules), true)).toBeNull()
        const equal = host(['id-a'], root([preset('P', ['id-a', 'gone'])], { defaultMobile: 'P' }), modules)
        expect(bootModulePresetResult(equal, true)).toBeNull()
    })
})

describe('T24 presets and persona module sets are independent (compatibility guard: passes before and after)', () => {
    const SETS = { v: 1, sets: [{ persona: 'pid-p', modules: ['set-module'] }] }
    const withSets = (enabled: string[], stored: unknown): ModulePresetsHost & { risutaniumPersonaModules: unknown } =>
        Object.assign(host(enabled, stored, [{ id: 'id-a' }, { id: 'set-module' }]), { risutaniumPersonaModules: structuredClone(SETS) })

    test('save stores only enabledModules, and save, apply and delete leave the sets identical', () => {
        const target = withSets(['id-a'], undefined)
        const stored = target.risutaniumPersonaModules
        expect(savePreset(target, 'Lean', false)).toBe('written')
        expect((target.risutaniumModulePresets as { presets: { modules: string[] }[] }).presets[0].modules).toEqual(['id-a'])
        expect(applyModulePreset(target, 'Lean').kind).toBe('unchanged')
        expect(deletePreset(target, 'Lean')).toBe('written')
        expect(target.risutaniumPersonaModules).toBe(stored)
    })

    test('applying a preset replaces enabledModules and does not touch the sets', () => {
        const target = withSets(['x'], root([preset('P', ['id-a'])]))
        const stored = target.risutaniumPersonaModules
        expect(applyModulePreset(target, 'P').kind).toBe('applied')
        expect(target.enabledModules).toEqual(['id-a'])
        expect(target.risutaniumPersonaModules).toBe(stored)
    })
})

describe('module-manager import: planModulePresetImport and importModulePresets', () => {
    const cand = (name: string, modules: string[] = ['m-a']): { name: string, modules: string[] } => ({ name, modules })
    const BOTH = { mobile: 'Light', desktop: '기본' }
    const store = (presets: unknown[], extra: Record<string, unknown> = {}): { risutaniumModulePresets?: unknown } => ({ risutaniumModulePresets: root(presets, extra) })
    const names = (value: unknown): string[] => {
        const read = readModulePresets(value)
        return read.kind === 'readable' ? read.value.presets.map((entry) => entry.name) : []
    }

    test('writes new presets in candidate order into an absent root and reads back readable (new rule)', () => {
        const target: { risutaniumModulePresets?: unknown } = {}
        const result = importModulePresets(target, [cand('기본', ['m-a']), cand('Light', ['m-b', 'm-gone'])], null)
        expect(result.status).toBe('written')
        expect(result.written).toEqual([{ name: '기본', modules: ['m-a'] }, { name: 'Light', modules: ['m-b', 'm-gone'] }])
        expect(names(target.risutaniumModulePresets)).toEqual(['기본', 'Light'])
    })

    test('the plan is pure and counts what the import would write (new rule)', () => {
        const target = store([preset('Light', ['x'])])
        const before = JSON.stringify(target)
        const plan = planModulePresetImport(target, [cand('light'), cand('Night')], null)
        expect(JSON.stringify(target)).toBe(before)
        expect(plan.kept).toBe(1)
        expect(plan.write.map((entry) => entry.name)).toEqual(['Night'])
    })

    test('a name equal without regard to case to a stored preset is kept, never replaced (M4)', () => {
        const target = store([preset('Light', ['x'])])
        const result = importModulePresets(target, [cand('light', ['y'])], null)
        expect(result.kept).toBe(1)
        expect(result.status).toBe('unchanged')
        expect(readModulePresets(target.risutaniumModulePresets)).toMatchObject({ kind: 'readable', value: { presets: [{ name: 'Light', modules: ['x'] }] } })
    })

    test('a clash with a candidate written earlier in the same call is a duplicate (new rule)', () => {
        const result = importModulePresets({}, [cand('Night'), cand('night')], null)
        expect(result.written.map((entry) => entry.name)).toEqual(['Night'])
        expect(result.duplicate).toBe(1)
    })

    test('99 stored plus 2 candidates writes 1 and counts 1 full (M27)', () => {
        const stored = Array.from({ length: 99 }, (_unused, at) => preset('p' + at))
        const target = store(stored)
        const result = importModulePresets(target, [cand('a1'), cand('a2')], null)
        expect(result.written.map((entry) => entry.name)).toEqual(['a1'])
        expect(result.full).toBe(1)
        expect(names(target.risutaniumModulePresets)).toHaveLength(100)
    })

    test('2000 refs are written and 2001 are counted tooMany (M28)', () => {
        const refs = (count: number): string[] => Array.from({ length: count }, (_unused, at) => 'm' + at)
        const result = importModulePresets({}, [cand('Ok', refs(2000)), cand('Big', refs(2001))], null)
        expect(result.written.map((entry) => entry.name)).toEqual(['Ok'])
        expect(result.tooMany).toBe(1)
    })

    test('a name the frozen rule refuses is counted invalid and never reaches the writer (new rule)', () => {
        const result = importModulePresets({}, [cand(' padded '), cand(''), cand('x'.repeat(51)), cand('Fine')], null)
        expect(result.written.map((entry) => entry.name)).toEqual(['Fine'])
        expect(result.invalid).toBe(3)
    })

    test('no defaults are set when the caller passes none, as for a lone module-manager default (M6b)', () => {
        const target: { risutaniumModulePresets?: unknown } = {}
        importModulePresets(target, [cand('Light')], null)
        expect(readModulePresets(target.risutaniumModulePresets)).toMatchObject({ kind: 'readable', value: { v: 1 } })
        expect(JSON.stringify(target.risutaniumModulePresets)).not.toContain('default')
    })

    test('both defaults are set for written presets only where the fork has none (new rule)', () => {
        const target: { risutaniumModulePresets?: unknown } = {}
        const result = importModulePresets(target, [cand('기본'), cand('Light')], BOTH)
        expect(result.defaultsSet).toEqual([{ kind: 'mobile', name: 'Light' }, { kind: 'desktop', name: '기본' }])
        expect(target.risutaniumModulePresets).toMatchObject({ defaultMobile: 'Light', defaultDesktop: '기본' })
    })

    test('a stored fork default is kept and only the other kind is set (M5)', () => {
        const target = store([preset('Mine')], { defaultMobile: 'Mine' })
        const result = importModulePresets(target, [cand('기본'), cand('Light')], BOTH)
        expect(result.defaultsKept).toBe(1)
        expect(result.defaultsSet).toEqual([{ kind: 'desktop', name: '기본' }])
        expect(target.risutaniumModulePresets).toMatchObject({ defaultMobile: 'Mine', defaultDesktop: '기본' })
    })

    test('a default naming a preset that was not written is not copied and counted (M6)', () => {
        const target: { risutaniumModulePresets?: unknown } = {}
        const result = importModulePresets(target, [cand('기본')], BOTH)
        expect(result.notCopied).toBe(1)
        expect(result.defaultsSet).toEqual([{ kind: 'desktop', name: '기본' }])
        expect(JSON.stringify(target.risutaniumModulePresets)).not.toContain('defaultMobile')
    })

    test('a default is never matched through the case fold (M47)', () => {
        const target = store([preset('Light', ['x'])])
        const result = importModulePresets(target, [cand('light'), cand('기본')], { mobile: 'light', desktop: '기본' })
        expect(result.kept).toBe(1)
        expect(result.notCopied).toBe(1)
        expect(result.defaultsSet).toEqual([{ kind: 'desktop', name: '기본' }])
        expect(JSON.stringify(target.risutaniumModulePresets)).not.toContain('defaultMobile')
    })

    test('a default that differs by case from a written duplicate is not copied (M47)', () => {
        const target: { risutaniumModulePresets?: unknown } = {}
        const result = importModulePresets(target, [cand('Light'), cand('light')], { mobile: 'light', desktop: 'Light' })
        expect(result.duplicate).toBe(1)
        expect(result.notCopied).toBe(1)
        expect(result.defaultsSet).toEqual([{ kind: 'desktop', name: 'Light' }])
        expect(JSON.stringify(target.risutaniumModulePresets)).not.toContain('defaultMobile')
    })

    test('an unreadable root stays the same object, writes nothing and reports unreadable (M16)', () => {
        const hostile = { v: 2, presets: [{ name: 'future' }] }
        const target: { risutaniumModulePresets?: unknown } = { risutaniumModulePresets: hostile }
        const result = importModulePresets(target, [cand('Light')], BOTH)
        expect(result.status).toBe('unreadable')
        expect(result.written).toEqual([])
        expect(result.defaultsSet).toEqual([])
        expect(target.risutaniumModulePresets).toBe(hostile)
        expect(planModulePresetImport(target, [cand('Light')], null).unreadable).toBe(true)
    })

    test('the written root is a new object and the candidate arrays are copied (new rule)', () => {
        const stored = root([preset('Old')])
        const target: { risutaniumModulePresets?: unknown } = { risutaniumModulePresets: stored }
        const refs = ['m-a']
        importModulePresets(target, [cand('New', refs)], null)
        expect(target.risutaniumModulePresets).not.toBe(stored)
        expect(names(stored)).toEqual(['Old'])
        refs.push('m-z')
        expect(readModulePresets(target.risutaniumModulePresets)).toMatchObject({ value: { presets: [{ name: 'Old' }, { name: 'New', modules: ['m-a'] }] } })
    })
})

describe('module-manager import: removeImportedModulePresets', () => {
    const written = [{ name: 'Light', modules: ['m-a', 'm-b'] }, { name: 'Night', modules: ['m-a'] }]
    const stored = (presets: unknown[], extra: Record<string, unknown> = {}): { risutaniumModulePresets?: unknown } => ({ risutaniumModulePresets: root(presets, extra) })

    test('removes unchanged presets and clears the recorded defaults (new rule)', () => {
        const target = stored([preset('Mine'), preset('Light', ['m-a', 'm-b']), preset('Night', ['m-a'])], { defaultMobile: 'Light', defaultDesktop: 'Night' })
        const result = removeImportedModulePresets(target, written, [{ kind: 'mobile', name: 'Light' }, { kind: 'desktop', name: 'Night' }])
        expect(result).toEqual({ status: 'written', kept: [], removed: ['Light', 'Night'] })
        expect(target.risutaniumModulePresets).toEqual({ v: 1, presets: [{ name: 'Mine', modules: [] }] })
    })

    test('an edited preset is kept and named, while its recorded default is still cleared (M21, M38)', () => {
        const target = stored([preset('Light', ['m-a']), preset('Night', ['m-a'])], { defaultMobile: 'Light' })
        const result = removeImportedModulePresets(target, written, [{ kind: 'mobile', name: 'Light' }])
        expect(result.kept).toEqual(['Light'])
        expect(result.removed).toEqual(['Night'])
        expect(target.risutaniumModulePresets).toEqual({ v: 1, presets: [{ name: 'Light', modules: ['m-a'] }] })
    })

    test('a reordered preset counts as edited (new rule)', () => {
        const target = stored([preset('Light', ['m-b', 'm-a'])])
        expect(removeImportedModulePresets(target, written, []).kept).toEqual(['Light'])
    })

    test('a default the user changed to another preset is kept (new rule)', () => {
        const target = stored([preset('Mine'), preset('Light', ['m-a', 'm-b'])], { defaultMobile: 'Mine', defaultDesktop: 'Light' })
        removeImportedModulePresets(target, written, [{ kind: 'mobile', name: 'Light' }])
        expect(target.risutaniumModulePresets).toEqual({ v: 1, presets: [{ name: 'Mine', modules: [] }], defaultMobile: 'Mine' })
    })

    test('a default that names a removed preset is cleared even when not recorded (new rule)', () => {
        const target = stored([preset('Light', ['m-a', 'm-b'])], { defaultDesktop: 'Light' })
        removeImportedModulePresets(target, written, [])
        expect(target.risutaniumModulePresets).toEqual({ v: 1, presets: [] })
    })

    test('a preset the user already deleted is neither kept nor an error; an unreadable root is untouched (new rule)', () => {
        const target = stored([preset('Mine')])
        expect(removeImportedModulePresets(target, written, [])).toEqual({ status: 'unchanged', kept: [], removed: [] })
        const hostile = { v: 2 }
        const other: { risutaniumModulePresets?: unknown } = { risutaniumModulePresets: hostile }
        expect(removeImportedModulePresets(other, written, []).status).toBe('unreadable')
        expect(other.risutaniumModulePresets).toBe(hostile)
    })
})
