// @vitest-environment jsdom

/**
 * The tool approval dialog's keyboard, screen-reader and 360 px rules. jsdom cannot measure layout, so the wrapping and
 * overflow rules are asserted as class names and the accessibility rules as attributes; whether text really wraps at
 * 360 px is not exercised here.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import { language } from 'src/lang'
import type { ToolApprovalView } from 'src/ts/alert'
import ToolApprovalPrompt from '../ToolApprovalPrompt.svelte'

const LONG = 'x'.repeat(500)

const VIEW: ToolApprovalView = {
    server: 'internal:workspace',
    action: [{ text: 'delete workspace file (' }, { text: 'a.txt', path: true }, { text: ')' }],
    summary: LONG,
    instructionTarget: false,
    offerAlways: true,
    offerServer: true,
    replacement: LONG,
}

const mountedTargets: HTMLElement[] = []
const mountedInstances: unknown[] = []

function mountPrompt(view: ToolApprovalView = VIEW, messageId = 'tool-message'): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    mountedInstances.push(mount(ToolApprovalPrompt, { target, props: { view, messageId, onanswer: () => { } } }))
    flushSync()
    return target
}

afterEach(async () => {
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => { })
    }
    mountedTargets.splice(0).forEach(target => target.remove())
    document.body.replaceChildren()
})

describe('ToolApprovalPrompt accessibility and narrow screens', () => {
    test('the server div and the allow-server button carry different attributes', () => {
        const target = mountPrompt()

        expect(target.querySelectorAll('[data-tool-approval-server]')).toHaveLength(1)
        expect(target.querySelector('[data-tool-approval-server]')?.tagName).toBe('DIV')
        const allowServer = target.querySelector('[data-tool-approval-allow-server]')
        expect(allowServer?.tagName).toBe('BUTTON')
        expect(allowServer?.textContent?.trim()).toBe(language.toolApprovalAllowServer)
    })

    test('the scrolling body is a focusable labelled region whose name is text inside it', () => {
        const body = mountPrompt().querySelector('[data-tool-approval-body]')!

        expect(body.getAttribute('tabindex')).toBe('0')
        expect(body.getAttribute('role')).toBe('region')
        const label = body.querySelector('[data-tool-approval-body-label]')!
        expect(body.getAttribute('aria-labelledby')).toBe(label.id)
        expect(label.id).not.toBe('')
        expect(label.textContent).toBe(language.toolApprovalDetails)
        expect(label.className).toContain('sr-only')
        expect(language.toolApprovalDetails).toBe('Details of the tool call')
    })

    test('the expand button controls the body by an id derived from the message id', () => {
        const target = mountPrompt()
        const body = target.querySelector('[data-tool-approval-body]')!
        const expand = target.querySelector('[data-tool-approval-expand]')!

        expect(body.id).not.toBe('')
        expect(body.id).toContain('tool-message')
        expect(body.id).not.toBe('tool-message')
        expect(expand.getAttribute('aria-controls')).toBe(body.id)
    })

    test('the body ids of two prompts differ', () => {
        const first = mountPrompt(VIEW, 'one').querySelector('[data-tool-approval-body]')!.id
        const second = mountPrompt(VIEW, 'two').querySelector('[data-tool-approval-body]')!.id

        expect(first).not.toBe(second)
    })

    test('long unbroken strings can wrap and flex children can shrink', () => {
        const target = mountPrompt()
        const wraps = (selector: string) => target.querySelector(selector)!.className

        expect(wraps('[data-tool-approval-body]')).toContain('min-w-0')
        for (const selector of ['[data-tool-approval-server]', '[data-tool-approval-action]', '[data-tool-approval-summary]', '[data-tool-approval-replacement]']) {
            expect(wraps(selector)).toContain('[overflow-wrap:anywhere]')
            expect(wraps(selector)).toContain('min-w-0')
        }
    })

    test('the buttons keep their 44 px targets', () => {
        const target = mountPrompt()
        const buttons = [...target.querySelectorAll('button')]

        expect(buttons.length).toBeGreaterThanOrEqual(4)
        for (const button of buttons) {
            expect(button.className).toContain('min-h-[44px]')
        }
    })
})
