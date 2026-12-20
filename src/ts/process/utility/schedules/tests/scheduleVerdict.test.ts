import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { attemptVerdict, type ListingState } from '../scheduleVerdict'

/**
 * A1-T31: the page's verdict table over the vectors the Kotlin `SchedVerdictTest` reads. Compatibility guard: the file is shared,
 * so a row the table gets wrong on either side fails one of the two suites.
 */

interface VerdictVector {
    name: string
    state: ListingState | 'none'
    outcome: string | null
    status: number | null
    detail: string | null
    reason: string | null
    row: string
    class: string
    settleReason: string
}

const vectors = JSON.parse(readFileSync(
    resolve(process.cwd(), 'src-tauri/gen/android/app/src/test/resources/sched/attempt-verdict-vectors.json'), 'utf8',
)) as { cases: VerdictVector[] }

describe('attemptVerdict over attempt-verdict-vectors.json', () => {
    test('the file carries every row V1 to V12', () => {
        expect(new Set(vectors.cases.map((vector) => vector.row))).toEqual(new Set(Array.from({ length: 12 }, (_, i) => `V${i + 1}`)))
    })

    test.each(vectors.cases.map((vector) => [vector.name, vector] as const))('%s', (_name, vector) => {
        const verdict = attemptVerdict({
            state: vector.state, outcome: vector.outcome, status: vector.status, detail: vector.detail, reason: vector.reason,
        })
        expect(verdict).toEqual({ row: vector.row, cls: vector.class, reason: vector.settleReason })
    })

    test('only a done status in 200 to 299 is a success, and only 429, 503 and 529 are retried', () => {
        for (let status = 100; status <= 599; status++) {
            const verdict = attemptVerdict({ state: 'terminal', outcome: 'done', status, detail: null, reason: null })
            expect(verdict.cls === 'success').toBe(status >= 200 && status <= 299)
            expect(verdict.cls === 'retry').toBe(status === 429 || status === 503 || status === 529)
        }
    })

    test('no state but a terminal one is a success', () => {
        for (const state of ['none', 'live', 'unreadable', 'incomplete', 'dead'] as const) {
            expect(attemptVerdict({ state, outcome: 'done', status: 200, detail: null, reason: null }).cls).not.toBe('success')
        }
    })
})