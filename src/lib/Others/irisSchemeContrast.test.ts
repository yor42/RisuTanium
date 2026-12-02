// @vitest-environment jsdom
/**
 * The class-to-scheme mapper behind the Iris contrast tests. T15 pins the mapper to the ratios the plan computed and to the class
 * shapes that could let a contrast test pass falsely (variant colours, opacity suffixes, width utilities, a border colour with no plain
 * `border`). T16 only prints the ratios of the new class choices for every built-in scheme; it asserts nothing about them.
 */
import { describe, expect, test } from 'vitest'
import { cr, parseConcrete } from '../../ts/themePack/colour'
import {
    builtInSchemes, edgeOf, edgeRatio, lightAndDefault, paintOf, ratio, schemeValues, surfaceOf, textOf, textRatio,
} from './irisSchemeContrast.test-helpers'

function html(markup: string): HTMLElement {
    const host = document.createElement('div')
    host.innerHTML = markup
    return host
}

const light = () => lightAndDefault()[0]

describe('T15 the class-to-scheme mapper', () => {
    test('the scheme values and ratios match the computed ones: light selected on darkbg is 1.16, borderc on bgcolor is 17.85', () => {
        expect(ratio(light(), 'selected', 'darkbg')).toBeCloseTo(1.16, 1)
        expect(Math.abs(ratio(light(), 'selected', 'darkbg') - 1.16)).toBeLessThan(0.01)
        expect(Math.abs(ratio(light(), 'borderc', 'bgcolor') - 17.85)).toBeLessThan(0.01)
        expect(Object.keys(builtInSchemes())).toEqual(expect.arrayContaining(['default', 'light', 'dark']))
    })

    test('a variant-prefixed class is ignored, so a hover or focus colour never stands for the element colour', () => {
        const el = html('<button class="hover:bg-selected focus:border-borderc disabled:opacity-40 placeholder:text-textcolor2 border">x</button>').firstElementChild!
        const paint = paintOf(el)
        expect(paint.fill).toBeNull()
        expect(paint.edgeColour).toBeNull()
        expect(paint.text).toBeNull()
    })

    test('an opacity suffix is stripped and a width utility is never a colour', () => {
        expect(paintOf(html('<div class="bg-darkbg/95"></div>').firstElementChild!).fill).toBe('darkbg')
        const widths = paintOf(html('<div class="border-s-2 border-2 text-sm"></div>').firstElementChild!)
        expect(widths.edgeColour).toBeNull()
        expect(widths.sideColours).toEqual([])
        expect(widths.text).toBeNull()
        expect(widths.hasBorderWidth).toBe(true)
    })

    test('a border colour with a side width and no plain border class is the edge of the element', () => {
        const el = html('<div class="border-s-2 border-borderc bg-bgcolor"></div>').firstElementChild!
        expect(edgeOf(el)).toBe('borderc')
        const side = html('<div class="border-t border-darkborderc border-s-4 border-s-draculared"></div>').firstElementChild!
        expect(paintOf(side).sideColours).toEqual(['draculared'])
        expect(edgeOf(side)).toBe('darkborderc')
    })

    test('an element with no border width has its own fill as its edge, and risu-on-selected beats a text utility', () => {
        const el = html('<div class="bg-selected text-textcolor risu-on-selected"></div>').firstElementChild!
        expect(edgeOf(el)).toBe('selected')
        expect(paintOf(el).text).toBe('on-selected')
        const bare = html('<div class="bg-selected"></div>').firstElementChild!
        expect(edgeOf(bare)).toBe('selected')
    })

    test('the surface is the nearest bg ancestor-or-self, and text inherits', () => {
        const root = html('<div class="bg-darkbg text-textcolor2"><p><span class="px-1">x</span></p></div>')
        const span = root.querySelector('span')!
        expect(surfaceOf(span)).toBe('darkbg')
        expect(textOf(span)).toBe('textcolor2')
    })

    test('a primary button with a border colour clears 3:1 on its surface, one with no border does not, and an identity mapper fails', () => {
        const withBorder = html('<div class="bg-bgcolor"><button class="border border-borderc bg-selected"></button></div>').querySelector('button')!
        const without = html('<div class="bg-darkbg"><button class="bg-selected"></button></div>').querySelector('button')!
        for (const values of lightAndDefault()) {
            expect(edgeRatio(values, withBorder), values.name).toBeGreaterThanOrEqual(3)
        }
        expect(edgeRatio(light(), without)).toBeLessThan(3)
        const black = { ...light(), colours: Object.fromEntries(Object.keys(light().colours).map((key) => [key, '#000000'])) as ReturnType<typeof light>['colours'], onSelected: '#000000' }
        expect(edgeRatio(black, withBorder)).toBe(1)
    })

    test('text ratios follow the nearest surface', () => {
        const el = html('<div class="bg-bgcolor"><div class="text-draculared">x</div></div>').querySelector('.text-draculared')!
        expect(textRatio(light(), el)).toBeLessThan(4.5)
    })
})

describe('T16 diagnostic: ratios of the new class choices in every built-in scheme', () => {
    test('prints the ratios and asserts nothing about them', () => {
        const rows: string[] = []
        for (const [name, scheme] of Object.entries(builtInSchemes())) {
            const values = schemeValues(name, scheme)
            const pair = (label: string, a: Parameters<typeof ratio>[1], b: Parameters<typeof ratio>[2]) => `${label}=${ratio(values, a, b).toFixed(2)}`
            rows.push([
                name,
                pair('primary-edge/composer', 'borderc', 'bgcolor'),
                pair('primary-edge/card', 'borderc', 'darkbg'),
                pair('field-edge/composer', 'borderc', 'bgcolor'),
                pair('old-field-edge', 'darkborderc', 'darkbg'),
                pair('error-text', 'textcolor', 'bgcolor'),
                pair('error-rule/bgcolor', 'draculared', 'bgcolor'),
                pair('error-rule/darkbg', 'draculared', 'darkbg'),
                pair('on-selected/selected', 'on-selected', 'selected'),
                pair('you-fill/bgcolor', 'selected', 'bgcolor'),
            ].join(' '))
        }
        // The handle ring is the scheme border colour with no pack, and a translucent navy ring over the chat light ground with the light base.
        const defaults = schemeValues('default', builtInSchemes().default)
        rows.push(`handle ring, default dark, borderc on bgcolor=${ratio(defaults, 'borderc', 'bgcolor').toFixed(2)}`)
        const ground = parseConcrete('#f6f7fb')!
        const ink = parseConcrete('rgb(20 24 48)')!
        const composed = [0, 1, 2].map((i) => ink[i] * 0.5 + ground[i] * 0.5)
        rows.push(`handle ring, chat-light-base rgb(20 24 48 / .5) on #f6f7fb=${cr([...composed, 1], ground).toFixed(2)}`)
        console.info(rows.join('\n'))
        expect(rows.length).toBeGreaterThan(2)
    })
})
