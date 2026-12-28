/**
 * A picture file a model opens. Its bytes are untrusted: the kind and the pixel size are read from the header before
 * anything is decoded, so a small file that claims a huge picture is refused without making a bitmap of it.
 */
import { Buffer } from 'buffer'
import type { PictureDecoder } from './pictureCodec'

export type PictureType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'

/** The most pixels a picture may claim to be decoded at all. */
export const PICTURE_PIXEL_LIMIT = 64 * 1000 * 1000
/** The most bytes of a file that is sent as it is, and the size a JPEG made from it is brought under. */
export const PICTURE_SEND_BYTES = 3.5 * 1024 * 1024
/** The most pixels and the longest side of a JPEG made here. */
const JPEG_PIXEL_LIMIT = 4096 * 4096
const JPEG_SIDE_LIMIT = 8000

/** The pixels one picture may keep, by the stored choice of the setting for attached images; an unknown or missing choice counts as '1024'. */
const attachedImagePixels: Readonly<Record<string, number>> = {
    '1024': 1024 * 1024,
    '1536': 1536 * 1536,
    '2048': 2048 * 2048,
    '4096': 4096 * 4096,
    'original': Infinity,
}

export function pictureMaxPixels(choice: string | undefined): number {
    return Object.hasOwn(attachedImagePixels, choice ?? '') ? attachedImagePixels[choice ?? ''] : attachedImagePixels['1024']
}

const ascii = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length))

/** The kind by the first bytes, never by the name. */
export function sniffPicture(bytes: Uint8Array): PictureType | null {
    if (bytes[0] === 0x89 && ascii(bytes, 1, 7) === 'PNG\r\n\u001a\n') {
        return 'image/png'
    }
    if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
        return 'image/jpeg'
    }
    if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') {
        return 'image/gif'
    }
    if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
        return 'image/webp'
    }
    return null
}

/** Where `%PDF-` starts within the first 1024 bytes, or -1. The bytes say what a file is, never its name. */
export function pdfHeaderAt(bytes: Uint8Array): number {
    return new TextDecoder('latin1').decode(bytes.subarray(0, 1028)).indexOf('%PDF-')
}

export interface PictureSize { width: number, height: number }

function jpegSize(bytes: Uint8Array): PictureSize | null {
    let at = 2
    while (at + 1 < bytes.length) {
        if (bytes[at] !== 0xFF) {
            return null
        }
        const marker = bytes[at + 1]
        if (marker === 0xFF) {
            at++
            continue
        }
        // Markers without a length.
        if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD9)) {
            at += 2
            continue
        }
        // A start of frame: every C0 to CF except the Huffman table, the reserved one and the arithmetic table.
        if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
            return at + 8 < bytes.length
                ? { height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8] }
                : null
        }
        const length = (bytes[at + 2] << 8) | bytes[at + 3]
        if (!(length >= 2)) {
            return null
        }
        at += 2 + length
    }
    return null
}

function webpSize(bytes: Uint8Array): PictureSize | null {
    if (bytes.length < 30) {
        return null
    }
    const le24 = (at: number) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)
    switch (ascii(bytes, 12, 4)) {
        case 'VP8X':
            return { width: le24(24) + 1, height: le24(27) + 1 }
        case 'VP8L': {
            const bits = (le24(21) | (bytes[24] << 24)) >>> 0
            return bytes[20] === 0x2F ? { width: (bits & 0x3FFF) + 1, height: ((bits >>> 14) & 0x3FFF) + 1 } : null
        }
        case 'VP8 ':
            return bytes[23] === 0x9D && bytes[24] === 0x01 && bytes[25] === 0x2A
                ? { width: (bytes[26] | (bytes[27] << 8)) & 0x3FFF, height: (bytes[28] | (bytes[29] << 8)) & 0x3FFF }
                : null
        default:
            return null
    }
}

/** The pixel size the header claims, or null when the header does not say one. */
export function pictureSize(bytes: Uint8Array, type: PictureType): PictureSize | null {
    let size: PictureSize | null = null
    if (type === 'image/png') {
        if (bytes.length >= 24 && ascii(bytes, 12, 4) === 'IHDR') {
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
            size = { width: view.getUint32(16), height: view.getUint32(20) }
        }
    } else if (type === 'image/gif') {
        if (bytes.length >= 10) {
            size = { width: bytes[6] | (bytes[7] << 8), height: bytes[8] | (bytes[9] << 8) }
        }
    } else if (type === 'image/jpeg') {
        size = jpegSize(bytes)
    } else {
        size = webpSize(bytes)
    }
    return size !== null && size.width > 0 && size.height > 0 ? size : null
}

/** `width` x `height` scaled down, never up, to at most `maxPixels` pixels and the longest side a JPEG may have. */
export function fitPixels(width: number, height: number, maxPixels: number): PictureSize {
    const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)), JPEG_SIDE_LIMIT / Math.max(width, height))
    return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) }
}

export function base64Of(bytes: Uint8Array): string {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
}

export type PictureFailure = 'image-broken' | 'image-too-large' | 'image-stopped'

export const PICTURE_FAILURE_TEXT: Readonly<Record<PictureFailure, string>> = {
    'image-broken': 'The picture could not be read; the file may be damaged.',
    'image-too-large': 'The picture has too many pixels to open.',
    'image-stopped': 'Stopped before the picture was read.',
}

export type PictureRead =
    | { ok: true, width: number, height: number, mimeType: string, data: string }
    | { ok: false, code: PictureFailure }

/**
 * The picture to send for a file: the file's own bytes when they are within `maxPixels` and `PICTURE_SEND_BYTES`, else a
 * JPEG made from it. A GIF is always made into a JPEG of its first frame, since not every provider takes one. Never throws.
 */
export async function readPicture(bytes: Uint8Array, type: PictureType, options: { maxPixels: number, decode: PictureDecoder, signal?: AbortSignal }): Promise<PictureRead> {
    const { maxPixels, decode, signal } = options
    if (signal?.aborted) {
        return { ok: false, code: 'image-stopped' }
    }
    const claimed = pictureSize(bytes, type)
    if (claimed === null) {
        return { ok: false, code: 'image-broken' }
    }
    if (claimed.width * claimed.height > PICTURE_PIXEL_LIMIT) {
        return { ok: false, code: 'image-too-large' }
    }
    try {
        const decoded = await decode(bytes, type)
        if (decoded === null) {
            return { ok: false, code: 'image-broken' }
        }
        try {
            const { width, height } = decoded
            if (signal?.aborted) {
                return { ok: false, code: 'image-stopped' }
            }
            if (type !== 'image/gif' && width * height <= maxPixels && bytes.length <= PICTURE_SEND_BYTES) {
                return { ok: true, width, height, mimeType: type, data: base64Of(bytes) }
            }
            let target = fitPixels(width, height, Math.min(maxPixels, JPEG_PIXEL_LIMIT))
            for (;;) {
                const jpeg = await decoded.toJpeg(target.width, target.height)
                if (signal?.aborted) {
                    return { ok: false, code: 'image-stopped' }
                }
                if (jpeg === null) {
                    return { ok: false, code: 'image-broken' }
                }
                if (jpeg.length <= PICTURE_SEND_BYTES) {
                    return { ok: true, width, height, mimeType: 'image/jpeg', data: base64Of(jpeg) }
                }
                if (target.width * target.height <= 1) {
                    return { ok: false, code: 'image-broken' }
                }
                target = fitPixels(target.width, target.height, (target.width * target.height) / 2)
            }
        } finally {
            decoded.release()
        }
    } catch {
        return { ok: false, code: 'image-broken' }
    }
}
