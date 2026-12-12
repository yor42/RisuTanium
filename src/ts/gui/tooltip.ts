import tippy, { type Instance } from 'tippy.js'
import 'tippy.js/dist/tippy.css';
import 'tippy.js/themes/translucent.css';

export function tooltip(node:HTMLElement, tip:string) {
    const instance = tippy(node, {
        content: tip,
        animation: 'fade',
        arrow: true,
        theme: 'translucent',
    })
    return {
        update(newTip: string) {
            instance.setContent(newTip)
        },
        destroy() {
            instance.destroy()
        }
    };
}

export function tooltipRight(node:HTMLElement, tip:string) {
    const instance = tippy(node, {
        content: tip,
        animation: 'fade',
        arrow: true,
        placement: 'right',
        theme: 'translucent',
    })
    return {
        update(newTip: string) {
            instance.setContent(newTip)
        },
        destroy() {
            instance.destroy()
        }
    };
}

let railTooltipsSuppressed = false
const railTooltips = new Set<Instance>()

/**
 * While a press or drag is running on the sidebar rail, its tooltips stay closed and any
 * open one is hidden, so a long-press or a drag never has a tooltip over the avatars.
 */
export function setRailTooltipsSuppressed(suppressed: boolean) {
    railTooltipsSuppressed = suppressed
    if (suppressed) {
        for (const instance of railTooltips) {
            instance.hide()
        }
    }
}

let touchTrackingReady = false

/**
 * tippy tracks touch input through a document listener it binds when its first instance is created, and
 * `touch: false` only holds once that listener has seen a touchstart. Rail instances are created lazily, after the
 * first tap's touchstart, so one throwaway instance on a detached element binds the listener up front. The
 * listener is global and stays bound after the instance is destroyed.
 */
function ensureTouchTracking() {
    if (touchTrackingReady) {
        return
    }
    touchTrackingReady = true
    tippy(document.createElement('div'), { content: '' }).destroy()
}

/** A `tooltipRight` for the sidebar rail: not shown on touch, and closed during a press or drag. */
export function tooltipRail(node:HTMLElement, tip:string) {
    ensureTouchTracking()
    let content = tip
    let instance: Instance | null = null
    // The instance is built on the first hover or focus, so a rail entry that is never pointed at costs no tippy
    // setup at mount. The triggering event is replayed once the instance listens, so the first hover or focus goes
    // through tippy's own trigger handling (touch, delay, onShow) exactly as a later one does.
    const create = (event: Event) => {
        if (instance !== null) {
            return
        }
        node.removeEventListener('mouseenter', create)
        node.removeEventListener('focus', create)
        instance = tippy(node, {
            content,
            animation: 'fade',
            arrow: true,
            placement: 'right',
            theme: 'translucent',
            touch: false,
            // The focus target already carries the name as its aria-label, so the tooltip adds no aria-describedby.
            aria: { content: null },
            onShow: () => {
                if (railTooltipsSuppressed) {
                    return false
                }
            },
        })
        railTooltips.add(instance)
        node.dispatchEvent(event.type === 'focus' ? new FocusEvent('focus') : new MouseEvent('mouseenter'))
    }
    node.addEventListener('mouseenter', create)
    node.addEventListener('focus', create)
    return {
        update(newTip: string) {
            content = newTip
            instance?.setContent(newTip)
        },
        destroy() {
            node.removeEventListener('mouseenter', create)
            node.removeEventListener('focus', create)
            if (instance !== null) {
                railTooltips.delete(instance)
                instance.destroy()
                instance = null
            }
        }
    };
}
