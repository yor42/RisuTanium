import { encodeCanonicalJson } from '../../storage/store2/format/canonicalJson'
import { oidOf } from './objectIds'

/**
 * The plaintext of an inlay object of the sync folder (#410 S3): `u32le metaLen || canonical meta || body`, where meta is
 * `{v:1, id, repr, mime, fields}`. The inlay's meta record is rewritten in place on the device while its body key is
 * write-once, so the meta travels inside the hashed bytes and a changed field changes the oid.
 */

/** The kind byte of an inlay object in the pack envelope. */
export const KIND_INLAY = 4

export type InlayRepr = 'blob' | 'string' | 'string16'

export interface InlayMeta {
    id: string
    repr: InlayRepr
    mime: string
    fields: Record<string, unknown>
}

/** An inlay as `openInlay` returns it: its meta, the body length and a front-to-back body source. */
export interface InlayInput {
    repr: InlayRepr
    mime: string
    fields: Record<string, unknown>
    len: number
    source: {
        take(count: number): Promise<Uint8Array>
        close(): Promise<void>
    }
}

const DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const REPRS: ReadonlySet<string> = new Set(['blob', 'string', 'string16'])

export function encodeInlayPlain(meta: InlayMeta, body: Uint8Array): Uint8Array {
    const head = encodeCanonicalJson({ v: 1, id: meta.id, repr: meta.repr, mime: meta.mime, fields: meta.fields })
    const out = new Uint8Array(4 + head.length + body.length)
    new DataView(out.buffer).setUint32(0, head.length, true)
    out.set(head, 4)
    out.set(body, 4 + head.length)
    return out
}

/** The plaintext of `inlay` read to its end; the source is closed either way. */
export async function inlayPlainOf(id: string, inlay: InlayInput): Promise<Uint8Array> {
    let body: Uint8Array
    try {
        body = inlay.len === 0 ? new Uint8Array(0) : await inlay.source.take(inlay.len)
    } finally {
        await inlay.source.close()
    }
    if (body.length !== inlay.len) {
        throw new RangeError('The inlay body is not the length its record says')
    }
    return encodeInlayPlain({ id, repr: inlay.repr, mime: inlay.mime, fields: inlay.fields }, body)
}

export function inlayOid(kId: Uint8Array, plain: Uint8Array): Uint8Array {
    return oidOf(kId, KIND_INLAY, plain)
}

/** The meta and body of an inlay plaintext, or null for anything that is not exactly what `encodeInlayPlain` writes. */
export function decodeInlayPlain(plain: Uint8Array): { meta: InlayMeta, body: Uint8Array } | null {
    if (plain.length < 4) {
        return null
    }
    const metaLen = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint32(0, true)
    if (metaLen > plain.length - 4) {
        return null
    }
    const head = plain.subarray(4, 4 + metaLen)
    let parsed: unknown
    try {
        parsed = JSON.parse(DECODER.decode(head))
    } catch {
        return null
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null
    }
    const record = parsed as Record<string, unknown>
    const { v, id, repr, mime, fields } = record
    if (v !== 1 || typeof id !== 'string' || typeof repr !== 'string' || !REPRS.has(repr) || typeof mime !== 'string'
        || fields === null || typeof fields !== 'object' || Array.isArray(fields)) {
        return null
    }
    const meta: InlayMeta = { id, repr: repr as InlayRepr, mime, fields: fields as Record<string, unknown> }
    const body = plain.subarray(4 + metaLen)
    const again = encodeInlayPlain(meta, body)
    if (again.length !== plain.length || again.some((byte, i) => byte !== plain[i])) {
        return null
    }
    return { meta, body }
}
