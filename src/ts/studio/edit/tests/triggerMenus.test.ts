import { describe, expect, it } from 'vitest'
import type { triggerEffect } from '../../../process/triggers'
import type { LiveReader } from '../../history/historyModel'
import { effectActionAllowed, effectPlan, eventMoveTo, type EffectAction } from '../triggerMenus'
import { buildEventMove, triggerRowRef } from '../triggerOps'
import { EVENT, HEADER } from './triggerOpsFixtures.test-helpers'
import { copyEffects, deleteEffect, moveEffectDown, moveEffectUp, pasteEffects } from '../triggerV2Blocks'
import { CORPUS_IDS, TYPELESS_IDS, corpusArray } from './triggerBlockCorpus.test-helpers'

const ACTIONS: EffectAction[] = ['edit', 'insert-above', 'paste-above', 'move-up', 'move-down', 'copy', 'delete']
const eff = (type: unknown): triggerEffect => ({ type } as triggerEffect)

describe('eventMoveTo', () => {
    it('lands on event rows only, never the header or itself', () => {
        expect(eventMoveTo(2, 5, 'up')).toBe(1)
        expect(eventMoveTo(1, 5, 'up')).toBeNull()
        expect(eventMoveTo(2, 5, 'down')).toBe(3)
        expect(eventMoveTo(4, 5, 'down')).toBeNull()
        expect(eventMoveTo(3, 5, 'top')).toBe(1)
        expect(eventMoveTo(1, 5, 'top')).toBeNull()
        expect(eventMoveTo(3, 5, 'bottom')).toBe(4)
        expect(eventMoveTo(4, 5, 'bottom')).toBeNull()
        expect(eventMoveTo(0, 5, 'down')).toBeNull()
        expect(eventMoveTo(1, 1, 'bottom')).toBeNull()
        expect(eventMoveTo(1.5, 5, 'down')).toBeNull()
    })
})

describe('an event Move', () => {
    const reader = (rows: unknown[]): LiveReader => ({
        field: () => ({ had: false }),
        greetings: () => null,
        fmIndex: () => null,
        objList: (list) => (list === 'trigger' ? rows : null),
        prop: () => ({ had: false }),
    })

    it('leaves no deleted item: no removal is tagged and no deleted id lands', () => {
        const rows = [HEADER(), EVENT('E1'), EVENT('E2'), EVENT('E3')]
        for (const [from, to] of [[1, 3], [3, 1], [2, 1], [2, 3]]) {
            const op = buildEventMove(triggerRowRef(rows, from)!, to)
            const result = op.build('D1', reader(rows))
            expect(result.ok).toBe(true)
            if (result.ok === false) continue
            expect(result.drafts.length).toBeGreaterThan(0)
            for (const draft of result.drafts) expect(draft, `${from} to ${to}`).not.toHaveProperty('deletedId')
            expect(op.landedDeletedId()).toBeNull()
        }
    })
})

describe('effectActionAllowed', () => {
    it('follows the static table of the kinds', () => {
        const table: [unknown, EffectAction[]][] = [
            [eff('v2SetVar'), ACTIONS],
            [eff('v2Header'), ACTIONS.filter((a) => a !== 'edit')],
            [eff('v2Else'), ['insert-above', 'paste-above', 'delete']],
            [eff('v2EndIndent'), ['insert-above', 'paste-above']],
            [eff('triggerlua'), ACTIONS.filter((a) => a !== 'edit')],
            [eff('setvar'), ACTIONS.filter((a) => a !== 'edit')],
            [eff('totallyUnknown'), ACTIONS.filter((a) => a !== 'edit')],
            [null, ACTIONS.filter((a) => a !== 'edit')],
            ['x', ACTIONS.filter((a) => a !== 'edit')],
        ]
        for (const [effect, allowed] of table) {
            for (const action of ACTIONS) expect(effectActionAllowed(effect, action), `${JSON.stringify(effect)} ${action}`).toBe(allowed.includes(action))
        }
    })
})

describe('effectPlan', () => {
    it('is the block rule of the builders over the whole corpus, or null where the rule or the kind refuses', () => {
        const clip = [eff('v2SetVar')]
        for (const id of [...CORPUS_IDS, ...TYPELESS_IDS]) {
            const base = corpusArray(id)
            for (let i = 0; i < base.length; i++) {
                for (const action of ACTIONS) {
                    const plan = effectPlan(corpusArray(id), i, action, clip)
                    if (!effectActionAllowed(base[i], action)) {
                        expect(plan, `${id}[${i}] ${action}`).toBeNull()
                        continue
                    }
                    const fresh = corpusArray(id)
                    let expected: triggerEffect[] | null = null
                    let kind: 'next' | 'clip' = 'next'
                    if (action === 'delete') expected = deleteEffect(fresh, i)
                    else if (action === 'move-up') expected = moveEffectUp(fresh, i)
                    else if (action === 'move-down') expected = moveEffectDown(fresh, i)
                    else if (action === 'paste-above') expected = pasteEffects(fresh, i, clip)
                    else if (action === 'copy') { expected = copyEffects(fresh, i); kind = 'clip' }
                    expect(plan, `${id}[${i}] ${action}`).toEqual(expected === null ? null : { kind, effects: expected })
                }
            }
        }
    })

    it('has no plan without a clip, and none for edit or insert-above', () => {
        const rows = corpusArray('W1')
        expect(effectPlan(rows, 0, 'paste-above', null)).toBeNull()
        expect(effectPlan(rows, 0, 'edit', null)).toBeNull()
        expect(effectPlan(rows, 0, 'insert-above', null)).toBeNull()
    })
})
