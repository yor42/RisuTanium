import { HOME_MODES, shownModes, type HomeMode, type ModeState } from 'src/ts/storage/homeModes'

/**
 * The modes whose Home content exists. The others are held: listed, inert, tagged "coming later".
 * 'rp' is always built, and adding a mode here requires its HomeShell branch. A mode other than 'rp'
 * is usable only while Utility is available, so a caller that renders Home filters this list
 * through `availableHomeModes`.
 */
export const BUILT_HOME_MODES: readonly HomeMode[] = ['rp', 'hybrid', 'utility']

/**
 * Roleplay only, with no availability. A caller that renders a mode passes `availableHomeModes(...)`
 * instead, so a mode that cannot run is never shown by falling back on a default.
 */
const ROLEPLAY_ONLY: readonly HomeMode[] = ['rp']

/** The built modes that can run now: Roleplay always, every other built mode only while Utility is available. */
export function availableHomeModes(built: readonly HomeMode[], utilityAvailable: boolean): HomeMode[] {
    return built.filter((mode) => mode === 'rp' || utilityAvailable)
}

export type SwitcherEntry = {
    mode: HomeMode
    /** Not built yet: shown disabled with the "coming later" tag. */
    held: boolean
    /** Not built as Home content, but it opens its own screen: shown as an active button; it still renders as a radio option. */
    navigable?: true
    /** The mode whose content Home is showing. */
    current: boolean
}

/** The modes Home lists: the shown ones, plus Roleplay kept while it is the only mode in `built`, which callers filter by availability. */
function listedModes(state: ModeState, built: readonly HomeMode[]): HomeMode[] {
    const shown = shownModes(state)
    const keepRoleplay = built.length === 1 && built[0] === 'rp'
    return HOME_MODES.filter((mode) => shown.includes(mode) || (keepRoleplay && mode === 'rp'))
}

/**
 * The mode Home shows: `selected` when it is listed and built, else the first listed built mode,
 * else Roleplay. Pure: it never writes the stored choice, so a fallback leaves it untouched.
 */
export function resolveHomeMode(
    selected: HomeMode | undefined,
    state: ModeState,
    built: readonly HomeMode[] = ROLEPLAY_ONLY,
): HomeMode {
    const candidates = listedModes(state, built).filter((mode) => built.includes(mode))
    if (selected !== undefined && candidates.includes(selected)) {
        return selected
    }
    return candidates[0] ?? 'rp'
}

/**
 * The switcher's entries, in canonical mode order, from `shownModes` only; the mode fields are
 * never written here.
 *
 * - One shown mode: no switcher (empty list).
 * - While Roleplay is the only built mode, Roleplay stays listed even when `shownModes` omits it,
 *   because its content and entry are all Home has. Hiding Roleplay applies whenever another mode
 *   is built, which for Hybrid means while Utility is available.
 * - A `navigable` mode that is not built is listed as a navigate entry: not held, not current.
 */
export function switcherEntries(
    state: ModeState,
    built: readonly HomeMode[] = ROLEPLAY_ONLY,
    navigable: readonly HomeMode[] = [],
    selected?: HomeMode,
): SwitcherEntry[] {
    const shown = shownModes(state)
    if (shown.length <= 1) {
        return []
    }
    const listed = listedModes(state, built)
    const resolved = resolveHomeMode(selected, state, built)
    const current = listed.includes(resolved) && built.includes(resolved) ? resolved : undefined
    return listed.map((mode) => {
        const opensScreen = !built.includes(mode) && navigable.includes(mode)
        return {
            mode,
            held: !built.includes(mode) && !opensScreen,
            current: mode === current,
            ...(opensScreen ? { navigable: true as const } : {}),
        }
    })
}
