/** Small picture files built in code, with the headers their real encoders write; no binary fixture. */
import { crc32, deflateSync } from 'node:zlib'

const bytes = (...values: number[]) => new Uint8Array(values)
const ascii = (text: string) => new TextEncoder().encode(text)
const be32 = (value: number) => bytes((value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255)
const le = (value: number, length: number) => new Uint8Array(length).map((_unused, index) => (value >>> (8 * index)) & 255)

export function joinBytes(...parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

function chunk(type: string, data: Uint8Array): Uint8Array {
    const body = joinBytes(ascii(type), data)
    return joinBytes(be32(data.length), body, be32(crc32(body)))
}

/** An 8-bit grayscale PNG whose header claims `width` x `height`; the pixel data is that of the first row only when huge. */
export function png(width: number, height: number): Uint8Array {
    const rows = width * height > 1e6 ? 1 : height
    return joinBytes(
        bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A),
        chunk('IHDR', joinBytes(be32(width), be32(height), bytes(8, 0, 0, 0, 0))),
        chunk('IDAT', new Uint8Array(deflateSync(new Uint8Array(rows * (Math.min(width, 4096) + 1))))),
        chunk('IEND', new Uint8Array(0)),
    )
}

/** SOI, a JFIF APP0, a quantization table, a fill byte and a baseline SOF0, then EOI. */
export function jpeg(width: number, height: number, marker = 0xC0): Uint8Array {
    const segment = (code: number, body: Uint8Array) => joinBytes(bytes(0xFF, code, (body.length + 2) >> 8, (body.length + 2) & 255), body)
    return joinBytes(
        bytes(0xFF, 0xD8),
        segment(0xE0, joinBytes(ascii('JFIF\0'), bytes(1, 1, 0, 0, 1, 0, 1, 0, 0))),
        segment(0xDB, new Uint8Array(65)),
        bytes(0xFF),
        segment(marker, bytes(8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0)),
        bytes(0xFF, 0xD9),
    )
}

export function gif(width: number, height: number): Uint8Array {
    return joinBytes(ascii('GIF89a'), le(width, 2), le(height, 2), bytes(0, 0, 0, 0x3B))
}

export function webp(kind: 'VP8 ' | 'VP8L' | 'VP8X', width: number, height: number): Uint8Array {
    const data = kind === 'VP8 '
        ? joinBytes(bytes(0x30, 0x01, 0x00, 0x9D, 0x01, 0x2A), le(width, 2), le(height, 2), new Uint8Array(6))
        : kind === 'VP8L'
            ? joinBytes(bytes(0x2F), le(((width - 1) | ((height - 1) << 14)) >>> 0, 4), new Uint8Array(6))
            : joinBytes(bytes(0, 0, 0, 0), le(width - 1, 3), le(height - 1, 3))
    const body = joinBytes(ascii('WEBP'), ascii(kind), le(data.length, 4), data)
    return joinBytes(ascii('RIFF'), le(body.length, 4), body)
}
