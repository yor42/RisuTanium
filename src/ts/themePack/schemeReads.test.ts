// @vitest-environment node
// What a pack value may read (MC-5118, MC-5220, MC-5222) and what the plain judgement resolves an unset name to
// (DARK_BASE_TOKENS). A pack value that reads a name the app sets from the user's scheme or settings, or one only the
// reference token files define, is judged at a value the screen never paints; a pinned or aliased name the pack leaves
// unset must be judged at the value the dark pack base paints. Every row goes through the real validator.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { allowedTokenNames, isUserSettingReadName, reservedNameReason } from './appThemeNames'
import { lightProofText, COLOUR_AREA_SPECS } from './colourAreas'
import { DARK_BASE_TOKENS } from './darkBase'
import { judgeAreaSheet, judgePackSheets, type JudgedArea } from './index'
import { intakePackBytes, type PackJudge } from './intake'
import { manifestText, zipPack } from './fixtures/packBuilder'
import type { LintError } from './engine'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const realJudge: PackJudge = async (sheets) => judgePackSheets(sheets)

interface Verdict { ok: boolean, errors: readonly LintError[], notes: readonly LintError[], reasons: string }
function judge(area: JudgedArea, css: string): Verdict {
    const { result } = judgeAreaSheet(area, css, undefined, area)
    const notes = result.notes ?? []
    return { ok: result.ok, errors: result.errors, notes, reasons: result.errors.map((e) => `${e.prop}: ${e.why}`).join('\n') }
}
const canonicalOf = (area: 'home' | 'studio' | 'settings', css: string): string => judgeAreaSheet(area, css, undefined, area).canonical
function lightJudge(area: 'home' | 'studio' | 'settings', css: string): Verdict {
    const text = lightProofText(COLOUR_AREA_SPECS[area].lightProofDeclarations!, canonicalOf(area, css))
    return judge(area, text)
}
const SCHEME_REASON = /colour scheme or display settings/
const ONLY_DOCS_REASON = /only the reference token files define|defined only by the reference token files/

const READY = ['home', 'settings', 'studio'] as const
const SELECTED = { home: '--home-selected', settings: '--settings-selected', studio: '--studio-selected' } as const
const PART = { home: 'home-greeting', settings: 'settings-section-heading', studio: 'studio-asset-row' } as const

describe('R: a pack value may not read a name the user sets (MC-5118)', () => {
    for (const area of READY) {
        it(`R1-R3 ${area}: a token reading --risu-theme-selected is refused, naming the name and the reason`, () => {
            const v = judge(area, `:root{${SELECTED[area]}:var(--risu-theme-selected)}`)
            expect(v.ok).toBe(false)
            expect(v.reasons).toMatch(/var\(--risu-theme-selected\)/)
            expect(v.reasons).toMatch(SCHEME_REASON)
        })
        it(`R4 ${area}: the same read inside color-mix is refused`, () => {
            const v = judge(area, `:root{${SELECTED[area]}:color-mix(in srgb, var(--risu-theme-selected) 50%, #000000)}`)
            expect(v.ok).toBe(false)
            expect(v.reasons).toMatch(SCHEME_REASON)
        })
        it(`R5 ${area}: a helper that reads it is refused at the helper, read or not`, () => {
            const unread = judge(area, ':root{--pack-x:var(--risu-theme-selected)}')
            expect(unread.ok).toBe(false)
            expect(unread.errors.some((e) => e.prop === '--pack-x' && SCHEME_REASON.test(e.why))).toBe(true)
            const read = judge(area, `:root{--pack-x:var(--risu-theme-selected);${SELECTED[area]}:var(--pack-x)}`)
            expect(read.ok).toBe(false)
            expect(read.errors.some((e) => e.prop === '--pack-x' && SCHEME_REASON.test(e.why))).toBe(true)
        })
        it(`R6 ${area}: a part rule reading it is refused`, () => {
            const v = judge(area, `[data-part="${PART[area]}"]{color:var(--risu-theme-textcolor)}`)
            expect(v.ok).toBe(false)
            expect(v.reasons).toMatch(/var\(--risu-theme-textcolor\) is set by the app/)
        })
        it(`R7 ${area}: a gradient helper reading it is refused`, () => {
            const v = judge(area, ':root{--pack-g:linear-gradient(var(--risu-theme-selected), #000000)}')
            expect(v.ok).toBe(false)
            expect(v.reasons).toMatch(SCHEME_REASON)
        })
    }
    it('R1b: the scheme reason is reported beside an unrelated refusal in the same sheet', () => {
        const v = judge('home', ':root{--home-unknown-zz:1px;--home-selected:var(--risu-theme-selected)}')
        expect(v.ok).toBe(false)
        expect(v.reasons).toMatch(/not a pack-settable token/)
        expect(v.reasons).toMatch(SCHEME_REASON)
    })
    it('R8: a chat part reading it inside color-mix is refused', () => {
        const v = judge('chat', '[data-part="chat-message-avatar"]{background-color:color-mix(in srgb, var(--risu-theme-selected) 50%, #000000)}')
        expect(v.ok).toBe(false)
        expect(v.reasons).toMatch(SCHEME_REASON)
    })
    it('R9: the display-setting names are refused as well', () => {
        for (const area of ['chat', 'studio'] as const) {
            const v = judge(area, ':root{--dur-base-nominal:var(--risu-animation-speed)}')
            expect(v.ok, area).toBe(false)
            expect(v.reasons, area).toMatch(/var\(--risu-animation-speed\)/)
        }
        for (const name of ['--risu-animation-speed', '--chat-motion', '--risu-height-size', '--sidebar-size', '--fontcolorstandard', '--risu-font-family']) {
            const v = judge('settings', `:root{--pack-a:var(${name})}`)
            expect(v.ok, name).toBe(false)
            expect(v.reasons, name).toMatch(SCHEME_REASON)
        }
    })
    it('R10: the current-item roles may not read the scheme', () => {
        const home = judge('home', ':root{--home-drawer-current:var(--risu-theme-selected)}')
        expect(home.ok).toBe(false)
        expect(home.reasons).toMatch(SCHEME_REASON)
        const studio = judge('studio', ':root{--studio-row-current:var(--risu-theme-selected)}')
        expect(studio.ok).toBe(false)
        expect(studio.reasons).toMatch(SCHEME_REASON)
    })
    it('R11: a --risu-theme-role-* read inside a colour function on an unjudged slot is refused', () => {
        for (const [area, part] of [['chat', 'chat-message-avatar'], ['home', 'home-greeting']] as const) {
            const v = judge(area, `[data-part="${part}"]{background-color:color-mix(in srgb, var(--risu-theme-role-accent) 50%, #000000)}`)
            expect(v.ok, area).toBe(false)
            expect(v.reasons, area).toMatch(/var\(--risu-theme-role-accent\)/)
        }
    })
    it('R12: an archive whose home.css reads the scheme is refused at intake, naming home.css', async () => {
        const bytes = zipPack({
            'manifest.json': manifestText(),
            'chat.css': '[data-part="chat-message-avatar"]{opacity:1}',
            'home.css': ':root{--home-selected:var(--risu-theme-selected)}',
        })
        const result = await intakePackBytes(bytes, realJudge)
        expect(result.ok).toBe(false)
        if (result.ok === true) return
        const refusal = result.refusals.find((r) => r.code === 'sheetRefused')
        expect(refusal).toBeDefined()
        if (refusal?.code !== 'sheetRefused') return
        expect(refusal.sheet).toBe('home.css')
        expect(refusal.errors.map((e) => e.why).join('\n')).toMatch(SCHEME_REASON)
    })
})

describe('G: reads that stay accepted', () => {
    it('G4: pinned shared names and --pack-* helpers are still readable', () => {
        expect(judge('home', ':root{--home-fg:var(--nexus-text)}').ok).toBe(true)
        expect(judge('home', ':root{--pack-c:#ff0000;--home-fg:var(--pack-c)}').ok).toBe(true)
        expect(judge('chat', '[data-part="chat-message-avatar"]{background-color:var(--color-surface-sheet)}').ok).toBe(true)
    })
    it('G5: the reference lint accepts a scheme read, so the refusal is an app-only value rule', async () => {
        const lib = await import(/* @vite-ignore */ pathToFileURL(path.join(ROOT, 'docs/design/theme/checks/lib.mjs')).href) as { LINT: Record<'home', (css: string, name: string) => { ok: boolean }> }
        const css = ':root{--home-selected:var(--risu-theme-selected)}'
        expect(lib.LINT.home(css, 'x').ok).toBe(true)
        expect(judge('home', css).ok).toBe(false)
    })
    it('G6: every name the app writes inline on the root from user settings satisfies the predicate', () => {
        const sources = ['src/ts/gui/colorschemeCore.ts', 'src/ts/gui/animation.ts', 'src/ts/bootstrap.ts', 'src/ts/gui/guisize.ts']
        const names = new Set<string>()
        for (const file of sources) {
            const text = fs.readFileSync(path.join(ROOT, file), 'utf8')
            for (const m of text.matchAll(/setProperty\(\s*["'](--[\w-]+)["']/g)) names.add(m[1].toLowerCase())
        }
        expect(names.size).toBeGreaterThan(30)
        expect([...names].filter((n) => !isUserSettingReadName(n))).toEqual([])
    })
    it('G7: a keyframes or effect declaration still refuses var()', () => {
        const v = judge('home', '@keyframes pack-home-x{from{filter:drop-shadow(0 0 4px var(--risu-theme-selected))}to{filter:none}}')
        expect(v.ok).toBe(false)
    })
    it('G7b: an effect declaration on a safe part still refuses var()', () => {
        const v = judge('home', '[data-part="home-greeting"]{transition:color var(--nexus-dur-fast)}')
        expect(v.ok).toBe(false)
    })
    it('G8: setting a --risu-theme-* name keeps the reserved-name reason', () => {
        expect(reservedNameReason('--risu-theme-selected')).toMatch(/written by the colour scheme/)
        expect(allowedTokenNames('home').has('--risu-theme-selected')).toBe(false)
        expect(judge('home', ':root{--risu-theme-selected:#ff0000}').ok).toBe(false)
    })
})

describe('M: an unset name is judged at the value the dark pack base paints', () => {
    const notesOf = (v: Verdict, prop: string): string[] => v.notes.filter((n) => n.prop === prop).map((n) => n.why)
    it('M1: a lifted secondary role on a white current fill is judged at the pin (home)', () => {
        const v = judge('home', ':root{--home-drawer-current:#ffffff;--home-on-drawer-current:var(--home-fg-2)}')
        expect(notesOf(v, '--home-on-drawer-current').join('\n')).toMatch(/1\.8\d:1/)
    })
    it('M2: the same in studio', () => {
        const v = judge('studio', ':root{--studio-row-current:#ffffff;--studio-on-row-current:var(--studio-fg-2)}')
        expect(notesOf(v, '--studio-on-row-current').join('\n')).toMatch(/1\.8\d:1/)
    })
    it('M3: the same in settings', () => {
        const v = judge('settings', ':root{--settings-selected:#ffffff;--settings-hover:#ffffff;--settings-focus:#ffffff;--settings-on-selected:var(--settings-text-2)}')
        expect(notesOf(v, '--settings-on-selected').join('\n')).toMatch(/1\.8\d:1/)
    })
    const FILL4 = '--home-canvas:#404040;--home-surface:#404040;--home-surface-raised:#404040;--home-selected:#404040'
    it('M4: a pinned shared name read by a Home text role is judged at its painted value', () => {
        const v = judge('home', `:root{${FILL4};--home-fg:var(--nexus-text-muted)}`)
        const found = notesOf(v, '--home-fg').filter((w) => /4\.41:1/.test(w))
        expect(found).toHaveLength(4)
    })
    it('M5: a Home alias is judged at the value it paints', () => {
        const v = judge('home', `:root{${FILL4};--home-fg:var(--home-ink-3)}`)
        expect(notesOf(v, '--home-fg').filter((w) => /4\.41:1/.test(w))).toHaveLength(4)
    })
    it('M6: --nexus-danger resolves in Home and is judged', () => {
        const v = judge('home', `:root{${FILL4};--home-fg:var(--nexus-danger)}`)
        expect(v.ok).toBe(true)
        expect(notesOf(v, '--home-fg').filter((w) => /3\.79:1/.test(w))).toHaveLength(4)
    })
    it('M7: a pack alias that closes a runtime cycle is refused, citing the cycle', () => {
        const v = judge('home', ':root{--nexus-text:var(--home-ink)}')
        expect(v.ok).toBe(false)
        expect(v.reasons).toMatch(/cannot be resolved/)
        expect(v.reasons).toMatch(/refers to itself through var\(\)/)
    })
    it('M8: the Home supplement judges the primary label on the painted accent', () => {
        const v = judge('home', ':root{--home-on-accent:#ffffff}')
        expect(v.notes.map((n) => n.why).join('\n')).toMatch(/primary button label would be 1\.6\d:1/)
    })
    it('M9: Studio Rule S judges an unset --studio-fg-2 at its pin', () => {
        const v = judge('studio', '[data-part="studio-header-back"]{background:#ffffff !important;color:var(--studio-fg-2) !important}')
        expect(v.notes.some((n) => n.prop === 'color' && /1\.84:1/.test(n.why))).toBe(true)
    })
    it('M9c: a literal colour in the same rule is judged the same way', () => {
        const v = judge('studio', '[data-part="studio-header-back"]{background:#ffffff !important;color:#b8bfd0 !important}')
        expect(v.notes.some((n) => n.prop === 'color' && /1\.84:1/.test(n.why))).toBe(true)
    })
    it('L1: the light proof judges a Home alias at the light pin', () => {
        expect(lightJudge('home', ':root{--home-fg:var(--home-ink-3)}').notes).toHaveLength(0)
    })
    it('L2, L3: the light proof of a lifted secondary role is unchanged', () => {
        expect(lightJudge('home', ':root{--home-drawer-current:#ffffff;--home-on-drawer-current:var(--home-fg-2)}').notes).toHaveLength(0)
        expect(lightJudge('studio', ':root{--studio-row-current:#1c2140;--studio-on-row-current:var(--studio-fg-2)}').notes).toHaveLength(1)
    })
    it('O3: the Studio risky pass still runs for the applied studio area', () => {
        const v = judge('studio', ':root{--nexus-danger:#ff0000;--nexus-danger-rgb:0 0 255}')
        expect(v.notes.map((n) => n.why).join('\n')).toMatch(/--nexus-danger-rgb \(0 0 255\) is not the colour of --nexus-danger \(255 0 0\)/)
    })
})

describe('D: a name only the reference token files define is refused unless the sheet sets it (MC-5220, MC-5222)', () => {
    const SETTINGS_FILLS = '--settings-hover:#303030;--settings-focus:#303030;--settings-selected:#ffffff'
    it('DS3: a Settings colour name read by a role is refused', () => {
        const v = judge('settings', `:root{${SETTINGS_FILLS};--settings-on-selected:var(--color-option-bg)}`)
        expect(v.ok).toBe(false)
        expect(v.reasons).toMatch(ONLY_DOCS_REASON)
        expect(v.reasons).toMatch(/--settings-on-selected uses var\(--color-option-bg\)/)
    })
    it('DS3c: a pinned name read the same way is accepted (control)', () => {
        const v = judge('settings', `:root{${SETTINGS_FILLS};--settings-on-selected:var(--settings-text)}`)
        expect(v.ok).toBe(true)
        expect(v.notes.some((n) => /1\.07:1/.test(n.why))).toBe(true)
    })
    it('DS3p: the same read is accepted when the sheet sets the name on :root', () => {
        const v = judge('settings', `:root{--color-option-bg:#101010;${SETTINGS_FILLS};--settings-on-selected:var(--color-option-bg)}`)
        expect(v.ok).toBe(true)
    })
    it('DS4: a read inside a colour function on a part is refused with the property wording', () => {
        const v = judge('settings', '[data-part="settings-section-heading"]{color:color-mix(in srgb, var(--panel) 50%, #000000)}')
        expect(v.ok).toBe(false)
        expect(v.reasons).toMatch(/var\(--panel\) is defined only by the reference token files/)
    })
    it('DT1: a Studio tint name read by a role is refused', () => {
        const v = judge('studio', ':root{--studio-row-current:#ffffff;--studio-on-row-current:var(--studio-form-thumb-tint-1)}')
        expect(v.ok).toBe(false)
        expect(v.reasons).toMatch(ONLY_DOCS_REASON)
    })
    it('DT2: a helper reading a Studio tint name is refused at the helper', () => {
        const v = judge('studio', ':root{--pack-x:var(--studio-form-thumb-tint-3)}')
        expect(v.ok).toBe(false)
        expect(v.errors.some((e) => e.prop === '--pack-x' && ONLY_DOCS_REASON.test(e.why))).toBe(true)
    })
    it('NC1: a number read inside a colour is refused (Settings)', () => {
        const v = judge('settings', `:root{${SETTINGS_FILLS};--settings-on-selected:rgb(0 0 0 / var(--opacity-lifted))}`)
        expect(v.ok).toBe(false)
        expect(v.reasons).toMatch(ONLY_DOCS_REASON)
    })
    it('NC3: a number read inside a colour is refused (Studio)', () => {
        const v = judge('studio', ':root{--studio-row-current:#ffffff;--studio-on-row-current:rgb(0 0 0 / var(--studio-form-risky-tint-alpha))}')
        expect(v.ok).toBe(false)
        expect(v.reasons).toMatch(ONLY_DOCS_REASON)
    })
    it('SH1: an undefined shadow name on a focus rule is refused; the shadow the screen paints is judged as focus loss (SH0)', () => {
        const refused = judge('settings', '[data-part="settings-section-heading"]:focus-visible{box-shadow:var(--shadow-menu)}')
        expect(refused.ok).toBe(false)
        expect(refused.reasons).toMatch(/var\(--shadow-menu\) is defined only by the reference token files/)
        const painted = judge('settings', '[data-part="settings-section-heading"]:focus-visible{box-shadow:none}')
        expect(painted.notes.some((n) => /would remove the indication of focus/.test(n.why))).toBe(true)
    })
    it('T1-T4: a Studio name only an element block of the docs declares is refused in every position', () => {
        const rows = [
            ':root{--studio-row-current:#ffffff;--studio-on-row-current:color-mix(in srgb, var(--studio-thumb-c) 50%, #ffffff)}',
            ':root{--studio-row-current:#ffffff;--studio-on-row-current:var(--studio-thumb-c)}',
            '[data-part="studio-header-back"]{background:#ffffff !important;color:color-mix(in srgb, var(--studio-thumb-c) 50%, #ffffff) !important}',
            ':root{--pack-x:var(--studio-thumb-c)}',
        ]
        for (const css of rows) {
            const v = judge('studio', css)
            expect(v.ok, css).toBe(false)
            expect(v.reasons, css).toMatch(ONLY_DOCS_REASON)
        }
    })
    it('CF1: chat has no carve-out: a font token the app leaves undefined is refused', () => {
        const v = judge('chat', ':root{--pack-f:var(--chat-message-font)}[data-part="chat-message-avatar"]{font-family:var(--pack-f)}')
        expect(v.ok).toBe(false)
        expect(v.errors.some((e) => e.prop === '--pack-f' && ONLY_DOCS_REASON.test(e.why))).toBe(true)
    })
    it('HA1, HG2: Home refuses its docs-only names outside the golden exception', () => {
        for (const css of [':root{--home-fg:rgb(255 255 255 / var(--home-disabled-opacity))}', ':root{--home-fg:var(--home-on-portrait)}']) {
            const v = judge('home', css)
            expect(v.ok, css).toBe(false)
            expect(v.reasons, css).toMatch(ONLY_DOCS_REASON)
        }
    })
    it('DH1, GE2: the names the frozen golden reads stay readable until MC-5119 defines them', () => {
        expect(judge('home', ':root{--home-fg:var(--home-on-avatar)}').ok).toBe(true)
        expect(judge('home', ':root{--home-fg:hsl(200 var(--home-avatar-sat-a) 80%)}').ok).toBe(true)
    })
    it('E2: the reason names the dark base, which is exact for --home-on-accent (only the light base defines it)', () => {
        const v = judge('home', ':root{--home-fg:var(--home-on-accent)}')
        expect(v.ok).toBe(false)
        expect(v.reasons).toMatch(/the app's dark base does not define it/)
    })
})

describe('F: a name whose runtime declaration reads other names is judged through those names (read-set)', () => {
    it('F1 settings: --color-scrim paints #000, so a pack that sets --nexus-shade-rgb to white does not turn the scrim white', () => {
        // judged through --nexus-shade-rgb, --settings-text would be white on a white-shade surface and look legible; painted it is #000
        const v = judge('settings', ':root{--nexus-shade-rgb:255 255 255;--settings-text:var(--color-scrim)}')
        expect(v.notes.length + v.errors.length).toBeGreaterThan(0)
    })
    it('F2 settings: --color-accent-tint reads the accent, not the pack alpha helper', () => {
        const v = judge('settings', ':root{--alpha-accent-tint:1;--settings-selected:var(--color-accent-tint)}')
        expect(v.notes.some((n) => /opaque/i.test(n.why))).toBe(true)
    })
    it('F3: every area carries the literal-pin names the dark base paints', () => {
        for (const n of ['--color-scrim', '--color-accent-tint', '--settings-text', '--settings-canvas']) expect(DARK_BASE_TOKENS.settings.some((e) => e[0] === n)).toBe(true)
        expect(DARK_BASE_TOKENS.home.some((e) => e[0] === '--home-fg')).toBe(true)
        expect(DARK_BASE_TOKENS.studio.some((e) => e[0] === '--studio-fg')).toBe(true)
    })
})
