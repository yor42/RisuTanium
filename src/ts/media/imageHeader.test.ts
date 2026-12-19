/**
 * `readImageSize` and `countAnimationFrames`. The fixtures follow the container specs as real encoders write them: PNG
 * chunks with real CRC-32 and `acTL` before the first `IDAT`, `fcTL`/`fdAT` per frame; RIFF/WebP `VP8X` + `ANIM` + `ANMF`
 * with odd-size padding; GIF89a with a global table, a NETSCAPE2.0 loop block, graphic control extensions and LZW
 * sub-blocks. All of it is new API, so these tests have no pre-fix base.
 */
import { describe, expect, test } from 'vitest'
import { countAnimationFrames, gifFirstFrameExtent, readImageSize } from './imageHeader'
import { animatedWebp, ascii, be32, bytesOf, gif, jpeg, le16, le32, PNG_SIGNATURE, png, pngChunk, riffChunk, riffWebp, vp8x } from './imageHeader.testKit'

describe('readImageSize', () => {
    test('a PNG and an APNG give their IHDR size', () => {
        expect(readImageSize(png({ width: 640, height: 480 }))).toEqual({ width: 640, height: 480, format: 'png' })
        expect(readImageSize(png({ width: 64, height: 32, declared: 2, controls: 2 }))).toEqual({ width: 64, height: 32, format: 'png' })
    })

    test('a JPEG gives its frame size past a leading Exif segment, from a progressive SOF2 too', () => {
        expect(readImageSize(jpeg(1200, 800, 0xc0))).toEqual({ width: 1200, height: 800, format: 'jpeg' })
        expect(readImageSize(jpeg(1200, 800, 0xc0, { exifFirst: true }))).toEqual({ width: 1200, height: 800, format: 'jpeg' })
        expect(readImageSize(jpeg(321, 123, 0xc2, { exifFirst: true }))).toEqual({ width: 321, height: 123, format: 'jpeg' })
    })

    test('a scan that starts before any frame header gives null', () => {
        expect(readImageSize(jpeg(10, 10, 0xc0, { scanFirst: true }))).toBeNull()
    })

    test('a GIF gives its logical screen', () => {
        expect(readImageSize(gif(90, 60, [{ left: 0, top: 0, width: 90, height: 60 }]))).toEqual({ width: 90, height: 60, format: 'gif' })
    })

    test('a WebP gives its size from a VP8X canvas (animated too), a VP8L header and a VP8 header', () => {
        expect(readImageSize(animatedWebp(300, 200, [11]))).toEqual({ width: 300, height: 200, format: 'webp' })
        expect(readImageSize(riffWebp(vp8x(17, 9, false), riffChunk('VP8 ', [0, 0, 0])))).toEqual({ width: 17, height: 9, format: 'webp' })
        const bits = (100 - 1) | ((50 - 1) << 14)
        expect(readImageSize(riffWebp(riffChunk('VP8L', [0x2f, ...le32(bits), 0, 0])))).toEqual({ width: 100, height: 50, format: 'webp' })
        const vp8 = [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(120), ...le16(80), 0, 0]
        expect(readImageSize(riffWebp(riffChunk('VP8 ', vp8)))).toEqual({ width: 120, height: 80, format: 'webp' })
    })

    test('a WebP reports the full width and height its header allows, never a truncated field', () => {
        // The pixel cap reads these sizes, so a field read through too narrow a mask would let a huge image under the cap.
        expect(readImageSize(riffWebp(vp8x(100000, 70000, false)))).toEqual({ width: 100000, height: 70000, format: 'webp' })
        const bits = (16384 - 1) | ((16384 - 1) << 14)
        expect(readImageSize(riffWebp(riffChunk('VP8L', [0x2f, ...le32(bits), 0, 0])))).toEqual({ width: 16384, height: 16384, format: 'webp' })
        const vp8 = [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(16383), ...le16(16000), 0, 0]
        expect(readImageSize(riffWebp(riffChunk('VP8 ', vp8)))).toEqual({ width: 16383, height: 16000, format: 'webp' })
    })

    test('truncated, unknown and empty input give null', () => {
        const whole = png({ width: 8, height: 8 })
        expect(readImageSize(whole.subarray(0, 20))).toBeNull()
        expect(readImageSize(gif(8, 8, [{ left: 0, top: 0, width: 8, height: 8 }]).subarray(0, 8))).toBeNull()
        expect(readImageSize(animatedWebp(8, 8, [4]).subarray(0, 26))).toBeNull()
        expect(readImageSize(jpeg(8, 8, 0xc0).subarray(0, 10))).toBeNull()
        expect(readImageSize(bytesOf(ascii('BM'), new Array<number>(40).fill(0)))).toBeNull()
        expect(readImageSize(new Uint8Array(0))).toBeNull()
    })

    test('a zero dimension gives null', () => {
        expect(readImageSize(png({ width: 0, height: 4 }))).toBeNull()
    })
})

describe('countAnimationFrames', () => {
    test('an APNG counts the larger of the acTL declaration and the fcTL chunks', () => {
        expect(countAnimationFrames(png({ width: 4, height: 4, declared: 3, controls: 3 }), 'png')).toBe(3)
        expect(countAnimationFrames(png({ width: 4, height: 4, declared: 2, controls: 5 }), 'png')).toBe(5)
        expect(countAnimationFrames(png({ width: 4, height: 4, declared: 6, controls: 2 }), 'png')).toBe(6)
    })

    test('a WebP counts its ANMF chunks, odd payloads padded', () => {
        expect(countAnimationFrames(animatedWebp(8, 8, [10, 11, 13, 12]), 'webp')).toBe(4)
        expect(countAnimationFrames(animatedWebp(8, 8, [11, 11]), 'webp')).toBe(2)
    })

    test('a GIF counts its image descriptors across extensions and sub-blocks', () => {
        const frame = { left: 0, top: 0, width: 4, height: 4 }
        expect(countAnimationFrames(gif(4, 4, [frame, frame, frame]), 'gif')).toBe(3)
        expect(countAnimationFrames(gif(4, 4, [frame], { extensions: false }), 'gif')).toBe(1)
    })

    test('truncated input, an overrunning length and an unknown block give null', () => {
        const apng = png({ width: 4, height: 4, declared: 2, controls: 2 })
        expect(countAnimationFrames(apng.subarray(0, apng.length - 5), 'png')).toBeNull()
        expect(countAnimationFrames(png({ width: 4, height: 4, declared: 2, controls: 2, omitIend: true }), 'png')).toBeNull()

        const webp = animatedWebp(8, 8, [10, 10])
        expect(countAnimationFrames(webp.subarray(0, webp.length - 3), 'webp')).toBeNull()

        const frame = { left: 0, top: 0, width: 4, height: 4 }
        const animated = gif(4, 4, [frame, frame])
        expect(countAnimationFrames(animated.subarray(0, animated.length - 4), 'gif')).toBeNull()
        expect(countAnimationFrames(gif(4, 4, [frame, frame], { noTrailer: true }), 'gif')).toBeNull()
        const unknown = Uint8Array.from(animated)
        unknown[unknown.length - 1] = 0x99
        expect(countAnimationFrames(unknown, 'gif')).toBeNull()
    })

    test('a GIF frame past the logical screen, and a file with no frame, give null', () => {
        expect(countAnimationFrames(gif(4, 4, [{ left: 2, top: 0, width: 4, height: 4 }]), 'gif')).toBeNull()
        expect(countAnimationFrames(gif(4, 4, [{ left: 0, top: 2, width: 4, height: 4 }]), 'gif')).toBeNull()
        expect(countAnimationFrames(gif(4, 4, []), 'gif')).toBeNull()
        expect(countAnimationFrames(riffWebp(vp8x(8, 8, true), riffChunk('ANIM', [0, 0, 0, 0, 0, 0])), 'webp')).toBeNull()
        expect(countAnimationFrames(png({ width: 4, height: 4 }), 'png')).toBeNull()
    })

    test('a declared 2^32-1 chunk length ends at once instead of walking or hanging', () => {
        const huge = bytesOf(PNG_SIGNATURE, pngChunk('IHDR', [...be32(4), ...be32(4), 8, 6, 0, 0, 0]), be32(0xffffffff), ascii('acTL'), new Array<number>(16).fill(0))
        expect(countAnimationFrames(huge, 'png')).toBeNull()
        const webp = bytesOf(ascii('RIFF'), le32(0xffffffff), ascii('WEBP'), ascii('ANMF'), le32(0xffffffff), new Array<number>(8).fill(0))
        expect(countAnimationFrames(webp, 'webp')).toBeNull()
    })
})

describe('gifFirstFrameExtent', () => {
    // Heads are hand-built so the packed field, the colour table and the block layout are each controlled by one argument.
    function head(screenWidth: number, screenHeight: number, packed: number, ...blocks: number[][]): Uint8Array {
        const table = (packed & 0x80) !== 0 ? new Array<number>(3 * (1 << ((packed & 7) + 1))).fill(0x3b) : []
        return bytesOf(ascii('GIF89a'), le16(screenWidth), le16(screenHeight), [packed, 0, 0], table, ...blocks)
    }
    const descriptor = (left: number, top: number, width: number, height: number): number[] => [0x2c, ...le16(left), ...le16(top), ...le16(width), ...le16(height), 0x00]
    const subBlock = (size: number): number[] => [size, ...new Array<number>(size).fill(0x2c)]
    const extension = (label: number, ...subBlocks: number[][]): number[] => [0x21, label, ...subBlocks.flat(), 0x00]

    test.each([
        ['a frame inside the screen gives the screen', 300, 200, { left: 0, top: 0, width: 100, height: 50 }, 300, 200],
        ['a frame overrunning both axes gives its own reach', 300, 200, { left: 7, top: 11, width: 500, height: 400 }, 507, 411],
        ['a screen larger than the frame reach gives the screen', 700, 600, { left: 7, top: 11, width: 500, height: 400 }, 700, 600],
        ['a wide screen with a tall frame mixes the two axes', 700, 200, { left: 7, top: 11, width: 500, height: 400 }, 700, 411],
        ['a tall screen with a wide frame mixes the two axes', 300, 600, { left: 7, top: 11, width: 500, height: 400 }, 507, 600],
    ])('%s', (_name, screenWidth, screenHeight, frame, width, height) => {
        expect(gifFirstFrameExtent(head(screenWidth, screenHeight, 0x70, descriptor(frame.left, frame.top, frame.width, frame.height)))).toEqual({ width, height })
    })

    test.each([0, 1, 2, 3, 4, 5, 6, 7])('a global colour table of size bits %i is skipped in full', (bits) => {
        expect(gifFirstFrameExtent(head(16, 16, 0x80 | bits, descriptor(3, 5, 900, 800)))).toEqual({ width: 903, height: 805 })
    })

    test('a clear global colour table flag skips nothing, whatever the size bits say', () => {
        expect(gifFirstFrameExtent(head(16, 16, 0x77, descriptor(3, 5, 900, 800)))).toEqual({ width: 903, height: 805 })
    })

    test('extensions with several data sub-blocks are skipped to their terminators', () => {
        const blocks = [extension(0xf9, subBlock(4)), extension(0xfe, subBlock(255), subBlock(1), subBlock(7)), descriptor(2, 4, 900, 800)]
        expect(gifFirstFrameExtent(head(16, 16, 0x70, ...blocks))).toEqual({ width: 902, height: 804 })
    })

    test('a descriptor ending on the last byte of the head is complete', () => {
        const whole = head(16, 16, 0x70, descriptor(1, 2, 900, 800))
        expect(whole[whole.length - 10]).toBe(0x2c)
        expect(gifFirstFrameExtent(whole)).toEqual({ width: 901, height: 802 })
    })

    // Each head below is a prefix of a file whose first frame is far larger than its screen; the whole file gives that extent,
    // so a refusal that fell back to the screen would under-report.
    describe('a head that ends before the first descriptor is complete gives null', () => {
        const hostile = head(16, 16, 0x70, extension(0xfe, subBlock(200)), descriptor(0, 0, 6000, 6000), [0x02, 0x03, 0x44, 0x01, 0x00, 0x00, 0x3b])
        const prefix = head(16, 16, 0x70).length
        const descriptorAt = prefix + 2 + 1 + 200 + 1

        test('the whole hostile file reports the frame', () => {
            expect(gifFirstFrameExtent(hostile)).toEqual({ width: 6000, height: 6000 })
        })

        test.each([
            ['right after the extension terminator', descriptorAt],
            ['after the introducer of the descriptor only', descriptorAt + 1],
            ['inside the descriptor', descriptorAt + 5],
            ['one byte short of the descriptor end', descriptorAt + 9],
            ['inside a sub-block whose declared size overruns', prefix + 2 + 1 + 100],
            ['right after the extension label', prefix + 2],
            ['right after the extension introducer', prefix + 1],
        ])('%s', (_name, length) => {
            expect(gifFirstFrameExtent(hostile.subarray(0, length))).toBeNull()
        })
    })

    test('a trailer or an unknown introducer before any descriptor gives null', () => {
        expect(gifFirstFrameExtent(head(16, 16, 0x70, [0x3b], descriptor(0, 0, 6000, 6000)))).toBeNull()
        expect(gifFirstFrameExtent(head(16, 16, 0x70, [0x99], descriptor(0, 0, 6000, 6000)))).toBeNull()
        expect(gifFirstFrameExtent(head(16, 16, 0x70, extension(0xfe, subBlock(3)), [0x99], descriptor(0, 0, 6000, 6000)))).toBeNull()
    })

    test('a head that is not a GIF, or is shorter than a GIF header, gives null', () => {
        const valid = head(16, 16, 0x70, descriptor(0, 0, 6000, 6000))
        const wrongSignature = Uint8Array.from(valid)
        wrongSignature[0] = 0x00
        expect(gifFirstFrameExtent(wrongSignature)).toBeNull()
        expect(gifFirstFrameExtent(valid.subarray(0, 12))).toBeNull()
        expect(gifFirstFrameExtent(new Uint8Array(0))).toBeNull()
    })
})

describe('countAnimationFrames walks a GIF block by block', () => {
    // Heads are hand-built so the packed fields, the colour tables and the block layout are each controlled by one argument.
    const colourTable = (packed: number): number[] => (packed & 0x80) !== 0 ? new Array<number>(3 * (1 << ((packed & 7) + 1))).fill(0x3b) : []
    const file = (screenWidth: number, screenHeight: number, packed: number, ...blocks: number[][]): Uint8Array =>
        bytesOf(ascii('GIF89a'), le16(screenWidth), le16(screenHeight), [packed, 0, 0], colourTable(packed), ...blocks)
    const descriptor = (left: number, top: number, width: number, height: number, local = 0): number[] =>
        [0x2c, ...le16(left), ...le16(top), ...le16(width), ...le16(height), local, ...colourTable(local)]
    // The LZW minimum code size byte, one data sub-block, the block terminator.
    const data = [0x02, 0x03, 0x44, 0x01, 0x00, 0x00]
    const TRAILER = [0x3b]
    const frameAt = (left: number, top: number, width: number, height: number, local = 0): number[] => [...descriptor(left, top, width, height, local), ...data]

    describe('a frame must lie inside the screen on every axis', () => {
        // The screen is 400x500 and every value of a frame is chosen so each of its bytes carries information: a field read
        // through its low byte only, a term dropped from the sum, or width and height swapped changes the verdict.
        test.each([
            ['the whole screen', 0, 0, 400, 500],
            ['flush with the right edge', 300, 0, 100, 500],
            ['flush with the bottom edge', 0, 450, 400, 50],
            ['every field above 255, flush on both edges', 256, 256, 144, 244],
            ['a height between the screen width and the screen height', 0, 0, 100, 450],
        ])('%s is a frame', (_name, left, top, width, height) => {
            expect(countAnimationFrames(file(400, 500, 0x70, frameAt(left, top, width, height), TRAILER), 'gif')).toBe(1)
        })

        test.each([
            ['left one past the right edge', 301, 0, 100, 500],
            ['width one past the right edge', 300, 0, 101, 500],
            ['a width of 401', 0, 0, 401, 500],
            ['top one past the bottom edge', 0, 451, 400, 50],
            ['height one past the bottom edge', 0, 450, 400, 51],
            ['a height of 501', 0, 0, 400, 501],
            ['a width wider than the screen but not than its height', 0, 0, 450, 100],
            ['a left offset alone past the screen', 450, 0, 1, 1],
            ['a top offset alone past the screen', 0, 550, 1, 1],
        ])('%s is no frame', (_name, left, top, width, height) => {
            expect(countAnimationFrames(file(400, 500, 0x70, frameAt(left, top, width, height), TRAILER), 'gif')).toBeNull()
        })

        test('every frame is checked, not only the first', () => {
            const inside = frameAt(0, 0, 400, 500)
            expect(countAnimationFrames(file(400, 500, 0x70, inside, frameAt(0, 450, 400, 50), TRAILER), 'gif')).toBe(2)
            expect(countAnimationFrames(file(400, 500, 0x70, inside, frameAt(0, 451, 400, 50), TRAILER), 'gif')).toBeNull()
            expect(countAnimationFrames(file(400, 500, 0x70, inside, frameAt(1, 0, 400, 500), TRAILER), 'gif')).toBeNull()
        })
    })

    test.each([0, 1, 2, 3, 4, 5, 6, 7])('a global colour table of size bits %i is skipped in full', (bits) => {
        expect(countAnimationFrames(file(16, 16, 0x80 | bits, frameAt(0, 0, 16, 16), TRAILER), 'gif')).toBe(1)
    })

    test('a clear global colour table flag skips nothing, whatever the size bits say', () => {
        expect(countAnimationFrames(file(16, 16, 0x77, frameAt(0, 0, 16, 16), TRAILER), 'gif')).toBe(1)
    })

    test.each([0, 1, 2, 3, 4, 5, 6, 7])('a local colour table of size bits %i is skipped in full', (bits) => {
        expect(countAnimationFrames(file(16, 16, 0x70, frameAt(0, 0, 16, 16, 0x80 | bits), frameAt(0, 0, 16, 16), TRAILER), 'gif')).toBe(2)
    })

    test('a clear local colour table flag skips nothing, whatever the size bits say', () => {
        expect(countAnimationFrames(file(16, 16, 0x70, frameAt(0, 0, 16, 16, 0x07), frameAt(0, 0, 16, 16), TRAILER), 'gif')).toBe(2)
    })

    test('image data in several sub-blocks, and an extension between frames, are skipped to their terminators', () => {
        const subBlock = (size: number): number[] => [size, ...new Array<number>(size).fill(0x2c)]
        const several = [...descriptor(0, 0, 16, 16), 0x02, ...subBlock(255), ...subBlock(1), ...subBlock(7), 0x00]
        const extension = [0x21, 0xfe, ...subBlock(200), 0x00]
        expect(countAnimationFrames(file(16, 16, 0x70, several, extension, several, TRAILER), 'gif')).toBe(2)
    })

    test('the walk ends at the trailer and ignores whatever follows it', () => {
        expect(countAnimationFrames(file(16, 16, 0x70, frameAt(0, 0, 16, 16), TRAILER, [0x99, 0x99, 0x99]), 'gif')).toBe(1)
    })

    test('a file that ends inside a descriptor, or on one without its data, gives null', () => {
        const whole = file(16, 16, 0x70, frameAt(0, 0, 16, 16), descriptor(0, 0, 16, 16))
        const second = whole.length - 10
        for (const cut of [second + 1, second + 5, second + 9, second + 10]) {
            expect(countAnimationFrames(whole.subarray(0, cut), 'gif')).toBeNull()
        }
    })

    test('a file whose signature or header is wrong gives null', () => {
        const valid = file(16, 16, 0x70, frameAt(0, 0, 16, 16), TRAILER)
        expect(countAnimationFrames(valid, 'gif')).toBe(1)
        const wrong = Uint8Array.from(valid)
        wrong[0] = 0x00
        expect(countAnimationFrames(wrong, 'gif')).toBeNull()
        expect(countAnimationFrames(valid.subarray(0, 12), 'gif')).toBeNull()
        expect(countAnimationFrames(new Uint8Array(0), 'gif')).toBeNull()
    })
})

describe('countAnimationFrames walks a PNG and a WebP chunk by chunk', () => {
    const ihdr = pngChunk('IHDR', [...be32(4), ...be32(4), 8, 6, 0, 0, 0])
    const idat = pngChunk('IDAT', [0x78, 0x01, 0x01, 0, 0, 0xff, 0xff])
    const iend = pngChunk('IEND', [])

    test('the frame count is the first field of acTL, not its play count', () => {
        expect(countAnimationFrames(bytesOf(PNG_SIGNATURE, ihdr, pngChunk('acTL', [...be32(2), ...be32(9)]), idat, iend), 'png')).toBe(2)
    })

    test('an acTL shorter than its two fields declares nothing', () => {
        expect(countAnimationFrames(bytesOf(PNG_SIGNATURE, ihdr, pngChunk('acTL', [...be32(9)]), idat, iend), 'png')).toBeNull()
        expect(countAnimationFrames(bytesOf(PNG_SIGNATURE, ihdr, pngChunk('acTL', [...be32(9), 0, 0, 0]), idat, iend), 'png')).toBeNull()
        expect(countAnimationFrames(bytesOf(PNG_SIGNATURE, ihdr, pngChunk('acTL', [...be32(9), ...be32(0), 0]), idat, iend), 'png')).toBe(9)
    })

    test('a chunk of another type, even one named like acTL or fcTL, counts nothing', () => {
        expect(countAnimationFrames(bytesOf(PNG_SIGNATURE, ihdr, pngChunk('acTM', [...be32(5), ...be32(0)]), pngChunk('fcTM', new Array<number>(26).fill(0)), idat, iend), 'png')).toBeNull()
    })

    test('the walk ends at IEND and ignores whatever follows it', () => {
        expect(countAnimationFrames(bytesOf(PNG_SIGNATURE, ihdr, pngChunk('acTL', [...be32(2), ...be32(0)]), idat, iend, [1, 2, 3, 4, 5, 6, 7, 8, 9]), 'png')).toBe(2)
    })

    test('a chunk length with its high bit set is corrupt, never a step backwards', () => {
        // Read as a signed number, 0xfffffffc steps the walk to the data of the chunk itself, where a whole IEND chunk waits.
        const hostile = bytesOf(PNG_SIGNATURE, ihdr, be32(0xfffffffc), ascii('fcTL'), iend)
        expect(countAnimationFrames(hostile, 'png')).toBeNull()
    })

    test('a chunk that ends exactly at the end of the file is complete and one short of it is not', () => {
        const whole = png({ width: 4, height: 4, declared: 1, controls: 1 })
        expect(countAnimationFrames(whole, 'png')).toBe(1)
        expect(countAnimationFrames(whole.subarray(0, whole.length - 1), 'png')).toBeNull()
    })

    test('a file that is not a PNG gives null', () => {
        const whole = png({ width: 4, height: 4, declared: 1, controls: 1 })
        const wrong = Uint8Array.from(whole)
        wrong[7] = 0x0b
        expect(countAnimationFrames(wrong, 'png')).toBeNull()
        expect(countAnimationFrames(whole.subarray(0, 7), 'png')).toBeNull()
    })

    test('a zero-size final ANMF chunk is a frame', () => {
        expect(countAnimationFrames(riffWebp(vp8x(8, 8, true), riffChunk('ANIM', [0, 0, 0, 0, 0, 0]), riffChunk('ANMF', [])), 'webp')).toBe(1)
    })

    test('chunks of other types are walked past and counted as nothing', () => {
        expect(countAnimationFrames(riffWebp(vp8x(8, 8, true), riffChunk('ANIM', [0, 0, 0, 0, 0, 0]), riffChunk('ANMX', [1, 2, 3]), riffChunk('ANMF', [1])), 'webp')).toBe(1)
    })

    test('bytes beyond the RIFF size are not walked', () => {
        const whole = animatedWebp(8, 8, [10, 10])
        // The declared size ends six bytes after the last chunk; an ANMF header starts at that chunk end and finishes past it.
        const declared = bytesOf(whole.subarray(0, 4), le32(whole.length - 8 + 6), whole.subarray(8), ascii('ANMF'), le32(0))
        expect(countAnimationFrames(declared, 'webp')).toBe(2)
    })

    test('a chunk size with its high bit set is corrupt, never a step backwards', () => {
        const whole = animatedWebp(8, 8, [10])
        // Read as a signed number, the size 0xfffffffc steps the walk four bytes on, to a header of size zero that ends the file.
        const hostile = bytesOf(whole, ascii('ANMF'), le32(0xfffffffc), [0, 0, 0, 0])
        const sized = bytesOf(hostile.subarray(0, 4), le32(hostile.length - 8), hostile.subarray(8))
        expect(countAnimationFrames(sized, 'webp')).toBeNull()
    })

    test('a file that is not a RIFF WebP gives null', () => {
        const whole = animatedWebp(8, 8, [10])
        const notRiff = Uint8Array.from(whole)
        notRiff[0] = 0x58
        const notWebp = Uint8Array.from(whole)
        notWebp[8] = 0x58
        expect(countAnimationFrames(whole, 'webp')).toBe(1)
        expect(countAnimationFrames(notRiff, 'webp')).toBeNull()
        expect(countAnimationFrames(notWebp, 'webp')).toBeNull()
        expect(countAnimationFrames(whole.subarray(0, 15), 'webp')).toBeNull()
    })
})
