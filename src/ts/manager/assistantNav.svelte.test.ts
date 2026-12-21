// @vitest-environment node

/**
 * The create view's steps on the assistants nav (#2366 UI stage): the Back depth includes the step, Back steps one layer at a
 * time, a new Create starts clean, and the grid entries set the one-shot requests. All are diagnostic tests of the nav.
 */
import { describe, expect, test } from 'vitest'
import type { FromCharacterDraft } from './assistantFromCharacterDraft'
import { createAssistantNav } from './assistantNav.svelte'

function draft(entry: FromCharacterDraft['entry'] = 'manager'): FromCharacterDraft {
    return { entry, sourceName: 'Ann', name: 'Ann', parts: [], portrait: null, iconOn: false, candidates: [] }
}

describe('depth', () => {
    test('every create step has its own depth, so a Back handler sees a step change as progress', () => {
        const nav = createAssistantNav()
        const depths = new Set<string>()
        nav.openCreate()
        depths.add(nav.depth)
        nav.chooseBlank()
        depths.add(nav.depth)
        nav.back()
        nav.chooseFromCharacter()
        depths.add(nav.depth)
        nav.openPreview(draft())
        depths.add(nav.depth)
        expect(depths.size).toBe(4)
        nav.openDetail('a1')
        expect(nav.depth.endsWith('|detail|')).toBe(true)
    })
})

describe('back', () => {
    test('Back from a preview opened in the manager steps preview, source, start, list, then reports nothing left', () => {
        const nav = createAssistantNav()
        nav.openCreate()
        nav.chooseFromCharacter()
        nav.openPreview(draft())
        expect(nav.createStep).toBe('preview')

        expect(nav.back()).toBe(true)
        expect([nav.view, nav.createStep, nav.fromChar]).toEqual(['create', 'source', null])
        expect(nav.back()).toBe(true)
        expect([nav.view, nav.createStep]).toEqual(['create', 'start'])
        expect(nav.back()).toBe(true)
        expect(nav.view).toBe('list')
        expect(nav.back()).toBe(false)
    })

    test('Back from a blank form goes to the start, and from a grid preview straight to the list', () => {
        const nav = createAssistantNav()
        nav.openCreate()
        nav.chooseBlank()
        expect(nav.back()).toBe(true)
        expect([nav.view, nav.createStep]).toEqual(['create', 'start'])

        nav.openFromCharacter(draft())
        expect(nav.fromChar?.entry).toBe('grid')
        expect(nav.back()).toBe(true)
        expect([nav.view, nav.fromChar]).toEqual(['list', null])
    })

    test('every step change abandons a read still running: the generation moves and the reading mark clears', () => {
        const nav = createAssistantNav()
        nav.openCreate()
        nav.chooseFromCharacter()
        const saved = nav.sourceGeneration
        nav.sourceReading = 'c1'
        nav.back()
        expect(nav.sourceGeneration).toBeGreaterThan(saved)
        expect(nav.sourceReading).toBeNull()
    })

    test('Back from the detail clears the created notice', () => {
        const nav = createAssistantNav()
        nav.finishFromCharacter('a1', [{ slot: 'icon', key: 'k', reason: 'missing' }])
        expect(nav.createdNotice?.id).toBe('a1')
        expect(nav.back()).toBe(true)
        expect([nav.view, nav.createdNotice]).toEqual(['list', null])
    })
})

describe('openCreate and the entries', () => {
    test('openCreate resets the step, the draft, the message, the reading mark and the auto pick', () => {
        const nav = createAssistantNav()
        nav.openFromArchived('c1')
        nav.sourceMessage = 'x'
        nav.sourceReading = 'c1'
        nav.fromChar = draft()
        nav.createName = 'typed'
        nav.createPresetId = 'p1'

        nav.openCreate()

        expect([nav.view, nav.createStep, nav.fromChar, nav.sourceMessage, nav.sourceReading, nav.autoPick, nav.createName]).toEqual(['create', 'start', null, '', null, null, ''])
        expect(nav.createPresetId).toBe('p1')
    })

    test('openFromArchived opens the source step with the one-shot pick', () => {
        const nav = createAssistantNav()
        nav.openFromArchived('c1')
        expect([nav.view, nav.createStep, nav.autoPick]).toEqual(['create', 'source', { chaId: 'c1' }])
    })

    test('openFromCharacter opens the preview marked as from the grid, with no auto pick', () => {
        const nav = createAssistantNav()
        nav.openFromCharacter(draft('manager'))
        expect([nav.view, nav.createStep, nav.fromChar?.entry, nav.autoPick]).toEqual(['create', 'preview', 'grid', null])
    })

    test('finishFromCharacter opens the detail, clears the draft and the preset, and keeps a notice only when something was skipped', () => {
        const nav = createAssistantNav()
        nav.openCreate()
        nav.chooseFromCharacter()
        nav.openPreview(draft())
        nav.createPresetId = 'p1'

        nav.finishFromCharacter('a1', [])
        expect([nav.view, nav.selectedId, nav.createStep, nav.fromChar, nav.createPresetId, nav.createdNotice]).toEqual(['detail', 'a1', 'start', null, null, null])

        nav.finishFromCharacter('a2', [{ slot: 'state', key: 'k', name: 'joy', reason: 'missing' }])
        expect(nav.createdNotice).toEqual({ id: 'a2', skipped: [{ slot: 'state', key: 'k', name: 'joy', reason: 'missing' }] })
        nav.openDetail('a3')
        expect(nav.createdNotice).toBeNull()
    })
})
