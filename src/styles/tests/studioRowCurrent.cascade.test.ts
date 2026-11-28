// @vitest-environment jsdom
// The selected tree row (MC-5117): with no pack base it paints today's bg-selected and span classes; while a pack base is on, the
// row and every span in it paint the pack's pair (or the base's pins) whichever base, an unselected row is left alone, and a pack
// part rule on the row still wins. The classes are read from TreeRow.svelte and the utilities are compiled Tailwind, so the
// reader's win over them (and over the hover fill) is the shipped one.
import { afterEach, describe, expect, test } from 'vitest'
import { CascadeModel, classCandidates, compileAppStyles, compileRules, readRepoFile as read, type ModelSheet } from './cascadeModel'

const source = read('src/lib/Studio/TreeRow.svelte')
const rowClasses = (/data-part="studio-row"[\s\S]*?class="([^"]*)"/.exec(source)?.[1] ?? '').trim()
const spanClasses = [...source.matchAll(/<span class="([^"]*)"/g)].map((m) => m[1].trim())
const SCHEME: Readonly<Record<string, string>> = { textcolor: '#f8f8f2', textcolor2: '#b8bfd0', bgcolor: '#282a36', darkbg: '#21222c', darkbutton: '#374151', selected: '#44475a', borderc: '#6272a4', darkborderc: '#4b5563', draculared: '#ff5555' }
const PACK = ':root{--studio-row-current:#1a55ba;--studio-on-row-current:#ffffff}'

function setBase(base: string | null, area: string | null): void {
    const root = document.documentElement
    for (const [name, value] of Object.entries(SCHEME)) root.style.setProperty(`--risu-theme-${name}`, value)
    if (base !== null) root.setAttribute('data-theme-pack-base', base)
    if (area !== null) root.setAttribute('data-theme-pack-area', area)
}

afterEach(() => {
    const root = document.documentElement
    root.removeAttribute('data-theme-pack-base')
    root.removeAttribute('data-theme-pack-area')
    root.removeAttribute('style')
})

interface Row { readonly row: string, readonly spans: readonly string[] }
/** The classes of one row and its four spans as TreeRow renders them: selected adds bg-selected and the marker, a "more" row adds text-textcolor2. */
function classesOf(selected: boolean, more: boolean, marker = true): Row {
    const extra = [selected ? 'bg-selected' : '', selected && marker ? 'studio-row-current' : '', more ? 'text-textcolor2' : ''].filter(Boolean)
    return { row: [rowClasses, ...extra].join(' '), spans: spanClasses }
}

async function paint(rows: Row, packCss: string, hover: boolean, rowAttrs = ''): Promise<{ row: { background: string, colour: string }, spans: string[] }> {
    document.body.innerHTML = `<div class="studio-root"><div id="r" ${rowAttrs} class="${rows.row}">${rows.spans.map((classes, i) => `<span id="s${i}" class="${classes}"></span>`).join('')}</div></div>`
    const row = document.getElementById('r') as HTMLElement
    const tailwind = await compileAppStyles(classCandidates(rows.row, ...rows.spans))
    const files = [...read('src/lib/Studio/StudioScreen.svelte').matchAll(/^\s*import\s+'\.\.\/\.\.\/(styles\/[^']+\.css)'\s*$/gm)].map((m) => `src/${m[1]}`)
    const sheets: ModelSheet[] = [tailwind, ...files.map((file) => ({ name: file, css: read(file) })), { name: 'pack', css: packCss }]
    const model = new CascadeModel(compileRules(sheets), hover ? { hovered: row, hoverMedia: true } : {})
    const painted = model.painted(row)
    return { row: { background: painted['background-color'] ?? '', colour: painted.color }, spans: rows.spans.map((_, i) => model.painted(document.getElementById(`s${i}`) as HTMLElement).color) }
}

describe('Studio selected row (CS1, CS2)', () => {
    test('the component carries the classes this file reads', () => {
        expect(rowClasses).toContain('hover:bg-selected')
        expect(spanClasses).toHaveLength(4)
        expect(spanClasses.filter((classes) => classes.includes('text-textcolor2'))).toHaveLength(3)
    })

    test.each([false, true])('CS1 (guard, passes before and after; hovered=%s): with no pack the marked selected row and its spans paint what the same classes without the marker paint', async (hover) => {
        setBase(null, null)
        const marked = await paint(classesOf(true, false), '', hover)
        const today = await paint(classesOf(true, false, false), '', hover)
        expect(marked).toEqual(today)
        expect(marked.row.background).toBe('#44475aff')
        expect(marked.spans[2]).toBe('#b8bfd0ff')
    })

    test.each([['', false], ['', true], ['light', false], ['light', true]] as const)('CS2 (reproducer; fails at the base on the detail and tag spans): base "%s" hovered=%s: the selected row paints the pack fill and every span paints the on-colour', async (base, hover) => {
        setBase(base, 'studio')
        const painted = await paint(classesOf(true, false), PACK, hover)
        expect(painted.row).toEqual({ background: '#1a55baff', colour: '#ffffffff' })
        expect(painted.spans).toEqual(['#ffffffff', '#ffffffff', '#ffffffff', '#ffffffff'])
    })

    test('CS2: a selected "more" row, which has no aria-selected, paints the same pair', async () => {
        setBase('', 'studio')
        const painted = await paint(classesOf(true, true), PACK, false)
        expect(painted.row).toEqual({ background: '#1a55baff', colour: '#ffffffff' })
        expect(painted.spans).toEqual(['#ffffffff', '#ffffffff', '#ffffffff', '#ffffffff'])
    })

    test('CS3 (reproducer; fails at the base): a pack that sets neither role gets the pins, dark and light', async () => {
        setBase('', 'studio')
        const dark = await paint(classesOf(true, false), '', false)
        expect(dark.row).toEqual({ background: '#44475aff', colour: '#f8f8f2ff' })
        expect(dark.spans).toEqual(['#f8f8f2ff', '#f8f8f2ff', '#f8f8f2ff', '#f8f8f2ff'])
        document.documentElement.setAttribute('data-theme-pack-base', 'light')
        const light = await paint(classesOf(true, false), '', false)
        expect(light.row).toEqual({ background: '#e3e5eeff', colour: '#1c2140ff' })
        expect(light.spans).toEqual(['#1c2140ff', '#1c2140ff', '#1c2140ff', '#1c2140ff'])
    })

    test('CS4: an unselected row is left alone by the pack pair', async () => {
        setBase('', 'studio')
        const withPack = await paint(classesOf(false, false), PACK, false)
        setBase(null, null)
        expect(withPack).toEqual(await paint(classesOf(false, false), '', false))
    })

    test('CS5 (guard, passes before and after): a pack part rule on the row still wins over the reader', async () => {
        setBase('', 'studio')
        const painted = await paint(classesOf(true, false), `${PACK}[data-part="studio-row"]{background-color:#123456}`, false, 'data-part="studio-row"')
        expect(painted.row.background).toBe('#123456ff')
    })

    test('CS6 (kills the reader without the base or area guard): an area attribute with no base, or a base of another area, leaves the row on today\'s paint', async () => {
        setBase(null, null)
        const today = await paint(classesOf(true, false, false), '', false)
        setBase(null, 'studio')
        expect(await paint(classesOf(true, false), PACK, false)).toEqual(today)
        setBase('', 'chat')
        expect(await paint(classesOf(true, false), PACK, false)).toEqual(today)
    })
})
