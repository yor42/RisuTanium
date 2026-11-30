// @vitest-environment happy-dom

/**
 * What `OptionalInput.svelte` writes when its switch is toggled, per input mode, and what it renders for each stored
 * value. Compatibility guard: it passes before and after the component takes its off value and its on values from
 * `oobaBlocks.ts`, because the golden was recorded on the component as it was before the move; it fails if the move
 * changes a written value (`0` for numbers, `false` for booleans, `''` for text, `null` for off) or a rendered control.
 *
 * REAL: the component and its inner inputs. The bound value is a plain accessor pair on the props object.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import OptionalInput from './OptionalInput.svelte'

type Stored = string | number | boolean | null | undefined
type Mode = 'text' | 'number' | 'bool'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

function mountWith(initial: Stored, mode: Mode): { target: HTMLElement, read: () => Stored, writes: Stored[] } {
    let current = initial
    const writes: Stored[] = []
    const props = {
        get value(): Stored { return current },
        set value(next: Stored) { current = next; writes.push(next) },
        numberMode: mode === 'number',
        boolMode: mode === 'bool',
        label: 'field',
    }
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(OptionalInput, { target, props: props as never }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return { target, read: () => current, writes }
}

function toggle(target: HTMLElement): void {
    const box = target.querySelector<HTMLInputElement>('input[type="checkbox"]')
    if (box === null) throw new Error('the switch is missing')
    box.click()
    flushSync()
}

function rendered(target: HTMLElement): { switchOn: boolean, controls: string[] } {
    const box = target.querySelector<HTMLInputElement>('input[type="checkbox"]')
    const controls = Array.from(target.querySelectorAll<HTMLElement>('input:not([type="checkbox"]), button'))
        .map((el) => el instanceof HTMLInputElement ? `input:${el.type}:${el.disabled ? 'disabled' : 'enabled'}` : 'button')
    return { switchOn: box?.checked === true, controls }
}

describe('OptionalInput writes the same on and off values as before', () => {
    const ON_VALUE: Record<Mode, Stored> = { text: '', number: 0, bool: false }

    test.each(['text', 'number', 'bool'] as const)('%s mode: an unset value (null or undefined) switches on to its starting value', (mode) => {
        for (const unset of [null, undefined]) {
            const field = mountWith(unset, mode)
            expect(rendered(field.target).switchOn).toBe(false)
            toggle(field.target)
            expect(field.writes).toEqual([ON_VALUE[mode]])
            expect(field.read()).toBe(ON_VALUE[mode])
        }
    })

    test.each([
        ['text', ''],
        ['text', 'abc'],
        ['number', 0],
        ['number', 7.5],
        ['bool', false],
        ['bool', true],
    ] as const)('%s mode: a stored %j switches off to null, and back on to the starting value', (mode, stored) => {
        const field = mountWith(stored, mode)
        expect(rendered(field.target).switchOn).toBe(true)
        toggle(field.target)
        expect(field.writes).toEqual([null])
        expect(field.read()).toBeNull()
        toggle(field.target)
        expect(field.writes).toEqual([null, ON_VALUE[mode]])
    })

    test('the rendered controls per stored value', () => {
        const seen: Record<string, ReturnType<typeof rendered>> = {}
        const cases: Array<[string, Stored, Mode]> = [
            ['null-text', null, 'text'],
            ['undefined-number', undefined, 'number'],
            ['empty-text', '', 'text'],
            ['number', 3, 'number'],
            ['bool-true', true, 'bool'],
            ['bool-false', false, 'bool'],
        ]
        for (const [name, stored, mode] of cases) {
            seen[name] = rendered(mountWith(stored, mode).target)
        }
        expect(seen).toEqual({
            'null-text': { switchOn: false, controls: ['input:text:disabled'] },
            'undefined-number': { switchOn: false, controls: ['input:text:disabled'] },
            'empty-text': { switchOn: true, controls: ['input:text:enabled'] },
            number: { switchOn: true, controls: ['input:number:enabled'] },
            'bool-true': { switchOn: true, controls: ['button', 'button'] },
            'bool-false': { switchOn: true, controls: ['button', 'button'] },
        })
    })
})
