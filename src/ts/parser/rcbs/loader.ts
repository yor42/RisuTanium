// Lazy loader of the RapidCBS engine chunk.
//
// The engine module (glue and wasm) is only reachable through the dynamic import below, so nothing is fetched while the
// setting is not effective. This file must keep every runtime import of './engine' dynamic; type imports use the
// whole-statement `import type` form, because an inline `import { type X }` stays a side-effect import under
// verbatimModuleSyntax.
//
// `sync` is synchronous and never throws; no render awaits a load. Reset hooks run after the state fields are final and
// must not call `sync`.
type EngineModule = typeof import('./engine')

export type RcbsLoaderState = 'off' | 'loading' | 'ready' | 'failed' | 'tripped'

export type RcbsSettingView = { useExperimental?: boolean; rapidCbsEngine?: boolean }

let state: RcbsLoaderState = 'off'
let lastEffective = false
let gen = 0
let engine: EngineModule | undefined
let dropPending = false
const resetHooks = new Set<() => void>()

export function isRcbsEffective(view?: RcbsSettingView | null): boolean {
    return view?.useExperimental === true && view?.rapidCbsEngine === true
}

export function rcbsLoaderState(): RcbsLoaderState {
    return state
}

export function readyEngine(): EngineModule | undefined {
    return state === 'ready' ? engine : undefined
}

export function onRcbsReset(hook: () => void): () => void {
    resetHooks.add(hook)
    return () => {
        resetHooks.delete(hook)
    }
}

// A drop fails while an init is in flight or a render is busy; the pending flag makes a later sync retry it.
function requestDrop(): void {
    if (!engine) {
        dropPending = false
        return
    }
    dropPending = !engine.dropEngine()
}

function settle(token: number, loaded: boolean): void {
    if (!lastEffective) {
        dropPending = true
    }
    if (dropPending) {
        requestDrop()
    } else if (token === gen && state === 'loading') {
        state = loaded ? 'ready' : 'failed'
    }
}

function startLoad(): void {
    state = 'loading'
    const token = gen
    import('./engine')
        .then((loadedModule) => {
            engine = loadedModule
            return lastEffective ? loadedModule.loadEngine() : undefined
        })
        .then(
            () => settle(token, true),
            () => settle(token, false),
        )
}

export function sync(view?: RcbsSettingView | null): RcbsLoaderState {
    const effective = isRcbsEffective(view)
    let changed = false
    if (effective !== lastEffective) {
        changed = true
        lastEffective = effective
        gen++
        state = 'off'
        dropPending = !effective
    }
    if (dropPending) {
        requestDrop()
    } else if (lastEffective && state === 'off') {
        startLoad()
    }
    if (changed) {
        for (const hook of [...resetHooks]) {
            try {
                hook()
            } catch (error) {
                console.error(error)
            }
        }
    }
    return state
}

// Only a ready engine can trip; the instance is dropped now, or at the next sync when a render is still busy.
export function tripRcbs(): void {
    if (state !== 'ready') {
        return
    }
    state = 'tripped'
    dropPending = true
    requestDrop()
}
