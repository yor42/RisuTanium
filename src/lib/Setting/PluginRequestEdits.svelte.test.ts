// @vitest-environment jsdom

/** The request-edit checkbox: it asks with the warning, stores a yes for the shown script only, and a no leaves it off. */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const alertConfirm = vi.hoisted(() => vi.fn(async (_question: string) => true))
vi.mock('../../ts/alert', () => ({ alertConfirm }))
vi.mock('../../ts/assetHash', () => ({ sha256Hex: async (data: Uint8Array) => `hash:${new TextDecoder().decode(data)}` }))

import { language } from '../../lang'
import { keepsPluginAnswer } from '../../ts/plugins/apiV3/pluginKeepAnswer.svelte'
import { mayEditGuardedRequests, setMayEditGuardedRequests } from '../../ts/plugins/apiV3/pluginRequestEdits.svelte'
import PluginRequestEdits from './PluginRequestEdits.svelte'

let open: ReturnType<typeof mount>[] = []
const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 0)); flushSync() }

async function show(script: string): Promise<HTMLInputElement> {
    const target = document.createElement('div')
    document.body.append(target)
    open.push(mount(PluginRequestEdits, { target, props: { name: 'My plugin', script } }))
    flushSync()
    await settle()
    return target.querySelector('input') as HTMLInputElement
}

async function flip(box: HTMLInputElement, to: boolean): Promise<void> {
    box.checked = to
    box.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
}

beforeEach(() => {
    setMayEditGuardedRequests('hash:a', false)
    alertConfirm.mockReset()
    alertConfirm.mockResolvedValue(true)
})

afterEach(async () => {
    for (const one of open) await unmount(one)
    open = []
    document.body.innerHTML = ''
})

test('a yes to the warning allows this script only; turning it off asks nothing', async () => {
    const box = await show('a')
    expect(box.checked).toBe(false)
    await flip(box, true)
    expect(alertConfirm.mock.calls).toEqual([[language.pluginsPage.requestEditsConfirm.replace('{name}', 'My plugin')]])
    expect(mayEditGuardedRequests('hash:a')).toBe(true)
    expect(keepsPluginAnswer('hash:a')).toBe(false)
    expect((await show('b')).checked).toBe(false)
    await flip(box, false)
    expect(alertConfirm).toHaveBeenCalledTimes(1)
    expect(mayEditGuardedRequests('hash:a')).toBe(false)
})

test('a no leaves it off, also on screen', async () => {
    alertConfirm.mockResolvedValue(false)
    const box = await show('a')
    await flip(box, true)
    expect(mayEditGuardedRequests('hash:a')).toBe(false)
    expect(box.checked).toBe(false)
})
