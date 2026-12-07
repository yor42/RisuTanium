import { describe, expect, it } from 'vitest'
import { fitHeight, type AutosizeTarget } from './composerAutosize'

// Models a textarea whose scrollHeight is max(content, current height) and counts resets.
function makeEl(content: () => number, width = () => 300) {
    const log: string[] = []
    let h = 44
    const el: AutosizeTarget = {
        get clientWidth() { return width() },
        get scrollHeight() { return Math.max(content(), h) },
        style: {
            get height() { return String(h) },
            set height(v: string) { log.push(v); h = parseFloat(v) },
        },
    }
    return { el, log }
}

const at = (text: string, width = 300) => ({ text, width })

describe('fitHeight', () => {
    it('grows on an append without touching the style', () => {
        const { el, log } = makeEl(() => 90)
        expect(fitHeight(el, at('ab'), 'abc', 44)).toBe(90)
        expect(log).toEqual([])
    })
    it('keeps the height on an append that does not wrap', () => {
        const { el, log } = makeEl(() => 30)
        expect(fitHeight(el, at('ab'), 'abc', 44)).toBeNull()
        expect(log).toEqual([])
    })
    it('shrinks after a deletion through the reset path', () => {
        const { el, log } = makeEl(() => 30)
        // height 120 was shown; content now needs 44
        expect(fitHeight(el, at('long\ntext'), 'long', 120)).toBe(30)
        expect(log).toEqual(['0', '30px'])
    })
    it.each([
        ['replacement of equal length', 'abc', 'abd'],
        ['unchanged text', 'abc', 'abc'],
        ['insert in the middle', 'ac', 'abc'],
    ])('re-measures on %s', (_n, prev, next) => {
        const { el, log } = makeEl(() => 30)
        fitHeight(el, at(prev), next, 44)
        expect(log).toEqual(['0', '30px'])
    })
    it('re-measures when the width changed since the last fit', () => {
        const { el, log } = makeEl(() => 30, () => 500)
        expect(fitHeight(el, at('ab', 300), 'abc', 120)).toBe(30)
        expect(log).toEqual(['0', '30px'])
    })
    it('re-measures with no prior text or a hidden (zero) height', () => {
        const a = makeEl(() => 60)
        expect(fitHeight(a.el, null, 'abc', 44)).toBe(60)
        expect(a.log).toEqual(['0', '60px'])
        const b = makeEl(() => 60)
        fitHeight(b.el, at('ab'), 'abc', 0)
        expect(b.log).toEqual(['0', '60px'])
    })
})
