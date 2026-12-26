/**
 * `saveDialogExtensions` in `src/ts/saveDialogTypes.ts`. The operating-system plugin is replaced, so this shows what
 * each platform is asked for, not what a save screen does with it.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { saveDialogExtensions } from 'src/ts/saveDialogTypes'

const box = vi.hoisted(() => ({ os: 'android' }))

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => box.os }))

beforeEach(() => {
    box.os = 'android'
})

describe('saveDialogExtensions', () => {
    test.each(['rtb', 'risum', 'risup', 'risutl', 'charx', 'RTB'])('on Android %s is asked for as a plain byte stream', (ext) => {
        expect(saveDialogExtensions([ext])).toEqual(['application/octet-stream'])
    })

    test.each(['bin', 'zip', 'json', 'png', 'jpeg', 'txt', 'html', 'md'])('on Android %s is left alone', (ext) => {
        expect(saveDialogExtensions([ext])).toEqual([ext])
    })

    test.each(['windows', 'macos', 'linux'])('on %s every extension is left alone', (os) => {
        box.os = os
        const given = ['rtb', 'risum', 'risup', 'risutl', 'charx', 'bin']
        expect(saveDialogExtensions(given)).toEqual(given)
    })
})
