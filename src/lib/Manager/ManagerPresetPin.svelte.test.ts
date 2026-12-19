// @vitest-environment jsdom

/**
 * The manager's connection pin and sampler controls edit the stored preset in place. (R) = regression reproducer for the
 * rules the controls must keep: a pick writes the id and the label, "Use global setting" deletes the keys (never writes
 * `''` or `undefined`), an unknown key survives every edit, and a missing or mismatched pin shows its state.
 *
 * REAL: both components, the form controls, the pin judgement. MOCKED: `DBState` (a `$state` object, as the page holds it).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { TaskPreset } from 'src/ts/process/utility/taskPreset'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

import { LLMFormat } from 'src/ts/model/types'
import { DBState } from 'src/ts/stores.svelte'
import ManagerPresetConnection from './ManagerPresetConnection.svelte'
import ManagerPresetSamplers from './ManagerPresetSamplers.svelte'

type Stored = TaskPreset & { futureKey?: { n: number[] } }

const mounted: Array<{ instance: object, target: HTMLElement }> = []
const proxyConn = { id: 'c1', name: 'Main proxy', provider: 'reverse_proxy', key: 'sk-test-AAAA', url: 'https://p.invalid/v1' }
const otherConn = { id: 'c2', name: 'Second proxy', provider: 'reverse_proxy', key: 'sk-test-BBBB', url: 'https://q.invalid/v1' }

const stored = (): Stored => (DBState.db.taskPresets as Stored[])[0]

function open(component: typeof ManagerPresetConnection | typeof ManagerPresetSamplers, preset: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): HTMLElement {
    DBState.db = {
        taskPresets: [{ id: 'a', name: 'one', instructions: 'x', model: 'reverse_proxy', futureKey: { n: [1, 2] }, ...preset }],
        connections: [proxyConn, otherConn], customAPIFormat: LLMFormat.OpenAICompatible, customProxyRequestModel: 'global-m',
        ...extra,
    } as never
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(component, { target, props: { preset: stored() } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const byId = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const buttonWithText = (root: HTMLElement, text: string) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)!

function pick(select: HTMLSelectElement, value: string): void {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

beforeEach(() => {
    document.body.innerHTML = ''
})

afterEach(() => {
    for (const entry of mounted.splice(0)) {
        unmount(entry.instance)
        entry.target.remove()
    }
})

describe('ManagerPresetConnection', () => {
    test('T2.17 (R): picking a connection writes the id and its name, and keeps an unknown key', () => {
        const root = open(ManagerPresetConnection)
        expect(byId(root, 'manager-preset-connection-global')).not.toBeNull()

        pick(root.querySelector('select')!, 'c1')

        expect(stored().connectionId).toBe('c1')
        expect(stored().connectionLabel).toBe('Main proxy')
        expect(stored().futureKey).toEqual({ n: [1, 2] })
    })

    test('T2.17b (R): Use global setting deletes the four pin keys and writes neither an empty id nor undefined', () => {
        const root = open(ManagerPresetConnection, { connectionId: 'c1', connectionLabel: 'Main proxy', proxyRequestModel: 'm', proxyFormat: LLMFormat.Anthropic })

        buttonWithText(root, 'Use global setting').click()
        flushSync()

        for (const key of ['connectionId', 'connectionLabel', 'proxyRequestModel', 'proxyFormat']) {
            expect(Object.hasOwn(stored(), key)).toBe(false)
        }
        expect(stored().futureKey).toEqual({ n: [1, 2] })
    })

    test('T2.17c (R): a removed connection shows the missing state with its saved label and keeps the proxy fields', () => {
        const root = open(ManagerPresetConnection, { connectionId: '', connectionLabel: 'Old proxy', proxyRequestModel: 'm' })

        expect(byId(root, 'manager-preset-connection-missing')!.textContent).toContain('Old proxy')
        expect(stored().proxyRequestModel).toBe('m')
        pick(root.querySelector('select')!, 'c2')
        expect(stored().connectionId).toBe('c2')
        expect(stored().proxyRequestModel).toBe('m')
    })

    test('T2.17d (R): the request model and format controls show only for a pinned proxy and write only on edit', () => {
        const unpinned = open(ManagerPresetConnection)
        expect(unpinned.querySelector('input[type="text"]')).toBeNull()

        const root = open(ManagerPresetConnection, { connectionId: 'c1' })
        const input = root.querySelector<HTMLInputElement>('input[type="text"]')!
        expect(input.placeholder).toBe('global-m')
        expect(Object.hasOwn(stored(), 'proxyRequestModel')).toBe(false)
        input.value = 'typed'
        input.dispatchEvent(new Event('input', { bubbles: true }))
        expect(stored().proxyRequestModel).toBe('typed')
        input.value = ''
        input.dispatchEvent(new Event('input', { bubbles: true }))
        expect(Object.hasOwn(stored(), 'proxyRequestModel')).toBe(false)
        pick(root.querySelectorAll('select')[1], String(LLMFormat.Anthropic))
        expect(stored().proxyFormat).toBe(LLMFormat.Anthropic)
    })

    test('T2.17f (R): a pin under a global format that cannot be pinned still shows the request model and format controls, and picking an allowed format clears the mismatch', () => {
        const root = open(ManagerPresetConnection, {}, { customAPIFormat: LLMFormat.OpenAIResponseAPI })
        pick(root.querySelector('select')!, 'c1')
        expect(byId(root, 'manager-preset-connection-mismatch')).not.toBeNull()
        expect(root.querySelectorAll('select').length).toBe(2)
        expect(root.querySelector('input[type="text"]')).not.toBeNull()
        expect(stored().connectionId).toBe('c1')

        pick(root.querySelectorAll('select')[1], String(LLMFormat.Anthropic))

        expect(stored().proxyFormat).toBe(LLMFormat.Anthropic)
        expect(stored().connectionId).toBe('c1')
        expect(byId(root, 'manager-preset-connection-mismatch')).toBeNull()
    })

    test('T2.17g (R): a stored format outside the allowed list shows the mismatch and the controls with a way back to global', () => {
        const root = open(ManagerPresetConnection, { connectionId: 'c1', proxyFormat: LLMFormat.VertexAIGemini, proxyRequestModel: 'm' })

        expect(byId(root, 'manager-preset-connection-mismatch')).not.toBeNull()
        expect(root.querySelectorAll('select').length).toBe(2)
        buttonWithText(root, 'Use global setting').click()
        flushSync()
        expect(Object.hasOwn(stored(), 'proxyFormat')).toBe(false)
        expect(Object.hasOwn(stored(), 'connectionId')).toBe(false)
    })

    test('T2.17h (R): changing the request model never rewrites the pin or the format', () => {
        const root = open(ManagerPresetConnection, { connectionId: 'c1', connectionLabel: 'Main proxy', proxyFormat: LLMFormat.Anthropic })
        const input = root.querySelector<HTMLInputElement>('input[type="text"]')!
        input.value = 'other'
        input.dispatchEvent(new Event('input', { bubbles: true }))
        expect(stored().connectionId).toBe('c1')
        expect(stored().connectionLabel).toBe('Main proxy')
        expect(stored().proxyFormat).toBe(LLMFormat.Anthropic)
    })

    test('T2.17e (R): a non-pinnable model shows the global-only note and a stored pin shows the mismatch with a way out', () => {
        const root = open(ManagerPresetConnection, { model: 'gpt4o' })
        expect(byId(root, 'manager-preset-connection-provider')).not.toBeNull()
        expect(root.querySelector('select')).toBeNull()

        const pinned = open(ManagerPresetConnection, { model: 'gpt4o', connectionId: 'c1' })
        expect(byId(pinned, 'manager-preset-connection-mismatch')).not.toBeNull()
        buttonWithText(pinned, 'Use global setting').click()
        flushSync()
        expect(Object.hasOwn(stored(), 'connectionId')).toBe(false)
    })
})

describe('ManagerPresetSamplers', () => {
    const checkboxes = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))

    test('T2.18b (R): a row leaves Use global at the configured value, clamps an entry, and deletes its key when set back', () => {
        const root = open(ManagerPresetSamplers, {}, { top_p: 0.8 })
        expect(Object.hasOwn(stored(), 'topP')).toBe(false)

        checkboxes(root)[0].click()
        flushSync()
        expect(stored().topP).toBe(0.8)

        const input = root.querySelector<HTMLInputElement>('input[type="number"]')!
        input.value = '9'
        input.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(stored().topP).toBe(1)
        expect(stored().futureKey).toEqual({ n: [1, 2] })

        checkboxes(root)[0].click()
        flushSync()
        expect(Object.hasOwn(stored(), 'topP')).toBe(false)
    })

    test('T2.18c (R): a blank number entry leaves the stored value alone', () => {
        const root = open(ManagerPresetSamplers, { topP: 0.4 })

        const input = root.querySelector<HTMLInputElement>('input[type="number"]')!
        input.value = ''
        input.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()

        expect(stored().topP).toBe(0.4)
    })

    test('T2.18d (R): the thinking selects write only a value the format accepts', () => {
        const root = open(ManagerPresetSamplers, { thinkingType: 'off' })

        pick(root.querySelector('select')!, 'budget')
        expect(stored().thinkingType).toBe('budget')
        pick(root.querySelector('select')!, 'nonsense')
        expect(stored().thinkingType).toBe('budget')
    })
})
