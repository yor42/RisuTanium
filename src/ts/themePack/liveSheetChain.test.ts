import { describe, expect, it } from 'vitest'
import { lintAreaPack } from './index'

const SHEET = '[data-part="chat-sheet"]'
const whys = (css: string): string[] => { const r = lintAreaPack('chat', css, 'probe'); return [...r.errors, ...(r.notes ?? [])].map((e) => e.why) }
const overBudget = (css: string): string[] => whys(css).filter((w) => /ancestor padding along the live sheet/.test(w))

describe('the live sheet chain (chat-sheet pads itself with --sheet-padding-x, no chat-sheet-body)', () => {
    it('REPRO: the widest sheet padding token plus a side margin on the sheet overruns the 120 px budget', () => {
        const css = `:root{--sheet-padding-x:48px}${SHEET}{margin-inline:20px}`
        expect(overBudget(css), JSON.stringify(whys(css))).toHaveLength(1)
        expect(lintAreaPack('chat', css, 'probe').ok && (lintAreaPack('chat', css, 'probe').notes ?? []).length === 0).toBe(false)
    })
    it('REPRO: a pack rule above the token floor still counts at its own value', () => {
        const css = `:root{--sheet-padding-x:48px}${SHEET}{padding-inline:70px}`
        expect(overBudget(css)).toHaveLength(1)
    })
    it('GUARD: the app default token (10 px a side) with a 30 px margin stays inside', () => {
        expect(overBudget(`${SHEET}{margin-inline:30px}`)).toEqual([])
    })
    it('GUARD: the widest token alone stays inside (96 px)', () => {
        expect(overBudget(':root{--sheet-padding-x:48px}')).toEqual([])
    })
    it('GUARD: the widest token with a 10 px margin a side is exactly 116 px and stays inside', () => {
        expect(overBudget(`:root{--sheet-padding-x:48px}${SHEET}{margin-inline:10px}`)).toEqual([])
    })
})
