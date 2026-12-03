import { isScrolledToBottom } from '../../ts/chatShell/bottomAnchor'

/**
 * Keeps a scrolling list on its newest line while its own box shrinks (a soft keyboard, a row appearing under it).
 * A reader who scrolled up is never moved: the pin follows only while the list rests at its end, and reaching the end again re-pins.
 * Returns the disposer that detaches every listener.
 */
export function pinListToEnd(host: HTMLElement): () => void {
    let pinned = true
    let lastHeight = host.clientHeight
    const onScroll = () => { pinned = isScrolledToBottom(host) }
    const pin = () => { host.scrollTop = host.scrollHeight - host.clientHeight }
    const onResize = () => {
        const height = host.clientHeight
        const shrank = height < lastHeight
        lastHeight = height
        if (pinned && shrank) pin()
    }
    host.addEventListener('scroll', onScroll)
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(onResize)
        observer.observe(host)
    }
    // Browsers that do not resize the layout viewport for a keyboard only change the visual viewport.
    const viewport = typeof window !== 'undefined' ? window.visualViewport : null
    const onViewport = () => { if (pinned) pin() }
    viewport?.addEventListener('resize', onViewport)
    return () => {
        host.removeEventListener('scroll', onScroll)
        observer?.disconnect()
        viewport?.removeEventListener('resize', onViewport)
    }
}
