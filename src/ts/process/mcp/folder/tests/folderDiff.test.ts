/**
 * The diff of a folder write card and the bytes of a write and of an edit (#1269 T6-4 Part A): the line ending and the
 * byte-order mark rules, the clip with its hidden count, and the abandoned diff that still tells the whole change.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'

const spy = vi.hoisted(() => ({ calls: [] as unknown[][] }))

vi.mock('diff', async (importOriginal) => {
    const actual = await importOriginal<typeof import('diff')>()
    return { ...actual, diffLines: (...args: unknown[]) => { spy.calls.push(args); return (actual.diffLines as (...a: unknown[]) => unknown)(...args) } }
})

import {
    computeFolderDiff, editBytes, formatFolderSize, FOLDER_DIFF_MAX_LINES, FOLDER_DIFF_TIMEOUT_MS, lineEndingsOf, readPreText, toLf, writeBytes,
} from '../folderDiff'

const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
const pre = (text: string) => ({ text, bom: false })

afterEach(() => {
    spy.calls.length = 0
})

describe('line endings and the byte-order mark', () => {
    test('(NR) the line endings of a text are crlf, lf or mixed', () => {
        expect(lineEndingsOf('a\r\nb\r\n')).toBe('crlf')
        expect(lineEndingsOf('a\nb\n')).toBe('lf')
        expect(lineEndingsOf('a\r\nb\n')).toBe('mixed')
        expect(lineEndingsOf('a')).toBe('lf')
    })

    test('(NR) a write keeps CRLF over an all-CRLF file, is as given elsewhere, and keeps the byte-order mark', () => {
        expect(dec(writeBytes(pre('a\r\nb\r\n'), 'x\ny'))).toBe('x\r\ny')
        expect(dec(writeBytes(pre('a\nb\n'), 'x\ny'))).toBe('x\ny')
        expect(dec(writeBytes(pre('a\r\nb\n'), 'x\ny'))).toBe('x\ny')
        expect(dec(writeBytes(null, 'x\r\ny'))).toBe('x\r\ny')
        expect([...writeBytes({ text: 'a', bom: true }, 'b').slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    })

    test('(NR) a file that is not text has no pre-text', () => {
        expect(readPreText(new Uint8Array([1, 0, 2]))).toBeNull()
        expect(readPreText(new Uint8Array([0xff, 0xfe, 0xfd]))).toBeNull()
        expect(readPreText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toEqual({ text: 'a', bom: true })
    })
})

describe('an edit', () => {
    test('(NR) it changes only the match and keeps every other line end', () => {
        const plan = editBytes(pre('a\r\nb\nc\r\n'), 'b', 'B', false)

        expect(plan.ok && dec(plan.bytes)).toBe('a\r\nB\nc\r\n')
    })

    test('(NR) an old_text with CRLF matches a CRLF file and new_text takes its line ends', () => {
        const plan = editBytes(pre('a\r\nb\r\nc\r\n'), 'a\r\nb', 'x\ny', false)

        expect(plan.ok && dec(plan.bytes)).toBe('x\r\ny\r\nc\r\n')
    })

    test('(NR) a missing match and an ambiguous one are named, and replace_all takes every match', () => {
        expect(editBytes(pre('a b'), 'z', 'y', false)).toMatchObject({ ok: false, code: 'no-match', matches: 0 })
        expect(editBytes(pre('a a a'), 'a', 'y', false)).toMatchObject({ ok: false, code: 'ambiguous-match', matches: 3 })
        const all = editBytes(pre('a a a'), 'a', 'y', true)
        expect(all.ok && [dec(all.bytes), all.replacements]).toEqual(['y y y', 3])
    })

    test('(NR) an empty old_text matches nothing', () => {
        expect(editBytes(pre('abc'), '', 'x', false)).toMatchObject({ ok: false, code: 'no-match' })
    })

    test('(CG) toLf folds only CRLF', () => {
        expect(toLf('a\r\nb\rc\n')).toBe('a\nb\rc\n')
    })
})

describe('the diff', () => {
    test('(NR) the counts and the shown lines of a small change', async () => {
        const diff = await computeFolderDiff('a\nb\nc\n', 'a\nB\nc\nd\n')

        expect(diff.removed).toBe(1)
        expect(diff.added).toBe(2)
        expect(diff.hidden).toBe(0)
        expect(diff.lines.filter((line) => line.kind === 'del').map((line) => line.text)).toEqual(['b'])
        expect(diff.lines.filter((line) => line.kind === 'add').map((line) => line.text)).toEqual(['B', 'd'])
    })

    test('(NR) W9 a 1000-line change is clipped with the rest counted as hidden and the counts are the whole change', async () => {
        const before = Array.from({ length: 1000 }, (_, i) => `old ${i}`).join('\n') + '\n'
        const after = Array.from({ length: 1000 }, (_, i) => `new ${i}`).join('\n') + '\n'

        const diff = await computeFolderDiff(before, after)

        expect(diff.added).toBe(1000)
        expect(diff.removed).toBe(1000)
        expect(diff.lines).toHaveLength(FOLDER_DIFF_MAX_LINES)
        expect(diff.hidden).toBe(2000 - FOLDER_DIFF_MAX_LINES)
    })

    test('(NR) W9 an abandoned diff is every old line removed and every new line added', async () => {
        const diff = await computeFolderDiff('a\nb\n', 'a\nc\nd\n', () => undefined)

        expect(diff.removed).toBe(2)
        expect(diff.added).toBe(3)
        expect(diff.lines.map((line) => line.kind)).toEqual(['del', 'del', 'add', 'add', 'add'])
    })

    test('(NR) W9 the real diff is called with the 500 ms timeout', async () => {
        await computeFolderDiff('a\n', 'b\n')

        expect(FOLDER_DIFF_TIMEOUT_MS).toBe(500)
        expect(spy.calls).toHaveLength(1)
        expect(spy.calls[0][2]).toMatchObject({ timeout: 500 })
    })

    test('(NR) bidi control characters in a line are escaped', async () => {
        const diff = await computeFolderDiff('', 'a\u202eb\n')

        expect(diff.lines[0].text).not.toContain('\u202e')
    })
})

describe('the size line', () => {
    test.each([[0, '0 B'], [1023, '1023 B'], [1536, '1.5 KiB'], [3 * 1024 * 1024, '3.0 MiB']])('(NR) %i bytes', (bytes, text) => {
        expect(formatFolderSize(bytes)).toBe(text)
    })
})