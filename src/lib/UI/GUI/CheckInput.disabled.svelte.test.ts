// @vitest-environment jsdom

/**
 * `CheckInput.svelte` takes an optional `disabled`: the checkbox is disabled, a click fires no `onChange`, and the label
 * shows the not-allowed state. Without the prop nothing changes.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import CheckInput from './CheckInput.svelte'

interface Mounted { target: HTMLElement, app: Record<string, unknown> }
let mounted: Mounted[] = []

function render(props: Record<string, unknown>): { target: HTMLElement, input: HTMLInputElement } {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(CheckInput as never, { target, props: { check: false, ...props } }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return { target, input: target.querySelector<HTMLInputElement>('input[type="checkbox"]')! }
}

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('CheckInput disabled', () => {
    test('regression reproducer: disabled disables the checkbox and a click fires no onChange', () => {
        const onChange = vi.fn()
        const { target, input } = render({ name: 'Locked', disabled: true, check: true, onChange })
        expect(input.disabled).toBe(true)
        input.click()
        flushSync()
        expect(onChange).not.toHaveBeenCalled()
        expect(input.checked).toBe(true)
        const label = target.querySelector('label')!
        expect(label.className).toContain('cursor-not-allowed')
        expect(label.className).toContain('opacity-60')
    })

    test('compatibility guard: without the prop the checkbox is enabled and a click fires onChange', () => {
        const onChange = vi.fn()
        const { target, input } = render({ name: 'Open', onChange })
        expect(input.disabled).toBe(false)
        input.click()
        flushSync()
        expect(onChange).toHaveBeenCalledTimes(1)
        expect(onChange).toHaveBeenCalledWith(true)
        expect(target.querySelector('label')!.className).not.toContain('cursor-not-allowed')
    })
})
