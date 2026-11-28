// @vitest-environment jsdom
// H-7.3 order semantics for Home: the role defaults (home-roles.css) and the base (home-pack-base.css) both sit at :root
// specificity, so the shell's import order decides. These rows run the shipped order through the cascade model: with no
// area attribute the roles follow the user's scheme; with the base and area=home they are the pinned base; with another
// area the base stays inert; a pack's own :root still wins over the base.
import { afterEach, describe, expect, test } from 'vitest'
import { cr, parseConcrete } from '../../ts/themePack/colour'
import { CascadeModel, classCandidates, compileAppStyles, compileRules, readRepoFile as read, type ModelSheet } from './cascadeModel'

const model = (packCss = ''): CascadeModel => new CascadeModel(compileRules([
    { name: 'home-tokens', css: read('src/styles/home-tokens.css') },
    { name: 'home-roles', css: read('src/styles/home-roles.css') },
    { name: 'home-pack-base', css: read('src/styles/home-pack-base.css') },
    { name: 'pack', css: packCss },
]))

function landing(): HTMLElement {
    const root = document.documentElement
    root.style.setProperty('--risu-theme-textcolor', '#111111')
    root.style.setProperty('--risu-theme-bgcolor', '#eeeeee')
    document.body.innerHTML = '<div class="home-root"><p id="p"></p></div>'
    return document.getElementById('p') as HTMLElement
}

afterEach(() => {
    const root = document.documentElement
    root.removeAttribute('data-theme-pack-base')
    root.removeAttribute('data-theme-pack-area')
    root.removeAttribute('style')
})

describe('Home base cascade', () => {
    test('no pack: the roles follow the user scheme', () => {
        const p = landing()
        expect(model().custom(p, '--home-fg')).toBe('#111111')
        expect(model().custom(p, '--home-canvas')).toBe('#eeeeee')
    })

    test('base with area=home pins the roles whatever the scheme', () => {
        const p = landing()
        document.documentElement.setAttribute('data-theme-pack-base', '')
        document.documentElement.setAttribute('data-theme-pack-area', 'home')
        expect(model().custom(p, '--home-fg')).toBe('#f8f8f2')
        expect(model().custom(p, '--home-canvas')).toBe('#282a36')
    })

    test('base with area=chat leaves Home on the scheme', () => {
        const p = landing()
        document.documentElement.setAttribute('data-theme-pack-base', '')
        document.documentElement.setAttribute('data-theme-pack-area', 'chat')
        expect(model().custom(p, '--home-fg')).toBe('#111111')
    })

    test('a pack :root declaration still beats the base', () => {
        const p = landing()
        document.documentElement.setAttribute('data-theme-pack-base', '')
        document.documentElement.setAttribute('data-theme-pack-area', 'home')
        expect(model(':root{--home-fg:#abcdef}').custom(p, '--home-fg')).toBe('#abcdef')
    })
})

/** The stylesheets HomeShell imports for their side effect, in source order: the order the shipped cascade loads them. */
function shellModel(packCss = ''): CascadeModel {
    const source = read('src/lib/UI/Home/HomeShell.svelte')
    const files = [...source.matchAll(/^\s*import\s+'\.\.\/\.\.\/\.\.\/(styles\/[^']+\.css)'\s*$/gm)].map((m) => `src/${m[1]}`)
    return new CascadeModel(compileRules([...files.map((file) => ({ name: file, css: read(file) })), { name: 'pack', css: packCss }]))
}

describe('Home light base cascade (T34h)', () => {
    const lightHome = (): HTMLElement => {
        const p = landing()
        document.documentElement.setAttribute('data-theme-pack-base', 'light')
        document.documentElement.setAttribute('data-theme-pack-area', 'home')
        return p
    }

    test('HomeShell loads the light base, and after the dark base it overrides', () => {
        const source = read('src/lib/UI/Home/HomeShell.svelte')
        expect(source.indexOf('home-light-base.css')).toBeGreaterThan(source.indexOf('home-pack-base.css'))
    })

    test('T34h (reproducer): base light and area home pin the roles to the light base, not the dark pins', () => {
        const p = lightHome()
        expect(shellModel().custom(p, '--home-fg')).toBe('#1c2140')
        expect(shellModel().custom(p, '--home-canvas')).toBe('#f6f7fb')
        expect(shellModel().custom(p, '--home-on-edge')).toBe('#ffffff')
    })

    test('a dark base keeps the dark pins and a light base on another area leaves Home on the scheme', () => {
        const p = lightHome()
        document.documentElement.setAttribute('data-theme-pack-base', 'dark')
        expect(shellModel().custom(p, '--home-fg')).toBe('#f8f8f2')
        document.documentElement.setAttribute('data-theme-pack-base', 'light')
        document.documentElement.setAttribute('data-theme-pack-area', 'chat')
        expect(shellModel().custom(p, '--home-fg')).toBe('#111111')
    })

    test('a pack :root declaration still beats the light base', () => {
        const p = lightHome()
        expect(shellModel(':root{--home-fg:#abcdef}').custom(p, '--home-fg')).toBe('#abcdef')
    })
})
// The add-character glyph (A15): the button fill is the edge role and the glyph reads --home-on-edge, falling back to the
// inherited colour while no base or pack sets it. The classes are read from the component, so removing the glyph class fails.
describe('Home add-character glyph (TH2, TH3)', () => {
    const source = read('src/lib/Others/CharacterSimpleList.svelte')
    const buttonClass = /<button class="([^"]*bg-borderc[^"]*)"/.exec(source)?.[1] ?? ''
    const glyphClass = /<PlusIcon[^>]*\sclass="([^"]*)"/.exec(source)?.[1] ?? ''

    async function glyphModel(packCss: string): Promise<{ model: CascadeModel, glyph: HTMLElement, button: HTMLElement }> {
        document.body.innerHTML = `<div class="home-root text-textcolor"><button id="b" class="${buttonClass}"><svg id="g" class="${glyphClass}"></svg></button></div>`
        const tailwind = await compileAppStyles([...buttonClass.split(/\s+/), 'text-textcolor', ...glyphClass.split(/\s+/)].filter(Boolean))
        const files = [...read('src/lib/UI/Home/HomeShell.svelte').matchAll(/^\s*import\s+'\.\.\/\.\.\/\.\.\/(styles\/[^']+\.css)'\s*$/gm)].map((m) => `src/${m[1]}`)
        const sheets: ModelSheet[] = [tailwind, ...files.map((file) => ({ name: file, css: read(file) })), { name: 'pack', css: packCss }]
        return { model: new CascadeModel(compileRules(sheets)), glyph: document.getElementById('g') as HTMLElement, button: document.getElementById('b') as HTMLElement }
    }
    const against = (model: CascadeModel, glyph: HTMLElement, button: HTMLElement): number => {
        const fg = parseConcrete(model.painted(glyph).color.slice(0, 7))
        const bg = parseConcrete((model.painted(button)['background-color'] ?? '').slice(0, 7))
        if (fg === null || bg === null) throw new Error(`no colour pair: ${JSON.stringify(model.painted(glyph))} on ${JSON.stringify(model.painted(button))}`)
        return cr(fg, bg)
    }

    test('the component carries the button and glyph classes this test reads', () => {
        expect(buttonClass).not.toBe('')
        expect(glyphClass).toContain('--home-on-edge')
    })

    test('TH2 (reproducer): over a pack whose text equals the scheme text, the glyph reaches 3:1 on the edge fill, on the dark base', async () => {
        document.documentElement.style.setProperty('--risu-theme-textcolor', '#3b3e44')
        document.documentElement.style.setProperty('--risu-theme-borderc', '#6272a4')
        document.documentElement.setAttribute('data-theme-pack-base', 'dark')
        document.documentElement.setAttribute('data-theme-pack-area', 'home')
        const { model, glyph, button } = await glyphModel(':root{--home-edge:#1f4aa8;--home-fg:#3b3e44}')
        expect(against(model, glyph, button)).toBeGreaterThanOrEqual(3)
    })

    test('TH2: and on the light base', async () => {
        document.documentElement.style.setProperty('--risu-theme-textcolor', '#3b3e44')
        document.documentElement.setAttribute('data-theme-pack-base', 'light')
        document.documentElement.setAttribute('data-theme-pack-area', 'home')
        const { model, glyph, button } = await glyphModel(':root{--home-edge:#1f4aa8;--home-fg:#3b3e44}')
        expect(against(model, glyph, button)).toBeGreaterThanOrEqual(3)
    })

    test('TH3 (guard, passes before and after): with no pack the glyph colour is the inherited colour', async () => {
        document.documentElement.style.setProperty('--risu-theme-textcolor', '#3b3e44')
        const { model, glyph, button } = await glyphModel('')
        expect(model.painted(glyph).color).toBe(model.painted(button).color)
        expect(model.painted(glyph).color).toBe('#3b3e44ff')
    })
})

// The current drawer item (MC-5117): with no pack base it paints today's bg-selected/30 and text-textcolor, hovered or not; while a
// pack base is on, the item paints the pack's pair (or the base's pins) whichever base, and a pack part rule on it still wins. The
// classes are read from the component and the utilities are compiled Tailwind, so the reader's win over them is the shipped one.
describe('Home current drawer item (C1-C6)', () => {
    const itemSource = /data-part="home-drawer-item"[\s\S]*?class="([^"{]*)\{item\.current \? '([^']*)'/.exec(read('src/lib/UI/Home/HomeDrawer.svelte'))
    const staticClasses = (itemSource?.[1] ?? '').trim()
    const currentClasses = itemSource?.[2] ?? ''
    const TODAY = currentClasses.split(/\s+/).filter((name) => name !== 'home-drawer-current').join(' ')
    const SCHEME: Readonly<Record<string, string>> = { textcolor: '#f8f8f2', textcolor2: '#b8bfd0', bgcolor: '#282a36', darkbg: '#21222c', darkbutton: '#374151', selected: '#44475a', borderc: '#6272a4', darkborderc: '#4b5563', draculared: '#ff5555' }

    function setBase(base: string | null, area: string | null): void {
        const root = document.documentElement
        for (const [name, value] of Object.entries(SCHEME)) root.style.setProperty(`--risu-theme-${name}`, value)
        if (base !== null) root.setAttribute('data-theme-pack-base', base)
        if (area !== null) root.setAttribute('data-theme-pack-area', area)
    }

    async function paint(classes: string, packCss: string, hover: boolean, attrs = ''): Promise<{ background: string, colour: string }> {
        document.body.innerHTML = `<div class="home-root"><button id="b" ${attrs} class="${classes}"></button></div>`
        const item = document.getElementById('b') as HTMLElement
        const tailwind = await compileAppStyles(classCandidates(classes))
        const files = [...read('src/lib/UI/Home/HomeShell.svelte').matchAll(/^\s*import\s+'\.\.\/\.\.\/\.\.\/(styles\/[^']+\.css)'\s*$/gm)].map((m) => `src/${m[1]}`)
        const sheets: ModelSheet[] = [tailwind, ...files.map((file) => ({ name: file, css: read(file) })), { name: 'pack', css: packCss }]
        const painted = new CascadeModel(compileRules(sheets), hover ? { hovered: item, hoverMedia: true } : {}).painted(item)
        return { background: painted['background-color'] ?? '', colour: painted.color }
    }
    const PACK = ':root{--home-drawer-current:#1a55ba;--home-on-drawer-current:#ffffff}'

    test('the component carries the classes this block reads', () => {
        expect(staticClasses).toContain('hover:bg-selected/50')
        expect(currentClasses.split(/\s+/)).toEqual(expect.arrayContaining(['home-drawer-current', 'bg-selected/30', 'text-textcolor']))
    })

    test.each([false, true])('C1 (guard, passes before and after; hovered=%s): with no pack the marked item paints exactly what the same classes without the marker paint', async (hover) => {
        setBase(null, null)
        const marked = await paint(`${staticClasses} ${currentClasses}`, '', hover)
        const today = await paint(`${staticClasses} ${TODAY}`, '', hover)
        expect(marked).toEqual(today)
        expect(marked.background).not.toBe('')
        expect(marked.background).not.toBe('#00000000')
    })

    test.each([false, true])('C2 (reproducer; fails at the base: it paints the selected/30 value; hovered=%s): under the dark base a pack that sets the pair paints the pair', async (hover) => {
        setBase('', 'home')
        const painted = await paint(`${staticClasses} ${currentClasses}`, PACK, hover)
        expect(painted).toEqual({ background: '#1a55baff', colour: '#ffffffff' })
    })

    test.each([false, true])('C2b: and under the light base (hovered=%s)', async (hover) => {
        setBase('light', 'home')
        const painted = await paint(`${staticClasses} ${currentClasses}`, PACK, hover)
        expect(painted).toEqual({ background: '#1a55baff', colour: '#ffffffff' })
    })

    test('C3 (reproducer; fails at the base): a pack that sets neither role gets the pins, dark and light, opaque', async () => {
        setBase('', 'home')
        expect(await paint(`${staticClasses} ${currentClasses}`, '', false)).toEqual({ background: '#303341ff', colour: '#f8f8f2ff' })
        document.documentElement.setAttribute('data-theme-pack-base', 'dark')
        expect(await paint(`${staticClasses} ${currentClasses}`, '', true)).toEqual({ background: '#303341ff', colour: '#f8f8f2ff' })
        document.documentElement.setAttribute('data-theme-pack-base', 'light')
        expect(await paint(`${staticClasses} ${currentClasses}`, '', false)).toEqual({ background: '#f0f2f7ff', colour: '#1c2140ff' })
    })

    test('C4 (guard, passes before and after): a pack part rule on the item still wins over the reader', async () => {
        setBase('', 'home')
        const painted = await paint(`${staticClasses} ${currentClasses}`, `${PACK}[data-part="home-drawer-item"]{background-color:#123456}`, false, 'data-part="home-drawer-item"')
        expect(painted.background).toBe('#123456ff')
    })

    test('C5 (kills M24): an area attribute with no base leaves the item on today\'s paint', async () => {
        setBase(null, 'home')
        const marked = await paint(`${staticClasses} ${currentClasses}`, PACK, false)
        expect(marked).toEqual(await paint(`${staticClasses} ${TODAY}`, '', false))
    })

    test('C6 (kills M25): a base that belongs to another area leaves the item on today\'s paint, hovered or not', async () => {
        for (const hover of [false, true]) {
            setBase('', 'chat')
            const marked = await paint(`${staticClasses} ${currentClasses}`, PACK, hover)
            expect(marked).toEqual(await paint(`${staticClasses} ${TODAY}`, '', hover))
        }
    })

    test('C7: an unmarked item (not the current one) is never repainted by the reader', async () => {
        setBase('', 'home')
        const other = `${staticClasses} text-textcolor2`
        const withPack = await paint(other, PACK, false)
        setBase(null, null)
        expect(withPack).toEqual(await paint(other, '', false))
    })
})
