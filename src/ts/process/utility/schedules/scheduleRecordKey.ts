/**
 * The per-attempt outbox record key, derived the way the host does (`SchedRecordKey.of`): a lowercase RFC 9562 UUIDv5 over SHA-1
 * of the namespace bytes and the UTF-8 name "<id>\n<slot>\n<slotAt>\n<attempt>". The intake uses it to attach a listing that carries
 * no readable blob to the occurrence it belongs to. The digest is synchronous and needs no platform crypto.
 */
const NAMESPACE = 'bfea0ad8-3343-5ccf-81b4-63097c527e49'

/** The attempt of a waiting call's key: runs use 1 to 3 and pages know 1 to 8, so it never equals a run record's key. */
export const PAUSE_ATTEMPT = 6

/** The attempt of the key of a run's summary record: pages know 1 to 8, so it is never a key of one of the occurrence's run records. */
export const SUMMARY_ATTEMPT = 9

/** The attempt of the key of a run's checklist record, apart from the summary's and every run record's. */
export const CHECKLIST_ATTEMPT = 10

/** The attempt of the key of a run's suggestion-cards record, apart from the summary's, the checklist's and every run record's. */
export const CARDS_ATTEMPT = 11

const NAMESPACE_BYTES: Uint8Array = (() => {
    const hex = NAMESPACE.replace(/-/g, '')
    const out = new Uint8Array(16)
    for (let i = 0; i < 16; i++) {
        out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    }
    return out
})()

const rotl = (value: number, bits: number): number => ((value << bits) | (value >>> (32 - bits))) >>> 0

function sha1(message: Uint8Array): Uint8Array {
    const padded = new Uint8Array(((message.length + 9 + 63) >> 6) << 6)
    padded.set(message)
    padded[message.length] = 0x80
    const view = new DataView(padded.buffer)
    view.setUint32(padded.length - 8, Math.floor((message.length * 8) / 0x100000000))
    view.setUint32(padded.length - 4, (message.length * 8) >>> 0)
    let h0 = 0x67452301
    let h1 = 0xefcdab89
    let h2 = 0x98badcfe
    let h3 = 0x10325476
    let h4 = 0xc3d2e1f0
    const w = new Uint32Array(80)
    for (let offset = 0; offset < padded.length; offset += 64) {
        for (let i = 0; i < 16; i++) {
            w[i] = view.getUint32(offset + i * 4)
        }
        for (let i = 16; i < 80; i++) {
            w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)
        }
        let a = h0
        let b = h1
        let c = h2
        let d = h3
        let e = h4
        for (let i = 0; i < 80; i++) {
            let f: number
            let k: number
            if (i < 20) {
                f = (b & c) | (~b & d)
                k = 0x5a827999
            } else if (i < 40) {
                f = b ^ c ^ d
                k = 0x6ed9eba1
            } else if (i < 60) {
                f = (b & c) | (b & d) | (c & d)
                k = 0x8f1bbcdc
            } else {
                f = b ^ c ^ d
                k = 0xca62c1d6
            }
            const temp = (rotl(a, 5) + (f >>> 0) + e + k + w[i]) >>> 0
            e = d
            d = c
            c = rotl(b, 30)
            b = a
            a = temp
        }
        h0 = (h0 + a) >>> 0
        h1 = (h1 + b) >>> 0
        h2 = (h2 + c) >>> 0
        h3 = (h3 + d) >>> 0
        h4 = (h4 + e) >>> 0
    }
    const out = new Uint8Array(20)
    const outView = new DataView(out.buffer)
    outView.setUint32(0, h0)
    outView.setUint32(4, h1)
    outView.setUint32(8, h2)
    outView.setUint32(12, h3)
    outView.setUint32(16, h4)
    return out
}

export function schedRecordKey(id: string, slot: string, slotAt: number, attempt: number): string {
    const name = new TextEncoder().encode(`${id}\n${slot}\n${slotAt}\n${attempt}`)
    const input = new Uint8Array(NAMESPACE_BYTES.length + name.length)
    input.set(NAMESPACE_BYTES)
    input.set(name, NAMESPACE_BYTES.length)
    const hash = sha1(input)
    hash[6] = (hash[6] & 0x0f) | 0x50
    hash[8] = (hash[8] & 0x3f) | 0x80
    let out = ''
    for (let i = 0; i < 16; i++) {
        if (i === 4 || i === 6 || i === 8 || i === 10) {
            out += '-'
        }
        out += hash[i].toString(16).padStart(2, '0')
    }
    return out
}
