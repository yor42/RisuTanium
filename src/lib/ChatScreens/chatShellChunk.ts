// The chat shell loads when the first eligible chat opens. A failed load alerts once per attempt; the next attempt imports again.
import { asError, createChunkLoader } from '../../ts/chunkLoader'

export type ChatShellComponent = typeof import('../ChatShell/ChatShell.svelte').default

const shellLoader = createChunkLoader<ChatShellComponent>(async () => (await import('../ChatShell/ChatShell.svelte')).default)

// The alert module is imported on demand: this seam stays a leaf, and the one alert still fires once per failed attempt.
function reportLoadFailure(error: unknown): void {
    void import('../../ts/alert').then(({ alertError }) => alertError(asError(error)))
}

export function loadChatShell(): Promise<ChatShellComponent> {
    return shellLoader.load(reportLoadFailure)
}

export function peekChatShell(): ChatShellComponent | null {
    return shellLoader.peek()
}
