/**
 * The approval renderer: the display escape, the isolated action parts, the code-built manifest, the gutter and
 * the size bounds. Unit tests on validated plans; the escape is display-only, so nothing here alters stored data.
 */
import { describe, test, expect } from 'vitest'
import { actionParts, clipMiddle, escapeForApproval, renderApproval, type ApprovalPlan } from '../writeApproval'

const cp = (code: number) => String.fromCodePoint(code)
const multi = (text: string) => escapeForApproval(text, { singleLine: false })
const single = (text: string) => escapeForApproval(text, { singleLine: true })
const points = (text: string) => Array.from(text).length

describe('escapeForApproval', () => {
    test.each([
        [0x034F, '\\u034f'], [0x115F, '\\u115f'], [0x1160, '\\u1160'], [0x3164, '\\u3164'], [0xFFA0, '\\uffa0'],
        [0x17B4, '\\u17b4'], [0x180B, '\\u180b'], [0x2065, '\\u2065'], [0xE0080, '\\u{e0080}'], [0xE01F0, '\\u{e01f0}'],
        [0xE0FFF, '\\u{e0fff}'], [0x200B, '\\u200b'], [0x202E, '\\u202e'], [0xE0041, '\\u{e0041}'], [0x0085, '\\u0085'],
        [0x2028, '\\u2028'], [0x2029, '\\u2029'], [0x00AD, '\\u00ad'], [0x200D, '\\u200d'], [0xD800, '\\ud800'],
        [0xFE00, '\\ufe00'], [0x0000, '\\u0000'], [0x000D, '\\u000d'],
        [0x0600, '\\u0600'], [0x06DD, '\\u06dd'], [0x070F, '\\u070f'], [0x08E2, '\\u08e2'], [0x110BD, '\\u{110bd}'],
    ])('U+%s is shown as %s', (code, shown) => {
        const text = code > 0xFFFF ? `a${cp(code)}b` : `a${String.fromCharCode(code)}b`
        expect(multi(text)).toBe(`a${shown}b`)
    })

    test('plain text and Hangul syllables are untouched', () => {
        expect(multi('a가 text, 日本語')).toBe('a가 text, 日本語')
    })

    test('a lone surrogate is escaped but a pair is kept', () => {
        expect(multi('x\uD83Dy')).toBe('x\\ud83dy')
        expect(multi('x\u{1F600}y')).toBe('x\u{1F600}y')
    })

    test('newline and tab stay in a multi-line value and are escaped in a single-line one', () => {
        expect(multi('a\nb\tc')).toBe('a\nb\tc')
        expect(single('a\nb\tc')).toBe('a\\u000ab\\u0009c')
        expect(multi('a\rb')).toBe('a\\u000db')
    })

    test('FE0F directly after an emoji is kept; after anything else, or a second one, it is escaped', () => {
        expect(multi('❤️')).toBe('❤️')
        expect(multi('\u{1F600}️')).toBe('\u{1F600}️')
        expect(multi('a️')).toBe('a\\ufe0f')
        expect(multi('❤️️')).toBe('❤️\\ufe0f')
        expect(multi('a︀b︁')).toBe('a\\ufe00b\\ufe01')
        expect(multi('️')).toBe('\\ufe0f')
        expect(multi('❤︎')).toBe('❤︎')
    })
})

describe('clipMiddle', () => {
    test('short text is unchanged and long text keeps both ends in at most 203 code points', () => {
        expect(clipMiddle('abc', 200)).toBe('abc')
        const clipped = clipMiddle(`${'a'.repeat(300)}${'z'.repeat(300)}`, 200)
        expect(points(clipped)).toBe(203)
        expect(clipped.startsWith('a'.repeat(100))).toBe(true)
        expect(clipped.endsWith('z'.repeat(100))).toBe(true)
        expect(clipped).toContain('...')
    })

    test('astral code points are never split', () => {
        const clipped = clipMiddle('\u{1F600}'.repeat(500), 200)
        expect(points(clipped)).toBe(203)
        expect(clipped).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
    })
})

function plan(overrides: Partial<ApprovalPlan> & Pick<ApprovalPlan, 'tool' | 'args'>): ApprovalPlan {
    return {
        target: { kind: 'character', name: 'Alice', id: 'c1' },
        entry: null, cold: false, lowLevelAccess: null,
        ...overrides,
    }
}

describe('actionParts', () => {
    test('the target is isolated name and chaId path parts around the unchanged template text', () => {
        const parts = actionParts(plan({ tool: 'risu-set-character-info', args: { id: 'c1', data: { name: 'x' } } }))
        expect(parts).toEqual([
            { text: 'modify character (' }, { text: '"' }, { text: 'Alice', path: true }, { text: '" (chaId ' }, { text: 'c1', path: true },
            { text: ')' }, { text: ') information' },
        ])
    })

    test('a module says id, and the item is its own path part', () => {
        const parts = actionParts(plan({ tool: 'risu-delete-module-lorebook', target: { kind: 'module', name: 'M', id: 'm1' }, args: { id: 'm1', name: 'entry' } }))
        expect(parts.map((p) => p.text).join('')).toBe('delete module ("M" (id m1)) lorebook (entry)')
        expect(parts.filter((p) => p.path).map((p) => p.text)).toEqual(['M', 'm1', 'entry'])
    })

    test('a hostile name is escaped, single-line and at most 203 code points per part', () => {
        const name = `${'n'.repeat(5000)}\n‮​`
        const parts = actionParts(plan({ tool: 'risu-set-character-lua-script', target: { kind: 'character', name, id: 'c1' }, args: { id: 'c1', code: 'x' } }))
        for (const part of parts.filter((p) => p.path)) {
            expect(points(part.text)).toBeLessThanOrEqual(203)
            expect(part.text).not.toMatch(/[\n‮​]/)
        }
        const escapedName = actionParts(plan({ tool: 'risu-set-character-lua-script', target: { kind: 'character', name: 'a\n‮​b', id: 'c1' }, args: { id: 'c1', code: 'x' } }))
        expect(escapedName.find((p) => p.path)?.text).toBe('a\\u000a\\u202e\\u200bb')
    })
})

const lines = (summary: string) => summary.split('\n')

describe('renderApproval: manifest, gutter and order', () => {
    test('set-character-info lists every field, name as rename, before any value', () => {
        const { summary } = renderApproval(plan({
            tool: 'risu-set-character-info',
            args: { id: 'c1', data: { description: 'line1\nline2', name: 'New', alternateGreetings: ['ab', 'cde'] } },
        }))
        const out = lines(summary)
        expect(out.slice(0, 6)).toEqual([
            'name: 3 chars, 1 lines, rename',
            'description: 11 chars, 2 lines, overwrite',
            'alternateGreetings: 2 items, 5 chars',
            'total: 19 chars',
            'risu-set-character-info',
            '-- name --',
        ])
        expect(summary.indexOf('-- name --')).toBeLessThan(summary.indexOf('-- description --'))
        expect(out).toContain('-- alternateGreetings[0] --')
        expect(out).toContain('-- alternateGreetings[1] --')
        expect(out).toContain('| line1')
        expect(out).toContain('| line2')
    })

    test('a value cannot forge a manifest line: every value line starts with the gutter', () => {
        const { summary } = renderApproval(plan({
            tool: 'risu-set-character-lorebook',
            args: { id: 'c1', name: 'e', content: 'x\ncode:\n-- keys --\nkeys: a', keys: ['a', 'b'] },
            entry: { kind: 'existing', index: 0, name: 'e' },
        }))
        const out = lines(summary)
        const header = out.indexOf('-- content --')
        expect(out.slice(0, header)).toEqual([
            'content: 26 chars, 4 lines, overwrite',
            'keys: 2 items, 2 chars',
            'total: 28 chars',
            'risu-set-character-lorebook',
            'entry "e" at index 0',
        ])
        const values = out.slice(header + 1)
        const keysHeader = values.lastIndexOf('-- keys --')
        expect(values.slice(0, keysHeader).every((l) => l.startsWith('| '))).toBe(true)
        expect(values.slice(keysHeader)).toEqual(['-- keys --', '| a,b'])
        expect(values.slice(0, keysHeader)).toEqual(['| x', '| code:', '| -- keys --', '| keys: a'])
    })

    test('a new entry says so, and a cold target says its entries are checked later', () => {
        const { summary } = renderApproval(plan({
            tool: 'risu-set-module-regex-script', target: { kind: 'module', name: 'M', id: 'm1' }, cold: true,
            args: { id: 'm1', name: 'r', in: 'a', out: 'b', type: 'editdisplay', ableFlag: true, create: true },
            entry: { kind: 'new', name: 'r' },
        }))
        expect(lines(summary).slice(0, 10)).toEqual([
            'name: 1 chars, new entry',
            'in: 1 chars, 1 lines, new entry',
            'out: 1 chars, 1 lines, new entry',
            'type: 11 chars, 1 lines, new entry',
            'ableFlag: true',
            'entries are checked when the call runs',
            'total: 13 chars',
            'risu-set-module-regex-script',
            'new entry "r"',
            '-- in --',
        ])
    })

    test('a create on a cold target (no addressed entry yet) shows new entry, not overwrite, and names the entry size', () => {
        const character = renderApproval(plan({
            tool: 'risu-set-character-lorebook', cold: true,
            args: { id: 'c1', name: 'fresh', content: 'abc', create: true },
        })).summary
        expect(lines(character).slice(0, 3)).toEqual(['name: 5 chars, new entry', 'content: 3 chars, 1 lines, new entry', 'entries are checked when the call runs'])
        expect(character).not.toContain('overwrite')
        const stub = renderApproval(plan({
            tool: 'risu-set-module-regex-script', target: { kind: 'module', name: 'M', id: 'm1' }, cold: true,
            args: { id: 'm1', name: 'r', in: 'a', create: true },
        })).summary
        expect(stub).toContain('in: 1 chars, 1 lines, new entry')
        expect(stub).not.toContain('overwrite')
    })

    test('an update of an existing entry has no name line and says overwrite', () => {
        const { summary } = renderApproval(plan({
            tool: 'risu-set-character-lorebook', args: { id: 'c1', name: 'e', content: 'abc' },
            entry: { kind: 'existing', index: 0, name: 'e' },
        }))
        expect(summary).not.toMatch(/^name:/m)
        expect(summary).toContain('content: 3 chars, 1 lines, overwrite')
    })

    test('a delete shows what goes away and the stored fields in full', () => {
        const { summary } = renderApproval(plan({
            tool: 'risu-delete-character-lorebook', args: { id: 'c1', name: 'e' },
            entry: { kind: 'existing', index: 3, name: 'e', removedNote: 'content 4 chars, keys 1', removed: [{ field: 'content', value: 'a\nb' }, { field: 'keys', value: 'k' }] },
        }))
        expect(lines(summary)).toEqual([
            'deletes: lorebook entry at index 3 (content 4 chars, keys 1)',
            'total: 0 chars', 'risu-delete-character-lorebook', 'entry "e" at index 3',
            '-- content --', '| a', '| b', '-- keys --', '| k',
        ])
    })

    test('lowLevelAccess lines: set-lua on, off, unknown; module enabling on and unknown, none otherwise', () => {
        const lua = (state: ApprovalPlan['lowLevelAccess']) => lines(renderApproval(plan({ tool: 'risu-set-character-lua-script', args: { id: 'c1', code: '' }, lowLevelAccess: state })).summary)
        expect(lua('on')[1]).toBe('lowLevelAccess: on (this Lua can make LLM and network requests)')
        expect(lua('off')[1]).toBe('lowLevelAccess: off')
        expect(lua('unknown')[1]).toBe('lowLevelAccess: unknown (not loaded; not checked)')
        expect(lua('unknown').join('\n')).not.toMatch(/checked when the call runs/)
        expect(lua(null).some((l) => l.startsWith('lowLevelAccess'))).toBe(false)
        const mod = (state: ApprovalPlan['lowLevelAccess'], enabled: boolean) => renderApproval(plan({
            tool: 'risu-set-module-info', target: { kind: 'module', name: 'M', id: 'm1' }, args: { id: 'm1', data: { enabled } }, lowLevelAccess: state,
        })).summary
        expect(mod('on', true)).toContain("lowLevelAccess: on (enabling runs this module's Lua with LLM and network access)")
        expect(mod('unknown', true)).toContain('lowLevelAccess: unknown (not loaded; not checked)')
        expect(mod('on', false)).not.toContain('lowLevelAccess')
        expect(mod('off', true)).not.toContain('lowLevelAccess')
    })

    test('invisible code points in a value are revealed and the lines stay framed', () => {
        const { summary } = renderApproval(plan({ tool: 'risu-set-character-lua-script', args: { id: 'c1', code: 'a‮​͏ㅤ\nb' } }))
        expect(summary).toContain('| a\\u202e\\u200b\\u034f\\u3164')
        expect(summary).not.toMatch(/[‮​͏ㅤ]/)
    })
})

describe('renderApproval: the manifest fits the dialog preview', () => {
    const big = (n: number) => 'x\n'.repeat(Math.floor(n / 2))

    test('set-character-info with all six fields at maximum size keeps every line in the first 400 code points', () => {
        const { summary } = renderApproval(plan({
            tool: 'risu-set-character-info',
            args: {
                id: 'c1',
                data: {
                    name: big(2_000_000), description: big(2_000_000), greeting: big(2_000_000), replaceGlobalNote: big(2_000_000),
                    backgroundEmbedding: big(2_000_000), alternateGreetings: new Array<string>(10_000).fill('g'.repeat(200)),
                },
            },
        }))
        const head = Array.from(summary).slice(0, 400).join('')
        for (const field of ['name:', 'description:', 'greeting:', 'replaceGlobalNote:', 'backgroundEmbedding:', 'alternateGreetings:', 'total:', 'risu-set-character-info']) {
            expect(head).toContain(field)
        }
        expect(head).toContain('rename')
    })

    test('set-module-info with five fields and the enabling line keeps every line in the first 400 code points', () => {
        const { summary } = renderApproval(plan({
            tool: 'risu-set-module-info', target: { kind: 'module', name: 'M', id: 'm1' }, lowLevelAccess: 'on',
            args: { id: 'm1', data: { name: big(2_000_000), description: big(2_000_000), backgroundEmbedding: big(2_000_000), customModuleToggle: big(2_000_000), enabled: true } },
        }))
        const head = Array.from(summary).slice(0, 400).join('')
        for (const field of ['name:', 'description:', 'backgroundEmbedding:', 'customModuleToggle:', 'enabled: true', 'lowLevelAccess: on', 'total:']) {
            expect(head).toContain(field)
        }
    })

    test('a lorebook set with every content field at 100 KB shows every field in the first 400 code points', () => {
        const { summary } = renderApproval(plan({
            tool: 'risu-set-character-regex-scripts',
            args: { id: 'c1', name: 'n', newName: 'x'.repeat(100_000), in: 'a'.repeat(100_000), out: 'b'.repeat(100_000), type: 'editdisplay', flag: 'g'.repeat(100_000), ableFlag: true },
            entry: { kind: 'existing', index: 0, name: 'n' },
        }))
        const head = Array.from(summary).slice(0, 400).join('')
        for (const field of ['newName:', 'in:', 'out:', 'type:', 'flag:', 'ableFlag:']) {
            expect(head).toContain(field)
        }
    })

    test('the value is never clipped', () => {
        const sentinel = `${'a'.repeat(4990)}SENTINEL`
        const { summary } = renderApproval(plan({ tool: 'risu-set-character-lua-script', args: { id: 'c1', code: sentinel } }))
        expect(summary).toContain(sentinel)
    })
})
