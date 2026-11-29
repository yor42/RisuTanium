// The vocabulary a drop is built from: the shown container of each row, the position among its siblings, and the
// builder's verdict on a place (`loreMoveOutcome`), which the list asks before it offers a drop.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import type { LiveReader } from '../../history/historyModel'
import { displayParentKeys, siblingPlace, trackedOf } from '../loreListModel'
import { loreMove, loreMoveOutcome, type LoreMove } from '../loreListOps'

type Row = Record<string, unknown>
// Rows come from the classic producer's golden, as in loreListOps.test.ts.
const golden: { blank: { globalLore: Row[] } } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../history/tests/fixtures/loreClassic.golden.json'), 'utf8'))

function entry(comment: string, extra: Row = {}): Row {
    return { ...golden.blank.globalLore[0], comment, content: `body ${comment}`, ...extra }
}
function folder(key: string, comment: string, extra: Row = {}): Row {
    return { ...golden.blank.globalLore[1], key, comment, ...extra }
}

describe('L-P2: displayParentKeys and siblingPlace', () => {
    test('a nested folder, an orphan, a cycle, a duplicate key and elements that are not objects', () => {
        const nested = [folder('K1', 'F'), entry('a', { folder: 'K1' }), folder('K2', 'G', { folder: 'K1' }), entry('g', { folder: 'K2' }), entry('top')]
        expect(displayParentKeys(nested)).toEqual([null, 'K1', 'K1', 'K2', null])
        expect(displayParentKeys([entry('o', { folder: 'GONE' })])).toEqual([null])
        const cycle = [folder('A', 'FA', { folder: 'B' }), folder('B', 'FB', { folder: 'A' }), entry('x', { folder: 'A' })]
        expect(displayParentKeys(cycle)).toEqual([null, null, 'A'])
        const twins = [folder('K', 'T'), folder('K', 'F2'), entry('c', { folder: 'K' })]
        expect(displayParentKeys(twins)).toEqual([null, null, 'K'])
        expect(displayParentKeys([null, 'x', 5, []])).toEqual([null, null, null, null])
    })

    test('the 1-based position among the rows shown under the same container, in index order', () => {
        const rows = [folder('K1', 'F'), entry('a', { folder: 'K1' }), folder('K2', 'G', { folder: 'K1' }), entry('g', { folder: 'K2' }), entry('top'), null]
        expect(siblingPlace(rows, 2)).toEqual({ container: 'K1', n: 2, total: 2 })
        expect(siblingPlace(rows, 3)).toEqual({ container: 'K2', n: 1, total: 1 })
        expect(siblingPlace(rows, 4)).toEqual({ container: null, n: 2, total: 3 })
        expect(siblingPlace(rows, 5)).toEqual({ container: null, n: 3, total: 3 })
    })
})

describe('L-P1: loreMoveOutcome equals what the builder does', () => {
    const rows = [entry('A'), folder('K1', 'F'), entry('B'), entry('c1', { folder: 'K1' }), entry('C'), entry('c2', { folder: 'K1' })]
    const interleaved = [entry('cb', { folder: 'K' }), entry('S'), folder('K', 'F'), entry('T'), entry('X'), 'scalar']

    function built(list: readonly unknown[], from: number, move: LoreMove): 'ok' | 'unchanged' | 'refused' {
        const tracked = trackedOf(list, from)
        if (tracked === null) throw new Error('no row')
        const op = loreMove(tracked, from, move)
        const result = op.build('step-1', { objList: () => list } as unknown as LiveReader)
        if (result.ok === false) return result.reason === 'unchanged' ? 'unchanged' : 'refused'
        return 'ok'
    }

    test.each([['classic rows', rows, [null, 'K1']], ['interleaved rows', interleaved, [null, 'K', 'GONE']]] as const)('every source and place of %s', (_name, list, containers) => {
        const seen = new Set<string>()
        for (let from = 0; from < list.length; from++) {
            const source = trackedOf(list, from)
            if (source === null) continue
            for (const container of containers) {
                for (let before = -1; before < list.length; before++) {
                    const anchor = before === -1 ? null : trackedOf(list, before)
                    const move: LoreMove = { container, before: anchor, beforeHint: before }
                    const outcome = loreMoveOutcome(list, source, from, move)
                    expect(outcome).toBe(built(list, from, move))
                    seen.add(outcome)
                }
            }
        }
        expect([...seen].sort()).toEqual(['ok', 'refused', 'unchanged'])
    })

    test('the older move variants report the same way', () => {
        const tracked = trackedOf(rows, 0)!
        expect(loreMoveOutcome(rows, tracked, 0, 'up')).toBe('unchanged')
        expect(loreMoveOutcome(rows, tracked, 0, 'down')).toBe('ok')
        expect(loreMoveOutcome(rows, tracked, 0, { to: 'GONE' })).toBe('refused')
        expect(loreMoveOutcome([], tracked, 0, 'down')).toBe('refused')
    })
})
