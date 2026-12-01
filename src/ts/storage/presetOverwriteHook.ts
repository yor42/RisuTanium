// A leaf module: it imports nothing, so the save path can call the hook without importing the keep store or the slot sync.
// `saveCurrentPreset` calls it right before it replaces the active slot; the keep store registers its handler at boot.

type BeforeActiveSlotOverwrite = (id: string) => void

let hook: BeforeActiveSlotOverwrite | null = null

/** Registers the handler (or removes it with null). One handler at a time. */
export function setBeforeActiveSlotOverwrite(fn: BeforeActiveSlotOverwrite | null): void {
    hook = fn
}

/** Calls the handler for a non-empty string id. A throw is logged and never reaches the save. */
export function beforeActiveSlotOverwrite(id: unknown): void {
    if (hook === null || typeof id !== 'string' || id === '') {
        return
    }
    try {
        hook(id)
    } catch (error) {
        console.error(error)
    }
}

type PresetSwitchHook = (listFrom: unknown, to: unknown) => void

let switchHook: PresetSwitchHook | null = null

/** Registers the handler for a preset switch (or removes it with null). One handler at a time. */
export function setPresetSwitchHook(fn: PresetSwitchHook | null): void {
    switchHook = fn
}

/** Called by `changeToPreset` with the ids of the outgoing and incoming presets as the list holds them. A throw is logged. */
export function presetSwitching(listFrom: unknown, to: unknown): void {
    if (switchHook === null) {
        return
    }
    try {
        switchHook(listFrom, to)
    } catch (error) {
        console.error(error)
    }
}

type BeforeInactivePresetWrite = (id: string, slot: unknown) => void

let inactiveWriteHook: BeforeInactivePresetWrite | null = null

/** Registers the handler for a Studio write into a preset that is not the active one (or removes it with null). */
export function setBeforeInactivePresetWrite(fn: BeforeInactivePresetWrite | null): void {
    inactiveWriteHook = fn
}

/** Called by the Studio preset adapter before its first assignment into a non-active slot. A throw is logged. */
export function beforeInactivePresetWrite(id: unknown, slot: unknown): void {
    if (inactiveWriteHook === null || typeof id !== 'string' || id === '') {
        return
    }
    try {
        inactiveWriteHook(id, slot)
    } catch (error) {
        console.error(error)
    }
}
