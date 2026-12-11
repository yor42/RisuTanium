// @vitest-environment node
/**
 * The page's thumbnail encoder must not reach `canvas.toBlob` (about a second per call on the Android WebView) and must
 * hand the ladder quality to the encoder so the stored JPEG keeps its size class. MOCKED: `document` is a fake canvas;
 * no real JPEG encoder runs, so a device decides the actual timing.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('./alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('./globalApi.svelte', () => ({ saveAsset: vi.fn() }))
vi.mock('./stores.svelte', () => ({ DBState: { db: { characters: [] } } }))

import { pageThumbDeps } from './characterMetaThumb'

const JPEG = [0xff, 0xd8, 0xff, 0xdb, 0x00, 0x01, 0xff, 0xd9]

function fakeCanvas(dataUrl: string) {
    const context = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() }
    return {
        width: 0,
        height: 0,
        getContext: vi.fn(() => context),
        toDataURL: vi.fn(() => dataUrl),
        // A toBlob that never calls back would hang the pre-fix encoder.
        toBlob: vi.fn(() => { throw new Error('toBlob must not be called') }),
    }
}

function install(canvas: ReturnType<typeof fakeCanvas>) {
    vi.stubGlobal('document', { createElement: vi.fn(() => canvas) })
}

const crop = { sx: 0, sy: 0, sw: 10, sh: 10, dw: 4, dh: 4 }

afterEach(() => vi.unstubAllGlobals())

describe('pageThumbDeps.encodeJpeg', () => {
    test('encodes through toDataURL with the ladder quality, never toBlob, and returns the JPEG bytes', async () => {
        const canvas = fakeCanvas(`data:image/jpeg;base64,${btoa(String.fromCharCode(...JPEG))}`)
        install(canvas)
        const bytes = await pageThumbDeps.encodeJpeg({} as CanvasImageSource, crop, 0.74)
        expect(Array.from(bytes ?? [])).toEqual(JPEG)
        expect(canvas.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.74)
        expect(canvas.toBlob).not.toHaveBeenCalled()
        expect(canvas.width).toBe(0)
    })

    test('a format fallback to png is null, not wrong bytes', async () => {
        const canvas = fakeCanvas(`data:image/png;base64,${btoa('x')}`)
        install(canvas)
        expect(await pageThumbDeps.encodeJpeg({} as CanvasImageSource, crop, 0.82)).toBeNull()
    })
})
