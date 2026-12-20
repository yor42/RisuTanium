/**
 * The TS record-key derivation against the vector file the host's own test (`SchedVectorsTest`) pins to `SchedRecordKey.of`.
 * The mutants "SHA-1 replaced by a truncated digest", "version nibble not set" and "attempt left out of the name" turn it red.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { schedRecordKey } from '../scheduleRecordKey'

interface Vectors {
    cases: Array<{ id: string, slot: string, slotAt: number, attempt: number, key: string }>
}

const file = resolve(process.cwd(), 'src-tauri/gen/android/app/src/test/resources/sched/record-key-vectors.json')
const vectors = JSON.parse(readFileSync(file, 'utf8')) as Vectors

describe('the record key matches the host vectors', () => {
    test('the vector file carries enough cases, one of them non-ASCII', () => {
        expect(vectors.cases.length).toBeGreaterThanOrEqual(15)
        expect(vectors.cases.some((entry) => [...entry.id].some((ch) => ch.charCodeAt(0) > 0x7f))).toBe(true)
    })

    test.each(vectors.cases.map((entry) => [`${entry.id} #${entry.attempt} @${entry.slotAt}`, entry] as const))('%s', (_name, entry) => {
        expect(schedRecordKey(entry.id, entry.slot, entry.slotAt, entry.attempt)).toBe(entry.key)
    })
})
