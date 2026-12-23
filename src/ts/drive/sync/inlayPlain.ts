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

export type InlayHead =
    | { status: 'ok', meta: InlayMeta, bodyAt: number }
    /** The prefix ends inside the head; `need` is the head's length once its length field is readable. */
    | { status: 'short', need: number | null }
    | { status: 'invalid' }

/**
 * The meta of an inlay plaintext read from a prefix that holds at least the head, and the offset the body starts at. The
 * head must be exactly the canonical bytes `encodeInlayPlain` writes for its meta; whatever follows it is the body and is
 * not looked at.
 */
export function decodeInlayHead(prefix: Uint8Array): InlayHead {
    if (prefix.length < 4) {
        return { status: 'short', need: null }
    }
    const metaLen = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength).getUint32(0, true)
    const bodyAt = 4 + metaLen
    if (bodyAt > prefix.length) {
        return { status: 'short', need: bodyAt }
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(DECODER.decode(prefix.subarray(4, bodyAt)))
    } catch {
        return { status: 'invalid' }
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { status: 'invalid' }
    }
    const record = parsed as Record<string, unknown>
    const { v, id, repr, mime, fields } = record
    if (v !== 1 || typeof id !== 'string' || typeof repr !== 'string' || !REPRS.has(repr) || typeof mime !== 'string'
        || fields === null || typeof fields !== 'object' || Array.isArray(fields)) {
        return { status: 'invalid' }
    }
    const meta: InlayMeta = { id, repr: repr as InlayRepr, mime, fields: fields as Record<string, unknown> }
    const again = encodeInlayPlain(meta, new Uint8Array(0))
    if (again.length !== bodyAt || again.some((byte, i) => byte !== prefix[i])) {
        return { status: 'invalid' }
    }
    return { status: 'ok', meta, bodyAt }
}

/** The meta and body of an inlay plaintext, or null for anything that is not exactly what `encodeInlayPlain` writes. */
export function decodeInlayPlain(plain: Uint8Array): { meta: InlayMeta, body: Uint8Array } | null {
    const head = decodeInlayHead(plain)
    return head.status === 'ok' ? { meta: head.meta, body: plain.subarray(head.bodyAt) } : null
}
