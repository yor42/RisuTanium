/**
 * Keeps the native tray menu in step with the page: localized labels and the Home modes on offer. Rust takes the menu
 * only from a ready page, and drops the navigation items again when a new document loads, so this starts after the
 * page reported ready and pushes whenever the labels or the modes change.
 */
import { get } from 'svelte/store'
import { language } from 'src/lang'
import { appIntlTag } from 'src/ts/appIntl.svelte'
import { utilityVisible } from 'src/lib/Utility/utilityGate'
import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
import type { HomeMode } from 'src/ts/storage/homeModes'
import { DBState } from 'src/ts/stores.svelte'
import { setTrayMenu, type TrayMenuSpec } from './desktopShellNative'
import { trayHomeModes } from './trayNavigation'

function modeName(mode: HomeMode): string {
    switch (mode) {
        case 'rp': return language.settingsShellModesNameRp
        case 'hybrid': return language.settingsShellModesNameHybrid
        case 'utility': return language.settingsShellModesNameUtility
    }
}

export function trayMenuSpec(modes: HomeMode[]): TrayMenuSpec {
    return {
        open: language.desktopShellTrayOpen,
        settings: language.settings,
        home: language.home,
        quit: language.desktopShellTrayQuit,
        modes: modes.map((id) => ({ id, label: modeName(id) })),
        // The item shows when Home offers Hybrid: the static part of the compact view's own availability gate.
        quickChat: modes.includes('hybrid') ? language.quickChatCompactLabel : null,
    }
}

/** Starts the push effect for the page's lifetime; the returned function stops it. */
export function startTrayMenuSync(push: (spec: TrayMenuSpec) => Promise<void> = (spec) => setTrayMenu(spec)): () => void {
    return $effect.root(() => {
        $effect(() => {
            // The language table is a plain export; its tag is the reactive signal that it was replaced.
            appIntlTag()
            const spec = trayMenuSpec(trayHomeModes(
                { visibleModes: DBState.db.visibleModes, hideUnusedModes: DBState.db.hideUnusedModes },
                utilityVisible(get(pageStorageModeStore)),
            ))
            void push(spec).catch(console.error)
        })
    })
}
