// #707 stage a: the pure builders of the preset prompt template list. Every builder that addresses an item refuses unless the
// live item deep-equals the item the caller expected; field writes judge only the keys they write; every other entry and key
// is carried as stored.
import { describe, expect, test } from 'vitest'
import type { PromptTemplateEntry } from 'src/ts/studio/history/fieldAccess'
import { createItemAnchor, templateAdd, templateDefaultItem, templateEnable, templateMove, templateRemove, templateRetype, templateSetFields, TEMPLATE_ADD_TYPES } from '../promptTemplateOps'

const plain = (text: string, role = 'system'): PromptTemplateEntry => ({ type: 'plain', type2: 'normal', text, role })
const list = (): PromptTemplateEntry[] => [plain('a'), plain('b'), { type: 'chat', rangeStart: 0, rangeEnd: '9' }]

describe('T-a8: add, remove and move', () => {
    test('add appends the picked type with its defaults; cot only while the preset allows it', () => {
        const added = templateAdd(list(), 'chatML')
        expect(added).toMatchObject({ ok: true })
        expect(added.ok === true && added.list[3]).toEqual({ type: 'chatML', text: '' })
        for (const type of TEMPLATE_ADD_TYPES.filter((candidate) => candidate !== 'cot')) {
            const result = templateAdd([], type)
            expect(result.ok === true && result.list[0]).toEqual(templateDefaultItem(type))
        }
        expect(templateAdd(list(), 'cot')).toEqual({ ok: false, reason: 'precondition' })
        expect(templateAdd(list(), 'cot', { customChainOfThought: true }).ok).toBe(true)
        expect(templateAdd(list(), 'nothing' as never).ok).toBe(false)
    })

    test('remove and move name the item they are meant for', () => {
        const live = list()
        expect(templateRemove(live, 1, plain('b'))).toMatchObject({ ok: true, list: [plain('a'), live[2]] })
        expect(templateRemove(live, 1, plain('a'))).toEqual({ ok: false, reason: 'precondition' })
        expect(templateRemove(live, 5, plain('b')).ok).toBe(false)
        expect(templateMove(live, 0, 1, plain('a'))).toMatchObject({ ok: true, list: [plain('b'), plain('a'), live[2]] })
        expect(templateMove(live, 0, 1, plain('b'))).toEqual({ ok: false, reason: 'precondition' })
        expect(templateMove(live, 0, 0, plain('a'))).toEqual({ ok: false, reason: 'unchanged' })
        expect(templateMove(live, 0, 3, plain('a')).ok).toBe(false)
    })

    test('the enabling switch refuses a list that already reads', () => {
        expect(templateEnable({ had: false })).toEqual({ ok: true, list: [] })
        expect(templateEnable({ had: true, value: [] })).toEqual({ ok: false, reason: 'precondition' })
    })

    test('a retype builds the replacement from the new defaults, keeps name and drops stale keys', () => {
        const live: PromptTemplateEntry[] = [{ type: 'plain', type2: 'main', text: 'x', role: 'user', name: 'N', stale: 1 }]
        const result = templateRetype(live, 0, live[0], 'cache')
        expect(result.ok === true && result.list[0]).toEqual({ type: 'cache', name: 'N', depth: 1, role: 'all' })
    })
})

describe('T-a4: field writes judge only the keys they write', () => {
    const odd = (): PromptTemplateEntry[] => [
        plain('first'),
        { type: 'chat', rangeStart: 0, rangeEnd: '7', stale: 1 },
        { type: 'plain', type2: 'sideways', text: 'kept', role: 'narrator' },
        { type: 'cache', name: 'c', depth: 1, role: 'char', innerFormat: null },
        null,
        true,
        [1, 2, 3],
        'text',
        { type: 'mystery', payload: { deep: [1] } },
    ]

    test('a form edit that would write a string rangeEnd, an unknown role or a non-finite depth is refused', () => {
        const live = odd()
        expect(templateSetFields(live, 1, live[1], { rangeEnd: '8' }).ok).toBe(false)
        expect(templateSetFields(live, 0, live[0], { role: 'narrator' }).ok).toBe(false)
        expect(templateSetFields(live, 3, live[3], { depth: Number.NaN }).ok).toBe(false)
        expect(templateSetFields(live, 3, live[3], { role: 'user' }).ok).toBe(true)
        expect(templateSetFields(live, 0, live[0], { depth: 1 }).ok).toBe(false)
    })

    test('an edit of a text keeps the unknown type2 and every other key and entry', () => {
        const live = odd()
        const result = templateSetFields(live, 2, live[2], { text: 'edited' })
        expect(result.ok === true && result.list[2]).toEqual({ type: 'plain', type2: 'sideways', text: 'edited', role: 'narrator' })
        expect(result.ok === true && JSON.stringify(result.list.filter((_, at) => at !== 2))).toBe(JSON.stringify(live.filter((_, at) => at !== 2)))
        expect(templateSetFields(live, 2, live[2], { text: 'kept' })).toEqual({ ok: false, reason: 'unchanged' })
    })

    test('non-object entries and unknown types are never written, only moved or removed', () => {
        const live = odd()
        for (const at of [4, 5, 6, 7, 8]) {
            expect(templateSetFields(live, at, live[at], { text: 'x' }).ok, String(at)).toBe(false)
        }
        const removed = templateRemove(live, 4, null)
        expect(removed.ok).toBe(true)
    })

    test('a write names its item: a different item at the position is refused', () => {
        const live = [plain('same', 'system'), plain('same', 'user')]
        expect(templateSetFields(live, 0, plain('same', 'user'), { text: 'x' })).toEqual({ ok: false, reason: 'precondition' })
        expect(templateSetFields(live, 1, plain('same', 'user'), { text: 'x' }).ok).toBe(true)
    })
})

describe('the item anchor', () => {
    test('it holds the item a held write is meant for while it exists, follows a landed write and clears', () => {
        const anchor = createItemAnchor()
        const shown = plain('shown')
        expect(anchor.expected(shown)).toBe(shown)
        anchor.begin(plain('a'), true)
        expect(anchor.active).toBe(true)
        expect(anchor.expected(shown)).toEqual(plain('a'))
        anchor.begin(plain('b'), false)
        expect(anchor.expected(shown)).toEqual(plain('a'))
        anchor.begin(plain('b'), true)
        expect(anchor.expected(shown)).toEqual(plain('b'))
        anchor.landed(plain('c'))
        expect(anchor.expected(shown)).toEqual(plain('c'))
        anchor.clear()
        expect(anchor.active).toBe(false)
        anchor.landed(plain('d'))
        expect(anchor.active).toBe(false)
    })

    test('the anchor holds a copy: changing the item afterwards does not change it', () => {
        const anchor = createItemAnchor()
        const item = { type: 'plain', text: 'a' }
        anchor.begin(item, true)
        item.text = 'changed'
        expect(anchor.expected(null)).toEqual({ type: 'plain', text: 'a' })
    })
})
