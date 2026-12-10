// @vitest-environment node
/**
 * The library thumbnail pipeline (U-1 to U-4): the crop plan, the size ladder, and the write rules of
 * `pickLibraryThumbnail`. (N) = new rule with a mutant that makes the row fail (named per row); (G) = guard.
 *
 * MOCKED: `alert`, `globalApi.svelte` and `stores.svelte` (the full modules drag in the whole app); decode, canvas encode,
 * save and the notices are injected stubs. The meta writers are the real ones over a plain host object. No canvas or
 * native decode runs here; a device decides what a real 20 MB photo does.
 */
import { describe, expect, test, vi, type Mock } from 'vitest'
import type { Decoded } from './chatCardImage'

vi.mock('./alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('./globalApi.svelte', () => ({ saveAsset: vi.fn() }))
vi.mock('./stores.svelte', () => ({ DBState: { db: { characters: [] } } }))

import { CHAR_META_ASSET_PATH } from './characterMetaRefs'
import type { CharMetaHost } from './characterMeta'
import {
    THUMB_MAX_BYTES,
    THUMB_QUALITIES,
    clearLibraryThumbnail,
    pickLibraryThumbnail,
    planThumbCrop,
    renderLibraryThumb,
    type PickThumbDeps,
} from './characterMetaThumb'

function decoded(width: number, height: number): Omit<Decoded, 'release'> & { release: Mock<() => void> } {
    return { source: {} as CanvasImageSource, width, height, release: vi.fn() }
}

describe('planThumbCrop', () => {
    test('(N) U-1 a landscape source crops the width to 3:4 about the centre and fits 480x640', () => {
        expect(planThumbCrop(4000, 3000)).toEqual({ sx: 875, sy: 0, sw: 2250, sh: 3000, dw: 480, dh: 640 })
    })

    test('(N) U-1 a portrait source crops the height to 3:4 about the centre and fits 480x640', () => {
        expect(planThumbCrop(3000, 4000)).toEqual({ sx: 0, sy: 0, sw: 3000, sh: 4000, dw: 480, dh: 640 })
        const tall = planThumbCrop(3000, 6000)!
        expect(tall).toMatchObject({ sx: 0, sy: 1000, sw: 3000, sh: 4000 })
    })

    test('(N) U-1 an image already 480x640 is not cropped or resized, and a small one is never enlarged', () => {
        expect(planThumbCrop(480, 640)).toEqual({ sx: 0, sy: 0, sw: 480, sh: 640, dw: 480, dh: 640 })
        expect(planThumbCrop(100, 100)).toEqual({ sx: 12, sy: 0, sw: 75, sh: 100, dw: 75, dh: 100 })
    })

    test('(G) an empty or non-finite image has no plan', () => {
        expect(planThumbCrop(0, 10)).toBeNull()
        expect(planThumbCrop(10, 0)).toBeNull()
        expect(planThumbCrop(Number.NaN, 10)).toBeNull()
    })
})

describe('renderLibraryThumb', () => {
    const signal = new AbortController().signal

    test('(N) U-2 the quality steps down until the result fits 200 KB, and the first fitting result wins', async () => {
        const image = decoded(4000, 3000)
        const sizes = [THUMB_MAX_BYTES + 5000, THUMB_MAX_BYTES + 1, THUMB_MAX_BYTES - 10]
        const qualities: number[] = []
        const bytes = await renderLibraryThumb(new Blob(['x']), {
            decode: async () => image,
            encodeJpeg: async (_source, _crop, quality) => {
                qualities.push(quality)
                return new Uint8Array(sizes[qualities.length - 1])
            },
        }, signal)
        expect(bytes?.byteLength).toBe(THUMB_MAX_BYTES - 10)
        expect(qualities).toEqual([...THUMB_QUALITIES].slice(0, 3))
        expect(image.release).toHaveBeenCalledTimes(1)
    })

    test('(N) U-2 a result still above 200 KB at the lowest quality gives nothing', async () => {
        const image = decoded(4000, 3000)
        const qualities: number[] = []
        const bytes = await renderLibraryThumb(new Blob(['x']), {
            decode: async () => image,
            encodeJpeg: async (_source, _crop, quality) => {
                qualities.push(quality)
                return new Uint8Array(THUMB_MAX_BYTES + 1)
            },
        }, signal)
        expect(bytes).toBeNull()
        expect(qualities).toEqual([...THUMB_QUALITIES])
        expect(image.release).toHaveBeenCalledTimes(1)
    })

    test('(N) U-2 an undecodable file gives nothing and encodes nothing; a null encode gives nothing and releases', async () => {
        const encode = vi.fn(async () => new Uint8Array(10))
        expect(await renderLibraryThumb(new Blob(['x']), { decode: async () => null, encodeJpeg: encode }, signal)).toBeNull()
        expect(encode).not.toHaveBeenCalled()
        const image = decoded(100, 100)
        expect(await renderLibraryThumb(new Blob(['x']), { decode: async () => image, encodeJpeg: async () => null }, signal)).toBeNull()
        expect(image.release).toHaveBeenCalledTimes(1)
    })

    test('(N) F4 the abort signal reaches decode, and an aborted run gives nothing', async () => {
        const controller = new AbortController()
        const seen: AbortSignal[] = []
        const image = decoded(100, 100)
        const pending = renderLibraryThumb(new Blob(['x']), {
            decode: async (_blob, passed) => {
                seen.push(passed)
                controller.abort()
                return image
            },
            encodeJpeg: async () => new Uint8Array(10),
        }, controller.signal)
        expect(await pending).toBeNull()
        expect(seen[0]).toBe(controller.signal)
        expect(image.release).toHaveBeenCalledTimes(1)
    })
})

//#region pickLibraryThumbnail

interface Rig {
    host: { risutaniumCharMeta?: unknown, characters: { chaId: string }[] }
    deps: PickThumbDeps
    announceUnreadable: ReturnType<typeof vi.fn>
    announceUnusable: ReturnType<typeof vi.fn>
    reportError: ReturnType<typeof vi.fn>
    save: ReturnType<typeof vi.fn>
    decode: ReturnType<typeof vi.fn>
}

function rig(save: (bytes: Uint8Array) => Promise<string>, meta?: unknown): Rig {
    const host: Rig['host'] = { characters: [{ chaId: 'A' }] }
    if (meta !== undefined) {
        host.risutaniumCharMeta = meta
    }
    const saveSpy = vi.fn(save)
    const decode = vi.fn(async () => decoded(480, 640))
    const announceUnreadable = vi.fn()
    const announceUnusable = vi.fn()
    const reportError = vi.fn()
    const deps: PickThumbDeps = {
        decode,
        encodeJpeg: async () => new Uint8Array([1, 2, 3]),
        host: () => host as CharMetaHost,
        save: saveSpy,
        announceUnreadable,
        announceUnusable,
        reportError,
    }
    return { host, deps, announceUnreadable, announceUnusable, reportError, save: saveSpy, decode }
}

function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
}

const file = new Blob(['image'])

describe('pickLibraryThumbnail', () => {
    test('(N) U-3 a rejected save writes no thumbnail and goes to the error path (T2-N17); nothing is written before the save returns', async () => {
        const save = deferred<string>()
        const r = rig(() => save.promise)
        const run = pickLibraryThumbnail('A', file, r.deps)
        await vi.waitFor(() => expect(r.save).toHaveBeenCalledTimes(1))
        expect(r.host.risutaniumCharMeta).toBeUndefined()
        save.reject(new Error('storage full'))
        expect(await run).toBe('failed')
        expect(r.host.risutaniumCharMeta).toBeUndefined()
        expect(r.reportError).toHaveBeenCalledTimes(1)
        expect(r.announceUnusable).not.toHaveBeenCalled()
    })

    test('(N) U-3 success stores only the key the save returned, never an inline URL (T2-N4)', async () => {
        const r = rig(async () => 'assets/abc123.jpg')
        expect(await pickLibraryThumbnail('A', file, r.deps)).toBe('written')
        expect(r.save.mock.calls[0][0]).toEqual(new Uint8Array([1, 2, 3]))
        const stored = (r.host.risutaniumCharMeta as { entries: { chaId: string, thumb: string }[] }).entries[0].thumb
        expect(stored).toBe('assets/abc123.jpg')
        expect(CHAR_META_ASSET_PATH.test(stored)).toBe(true)
        expect(stored.startsWith('data:') || stored.startsWith('blob:')).toBe(false)
    })

    test('(N) U-4 an unreadable meta announces once before anything is rendered and leaves the bytes unchanged', async () => {
        const meta = { v: 9, entries: 'future' }
        const before = JSON.stringify(meta)
        const r = rig(async () => 'assets/abc123.jpg', meta)
        expect(await pickLibraryThumbnail('A', file, r.deps)).toBe('unreadable')
        expect(r.announceUnreadable).toHaveBeenCalledTimes(1)
        expect(r.decode).not.toHaveBeenCalled()
        expect(r.save).not.toHaveBeenCalled()
        expect(JSON.stringify(r.host.risutaniumCharMeta)).toBe(before)
    })

    test('(N) U-4 a meta that became unreadable during the save announces once and keeps its bytes', async () => {
        const save = deferred<string>()
        const r = rig(() => save.promise)
        const run = pickLibraryThumbnail('A', file, r.deps)
        await vi.waitFor(() => expect(r.save).toHaveBeenCalledTimes(1))
        const meta = { v: 9 }
        r.host.risutaniumCharMeta = meta
        save.resolve('assets/abc123.jpg')
        expect(await run).toBe('unreadable')
        expect(r.announceUnreadable).toHaveBeenCalledTimes(1)
        expect(r.host.risutaniumCharMeta).toBe(meta)
        expect(meta).toEqual({ v: 9 })
    })

    test('(N) U-4 a character that left during the save is silent', async () => {
        const save = deferred<string>()
        const r = rig(() => save.promise)
        const run = pickLibraryThumbnail('A', file, r.deps)
        await vi.waitFor(() => expect(r.save).toHaveBeenCalledTimes(1))
        r.host.characters.splice(0, 1)
        save.resolve('assets/abc123.jpg')
        expect(await run).toBe('gone')
        expect(r.announceUnreadable).not.toHaveBeenCalled()
        expect(r.announceUnusable).not.toHaveBeenCalled()
        expect(r.reportError).not.toHaveBeenCalled()
        expect(r.host.risutaniumCharMeta).toBeUndefined()
    })

    test('(N) an undecodable file shows the one unusable notice and saves nothing', async () => {
        const r = rig(async () => 'assets/abc123.jpg')
        r.decode.mockResolvedValue(null)
        expect(await pickLibraryThumbnail('A', file, r.deps)).toBe('unusable')
        expect(r.announceUnusable).toHaveBeenCalledTimes(1)
        expect(r.save).not.toHaveBeenCalled()
        expect(r.host.risutaniumCharMeta).toBeUndefined()
    })

    test('(N) F4 a run aborted mid-render writes nothing and shows nothing', async () => {
        const controller = new AbortController()
        const r = rig(async () => 'assets/abc123.jpg')
        r.decode.mockImplementation(async () => {
            controller.abort()
            return decoded(480, 640)
        })
        expect(await pickLibraryThumbnail('A', file, r.deps, controller.signal)).toBe('failed')
        expect(r.save).not.toHaveBeenCalled()
        expect(r.announceUnusable).not.toHaveBeenCalled()
        expect(r.reportError).not.toHaveBeenCalled()
    })
})

describe('clearLibraryThumbnail', () => {
    test('(G) clearing removes the thumb and the emptied entry; an unreadable meta announces once and stays as it is', () => {
        const host = { risutaniumCharMeta: { v: 1, entries: [{ chaId: 'A', thumb: 'assets/abc123.jpg' }] }, characters: [{ chaId: 'A' }] }
        const announce = vi.fn()
        expect(clearLibraryThumbnail('A', () => host, announce)).toBe('written')
        expect(host.risutaniumCharMeta.entries).toEqual([])
        expect(announce).not.toHaveBeenCalled()

        const unreadable = { risutaniumCharMeta: { v: 7 }, characters: [{ chaId: 'A' }] }
        expect(clearLibraryThumbnail('A', () => unreadable, announce)).toBe('unreadable')
        expect(announce).toHaveBeenCalledTimes(1)
        expect(unreadable.risutaniumCharMeta).toEqual({ v: 7 })
    })
})

//#endregion
