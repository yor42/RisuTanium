// The lorebook clipboard: what Copy takes and what it keeps. Rows are synthetic.
import { afterEach, describe, expect, test } from 'vitest'
import { LORE_FOLDER_PREFIX } from '../loreListModel'
import { clearLoreClipboard, copyLoreEntries, copyLoreRows, readLoreClipboard, setLoreClipboard } from '../loreClipboard.svelte'

type Row = Record<string, unknown>
const K = (name: string): string => `${LORE_FOLDER_PREFIX}${name}`
const entry = (comment: string, extra: Row = {}): Row => ({ key: 'k', comment, content: `body ${comment}`, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2, ...extra })
const folder = (key: string, extra: Row = {}): Row => ({ key, comment: key, content: '', mode: 'folder', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2, ...extra })
const source = { kind: 'character' as const, chaId: 'A', label: 'A' }

afterEach(() => clearLoreClipboard())

describe('copyLoreEntries', () => {
    test('a picked folder contributes its entries at any depth but not itself, and every copy has no folder', () => {
        const rows = [
            folder(K('f')),
            entry('in-f', { folder: K('f') }),
            folder(K('g'), { folder: K('f') }),
            entry('in-g', { folder: K('g') }),
            entry('top'),
        ]
        const copies = copyLoreEntries(rows, [0])
        expect(copies.map((c) => c.comment)).toEqual(['in-f', 'in-g'])
        // Mutant killed: keeping `folder` (a paste would dangle) or copying the folder row itself.
        expect(copies.some((c) => 'folder' in c || c.mode === 'folder')).toBe(false)
    })

    test('child links and non-object elements are skipped; indexes are de-duplicated and listed in list order', () => {
        const rows = [entry('a'), { ...entry('link'), mode: 'child' }, null, 'text', entry('b')]
        expect(copyLoreEntries(rows, [4, 0, 1, 2, 3, 0]).map((c) => c.comment)).toEqual(['a', 'b'])
    })
})

describe('the clipboard holder', () => {
    test('T7a-N1: an edit of the source after Copy does not change the clipboard', () => {
        const rows = [entry('a', { folder: K('x') })]
        expect(copyLoreRows(rows, [0], source)).toBe(1)
        rows[0].comment = 'edited'
        rows[0].folder = K('y')
        // Mutant killed: holding a live reference instead of a plain copy.
        expect(readLoreClipboard()?.entries[0].comment).toBe('a')
        expect('folder' in (readLoreClipboard()?.entries[0] ?? {})).toBe(false)
    })

    test('an empty selection keeps the previous clipboard; clear and set replace it', () => {
        copyLoreRows([entry('a')], [0], source)
        expect(copyLoreRows([folder(K('f'))], [0], source)).toBe(0)
        expect(readLoreClipboard()?.entries).toHaveLength(1)
        clearLoreClipboard()
        expect(readLoreClipboard()).toBeNull()
        setLoreClipboard({ entries: [{ comment: 'z' }], source })
        expect(readLoreClipboard()?.entries[0].comment).toBe('z')
    })
})
