/**
 * Logs every `vite:preloadError` and shows the notice once per install, which in production is once per page load.
 * It never calls `preventDefault`: Vite's `__vitePreload` rethrows only when the event is not default-prevented, so
 * preventing it would make every lazy `import()` resolve `undefined` instead of rejecting.
 */
export function installPreloadErrorAlert(target: EventTarget, show: (message: string) => void): void {
    let shown = false
    target.addEventListener('vite:preloadError', (event) => {
        console.error("Chunk load error detected:", event)
        if (shown) return
        shown = true
        show("The server has been updated or the network connection has been lost. Please refresh the page.")
    })
}
