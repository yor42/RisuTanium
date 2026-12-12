// Leaf: the module-slot lookups, so the risky-flag text does not load the asset setters and the history model.

// Every module slot that holds `id`, stubs included: a stub counts, so an id shared with an unloaded module is shared.
export function moduleSlotsWithId(modules: readonly unknown[] | undefined, id: string): { index: number; module: unknown }[] {
    const slots: { index: number; module: unknown }[] = []
    if (!Array.isArray(modules)) {
        return slots
    }
    modules.forEach((module, index) => {
        if (typeof module === 'object' && module !== null && (module as { id?: unknown }).id === id) {
            slots.push({ index, module })
        }
    })
    return slots
}

// The slot of the first module holding `id` (stubs included), or null when no slot holds it. This is the slot the runtime and the store2 handle `id#0` pick, so Studio edits it and treats every later holder as read-only.
export function firstModuleHolderIndex(modules: readonly unknown[] | undefined, id: string): number | null {
    const holders = moduleSlotsWithId(modules, id)
    return holders.length === 0 ? null : holders[0].index
}
