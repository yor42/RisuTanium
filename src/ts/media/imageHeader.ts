/**
 * Pure readers of an image's own headers: the pixel size from the first bytes, and the frame count of an animated file
 * from all of its bytes. Leaf module: no storage, no DOM, no decoding. Every function answers null instead of guessing on
 * truncated or malformed input and never throws; every loop advances at least one byte per step, so the work is linear in
 * the bytes it is given.
 */

export type ImageFormat = 'png' | 'jpeg' | 'gif' | 'webp'

export interface ImageSize {
    width: number
    height: number
    format: ImageFormat
}

function u16be(bytes: Uint8Array, at: number): number {
    return (bytes[at] << 8) | bytes[at + 1]
}

function u16le(bytes: Uint8Array, at: number): number {
    return bytes[at] | (bytes[at + 1] << 8)
}

function u32be(bytes: Uint8Array, at: number): number {
    return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0
}

function u32le(bytes: Uint8Array, at: number): number {
    return (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0
}

function tag(bytes: Uint8Array, at: number): string {
    return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3])
}

function isPng(bytes: Uint8Array): boolean {
    return bytes.length >= 8 &&
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
        bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
}

function isGif(bytes: Uint8Array): boolean {
    return bytes.length >= 6 &&
        bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
        bytes[3] === 0x38 && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
}

function isJpeg(bytes: Uint8Array): boolean {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
}

function isWebp(bytes: Uint8Array): boolean {
    return bytes.length >= 16 && tag(bytes, 0) === 'RIFF' && tag(bytes, 8) === 'WEBP'
}

function sized(width: number, height: number, format: ImageFormat): ImageSize | null {
    return width > 0 && height > 0 ? { width, height, format } : null
}

function pngSize(bytes: Uint8Array): ImageSize | null {
    // The first chunk of a PNG, and of an APNG (whose IHDR is the canvas), is IHDR.
    if (bytes.length < 24 || tag(bytes, 12) !== 'IHDR') {
        return null
    }
    return sized(u32be(bytes, 16), u32be(bytes, 20), 'png')
}

function gifSize(bytes: Uint8Array): ImageSize | null {
    return bytes.length < 10 ? null : sized(u16le(bytes, 6), u16le(bytes, 8), 'gif')
}

function isStartOfFrame(marker: number): boolean {
    return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
}

function jpegSize(bytes: Uint8Array): ImageSize | null {
    let pos = 2
    while (pos + 4 <= bytes.length) {
        if (bytes[pos] !== 0xff) {
            return null
        }
        const marker = bytes[pos + 1]
        if (marker === 0xff) {
            pos += 1
            continue
        }
        if (marker === 0xd9 || marker === 0xda) {
            return null
        }
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
            pos += 2
            continue
        }
        const segment = u16be(bytes, pos + 2)
        if (segment < 2) {
            return null
        }
        if (isStartOfFrame(marker)) {
            return pos + 9 <= bytes.length ? sized(u16be(bytes, pos + 7), u16be(bytes, pos + 5), 'jpeg') : null
        }
        pos += 2 + segment
    }
    return null
}

function webpSize(bytes: Uint8Array): ImageSize | null {
    const kind = tag(bytes, 12)
    if (kind === 'VP8X') {
        if (bytes.length < 30) {
            return null
        }
        const width = (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1
        const height = (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1
        return sized(width, height, 'webp')
    }
    if (kind === 'VP8L') {
        if (bytes.length < 25 || bytes[20] !== 0x2f) {
            return null
        }
        const bits = u32le(bytes, 21)
        return sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1, 'webp')
    }
    if (kind === 'VP8 ') {
        if (bytes.length < 30 || bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
            return null
        }
        return sized(u16le(bytes, 26) & 0x3fff, u16le(bytes, 28) & 0x3fff, 'webp')
    }
    return null
}

/** The pixel size and container of an image from its first bytes (an APNG or animated WebP gives its canvas), else null. */
export function readImageSize(head: Uint8Array): ImageSize | null {
    try {
        if (isPng(head)) {
            return pngSize(head)
        }
        if (isGif(head)) {
            return gifSize(head)
        }
        if (isJpeg(head)) {
            return jpegSize(head)
        }
        if (isWebp(head)) {
            return webpSize(head)
        }
        return null
    } catch {
        return null
    }
}

/** A PNG chunk length above this is taken as corrupt: the format limits it to 2^31 - 1. */
const PNG_MAX_CHUNK = 0x7fffffff

function apngFrames(bytes: Uint8Array): number | null {
    if (!isPng(bytes)) {
        return null
    }
    let declared = 0
    let controls = 0
    let pos = 8
    while (pos + 8 <= bytes.length) {
        const length = u32be(bytes, pos)
        if (length > PNG_MAX_CHUNK) {
            return null
        }
        const end = pos + 12 + length
        if (end > bytes.length) {
            return null
        }
        const type = tag(bytes, pos + 4)
        if (type === 'acTL' && length >= 8) {
            declared = u32be(bytes, pos + 8)
        }
        else if (type === 'fcTL') {
            controls += 1
        }
        else if (type === 'IEND') {
            const frames = Math.max(declared, controls)
            return frames > 0 ? frames : null
        }
        pos = end
    }
    return null
}

function webpFrames(bytes: Uint8Array): number | null {
    if (!isWebp(bytes)) {
        return null
    }
    const end = Math.min(8 + u32le(bytes, 4), bytes.length)
    let frames = 0
    let pos = 12
    while (pos + 8 <= end) {
        const size = u32le(bytes, pos + 4)
        if (pos + 8 + size > end) {
            return null
        }
        if (tag(bytes, pos) === 'ANMF') {
            frames += 1
        }
        // Chunk payloads are padded to an even length.
        pos += 8 + size + (size & 1)
    }
    return frames > 0 ? frames : null
}

/** Skips a run of data sub-blocks that ends with a zero-length block; returns the position after it, or -1 on overrun. */
function skipSubBlocks(bytes: Uint8Array, from: number): number {
    let pos = from
    while (pos < bytes.length) {
        const size = bytes[pos]
        pos += 1
        if (size === 0) {
            return pos
        }
        pos += size
    }
    return -1
}

function gifFrames(bytes: Uint8Array): number | null {
    if (!isGif(bytes) || bytes.length < 13) {
        return null
    }
    const screenWidth = u16le(bytes, 6)
    const screenHeight = u16le(bytes, 8)
    const packed = bytes[10]
    let pos = 13 + ((packed & 0x80) !== 0 ? 3 * (1 << ((packed & 7) + 1)) : 0)
    let frames = 0
    while (pos < bytes.length) {
        const introducer = bytes[pos]
        if (introducer === 0x3b) {
            return frames > 0 ? frames : null
        }
        if (introducer === 0x21) {
            pos = skipSubBlocks(bytes, pos + 2)
        }
        else if (introducer === 0x2c) {
            if (pos + 10 > bytes.length) {
                return null
            }
            const left = u16le(bytes, pos + 1)
            const top = u16le(bytes, pos + 3)
            const width = u16le(bytes, pos + 5)
            const height = u16le(bytes, pos + 7)
            if (left + width > screenWidth || top + height > screenHeight) {
                return null
            }
            const local = bytes[pos + 9]
            // Descriptor, optional local colour table, the LZW minimum code size byte, then the image data blocks.
            pos += 10 + ((local & 0x80) !== 0 ? 3 * (1 << ((local & 7) + 1)) : 0) + 1
            pos = skipSubBlocks(bytes, pos)
            frames += 1
        }
        else {
            return null
        }
        if (pos < 0) {
            return null
        }
    }
    return null
}

/**
 * The pixel extent a decoder may allocate for a GIF: the logical screen widened to the first image descriptor's rectangle, found
 * by walking the head past the extensions. Null when the head holds no descriptor (none, truncated, or an unknown block first).
 */
export function gifFirstFrameExtent(head: Uint8Array): { width: number, height: number } | null {
    try {
        if (!isGif(head) || head.length < 13) {
            return null
        }
        const packed = head[10]
        let pos = 13 + ((packed & 0x80) !== 0 ? 3 * (1 << ((packed & 7) + 1)) : 0)
        while (pos < head.length) {
            const introducer = head[pos]
            if (introducer === 0x21) {
                pos = skipSubBlocks(head, pos + 2)
                if (pos < 0) {
                    return null
                }
            }
            else if (introducer === 0x2c) {
                if (pos + 10 > head.length) {
                    return null
                }
                return {
                    width: Math.max(u16le(head, 6), u16le(head, pos + 1) + u16le(head, pos + 5)),
                    height: Math.max(u16le(head, 8), u16le(head, pos + 3) + u16le(head, pos + 7)),
                }
            }
            else {
                return null
            }
        }
        return null
    } catch {
        return null
    }
}

/**
 * How many frames the whole file `bytes` holds, or null when it cannot be walked to its end: truncated, a length that
 * overruns, an unknown block, a GIF frame outside its screen, or no frame at all. An APNG counts the larger of its `acTL`
 * declaration and its `fcTL` chunks.
 */
export function countAnimationFrames(bytes: Uint8Array, format: 'png' | 'gif' | 'webp'): number | null {
    try {
        switch (format) {
            case 'png': return apngFrames(bytes)
            case 'gif': return gifFrames(bytes)
            case 'webp': return webpFrames(bytes)
        }
    } catch {
        return null
    }
}
