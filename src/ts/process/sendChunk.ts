// The send pipeline (process/index.svelte.ts and the modules only it reaches) loads on first use. A type query is not an
// import edge, so this leaf stays free of the pipeline until a caller loads it.
import { createChunkLoader } from '../chunkLoader'

export type SendModule = typeof import('./index.svelte')

const sendLoader = createChunkLoader<SendModule>(() => import('./index.svelte'))

export function loadSendModule(report?: (error: unknown) => void): Promise<SendModule> {
    return sendLoader.load(report)
}

export function peekSendModule(): SendModule | null {
    return sendLoader.peek()
}
