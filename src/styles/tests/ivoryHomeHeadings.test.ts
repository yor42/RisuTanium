// @vitest-environment jsdom
// Elemental Ivory sets Philosopher on the Home headings, not only on the greeting header and the eyebrow. Every Home element takes the area font
// from the zero-specificity area rule, so a family set on a container never reaches a heading inside it: the h1 and the page h2s each carry a
// part the sheet names. Read from the REAL bundled archive through CascadeModel over the Tailwind output of src/styles.css. Other packs and the
// no-pack case keep their computed font, and the Home components render the parts the sheet names.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { builtinSheetForTests } from '../../ts/themePack/fixtures/bundledPacks'
import { CascadeModel, appSheetsInOrder, compileRules, type ModelSheet } from './cascadeModel'

const USER = 'UserFont, Arial'
const PHILOSOPHER = '"pack-philosopher"'

let sheets: ModelSheet[] = []
beforeAll(async () => { sheets = await appSheetsInOrder(['font-mono']) }, 120_000)

function fontOf(markup: string, pack: string | null): { family: string | undefined, weight: string | undefined } {
    document.documentElement.setAttribute('style', `--risu-font-family: ${USER}`)
    document.body.innerHTML = markup
    const model = new CascadeModel(compileRules(pack === null ? sheets : [...sheets, { name: 'pack', css: pack }]), { important: true })
    const el = document.getElementById('t') as Element
    return { family: model.prop(el, 'font-family'), weight: model.prop(el, 'font-weight') }
}

const H1 = '<div data-part="home-landing"><header data-part="home-greeting"><h1 id="t" data-part="home-greeting-title">a</h1></header></div>'
const H2 = '<div data-part="home-landing"><section data-part="home-shelf-section"><h2 id="t" data-part="home-heading">a</h2></section></div>'

describe('regression: Elemental Ivory sets Philosopher on the Home h1 and h2', () => {
    const ivory = (): string => builtinSheetForTests('elemental-ivory', 'home')
    it.each([['h1 greeting title', H1], ['h2 page heading', H2]])('%s computes pack-philosopher, bold', (_name, markup) => {
        const { family, weight } = fontOf(markup, ivory())
        expect(family?.startsWith(PHILOSOPHER)).toBe(true)
        expect(weight).toBe('700')
    })
})

describe('guard: other packs and no pack keep the heading font they had', () => {
    it.each([['h1', H1], ['h2', H2]])('no pack: %s takes the user font', (_name, markup) => {
        expect(fontOf(markup, null).family).toBe(USER)
    })
    it.each(['aqua-halo', 'terran-eclipse', 'office-sheet', 'origin-navy', 'banana-cocoa', 'scratch-white'])('%s: the h2 heading does not take Philosopher', (slug) => {
        const { family } = fontOf(H2, builtinSheetForTests(slug, 'home'))
        expect(family).not.toContain('philosopher')
    })
    it('Aqua Halo still sets SUIT on the h1 through --home-font', () => {
        expect(fontOf(H1, builtinSheetForTests('aqua-halo', 'home')).family?.startsWith('"pack-suit"')).toBe(true)
    })
})

describe('the Home components render the parts the sheet names', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'lib', 'UI', 'Home')
    const read = (name: string): string => readFileSync(join(dir, name), 'utf8')
    it('the greeting h1 carries home-greeting-title', () => {
        expect(read('HomeGreeting.svelte')).toMatch(/<h1 data-part="home-greeting-title"/)
    })
    it.each(['HomeRoleplay.svelte', 'HomeHybrid.svelte', 'HomeActivity.svelte', 'HomeStoryShelf.svelte', 'HomeEmptyHero.svelte'])('%s h2 carries home-heading', (name) => {
        const text = read(name)
        const h2s = text.match(/<h2[\s\S]*?>/g) ?? []
        expect(h2s.length).toBeGreaterThan(0)
        for (const tag of h2s) expect(tag).toContain('data-part="home-heading"')
    })
})
