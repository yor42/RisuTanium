/**
 * Byte-level fixtures for the image header tests and the assistant image tests, written the way real encoders write the
 * containers: PNG with real CRC-32 chunks, RIFF/WebP with padded chunks, GIF89a with extensions and sub-blocks, JPEG segments.
 */
export function bytesOf(...parts: Array<number[] | Uint8Array>): Uint8Array {
    return Uint8Array.from(parts.flatMap((part) => Array.from(part)))
}

export function be32(value: number): number[] {
    return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]
}

export function le32(value: number): number[] {
    return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255]
}

export function le16(value: number): number[] {
    return [value & 255, (value >>> 8) & 255]
}

export function ascii(text: string): number[] {
    return Array.from(text, (character) => character.charCodeAt(0))
}

const CRC_TABLE = (() => {
    const table: number[] = []
    for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        }
        table.push(c >>> 0)
    }
    return table
})()

function crc32(data: number[]): number {
    let c = 0xffffffff
    for (const byte of data) {
        c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8)
    }
    return (c ^ 0xffffffff) >>> 0
}

export function pngChunk(type: string, data: number[]): number[] {
    return [...be32(data.length), ...ascii(type), ...data, ...be32(crc32([...ascii(type), ...data]))]
}

export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

export interface PngOptions {
    width: number
    height: number
    /** `acTL` num_frames; omitted for a still PNG. */
    declared?: number
    /** How many `fcTL` chunks to write. */
    controls?: number
    omitIend?: boolean
}

export function png(options: PngOptions): Uint8Array {
    const chunks: number[][] = [pngChunk('IHDR', [...be32(options.width), ...be32(options.height), 8, 6, 0, 0, 0])]
    if (options.declared !== undefined) {
        chunks.push(pngChunk('acTL', [...be32(options.declared), ...be32(0)]))
    }
    const controls = options.controls ?? 0
    let sequence = 0
    for (let frame = 0; frame < controls; frame++) {
        chunks.push(pngChunk('fcTL', [...be32(sequence++), ...be32(options.width), ...be32(options.height), ...be32(0), ...be32(0), 0, 0, 0, 10, 0, 0]))
        chunks.push(frame === 0 ? pngChunk('IDAT', [0x78, 0x01, 0x01, 0, 0, 0xff, 0xff]) : pngChunk('fdAT', [...be32(sequence++), 0x78, 0x01, 0x01, 0, 0, 0xff, 0xff]))
    }
    if (controls === 0) {
        chunks.push(pngChunk('IDAT', [0x78, 0x01, 0x01, 0, 0, 0xff, 0xff]))
    }
    if (options.omitIend !== true) {
        chunks.push(pngChunk('IEND', []))
    }
    return bytesOf(PNG_SIGNATURE, ...chunks)
}

export function riffChunk(type: string, data: number[]): number[] {
    return [...ascii(type), ...le32(data.length), ...data, ...(data.length % 2 === 1 ? [0] : [])]
}

export function riffWebp(...chunks: number[][]): Uint8Array {
    const body = [...ascii('WEBP'), ...chunks.flat()]
    return bytesOf(ascii('RIFF'), le32(body.length), body)
}

export function le24(value: number): number[] {
    return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255]
}

export function vp8x(width: number, height: number, animated: boolean): number[] {
    return riffChunk('VP8X', [animated ? 0x02 : 0, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)])
}

export function anmf(payloadLength: number): number[] {
    // A frame header (x, y, width, height, duration, flags) followed by a payload of the given length.
    return riffChunk('ANMF', [...le24(0), ...le24(0), ...le24(0), ...le24(0), ...le24(100), 0, ...new Array<number>(payloadLength).fill(7)])
}

export function animatedWebp(width: number, height: number, payloadLengths: number[]): Uint8Array {
    return riffWebp(vp8x(width, height, true), riffChunk('ANIM', [0, 0, 0, 0, 0, 0]), ...payloadLengths.map(anmf))
}

export interface GifFrame {
    left: number
    top: number
    width: number
    height: number
}

export function gif(width: number, height: number, frames: GifFrame[], options: { extensions?: boolean, noTrailer?: boolean } = {}): Uint8Array {
    const parts: number[][] = [
        ascii('GIF89a'),
        [...le16(width), ...le16(height), 0xf0, 0, 0],
        [0, 0, 0, 255, 255, 255],
    ]
    if (options.extensions !== false) {
        parts.push([0x21, 0xff, 0x0b, ...ascii('NETSCAPE2.0'), 0x03, 0x01, 0, 0, 0x00])
    }
    for (const frame of frames) {
        if (options.extensions !== false) {
            parts.push([0x21, 0xf9, 0x04, 0x00, 10, 0, 0, 0x00])
        }
        parts.push([0x2c, ...le16(frame.left), ...le16(frame.top), ...le16(frame.width), ...le16(frame.height), 0x00])
        parts.push([0x02, 0x03, 0x44, 0x01, 0x00, 0x00])
    }
    if (options.noTrailer !== true) {
        parts.push([0x3b])
    }
    return bytesOf(...parts)
}

export function jpegSegment(marker: number, data: number[]): number[] {
    return [0xff, marker, ...be32(data.length + 2).slice(2), ...data]
}

export function jpeg(width: number, height: number, startOfFrame: number, options: { exifFirst?: boolean, scanFirst?: boolean } = {}): Uint8Array {
    const sof = jpegSegment(startOfFrame, [8, ...be32(height).slice(2), ...be32(width).slice(2), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])
    const exif = jpegSegment(0xe1, [...ascii('Exif'), 0, 0, ...new Array<number>(40).fill(1)])
    const scan = jpegSegment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0])
    const body = options.scanFirst === true ? [...scan, ...sof] : [...(options.exifFirst === true ? exif : []), ...sof, ...scan]
    return bytesOf([0xff, 0xd8], body, [0xff, 0xd9])
}

