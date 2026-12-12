import { language } from 'src/lang'

/**
 * The renderer stack (markdown-it, KaTeX, the stylesheet scoper) lives in `parserRender.ts`, which is loaded by `import()`
 * only. This eager module owns that load: one shared import, a sticky failure reported once, and a reactive version that
 * moves when the stack becomes available.
 */
export type RendererModule = typeof import('./parserRender')
export type RendererLoader = () => Promise<RendererModule>

/** A sync renderer entry point was reached before the stack loaded. It never yields markup built without the stack. */
export class RendererNotReadyError extends Error {
    constructor() {
        super('The markdown renderer is not loaded yet.')
        this.name = 'RendererNotReadyError'
    }
}

/** The renderer chunk failed to load. The failure is already reported to the person, so catching sites stay quiet. */
export class RendererUnavailableError extends Error {
    constructor(cause: unknown) {
        super('The markdown renderer could not be loaded.', { cause })
        this.name = 'RendererUnavailableError'
    }
}

export function isRendererUnavailable(error: unknown): error is RendererUnavailableError {
    return error instanceof RendererUnavailableError
}

const realLoader: RendererLoader = () => import('./parserRender')
const realReload = () => location.reload()

let loader: RendererLoader = realLoader
let reload: () => void = realReload
let loaded: RendererModule | null = null
let inflight: Promise<RendererModule> | null = null
let failure: RendererUnavailableError | null = null
let version = $state(0)

/** The loaded stack, or null while it is not loaded. Sync and untracked. */
export function loadedRenderer(): RendererModule | null {
    return loaded
}

/** A reactive read: a derived or effect that read it re-runs when the stack becomes available. */
export function rendererVersion(): number {
    return version
}

/** The sticky failure, if the load failed. */
export function rendererFailure(): RendererUnavailableError | null {
    return failure
}

/**
 * Starts the load once and shares it. A failure is sticky: it is reported once, every later call rejects at once with the
 * same error, and nothing is imported or reported again. The person's retry reloads the page, because a chunk URL that
 * failed may stay cached as failed within this page life.
 */
export function ensureRenderer(): Promise<RendererModule> {
    if (failure !== null) {
        return Promise.reject(failure)
    }
    if (loaded !== null) {
        return Promise.resolve(loaded)
    }
    inflight ??= start()
    return inflight
}

function start(): Promise<RendererModule> {
    return new Promise<RendererModule>((resolve) => resolve(loader())).then((module) => {
        loaded = module
        version++
        return module
    }, (cause: unknown) => {
        failure = new RendererUnavailableError(cause)
        console.error(cause)
        void reportFailure()
        throw failure
    })
}

// Not awaited by the rejection: rows stay empty while the confirm is open. Cancel leaves the failure in place.
async function reportFailure(): Promise<void> {
    try {
        const { alertConfirm } = await import('../alert')
        if (await alertConfirm(language.chatShellLoadFailed + ' ' + language.chatShellRetry)) {
            reload()
        }
    } catch (error) {
        console.error(error)
    }
}

/** Replaces the loader (or restores the real one with null) and forgets every state, including a failure. */
export function setRendererLoaderForTests(replacement: RendererLoader | null): void {
    loader = replacement ?? realLoader
    loaded = null
    inflight = null
    failure = null
    version = 0
}

/** Replaces the page reload the retry runs (or restores the real one with null). */
export function setRendererReloadForTests(replacement: (() => void) | null): void {
    reload = replacement ?? realReload
}