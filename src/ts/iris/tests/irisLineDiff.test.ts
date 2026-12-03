import { describe, expect, test } from 'vitest'
import { diffView, lineDiff, linesOf, myersSearch, type DiffOp, type OpSearch } from '../irisLineDiff'
import { DIFF_MAX_EDITS, DIFF_MAX_MIDDLE_LINES, SHOWN_CHARS_MAX, SHOWN_LINES_MAX } from '../irisScriptCaps'

function replay(ops: readonly DiffOp[]): { before: string, after: string } {
    return {
        before: ops.filter((op) => op.kind !== 'add').map((op) => op.line).join('\n'),
        after: ops.filter((op) => op.kind !== 'del').map((op) => op.line).join('\n'),
    }
}

function rng(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        return state / 0x100000000
    }
}

function randomPair(next: () => number): [string, string] {
    const pool = ['a', 'b', 'c', 'd', '', 'x y', 'a\r', 'long line of text']
    const lines = (n: number): string[] => Array.from({ length: n }, () => pool[Math.floor(next() * pool.length)])
    const before = lines(Math.floor(next() * 30))
    const after = before.slice()
    for (let i = 0; i < 6; i++) {
        const at = Math.floor(next() * (after.length + 1))
        if (next() < 0.5) {
            after.splice(at, 1)
        } else {
            after.splice(at, 0, ...lines(1 + Math.floor(next() * 3)))
        }
    }
    return [before.join('\n') + (next() < 0.3 ? '\n' : ''), after.join('\n') + (next() < 0.3 ? '\n' : '')]
}

describe('lineDiff', () => {
    test('T4 the ops replay to both texts for seeded random and adversarial pairs', () => {
        const next = rng(7)
        const pairs: [string, string][] = [
            ['a\r\nb\r\n', 'a\r\nc\r\n'],
            ['x\n', 'x'],
            ['x', 'x\n'],
            ['', 'a\nb'],
            ['a\nb', ''],
            ['', ''],
            [Array.from({ length: 3000 }, () => 'same long prefix line').join('\n') + '\nold', Array.from({ length: 3000 }, () => 'same long prefix line').join('\n') + '\nnew'],
        ]
        for (let i = 0; i < 300; i++) {
            pairs.push(randomPair(next))
        }
        for (const [before, after] of pairs) {
            const diff = lineDiff(before, after)
            expect(replay(diff.ops)).toEqual({ before: linesOf(before).join('\n'), after: linesOf(after).join('\n') })
        }
    })

    test('T4 a small change is found by the search, not the fallback, and keeps the unchanged lines', () => {
        const diff = lineDiff('a\nb\nc\nd', 'a\nb\nX\nd')
        expect(diff.fallback).toBe(false)
        expect(diff.long).toBe(false)
        expect(diff.ops.map((op) => op.kind)).toEqual(['keep', 'keep', 'del', 'add', 'keep'])
    })

    test('T4 a middle past the edit cap or the line cap falls back to the whole middle with long set', () => {
        const before = Array.from({ length: DIFF_MAX_EDITS + 50 }, (_, i) => `old ${i}`).join('\n')
        const after = Array.from({ length: DIFF_MAX_EDITS + 50 }, (_, i) => `new ${i}`).join('\n')
        const wide = lineDiff(before, after)
        expect(wide.fallback).toBe(true)
        expect(wide.long).toBe(true)
        expect(replay(wide.ops)).toEqual({ before, after })
        const tall = lineDiff(Array.from({ length: DIFF_MAX_MIDDLE_LINES + 1 }, () => 'a').join('\n') + '\nz', 'q')
        expect(tall.fallback).toBe(true)
    })

    test('T4 an op list corrupted by the search is replaced by the verified fallback', () => {
        const corrupt: OpSearch = (a) => a.map(() => 'keep' as const)
        const diff = lineDiff('a\nb\nc', 'a\nX\nc', corrupt)
        expect(diff.fallback).toBe(true)
        expect(diff.long).toBe(true)
        expect(replay(diff.ops)).toEqual({ before: 'a\nb\nc', after: 'a\nX\nc' })
        const short: OpSearch = () => ['keep']
        expect(lineDiff('a\nb\nc', 'a\nX\nc', short).fallback).toBe(true)
    })

    test('the search itself gives an optimal script on a known case', () => {
        const kinds = myersSearch([1, 2, 3, 1, 2, 2, 1], [3, 2, 1, 2, 1, 3])
        expect(kinds?.filter((kind) => kind !== 'keep')).toHaveLength(5)
    })
})

describe('diffView', () => {
    const numbered = (n: number): string[] => Array.from({ length: n }, (_, i) => `line ${i}`)

    test('T4 a non-cut view holds every changed line with two lines of context', () => {
        const lines = numbered(20)
        const changed = lines.slice()
        changed[10] = 'CHANGED'
        const view = diffView(lineDiff(lines.join('\n'), changed.join('\n')))
        expect(view.long).toBe(false)
        expect(view.shown).toBe(view.items.length)
        expect(view.items.map((item) => (item.kind === 'gap' ? `gap ${item.count}` : `${item.kind} ${item.text}`))).toEqual([
            'keep line 8', 'keep line 9', 'del line 10', 'add CHANGED', 'keep line 11', 'keep line 12',
        ])
    })

    test('T4 a gap between hunks counts the unchanged lines it hides', () => {
        const lines = numbered(30)
        const changed = lines.slice()
        changed[2] = 'A'
        changed[20] = 'B'
        const view = diffView(lineDiff(lines.join('\n'), changed.join('\n')))
        const gap = view.items.find((item) => item.kind === 'gap')
        expect(gap).toEqual({ kind: 'gap', count: 13 })
        expect(view.items.filter((item) => item.kind === 'del' || item.kind === 'add')).toHaveLength(4)
    })

    test('T4 every hunk is present when the default display is cut, and long is true', () => {
        const lines = numbered(400)
        const changed = lines.map((line, i) => (i % 3 === 0 ? `${line} changed` : line))
        const view = diffView(lineDiff(lines.join('\n'), changed.join('\n')))
        expect(view.long).toBe(true)
        expect(view.shown).toBeLessThanOrEqual(SHOWN_LINES_MAX)
        expect(view.shown).toBeLessThan(view.items.length)
        const added = view.items.filter((item) => item.kind === 'add')
        expect(added).toHaveLength(changed.filter((line, i) => line !== lines[i]).length)
        const lastAdd = added.at(-1)
        expect(lastAdd && lastAdd.kind === 'add' ? lastAdd.text : '').toBe(changed.filter((line, i) => line !== lines[i]).at(-1))
    })

    test('T4 the character cap cuts the default display', () => {
        const text = Array.from({ length: 10 }, (_, i) => `${i}`.repeat(1000)).join('\n')
        const view = diffView(lineDiff('', text))
        expect(view.long).toBe(true)
        expect(view.shown).toBe(3)
        expect(view.items).toHaveLength(10)
    })

    test('T4 a single over-cap line gives a non-empty cut with long set', () => {
        const view = diffView(lineDiff('', 'x'.repeat(100_000)))
        expect(view.shown).toBeGreaterThan(0)
        expect(view.firstClip).toBe(SHOWN_CHARS_MAX)
        expect(view.long).toBe(true)
        expect(view.items.some((item) => item.kind === 'add' && item.text.length === 100_000)).toBe(true)
    })

    test('a fallback diff is long even when it is short', () => {
        const corrupt: OpSearch = () => ['keep']
        expect(diffView(lineDiff('a\nb', 'a\nc', corrupt)).long).toBe(true)
    })
})
