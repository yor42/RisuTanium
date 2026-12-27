// @vitest-environment happy-dom

/** The checkbox that allows local embedding models on a phone: it asks once before turning on, and a "no" leaves it off. */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ confirm: vi.fn(async (_question: string) => true) }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))

import { language } from 'src/lang'
import { localModelsOnPhoneAllowed, setLocalModelsOnPhoneAllowed } from 'src/ts/process/memory/chroMemory/localModelsOnPhone.svelte'
import LocalModelsOnPhone from './LocalModelsOnPhone.svelte'

let app: Record<string, unknown> | null = null

function show(): HTMLInputElement {
    app = mount(LocalModelsOnPhone, { target: document.body }) as Record<string, unknown>
    flushSync()
    return document.querySelector<HTMLInputElement>('input[type=checkbox]')!
}

async function press(box: HTMLInputElement): Promise<void> {
    box.click()
    flushSync()
    await vi.waitFor(() => { flushSync(); expect(box.disabled).toBe(false) })
}

beforeEach(() => {
    h.confirm.mockReset().mockResolvedValue(true)
    setLocalModelsOnPhoneAllowed(false)
})
afterEach(async () => {
    if (app) await unmount(app)
    app = null
    document.body.innerHTML = ''
    setLocalModelsOnPhoneAllowed(false)
})

describe('the switch for local models on a phone', () => {
    test('a yes to the warning turns it on, and turning it off asks nothing', async () => {
        const box = show()
        expect(box.checked).toBe(false)
        await press(box)
        expect(h.confirm).toHaveBeenCalledExactlyOnceWith(language.localModelsOnPhoneWarning)
        expect(localModelsOnPhoneAllowed()).toBe(true)
        expect(box.checked).toBe(true)

        await press(box)
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(localModelsOnPhoneAllowed()).toBe(false)
    })

    test('a no leaves it off', async () => {
        h.confirm.mockResolvedValue(false)
        const box = show()
        await press(box)
        expect(localModelsOnPhoneAllowed()).toBe(false)
        expect(box.checked).toBe(false)
    })
})
