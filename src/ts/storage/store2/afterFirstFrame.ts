/**
 * Runs `run` once after the first Home frame has been painted: after two animation frames, then in the task that follows
 * the second one, so the frame's paint is never delayed by `run`. When the page cannot paint (no `requestAnimationFrame`,
 * or a hidden page, where frames are paused) nothing is scheduled and the caller's other triggers apply. This module
 * imports nothing, so a page that never schedules does not load anything for it.
 */

export interface AfterFirstFrameEnv {
    raf?: (callback: () => void) => unknown
    setTimeout?: (callback: () => void, ms: number) => unknown
    hidden?: () => boolean
}

export function scheduleAfterFirstFrame(run: () => void, env: AfterFirstFrameEnv = {}): void {
    const raf = env.raf ?? (typeof requestAnimationFrame === 'function' ? (callback: () => void) => requestAnimationFrame(() => callback()) : undefined)
    const later = env.setTimeout ?? ((callback: () => void, ms: number) => setTimeout(callback, ms))
    const hidden = env.hidden ?? (() => typeof document !== 'undefined' && document.visibilityState === 'hidden')
    if (raf === undefined || hidden()) {
        return
    }
    raf(() => {
        raf(() => {
            later(run, 0)
        })
    })
}
