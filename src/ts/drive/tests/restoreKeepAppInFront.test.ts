// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { language } from 'src/lang'
import { keepAppInFrontLine } from '../restoreKeepLine'

const setOs = (os: string | null) => {
    const holder = window as unknown as Record<string, unknown>
    if (os === null) {
        delete holder.__TAURI_OS_PLUGIN_INTERNALS__
    } else {
        holder.__TAURI_OS_PLUGIN_INTERNALS__ = { os_type: os }
    }
}

afterEach(() => setOs(null))

describe('the keep-in-front line of the long restore cards', () => {
    test('Android gets the line', () => {
        setOs('android')
        expect(keepAppInFrontLine()).toBe(language.restoreKeepAppInFront)
    })

    test('desktop and the web get none', () => {
        setOs('windows')
        expect(keepAppInFrontLine()).toBeUndefined()
        setOs(null)
        expect(keepAppInFrontLine()).toBeUndefined()
    })
})
