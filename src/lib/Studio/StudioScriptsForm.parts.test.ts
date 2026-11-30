import { describe, expect, test } from 'vitest'

// The sources of the three scripts files, as text: the part names are what the theme-pack area guard and the focus
// targets read, so each must be a literal in them.
const sources = import.meta.glob('/src/lib/Studio/StudioScripts{Form,Confirm,Rows}.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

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
] as const

const text = Object.values(sources).join('\n')

describe('the scripts form part names', () => {
    test('the three files are the whole source set', () => {
        expect(Object.keys(sources).map((path) => path.split('/').pop()).sort()).toEqual(['StudioScriptsConfirm.svelte', 'StudioScriptsForm.svelte', 'StudioScriptsRows.svelte'])
    })

    test('there are 27 names, all different', () => {
        expect(PARTS).toHaveLength(27)
        expect(new Set(PARTS).size).toBe(27)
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
