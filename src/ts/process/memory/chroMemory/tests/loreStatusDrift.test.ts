// T11 drift guard: every dense reason the recall step or the embedder gate emits is in the status table, so a new reason
// cannot silently read as a generic keywords-only line. It scans the source text of the emitters.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { LORE_REASON_KEYS } from '../loreStatus'

const DIR = resolve(process.cwd(), 'src/ts/process/memory/chroMemory')
const read = (name: string): string => readFileSync(resolve(DIR, name), 'utf8')

// `record('state', 'reason'`, `reason: 'x'` and `offStatus('x'`; a reason of a paused state is the provider class table.
const RECORD = /record\('(off|building|partial|ready|paused)',\s*'([a-z-]+)'/g
const REASON_PROP = /reason:\s*'([a-z-]+)'/g
const OFF_STATUS = /offStatus\('([a-z-]+)'/g
// The building state picks its reason with a ternary on the fill being busy.
const BUILDING_TERNARY = /record\('building',\s*st\.busy \? '([a-z-]+)' : '([a-z-]+)'/g

function literals(source: string, pattern: RegExp, group: number): string[] {
    return [...source.matchAll(pattern)].map((m) => m[group])
}

describe('T11 every emitted dense reason has a status line', () => {
    const recall = read('loreRecall.ts')
    const embedder = read('denseEmbedder.ts')

    test('the scan finds the emitters (a pattern that matches nothing proves nothing)', () => {
        const found = [
            ...literals(recall, RECORD, 2),
            ...literals(recall, REASON_PROP, 1),
            ...literals(embedder, REASON_PROP, 1),
            ...literals(recall, BUILDING_TERNARY, 1),
            ...literals(recall, BUILDING_TERNARY, 2),
        ]
        expect(found.length).toBeGreaterThan(10)
        expect(found).toContain('no-vectors')
        expect(found).toContain('local-model-on-phone')
    })

    test('every reason of the recall step and the embedder gate is in LORE_REASON_KEYS, except the paused-state reasons', () => {
        const pausedReasons = new Set(literals(recall, /record\('paused',\s*'([a-z-]+)'/g, 1))
        const emitted = new Set([
            ...literals(recall, RECORD, 2),
            ...literals(recall, REASON_PROP, 1),
            ...literals(recall, OFF_STATUS, 1),
            ...literals(recall, BUILDING_TERNARY, 1),
            ...literals(recall, BUILDING_TERNARY, 2),
            ...literals(embedder, REASON_PROP, 1),
        ])
        for (const reason of emitted) {
            if (pausedReasons.has(reason)) continue
            expect(Object.keys(LORE_REASON_KEYS), reason).toContain(reason)
        }
    })

    test('the persistence reasons assigned by name are in the table too', () => {
        for (const reason of ['persist-failed', 'read-only', 'cap']) {
            expect(recall, reason).toContain(`'${reason}'`)
            expect(Object.keys(LORE_REASON_KEYS), reason).toContain(reason)
        }
    })
})
