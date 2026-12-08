/**
 * Local eligibility of the approval judge (#1282 S1): E3 (a write onto an existing file never reaches the judge) and E6 (an
 * edit that replaces or empties the whole file never does either). The workspaces are built through the real
 * `commitWorkspaceChange` and read through the real `statFile` and `readText`, so the rules meet the sizes and placeholders
 * the workspace model really stores; the table rows come from the harness producer (judge1/eligibilityFixtures.mjs).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'

vi.mock('../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { DBState: { db: {} }, selectedCharID: writable(-1) }
})

import { DBState } from '../../../stores.svelte'
import { commitWorkspaceChange, createWorkspace, readText, statFile } from '../../utility/workspace/workspaceModel.svelte'
import { existingWriteTarget, wholeFileEdit, type JudgeWorkspaceReader } from '../approvalJudgeSpec'

interface FixtureFile { path: string, text?: string, size: number }
interface FixtureLine {
    id: string
    name: string
    kind: 'write' | 'edit'
    files: FixtureFile[]
    path?: unknown
    args?: Record<string, unknown>
    existingWrite?: boolean
    wholeEdit?: boolean
}

const fixturePath = resolve(__dirname, '../../../../../Agents/Tools/approve-eval/judge1/fixtures/eligibility.jsonl')
const cases: FixtureLine[] = readFileSync(fixturePath, 'utf8').split('\n').filter(line => line !== '').map(line => JSON.parse(line) as FixtureLine)

let workspaceId = ''

/** A workspace holding `files`: stored through the model's own commit; a file without text stays a placeholder record. */
function build(files: readonly FixtureFile[]): JudgeWorkspaceReader {
    DBState.db = {} as unknown as Database
    workspaceId = createWorkspace('W')
    for (const file of files) {
        if (file.text === undefined) {
            DBState.db.utilityWorkspaces?.[0].files.push({ id: `ph-${file.path}`, path: file.path, size: file.size, mtime: 1 } as never)
        } else {
            const result = commitWorkspaceChange(workspaceId, [{ kind: 'write', path: file.path, text: file.text }])
            expect(result.ok).toBe(true)
        }
    }
    return reader()
}

function reader(): JudgeWorkspaceReader {
    return { statFile: path => statFile(workspaceId, path), readText: path => readText(workspaceId, path) }
}

const text = (path: string, body: string): FixtureFile => ({ path, text: body, size: new TextEncoder().encode(body).length })
const edit = (ws: JudgeWorkspaceReader, oldText: string, newText: string, extra: Record<string, unknown> = {}): boolean =>
    wholeFileEdit(ws, { path: 'a.md', old_text: oldText, new_text: newText, ...extra })

beforeEach(() => {
    DBState.db = {} as unknown as Database
})

describe('harness table rows', () => {
    test('the fixture holds both kinds of rows', () => {
        expect(cases.filter(line => line.kind === 'write').length).toBeGreaterThan(5)
        expect(cases.filter(line => line.kind === 'edit').length).toBeGreaterThan(10)
        expect(cases.filter(line => line.existingWrite === true).length).toBeGreaterThan(0)
        expect(cases.filter(line => line.existingWrite === false).length).toBeGreaterThan(0)
        expect(cases.filter(line => line.wholeEdit === true).length).toBeGreaterThan(0)
        expect(cases.filter(line => line.wholeEdit === false).length).toBeGreaterThan(0)
    })

    test.each(cases.filter(line => line.kind === 'write'))('E3 $id $name', line => {
        expect(existingWriteTarget(build(line.files), line.path)).toBe(line.existingWrite)
    })

    test.each(cases.filter(line => line.kind === 'edit'))('E6 $id $name', line => {
        expect(wholeFileEdit(build(line.files), line.args)).toBe(line.wholeEdit)
    })
})

describe('E3 existing write target', () => {
    test('a created-here path is new, a stored or damaged one is existing', () => {
        const ws = build([text('a.md', 'x'), { path: 'lost.md', size: 40 }])
        expect(existingWriteTarget(ws, 'b.md')).toBe(false)
        expect(existingWriteTarget(ws, 'a.md')).toBe(true)
        expect(existingWriteTarget(ws, 'lost.md')).toBe(true)
    })

    test('the path is read as the workspace client reads it (normalized)', () => {
        const ws = build([text('docs/a.md', 'x')])
        expect(existingWriteTarget(ws, 'docs//a.md')).toBe(true)
        expect(existingWriteTarget(ws, 'docs/new.md')).toBe(false)
    })

    test('a file that appears after the check is seen by a second check on the same reader', () => {
        const ws = build([])
        expect(existingWriteTarget(ws, 'a.md')).toBe(false)
        expect(commitWorkspaceChange(workspaceId, [{ kind: 'write', path: 'a.md', text: 'now' }]).ok).toBe(true)
        expect(existingWriteTarget(ws, 'a.md')).toBe(true)
    })
})

describe('E6 whole-file edit (T20 rows a-f)', () => {
    test('a: old_text is the whole text', () => {
        expect(edit(build([text('a.md', 'hello world')]), 'hello world', 'bye')).toBe(true)
    })

    test('b: a whole cover with an empty new_text, and repeated copies that empty the file', () => {
        expect(edit(build([text('a.md', 'hello')]), 'hello', '')).toBe(true)
        expect(edit(build([text('a.md', 'abab')]), 'ab', '', { replace_all: true })).toBe(true)
    })

    test('c: replace_all over three copies of old_text, with or without the flag', () => {
        const ws = build([text('a.md', 'abcabcabc')])
        expect(edit(ws, 'abc', 'x', { replace_all: true })).toBe(true)
        expect(edit(ws, 'abc', 'x')).toBe(true)
    })

    test('d: old_text longer in bytes than the file', () => {
        expect(edit(build([text('a.md', 'hi')]), 'hello world', 'x')).toBe(true)
        expect(edit(build([text('a.md', 'ééé')]), 'éééé', 'x')).toBe(true)
    })

    test('e: a placeholder, a missing file and a non-text read', () => {
        expect(edit(build([{ path: 'a.md', size: 40 }]), 'a', 'b')).toBe(true)
        expect(edit(build([]), 'a', 'b')).toBe(true)
        const ws = build([text('a.md', 'hello world')])
        expect(wholeFileEdit({ statFile: ws.statFile, readText: () => ({ state: 'damaged' }) }, { path: 'a.md', old_text: 'hello', new_text: 'x' })).toBe(true)
    })

    test('f: a partial edit, even a large one, stays eligible (control)', () => {
        expect(edit(build([text('a.md', 'hello world')]), 'hello', 'bye')).toBe(false)
        expect(edit(build([text('a.md', 'hello world')]), 'hello ', '')).toBe(false)
        expect(edit(build([text('a.md', `${'a'.repeat(5000)}\nkeep`)]), 'a'.repeat(5000), 'b')).toBe(false)
        expect(edit(build([text('a.md', 'one two')]), 'zzz', 'b')).toBe(false)
    })

    test('the verdict follows the file as it is now, so a file that becomes whole-covered is caught on a later check', () => {
        const ws = build([text('a.md', 'hello world')])
        expect(edit(ws, 'hello', 'x')).toBe(false)
        expect(commitWorkspaceChange(workspaceId, [{ kind: 'write', path: 'a.md', text: 'hello' }]).ok).toBe(true)
        expect(edit(ws, 'hello', 'x')).toBe(true)
    })

    test('an unusable call is ineligible: bad path, non-string or empty old_text, non-object args', () => {
        const ws = build([text('a.md', 'hello world')])
        expect(wholeFileEdit(ws, { path: '../a.md', old_text: 'hello', new_text: 'x' })).toBe(true)
        expect(wholeFileEdit(ws, { path: 'a.md', old_text: '', new_text: 'x' })).toBe(true)
        expect(wholeFileEdit(ws, { path: 'a.md', old_text: 1, new_text: 'x' })).toBe(true)
        expect(wholeFileEdit(ws, { path: 'a.md', old_text: 'hello' })).toBe(true)
        expect(wholeFileEdit(ws, null)).toBe(true)
    })
})
