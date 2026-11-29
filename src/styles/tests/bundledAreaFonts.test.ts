// @vitest-environment jsdom
// Aqua Halo is the one bundled pack that sets its font area-wide: its five sheets set --chat-font, --home-font, --settings-font,
// --studio-font and --overlay-font, so a text element no part rule names takes SUIT, and a glyph SUIT lacks falls to the app font
// stack (var(--font)), not to the platform generic sans. The other bundled packs keep heading and label fonts only.
// Read from the REAL bundled archive through CascadeModel over the Tailwind output of src/styles.css.
import { beforeAll, describe, expect, it } from 'vitest'
import type { JudgedArea } from '../../ts/themePack/index'
import { BUILTIN_ROWS, builtinSheetForTests } from '../../ts/themePack/fixtures/bundledPacks'
import { CascadeModel, appSheetsInOrder, compileRules, type ModelSheet } from './cascadeModel'

const USER = 'UserFont, Arial'
const SUIT = '"pack-suit"'

let sheets: ModelSheet[] = []
beforeAll(async () => { sheets = await appSheetsInOrder(['font-mono']) }, 120_000)

/** The resolved font-family of each element with an id, under the app sheets plus the given pack sheet. */
function fonts(markup: string, pack: string): { read: Record<string, string | undefined>, stack: string | undefined } {
    document.documentElement.setAttribute('style', `--risu-font-family: ${USER}`)
    document.body.innerHTML = markup
    const model = new CascadeModel(compileRules([...sheets, { name: 'pack', css: pack }]), { important: true })
    const read: Record<string, string | undefined> = {}
    for (const el of Array.from(document.querySelectorAll('[id]'))) read[el.id] = model.prop(el, 'font-family')
    return { read, stack: model.custom(document.documentElement, '--font') }
}

type Area = Extract<JudgedArea, 'chat' | 'home' | 'settings' | 'studio' | 'popups'>

// One no-part descendant per area, plus parts the sheet used to name one by one (each now takes the face through the area token).
const CASES: ReadonlyArray<readonly [string, Area, string]> = [
    ['home h1', 'home', '<div data-part="home-landing"><h1 id="t">a</h1></div>'],
    ['home dialog title', 'home', '<div data-part="home-landing"><h2 id="t" data-part="home-dialog-title">a</h2></div>'],
    ['home drawer item', 'home', '<div data-part="home-landing"><a id="t" data-part="home-drawer-item">a</a></div>'],
    ['settings row label', 'settings', '<div data-part="settings-shell"><div><span id="t">a</span></div></div>'],
    ['settings row hint', 'settings', '<div data-part="settings-shell"><p id="t" data-part="settings-row-hint">a</p></div>'],
    ['studio row', 'studio', '<div data-part="studio"><div><span id="t">a</span></div></div>'],
    ['studio tree row label', 'studio', '<div data-part="studio"><span id="t" data-part="studio-tree-row-label">a</span></div>'],
    ['chat sidebar row', 'chat', '<div data-part="chat-sidebar"><div><span id="t">a</span></div></div>'],
    ['chat sidebar row name', 'chat', '<div data-part="chat-sidebar"><span id="t" data-part="chat-row-name">a</span></div>'],
    ['chat composer tool', 'chat', '<div data-part="chat-shell"><div><button id="t">a</button></div></div>'],
    ['overlay title', 'popups', '<div class="overlay-host" style="display:contents"><div><span id="t">a</span></div></div>'],
]

function sheetOf(area: Area): string {
    return builtinSheetForTests('aqua-halo', area)
}

describe('regression: Aqua Halo sets its font area-wide', () => {
    it.each(CASES)('%s takes SUIT first, then the app font stack for glyphs SUIT lacks', (_name, area, markup) => {
        const { read, stack } = fonts(markup, sheetOf(area))
        expect(stack, 'the app font stack').toBeTruthy()
        expect(read.t).toBe(`${SUIT}, ${stack}`)
        expect(read.t).toContain('Noto Sans KR')
    })
})

describe('guard: Aqua Halo keeps code, monospace, critical dialogs and message bodies as they were', () => {
    const chat = (): string => sheetOf('chat')
    it('code, .font-mono and a critical dialog keep the user font', () => {
        const { read } = fonts([
            '<div data-part="chat-shell"><code id="a">c</code><span class="font-mono" id="b">k</span><div data-part-critical id="c"><span id="d">w</span></div></div>',
        ].join(''), chat())
        expect([read.a, read.b, read.c, read.d]).toEqual([USER, USER, USER, USER])
    })
    it('a message body takes --chat-message-font', () => {
        const { read } = fonts('<div data-part="chat-shell"><div data-part="chat-message-body" class="chattext" id="b"><p id="p">t</p></div></div>', chat())
        expect([read.b, read.p]).toEqual([`${SUIT}, sans-serif`, `${SUIT}, sans-serif`])
    })
})

describe('mutants: the reproducer rows fail when the token or its fallback is damaged', () => {
    const TOKENS = ['--chat-font', '--home-font', '--settings-font', '--studio-font', '--overlay-font']
    const AREA_OF: Record<string, Area> = { '--chat-font': 'chat', '--home-font': 'home', '--settings-font': 'settings', '--studio-font': 'studio', '--overlay-font': 'popups' }
    it.each(TOKENS)('dropping %s leaves a no-part descendant on the user font', (token) => {
        const area = AREA_OF[token]
        const row = CASES.find((c) => c[1] === area)!
        const dropped = sheetOf(area).replace(new RegExp(`${token}:[^;]*;`), '')
        expect(dropped).not.toBe(sheetOf(area))
        expect(fonts(row[2], dropped).read.t).toBe(USER)
    })
    it.each(TOKENS)('a generic-sans fallback in %s is caught by the Hangul-fallback assertion', (token) => {
        const area = AREA_OF[token]
        const row = CASES.find((c) => c[1] === area)!
        const swapped = sheetOf(area).replace(new RegExp(`(${token}:[^;]*?), var\\(--font\\)`), '$1, sans-serif')
        expect(swapped).not.toBe(sheetOf(area))
        const { read } = fonts(row[2], swapped)
        expect(read.t).toBe(`${SUIT}, sans-serif`)
        expect(read.t).not.toContain('Noto Sans KR')
    })
})

describe('guard (passes before and after): the other bundled packs keep their heading and label fonts only', () => {
    const OTHERS = BUILTIN_ROWS.filter((row) => row.slug !== 'aqua-halo').map((row) => row.slug)
    it.each(OTHERS)('%s sets no area font token', (slug) => {
        const row = BUILTIN_ROWS.find((r) => r.slug === slug)!
        for (const area of row.areas) {
            expect(builtinSheetForTests(slug, area as Area), `${slug} ${area}`).not.toMatch(/--(?:home|settings|studio|chat|overlay)-font\s*:/)
        }
    })
})
