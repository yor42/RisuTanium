// The id of the preset the Studio detail has open, and the write gate a restore closes on it. A leaf: it imports no store
// and no service, so the preset adapter and the restore can both import it without an import cycle.
//
// A restore replaces the preset's content while a form may still hold typed text. It withdraws the open id in the same
// synchronous block as its slot write: the preset's id is then gated, so a write the form's teardown flushes is refused
// and never lands on the restored content. The gate lifts in a task of its own, after the detail's teardown ran, and
// the notice stays up until the detail has handled it.
//
// Only `published` and `notice` are reactive. The gate, the token counter and the latest token are plain variables, so a
// publish never reads what it writes: a publish runs inside the detail's effect, and a read of reactive state there would
// run that effect again.

let published = $state<string | null>(null)
// The id a restore withdrew from the published slot; the detail reads it to clear its selection and say why.
let notice = $state<string | null>(null)
const gated = new Set<string>()
let counter = 0
let current = 0

/** The id of the selected preset while the detail can take writes for it, or null. */
export function openStudioPresetId(): string | null {
    return published
}

/**
 * Sets the published id and returns the token of this publish. A publish neither lifts the gate nor clears the notice,
 * so the detail's own re-publish cannot reopen a write window before the lift task.
 */
export function publishOpenPresetId(id: string | null): number {
    counter += 1
    current = counter
    published = id
    return counter
}

function scheduleLift(): void {
    setTimeout(() => {
        gated.clear()
        notice = null
    }, 0)
}

/** Clears the published id only when `token` is still the latest publish; a gated id lifts after this task. */
export function clearOpenPresetId(token: number): void {
    if (token !== current) return
    published = null
    if (gated.size > 0) scheduleLift()
}

/**
 * Takes the published slot away from `id` when `id` is the published id: it is noted for the detail and gated, so every
 * write to it is refused until the lift. Any other id changes nothing.
 */
export function withdrawOpenPresetId(id: string): void {
    if (published !== id) return
    published = null
    notice = id
    gated.add(id)
}

/** The id a restore withdrew and the detail has not yet handled, or null. */
export function restoredPresetNotice(): string | null {
    return notice
}

/** The detail calls this once it has cleared its selection for the restored preset. */
export function acknowledgeRestoredPreset(): void {
    notice = null
    scheduleLift()
}

/** Whether a write to the preset `id` is refused now. */
export function presetWriteGated(id: string): boolean {
    return gated.has(id)
}

export function resetOpenPresetFormForTests(): void {
    published = null
    notice = null
    gated.clear()
    counter = 0
    current = 0
}
