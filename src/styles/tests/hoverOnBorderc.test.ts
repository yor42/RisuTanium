/**
 * Controls that hover to the scheme `borderc` fill (HypaV3 modal buttons, chat send/abort buttons, sidebar
 * buttons) read the derived on-borderc role for their hovered text (#969). The fixtures are the real
 * producers: the Tailwind output compiled for the classes, the real `updateColorScheme` over every preset
 * and the cascade model with the pointer hovering.
 *
 * H1 is a regression reproducer (the hovered text was textcolor or white whatever the fill, 1.33 to 2.07:1 on
 * light schemes). H2 is a compatibility guard: at rest and on touch the control keeps its text and fill.
 * H3 is a sweep guard: every Svelte file that hovers to bg-borderc carries the on-borderc class.
 *
 * MOCKED: alert, database, globalApi, util, stores, the system bars and the app store.
 */
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { cr, parseConcrete } from 'src/ts/themePack/colour'
import {
    CascadeModel, compileAppStyles, compileRules, normaliseColours, readRepoFile,
    type ModelSheet, type RuleSet,
} from 'src/styles/tests/cascadeModel'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
}))

vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => h.db),
    setDatabase: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/util'), () => ({
    selectSingleFile: vi.fn(),
    BufferToText: (buf: Uint8Array) => new TextDecoder().decode(buf),
}) as unknown as typeof import('src/ts/util'))
vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: h.db },
    CustomCSSStore: { subscribe: vi.fn(), set: vi.fn() },
    SafeModeStore: { subscribe: vi.fn(), set: vi.fn() },
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/gui/systemBars'), () => ({
    syncSystemBars: vi.fn(),
}) as unknown as typeof import('src/ts/gui/systemBars'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: async () => ({ read: async () => ({ bytes: null, version: null }) }),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import { colorSchemeList, colorSchemePresets, updateColorScheme } from 'src/ts/gui/colorscheme'

let tailwind: ModelSheet
let rules: RuleSet
let el: HTMLElement
// The same control opting in by class (modal and chat buttons) and by attribute (Sidebar buttons, #1046).
const OPT_INS = ['class', 'attribute'] as const
const CLASSES = ['text-textcolor', 'bg-darkbutton', 'hover:bg-borderc']

beforeAll(async () => {
    tailwind = await compileAppStyles(CLASSES)
    rules = compileRules([tailwind])
    el = document.createElement('div')
    document.body.appendChild(el)
}, 120000)

function optIn(how: typeof OPT_INS[number]): void {
    el.className = how === 'class' ? [...CLASSES, 'risu-hover-on-borderc'].join(' ') : CLASSES.join(' ')
    el.toggleAttribute('data-risu-hover-on-borderc', how === 'attribute')
}

afterAll(() => { el.remove() })

function applyScheme(name: string): void {
    h.db.colorSchemeName = name
    document.documentElement.removeAttribute('style')
    updateColorScheme()
}

const hexOf = (value: string | undefined): string => normaliseColours(value ?? '', '#000000ff')
const rgb = (hex8: string) => parseConcrete(hex8.slice(0, 7))!
const paint = (env: { hovered?: Element | null, hoverMedia?: boolean }): Record<string, string> =>
    new CascadeModel(rules, env).painted(el)

describe.each(OPT_INS)('H1: the hovered text reads at 4.5:1 or more on the borderc fill (REPRO), opt-in by %s', (how) => {
    test.each(colorSchemeList)('%s', (name) => {
        optIn(how)
        applyScheme(name)
        const p = paint({ hovered: el, hoverMedia: true })
        const fill = hexOf(p['background-color'])
        expect(fill).toBe(hexOf(colorSchemePresets[name].borderc))
        const text = hexOf(p['color'])
        expect(cr(rgb(text), rgb(fill)), `${name} text ${text} on ${fill}`).toBeGreaterThanOrEqual(4.5)
    })
})

describe.each(OPT_INS)('H2: at rest and on touch the control keeps its text and fill (compatibility guard), opt-in by %s', (how) => {
    test.each(colorSchemeList)('%s', (name) => {
        optIn(how)
        applyScheme(name)
        const scheme = colorSchemePresets[name]
        for (const env of [{}, { hoverMedia: true }, { hovered: el, hoverMedia: false }]) {
            const p = paint(env)
            expect(hexOf(p['color']), `${name} ${JSON.stringify(env)}`).toBe(hexOf(scheme.textcolor))
            expect(hexOf(p['background-color'])).toBe(hexOf(scheme.darkbutton))
        }
    })
})

describe('H3: every Svelte hover:bg-borderc control carries the on-borderc class (sweep guard)', () => {
    const files = ['src/lib/Others/HypaV3Modal.svelte', 'src/lib/Others/HypaV3Modal/modal-summary-item.svelte', 'src/lib/ChatScreens/DefaultChatScreen.svelte']
    test.each(files)('%s', (file) => {
        const tags = readRepoFile(file).match(/class="[^"]*hover:bg-borderc[^"]*"/g) ?? []
        expect(tags.length).toBeGreaterThan(0)
        for (const t of tags) expect(t).toContain('risu-hover-on-borderc')
    })

    // The Sidebar class lists are pinned by its home-landing test, so its buttons opt in by attribute instead.
    test('src/lib/SideBars/Sidebar.svelte', () => {
        const tags = readRepoFile('src/lib/SideBars/Sidebar.svelte').match(/<button[^>]*class="[^"]*hover:bg-borderc[^"]*"[^>]*>/g) ?? []
        expect(tags.length).toBe(2)
        for (const t of tags) expect(t).toContain('data-risu-hover-on-borderc')
    })
})
