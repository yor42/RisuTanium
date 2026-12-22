// @vitest-environment node
/**
 * Tips and the publish precondition (#410 S3a, N1). Labels: "guard" has no pre-fix base and is falsified by the scratch
 * mutant named beside it: M-s3v1 (the verify-failed roots are subtracted from the tips after rule (a) instead of from the
 * root set before it) and M-s3v2 (precondition 2(a) counts this PC's own verify-failed roots as existing roots).
 */
import { describe, expect, test } from 'vitest'
import { ignoredRoots, publishCheck, tipsOf, type TipRoot } from '../tips'

const id = (c: string): string => c.repeat(26)

function ok(snap: string, lineage: string[] = [], supersedes: string[] = []): TipRoot {
    return { snapId: id(snap), status: 'ok', lineage: lineage.map(id), supersedes: supersedes.map(id) }
}

function damaged(snap: string): TipRoot {
    return { snapId: id(snap), status: 'damaged', lineage: [], supersedes: [] }
}

function newer(snap: string): TipRoot {
    return { snapId: id(snap), status: 'newer', lineage: [], supersedes: [] }
}

const names = (roots: readonly TipRoot[]): string[] => roots.map(root => root.snapId[0])

describe('rule (a) (guard)', () => {
    test('a tip is an ok root no ok root names; lineage and supersedes both name', () => {
        const roots = [ok('a'), ok('b', ['a']), ok('c', [], ['b']), ok('x', ['q'])]
        expect(names(tipsOf(roots))).toEqual(['c', 'x'])
    })

    test('a damaged or newer root is never a tip and names nothing', () => {
        const roots = [ok('a'), damaged('b'), newer('c')]
        expect(names(tipsOf(roots))).toEqual(['a'])
        const dmg: TipRoot = { ...damaged('d'), lineage: [id('a')] }
        expect(names(tipsOf([ok('a'), dmg]))).toEqual(['a'])
    })

    test('an absent ancestor is named by id alone', () => {
        expect(names(tipsOf([ok('b', ['z', 'y'])]))).toEqual(['b'])
        expect(names(tipsOf([ok('b', ['a']), ok('a')]))).toEqual(['b'])
    })
})

describe('ignoredRoots (guard; M-s3v1)', () => {
    test('removes this PC\'s verify-failed roots by name, ok and damaged alike', () => {
        const split = ignoredRoots([ok('a'), ok('f'), damaged('g'), newer('h')], [id('f'), id('g')])
        expect(names(split.kept)).toEqual(['a', 'h'])
        expect(names(split.ignored)).toEqual(['f', 'g'])
    })

    test('with none failed everything is kept', () => {
        const roots = [ok('a'), damaged('b')]
        expect(ignoredRoots(roots, []).kept).toEqual(roots)
    })
})

describe('precondition 2 (guard; M-s3v1, M-s3v2)', () => {
    test('(b) base b0 is the only tip: ok', () => {
        expect(publishCheck(id('a'), [ok('a')], [])).toEqual({ ok: true })
    })

    test('(b) another PC\'s root t1 on b0 is a second tip: not-fast-forward', () => {
        expect(publishCheck(id('a'), [ok('a'), ok('t', ['a'])], [])).toEqual({ ok: false, reason: 'not-fast-forward' })
        expect(publishCheck(id('a'), [ok('a'), ok('t')], [])).toEqual({ ok: false, reason: 'not-fast-forward' })
    })

    test('(b) a verify-failed r1 whose parent is b0 does not make b0 lose its tip status (M-s3v1)', () => {
        // r1 supersedes b0's line: with r1 counted, rule (a) would name b0 and leave r1 as the only tip.
        const r1 = ok('r', ['a'])
        expect(publishCheck(id('a'), [ok('a'), r1], [id('r')])).toEqual({ ok: true })
        expect(publishCheck(id('a'), [ok('a'), r1], [])).toEqual({ ok: false, reason: 'not-fast-forward' })
    })

    test('(b) a verify-failed root that names the base in supersedes is ignored too', () => {
        const r1 = ok('r', ['a'], ['a'])
        expect(publishCheck(id('a'), [ok('a'), r1], [id('r')])).toEqual({ ok: true })
    })

    test('(b) the base itself missing from the ok roots is not a fast-forward', () => {
        expect(publishCheck(id('a'), [damaged('a')], [])).toEqual({ ok: false, reason: 'not-fast-forward' })
        expect(publishCheck(id('a'), [], [])).toEqual({ ok: false, reason: 'not-fast-forward' })
    })

    test('(a) no base: an empty folder publishes; any other root stops', () => {
        expect(publishCheck(null, [], [])).toEqual({ ok: true })
        expect(publishCheck(null, [ok('t')], [])).toEqual({ ok: false, reason: 'not-fast-forward' })
        expect(publishCheck(null, [damaged('t')], [])).toEqual({ ok: false, reason: 'not-fast-forward' })
        expect(publishCheck(null, [newer('t')], [])).toEqual({ ok: false, reason: 'not-fast-forward' })
    })

    test('(a) no base: this PC\'s own failed first push, ok or damaged, does not count as an existing root (M-s3v2)', () => {
        expect(publishCheck(null, [ok('r')], [id('r')])).toEqual({ ok: true })
        expect(publishCheck(null, [damaged('r')], [id('r')])).toEqual({ ok: true })
        expect(publishCheck(null, [damaged('r'), ok('t')], [id('r')])).toEqual({ ok: false, reason: 'not-fast-forward' })
    })
})
