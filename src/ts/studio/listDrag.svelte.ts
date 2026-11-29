import { startDragSession, type DragSession } from '../chatShell/dragSession'

/**
 * The pointer drag of a Studio list, generic over the dragged source `S` and the drop target `D` the owner
 * resolves from the pointer. A thin reactive wrapper over `startDragSession`: capture sits on the scroller, so a
 * row recycled out of the window does not end the drag, and only the recorded pointer release commits.
 *
 * The owner supplies the resolution (`resolveDrop`, which must tolerate rows that are not mounted) and the
 * write (`commit`). What `active` shows is what `commit` receives: both come from the same `resolveDrop` result.
 */

export interface ListDragState<S, D> {
    source: S
    /** Null while the pointer is over no drop target. */
    drop: D | null
}

export interface ListDragOptions<S, D> {
    scroller(): HTMLElement | null
    resolveDrop(clientY: number, source: S): D | null
    sameDrop(a: D | null, b: D | null): boolean
    /** Runs once per release over a drop, after `active` is cleared. */
    commit(source: S, drop: D): void
}

export interface ListDrag<S, D> {
    readonly active: ListDragState<S, D> | null
    /** False, with no side effect on the event, when a drag cannot start. */
    start(event: PointerEvent, source: S): boolean
    /** Ends a live drag without writing; harmless when none is live. */
    abort(): void
}

export function createListDrag<S, D>(options: ListDragOptions<S, D>): ListDrag<S, D> {
    let active = $state.raw<ListDragState<S, D> | null>(null)
    let session: DragSession | null = null

    // Escape belongs to the drag while it lives: a layer further out (the Studio screen closes its sheets on Escape)
    // must not see it. The session aborts on its own listener, which runs on the same target and phase.
    function swallowEscape(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.stopPropagation()
        }
    }

    function start(event: PointerEvent, source: S): boolean {
        if (active !== null || !event.isPrimary || event.button !== 0) {
            return false
        }
        const scroller = options.scroller()
        if (scroller === null) {
            return false
        }
        event.preventDefault()
        active = { source, drop: options.resolveDrop(event.clientY, source) }
        window.addEventListener('keydown', swallowEscape, { capture: true })
        session = startDragSession(scroller, event, {
            onpoint(clientY) {
                if (active === null) {
                    return
                }
                const drop = options.resolveDrop(clientY, source)
                if (!options.sameDrop(active.drop, drop)) {
                    active = { source, drop }
                }
            },
            onend(kind) {
                window.removeEventListener('keydown', swallowEscape, { capture: true })
                const last = active
                active = null
                session = null
                if (kind === 'commit' && last !== null && last.drop !== null) {
                    options.commit(last.source, last.drop)
                }
            },
        })
        return true
    }

    return {
        get active() {
            return active
        },
        start,
        abort() {
            session?.abort()
        },
    }
}
