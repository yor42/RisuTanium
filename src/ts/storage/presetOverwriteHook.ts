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
