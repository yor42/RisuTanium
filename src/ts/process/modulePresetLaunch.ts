/**
 * The boot apply of the module presets: once per real launch, never on a reload, a restore or an unknown start.
 *
 * Three facts decide it. The page marker (a `sessionStorage` key) says this page session already decided, so an app reload
 * applies nothing. The launch signal says whether the host started a real launch (a user start) or a restore (an Android
 * saved-instance restore or renderer-loss relaunch, a desktop restart after a backup restore or import). Anything unknown
 * counts as no apply: a wrong apply is silent, has no Undo and loses hand changes, while a wrong non-apply costs one Apply tap.
 * The marker is set for every decision and before any write, so the first boot of a page session that reaches the step
 * decides for the whole session. A page that cannot read or set the marker writes nothing.
 *
 * The result function is injected, so this module does not import the preset format.
 */

export const MODULE_PRESET_LAUNCH_KEY = 'risutanium-module-preset-launch'

export interface LaunchMarkerStore {
    getItem(key: string): string | null
    setItem(key: string, value: string): void
}

export type LaunchSignal = 'launch' | 'restore' | 'unknown'
export type LaunchPlatform = 'android' | 'desktop' | 'other'
export type BootModulePresetOutcome = 'written' | 'none' | 'reload' | 'restore' | 'unknown' | 'no-marker'

/** The page's `sessionStorage`, or null where it cannot be reached. */
export function pageLaunchMarkerStore(): LaunchMarkerStore | null {
    try {
        return globalThis.sessionStorage ?? null
    } catch {
        return null
    }
}

/**
 * The launch signal of a platform. 'other' (the Node server page and the web) has no restart, so every first boot of a page
 * session is a launch and no reader is called. A throwing reader is 'unknown'.
 */
export function launchSignalFor(
    platform: LaunchPlatform,
    readAndroid: () => LaunchSignal,
    readDesktop: () => LaunchSignal,
): LaunchSignal {
    if (platform === 'other') {
        return 'launch'
    }
    try {
        return platform === 'android' ? readAndroid() : readDesktop()
    } catch {
        return 'unknown'
    }
}

export function runBootModulePreset<Host extends { enabledModules: string[] }>(
    host: Host,
    mobile: boolean,
    store: LaunchMarkerStore | null,
    signal: LaunchSignal,
    result: (host: Host, mobile: boolean) => string[] | null,
): BootModulePresetOutcome {
    let present: string | null
    try {
        if (store === null) {
            return 'no-marker'
        }
        present = store.getItem(MODULE_PRESET_LAUNCH_KEY)
    } catch {
        return 'no-marker'
    }
    if (present !== null) {
        return 'reload'
    }
    const next = signal === 'launch' ? result(host, mobile) : null
    try {
        store.setItem(MODULE_PRESET_LAUNCH_KEY, '1')
    } catch {
        return 'no-marker'
    }
    if (signal === 'restore') {
        return 'restore'
    }
    if (signal === 'unknown') {
        return 'unknown'
    }
    if (next === null) {
        return 'none'
    }
    host.enabledModules = next
    return 'written'
}
