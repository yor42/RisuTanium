// @vitest-environment jsdom

/** The "Keep my answer" checkbox: a yes to its question marks exactly the shown script; a no or another script does not. */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const alertConfirm = vi.hoisted(() => vi.fn(async () => true))
vi.mock('../../ts/alert', () => ({ alertConfirm }))
vi.mock('../../ts/assetHash', () => ({ sha256Hex: async (data: Uint8Array) => `hash:${new TextDecoder().decode(data)}` }))

import { keepsPluginAnswer, PLUGIN_KEEP_ANSWER_KEY, reloadPluginKeepAnswer } from '../../ts/plugins/apiV3/pluginKeepAnswer.svelte'
import PluginKeepAnswer from './PluginKeepAnswer.svelte'

let open: ReturnType<typeof mount>[] = []
const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 0)); flushSync() }

async function show(script: string): Promise<HTMLInputElement> {
    const target = document.createElement('div')
    document.body.append(target)
    open.push(mount(PluginKeepAnswer, { target, props: { name: 'Plugin', script } }))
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
    localStorage.removeItem(PLUGIN_KEEP_ANSWER_KEY)
    reloadPluginKeepAnswer()
    alertConfirm.mockReset()
    alertConfirm.mockResolvedValue(true)
})

afterEach(async () => {
    for (const one of open) await unmount(one)
    open = []
    document.body.innerHTML = ''
})

test('off at first; a yes marks this script only, and turning it off asks nothing', async () => {
    const box = await show('a')
    expect(box.checked).toBe(false)
    await flip(box, true)
    expect(alertConfirm).toHaveBeenCalledTimes(1)
    expect(keepsPluginAnswer('hash:a')).toBe(true)
    expect((await show('b')).checked).toBe(false)
    expect((await show('a')).checked).toBe(true)
    await flip(box, false)
    expect(alertConfirm).toHaveBeenCalledTimes(1)
    expect(keepsPluginAnswer('hash:a')).toBe(false)
})

test('a no leaves it off, also on screen', async () => {
    alertConfirm.mockResolvedValue(false)
    const box = await show('a')
    await flip(box, true)
    expect(keepsPluginAnswer('hash:a')).toBe(false)
    expect(box.checked).toBe(false)
})
