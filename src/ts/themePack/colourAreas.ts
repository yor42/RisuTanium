// The per-area colour spec the apply core reads for every screen area (SCREEN_AREAS); this table says how each area is judged and
// painted. Adding a screen area is a table edit here, an entry there and its registry rows (H-7.6).
import { decls } from './csslit'
import { AREA_LIGHT_DECLARATIONS, LIGHT_BASE_DECLARATIONS } from './lightBase'
import type { ScreenArea } from './intake'

export interface ColourAreaSpec {
    readonly area: ScreenArea
    /** The declarations of the area's light base proof, placed before the canonical sheet (see lightProofText); null means the area always sits on the dark base. */
    readonly lightProofDeclarations: readonly string[] | null
    /** Whether a contrast or readability warning on this area's judged sheet can switch the own colours on. */
    readonly triggersOwnColours: boolean
    /** Whether the area's sheet decides the pack's default scheme (MC-3001). */
    readonly defaultScheme: boolean
}

export const COLOUR_AREA_SPECS: Readonly<Record<ScreenArea, ColourAreaSpec>> = {
    chat: { area: 'chat', lightProofDeclarations: LIGHT_BASE_DECLARATIONS, triggersOwnColours: true, defaultScheme: true },
    studio: { area: 'studio', lightProofDeclarations: AREA_LIGHT_DECLARATIONS.studio, triggersOwnColours: true, defaultScheme: false },
    settings: { area: 'settings', lightProofDeclarations: AREA_LIGHT_DECLARATIONS.settings, triggersOwnColours: true, defaultScheme: false },
    home: { area: 'home', lightProofDeclarations: AREA_LIGHT_DECLARATIONS.home, triggersOwnColours: false, defaultScheme: false },
    // Shape and parts only: no colour roles and no light proof, so the area always sits on the dark base.
    manager: { area: 'manager', lightProofDeclarations: null, triggersOwnColours: false, defaultScheme: false },
}

/**
 * The text of an area's light base proof: a `:root` block of the area's light declarations, then the canonical sheet. A declaration
 * is left out when the sheet sets its name in an unconditional, exact top-level `:root` rule, because that rule is as specific as
 * the light base's own `:root:where(...)` rule and later in the tree, so the pack's value is the one the element gets and the
 * base's value never applies. Every other place a sheet can set a name (at-rule context, another selector, a list, a different
 * case) keeps the declaration, so a value that may not win at runtime stays judged. The sheet's own values all stay in the text.
 * The canonical text is the judge's own accepted output, which has no bare at-rule prelude, so the reader cannot throw on it; if it
 * ever did, the throw reaches the pack's own check and the pack is not applied (fail-closed).
 */
export function lightProofText(declarations: readonly string[], canonical: string): string {
    const own = new Set(decls(canonical)
        .filter((decl) => decl.prop.startsWith('--') && !decl.ctx.keyframes && decl.ctx.at.length === 0 && decl.ctx.selector.trim() === ':root')
        .map((decl) => decl.prop))
    const kept = declarations.filter((declaration) => !own.has(declaration.slice(0, declaration.indexOf(':')).trim()))
    return kept.length === 0 ? canonical : `:root {\n${kept.map((declaration) => `  ${declaration};`).join('\n')}\n}\n${canonical}`
}
