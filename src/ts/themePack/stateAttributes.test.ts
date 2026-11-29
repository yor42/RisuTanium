// @vitest-environment node
// The closed list of state attributes a pack may select (#654 V-4). STATE_ATTRIBUTES is recomputed from the markup of every
// non-test component under src/lib: a listed attribute rendered on an unlisted part, a listed part that lost its attribute, a value that
// is not "true" or absent, a listed attribute on a critical element, an attribute set from TypeScript or script, and a THEMING.md table that
// disagrees with the constant all fail here. The attributes `data-on` and `data-open` are reserved and not listed.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'svelte/compiler'
import { describe, expect, it } from 'vitest'
import { CRITICAL_PARTS } from './engine'
import { readFromDisk, svelteFilesUnder } from './fixtures/criticalClosure'
import { HOME_REGISTRY } from './registries/home'
import { POPUPS_REGISTRY } from './registries/popups'
import { SETTINGS_REGISTRY } from './registries/settings'
import { CRITICAL5B } from './registries/settings5b'
import { STUDIO_REGISTRY } from './registries/studio'
import { STATE_ATTRIBUTE_NAMES, STATE_ATTRIBUTES } from './stateAttributes'

const root = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const src = path.join(root, 'src')
const rel = (file: string): string => path.relative(root, file).split(path.sep).join('/')
const TEST_COMPONENT = /\.test\.|Harness|Stub|testHost|\/tests\//
const CONSTANT_FILE = path.join(src, 'ts/themePack/stateAttributes.ts')

interface AstNode { readonly type?: string; readonly [key: string]: unknown }
const object = (value: unknown): AstNode | null => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as AstNode : null)
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

/** Every node of a tree, parents before children; `metadata` and `parent` links are not followed. */
function visit(value: unknown, on: (node: AstNode) => void): void {
    if (Array.isArray(value)) { for (const item of value) visit(item, on); return }
    const node = object(value)
    if (node === null) return
    on(node)
    for (const [key, child] of Object.entries(node)) if (key !== 'metadata' && key !== 'parent') visit(child, on)
}

const ELEMENT_TYPES = new Set(['RegularElement', 'Component', 'SvelteElement', 'SvelteComponent', 'SvelteSelf', 'SvelteFragment'])
const NAMES: readonly string[] = STATE_ATTRIBUTE_NAMES

/** The names of the critical parts: chat's list and every registry's critical list (a pack selector may never name them). */
const CRITICAL_UNION = new Set<string>([
    ...CRITICAL_PARTS,
    ...HOME_REGISTRY.critical,
    ...SETTINGS_REGISTRY.critical,
    ...CRITICAL5B,
    ...STUDIO_REGISTRY.critical,
    ...(POPUPS_REGISTRY.critical ?? []),
])

interface Site { file: string; part: string | null; attribute: string; valueOk: boolean; critical: boolean; spread: boolean }

/** The static string of an attribute's value: plain text, a string literal or a template without expressions; null otherwise. */
function staticValue(value: unknown): string | null {
    const parts = list(value)
    if (parts.length === 1 && object(parts[0])?.type === 'Text' && typeof object(parts[0])?.data === 'string') return object(parts[0])?.data as string
    const tag = object(value)
    const expression = object(tag?.expression)
    if (tag?.type === 'ExpressionTag' && expression?.type === 'Literal' && typeof expression.value === 'string') return expression.value
    return null
}

/** True when the value is exactly `{cond ? 'true' : undefined}`. */
function isTrueOrAbsent(value: unknown): boolean {
    const single = list(value).length === 1 ? object(list(value)[0]) : object(value)
    if (single?.type !== 'ExpressionTag') return false
    const expression = object(single.expression)
    if (expression?.type !== 'ConditionalExpression') return false
    const consequent = object(expression.consequent)
    const alternate = object(expression.alternate)
    return consequent?.type === 'Literal' && consequent.value === 'true' && alternate?.type === 'Identifier' && alternate.name === 'undefined'
}

const components = svelteFilesUnder(path.join(src, 'lib')).filter((file) => !TEST_COMPONENT.test(rel(file)))

function collect(files: readonly string[]): { sites: Site[]; problems: string[] } {
    const sites: Site[] = []
    const problems: string[] = []
    for (const file of files) {
        const text = readFromDisk(file)
        if (text === null) { problems.push(`${rel(file)}: cannot be read`); continue }
        let ast: AstNode | null
        try {
            ast = object(parse(text, { modern: true }))
        } catch {
            problems.push(`${rel(file)}: cannot be parsed`)
            continue
        }
        visit(ast?.fragment, (node) => {
            if (typeof node.type !== 'string' || !ELEMENT_TYPES.has(node.type)) return
            const attributes = list(node.attributes).map(object)
            const named = attributes.filter((item) => item?.type === 'Attribute' && typeof item.name === 'string')
            const stateAttrs = named.filter((item) => NAMES.includes(item?.name as string))
            if (stateAttrs.length === 0) return
            const partAttr = named.find((item) => item?.name === 'data-part')
            const part = partAttr === undefined ? null : staticValue(partAttr?.value)
            const critical = named.some((item) => item?.name === 'data-part-critical') || (part !== null && CRITICAL_UNION.has(part))
            const spread = attributes.some((item) => item?.type === 'SpreadAttribute')
            for (const attr of stateAttrs) sites.push({ file: rel(file), part, attribute: attr?.name as string, valueOk: isTrueOrAbsent(attr?.value), critical, spread })
        })
    }
    return { sites, problems }
}

const found = collect(components)
const key = (part: string | null, attribute: string): string => `${part}|${attribute}`
const listed = STATE_ATTRIBUTES.map((site) => key(site.part, site.attribute))

describe('state attributes: the list is recomputed from the markup', () => {
    it('reads every non-test component of src/lib', () => {
        expect(components.length).toBeGreaterThan(200)
        expect(found.problems).toEqual([])
    })

    it('(a) the markup sites equal STATE_ATTRIBUTES, with no duplicate and no site without a static part', () => {
        expect(found.sites.filter((site) => site.part === null).map((site) => `${site.file}: ${site.attribute}`)).toEqual([])
        const recomputed = found.sites.map((site) => key(site.part, site.attribute))
        expect(new Set(recomputed).size, `duplicate sites in ${recomputed.join(', ')}`).toBe(recomputed.length)
        expect(new Set(listed).size).toBe(listed.length)
        expect([...recomputed].sort()).toEqual([...listed].sort())
    })

    it('(a) no listed part spreads attributes next to a state attribute', () => {
        expect(found.sites.filter((site) => site.spread).map((site) => `${site.file}: ${site.part}`)).toEqual([])
    })

    it('(b) every site renders "true" or nothing: a conditional of the string true and undefined, never empty and never "false"', () => {
        expect(found.sites.filter((site) => !site.valueOk).map((site) => `${site.file}: ${site.part} ${site.attribute}`)).toEqual([])
    })

    it('(c) no site is a data-part-critical element or a critical part, and no listed pair names one', () => {
        expect(found.sites.filter((site) => site.critical).map((site) => `${site.file}: ${site.part}`)).toEqual([])
        expect(STATE_ATTRIBUTES.filter((site) => CRITICAL_UNION.has(site.part)).map((site) => site.part)).toEqual([])
        expect(CRITICAL_UNION.has('settings-index-display')).toBe(true)
        expect(CRITICAL_UNION.has('home-drawer-settings')).toBe(true)
    })

    it('the constant holds only the two reserved-free names', () => {
        expect([...STATE_ATTRIBUTE_NAMES]).toEqual(['data-current', 'data-selected'])
        expect(STATE_ATTRIBUTES.every((site) => NAMES.includes(site.attribute))).toBe(true)
    })
})

function tsFilesUnder(dir: string, into: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) tsFilesUnder(full, into)
        else if (/\.ts$/.test(name) && !/\.test\.|test-helpers|\.d\.ts$/.test(name)) into.push(full)
    }
    return into
}

/** The script text of a component: its instance and module `<script>` blocks, not its markup. */
const scriptText = (text: string): string => [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n')

describe('state attributes: no TypeScript or script sets a listed attribute', () => {
    const NAME = '(?:current|selected)'
    const forbidden: [string, RegExp][] = [
        ['a quoted attribute name', /['"`]data-(?:current|selected)['"`]/],
        ['dataset.<name>', new RegExp(`dataset\\s*\\.\\s*${NAME}\\b`)],
        ['dataset[<name>]', new RegExp(`dataset\\s*\\[\\s*['"\`]${NAME}['"\`]\\s*\\]`)],
        ['(set|toggle|remove)Attribute of a listed name', /(?:set|toggle|remove)Attribute\s*\(\s*['"`]data-(?:current|selected)/],
    ]
    const sources: [string, string][] = [
        ...tsFilesUnder(src).filter((file) => file !== CONSTANT_FILE).map((file): [string, string] => [rel(file), readFileSync(file, 'utf8')]),
        ...components.map((file): [string, string] => [rel(file), scriptText(readFileSync(file, 'utf8'))]),
    ]

    it('scans a real tree', () => { expect(sources.length).toBeGreaterThan(500) })

    for (const [label, pattern] of forbidden) {
        it(`(d) no source holds ${label}`, () => {
            expect(sources.filter(([, text]) => pattern.test(text)).map(([file]) => file)).toEqual([])
        })
    }

    it('(d) the patterns catch the forms they name', () => {
        expect(forbidden[0][1].test(`el.toggleAttribute('data-selected', on)`)).toBe(true)
        expect(forbidden[1][1].test('el.dataset.current = "true"')).toBe(true)
        expect(forbidden[2][1].test(`el.dataset['selected'] = "true"`)).toBe(true)
        expect(forbidden[2][1].test('el.dataset["current"] = "true"')).toBe(true)
        expect(forbidden[3][1].test(`el.setAttribute("data-current", "true")`)).toBe(true)
        expect(forbidden[1][1].test('el.dataset.currentIndex = "1"')).toBe(false)
    })
})

describe('state attributes: THEMING.md lists the same pairs', () => {
    const doc = readFileSync(path.join(root, 'docs/design/THEMING.md'), 'utf8').replace(/\r\n/g, '\n')
    const start = doc.indexOf('\n## State attributes a pack may select\n')
    const block = start < 0 ? '' : doc.slice(start + 1).split(/\n## /)[0]
    const rows = block.split('\n').flatMap((line) => {
        const m = /^\|\s*`([a-z0-9-]+)`\s*\|\s*`(data-[a-z]+)`\s*\|/.exec(line)
        return m === null ? [] : [key(m[1], m[2])]
    })

    it('(e) has one self-contained block', () => {
        expect(start, 'the block "## State attributes a pack may select" is missing').toBeGreaterThan(0)
        expect(doc.split('\n## State attributes a pack may select\n')).toHaveLength(2)
    })

    it('(e) the table rows equal the constant, with no duplicate', () => {
        expect(new Set(rows).size).toBe(rows.length)
        expect([...rows].sort()).toEqual([...listed].sort())
    })

    it('(e) states the value rule, the stable-surface rule and the reserved names', () => {
        expect(block).toContain('absent when the state does not hold and `"true"` when it holds, never empty and never `"false"`')
        expect(block).toContain('Only the listed part and attribute pairs are a stable surface; every other `data-*` the validator accepts is internal and may change or disappear.')
        expect(block).toContain('`data-on` and `data-open` are reserved')
    })
})
