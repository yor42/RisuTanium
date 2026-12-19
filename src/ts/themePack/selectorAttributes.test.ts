// @vitest-environment node
// The attribute names a pack selector may name (MC-5390): any other `data-*` name is refused in every area, wherever the selector
// stands. The check lives in structurePass (structure.ts), so it also reads rules the effects pass would later remove. The constant,
// the reason and the THEMING.md section agree.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { judgeAreaSheet, lintAreaPack, type JudgedArea } from './index'
import { PACK_SELECTOR_ATTRIBUTES } from './stateAttributes'

const AREAS: readonly JudgedArea[] = ['chat', 'studio', 'settings', 'home', 'popups', 'manager']
const PART: Record<JudgedArea, string> = {
    chat: 'chat-message-text',
    studio: 'studio-asset-row',
    settings: 'settings-section-heading',
    home: 'home-brand',
    popups: 'modal-title',
    manager: 'manager-title',
}
const P = (area: JudgedArea): string => `[data-part="${PART[area]}"]`
const MC5390 = /\(MC-5390\)/
const reasons = (area: JudgedArea, css: string): string[] => judgeAreaSheet(area, css).result.errors.map((e) => e.why)
const allowlist = (area: JudgedArea, css: string): string[] => reasons(area, css).filter((why) => MC5390.test(why))
const refusedFor = (area: JudgedArea, css: string, name: string): void => {
    const found = allowlist(area, css)
    expect(judgeAreaSheet(area, css).result.ok, `${area}: ${css}`).toBe(false)
    expect(found.some((why) => why.includes(`the attribute ${name} `)), `${area}: ${css} -> ${reasons(area, css).join(' | ')}`).toBe(true)
}

describe('selector attributes: an unlisted data-* name is refused (MC-5390)', () => {
    it('T1 an ancestor', () => {
        for (const area of ['chat', 'studio'] as const) refusedFor(area, `[data-kind="peer"] ${P(area)}{color:#ffffff}`, 'data-kind')
    })
    it('T2 the same compound, valued and valueless', () => {
        for (const area of AREAS) {
            refusedFor(area, `${P(area)}[data-state="open"]{color:#ffffff}`, 'data-state')
            refusedFor(area, `${P(area)}[data-streaming]{color:#ffffff}`, 'data-streaming')
        }
    })
    it('T3 several attributes in one compound report each unlisted name', () => {
        for (const area of ['chat', 'studio'] as const) {
            const css = `[data-role="user"] ${P(area)}[data-kind="x"][data-uid="u"]{color:#ffffff}`
            refusedFor(area, css, 'data-kind')
            refusedFor(area, css, 'data-uid')
            expect(allowlist(area, css)).toHaveLength(2)
        }
    })
    it('T4 a descendant', () => {
        for (const area of AREAS) refusedFor(area, `${P(area)} ${P(area)}[data-key="k"]{color:#ffffff}`, 'data-key')
    })
    it('T5 inside @media', () => {
        for (const area of ['chat', 'studio'] as const) refusedFor(area, `@media (max-width:600px){[data-chat-id="c"] ${P(area)}{color:#ffffff}}`, 'data-chat-id')
    })
    it('T6 before a pseudo-element', () => {
        for (const area of ['chat', 'studio'] as const) refusedFor(area, `[data-open] ${P(area)}::before{content:"";color:#ffffff}`, 'data-open')
        for (const area of AREAS) refusedFor(area, `${P(area)}[data-index="1"]::after{content:""}`, 'data-index')
    })
    it('T7 in a selector list', () => {
        for (const area of ['chat', 'studio'] as const) refusedFor(area, `${P(area)}, [data-kind="x"] ${P(area)}{color:#ffffff}`, 'data-kind')
    })
    it('T8 in an empty rule', () => {
        for (const area of ['chat', 'studio'] as const) refusedFor(area, `[data-kind="x"] ${P(area)}{}`, 'data-kind')
        for (const area of ['settings', 'home', 'popups'] as const) refusedFor(area, `${P(area)}[data-kind="x"]{}`, 'data-kind')
    })
    it('T9 in a rule only the effects pass would take (the check runs before it)', () => {
        for (const area of ['chat', 'studio'] as const) refusedFor(area, `[data-kind="x"] ${P(area)}{transition:color 200ms}`, 'data-kind')
    })
    it('T10 a longer name that starts with a listed one', () => {
        for (const area of ['chat', 'studio'] as const) refusedFor(area, `[data-part-name="x"] ${P(area)}{color:#ffffff}`, 'data-part-name')
    })
    it('T11 before a state pseudo-class', () => {
        for (const area of ['chat', 'studio'] as const) refusedFor(area, `[data-on]:hover ${P(area)}{color:#ffffff}`, 'data-on')
    })
    it('T12 an upper-case name gets the case reason and the allowlist reason', () => {
        for (const area of ['chat', 'studio'] as const) {
            refusedFor(area, `[DATA-KIND="peer"] ${P(area)}{color:#ffffff}`, 'data-kind')
            refusedFor(area, `[data-Kind="peer"] ${P(area)}{color:#ffffff}`, 'data-kind')
            expect(reasons(area, `[DATA-KIND="peer"] ${P(area)}{color:#ffffff}`).some((why) => /lower case/.test(why))).toBe(true)
            const listed = reasons(area, `${P(area)}[DATA-PART]{color:#ffffff}`)
            expect(listed.some((why) => MC5390.test(why))).toBe(false)
            expect(listed.some((why) => /lower case/.test(why))).toBe(true)
        }
    })
    it('T13 odd forms stay refused and also name the unlisted attribute', () => {
        for (const area of ['chat', 'studio'] as const) {
            for (const selector of ['[ data-kind ]', '[data-kind="peer" i]', '[data-kind~="peer"]']) {
                const css = `${selector} ${P(area)}{color:#ffffff}`
                expect(judgeAreaSheet(area, css).result.ok, css).toBe(false)
                refusedFor(area, css, 'data-kind')
            }
        }
    })
})

describe('selector attributes: what stays accepted', () => {
    const rule = (area: JudgedArea, name: string): string => {
        const value = name === 'data-role' ? '="user"' : name === 'data-input' ? '="touch"' : name === 'data-layout' ? '="phone"' : '="true"'
        if (name === 'data-part') return `${P(area)}{color:#ffffff}`
        if (name === 'data-input' || name === 'data-layout') return `html[${name}${value}] ${P(area)}{color:#ffffff}`
        return `${P(area)}[${name}]{color:#ffffff}\n${P(area)}[${name}${value}]{color:#ffffff}`
    }
    for (const name of PACK_SELECTOR_ATTRIBUTES) {
        it(`T14 ${name} carries no allowlist reason, valueless and valued`, () => {
            for (const area of AREAS) {
                const css = rule(area, name)
                expect(allowlist(area, css), `${area}: ${css}`).toEqual([])
            }
        })
    }
    it('T14 a listed root attribute may carry a token', () => {
        for (const area of ['chat', 'studio'] as const) expect(allowlist(area, 'html[data-layout="phone"]{--nexus-accent:#ff0000}')).toEqual([])
    })
    it('T15 the reason lists the constant, in order', () => {
        const [why] = allowlist('chat', `[data-kind="x"] ${P('chat')}{color:#ffffff}`)
        expect(why).toBe(`the attribute data-kind is not one a pack selector may name: a selector may name only ${PACK_SELECTOR_ATTRIBUTES.join(', ')} (MC-5390)`)
    })
    it('T16 data-part-critical and data-own-scheme keep one reason of their own', () => {
        for (const name of ['data-part-critical', 'data-own-scheme']) {
            const found = reasons('chat', `[${name}] ${P('chat')}{color:#ffffff}`)
            expect(found.filter((why) => why.includes(name))).toHaveLength(1)
            expect(found.some((why) => MC5390.test(why))).toBe(false)
        }
    })
    it('T16b only the exact names are exempt', () => {
        refusedFor('chat', `[data-part-critical-x] ${P('chat')}{color:#ffffff}`, 'data-part-critical-x')
    })
    it('T17 a name that is not data-* is left to the grammar', () => {
        const css = `[aria-label="x"] ${P('chat')}{color:#ffffff}`
        expect(lintAreaPack('chat', css).ok).toBe(false)
        expect(allowlist('chat', css)).toEqual([])
    })
    it('T18 a string is not a name', () => {
        expect(allowlist('chat', `${P('chat')}[data-role="data-kind"]{color:#ffffff}`)).toEqual([])
    })
    it('T18b a bracket inside a string does not start a name', () => {
        expect(allowlist('chat', `${P('chat')}[data-role="[data-kind"]{color:#ffffff}`)).toEqual([])
    })
})

describe('selector attributes: THEMING.md lists the same names', () => {
    const doc = readFileSync(path.resolve(fileURLToPath(new URL('../../../', import.meta.url)), 'docs/design/THEMING.md'), 'utf8').replace(/\r\n/g, '\n')
    const heading = '\n## Attribute names a pack may select\n'
    const start = doc.indexOf(heading)
    const block = start < 0 ? '' : doc.slice(start + 1).split(/\n## /)[0]
    const bullets = block.split('\n').flatMap((line) => {
        const m = /^- `(data-[a-z-]+)`(.*)$/.exec(line)
        return m === null ? [] : [{ name: m[1], rest: m[2] }]
    })

    it('T19 has one block whose bullets equal the constant, with the two reserved names marked', () => {
        expect(start, 'the block "## Attribute names a pack may select" is missing').toBeGreaterThan(0)
        expect(doc.split(heading)).toHaveLength(2)
        const names = bullets.map((b) => b.name)
        expect(new Set(names).size).toBe(names.length)
        expect([...names].sort()).toEqual([...PACK_SELECTOR_ATTRIBUTES].sort())
        for (const b of bullets) expect(/reserved/.test(b.rest), b.name).toBe(b.name === 'data-fail' || b.name === 'data-future')
    })
})
