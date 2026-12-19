// The theme-pack safety validator (UI-S6 stage 1): the reference validator of docs/design rewritten without a file system,
// plus the pack rules the maintainer decided for the app (MC-1351 bundled fonts and images only, MC-1354 the size warning,
// MC-1549 sizes the checks can measure, MC-2542 font families: unbundled ones warn, symbol fonts are refused, MC-1564 to MC-1568 the pack normal form).
// Nothing in the app installs or applies a pack yet; a later stage should load this module lazily and run it off the main
// thread or in slices, because a large pack takes a noticeable time to judge.
import { chatLiveChainErrors, lintPack as lintChat, normalise, type LintError, type LintResult } from './engine'
import { effectsPass, extractKeyframes } from './effects'
import { extractFontFaces, type FontFaceExtraction } from './fontFace'
import { pushUnique, splitFindings } from './failclosed'
import { packSizeWarning, type PackSizeVerdict } from './packSize'
import { lintHome } from './registries/home'
import { lintManager } from './registries/manager'
import { lintPopups, POPUPS_REGISTRY } from './registries/popups'
import { POPUPS_LIGHT_TOKENS } from './lightBase'
import { lint5b } from './registries/settings5b'
import { lintPack as lintStudio } from './registries/studio'
import { APP_TOKEN_FILES } from './appThemeNames'
import { canonicalStylesheet, type ResourceSpan } from './canonical'
import { chainWidthWarnings, coverageWarnings } from './engineWarnings'
import { cascadePass } from './cascade'
import { outerShadowPass } from './outerShadow'
import { scopePass } from './scope'
import { structurePass } from './structure'
import { readAppValues, valueRulesPass } from './valueRules'
import { DARK_BASE_TOKENS, DOCS_ONLY_NAMES } from './darkBase'
import { SETTINGS_LINT_REGISTRY } from './registries/settings5b'

export type { LintError, LintResult } from './engine'
export type { ResourceSpan } from './canonical'
export type { PackSizeVerdict } from './packSize'
export { PACK_SIZE_WARN_BYTES } from './packSize'

export type ThemeArea = 'chat' | 'settings' | 'studio' | 'home'
/** The reference-parity list: the reference validator has no popups lint, so popups is judged only through judgeAreaSheet and the judge worker. */
export const THEME_AREAS: readonly ThemeArea[] = ['chat', 'settings', 'studio', 'home']
/** Every area judgeAreaSheet judges: the reference areas, the popups area and the manager area (shape and parts only, no reference lint). */
export type JudgedArea = ThemeArea | 'popups' | 'manager'
const JUDGED_AREAS: readonly JudgedArea[] = [...THEME_AREAS, 'popups', 'manager']

/** The reference lint of each area: the registry its newest page set is judged with (docs/design/theme/checks/lib.mjs); popups is judged with the registry built from the popups census. */
export const AREA_LINT: Readonly<Record<JudgedArea, (css: string, name: string) => LintResult>> = {
    chat: (css, name) => lintChat(css, name),
    settings: (css, name) => lint5b(css, name),
    studio: (css, name) => lintStudio(css, name),
    home: (css, name) => lintHome(css, name),
    popups: (css, name) => lintPopups(css, name),
    manager: (css, name) => lintManager(css, name),
}

/**
 * What a judge job may state about how its sheet is read: `light` reads a popups sheet over the light host, so the popups roles' defaults are the light pins. It sets
 * only the token defaults the engine pass resolves against; it never changes what a sheet may declare (Rule SCOPE) or which values are legal (the value rules).
 */
export type JudgeContext = 'light'

const POPUPS_LIGHT_REGISTRY = { ...POPUPS_REGISTRY, tokens: [...(POPUPS_REGISTRY.tokens ?? []), ...POPUPS_LIGHT_TOKENS] }
const lintPopupsLight = (css: string, name: string): LintResult => lintChat(css, name, POPUPS_LIGHT_REGISTRY)

/**
 * The input stream a browser actually tokenises (CSS Syntax, "preprocessing the input stream"): CR LF, CR and FF become
 * LF and NUL becomes U+FFFD. Every pass judges this text, so no character the browser rewrites can make the validator
 * read a different stylesheet (a CR after a hex escape or inside a string would otherwise hide a rule). The browser
 * applies the same preprocessing to the original, so the original can be applied as it is.
 */
export function preprocessCss(css: string): string {
    return css.replace(/\r\n|\r|\f/g, '\n').replace(/\u0000/g, '\ufffd')
}

const appValueCache = new Map<JudgedArea, Map<string, string[]>>()
/** The names each area's value rules refuse a read of unless the sheet sets them: only the reference token files define them (darkBase.ts). */
const DOCS_ONLY_SETS: Record<string, ReadonlySet<string>> = Object.fromEntries(Object.entries(DOCS_ONLY_NAMES).map(([a, l]) => [a, new Set(l)]))
type Overlay = readonly (readonly [string, string])[]
const darkValueCache = new Map<JudgedArea, Map<string, string[]>>()
/** The value rules' env for the dark judgement: each overlay name reads the single value the dark base declares (aliases kept in var() form). */
function darkValues(area: JudgedArea, overlay: Overlay): Map<string, string[]> {
    if (!overlay.length) return appValues(area)
    let v = darkValueCache.get(area)
    if (!v) { v = new Map(appValues(area)); for (const [n, x] of overlay) v.set(n, [x.toLowerCase()]); darkValueCache.set(area, v) }
    return v
}
/** The engine lint with the overlay merged over the area's registry tokens, so a name the pack leaves unset is judged at the value the dark base paints. AREA_LINT itself stays the bare engine lint. */
function darkLint(area: JudgedArea, css: string, name: string, overlay: Overlay): LintResult {
    if (area === 'home') return lintHome(css, name, overlay)
    if (area === 'studio') return lintStudio(css, name, undefined, overlay)
    if (area === 'settings') return lintChat(css, name, { ...SETTINGS_LINT_REGISTRY, tokens: new Map([...(SETTINGS_LINT_REGISTRY.tokens ?? []), ...overlay]) })
    return AREA_LINT[area](css, name)
}
function appValues(area: JudgedArea): Map<string, string[]> {
    let values = appValueCache.get(area)
    if (!values) { values = readAppValues(APP_TOKEN_FILES[area]); appValueCache.set(area, values) }
    return values
}

/**
 * Judges one area's stylesheet of a pack. The preprocessed text is tokenised under the strict profile (canonical.ts),
 * which also judges every resource it names; the other passes read its canonical text, in which the reference engine's
 * patterns and the browser agree. The statement structure and case-significant spans are judged on that text before the
 * @font-face blocks leave it (structure.ts); top-level @font-face blocks are judged on their own, then the top-level @keyframes pack-*
 * blocks and the bounded effect declarations on an eligible subject leave the text (effects.ts: every refusal it does not lift stays the lint's), the rest goes to the
 * area's reference lint unchanged, and the value rules (valueRules.ts) then judge it with the area's app tokens. The
 * families the pack registers (this sheet's, plus `packFamilies` from its other sheets) are the only non-generic ones
 * a font-family may name without a warning: any other name warns, except a symbol font, which is refused (MC-2542). A chat or Studio stylesheet that all of these accept is then judged by Rule S
 * (cascade.ts, the colour pairs the stylesheet's blocks can combine) and Rule SCOPE (scope.ts, what it can reach), and
 * then by Rule E-2 (outerShadow.ts, a 64 px total reach limit on outer and inset shadows). Warnings never enter the result returned here. A contrast, readability or layout finding is a note: it is returned in `result.notes` with its `rule`, never changes `result.ok`, and does not stop the later passes.
 */
export function lintAreaPack(area: ThemeArea, source: string, name = '', packFamilies?: ReadonlySet<string>): LintResult {
    return judgeSheet(area, source, name, packFamilies).result
}

/** An @font-face block taken out of the canonical text, with its offsets in that text. */
export type FontFaceBlock = FontFaceExtraction['blocks'][number]

/** One area's stylesheet as the validator read it: the verdict and the canonical text the verdict was judged on, with the locations in that text. */
export interface AreaSheetJudgement {
    result: LintResult
    /** The canonical text every offset below indexes; empty when the sheet could not be checked. */
    canonical: string
    /** Every resource the sheet names, in text order. Complete when `result.ok`. */
    resources: readonly ResourceSpan[]
    /** The top-level @font-face blocks, in text order. */
    fontFaceBlocks: readonly FontFaceBlock[]
    /** Notes the install shows under its outcome; they never change result.ok. The value rules' warnings come first, then the engine-side ones, which exist only for a chat or Studio sheet with no errors (chat-width warnings only for chat). */
    warnings: readonly LintError[]
}

export interface PackSheetsJudgement {
    ok: boolean
    areas: Partial<Record<JudgedArea, AreaSheetJudgement>>
}

const COULD_NOT_CHECK_REASON = 'the stylesheet could not be checked (the checks stopped on it)'

/**
 * Judges one area's stylesheet exactly as lintAreaPack does and also returns the canonical text and the resource and
 * @font-face locations in it. A stylesheet on which the checks throw is refused, never thrown on: the verdict is
 * `ok: false` with one error and no locations.
 */
export function judgeAreaSheet(area: JudgedArea, source: string, packFamilies?: ReadonlySet<string>, name = '', context?: JudgeContext): AreaSheetJudgement {
    try {
        return judgeSheet(area, source, name, packFamilies, context)
    } catch {
        return { result: { ok: false, errors: [{ selector: '(stylesheet)', prop: '', why: COULD_NOT_CHECK_REASON }], name }, canonical: '', resources: [], fontFaceBlocks: [], warnings: [] }
    }
}

/**
 * Judges every stylesheet of a pack, each with only the font families its own @font-face blocks register: an area that
 * names a family another area registers gets a warning (MC-1609, MC-2542). This is stricter than validateThemePack, which pools
 * the families of all areas.
 */
export function judgePackSheets(files: Partial<Record<JudgedArea, string>>): PackSheetsJudgement {
    const areas: Partial<Record<JudgedArea, AreaSheetJudgement>> = {}
    let ok = true
    for (const area of JUDGED_AREAS) {
        const css = files[area]
        if (css === undefined) continue
        const judged = judgeAreaSheet(area, css, undefined, area)
        areas[area] = judged
        if (!judged.result.ok) ok = false
    }
    return { ok, areas }
}

function judgeSheet(area: JudgedArea, source: string, name: string, packFamilies: ReadonlySet<string> | undefined, context?: JudgeContext): AreaSheetJudgement {
    const canonical = canonicalStylesheet(preprocessCss(source))
    const structure = structurePass(canonical.text)
    const fonts = extractFontFaces(canonical.text, normalise)
    const keyframes = extractKeyframes(fonts.remainder, area)
    const effects = effectsPass(area, keyframes.remainder, keyframes.names)
    // Every pass below reads the text without the @font-face blocks, the @keyframes pack-* blocks and the effect declarations the effects pass claimed.
    const body = effects.remainder
    // The plain (dark) judgement resolves an unset name against the dark pack base; the popups light job carries its own light registry and takes no overlay.
    const overlay: Overlay = context === undefined ? DARK_BASE_TOKENS[area] : []
    const engine = context === 'light' && area === 'popups' ? lintPopupsLight(body, name) : overlay.length ? darkLint(area, body, name, overlay) : AREA_LINT[area](body, name)
    const ownFamilies = new Set([...fonts.families, ...(packFamilies ?? [])])
    const values = valueRulesPass(body, { ownFamilies, app: darkValues(area, overlay), source: canonical.text, undefinedNames: DOCS_ONLY_SETS[area] })
    const extra: LintError[] = [...canonical.errors, ...structure, ...fonts.errors, ...keyframes.errors, ...values.errors]
    const seen = new Set(engine.errors.map((e) => `${e.selector}|${e.prop}|${e.why}`))
    const errors = [...engine.errors]
    for (const e of extra) {
        const key = `${e.selector}|${e.prop}|${e.why}`
        if (!seen.has(key)) { seen.add(key); errors.push(e) }
    }
    // A note (a finding with a `rule`) never refuses a sheet and never counts in the gates below: only a refusal does. A refusal is never tagged.
    const notes: LintError[] = []
    const seenNotes = new Set<string>()
    pushUnique(notes, seenNotes, engine.notes ?? [])
    pushUnique(notes, seenNotes, values.notes)
    const route = (found: readonly LintError[]): void => {
        const tagged: LintError[] = []
        splitFindings(found, errors, tagged)
        pushUnique(notes, seenNotes, tagged)
    }
    // Rule S and Rule SCOPE judge a stylesheet the passes above accept; a stylesheet refused for another reason reports those reasons first.
    if (!errors.length) route([...cascadePass(area, body, overlay), ...scopePass(area, body, fonts.families)])
    // The live chat shell is judged only on a sheet every pass above accepted, so a Rule S or SCOPE refusal never gains a geometry error.
    if (area === 'chat' && !errors.length) route(chatLiveChainErrors(body))
    // Rule E-2 (outerShadow.ts) runs last, on a sheet every pass above accepted, so a refused sheet never gains or loses a reason.
    if ((area === 'chat' || area === 'studio') && !errors.length) route(outerShadowPass(area, body))
    // The effects warnings are added whatever the verdict; the engine-side warnings below read only a sheet that every pass above accepted. A throw adds no warning: a warning must never change a verdict or turn lintAreaPack into a refusal.
    const warnings: LintError[] = [...values.warnings, ...effects.warnings]
    if ((area === 'chat' || area === 'studio') && !errors.length) {
        try {
            const known = new Set(values.warnings.map((w) => `${w.selector}|${w.prop}|${w.why}`))
            const found = [...coverageWarnings(area, body), ...(area === 'chat' ? chainWidthWarnings(body) : [])]
            for (const w of found) if (!known.has(`${w.selector}|${w.prop}|${w.why}`)) warnings.push(w)
        } catch { /* no engine-side warning */ }
    }
    return { result: notes.length ? { ok: errors.length === 0, errors, notes, name } : { ok: errors.length === 0, errors, name }, canonical: canonical.text, resources: canonical.resources, fontFaceBlocks: fonts.blocks, warnings }
}

export interface ThemePackInput {
    /** The pack's stylesheet for each area it themes. */
    files: Partial<Record<ThemeArea, string>>
    /** The uncompressed size of the whole pack: its stylesheets and every bundled asset. */
    totalBytes: number
}

export interface ThemePackVerdict {
    ok: boolean
    areas: Partial<Record<ThemeArea, LintResult>>
    size: PackSizeVerdict
}

/** Judges every area stylesheet of a pack; the size warning never changes `ok`. Font families count pack-wide. */
export function validateThemePack(input: ThemePackInput): ThemePackVerdict {
    const areas: Partial<Record<ThemeArea, LintResult>> = {}
    let ok = true
    const packFamilies = new Set<string>()
    for (const area of THEME_AREAS) {
        const css = input.files[area]
        if (css === undefined) continue
        for (const family of extractFontFaces(canonicalStylesheet(preprocessCss(css)).text, normalise).families) packFamilies.add(family)
    }
    for (const area of THEME_AREAS) {
        const css = input.files[area]
        if (css === undefined) continue
        const result = lintAreaPack(area, css, area, packFamilies)
        areas[area] = result
        if (!result.ok) ok = false
    }
    return { ok, areas, size: packSizeWarning(input.totalBytes) }
}
