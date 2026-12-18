import { untrack } from 'svelte'
import { packBaseTone, type SchemeTone } from '../gui/surfaceTone'
import { ownColours } from './ownColours.svelte'

/**
 * The surface gate: a theme pack's sheet may be on only while the screen it was judged against is shown, and at most
 * one sheet is ever on. A screen declares itself while mounted (`declareSurface`); App masks the declaration per area with its
 * own cover (`screenMasked`). The gate switches only the `media` attribute of the elements the apply code registered, never a document
 * query, so a `style[data-theme-pack]` rendered by card or model HTML is never touched. While a registered sheet is on,
 * the gate also marks the document root (`data-theme-pack-base`) and sets the base tone, in the same call as the media,
 * so the tokens the pack does not set resolve to the base it was judged against instead of the user's colour scheme.
 */

/** The areas a sheet can be gated to. Registered elements of any other area are never switched on. */
export type GatedArea = 'chat' | 'studio' | 'settings' | 'home' | 'manager'

/** The screens in the order they win when more than one is declared and unmasked: settings > studio > manager > chat > home. */
const PRECEDENCE: readonly GatedArea[] = ['settings', 'studio', 'manager', 'chat', 'home']

let generation = 0
let installed = false
let masked: (area: GatedArea) => boolean = () => false
let stopRoot: (() => void) | null = null
const declared: Record<GatedArea, number> = { chat: 0, studio: 0, settings: 0, home: 0, manager: 0 }
// A null base marks shape mode: the element is on, but no fixed base applies.
// `themed` is whether the element's written text carries a declaration. An `overlay` entry is a popups sheet: it is on only
// over a themed screen element, and its base is always null.
interface RegistryEntry { area: string, base: SchemeTone | null, themed: boolean, overlay?: 'colour' | 'shape' }
const registry = new Map<HTMLStyleElement, RegistryEntry>()
// Declarations change this signal; the gate effect reads it. It is written under `untrack` so a caller that declares
// from inside its own `$effect` never reads what it writes.
let version = $state(0)

function bumpVersion(): void {
    untrack(() => { version += 1 })
}

/** A counted declaration that `area` is mounted. The returned release is idempotent. */
export function declareSurface(area: GatedArea): () => void {
    const owner = generation
    let released = false
    declared[area] += 1
    bumpVersion()
    return () => {
        if (released) return
        released = true
        // A release that outlives a test reset belongs to a count that no longer exists.
        if (owner !== generation) return
        declared[area] -= 1
        bumpVersion()
    }
}

/**
 * Whether App's current screen state hides `area`'s sheet. Chat and Home sit under Settings and Studio. Studio is hidden while
 * Settings is open or Studio is closed, so the chat and studio masks are exclusive: exactly one of `studioOpen` and
 * `!studioOpen` holds, and a late release of a closing Studio can never turn its sheet on. Settings is hidden while it is
 * closed and while the own colours are on (`ownColours.on`): the own-colour Settings is never painted over by a pack sheet.
 * The manager covers chat and Home like Studio does, so while it is open their sheets are masked. Its own sheet is hidden
 * while it is closed and while Settings or Studio sits over it (ManagerCover keeps it mounted underneath).
 */
export function screenMasked(area: GatedArea, open: { settingsOpen: boolean, studioOpen: boolean, managerOpen?: boolean }): boolean {
    if (area === 'settings') return !open.settingsOpen || ownColours.on
    if (area === 'studio') return open.settingsOpen || !open.studioOpen
    if (area === 'manager') return open.managerOpen !== true || open.settingsOpen || open.studioOpen
    return open.settingsOpen || open.studioOpen || open.managerOpen === true
}

/** The highest-precedence screen that is declared and not masked, or null (no gate installed, nothing declared, or all masked). At most one sheet is on. */
export function shownScreen(): GatedArea | null {
    void version
    if (!installed) return null
    for (const area of PRECEDENCE) {
        if (declared[area] > 0 && !masked(area)) return area
    }
    return null
}

/**
 * The root attribute that selects the pack's fixed base. Present exactly while a registered element with a base is on
 * (colour mode); its value is empty for the dark base and `light` for the light base. An element registered with a null
 * base (shape mode) sets neither the attribute nor the base tone.
 */
const BASE_ATTRIBUTE = 'data-theme-pack-base'
/**
 * The root attribute that names the area of the element that is on with a base. It is set and removed together with
 * BASE_ATTRIBUTE, so an area's own base block can select it (`:root:where([data-theme-pack-base][data-theme-pack-area="home"])`)
 * while the presence-only chat blocks keep matching on the base attribute alone. Only a screen area in colour mode is
 * registered with a base, so the value is always such an area.
 */
const AREA_ATTRIBUTE = 'data-theme-pack-area'

/**
 * Sets each registered element on exactly when its area is the shown surface, and marks the document root and the
 * base tone while one is on. The registry decides, never a document query.
 */
export function syncThemePackMedia(): void {
    const shown = shownScreen()
    let on = false
    let base: SchemeTone = 'dark'
    let baseArea = ''
    // The shown screen's own element decides its popups overlay: none when that screen applies nothing, the colour variant
    // when it paints its colour variant, the shape variant otherwise. An overlay never sets the base or the tone.
    let target: RegistryEntry | null = null
    for (const entry of registry.values()) {
        if (entry.overlay === undefined && entry.area === shown) {
            target = entry
            break
        }
    }
    for (const [element, entry] of registry) {
        const wanted = (entry.overlay === undefined
            ? entry.area === shown
            : target !== null && target.themed && entry.overlay === (target.base !== null ? 'colour' : 'shape')) ? 'all' : 'not all'
        if (wanted === 'all' && entry.overlay === undefined && entry.base !== null) {
            on = true
            base = entry.base
            baseArea = entry.area
        }
        if (element.getAttribute('media') !== wanted) element.setAttribute('media', wanted)
    }
    const root = document.documentElement
    const value = base === 'light' ? 'light' : ''
    if (on) {
        if (root.getAttribute(BASE_ATTRIBUTE) !== value) root.setAttribute(BASE_ATTRIBUTE, value)
        if (root.getAttribute(AREA_ATTRIBUTE) !== baseArea) root.setAttribute(AREA_ATTRIBUTE, baseArea)
    }
    else {
        if (root.hasAttribute(BASE_ATTRIBUTE)) root.removeAttribute(BASE_ATTRIBUTE)
        if (root.hasAttribute(AREA_ATTRIBUTE)) root.removeAttribute(AREA_ATTRIBUTE)
    }
    packBaseTone.set(on ? base : null)
}

/** Installs the gate once; `maskedNow` is App's per-area mask, read by the gate effect. */
export function installThemePackGate(maskedNow: (area: GatedArea) => boolean): void {
    if (installed) return
    installed = true
    masked = maskedNow
    stopRoot = $effect.root(() => {
        $effect(() => {
            syncThemePackMedia()
        })
    })
}

/** Registers a stylesheet element the apply code created; the returned function unregisters it on removal. A null base is shape mode. */
export function registerThemePackElement(element: HTMLStyleElement, area: string, base: SchemeTone | null = 'dark', themed: boolean = true): () => void {
    registry.set(element, { area, base, themed })
    return () => { registry.delete(element) }
}

/** Registers a popups sheet element of one variant; it is on only while the shown screen's own element is themed and in that variant. */
export function registerThemePackOverlay(element: HTMLStyleElement, variant: 'colour' | 'shape'): () => void {
    registry.set(element, { area: 'popups', base: null, themed: true, overlay: variant })
    return () => { registry.delete(element) }
}

/** Re-registers a registered element under another base (colour mode or shape mode) and, when given, `themed`; the caller then syncs the gate. */
export function setThemePackElementBase(element: HTMLStyleElement, base: SchemeTone | null, themed?: boolean): void {
    const entry = registry.get(element)
    if (entry !== undefined) {
        registry.set(element, { ...entry, base, themed: themed ?? entry.themed })
    }
}

/** Test seam: drops the gate, the declarations and the registry so a later mount starts clean. */
export function resetThemePackGateForTests(): void {
    stopRoot?.()
    stopRoot = null
    installed = false
    masked = () => false
    declared.chat = 0
    declared.studio = 0
    declared.settings = 0
    declared.home = 0
    declared.manager = 0
    registry.clear()
    document.documentElement.removeAttribute(BASE_ATTRIBUTE)
    document.documentElement.removeAttribute(AREA_ATTRIBUTE)
    packBaseTone.set(null)
    generation += 1
    untrack(() => { version = 0 })
}
