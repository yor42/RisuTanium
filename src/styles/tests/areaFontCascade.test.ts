// @vitest-environment jsdom
// Area font tokens (MC-5300..5309): an area root and everything under it takes the area's pack font token, or the user's font when
// no pack sets it; code, monospace, own-scheme, critical and card text keep the user's font; message bodies keep the message font.
// Read through CascadeModel over the Tailwind output of src/styles.css (zero specificity, layers and var() fallbacks are modelled;
// the `*` rule gives every element a declaration, so no inheritance is needed).
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { isTokenReference } from '../../ts/themePack/tokenReference.test-helpers'
import { CascadeModel, REPO_ROOT, appSheetsInOrder, compileRules, type ModelSheet } from './cascadeModel'

const USER = 'UserFont, Arial'
const PACK = '"pack-x", sans-serif'
const MESSAGE = '"pack-m", serif'
const AREA_TOKENS = ['--home-font', '--settings-font', '--studio-font', '--chat-font', '--overlay-font'] as const
const ALL_TOKENS = `:root{${AREA_TOKENS.map((name) => `${name}:${PACK}`).join(';')}}`

let sheets: ModelSheet[] = []
beforeAll(async () => { sheets = await appSheetsInOrder(['font-mono']) }, 120_000)

/** The resolved font-family of each element with an id, with the pack sheet appended last (the apply.ts order), or none. */
function fonts(markup: string, pack: string | null): Record<string, string | undefined> {
    document.documentElement.setAttribute('style', `--risu-font-family: ${USER}`)
    document.body.innerHTML = markup
    const model = new CascadeModel(compileRules(pack === null ? sheets : [...sheets, { name: 'pack', css: pack }]), { important: true })
    expect(model.custom(document.documentElement, '--risu-font-family')).toBe(USER)
    const out: Record<string, string | undefined> = {}
    for (const el of Array.from(document.querySelectorAll('[id]'))) out[el.id] = model.prop(el, 'font-family')
    return out
}

// One no-part descendant per area, under the real root parts.
const AREA_TEXT = [
    ['home h1', '<div data-part="home-landing"><h1 id="t">greeting</h1></div>'],
    ['settings span', '<div data-part="settings-shell"><div><span id="t">section</span></div></div>'],
    ['studio row span', '<div data-part="studio"><div><span id="t">row</span></div></div>'],
    ['chat sidebar row', '<div data-part="chat-sidebar"><div><span id="t">name</span></div></div>'],
    ['chat composer tool', '<div data-part="chat-shell"><div><button id="t">tool</button></div></div>'],
    ['overlay modal title', '<div class="overlay-host" style="display:contents"><div><span id="t">title</span></div></div>'],
] as const

const INPUTS = [
    ['home input', '<div data-part="home-landing"><input id="t"></div>'],
    ['settings textarea', '<div data-part="settings-shell"><textarea id="t"></textarea></div>'],
    ['studio select', '<div data-part="studio"><select id="t"></select></div>'],
    ['chat textarea', '<div data-part="chat-shell"><textarea id="t"></textarea></div>'],
] as const

// Each restore marker alone on its subtree inside an area root; `t` is the marker element, `d` a descendant.
const MARKERS = [
    ['code', '<div data-part="chat-shell"><code id="t"><span id="d">c</span></code></div>'],
    ['pre', '<div data-part="home-landing"><pre id="t"><span id="d">c</span></pre></div>'],
    ['kbd', '<div data-part="settings-shell"><kbd id="t"><span id="d">k</span></kbd></div>'],
    ['samp', '<div data-part="studio"><samp id="t"><span id="d">s</span></samp></div>'],
    ['.font-mono', '<div data-part="settings-shell"><span class="font-mono" id="t"><b id="d">key</b></span></div>'],
    ['[data-own-scheme]', '<div data-part="chat-shell"><div data-own-scheme="prompt" id="t"><span id="d">i</span></div></div>'],
    ['[data-part-critical] in an overlay', '<div class="overlay-host" style="display:contents"><div data-part-critical id="t"><span id="d">w</span></div></div>'],
    ['[data-part-critical] in settings', '<div data-part="settings-shell"><div data-part-critical id="t"><span id="d">w</span></div></div>'],
    ['.chattext outside a body', '<div data-part="chat-shell"><div class="chattext" id="t"><span id="d">q</span></div></div>'],
    ['[data-risu-card-background]', '<div data-part="chat-shell"><div data-risu-card-background id="t"><span id="d">b</span></div></div>'],
    ['the Studio preview output', '<div data-part="studio"><div data-part="studio-lt-preview-output" id="t"><p id="d">p</p></div></div>'],
] as const

const BODY = '<div data-part="chat-shell"><div data-part="chat-message-body" class="chattext" id="body"><p id="bodyp">t</p><code id="bodycode">c</code></div></div>'

describe('regression: an area pack font token reaches the text under its root', () => {
    it.each(AREA_TEXT)('%s', (_name, markup) => {
        expect(fonts(markup, ALL_TOKENS).t).toBe(PACK)
    })
})

describe('regression: form fields follow the area font', () => {
    it.each(INPUTS)('%s', (_name, markup) => {
        expect(fonts(markup, ALL_TOKENS).t).toBe(PACK)
    })
})

// All six area roots rendered together, one id per area element; a token set alone must reach only its own area's elements.
const ISOLATION_ROOTS = [
    '<div data-part="home-landing"><span id="home">a</span></div>',
    '<div data-part="settings-shell"><span id="settings">a</span></div>',
    '<div data-part="studio"><span id="studio">a</span></div>',
    '<div data-part="chat-shell"><span id="chat">a</span></div>',
    '<div data-part="chat-sidebar"><span id="sidebar">a</span></div>',
    '<div class="overlay-host" style="display:contents"><div><span id="overlay">a</span></div></div>',
].join('')
const ISOLATION_OWN = [
    ['--home-font', ['home']],
    ['--settings-font', ['settings']],
    ['--studio-font', ['studio']],
    ['--chat-font', ['chat', 'sidebar']],
    ['--overlay-font', ['overlay']],
] as const

describe('regression: each area token alone reaches only its own area (a wrong-token read or a widened selector fails)', () => {
    it.each(ISOLATION_OWN)('%s alone', (token, own) => {
        const read = fonts(ISOLATION_ROOTS, `:root{${token}:${PACK}}`)
        for (const [id, value] of Object.entries(read)) expect(value, `${token} on ${id}`).toBe(own.some((name) => name === id) ? PACK : USER)
    })
})

describe('guard (passes before and after): the restore markers keep the user font with every area token set', () => {
    it.each(MARKERS)('%s and its descendant', (_name, markup) => {
        const read = fonts(markup, ALL_TOKENS)
        expect([read.t, read.d]).toEqual([USER, USER])
    })
})

describe('guard (passes before and after): a message body keeps the message font and its code the user font', () => {
    it('with --chat-font and --chat-message-font both set', () => {
        const read = fonts(BODY, ALL_TOKENS.replace('}', `;--chat-message-font:${MESSAGE}}`))
        expect([read.body, read.bodyp, read.bodycode]).toEqual([MESSAGE, MESSAGE, USER])
    })

    it('with only --chat-font set, the body keeps the user font', () => {
        const read = fonts(BODY, ALL_TOKENS)
        expect([read.body, read.bodyp, read.bodycode]).toEqual([USER, USER, USER])
    })
})

describe('guard (passes before and after): with no pack every element keeps the user font, and no source declares an area token', () => {
    it.each([...AREA_TEXT, ...INPUTS, ...MARKERS, ['body', BODY]] as const)('%s', (_name, markup) => {
        const read = fonts(markup, null)
        for (const [id, value] of Object.entries(read)) expect(value, id).toBe(USER)
    })

    it('no app stylesheet, style attribute or script declares --home-font, --settings-font, --studio-font, --chat-font or --overlay-font', () => {
        const files: string[] = []
        const walk = (dir: string): void => {
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name)
                if (entry.isDirectory()) walk(full)
                else if (/\.(svelte|ts|css)$/.test(entry.name) && !/\.test\.|test-helpers|testHost|\.scenarios\.|Harness|Stub/.test(entry.name) && !/[\\/]tests[\\/]/.test(full) && !isTokenReference(full)) files.push(full)
            }
        }
        walk(path.join(REPO_ROOT, 'src'))
        const NAME = '--(?:home|settings|studio|chat|overlay)-font'
        const forms = [
            new RegExp(`(?<![\\w-])${NAME}\\s*:`),
            new RegExp(`setProperty\\(\\s*['"\`]${NAME}['"\`]`),
            new RegExp(`style:${NAME}(?![\\w-])`),
            new RegExp(`(?:cssText|setAttribute\\(\\s*['"]style['"])[^\\n]{0,200}${NAME}\\s*:`),
        ]
        const hits: string[] = []
        for (const file of files) {
            const text = readFileSync(file, 'utf8')
            if (!/--(?:home|settings|studio|chat|overlay)-font(?![\w-])/.test(text)) continue
            for (const form of forms) if (form.test(text)) hits.push(`${path.relative(REPO_ROOT, file)}: ${form}`)
        }
        expect(files.length).toBeGreaterThan(500)
        expect(hits).toEqual([])
    })
})
