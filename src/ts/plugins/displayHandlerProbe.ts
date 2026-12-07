// Whether a plugin display handler is registered. The plugin module registers the probe; the chat surface reads it. A leaf
// module with no imports, so neither side's import graph grows. Until a probe is registered the answer is yes, which only costs rebuilds.
const alwaysPresent = (): boolean => true

let probe: () => boolean = alwaysPresent

/** The plugin module registers how to ask whether any plugin display handler exists. */
export function setDisplayHandlerProbe(next: () => boolean): void {
    probe = next
}

/** Test-only: back to the safe default. */
export function resetDisplayHandlerProbe(): void {
    probe = alwaysPresent
}

export function displayHandlersPresent(): boolean {
    return probe()
}
