// @vitest-environment node
/**
 * The persisted rules of `risutaniumPluginMeta` (v1, frozen): what the reader accepts, what the normaliser produces, and
 * the writers that may assign the field. Labels: feature (the module is new; red evidence comes from the mutants named in
 * each title). The literal whitespace set is pinned here so a change to it is a visible, reviewed edit.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'

const alerts = vi.hoisted(() => ({ normal: [] as string[] }))
vi.mock('src/ts/alert', () => ({ alertNormal: (message: string) => { alerts.normal.push(message) } }))

import {
    ALIAS_MAX, announcePluginMetaUnreadable, commitPluginMeta, isAlias, normaliseAlias, pluginAliasIndex, pluginLabel,
    editPluginAliases, readPluginMeta, restoreAlias, setPluginAlias, takeAlias,
} from '../pluginMeta'
import type { PluginMetaHost } from '../pluginMeta'

/** The 25 code points of the edge rule, written out: the frozen set, not `String.prototype.trim`. */
const EDGE_SPACE = [
    0x0009, 0x000A, 0x000B, 0x000C, 0x000D, 0x0020, 0x00A0, 0x1680,
    0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200A,
    0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF,
]
const BIDI = [0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069]

const root = (aliases: unknown[]): unknown => ({ v: 1, aliases })
const host = (plugins: string[], meta?: unknown): PluginMetaHost & { risutaniumPluginMeta?: unknown } => ({
    plugins: plugins.map((name) => ({ name })),
    risutaniumPluginMeta: meta,
})

describe('readPluginMeta: the v1 shape', () => {
    test('null and undefined are absent; a valid root, an empty list and an orphan name are readable', () => {
        expect(readPluginMeta(null).kind).toBe('absent')
        expect(readPluginMeta(undefined).kind).toBe('absent')
        expect(readPluginMeta(root([])).kind).toBe('readable')
        expect(readPluginMeta(root([{ name: 'a', alias: 'A' }, { name: 'no such plugin', alias: 'Z' }])).kind).toBe('readable')
    })

    test.each([
        ['another v', { v: 2, aliases: [] }],
        ['no v', { aliases: [] }],
        ['an extra root key (M3)', { v: 1, aliases: [], x: 1 }],
        ['no aliases key', { v: 1 }],
        ['aliases not an array', { v: 1, aliases: {} }],
        ['an array root', []],
        ['a string root', 'x'],
        ['an extra entry key', root([{ name: 'a', alias: 'A', x: 1 }])],
        ['an entry without alias', root([{ name: 'a' }])],
        ['an entry without name', root([{ alias: 'A' }])],
        ['an empty name', root([{ name: '', alias: 'A' }])],
        ['a non-string name', root([{ name: 5, alias: 'A' }])],
        ['a non-string alias', root([{ name: 'a', alias: 5 }])],
        ['an empty alias (M2)', root([{ name: 'a', alias: '' }])],
        ['a 51-unit alias (M3)', root([{ name: 'a', alias: 'x'.repeat(ALIAS_MAX + 1) }])],
        ['a duplicate name', root([{ name: 'a', alias: 'A' }, { name: 'a', alias: 'B' }])],
        ['a tab inside the alias (M17)', root([{ name: 'a', alias: 'a\tb' }])],
        ['a U+0085 inside the alias (M17)', root([{ name: 'a', alias: 'a\u0085b' }])],
        ['a bidi control inside the alias (M25)', root([{ name: 'a', alias: 'a\u202Eb' }])],
        ['an entry that is an array', root([['a', 'A']])],
    ])('%s makes the whole value unreadable', (_title, value) => {
        expect(readPluginMeta(value).kind).toBe('unreadable')
    })

    test('a literal 50-unit alias is accepted and a 51-unit one is not', () => {
        expect(isAlias('x'.repeat(50))).toBe(true)
        expect(isAlias('x'.repeat(51))).toBe(false)
        expect(isAlias('')).toBe(false)
        expect(isAlias(5)).toBe(false)
    })

    test('the edge rule is the literal 25-code-point set, at either edge, and nothing else', () => {
        for (const unit of EDGE_SPACE) {
            const space = String.fromCharCode(unit)
            expect(isAlias(`${space}a`), `leading U+${unit.toString(16)}`).toBe(false)
            expect(isAlias(`a${space}`), `trailing U+${unit.toString(16)}`).toBe(false)
        }
        // Not whitespace, not control, not in the set: an edge is allowed.
        expect(isAlias('\u200Ba')).toBe(true)
        expect(isAlias('a\u180E')).toBe(true)
        // Interior spaces that are not controls are fine.
        expect(isAlias('a b')).toBe(true)
        expect(isAlias('a　b')).toBe(true)
    })

    test('each bidi control inside an alias makes it invalid; the other controls do too', () => {
        for (const unit of BIDI) {
            expect(isAlias(`a${String.fromCharCode(unit)}b`)).toBe(false)
        }
        for (const text of ['a\tb', 'a\nb', 'a\rb', 'a\u0000b', 'a\u0085b', 'a\u007Fb']) {
            expect(isAlias(text)).toBe(false)
        }
    })

    test('a name that is "__proto__", parsed as an own key of a JSON value, is an ordinary name', () => {
        const parsed = JSON.parse('{"v":1,"aliases":[{"name":"__proto__","alias":"P"}]}') as unknown
        expect(readPluginMeta(parsed).kind).toBe('readable')
        const index = pluginAliasIndex({ risutaniumPluginMeta: parsed })
        expect(index.kind === 'readable' && index.aliases.get('__proto__')).toBe('P')
        const hostWithProto = host(['__proto__'], undefined)
        expect(setPluginAlias(hostWithProto, '__proto__', 'Proto')).toBe('written')
        expect(readPluginMeta(hostWithProto.risutaniumPluginMeta).kind).toBe('readable')
        expect(Object.getPrototypeOf(hostWithProto.risutaniumPluginMeta)).toBe(Object.prototype)
    })
})

describe('normaliseAlias: the writer side of the same rule', () => {
    test('trims the literal set, maps every control to a space and removes bidi controls (M17, M25)', () => {
        expect(normaliseAlias('  　Hello  ').text).toBe('Hello')
        expect(normaliseAlias('a\tb').text).toBe('a b')
        expect(normaliseAlias('a\u0085b').text).toBe('a b')
        expect(normaliseAlias('a\r\nb').text).toBe('a  b')
        expect(normaliseAlias('a\u202Eb\u2066c').text).toBe('abc')
        expect(normaliseAlias('\tTab edge\t').text).toBe('Tab edge')
        expect(normaliseAlias(' \t \u202E ').text).toBe('')
    })

    test('cuts at 50 units and reports it; a surrogate pair is never split', () => {
        const long = 'x'.repeat(60)
        expect(normaliseAlias(long)).toEqual({ text: 'x'.repeat(50), cut: true })
        expect(normaliseAlias('x'.repeat(50))).toEqual({ text: 'x'.repeat(50), cut: false })
        const paired = 'x'.repeat(49) + '\u{1F600}' + 'tail'
        const cut = normaliseAlias(paired)
        expect(cut.text).toBe('x'.repeat(49))
        expect(cut.cut).toBe(true)
    })

    test('a cut that exposes a space is trimmed again', () => {
        const text = 'a'.repeat(49) + ' ' + 'b'
        expect(normaliseAlias(text)).toEqual({ text: 'a'.repeat(49), cut: true })
        expect(isAlias(normaliseAlias(text).text)).toBe(true)
    })

    test('the output is empty or passes the validator, and normalising it again changes nothing, for hostile inputs', () => {
        const hostile = [
            '', ' ', '\t', '\u0085', '\u202E', 'FEFF', 'a'.repeat(200), ' '.repeat(80) + 'x', 'x' + ' '.repeat(80) + 'y',
            'x'.repeat(49) + ' ' + 'y'.repeat(10), 'x'.repeat(48) + '\u{1F600}\u{1F600}', '\u{1F600}'.repeat(40),
            'a\tb\u202Ec\u2066d\u0000e', '\uD800', 'x'.repeat(49) + '\uD800', '　'.repeat(60), 'a　'.repeat(40),
            '\n\r\n'.repeat(30), ...EDGE_SPACE.map((unit) => String.fromCharCode(unit) + 'a' + String.fromCharCode(unit)),
            ...BIDI.map((unit) => 'q'.repeat(55) + String.fromCharCode(unit)),
        ]
        for (const input of hostile) {
            const once = normaliseAlias(input)
            expect(once.text === '' || isAlias(once.text), JSON.stringify(input)).toBe(true)
            expect(normaliseAlias(once.text).text).toBe(once.text)
            expect(normaliseAlias(once.text).cut).toBe(false)
        }
    })
})

describe('the writers assign only values the reader accepts', () => {
    test('M20: commitPluginMeta refuses an invalid candidate and assigns nothing', () => {
        const target = host(['a'])
        expect(commitPluginMeta(target, { v: 1, aliases: [{ name: 'a', alias: ' padded ' }] })).toBe('invalid')
        expect(commitPluginMeta(target, { v: 1, aliases: [], extra: 1 })).toBe('invalid')
        expect(target.risutaniumPluginMeta).toBeUndefined()
        expect(commitPluginMeta(target, root([{ name: 'a', alias: 'A' }]))).toBe('written')
        expect(target.risutaniumPluginMeta).toEqual(root([{ name: 'a', alias: 'A' }]))
    })

    test('the writers refuse a name that is not a non-empty string', () => {
        const target = host(['a'])
        expect(setPluginAlias(target, '', 'x')).toBe('invalid')
        expect(setPluginAlias(target, undefined as unknown as string, 'x')).toBe('invalid')
        expect(setPluginAlias(target, 5 as unknown as string, 'x')).toBe('invalid')
        expect(target.risutaniumPluginMeta).toBeUndefined()
    })

    test('set, change, clear: a value is normalised, an unchanged write says so and clearing the last alias leaves a readable empty root', () => {
        const target = host(['a', 'b'])
        expect(setPluginAlias(target, 'a', '  Alpha\t')).toBe('written')
        expect(target.risutaniumPluginMeta).toEqual(root([{ name: 'a', alias: 'Alpha' }]))
        expect(setPluginAlias(target, 'a', 'Alpha')).toBe('unchanged')
        expect(setPluginAlias(target, 'b', 'Beta')).toBe('written')
        expect(setPluginAlias(target, 'a', 'Alpha 2')).toBe('written')
        expect(target.risutaniumPluginMeta).toEqual(root([{ name: 'a', alias: 'Alpha 2' }, { name: 'b', alias: 'Beta' }]))
        expect(setPluginAlias(target, 'a', ' \t ')).toBe('written')
        expect(setPluginAlias(target, 'b', '')).toBe('written')
        expect(target.risutaniumPluginMeta).toEqual(root([]))
        expect(readPluginMeta(target.risutaniumPluginMeta).kind).toBe('readable')
    })

    test('M2: clearing an absent alias writes nothing and leaves an absent field absent', () => {
        const target = host(['a'])
        expect(setPluginAlias(target, 'a', '')).toBe('unchanged')
        expect('risutaniumPluginMeta' in target && target.risutaniumPluginMeta !== undefined).toBe(false)
    })

    test('a plugin that is not listed is gone and nothing is written', () => {
        const target = host(['a'])
        expect(setPluginAlias(target, 'missing', 'x')).toBe('gone')
        expect(target.risutaniumPluginMeta).toBeUndefined()
    })

    test('M4: an unreadable value is never overwritten, by any writer', () => {
        const stored = { v: 99, aliases: [{ name: 'a', alias: 'A', extra: true }] }
        const before = JSON.stringify(stored)
        const target = host(['a'], stored)
        expect(setPluginAlias(target, 'a', 'x')).toBe('unreadable')
        expect(restoreAlias(target, 'a', 'x')).toBe('unreadable')
        expect(takeAlias(target, 'gone-plugin')).toBeNull()
        expect(target.risutaniumPluginMeta).toBe(stored)
        expect(JSON.stringify(stored)).toBe(before)
    })

    test('M4: the edit primitive never runs its edit against an unreadable value and leaves it as it is', () => {
        const stored = { v: 99, aliases: 'unknown shape' }
        const target = host(['a'], stored)
        let ran = false
        expect(editPluginAliases(target, (list) => { ran = true; list.push({ name: 'a', alias: 'X' }) })).toBe('unreadable')
        expect(ran).toBe(false)
        expect(target.risutaniumPluginMeta).toBe(stored)
    })

    test('C1: the frozen edge rule never calls the engine trim', () => {
        const source = readFileSync(new URL('../pluginMeta.ts', import.meta.url), 'utf8')
        expect(source).not.toMatch(/\.trim(?:Start|End)?\(/)
    })

    test('C2: a write builds a new root and new entry objects and never mutates the stored value', () => {
        const stored = root([{ name: 'a', alias: 'A' }]) as { v: 1, aliases: { name: string, alias: string }[] }
        const first = stored.aliases[0]
        const target = host(['a', 'b'], stored)
        expect(setPluginAlias(target, 'b', 'B')).toBe('written')
        expect(setPluginAlias(target, 'a', 'A2')).toBe('written')
        expect(stored).toEqual({ v: 1, aliases: [{ name: 'a', alias: 'A' }] })
        expect(first).toEqual({ name: 'a', alias: 'A' })
        expect(target.risutaniumPluginMeta).not.toBe(stored)
        const next = target.risutaniumPluginMeta as typeof stored
        expect(next.aliases[0]).not.toBe(first)
    })

    test('a write prunes orphan names', () => {
        const target = host(['a'], root([{ name: 'a', alias: 'A' }, { name: 'removed long ago', alias: 'R' }]))
        expect(setPluginAlias(target, 'a', 'A2')).toBe('written')
        expect(target.risutaniumPluginMeta).toEqual(root([{ name: 'a', alias: 'A2' }]))
    })
})

describe('C7: takeAlias and restoreAlias', () => {
    test('takeAlias takes the alias of a removed plugin and returns it', () => {
        const target = host(['a'], root([{ name: 'a', alias: 'A' }, { name: 'gone', alias: 'G' }]))
        target.plugins = [{ name: 'other' }]
        expect(takeAlias(target, 'a')).toBe('A')
        expect(target.risutaniumPluginMeta).toEqual(root([]))
        expect(takeAlias(target, 'a')).toBeNull()
    })

    test('takeAlias keeps the alias while a remaining live entry carries the same name', () => {
        const target = host(['dup'], root([{ name: 'dup', alias: 'D' }]))
        target.plugins = [{ name: 'dup' }]
        expect(takeAlias(target, 'dup')).toBeNull()
        expect(target.risutaniumPluginMeta).toEqual(root([{ name: 'dup', alias: 'D' }]))
    })

    test('restoreAlias puts the alias back, and never over one set meanwhile (M6b)', () => {
        const target = host(['a'])
        expect(restoreAlias(target, 'a', 'Old')).toBe('written')
        expect(target.risutaniumPluginMeta).toEqual(root([{ name: 'a', alias: 'Old' }]))
        expect(setPluginAlias(target, 'a', 'Newer')).toBe('written')
        expect(restoreAlias(target, 'a', 'Old')).toBe('unchanged')
        expect(target.risutaniumPluginMeta).toEqual(root([{ name: 'a', alias: 'Newer' }]))
        expect(restoreAlias(host([]), 'a', 'Old')).toBe('gone')
        expect(restoreAlias(host(['a']), 'a', ' bad ')).toBe('invalid')
    })
})

describe('pluginLabel and the notice', () => {
    test('M1: the label is the alias, else the display name, else the name; an unreadable value is no aliases', () => {
        const readable = pluginAliasIndex(host(['a'], root([{ name: 'a', alias: 'Mine' }])))
        const unreadable = pluginAliasIndex(host(['a'], { v: 9 }))
        expect(pluginLabel({ name: 'a', displayName: 'Shown' }, readable)).toBe('Mine')
        expect(pluginLabel({ name: 'b', displayName: 'Shown' }, readable)).toBe('Shown')
        expect(pluginLabel({ name: 'b', displayName: '' }, readable)).toBe('b')
        expect(pluginLabel({ name: 'a', displayName: 'Shown' }, unreadable)).toBe('Shown')
    })

    test('the unreadable notice is one alert', async () => {
        alerts.normal.length = 0
        announcePluginMetaUnreadable()
        await vi.waitFor(() => expect(alerts.normal).toHaveLength(1))
    })
})
