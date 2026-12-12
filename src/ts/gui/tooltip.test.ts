// @vitest-environment jsdom

/**
 * `tooltipRail`: the tippy instance is built on the first hover or focus of its node, not when the action runs.
 * The real tippy.js runs; nothing is mocked.
 */
import tippy from 'tippy.js'
import { afterEach, describe, expect, test } from 'vitest'
import { setRailTooltipsSuppressed, tooltipRail } from './tooltip'

type TippyHost = HTMLElement & { _tippy?: { state: { isVisible: boolean; isDestroyed: boolean }; props: { touch: unknown; content: unknown; aria: { content: unknown } }; hide(): void } }

const nodes: HTMLElement[] = []

function railNode(): TippyHost {
    const node = document.createElement('button')
    document.body.appendChild(node)
    nodes.push(node)
    return node
}

function tap(): void {
    document.dispatchEvent(new Event('touchstart', { bubbles: true }))
}

// Two mousemoves within 20 ms are how tippy decides touch input has ended.
function resetTouchInput(): void {
    document.dispatchEvent(new Event('mousemove'))
    document.dispatchEvent(new Event('mousemove'))
}
afterEach(() => {
    setRailTooltipsSuppressed(false)
    resetTouchInput()
    for (const node of nodes.splice(0)) {
        (node as TippyHost)._tippy?.hide()
        node.remove()
    }
})

// tippy binds its document touchstart listener when the first instance anywhere is created, and that listener stays
// bound for the page. This describe runs before every other one in the file so the first case still sees the
// listener unbound, as the first tap on a freshly loaded page does.
describe('tooltipRail touch tracking', () => {
    test('(R-F1) a touchstart before the first hover keeps the tooltip closed', () => {
        const node = railNode()
        const action = tooltipRail(node, 'Name')
        tap()
        node.dispatchEvent(new MouseEvent('mouseenter'))
        expect(node._tippy).toBeDefined()
        expect(node._tippy!.state.isVisible).toBe(false)
        action.destroy()
    })

    test('a touchstart before the first focus matches an eagerly built touch-disabled instance', () => {
        const baselineNode = railNode()
        const baseline = tippy(baselineNode, { content: 'Name', touch: false })
        const node = railNode()
        const action = tooltipRail(node, 'Name')
        tap()
        baselineNode.dispatchEvent(new FocusEvent('focus'))
        node.dispatchEvent(new FocusEvent('focus'))
        expect(node._tippy!.state.isVisible).toBe(baseline.state.isVisible)
        expect(node._tippy!.state.isVisible).toBe(false)
        action.destroy()
        baseline.destroy()
    })

    test('a first hover without any touch still shows the tooltip (compatibility guard)', () => {
        const node = railNode()
        const action = tooltipRail(node, 'Name')
        node.dispatchEvent(new MouseEvent('mouseenter'))
        expect(node._tippy!.state.isVisible).toBe(true)
        action.destroy()
    })
})
describe('tooltipRail', () => {
    test('(R) no instance exists before the first interaction', () => {
        const node = railNode()
        const action = tooltipRail(node, 'Name')
        expect(node._tippy).toBeUndefined()
        action.destroy()
    })

    test('the first focus builds the instance with the rail options and shows it', () => {
        const node = railNode()
        const action = tooltipRail(node, 'Name')
        node.dispatchEvent(new FocusEvent('focus'))
        expect(node._tippy).toBeDefined()
        expect(node._tippy!.props.touch).toBe(false)
        expect(node._tippy!.props.aria.content).toBeNull()
        expect(node._tippy!.props.content).toBe('Name')
        expect(node._tippy!.state.isVisible).toBe(true)
        action.destroy()
    })

    test('the first hover builds the instance and shows it, and a later hover builds no second one', () => {
        const node = railNode()
        const action = tooltipRail(node, 'Name')
        node.dispatchEvent(new MouseEvent('mouseenter'))
        const first = node._tippy
        expect(first?.state.isVisible).toBe(true)
        node.dispatchEvent(new MouseEvent('mouseleave'))
        node.dispatchEvent(new MouseEvent('mouseenter'))
        expect(node._tippy).toBe(first)
        action.destroy()
    })

    test('suppression blocks the first show and a later show once it is lifted', () => {
        const node = railNode()
        const action = tooltipRail(node, 'Name')
        setRailTooltipsSuppressed(true)
        node.dispatchEvent(new FocusEvent('focus'))
        expect(node._tippy).toBeDefined()
        expect(node._tippy!.state.isVisible).toBe(false)

        setRailTooltipsSuppressed(false)
        node.dispatchEvent(new FocusEvent('blur'))
        node.dispatchEvent(new FocusEvent('focus'))
        expect(node._tippy!.state.isVisible).toBe(true)
        action.destroy()
    })

    test('suppression hides a tooltip that is already open', () => {
        const node = railNode()
        const action = tooltipRail(node, 'Name')
        node.dispatchEvent(new FocusEvent('focus'))
        expect(node._tippy!.state.isVisible).toBe(true)
        setRailTooltipsSuppressed(true)
        expect(node._tippy!.state.isVisible).toBe(false)
        action.destroy()
    })

    test('an update before the first interaction is the text the first show carries', () => {
        const node = railNode()
        const action = tooltipRail(node, 'Old')
        action.update('New')
        node.dispatchEvent(new FocusEvent('focus'))
        expect(node._tippy!.props.content).toBe('New')
        action.update('Newer')
        expect(node._tippy!.props.content).toBe('Newer')
        action.destroy()
    })

    test('destroy before the first interaction leaves no listener behind', () => {
        const node = railNode()
        const action = tooltipRail(node, 'Name')
        action.destroy()
        node.dispatchEvent(new FocusEvent('focus'))
        node.dispatchEvent(new MouseEvent('mouseenter'))
        expect(node._tippy).toBeUndefined()
    })

    test('destroy after the first interaction destroys the instance and leaves no suppression hook on it', () => {
        const node = railNode()
        const action = tooltipRail(node, 'Name')
        node.dispatchEvent(new FocusEvent('focus'))
        const instance = node._tippy!
        action.destroy()
        expect(instance.state.isDestroyed).toBe(true)
        expect(node._tippy).toBeUndefined()
        expect(() => setRailTooltipsSuppressed(true)).not.toThrow()
    })
})
