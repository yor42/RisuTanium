/**
 * The device's leaf table of the sync folder (#410): for a store2 unit tail, the object id its frame had the last time
 * this device hashed it, with the Ref length and checksum it was hashed under and the frame's `fmt` byte. Store2 unit keys
 * are write-once, so a tail whose Ref still names the same length and checksum names the same bytes and its oid is reused
 * without reading the unit. The table is device state: it is never uploaded and Rust treats its bytes as opaque.
 *
 * Layout (all integers little-endian):
 *
 *   "RTST"  u16 version (1)  u32 count
 *   count entries sorted by tail bytes, strictly ascending:
 *     u8 tailLen (1..255)  tail (utf8)  oid (32)  u32 bytes  u32 crc  u8 fmt (1..255)
 *
 * A reader answers `newer` for a version above 1 and `damaged` for anything else that does not parse exactly, so a table it
 * cannot trust is never half used.
 */

export const TABLE_VERSION = 1
export const TABLE_OID_LEN = 32

const MAGIC = Uint8Array.of(0x52, 0x54, 0x53, 0x54)
const HEADER_LEN = 10
const FIXED_ENTRY_LEN = 1 + TABLE_OID_LEN + 4 + 4 + 1
const ENCODER = new TextEncoder()
const DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

export interface TableEntry {
    oid: Uint8Array
    /** The framed length of the unit as its Ref states it. */
    bytes: number
    /** The payload checksum of the unit as its Ref states it. */
    crc: number
    /** The frame's `fmt` byte, kept so a leaf that is not read still counts toward the root's `max`. */
    fmt: number
}

export type SyncTable = ReadonlyMap<string, TableEntry>

export type TableRead =
    | { readonly status: 'ok', readonly table: Map<string, TableEntry> }
    | { readonly status: 'newer' }
    | { readonly status: 'damaged', readonly reason: string }

function compareBytes(a: Uint8Array, b: Uint8Array): number {
    const common = Math.min(a.length, b.length)
    for (let i = 0; i < common; i++) {
        if (a[i] !== b[i]) {
            return a[i] - b[i]
        }
    }
    return a.length - b.length
}

export function encodeSyncTable(table: SyncTable): Uint8Array {
    const rows = [...table].map(([tail, entry]) => ({ tail: ENCODER.encode(tail), entry }))
    rows.sort((a, b) => compareBytes(a.tail, b.tail))
    let total = HEADER_LEN
    for (const { tail, entry } of rows) {
        if (tail.length < 1 || tail.length > 255) {
            throw new RangeError('A table tail is 1 to 255 bytes')
        }
        if (entry.oid.length !== TABLE_OID_LEN) {
            throw new RangeError('A table oid is 32 bytes')
        }
        if (!Number.isInteger(entry.fmt) || entry.fmt < 1 || entry.fmt > 255) {
            throw new RangeError('A table fmt is 1 to 255')
        }
        for (const value of [entry.bytes, entry.crc]) {
            if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
                throw new RangeError('A table length and checksum are u32')
            }
        }
        total += tail.length + FIXED_ENTRY_LEN
    }
    const out = new Uint8Array(total)
    const view = new DataView(out.buffer)
    out.set(MAGIC, 0)
    view.setUint16(4, TABLE_VERSION, true)
    view.setUint32(6, rows.length, true)
    let at = HEADER_LEN
    for (const { tail, entry } of rows) {
        out[at++] = tail.length
        out.set(tail, at)
        at += tail.length
        out.set(entry.oid, at)
        at += TABLE_OID_LEN
        view.setUint32(at, entry.bytes, true)
        view.setUint32(at + 4, entry.crc, true)
        out[at + 8] = entry.fmt
        at += 9
    }
    return out
}

export function decodeSyncTable(bytes: Uint8Array): TableRead {
    const damaged = (reason: string): TableRead => ({ status: 'damaged', reason })
    if (bytes.length < HEADER_LEN) {
        return damaged('cut off inside the header')
    }
    for (let i = 0; i < MAGIC.length; i++) {
        if (bytes[i] !== MAGIC[i]) {
            return damaged('wrong magic')
        }
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const version = view.getUint16(4, true)
    if (version > TABLE_VERSION) {
        return { status: 'newer' }
    }
    if (version !== TABLE_VERSION) {
        return damaged('unknown version')
    }
    const count = view.getUint32(6, true)
    if (count > (bytes.length - HEADER_LEN) / (FIXED_ENTRY_LEN + 1)) {
        return damaged('the count does not fit the bytes')
    }
    const table = new Map<string, TableEntry>()
    let at = HEADER_LEN
    let previous: Uint8Array | null = null
    for (let i = 0; i < count; i++) {
        if (at >= bytes.length) {
            return damaged('cut off inside an entry')
        }
        const tailLen = bytes[at++]
        if (tailLen === 0 || at + tailLen + FIXED_ENTRY_LEN - 1 > bytes.length) {
            return damaged('an entry is empty or cut off')
        }
        const tailBytes = bytes.slice(at, at + tailLen)
        if (previous !== null && compareBytes(previous, tailBytes) >= 0) {
            return damaged('the entries are not strictly ascending')
        }
        previous = tailBytes
        let tail: string
        try {
            tail = DECODER.decode(tailBytes)
        } catch {
            return damaged('a tail is not utf8')
        }
        at += tailLen
        const oid = bytes.slice(at, at + TABLE_OID_LEN)
        at += TABLE_OID_LEN
        const entryBytes = view.getUint32(at, true)
        const crc = view.getUint32(at + 4, true)
        const fmt = bytes[at + 8]
        at += 9
        if (fmt === 0) {
            return damaged('an entry has fmt 0')
        }
        table.set(tail, { oid, bytes: entryBytes, crc, fmt })
    }
    if (at !== bytes.length) {
        return damaged('bytes follow the last entry')
    }
    return { status: 'ok', table }
}

export interface RestoreSignalInput {
    /** The table as it was read: a missing or failing table is never a restore signal; it is its own case. */
    table: SyncTable | null
    /** Leaves the walk asked the table about (fresh, not a parent type, not a derived list). */
    eligible: number
    /** Of those, the leaves the table answered with a matching Ref. */
    hits: number
}

/**
 * Whether the store looks restored over this folder's base: an intact, non-empty table, at least one leaf it could have
 * known, and not one of them known. A restore mints every unit key again while an ordinary edit keeps most of them, so a
 * single hit rules a restore out. Table misses alone (a new device, a damaged table) never fire it.
 */
export function restoreSignal(input: RestoreSignalInput): boolean {
    return input.table !== null && input.table.size > 0 && input.eligible > 0 && input.hits === 0
}
