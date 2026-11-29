// @vitest-environment node
// Area font tokens in the judge (MC-5300..5309). judgeAreaSheet runs the engine lint (the settable test) and the value rules
// first; Rule SCOPE judges only a sheet with no error so far, so a name the engine refuses is refused with the engine's reason.
// The SCOPE reasons are pinned by calling scopePass directly.
import { describe, expect, it } from 'vitest'
import { judgeAreaSheet, type JudgedArea } from './index'
import { scopePass } from './scope'
import { shapeOnlySheet, shapeTokenNames } from './shapeMode'

const OWN = new Set(['pack-x'])
const FACE = '@font-face{font-family:"pack-x";src:url(fonts/x.woff2)}'
const judged = (area: JudgedArea, css: string, context?: 'light') => judgeAreaSheet(area, css, OWN, area, context)
const whys = (area: JudgedArea, css: string): string[] => judged(area, css).result.errors.map((e) => e.why)
function accepted(area: JudgedArea, css: string, context?: 'light'): void {
    const { result } = judged(area, css, context)
    expect(result.errors.map((e) => e.why), `${area}: ${css}`).toEqual([])
    expect(result.ok).toBe(true)
}
function refused(area: JudgedArea, css: string, reason: RegExp): void {
    const { result } = judged(area, css)
    expect(result.ok, `${area}: ${css}`).toBe(false)
    expect(result.errors.some((e) => reason.test(e.why)), `${reason} against ${JSON.stringify(result.errors.map((e) => e.why))}`).toBe(true)
}

const NOT_SETTABLE = /is not a pack-settable token/
const POPUPS_WHY = /popups\.css sets no tokens but the nine --overlay-\* roles, and those only in :root rules.*\(MC-3007\)$/
const TOKEN_WHY = /is not a token this stylesheet may set.*\(MC-1586\)$/
const ON_HTML = /is set on html: a pack may set tokens only on :root/
const BANG = /"!" is not allowed in a token value/
const SYMBOL = /it is a symbol font.*\(MC-1550, MC-2542\)$/
const UNBUNDLED = /^font family "pack-zz" is not bundled with the pack/

describe('regression: each area token is settable in its own areas', () => {
    it.each([
        ['home', '--home-font'],
        ['studio', '--studio-font'],
        ['chat', '--chat-font'],
        ['home', '--chat-font'],
        ['settings', '--chat-font'],
        ['studio', '--chat-font'],
        ['popups', '--overlay-font'],
    ] as const)('%s accepts %s on :root with its own face', (area, name) => {
        accepted(area, `${FACE}:root{${name}:"pack-x", sans-serif}`)
    })

    it('popups accepts --overlay-font in the light job too (the light registry spreads POPUPS_REGISTRY)', () => {
        accepted('popups', `${FACE}:root{--overlay-font:"pack-x", sans-serif}`, 'light')
    })

    it('popups accepts --overlay-font as var(--font): the area tokens are not strict (MC-5306)', () => {
        accepted('popups', ':root{--overlay-font:var(--font)}')
    })
})

describe('guard (passes before and after): the names stay refused outside their areas, with the engine reason', () => {
    it.each([
        ['home', '--home-mono'],
        ['studio', '--studio-font-mono'],
        ['home', '--studio-font'],
        ['studio', '--home-font'],
        ['chat', '--overlay-font'],
        ['settings', '--overlay-font'],
        ['chat', '--studio-font'],
    ] as const)('%s refuses %s as not pack-settable', (area, name) => {
        refused(area, `:root{${name}:serif}`, NOT_SETTABLE)
    })

    it('popups refuses --overlay-font on html with value rule N1, as it does each overlay role', () => {
        refused('popups', 'html{--overlay-font:serif}', ON_HTML)
        refused('popups', 'html{--overlay-fg:#f0f0f0}', ON_HTML)
    })

    it('popups refuses --overlay-font with !important', () => {
        refused('popups', ':root{--overlay-font:serif !important}', BANG)
    })
})

describe('regression (the reason changes): popups refuses --chat-font with the popups no-token reason', () => {
    it('engine accepts the shared name, so Rule SCOPE gives the reason', () => {
        refused('popups', ':root{--chat-font:serif}', POPUPS_WHY)
    })
})

describe('area tokens are judged as non-strict font tokens (chat, studio and home regress on the base; settings passes before and after)', () => {
    const OWN_AREA = [['chat', '--chat-font'], ['home', '--home-font'], ['settings', '--settings-font'], ['studio', '--studio-font'], ['popups', '--overlay-font']] as const
    const WITH_FACE = OWN_AREA.filter(([area]) => area !== 'popups')

    it.each(WITH_FACE)('%s %s: a symbol font is a readability note, not an error', (area, name) => {
        const { result } = judged(area, `:root{${name}:wingdings}`)
        expect(result.errors.some((e) => SYMBOL.test(e.why))).toBe(false)
        expect((result.notes ?? []).some((n) => SYMBOL.test(n.why) && n.rule === 'readability'), JSON.stringify(result.notes)).toBe(true)
    })

    it.each(WITH_FACE)('%s %s: an unbundled family is a warning', (area, name) => {
        const sheet = judged(area, `:root{${name}:"pack-zz", serif}`)
        expect(sheet.result.errors).toEqual([])
        expect(sheet.warnings.some((w) => UNBUNDLED.test(w.why)), JSON.stringify(sheet.warnings)).toBe(true)
    })

    it.each(WITH_FACE)('%s %s: a --pack-* helper and var(--font) are accepted', (area, name) => {
        accepted(area, `:root{--pack-f:serif;${name}:var(--pack-f)}`)
        accepted(area, `:root{${name}:var(--font)}`)
    })

    it.each(OWN_AREA)('%s %s: non-ASCII, the user font token, empty and CSS-wide values are refused', (area, name) => {
        refused(area, `:root{${name}:"나눔"}`, /MC-1550/)
        refused(area, `:root{${name}:var(--risu-font-family)}`, /--risu-font-family/)
        for (const value of ['', ' ', 'initial', 'inherit', 'unset']) expect(judged(area, `:root{${name}:${value}}`).result.ok, `${name}:${value}`).toBe(false)
    })

    it('regression: an unset docs-only read is refused (MC-5220)', () => {
        refused('studio', ':root{--studio-font:var(--chat-font)}', /MC-5220/)
        refused('home', ':root{--home-font:var(--chat-font)}', /MC-5220/)
    })

    it('regression: popups --overlay-font takes a symbol font as a note, and its own face', () => {
        const { result } = judged('popups', ':root{--overlay-font:wingdings}')
        expect(result.ok).toBe(true)
        expect((result.notes ?? []).some((n) => SYMBOL.test(n.why) && n.rule === 'readability')).toBe(true)
        accepted('popups', `${FACE}:root{--overlay-font:"pack-x", serif}`)
    })
})

describe('Rule SCOPE alone', () => {
    const scope = (area: JudgedArea, css: string) => scopePass(area, css, []).map((e) => `${e.prop}|${e.why}`)

    it('regression: popups admits --overlay-font in a :root or html rule', () => {
        expect(scope('popups', ':root{--overlay-font:serif}')).toEqual([])
        expect(scope('popups', 'html{--overlay-font:serif}')).toEqual([])
    })

    it.each([
        '@media (min-width:1px){:root{--overlay-font:serif}}',
        '[data-part="toast"]{--overlay-font:serif}',
        ':root,[data-part="toast"]{--overlay-font:serif}',
    ])('guard (passes before and after): popups refuses --overlay-font outside a plain root rule: %s', (css) => {
        const found = scopePass('popups', css, [])
        expect(found.some((e) => e.prop === '--overlay-font' && POPUPS_WHY.test(e.why)), JSON.stringify(found)).toBe(true)
    })

    it.each([
        ['home', '--studio-font'],
        ['studio', '--home-font'],
        ['chat', '--overlay-font'],
    ] as const)('guard (passes before and after): %s gives the token reason for %s', (area, name) => {
        const found = scopePass(area, `:root{${name}:serif}`, [])
        expect(found.some((e) => e.prop === name && TOKEN_WHY.test(e.why)), JSON.stringify(found)).toBe(true)
    })
})

describe('regression: shape mode keeps the area font token and drops a colour', () => {
    it.each([
        ['home', '--home-font', '--nexus-text:#000'],
        ['settings', '--settings-font', '--nexus-text:#000'],
        ['studio', '--studio-font', '--nexus-text:#000'],
        ['popups', '--overlay-font', '--overlay-fg:#000'],
        ['chat', '--chat-font', '--nexus-text:#000'],
        ['home', '--chat-font', '--nexus-text:#000'],
        ['settings', '--chat-font', '--nexus-text:#000'],
        ['studio', '--chat-font', '--nexus-text:#000'],
    ] as const)('%s keeps %s', (area, name, colour) => {
        expect(shapeOnlySheet(`:root{${name}:"pack-x";${colour}}`, shapeTokenNames(area))).toBe(`:root{${name}:"pack-x";}`)
    })
})

// A reason that names the user font token: kept apart from the list above so a change of that wording names this row.
it('the user font token reason names MC-5118', () => {
    expect(whys('chat', ':root{--chat-font:var(--risu-font-family)}').some((why) => /MC-5118/.test(why))).toBe(true)
})
