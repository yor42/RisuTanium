// The light reference base of a light-only pack, as the judge reads it. The declarations are the ones in
// chat-light-base.css, re-headed as one plain `:root` block: the judge reads `:root` maps, and the attribute selector is
// the app's own. The test suite compares this text with the stylesheet declaration by declaration, so the two cannot
// drift. Imports no module: it is read by the main-thread apply core and by the judge worker, and a validator-derived list
// here is a literal that lightBase.test.ts recomputes from the validator.
//
// The `--pattern-*` labels of the stylesheet are left out: a pack may not set them, so a sheet that names them is refused
// whole. They are CSS-only and need no judgement of their own.
export const LIGHT_BASE_DECLARATIONS: readonly string[] = [
    '--nexus-canvas: #f6f7fb',
    '--nexus-canvas-bloom: transparent',
    '--nexus-canvas-warm: transparent',
    '--nexus-surface: rgb(20 24 48 / 0.04)',
    '--nexus-surface-raised: rgb(20 24 48 / 0.08)',
    '--nexus-surface-flat: #ffffff',
    '--nexus-edge: rgb(20 24 48 / 0.14)',
    '--nexus-edge-strong: rgb(20 24 48 / 0.5)',
    '--nexus-field-border: rgb(var(--nexus-overlay-rgb) / 0.55)',
    '--nexus-text: #1c2140',
    '--nexus-text-secondary: #3d4363',
    '--nexus-text-muted: #4f5577',
    '--color-placeholder: #4f5577',
    '--nexus-accent-rgb: 61 75 168',
    '--nexus-accent: rgb(var(--nexus-accent-rgb))',
    '--nexus-ring: #3d4ba8',
    '--nexus-core-from: #3d4ba8',
    '--nexus-core-to: #2e3a8c',
    '--nexus-danger-rgb: 179 38 60',
    '--nexus-danger: rgb(var(--nexus-danger-rgb))',
    '--nexus-warning-rgb: 135 88 0',
    '--nexus-overlay-rgb: 20 24 48',
    '--alpha-switch-off: 0.55',
    '--color-surface-sheet: #ffffff',
    '--color-surface-toast: #ffffff',
    '--color-scheme: light',
    '--color-surface-bar: #eceef6',
    '--chat-speaker-0: #7a3b12',
    '--chat-speaker-1: #1f3f8a',
    '--chat-speaker-2: #0d5434',
    '--chat-speaker-3: #6b4a00',
    '--chat-speaker-4: #5b2f9e',
    '--chat-speaker-5: #8c1a42',
    '--chat-speaker-6: #0a4f61',
    '--chat-speaker-7: #7a2a8f',
    '--color-scope-character-text: #4b2a8a',
    '--color-scope-character-edge: #7a55d6',
    '--color-scope-character-rgb: 122 85 214',
    '--color-scope-all-text: #7a4a00',
    '--color-scope-all-edge: #c27c00',
    '--color-scope-all-rgb: 194 124 0',
    '--color-hit: #7a4f00',
    '--color-hit-rgb: 255 236 120',
    '--color-hit-bg: rgb(var(--color-hit-rgb) / 0.6)',
    '--color-syntax-keyword: #5b3fa0',
    '--color-surface-kbd: #e3e5ee',
    '--color-key: #ffffff',
    '--color-code-bg-inline: rgb(20 24 48 / 0.07)',
    '--color-code-bg: rgb(20 24 48 / 0.05)',
    '--color-shimmer: rgb(255 255 255 / 0.6)',
    '--color-on-accent: #ffffff',
    '--color-on-avatar: #1c2140',
    '--nexus-warm: #7a3b12',
]

/** Put in front of the pack's canonical chat sheet for the eligibility judgement; the pack's values then win later. */
export const LIGHT_BASE_JUDGE_PREFIX: string = `:root {\n${LIGHT_BASE_DECLARATIONS.map((declaration) => `  ${declaration};`).join('\n')}\n}`

export type LightArea = 'home' | 'settings' | 'studio'

/**
 * The pins of one area's light base, every value opaque (a hex colour, or a channel triplet for an `-rgb` token): the area's
 * colour roles on the chat light base's values with the translucent edge-strong flattened, then the area's other judged
 * colours (the text on a fill, the status marks, the channels its backdrops are tinted from), which the area's own token file
 * defaults to dark-scheme values. {area}-light-base.css declares exactly these; the declarations before them in
 * AREA_LIGHT_DECLARATIONS are the chat light base's names that the area's validator reads.
 */
export const AREA_LIGHT_PINS: Readonly<Record<LightArea, readonly string[]>> = {
    home: [
        '--home-fg: #1c2140',
        '--home-fg-2: #4f5577',
        '--home-canvas: #f6f7fb',
        '--home-surface: #ffffff',
        '--home-surface-raised: #eceef6',
        '--home-selected: #e3e5ee',
        '--home-edge: #3d4ba8',
        '--home-edge-strong: #858896',
        '--home-danger: #b3263c',
        '--home-on-accent: #ffffff',
        '--home-on-edge: #ffffff',
        '--home-drawer-current: #f0f2f7',
        '--home-on-drawer-current: #1c2140',
    ],
    settings: [
        '--settings-canvas: #f6f7fb',
        '--settings-panel: #ffffff',
        '--settings-raised: #eceef6',
        '--settings-selected: #e3e5ee',
        '--settings-hover: #e3e5ee',
        '--settings-focus: #e3e5ee',
        '--settings-on-selected: #1c2140',
        '--settings-text: #1c2140',
        '--settings-text-2: #4f5577',
        '--settings-swatch: #1c2140',
        '--settings-swatch-2: #4f5577',
        '--settings-border-strong: #3d4ba8',
        '--settings-border-subtle: #858896',
        '--settings-danger: #b3263c',
        '--settings-danger-fill: #b3263c',
    ],
    studio: [
        '--studio-fg: #1c2140',
        '--studio-fg-2: #4f5577',
        '--studio-canvas: #f6f7fb',
        '--studio-surface: #ffffff',
        '--studio-surface-raised: #eceef6',
        '--studio-selected: #e3e5ee',
        '--studio-edge: #3d4ba8',
        '--studio-edge-strong: #858896',
        '--studio-danger: #b3263c',
        '--studio-on-danger: #ffffff',
        '--studio-on-warning: #ffffff',
        '--studio-diff-add: #0d5434',
        '--studio-diff-del: #8c1a42',
        '--studio-ok-rgb: 13 84 52',
        '--studio-info-rgb: 31 63 138',
        '--studio-warm-rgb: 122 59 18',
        '--studio-canvas-rgb: 246 247 251',
        '--studio-sheet-rgb: 255 255 255',
        '--studio-row-current: #e3e5ee',
        '--studio-on-row-current: #1c2140',
    ],
}

/** The declarations of an area's light proof: the chat light base's names the area's validator reads, then the area's role pins. */
export const AREA_LIGHT_DECLARATIONS: Readonly<Record<LightArea, readonly string[]>> = {
    home: [...LIGHT_BASE_DECLARATIONS, ...AREA_LIGHT_PINS.home],
    settings: [...LIGHT_BASE_DECLARATIONS, ...AREA_LIGHT_PINS.settings],
    studio: [...LIGHT_BASE_DECLARATIONS, ...AREA_LIGHT_PINS.studio],
}

const prefixOf = (declarations: readonly string[]): string => `:root {\n${declarations.map((declaration) => `  ${declaration};`).join('\n')}\n}`

/** Put in front of an area's canonical sheet for that area's eligibility judgement, as chat's prefix is for chat. */
export const AREA_LIGHT_JUDGE_PREFIX: Readonly<Record<LightArea, string>> = {
    home: prefixOf(AREA_LIGHT_DECLARATIONS.home),
    settings: prefixOf(AREA_LIGHT_DECLARATIONS.settings),
    studio: prefixOf(AREA_LIGHT_DECLARATIONS.studio),
}

/**
 * The popups roles' light pins, every value opaque: overlay-pack-base.css declares exactly these under a light host. The text role is the chat light base's text, the
 * surface roles its sheet, raised and selected fills, the edge roles its ring and its translucent edge-strong flattened onto the sheet, and the danger mark its danger.
 */
export const POPUPS_OVERLAY_LIGHT_PINS: readonly (readonly [string, string])[] = [
    ['--overlay-fg', '#1c2140'],
    ['--overlay-fg-2', '#4f5577'],
    ['--overlay-canvas', '#f6f7fb'],
    ['--overlay-surface', '#ffffff'],
    ['--overlay-surface-raised', '#eceef6'],
    ['--overlay-selected', '#e3e5ee'],
    ['--overlay-edge', '#3d4ba8'],
    ['--overlay-edge-strong', '#858896'],
    ['--overlay-danger', '#b3263c'],
]

/**
 * The tokens of the popups light proof, as the judge reads them: the chat light base's names the popups validator reads, then the nine overlay pins. The judge merges
 * them over the registry's token defaults for a job whose context is `light` only (JudgeJob.context); they are never a text prefix, so the sheet's own text is all
 * Rule SCOPE sees. A literal list: lightBase.test.ts recomputes it from the validator and prints the expected text on a mismatch.
 */
export const POPUPS_LIGHT_TOKENS: readonly (readonly [string, string])[] = [
    ['--nexus-canvas', '#f6f7fb'],
    ['--nexus-canvas-bloom', 'transparent'],
    ['--nexus-canvas-warm', 'transparent'],
    ['--nexus-surface', 'rgb(20 24 48 / 0.04)'],
    ['--nexus-surface-raised', 'rgb(20 24 48 / 0.08)'],
    ['--nexus-surface-flat', '#ffffff'],
    ['--nexus-edge', 'rgb(20 24 48 / 0.14)'],
    ['--nexus-edge-strong', 'rgb(20 24 48 / 0.5)'],
    ['--nexus-field-border', 'rgb(var(--nexus-overlay-rgb) / 0.55)'],
    ['--nexus-text', '#1c2140'],
    ['--nexus-text-secondary', '#3d4363'],
    ['--nexus-text-muted', '#4f5577'],
    ['--color-placeholder', '#4f5577'],
    ['--nexus-accent-rgb', '61 75 168'],
    ['--nexus-accent', 'rgb(var(--nexus-accent-rgb))'],
    ['--nexus-ring', '#3d4ba8'],
    ['--nexus-core-from', '#3d4ba8'],
    ['--nexus-core-to', '#2e3a8c'],
    ['--nexus-danger-rgb', '179 38 60'],
    ['--nexus-danger', 'rgb(var(--nexus-danger-rgb))'],
    ['--nexus-warning-rgb', '135 88 0'],
    ['--nexus-overlay-rgb', '20 24 48'],
    ['--alpha-switch-off', '0.55'],
    ['--color-surface-sheet', '#ffffff'],
    ['--color-surface-toast', '#ffffff'],
    ['--color-scheme', 'light'],
    ['--color-surface-bar', '#eceef6'],
    ['--chat-speaker-0', '#7a3b12'],
    ['--chat-speaker-1', '#1f3f8a'],
    ['--chat-speaker-2', '#0d5434'],
    ['--chat-speaker-3', '#6b4a00'],
    ['--chat-speaker-4', '#5b2f9e'],
    ['--chat-speaker-5', '#8c1a42'],
    ['--chat-speaker-6', '#0a4f61'],
    ['--chat-speaker-7', '#7a2a8f'],
    ['--color-scope-character-text', '#4b2a8a'],
    ['--color-scope-character-edge', '#7a55d6'],
    ['--color-scope-character-rgb', '122 85 214'],
    ['--color-scope-all-text', '#7a4a00'],
    ['--color-scope-all-edge', '#c27c00'],
    ['--color-scope-all-rgb', '194 124 0'],
    ['--color-hit', '#7a4f00'],
    ['--color-hit-rgb', '255 236 120'],
    ['--color-hit-bg', 'rgb(var(--color-hit-rgb) / 0.6)'],
    ['--color-syntax-keyword', '#5b3fa0'],
    ['--color-surface-kbd', '#e3e5ee'],
    ['--color-key', '#ffffff'],
    ['--color-code-bg-inline', 'rgb(20 24 48 / 0.07)'],
    ['--color-code-bg', 'rgb(20 24 48 / 0.05)'],
    ['--color-shimmer', 'rgb(255 255 255 / 0.6)'],
    ['--color-on-accent', '#ffffff'],
    ['--color-on-avatar', '#1c2140'],
    ['--nexus-warm', '#7a3b12'],
    ...POPUPS_OVERLAY_LIGHT_PINS,
]

/** True for a pack whose manifest modes are exactly `['light']`; any other label keeps the dark base. */
export function wantsLightBase(modes: readonly string[]): boolean {
    return modes.length === 1 && modes[0] === 'light'
}
