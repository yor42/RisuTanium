// @vitest-environment node
/**
 * The wire of `put_store2_units_b64` against the table shared with the Rust tests (`store2PutBatchCases.json`): the page's
 * frame encoder produces each case body, the reply parser accepts the case outcomes and rejects every breach of the stop
 * rule, and the chunk fake (built like the Rust command) gives the case outcomes and touches no file on a refusal. A pass
 * is not evidence about the native command; the table is what keeps the three implementations in step.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'android' }))

import { bytesToBase64 } from 'src/ts/storage/tauriByteTransport'
import { encodeStore2PutFrames, parseStore2PutReply } from 'src/ts/storage/tauriStore2Batch'
import { createFakeTauriFs } from './tauriFsFake'
import { createChunkedInvoke } from './tauriChunkFake'
import table from './store2PutBatchCases.json'

interface Case {
    name: string
    why: string
    body: string
    units?: { key: string, dataHex: string }[]
    existing?: { key: string, dataHex: string }[]
    refused?: string
    outcomes?: unknown[]
}

const cases: readonly Case[] = table.cases

function bytesOfHex(hex: string): Uint8Array {
    return Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
}

describe('T1 the page side of the shared cases', () => {
    test('the table has accepted and refused cases of every kind', () => {
        expect(cases.filter((c) => c.refused !== undefined).length).toBeGreaterThanOrEqual(6)
        expect(cases.filter((c) => c.outcomes !== undefined).length).toBeGreaterThanOrEqual(4)
    })

    test.each(cases.filter((c) => c.units !== undefined))('the encoder gives the body of $name', (c) => {
        const frames = encodeStore2PutFrames((c.units ?? []).map((u) => ({ key: u.key, bytes: bytesOfHex(u.dataHex) })))
        expect(bytesToBase64(frames)).toBe(c.body)
    })

    test.each(cases.filter((c) => c.outcomes !== undefined))('the reply parser accepts the outcomes of $name', (c) => {
        const outcomes = c.outcomes ?? []
        expect(parseStore2PutReply(outcomes, outcomes.length)).toEqual(outcomes)
    })

    test('the reply parser refuses a wrong length, an unknown kind, a non-array and a missing entry', () => {
        const ok = { k: 'ok', flushed: true }
        expect(() => parseStore2PutReply([ok], 2)).toThrow()
        expect(() => parseStore2PutReply([ok, ok], 1)).toThrow()
        expect(() => parseStore2PutReply([{ k: 'maybe' }], 1)).toThrow()
        expect(() => parseStore2PutReply([null], 1)).toThrow()
        expect(() => parseStore2PutReply({ length: 1 }, 1)).toThrow()
    })

    test('the reply parser refuses a skipped entry before any stop', () => {
        expect(() => parseStore2PutReply([{ k: 'skipped' }], 1)).toThrow()
        expect(() => parseStore2PutReply([{ k: 'ok', flushed: true }, { k: 'skipped' }], 2)).toThrow()
    })

    test.each([
        ['an ok after an error', [{ k: 'error', message: 'x' }, { k: 'ok', flushed: true }]],
        ['an ok after a skipped entry', [{ k: 'ok', flushed: false }, { k: 'skipped' }, { k: 'ok', flushed: true }]],
        ['a skipped entry after only flushed oks', [{ k: 'ok', flushed: true }, { k: 'skipped' }]],
        ['an ok after an exists', [{ k: 'ok', flushed: false }, { k: 'exists' }, { k: 'ok', flushed: false }]],
        ['a skipped entry before an exists', [{ k: 'skipped' }, { k: 'exists' }]],
    ])('the reply parser refuses %s', (_name, reply) => {
        expect(() => parseStore2PutReply(reply, reply.length)).toThrow()
    })

    test.each([
        ['an ok after an unflushed ok', [{ k: 'ok', flushed: false }, { k: 'ok', flushed: true }]],
        ['an exists after an unflushed ok', [{ k: 'ok', flushed: false }, { k: 'exists' }]],
        ['every unit unflushed', [{ k: 'ok', flushed: false }, { k: 'ok', flushed: false }, { k: 'ok', flushed: false }]],
        ['an unflushed ok between flushed ones, then exists and skipped', [{ k: 'ok', flushed: true }, { k: 'ok', flushed: false }, { k: 'exists' }, { k: 'skipped' }]],
        ['a skipped entry after an unflushed ok (the per-file stop)', [{ k: 'ok', flushed: true }, { k: 'ok', flushed: false }, { k: 'skipped' }]],
        ['an error after exists (the held routine abandons the batch)', [{ k: 'error', message: 'x' }, { k: 'exists' }, { k: 'error', message: 'x' }]],
        ['an unflushed ok then an error and skipped',[{ k: 'ok', flushed: false }, { k: 'error', message: 'x' }, { k: 'skipped' }]],
    ])('the reply parser accepts %s', (_name, reply) => {
        expect(parseStore2PutReply(reply, reply.length)).toEqual(reply)
    })

    test('the reply parser accepts only skipped after the terminal entry, and reads a missing flushed as not flushed', () => {
        expect(parseStore2PutReply([{ k: 'exists' }, { k: 'skipped' }], 2)).toEqual([{ k: 'exists' }, { k: 'skipped' }])
        expect(parseStore2PutReply([{ k: 'ok' }], 1)).toEqual([{ k: 'ok', flushed: false }])
    })

    test('the reply parser accepts the outcomes of every trace of the shared table, in every mode', () => {
        const entries = (table as { stepTraces: { entries: { name: string, outcomes: { k: string }[] }[] } }).stepTraces.entries
        expect(entries.length).toBeGreaterThanOrEqual(15)
        for (const entry of entries) {
            const parsed = parseStore2PutReply(entry.outcomes, entry.outcomes.length)
            expect(parsed.map((outcome) => outcome.k), entry.name).toEqual(entry.outcomes.map((outcome) => outcome.k))
        }
    })
})

describe('T2 the chunk fake against the shared cases', () => {
    test.each(cases)('$name: $why', async (c) => {
        const fs = createFakeTauriFs()
        const fake = createChunkedInvoke(fs)
        for (const planted of c.existing ?? []) {
            fs.plant(planted.key, bytesOfHex(planted.dataHex))
        }
        const before = new Set(fs.files.keys())

        if (c.refused !== undefined) {
            await expect(fake.invoke('put_store2_units_b64', { body: c.body })).rejects.toBeDefined()
            expect(new Set(fs.files.keys())).toEqual(before)
            return
        }
        const reply = await fake.invoke('put_store2_units_b64', { body: c.body })
        expect(reply).toEqual(c.outcomes)
        const units = c.units ?? []
        for (const [i, outcome] of (c.outcomes ?? []).entries()) {
            const stored = fs.files.get(units[i].key)
            const planted = (c.existing ?? []).find((p) => p.key === units[i].key)
            const expected = (outcome as { k: string }).k === 'ok' ? units[i].dataHex : planted?.dataHex
            expect(stored === undefined ? undefined : Buffer.from(stored).toString('hex')).toBe(expected)
        }
    })
})
