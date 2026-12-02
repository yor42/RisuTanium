/**
 * Class-to-scheme mapper for the Iris sheet and card tests. The overlay host maps its colour roles onto the scheme with no pack
 * active, so a rendered element's Tailwind scheme utilities (`bg-darkbg`, `text-textcolor2`, `border-borderc`, `risu-on-selected`)
 * resolve to the built-in scheme values and WCAG ratios follow from the rendered class lists. It models the no-pack mapping only.
 * The presets are read from the source text because `colorschemeCore.ts` pulls the whole app in through an import cycle.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { cr, parseConcrete } from '../../ts/themePack/colour'
import { deriveSchemeRoles } from '../../ts/gui/schemeRoles'
import type { ColorScheme } from '../../ts/gui/colorschemeCore'

export type SchemeColour = 'bgcolor' | 'darkbg' | 'borderc' | 'selected' | 'draculared' | 'textcolor' | 'textcolor2' | 'darkborderc' | 'darkbutton'
export type TextColour = SchemeColour | 'on-selected'

const SCHEME_COLOURS: readonly SchemeColour[] = ['bgcolor', 'darkbg', 'borderc', 'selected', 'draculared', 'textcolor', 'textcolor2', 'darkborderc', 'darkbutton']
const COLOUR_PATTERN = '(bgcolor|darkbg|borderc|selected|draculared|textcolor2|textcolor|darkborderc|darkbutton)'
const FILL = new RegExp(`^bg-${COLOUR_PATTERN}$`)
const TEXT = new RegExp(`^text-${COLOUR_PATTERN}$`)
const EDGE = new RegExp(`^border-${COLOUR_PATTERN}$`)
const SIDE_EDGE = new RegExp(`^border-[sebtxy]-${COLOUR_PATTERN}$`)
// `border`, `border-s-2`, `border-t`: a width utility, never a colour.
const BORDER_WIDTH = /^border(-[sebtxy])?(-\d+)?$/

const SCHEME_KEY: Record<SchemeColour, keyof ColorScheme> = {
    bgcolor: 'bgcolor', darkbg: 'darkbg', borderc: 'borderc', selected: 'selected', draculared: 'draculared',
    textcolor: 'textcolor', textcolor2: 'textcolor2', darkborderc: 'darkBorderc', darkbutton: 'darkbutton',
}

// Vitest runs from the repository root; `import.meta.url` is not a file URL under the jsdom environment.
const ROOT = process.cwd()

export interface SchemeValues {
    name: string
    colours: Record<SchemeColour, string>
    onSelected: string
}

const SCHEME_KEYS = ['bgcolor', 'darkbg', 'borderc', 'selected', 'draculared', 'textcolor', 'textcolor2', 'darkBorderc', 'darkbutton'] as const

function schemeFromBody(body: string): ColorScheme | null {
    const read = (key: string): string | null => body.match(new RegExp(`\\b${key}:\\s*"(#[0-9a-fA-F]{6})"`))?.[1] ?? null
    const values: Partial<Record<(typeof SCHEME_KEYS)[number], string>> = {}
    for (const key of SCHEME_KEYS) {
        const value = read(key)
        if (value === null) return null
        values[key] = value
    }
    const type = body.match(/\btype:\s*'(light|dark)'/)?.[1]
    if (type !== 'light' && type !== 'dark') return null
    return { ...(values as Record<(typeof SCHEME_KEYS)[number], string>), type }
}

/** Every built-in scheme with nine hex colours, by its name in `colorSchemePresets`, plus `defaultColorScheme` as "default". */
export function builtInSchemes(): Record<string, ColorScheme> {
    const text = readFileSync(path.join(ROOT, 'src/ts/gui/colorschemeCore.ts'), 'utf8')
    const result: Record<string, ColorScheme> = {}
    const base = text.match(/defaultColorScheme:\s*ColorScheme\s*=\s*\{([^{}]*)\}/)
    const baseScheme = base ? schemeFromBody(base[1]) : null
    if (baseScheme) result.default = baseScheme
    for (const match of text.matchAll(/"([\w-]+)":\s*\{([^{}]*)\}/g)) {
        const scheme = schemeFromBody(match[2])
        if (scheme) result[match[1]] = scheme
    }
    return result
}

export function schemeValues(name: string, scheme: ColorScheme): SchemeValues {
    const colours = {} as Record<SchemeColour, string>
    for (const colour of SCHEME_COLOURS) colours[colour] = scheme[SCHEME_KEY[colour]] as string
    return { name, colours, onSelected: deriveSchemeRoles(scheme)['on-selected'] }
}

/** The two built-in schemes the acceptance thresholds are stated for: the light preset and the Default dark scheme. */
export function lightAndDefault(): SchemeValues[] {
    const all = builtInSchemes()
    return [schemeValues('light', all.light), schemeValues('default', all.default)]
}

export interface ClassPaint {
    fill: SchemeColour | null
    text: TextColour | null
    /** The colour of a plain `border-<colour>` utility. */
    edgeColour: SchemeColour | null
    /** The colours of side utilities such as `border-s-draculared`. */
    sideColours: SchemeColour[]
    /** Whether any border width utility (`border`, `border-t`, `border-s-4`) is present. */
    hasBorderWidth: boolean
}

/**
 * Reads one element's own scheme classes. A class with a variant prefix (`hover:`, `focus:`, `disabled:`, `placeholder:`) or an arbitrary
 * value is ignored, an opacity suffix is stripped, and only the nine scheme names count as colours, so `text-sm` and `border-s-2` never do.
 */
export function paintOf(el: Element): ClassPaint {
    const paint: ClassPaint = { fill: null, text: null, edgeColour: null, sideColours: [], hasBorderWidth: false }
    for (const raw of (el.getAttribute('class') ?? '').split(/\s+/)) {
        if (raw === '' || raw.includes(':') || raw.includes('[')) continue
        const token = raw.replace(/\/\d+$/, '')
        if (token === 'risu-on-selected') {
            paint.text = 'on-selected'
            continue
        }
        const fill = token.match(FILL)
        if (fill) { paint.fill = fill[1] as SchemeColour; continue }
        const text = token.match(TEXT)
        if (text && paint.text !== 'on-selected') { paint.text = text[1] as SchemeColour; continue }
        const edge = token.match(EDGE)
        if (edge) { paint.edgeColour = edge[1] as SchemeColour; continue }
        const side = token.match(SIDE_EDGE)
        if (side) { paint.sideColours.push(side[1] as SchemeColour); continue }
        if (BORDER_WIDTH.test(token)) paint.hasBorderWidth = true
    }
    return paint
}

/** The nearest `bg-*` at the element or an ancestor; the overlay host paints `bgcolor` when none is found. */
export function surfaceOf(el: Element): SchemeColour {
    for (let node: Element | null = el; node; node = node.parentElement) {
        const fill = paintOf(node).fill
        if (fill) return fill
    }
    return 'bgcolor'
}

/** The surface behind the element: the nearest `bg-*` strictly above it. */
export function surroundOf(el: Element): SchemeColour {
    return el.parentElement ? surfaceOf(el.parentElement) : 'bgcolor'
}

/** The nearest text colour at the element or an ancestor. */
export function textOf(el: Element): TextColour {
    for (let node: Element | null = el; node; node = node.parentElement) {
        const text = paintOf(node).text
        if (text) return text
    }
    return 'textcolor'
}

/** The colour an element's boundary shows: its border colour when a border width is present, else its own fill, else nothing. */
export function edgeOf(el: Element): SchemeColour | null {
    const paint = paintOf(el)
    if (paint.hasBorderWidth) {
        const coloured = paint.edgeColour ?? paint.sideColours[0] ?? null
        if (coloured) return coloured
    }
    return paint.fill
}

function hexOf(values: SchemeValues, colour: TextColour): string {
    return colour === 'on-selected' ? values.onSelected : values.colours[colour]
}

export function ratio(values: SchemeValues, a: TextColour, b: TextColour): number {
    const first = parseConcrete(hexOf(values, a))
    const second = parseConcrete(hexOf(values, b))
    if (!first || !second) throw new Error(`unreadable scheme colour ${a} or ${b} in ${values.name}`)
    return cr(first, second)
}

/** The text colour of an element against its surface. */
export function textRatio(values: SchemeValues, el: Element): number {
    return ratio(values, textOf(el), surfaceOf(el))
}

/** The element's boundary colour against the surface behind it; an element with no boundary colour reports 1. */
export function edgeRatio(values: SchemeValues, el: Element): number {
    const edge = edgeOf(el)
    return edge ? ratio(values, edge, surroundOf(el)) : 1
}

/** Whether the element carries a 44 px height utility. */
export function hasTouchHeight(el: Element): boolean {
    return (el.getAttribute('class') ?? '').split(/\s+/).some((token) => token === 'min-h-11' || token === 'h-11')
}
