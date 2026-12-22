import { describe, expect, test } from 'vitest'
import { language } from 'src/lang'
import {
    UNDO_FAILED_REASON_KEY,
    UNDO_REFUSAL_KEY,
    UNDO_SKIP_KEY,
    conflictView,
    executeLines,
    fillTemplate,
    folderActionParts,
    itemParts,
    refusalLine,
    undoResultLines,
} from '../folderUndoUi'

const words = language.utility.workspaces
const flat = (parts: { text: string }[]) => parts.map((part) => part.text).join('')

describe('every engine code has a word (W30)', () => {
    test('(NR) each table value names a defined locale string', () => {
        for (const key of Object.values(UNDO_REFUSAL_KEY)) {
            expect(typeof words[key]).toBe('string')
            expect(words[key]).not.toBe('')
        }
        for (const key of Object.values(UNDO_SKIP_KEY)) {
            expect(typeof words[key]).toBe('string')
            expect(words[key]).not.toBe('')
        }
        for (const key of Object.values(UNDO_FAILED_REASON_KEY)) {
            expect(words.folderUndoReason[key]).not.toBe('')
        }
    })

    test('(NR) N12 each table lists every engine code, so a code with no word fails here', () => {
        expect(Object.keys(UNDO_REFUSAL_KEY).sort()).toEqual(['empty-scope', 'expired', 'journal-disabled', 'not-consented', 'root-missing', 'root-revoked'])
        expect(Object.keys(UNDO_SKIP_KEY).sort()).toEqual(['blocked', 'chained', 'too-large', 'unrestorable'])
        expect(Object.keys(UNDO_FAILED_REASON_KEY).sort()).toEqual(['blocked', 'copy-failed', 'io', 'in-use', 'read-only', 'unknown'].sort())
    })

    test('(NR) every refusal produces a one-sentence line', () => {
        for (const reason of Object.keys(UNDO_REFUSAL_KEY) as (keyof typeof UNDO_REFUSAL_KEY)[]) {
            const line = refusalLine(reason)
            expect(line.parts).toHaveLength(1)
            expect(line.parts[0].text).not.toBe('')
        }
        expect(executeLines({ refused: 'expired' })).toHaveLength(1)
    })
})

describe('result lines', () => {
    test('(NR) W14 a stopped undo names the file in its own path part and the reason', () => {
        const lines = undoResultLines({ restored: 1, total: 3, stop: { kind: 'failed', reason: 'in-use', rel: 'a‮b.md' }, skipped: [], noCopy: [] } as never)
        expect(lines).toHaveLength(1)
        const paths = lines[0].parts.filter((part) => part.path)
        expect(paths).toHaveLength(1)
        expect(paths[0].text).toBe('a\\u202eb.md')
        expect(lines[0].tone).toBe('warn')
        expect(flat(lines[0].parts)).toContain(words.folderUndoReason.inUse)
    })

    test('(NR) skipped and no-copy files are listed as rows', () => {
        const lines = undoResultLines({ restored: 0, total: 2, stop: null, skipped: [{ rel: 'big.bin', reason: 'too-large' }], noCopy: ['gone.md'] } as never)
        expect(lines[0].parts[0].text).toBe(words.folderUndoNothingRestored)
        expect(lines.filter((line) => line.row).map((line) => flat(line.parts))).toEqual([`big.bin: ${words.folderUndoSkippedTooLarge}`, 'gone.md'])
        expect(lines.some((line) => line.parts[0].text === words.folderUndoCannotBeUndone)).toBe(true)
    })
})

describe('fillTemplate', () => {
    test('(NR) a value is never re-scanned for placeholders', () => {
        const parts = fillTemplate('Move {from} to {to}', { from: { text: '{to}', path: true }, to: { text: 'x', path: true } })
        expect(parts.map((part) => part.text)).toEqual(['Move ', '{to}', ' to ', 'x'])
    })

    test('(CG) an unknown placeholder stays in the text', () => {
        expect(flat(fillTemplate('a {nope} b', {}))).toBe('a {nope} b')
    })
})

describe('conflictView', () => {
    test('(NR) with Restore anyway it carries the title and body and each file once', () => {
        const view = conflictView([{ rel: 'a.md', reason: 'conflict' }], true)
        expect(view.choices).toBe(true)
        expect(view.title).toBe(words.folderUndoConflictTitle)
        expect(view.rows.map((row) => flat(row.parts))).toEqual(['a.md'])
    })

    test('(NR) a Close-only panel gives a too-large file the long sentence', () => {
        const view = conflictView([{ rel: 'big.bin', reason: 'too-large' }], false)
        expect(view.choices).toBe(false)
        expect(view.title).toBeNull()
        expect(flat(view.rows[0].parts)).toBe(words.folderUndoTooLargeToRestore.replace('{name}', 'big.bin'))
        expect(view.rows[0].parts.some((part) => part.path)).toBe(true)
    })
})

describe('card and list words', () => {
    test('(NR) the action line puts every path in its own part', () => {
        const parts = folderActionParts({ kind: 'move', from: 'a.md', to: 'b.md' } as never, null)
        expect(parts.filter((part) => part.path).map((part) => part.text)).toEqual(['a.md', 'b.md'])
        const del = folderActionParts({ kind: 'delete', path: 'a.md' } as never, '2 KiB')
        expect(flat(del)).toBe(language.toolApprovalDeleteFile.replace('{path}', 'a.md').replace('{size}', '2 KiB'))
    })

    test('(NR) a list row for an undo says Undo of the file', () => {
        expect(flat(itemParts({ isUndo: true, rel: 'a.md', op: 'replace' } as never))).toBe('Undo of a.md')
    })
})
