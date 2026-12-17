import { RangeBatchReader, type ImportSource } from '../../importSource'
import { rangeSourceFrom, type RangeSource } from './rangeSource'
import type { ZipIndex } from './zip64Reader'

/**
 * Read-ahead for the `.rtb` restore copy from a picked file. A source whose calls cost more than their bytes
 * (`ImportSource.windowBytes`) offers `windowed`: given the ranges one pass will read, it fetches several of them per
 * underlying read. Every byte served is a byte the source returned during that pass, and a part of the wrong length is
 * never served (`RangeBatchReader` drops the batch and reads exactly), so the exact-or-`RtbCouldNotReadError` contract of
 * `RangeSource` holds.
 */

/** The restore's plain range source over a file; it windows only when the source declares a window. */
export function restoreRangeSourceOf(source: ImportSource): RangeSource {
    const plain = rangeSourceFrom(source)
    const windowBytes = source.windowBytes
    if (windowBytes === undefined) {
        return plain
    }
    return {
        ...plain,
        windowed(ranges: Float64Array): RangeSource {
            // Sorted by pair: the batch reader needs ascending starts, and a start must keep its own end.
            const count = ranges.length / 2
            const order = Array.from({ length: count }, (_, k) => k).sort((a, b) => (ranges[2 * a] - ranges[2 * b]) || (ranges[2 * a + 1] - ranges[2 * b + 1]))
            const sorted = new Float64Array(ranges.length)
            order.forEach((from, to) => {
                sorted[2 * to] = ranges[2 * from]
                sorted[2 * to + 1] = ranges[2 * from + 1]
            })
            const batch = new RangeBatchReader(source, source.size, sorted, windowBytes, source.windowGapBytes ?? 0)
            return rangeSourceFrom({ size: source.size, read: (start, end) => batch.read(start, end) })
        },
    }
}

/** The extent [local header offset, next entry's offset) of each copy entry, flat, in plan order. */
export function copyRanges(index: ZipIndex, copy: Uint32Array): Float64Array {
    const ranges = new Float64Array(copy.length * 2)
    for (let n = 0; n < copy.length; n++) {
        const i = copy[n]
        ranges[2 * n] = index.entry(i).offset
        ranges[2 * n + 1] = index.nextOffset(i)
    }
    return ranges
}
