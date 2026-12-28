// @vitest-environment node
/** Picture files (#3057 L15): the kind and size from the header, and what is sent, with the canvas faked. */
import { describe, expect, test } from 'vitest'
import type { DecodedPicture, PictureDecoder } from '../pictureCodec'
import { PICTURE_PIXEL_LIMIT, PICTURE_SEND_BYTES, fitPixels, pictureMaxPixels, pictureSize, readPicture, sniffPicture, type PictureType } from '../pictureFile'
import { gif, jpeg, joinBytes, png, webp } from './pictureBytes'

const MP = 1024 * 1024

function decoder(options: { jpegBytes?: (width: number, height: number) => number, fail?: boolean } = {}) {
    const calls = { decoded: 0, released: 0, jpegs: [] as Array<[number, number]> }
    const decode: PictureDecoder = async (bytes, type): Promise<DecodedPicture | null> => {
        calls.decoded++
        if (options.fail) {
            return null
        }
        const size = pictureSize(bytes, type as PictureType)!
        return {
            ...size,
            toJpeg: async (width, height) => {
                calls.jpegs.push([width, height])
                return new Uint8Array(options.jpegBytes?.(width, height) ?? 3)
            },
            release: () => { calls.released++ },
        }
    }
    return { calls, decode }
}

const read = (bytes: Uint8Array, maxPixels: number, fake = decoder(), signal?: AbortSignal) =>
    readPicture(bytes, sniffPicture(bytes)!, { maxPixels, decode: fake.decode, signal })

describe('the header', () => {
    test('each kind is known by its first bytes and says its size', () => {
        const files: Array<[Uint8Array, PictureType]> = [
            [png(30, 20), 'image/png'], [jpeg(30, 20), 'image/jpeg'], [jpeg(30, 20, 0xC2), 'image/jpeg'], [gif(30, 20), 'image/gif'],
            [webp('VP8 ', 30, 20), 'image/webp'], [webp('VP8L', 30, 20), 'image/webp'], [webp('VP8X', 30, 20), 'image/webp'],
        ]
        for (const [bytes, type] of files) {
            expect(sniffPicture(bytes), type).toBe(type)
            expect(pictureSize(bytes, type), type).toEqual({ width: 30, height: 20 })
        }
        expect(pictureSize(webp('VP8L', 16383, 3), 'image/webp')).toEqual({ width: 16383, height: 3 })
        expect(pictureSize(png(300, 40000), 'image/png')).toEqual({ width: 300, height: 40000 })
    })

    test('text, SVG and other binary are not pictures, and a cut header says no size', () => {
        for (const text of ['hello', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'RIFF0000WAVE', 'GIF8', '%PDF-1.7']) {
            expect(sniffPicture(new TextEncoder().encode(text)), text).toBeNull()
        }
        expect(pictureSize(png(30, 20).subarray(0, 18), 'image/png')).toBeNull()
        expect(pictureSize(jpeg(30, 20).subarray(0, 12), 'image/jpeg')).toBeNull()
    })
})

describe('what is sent', () => {
    test('a picture within the limits goes as its own bytes, and the bitmap is released', async () => {
        const fake = decoder()
        const bytes = png(30, 20)

        const result = await read(bytes, MP, fake)

        expect(result).toEqual({ ok: true, width: 30, height: 20, mimeType: 'image/png', data: Buffer.from(bytes).toString('base64') })
        expect(fake.calls.jpegs).toEqual([])
        expect(fake.calls.released).toBe(1)
    })

    test('over the pixels of the setting it is a JPEG scaled to fit them', async () => {
        const fake = decoder()

        const result = await read(jpeg(4000, 3000), MP, fake)

        expect(result).toMatchObject({ ok: true, width: 4000, height: 3000, mimeType: 'image/jpeg' })
        const [[width, height]] = fake.calls.jpegs
        expect(width * height).toBeLessThanOrEqual(MP)
        expect(width / height).toBeCloseTo(4 / 3, 2)
    })

    test('over 3.5 MiB it is a JPEG even within the pixels, scaled further while still too large', async () => {
        const fake = decoder({ jpegBytes: (width) => width > 700 ? PICTURE_SEND_BYTES + 1 : 10 })
        const bytes = joinBytes(png(1000, 800), new Uint8Array(PICTURE_SEND_BYTES))

        const result = await read(bytes, MP, fake)

        expect(result).toMatchObject({ ok: true, mimeType: 'image/jpeg' })
        expect(fake.calls.jpegs.map(([width]) => width)).toEqual([1000, 707, 499])
    })

    test('a GIF is made into a JPEG', async () => {
        expect(await read(gif(30, 20), MP)).toMatchObject({ ok: true, mimeType: 'image/jpeg' })
    })

    test('the original setting keeps the file, and a JPEG made then is still capped', async () => {
        expect(await read(png(5000, 100), Infinity)).toMatchObject({ mimeType: 'image/png' })
        expect(fitPixels(20000, 100, Infinity).width).toBe(8000)
        expect(pictureMaxPixels('original')).toBe(Infinity)
        expect(pictureMaxPixels(undefined)).toBe(MP)
        expect(pictureMaxPixels('nonsense')).toBe(MP)
        expect(pictureMaxPixels('2048')).toBe(2048 * 2048)
    })

    test('a claim of too many pixels is refused before anything is decoded', async () => {
        const fake = decoder()

        expect(await read(png(100000, 100000), MP, fake)).toEqual({ ok: false, code: 'image-too-large' })
        expect(100000 * 100000).toBeGreaterThan(PICTURE_PIXEL_LIMIT)
        expect(fake.calls.decoded).toBe(0)
    })

    test('a picture that cannot be decoded, and a header without a size, are broken', async () => {
        expect(await read(png(30, 20), MP, decoder({ fail: true }))).toEqual({ ok: false, code: 'image-broken' })
        expect(await read(png(30, 20).subarray(0, 12), MP)).toEqual({ ok: false, code: 'image-broken' })
    })

    test('a stop ends the read and still releases the bitmap', async () => {
        const stop = new AbortController()
        const fake = decoder()
        const decode: PictureDecoder = async (bytes, type) => {
            const decoded = await fake.decode(bytes, type)
            stop.abort()
            return decoded
        }

        expect(await readPicture(png(30, 20), 'image/png', { maxPixels: MP, decode, signal: stop.signal })).toEqual({ ok: false, code: 'image-stopped' })
        expect(fake.calls.released).toBe(1)
    })
})
