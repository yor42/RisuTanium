import { beforeEach, describe, expect, test } from 'vitest'
import { readDirectory, readEntry } from 'src/ts/drive/rtb/zip64Reader'
import { Zip64Writer } from 'src/ts/drive/rtb/zip64Writer'
import {
    noteRtbCopyEntries,
    noteRtbCopyStage,
    resetRtbCopyTimers,
    rtbCopyPageSnapshot,
    RTB_COPY_SERIES_EVERY,
    type RtbCopyTimersHandle,
} from 'src/ts/drive/rtbCopyTimers'
import { SegmentSink } from './segmentSink'
import { rangeSourceOfSink } from './sparseSource'

const CREATED = Date.UTC(2024, 1, 3, 4, 5, 6)

function handle(): RtbCopyTimersHandle {
    const found = (globalThis as { __risuRtbCopyTimers?: RtbCopyTimersHandle }).__risuRtbCopyTimers
    expect(found).toBeDefined()
    return found!
}

beforeEach(() => {
    resetRtbCopyTimers()
})

describe('rtb copy timers in a measurement build', () => {
    test('a stage accumulates its count, total and longest span', () => {
        noteRtbCopyStage('sourceRead', 4)
        noteRtbCopyStage('sourceRead', 10)
        noteRtbCopyStage('crc', 1)
        const page = rtbCopyPageSnapshot()
        expect(page.sourceRead).toEqual({ n: 2, ms: 14, maxMs: 10 })
        expect(page.crc).toEqual({ n: 1, ms: 1, maxMs: 1 })
        expect(page.invoke).toEqual({ n: 0, ms: 0, maxMs: 0 })
    })

    test('a snapshot is a copy that later notes do not change', () => {
        noteRtbCopyStage('yield', 3)
        const before = rtbCopyPageSnapshot()
        noteRtbCopyStage('yield', 3)
        expect(before.yield.n).toBe(1)
    })

    test('reset clears the totals and the series', async () => {
        noteRtbCopyStage('batchCall', 7)
        noteRtbCopyEntries(RTB_COPY_SERIES_EVERY)
        expect((await handle().snapshot()).series).toHaveLength(1)
        await handle().reset()
        const after = await handle().snapshot()
        expect(after.page.batchCall.n).toBe(0)
        expect(after.series).toEqual([])
    })

    test('the series takes a row at every multiple of the interval and no other entry', async () => {
        noteRtbCopyStage('addWait', 2)
        for (let n = 1; n <= RTB_COPY_SERIES_EVERY * 2; n++) {
            noteRtbCopyEntries(n)
        }
        const { series } = await handle().snapshot()
        expect(series.map((row) => row.entries)).toEqual([RTB_COPY_SERIES_EVERY, RTB_COPY_SERIES_EVERY * 2])
        expect(series[0].totals.addWait.n).toBe(1)
    })

    test('the native read answers null where the command is absent', async () => {
        expect((await handle().snapshot()).native).toBeNull()
    })

    test('readEntry times its source reads and its CRC and delivers the same bytes', async () => {
        const sink = new SegmentSink()
        const writer = new Zip64Writer({ sink, createdAt: CREATED })
        const bodies = [Uint8Array.of(1, 2, 3), Uint8Array.of(9, 8), Uint8Array.of(7)]
        for (let i = 0; i < bodies.length; i++) {
            await writer.addBuffered(`x/${i}`, 0, bodies[i], bodies[i].length)
        }
        await writer.finish()
        const source = rangeSourceOfSink(sink)
        const walked = await readDirectory(source)
        const index = walked.index!
        resetRtbCopyTimers()
        for (let i = 0; i < bodies.length; i++) {
            const delivered: number[] = []
            const result = await readEntry(source, index, i, (chunk) => {
                delivered.push(...chunk)
            })
            expect(result.ok).toBe(true)
            expect(Uint8Array.from(delivered)).toEqual(bodies[i])
        }
        const page = rtbCopyPageSnapshot()
        // Each entry reads its local header, its name and its body.
        expect(page.sourceRead.n).toBe(bodies.length * 3)
        expect(page.crc.n).toBe(bodies.length)
    })
})
