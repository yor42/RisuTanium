/**
 * `lifecycleSubjectState`: where the character a decided create or delete card names stands in the library now. Items are built
 * with `decidedItem`, the producer the apply tap uses.
 */
import { describe, expect, test } from 'vitest'
import { lifecycleSubjectState } from 'src/ts/iris/irisLifecycleState'
import { decidedItem, IRIS_CREATE_TOOL, IRIS_DELETE_TOOL, type IrisDecision, type PendingIrisItem } from 'src/ts/process/utility/conversations/irisCards'

const pending = (tool: string, target: PendingIrisItem['target'], args: PendingIrisItem['args'] = {}): PendingIrisItem => ({
    n: 1, state: 'pending', tool, target, args, fp: 'fp',
})

const deleted = (id: string, decision: IrisDecision = 'applied') => decidedItem(pending(IRIS_DELETE_TOOL, { k: 'character', id }), decision, 7)
const created = (id: string, decision: IrisDecision = 'applied') => decidedItem(pending(IRIS_CREATE_TOOL, { k: 'new-character' }, { name: 'Mira' }), decision, 7, { created: id })

describe('UI2-T4 the live state of a decided lifecycle subject', () => {
    test('a slot without a trash time is listed, a trashed one is trashed, no slot is gone', () => {
        expect(lifecycleSubjectState(created('N'), [{ chaId: 'N' }])).toBe('listed')
        expect(lifecycleSubjectState(created('N'), [{ chaId: 'N', trashTime: 5 }])).toBe('trashed')
        expect(lifecycleSubjectState(created('N'), [{ chaId: 'other' }])).toBe('gone')
        expect(lifecycleSubjectState(created('N'), [])).toBe('gone')
        expect(lifecycleSubjectState(deleted('R'), [{ chaId: 'R' }])).toBe('listed')
        expect(lifecycleSubjectState(deleted('R'), [{ chaId: 'R', trashTime: 5 }])).toBe('trashed')
        expect(lifecycleSubjectState(deleted('R'), [])).toBe('gone')
    })

    test('a twin with one untrashed slot is listed; twins all trashed are trashed', () => {
        expect(lifecycleSubjectState(deleted('R'), [{ chaId: 'R', trashTime: 5 }, { chaId: 'R' }])).toBe('listed')
        expect(lifecycleSubjectState(deleted('R'), [{ chaId: 'R' }, { chaId: 'R', trashTime: 5 }])).toBe('listed')
        expect(lifecycleSubjectState(deleted('R'), [{ chaId: 'R', trashTime: 5 }, { chaId: 'R', trashTime: 6 }])).toBe('trashed')
    })

    test('an item that was not applied says nothing', () => {
        for (const decision of ['discarded', 'failed', 'unusable', 'stale'] as const) {
            expect(lifecycleSubjectState(deleted('R', decision), [{ chaId: 'R' }])).toBeNull()
            expect(lifecycleSubjectState(created('N', decision), [{ chaId: 'N' }])).toBeNull()
        }
    })

    test('a field card and a create item without a created id say nothing', () => {
        const field = decidedItem(pending('iris-propose-character-edit', { k: 'character', id: 'R' }, { description: 'x' }), 'applied', 7)
        expect(lifecycleSubjectState(field, [{ chaId: 'R' }])).toBeNull()
        const noId = decidedItem(pending(IRIS_CREATE_TOOL, { k: 'new-character' }, { name: 'Mira' }), 'applied', 7)
        expect(lifecycleSubjectState(noId, [{ chaId: 'N' }])).toBeNull()
    })

    test('a delete item whose target is not a character says nothing', () => {
        const odd = decidedItem(pending(IRIS_DELETE_TOOL, { k: 'new-character' }), 'applied', 7)
        expect(lifecycleSubjectState(odd, [{ chaId: 'R' }])).toBeNull()
    })

    test('a null or undefined slot in the list does not throw and is skipped', () => {
        expect(lifecycleSubjectState(deleted('R'), [null, undefined, { chaId: 'R', trashTime: 5 }])).toBe('trashed')
        expect(lifecycleSubjectState(created('N'), [null, { chaId: 'N' }])).toBe('listed')
        expect(lifecycleSubjectState(created('N'), [null])).toBe('gone')
    })
})
