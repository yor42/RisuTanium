/**
 * The in-use registry of resident modules. A holder keeps a module's object across an await or a UI lifetime, so the
 * module must not be swapped back to its stub while the hold is open. Counts are per module id: a duplicate id is one
 * entry, which only makes the exclusion wider. This file imports nothing, so any layer can take a hold.
 */
const holds = new Map<string, number>()
let generation = 0

/** Opens one hold on `id`. The returned release is idempotent: a second call changes nothing. */
export function holdModule(id: string): () => void {
    holds.set(id, (holds.get(id) ?? 0) + 1)
    const taken = generation
    let released = false
    return () => {
        if (released) {
            return
        }
        released = true
        if (taken !== generation) {
            return
        }
        const left = (holds.get(id) ?? 0) - 1
        if (left > 0) {
            holds.set(id, left)
        } else {
            holds.delete(id)
        }
    }
}

/** True while at least one hold on `id` is open. */
export function moduleHeld(id: string): boolean {
    return holds.has(id)
}

/** Test seam: drops every hold; a release handed out earlier changes nothing afterwards. */
export function resetModuleHoldsForTest(): void {
    holds.clear()
    generation++
}
