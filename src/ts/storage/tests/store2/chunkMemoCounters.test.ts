// @vitest-environment node
/**
 * The chunk-memo counters a measurement build records at the unit sink (storesave #1967): per pass, how many chunks the
 * memo answered, missed or refused, the bytes framed and digested, the payload text built and the time a hit took. The
 * counters are read-only: the units, keys, refs, digests and the memo's own state are the same with or without them.
 * Labels: mutant killer (fails when the counting rule is broken), guard (passes before and after).
 */
import { afterEach, describe, expect, test, vi } from 'vitest'

const flag = vi.hoisted(() => ({ measure: true }))

vi.mock('src/ts/process/memory/measureFlag', () => ({
    get MEASURE() {
        return flag.measure
    },
}))

import { isWrittenUnit, type EncodedUnit, type PreviousEncoding, type ReusableUnit, type SplitRecorder } from '../../store2/codec'
import { ChunkMemo, chunkMemoChargeOf } from '../../store2/codec/chunkMemo'
import { UnitSink } from '../../store2/codec/reuse'
import { canonicalJson, UNIT_TYPE } from '../../store2/format'
import { seededEnv } from './codecFixtures'

const CHUNK = UNIT_TYPE.chatChunk
const FAMILY = 'chat:u1:c1:chunk:'

afterEach(() => {
    flag.measure = true
    vi.restoreAllMocks()
})

interface Recorded {
    recorder: SplitRecorder
    unitCosts: Array<{ encodeMs: number, digestMs: number, framedBytes: number }>
    chunks: Array<{ hit: boolean, refused: boolean, payloadChars: number, hitMs: number }>
    reads: () => number
}

// A counting clock: every read advances by one, so a span is the number of reads it contains plus one.
function recorderOf(): Recorded {
    let reads = 0
    const unitCosts: Recorded['unitCosts'] = []
    const chunks: Recorded['chunks'] = []
    const recorder: SplitRecorder = {
        now: () => reads++,
        section: 'characters',
        addMs: () => {},
        splitUnitCost: (encodeMs, digestMs, framedBytes) => { unitCosts.push({ encodeMs, digestMs, framedBytes }) },
        splitChunk: (hit, refused, payloadChars, hitMs) => { chunks.push({ hit, refused, payloadChars, hitMs }) },
        splitModuleCount: () => {},
        splitCharacter: () => {},
        splitAmbiguous: () => {},
    }
    return { recorder, unitCosts, chunks, reads: () => reads }
}

function bodyOf(data: string): { v: 1, msgs: { role: string, data: string }[] } {
    return { v: 1, msgs: [{ role: 'user', data }] }
}

function encodeChunks(
    bodies: readonly object[], previous: PreviousEncoding | null, seed: number, memo: ChunkMemo | undefined, recorder?: SplitRecorder,
    family: string = FAMILY,
): EncodedUnit[] {
    const sink = new UnitSink(seededEnv(seed), previous, undefined, {
        ...(memo === undefined ? {} : { chunkMemo: memo }),
        ...(recorder === undefined ? {} : { split: recorder }),
    })
    bodies.forEach((body, index) => {
        sink.putReusing(`${family}${index}`, CHUNK, body, family)
    })
    return sink.units
}

function previousOf(units: readonly EncodedUnit[], keepBytes = false): PreviousEncoding {
    const held = new Map<string, ReusableUnit>()
    for (const unit of units) {
        held.set(unit.identity, keepBytes && isWrittenUnit(unit)
            ? { key: unit.key, type: unit.type, ref: unit.ref, digest: unit.digest, bytes: unit.bytes }
            : { key: unit.key, type: unit.type, ref: unit.ref, digest: unit.digest })
    }
    return { units: held, entities: new Map() }
}

describe('the counters at the unit sink', () => {
    test('a first encode misses every chunk, frames every byte it digests and builds the payload text', () => {
        const memo = new ChunkMemo()
        const bodies = [bodyOf('a'.repeat(500)), bodyOf('b'.repeat(700))]
        const seen = recorderOf()
        const units = encodeChunks(bodies, null, 1, memo, seen.recorder)

        expect(seen.chunks.map(chunk => chunk.hit)).toEqual([false, false])
        expect(seen.chunks.map(chunk => chunk.refused)).toEqual([false, false])
        expect(seen.chunks.map(chunk => chunk.payloadChars)).toEqual(bodies.map(body => canonicalJson(body).length))
        expect(seen.unitCosts.reduce((sum, cost) => sum + cost.framedBytes, 0)).toBe(units.reduce((sum, unit) => sum + unit.ref[1], 0))
    })

    // Mutant killer: a refusal flag taken from the wrong side counts the kept chunks as refused.
    test('T15 refusals equal the false answers of the memo, and chunks equal hits plus misses', () => {
        const text = bodyOf('x'.repeat(2000))
        const payload = canonicalJson(text)
        // One character holds one chunk text: the others of the same character are refused.
        const memo = new ChunkMemo(chunkMemoChargeOf(payload) + 1, chunkMemoChargeOf(payload) * 10)
        const answers: boolean[] = []
        const original = memo.remember.bind(memo)
        vi.spyOn(memo, 'remember').mockImplementation((...args: Parameters<ChunkMemo['remember']>) => {
            const kept = original(...args)
            answers.push(kept)
            return kept
        })
        const seen = recorderOf()
        encodeChunks([text, text, text, text], null, 1, memo, seen.recorder)

        const refused = seen.chunks.filter(chunk => chunk.refused).length
        expect(answers.filter(kept => !kept).length).toBeGreaterThan(0)
        expect(refused).toBe(answers.filter(kept => !kept).length)
        const hits = seen.chunks.filter(chunk => chunk.hit).length
        const misses = seen.chunks.filter(chunk => !chunk.hit).length
        expect(seen.chunks.length).toBe(hits + misses)
        expect(refused).toBeLessThanOrEqual(misses)
    })

    // Mutant killer: a hit counted on a digest match whose previous unit cannot be taken (it keeps its bytes).
    test('T15b a digest match whose previous unit cannot be reused counts as a miss', () => {
        const memo = new ChunkMemo()
        const bodies = [bodyOf('a'.repeat(300)), bodyOf('b'.repeat(300))]
        const first = encodeChunks(bodies, null, 1, memo)
        const seen = recorderOf()
        encodeChunks(bodies, previousOf(first, true), 2, memo, seen.recorder)

        expect(seen.chunks.map(chunk => chunk.hit)).toEqual([false, false])
        expect(seen.chunks.every(chunk => chunk.hitMs === 0)).toBe(true)
    })

    test('a memo hit records the hit time once, no framed bytes and the payload length', () => {
        const memo = new ChunkMemo()
        const bodies = [bodyOf('a'.repeat(300)), bodyOf('b'.repeat(300))]
        const first = encodeChunks(bodies, null, 1, memo)
        const seen = recorderOf()
        encodeChunks(bodies, previousOf(first), 2, memo, seen.recorder)

        expect(seen.chunks.map(chunk => chunk.hit)).toEqual([true, true])
        expect(seen.chunks.map(chunk => chunk.payloadChars)).toEqual(bodies.map(body => canonicalJson(body).length))
        expect(seen.unitCosts).toEqual(seen.chunks.map(chunk => ({ encodeMs: chunk.hitMs, digestMs: 0, framedBytes: 0 })))
        // The hit path reads the clock twice per chunk (the start and the end), nothing more.
        expect(seen.reads()).toBe(bodies.length * 2)
        expect(seen.chunks.every(chunk => chunk.hitMs === 1)).toBe(true)
    })

    test('a chunk put without a memo is not a chunk', () => {
        const seen = recorderOf()
        encodeChunks([bodyOf('a'), bodyOf('b')], null, 1, undefined, seen.recorder)
        expect(seen.chunks).toEqual([])
        expect(seen.unitCosts).toHaveLength(2)
    })
})

describe('the counters change nothing the sink produces', () => {
    function run(measure: boolean, withRecorder: boolean): { units: EncodedUnit[], stats: { entries: number, charged: number }, digestOf: number, remember: number } {
        flag.measure = measure
        vi.restoreAllMocks()
        const digestOf = vi.spyOn(ChunkMemo.prototype, 'digestOf')
        const remember = vi.spyOn(ChunkMemo.prototype, 'remember')
        const memo = new ChunkMemo()
        const original = [bodyOf('a'.repeat(300)), bodyOf('b'.repeat(300)), bodyOf('c'.repeat(300))]
        const first = encodeChunks(original, null, 1, memo)
        const edited = [original[0], bodyOf('b'.repeat(299) + 'X'), original[2], bodyOf('d')]
        const units = encodeChunks(edited, previousOf(first), 9, memo, withRecorder ? recorderOf().recorder : undefined)
        return { units, stats: memo.stats(), digestOf: digestOf.mock.calls.length, remember: remember.mock.calls.length }
    }

    // Guard: passes with and without the counters.
    test('T16 units, keys, refs, digests, memo state and memo call counts are equal with the recorder, without it and with MEASURE off', () => {
        const recorded = run(true, true)
        const bare = run(true, false)
        const off = run(false, true)
        expect(recorded.units.length).toBeGreaterThan(0)
        for (const other of [bare, off]) {
            expect(recorded.units.map(unit => [unit.identity, unit.key, unit.reused, unit.digest, unit.ref])).toEqual(
                other.units.map(unit => [unit.identity, unit.key, unit.reused, unit.digest, unit.ref]))
            expect(recorded.stats).toEqual(other.stats)
            expect(recorded.digestOf).toBe(other.digestOf)
            expect(recorded.remember).toBe(other.remember)
        }
    })

    test('with MEASURE off the recorder is never called', () => {
        flag.measure = false
        const seen = recorderOf()
        encodeChunks([bodyOf('a'), bodyOf('b')], null, 1, new ChunkMemo(), seen.recorder)
        expect(seen.chunks).toEqual([])
        expect(seen.unitCosts).toEqual([])
        expect(seen.reads()).toBe(0)
    })
})
