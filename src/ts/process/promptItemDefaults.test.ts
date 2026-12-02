import { describe, expect, test } from 'vitest'
import type { PromptItem } from './prompt'
import { applyClassicTypeChange, promptItemDefaults } from './promptItemDefaults'
import { templateDefaultItem, templateSetFields } from '../studio/edit/promptTemplateOps'

// T-b5 (compatibility guard; passes before and after the extraction): classic's type change rewrites the fields the new
// type needs, leaves every other key (type2 included) and keeps a valid role2.
describe('applyClassicTypeChange', () => {
    test('plain-like items get empty text and the system role, leaving type2 and stale keys', () => {
        const item = { type: 'jailbreak', type2: 'main', text: 'old', role: 'user', depth: 3 } as unknown as PromptItem
        applyClassicTypeChange(item)
        expect(item).toEqual({ type: 'jailbreak', type2: 'main', text: '', role: 'system', depth: 3 })
        const switched = { type: 'plain', name: 'n' } as unknown as PromptItem
        applyClassicTypeChange(switched)
        expect(switched).toEqual({ type: 'plain', name: 'n', text: '', role: 'system' })
        expect('type2' in switched).toBe(false)
    })

    test('cache and chat get their defaults', () => {
        const cache = { type: 'cache', name: 'c', depth: 9, role: 'user' } as PromptItem
        applyClassicTypeChange(cache)
        expect(cache).toEqual({ type: 'cache', name: 'c', depth: 1, role: 'all' })
        const chat = { type: 'chat', rangeStart: 4, rangeEnd: 8 } as PromptItem
        applyClassicTypeChange(chat)
        expect(chat).toEqual({ type: 'chat', rangeStart: -1000, rangeEnd: 'end' })
    })

    test('role2 of the four typed kinds is kept when valid and set to system otherwise', () => {
        const kept = { type: 'persona', role2: 'bot' } as PromptItem
        applyClassicTypeChange(kept)
        expect(kept).toEqual({ type: 'persona', role2: 'bot' })
        for (const type of ['persona', 'description', 'authornote', 'memory'] as const) {
            const item = { type, role2: 'narrator' } as unknown as PromptItem
            applyClassicTypeChange(item)
            expect(item).toMatchObject({ type, role2: 'system' })
        }
        const lorebook = { type: 'lorebook' } as PromptItem
        applyClassicTypeChange(lorebook)
        expect(lorebook).toEqual({ type: 'lorebook' })
    })
})

describe('promptItemDefaults', () => {
    test('Studio and the shared builder give one default per type', () => {
        for (const type of ['plain', 'jailbreak', 'cot', 'chatML', 'persona', 'description', 'lorebook', 'postEverything', 'memory', 'authornote', 'chat', 'cache'] as const) {
            expect(templateDefaultItem(type)).toEqual(promptItemDefaults(type))
        }
        expect(promptItemDefaults('cache')).toEqual({ type: 'cache', name: '', depth: 1, role: 'all' })
        expect(promptItemDefaults('lorebook')).toEqual({ type: 'lorebook' })
    })
})

// Compatibility (MC-175, MC-350): an edit that changes nothing leaves the stored item as stored, and an edit of one field
// keeps every other key.
describe('template item round trip', () => {
    test('writing the stored value is unchanged for every field kind', () => {
        const list = [{ type: 'chat', rangeStart: 0, rangeEnd: 'end', chatAsOriginalOnSystem: true, name: 'x' }, { type: 'persona', innerFormat: null, role2: 'user', extra: [1] }]
        expect(templateSetFields(list, 0, list[0], { rangeEnd: 'end', rangeStart: 0 })).toEqual({ ok: false, reason: 'unchanged' })
        expect(templateSetFields(list, 1, list[1], { innerFormat: null, role2: 'user' })).toEqual({ ok: false, reason: 'unchanged' })
        const edited = templateSetFields(list, 1, list[1], { role2: 'bot' })
        expect(edited).toEqual({ ok: true, list: [list[0], { type: 'persona', innerFormat: null, role2: 'bot', extra: [1] }] })
    })
})
