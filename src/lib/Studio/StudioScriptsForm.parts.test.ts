import { describe, expect, test } from 'vitest'

// The sources of the nine scripts files, as text: the part names are what the theme-pack area guard and the focus
// targets read, so each must be a literal in them.
const sources = import.meta.glob(['/src/lib/Studio/StudioScripts{Form,Confirm,Rows}.svelte', '/src/lib/Studio/StudioTrigger{Events,Effects,EffectSheet,Field,V1,V1Field}.svelte'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const PARTS = [
    'studio-scripts-form',
    'studio-scripts-mode',
    'studio-scripts-mode-lua',
    'studio-scripts-mode-v2',
    'studio-scripts-mode-v1',
    'studio-scripts-lowlevel',
    'studio-scripts-lowlevel-change',
    'studio-scripts-import',
    'studio-scripts-export',
    'studio-scripts-unreadable',
    'studio-scripts-unreadable-row',
    'studio-scripts-unreadable-remove',
    'studio-scripts-unreadable-reset',
    'studio-scripts-charjs',
    'studio-scripts-lua',
    'studio-scripts-lua-editor',
    'studio-scripts-lua-help',
    'studio-scripts-extra',
    'studio-scripts-legacy-code',
    'studio-scripts-mode-confirm',
    'studio-scripts-mode-confirm-title',
    'studio-scripts-mode-confirm-body',
    'studio-scripts-mode-confirm-cancel',
    'studio-scripts-mode-confirm-ok',
    'studio-scripts-import-confirm',
    'studio-scripts-import-confirm-title',
    'studio-scripts-import-confirm-body',
    'studio-scripts-import-confirm-cancel',
    'studio-scripts-import-confirm-ok',
    // The V2 event editor (SC-4).
    'studio-scripts-events',
    'studio-scripts-event-add',
    'studio-scripts-select-toggle',
    'studio-scripts-selection-delete',
    'studio-scripts-selection-copy',
    'studio-scripts-event-row',
    'studio-scripts-event-menu',
    'studio-scripts-event-list',
    'studio-scripts-event-drag-handle',
    'studio-scripts-event-drop-line',
    'studio-scripts-event-name',
    'studio-scripts-event-on',
    'studio-scripts-every-trigger',
    'studio-scripts-effects',
    'studio-scripts-effect-row',
    'studio-scripts-effect-menu',
    'studio-scripts-effect-drag-handle',
    'studio-scripts-effect-drop-line',
    'studio-scripts-effect-add',
    'studio-scripts-effect-pending',
    'studio-scripts-effect-lua',
    'studio-scripts-effect-legacy',
    'studio-scripts-effect-other',
    'studio-scripts-effect-unknown',
    // The V2 effect sheet and its fields (SC-5).
    'studio-scripts-effect-sheet',
    'studio-scripts-effect-sheet-title',
    'studio-scripts-effect-sheet-picker',
    'studio-scripts-effect-sheet-category',
    'studio-scripts-effect-sheet-deprecated',
    'studio-scripts-effect-sheet-fields',
    'studio-scripts-effect-sheet-body',
    'studio-scripts-effect-sheet-actions',
    'studio-scripts-effect-sheet-else',
    'studio-scripts-effect-sheet-save',
    'studio-scripts-effect-sheet-cancel',
    'studio-scripts-field',
    'studio-scripts-field-text',
    // The V1 trigger editor (SC-11).
    'studio-scripts-v1-list',
    'studio-scripts-v1-add-row',
    'studio-scripts-v1-row',
    'studio-scripts-v1-conditions',
    'studio-scripts-v1-condition-add',
    'studio-scripts-v1-effects',
    'studio-scripts-v1-effect-add',
    'studio-scripts-v1-warning',
    'studio-scripts-v1-drag-handle',
    'studio-scripts-v1-drop-line',
    'studio-scripts-v1-effect-drag-handle',
    'studio-scripts-v1-effect-drop-line',
] as const

const text = Object.values(sources).join('\n')

describe('the scripts form part names', () => {
    test('the nine files are the whole source set', () => {
        expect(Object.keys(sources).map((path) => path.split('/').pop()).sort()).toEqual(['StudioScriptsConfirm.svelte', 'StudioScriptsForm.svelte', 'StudioScriptsRows.svelte', 'StudioTriggerEffectSheet.svelte', 'StudioTriggerEffects.svelte', 'StudioTriggerEvents.svelte', 'StudioTriggerField.svelte', 'StudioTriggerV1.svelte', 'StudioTriggerV1Field.svelte'])
    })

    test('there are 78 names, all different', () => {
        expect(PARTS).toHaveLength(78)
        expect(new Set(PARTS).size).toBe(78)
    })

    test.each(PARTS)('%s is a literal in the sources', (name) => {
        expect(text).toMatch(new RegExp(`["']${name}["']`))
    })

    test('no other studio-scripts name is rendered', () => {
        const found = new Set(text.match(/studio-scripts-[a-z0-9-]+/g) ?? [])
        const known = new Set<string>(PARTS)
        expect([...found].filter((name) => !known.has(name))).toEqual([])
    })
})
