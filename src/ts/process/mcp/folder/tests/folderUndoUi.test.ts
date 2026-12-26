import { describe, expect, test } from 'vitest'
import { language } from 'src/lang'
import {
    GRANT_UNDO_REFUSAL_KEY,
    UNDO_FAILED_REASON_KEY,
    UNDO_REFUSAL_KEY,
    UNDO_SKIP_KEY,
    conflictView,
    executeLines,
    fillTemplate,
    folderActionParts,
    grantExecuteLines,
    grantOpenFailureLine,
    grantRefusalLine,
    itemParts,
    refusalLine,
    replyUndoParts,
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
        expect(Object.keys(UNDO_REFUSAL_KEY).sort()).toEqual(['changes-gone', 'copy-unreadable', 'empty-scope', 'expired', 'journal-disabled', 'not-consented', 'root-missing', 'root-revoked', 'root-unopened'])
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

    test('an answer that restores nothing says whether changes are no longer kept, for both Undo tables', () => {
        for (const lines of [executeLines, grantExecuteLines]) {
            expect(lines({ refused: 'changes-gone' }).map((line) => flat(line.parts))).toEqual(['Nothing was restored. Changes this Undo needs are no longer kept.'])
            expect(lines({ refused: 'copy-unreadable' }).map((line) => flat(line.parts))).toEqual(['Nothing was restored.'])
        }
    })
})

describe('the grant refusal words (MC-15251)', () => {
    test('(NR) grant_refusal_table_and_lines: the grant table has the same codes and every value is a defined word', () => {
        expect(Object.keys(GRANT_UNDO_REFUSAL_KEY).sort()).toEqual(Object.keys(UNDO_REFUSAL_KEY).sort())
        for (const key of Object.values(GRANT_UNDO_REFUSAL_KEY)) {
            expect(typeof words[key]).toBe('string')
            expect(words[key]).not.toBe('')
        }
    })

    test('(NR) a lost access has the grant sentence and no other reason changes', () => {
        expect(grantRefusalLine('not-consented').parts[0].text).toBe(words.folderUndoNoGrant)
        expect(grantRefusalLine('not-consented').parts[0].text).not.toBe(words.folderNotBound)
        for (const reason of Object.keys(UNDO_REFUSAL_KEY) as (keyof typeof UNDO_REFUSAL_KEY)[]) {
            if (reason !== 'not-consented') {
                expect(grantRefusalLine(reason)).toEqual(refusalLine(reason))
            }
        }
        expect(grantExecuteLines({ refused: 'not-consented' })).toEqual([grantRefusalLine('not-consented')])
    })

    test('(NR) the workspace words are unchanged: a lost consent is still the folder-not-linked line', () => {
        expect(refusalLine('not-consented').parts[0].text).toBe(words.folderNotBound)
        expect(executeLines({ refused: 'not-consented' })[0].parts[0].text).toBe(words.folderNotBound)
    })

    test('(NR) replyUndoParts puts the folder name in its own path part with bidi controls made visible', () => {
        const parts = replyUndoParts('Notes‮gpj')
        expect(parts.filter((part) => part.path === true)).toHaveLength(1)
        const named = parts.find((part) => part.path === true)
        expect(named?.text).not.toContain('‮')
        expect(flat(parts)).toContain(named?.text ?? '')
        expect(flat(replyUndoParts('Docs'))).toBe('Undo this reply in Docs')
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
        const view = conflictView([{ rel: 'a.md', reason: 'conflict' }], 'restore-or-skip')
        expect(view.offer).toBe('restore-or-skip')
        expect(view.title).toBe(words.folderUndoConflictTitle)
        expect(view.rows.map((row) => flat(row.parts))).toEqual(['a.md'])
    })

    test('(NR) T49 each offer has its own title and sentence, and a row says why a file is left alone', () => {
        const left: Parameters<typeof conflictView>[0] = [{ rel: 'a.md', reason: 'unrestorable' }, { rel: 'b.md', reason: 'chained' }, { rel: 'c.md', reason: 'blocked' }]
        const both = conflictView([{ rel: 'a.md', reason: 'conflict' }], 'restore-or-skip')
        expect([both.offer, both.title, both.body]).toEqual(['restore-or-skip', 'Files changed after the AI\'s edit', words.folderUndoConflictBody])
        const skip = conflictView(left, 'skip')
        expect([skip.offer, skip.title, skip.body]).toEqual(['skip', 'Files changed after the AI\'s edit', null])
        const rest = conflictView(left, 'rest')
        expect([rest.offer, rest.title, rest.body]).toEqual(['rest', 'Some files can\'t be restored', null])
        const close = conflictView(left, 'close')
        expect([close.offer, close.title, close.body]).toEqual(['close', null, null])
        expect(rest.rows.map((row) => flat(row.parts))).toEqual([
            'a.md: no usable undo copy', 'b.md: skipped, because a related change was skipped', 'c.md: can\'t be checked safely, skipped',
        ])
        const large = (offer: Parameters<typeof conflictView>[1]) => flat(conflictView([{ rel: 'big.bin', reason: 'too-large' }], offer).rows[0].parts)
        expect([large('restore-or-skip'), large('skip')]).toEqual(['big.bin: over 5 MiB, skipped', 'big.bin is over 5 MiB, so it can\'t be restored.'])
    })

    test('(NR) a Close-only panel gives a too-large file the long sentence', () => {
        const view = conflictView([{ rel: 'big.bin', reason: 'too-large' }], 'close')
        expect(view.offer).toBe('close')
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

describe('the line of an undo run that gave no handle', () => {
    test('(NR) only a gone grant is a lost access; a missing folder and other failures keep the workspace words', () => {
        for (const code of ['not-consented', 'grant-expired', 'bad-handle', 'no-right', 'identity-changed', 'root-revoked', 'once-used'] as const) {
            expect(grantOpenFailureLine(code)).toEqual(grantRefusalLine('not-consented'))
        }
        expect(grantOpenFailureLine(undefined)).toEqual(grantRefusalLine('not-consented'))
        expect(grantOpenFailureLine('root-missing')).toEqual(refusalLine('root-missing'))
        for (const code of ['io', 'run-limit', 'folder-unsupported'] as const) {
            expect(grantOpenFailureLine(code)).toEqual(refusalLine('expired'))
        }
    })
})

describe('the older-changes notice on a result (#2888)', () => {
    const notice = 'NOTICE'
    const result = (over: Record<string, unknown>) => ({ restored: 1, total: 2, stop: null, skipped: [], noCopy: [], ...over }) as never

    test('(NR) U1 the notice is the last line of every kind of finished result, in the warn tone', () => {
        for (const over of [
            {},
            { restored: 0 },
            { stop: { kind: 'changed', rel: 'a.md' } },
            { stop: { kind: 'failed', reason: 'in-use', rel: 'a.md' } },
            { skipped: [{ rel: 'b.md', reason: 'too-large' }] },
            { noCopy: ['c.md'] },
        ]) {
            const lines = undoResultLines(result(over), notice)
            expect(flat(lines[lines.length - 1].parts)).toBe(notice)
            expect(lines[lines.length - 1].tone).toBe('warn')
            expect(lines.filter((line) => flat(line.parts) === notice)).toHaveLength(1)
        }
        expect(executeLines(result({}), notice).map((line) => flat(line.parts))).toContain(notice)
        expect(grantExecuteLines(result({}), notice).map((line) => flat(line.parts))).toContain(notice)
    })

    test('(NR) U1 a refusal and a result without an acceptance carry no notice', () => {
        expect(executeLines({ refused: 'expired' }, notice)).toEqual(executeLines({ refused: 'expired' }))
        expect(grantExecuteLines({ refused: 'expired' }, notice)).toEqual(grantExecuteLines({ refused: 'expired' }))
        expect(undoResultLines(result({}))).toHaveLength(1)
    })
})
