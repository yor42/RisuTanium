import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { COLOUR_AREA_SPECS, lightProofText } from './colourAreas'
import { judgeAreaSheet } from './index'
import { SCREEN_AREAS } from './intake'
import { AREA_LIGHT_DECLARATIONS, LIGHT_BASE_DECLARATIONS } from './lightBase'
import { strFromU8, unzipSync } from 'fflate'
import { BUILTIN_ROWS, builtinSheetForTests } from './fixtures/bundledPacks'

describe('the per-area colour spec table (T1, guard)', () => {
    test('has one row per screen area, each keyed by its own name', () => {
        expect(Object.keys(COLOUR_AREA_SPECS).sort()).toEqual([...SCREEN_AREAS].sort())
        for (const area of SCREEN_AREAS) {
            expect(COLOUR_AREA_SPECS[area].area).toBe(area)
        }
    })

    test('every area has its own light proof declarations except manager (no proof), and only chat decides the default scheme', () => {
        for (const area of SCREEN_AREAS) {
            expect(COLOUR_AREA_SPECS[area].lightProofDeclarations).toEqual(area === 'chat' ? LIGHT_BASE_DECLARATIONS : area === 'manager' ? null : AREA_LIGHT_DECLARATIONS[area])
            expect(COLOUR_AREA_SPECS[area].defaultScheme).toBe(area === 'chat')
        }
    })

    test('chat, studio and settings trigger the own colours; home and manager never do', () => {
        expect(SCREEN_AREAS.filter((area) => COLOUR_AREA_SPECS[area].triggersOwnColours)).toEqual(['chat', 'studio', 'settings'])
    })

    test('the screen areas are exactly chat, studio, settings, home and manager, and popups is not one (MC-5224, H-7.9)', () => {
        expect([...SCREEN_AREAS]).toEqual(['chat', 'studio', 'settings', 'home', 'manager'])
        expect(Object.keys(COLOUR_AREA_SPECS)).not.toContain('popups')
    })
})

describe('the light proof text (c2): the pin declarations the sheet does not set unconditionally on :root, then the sheet', () => {
    const PINS = ['--a: 1', '--b: 2', '--nexus-accent-rgb: 61 75 168', '--nexus-accent: rgb(var(--nexus-accent-rgb))'] as const
    const keptOf = (text: string): string[] => [...text.matchAll(/^ {2}(--[\w-]+): /gm)].map((m) => m[1])

    test('U1 (new-rule guard): a name the sheet sets in an exact top-level :root rule loses its pin, and the pins come before the sheet', () => {
        const sheet = ':root{--a:9}\n[data-part="x"]{opacity:1}\n'
        const text = lightProofText(PINS, sheet)
        expect(keptOf(text)).toEqual(['--b', '--nexus-accent-rgb', '--nexus-accent'])
        expect(text.startsWith(':root {')).toBe(true)
        expect(text.endsWith(sheet)).toBe(true)
        expect(text.indexOf('--b: 2')).toBeLessThan(text.indexOf(sheet))
    })

    test('U1 (kills M3, M4): a name set anywhere but an unconditional exact :root keeps its pin', () => {
        for (const sheet of [
            '@media (min-width:1px){:root{--a:9}}',
            '@layer x{:root{--a:9}}',
            '@supports (color:red){:root{--a:9}}',
            'html{--a:9}',
            'html[data-layout]{--a:9}',
            ':root[data-input]{--a:9}',
            ':root,.x{--a:9}',
            '.x:root{--a:9}',
            ':ROOT{--a:9}',
            '@keyframes k{from{--a:9}}',
            '[data-part="x"]{--a:9}',
        ]) {
            expect(keptOf(lightProofText(PINS, sheet)), sheet).toContain('--a')
        }
    })

    test('U1 (kills M5): the names match whole, so setting the channel keeps the pin that reads it', () => {
        expect(keptOf(lightProofText(PINS, ':root{--nexus-accent-rgb:1 2 3}'))).toEqual(['--a', '--b', '--nexus-accent'])
        expect(keptOf(lightProofText(PINS, ':root{--nexus-accent:#123456}'))).toEqual(['--a', '--b', '--nexus-accent-rgb'])
    })

    test('U1: a second :root block, several blocks and every name set give the sheet alone when nothing is left', () => {
        const sheet = ':root{--a:1;--b:2}\n:root{--nexus-accent-rgb:1 2 3}\n:root{--nexus-accent:#123456}\n'
        expect(lightProofText(PINS, sheet)).toBe(sheet)
        expect(lightProofText([], sheet)).toBe(sheet)
    })

    test('U1: an empty sheet gives the pins alone', () => {
        expect(keptOf(lightProofText(PINS, ''))).toEqual(['--a', '--b', '--nexus-accent-rgb', '--nexus-accent'])
    })

    test('U1: a longhand name in the pins is matched by its own name, not by a prefix, in a real area list', () => {
        const text = lightProofText(AREA_LIGHT_DECLARATIONS.settings, ':root{--settings-selected:#1a55ba;--settings-on-selected:#ffffff}')
        expect(keptOf(text)).not.toContain('--settings-selected')
        expect(keptOf(text)).not.toContain('--settings-on-selected')
        expect(keptOf(text)).toContain('--settings-hover')
        expect(keptOf(text)).toContain('--nexus-canvas')
    })

    test('U1g (compatibility guard, new API): the function does not throw on the canonical text of the bundled and golden sheets, and on every area list', () => {
        const goldens = ['origin-navy', 'banana-cocoa'].map((slug) => strFromU8(unzipSync(new Uint8Array(readFileSync(`src/ts/themePack/goldens/${slug}.risutheme`)))['chat.css']))
        const bundled = BUILTIN_ROWS.map((row) => builtinSheetForTests(row.slug, 'chat'))
        for (const raw of [...goldens, ...bundled]) {
            const canonical = judgeAreaSheet('chat', raw, undefined, 'chat').canonical
            expect(canonical.length).toBeGreaterThan(0)
            expect(() => lightProofText(LIGHT_BASE_DECLARATIONS, canonical)).not.toThrow()
            for (const area of ['home', 'settings', 'studio'] as const) {
                expect(() => lightProofText(AREA_LIGHT_DECLARATIONS[area], canonical)).not.toThrow()
            }
        }
        for (const area of ['home', 'settings', 'studio'] as const) {
            for (const slug of ['origin-navy', 'banana-cocoa', 'scratch-white', 'office-sheet']) {
                const canonical = judgeAreaSheet(area, readFileSync(`docs/design/${area}/themes/${slug}.css`, 'utf8'), undefined, area).canonical
                expect(() => lightProofText(AREA_LIGHT_DECLARATIONS[area], canonical), `${area} ${slug}`).not.toThrow()
            }
        }
    })
})
