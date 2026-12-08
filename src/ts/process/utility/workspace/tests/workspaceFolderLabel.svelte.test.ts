import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../../stores.svelte')
})

const box = vi.hoisted(() => ({ restoring: false, readOnly: false }))
vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => box.restoring }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: box.readOnly ? 'read-only' : 'store2' }) }))

import { DBState } from '../../../../stores.svelte'
import { FOLDER_LABEL_MAX, readWorkspaceFolderLabel, setWorkspaceFolderLabel, type FolderLabelResult } from '../workspaceConfig'

// The folder label of a workspace: a display name written by the real writer, read back by the real reader. The records
// that model another device or a newer build are written by hand because no writer of this build produces them.

function reset(config?: unknown): void {
    const ws = { id: 'w', name: 'W', createdAt: 1, files: [], ...(config === undefined ? {} : { config }) }
    DBState.db = { utilityWorkspaces: [ws] } as unknown as Database
    box.restoring = false
    box.readOnly = false
}

function configOf(): unknown {
    return ($state.snapshot(DBState.db.utilityWorkspaces?.[0]) as { config?: unknown }).config
}

function reason(result: FolderLabelResult): string {
    return result.ok === true ? 'ok' : result.reason
}

beforeEach(() => reset())

describe('F17 the writer', () => {
    test('a label is stored as {v:1,label}, keeps unknown config keys and extra v1 keys, and replaces the config object', () => {
        reset({ v: 1, presetId: 'p', future: { a: 1 }, folder: { v: 1, label: 'old', extra: 'kept' } })
        const before = DBState.db.utilityWorkspaces?.[0].config

        expect(setWorkspaceFolderLabel('w', 'notes')).toEqual({ ok: true })

        expect(configOf()).toEqual({ v: 1, presetId: 'p', future: { a: 1 }, folder: { v: 1, label: 'notes', extra: 'kept' } })
        expect(DBState.db.utilityWorkspaces?.[0].config).not.toBe(before)
    })

    test('a workspace without a config gets {v:1,folder}', () => {
        expect(setWorkspaceFolderLabel('w', 'notes')).toEqual({ ok: true })

        expect(configOf()).toEqual({ v: 1, folder: { v: 1, label: 'notes' } })
    })

    test('restoring, read-only and a missing workspace refuse and leave the record alone', () => {
        reset({ v: 1 })
        box.restoring = true
        expect(reason(setWorkspaceFolderLabel('w', 'a'))).toBe('restoring')
        box.restoring = false
        box.readOnly = true
        expect(reason(setWorkspaceFolderLabel('w', 'a'))).toBe('read-only')
        box.readOnly = false
        expect(reason(setWorkspaceFolderLabel('nope', 'a'))).toBe('no-workspace')
        expect(configOf()).toEqual({ v: 1 })
    })

    test.each([
        ['a newer version', { v: 2, label: 'x', more: [1] }],
        ['a string', 'str'],
        ['an array', []],
        ['a path shaped value', { path: 'C:\\Users\\x' }],
        ['a non-number version', { v: '1', label: 'x' }],
    ])('M-v2 %s is kept byte for byte: set and remove both answer folder-kept', (_name, folder) => {
        reset({ v: 1, folder })
        const before = JSON.stringify(configOf())

        expect(reason(setWorkspaceFolderLabel('w', 'new'))).toBe('folder-kept')
        expect(reason(setWorkspaceFolderLabel('w', null))).toBe('folder-kept')

        expect(JSON.stringify(configOf())).toBe(before)
    })

    test('null removes only a v1 value, and removing an absent value is a no-op', () => {
        reset({ v: 1, presetId: 'p', folder: { v: 1, label: 'a' } })
        expect(setWorkspaceFolderLabel('w', null)).toEqual({ ok: true })
        expect(configOf()).toEqual({ v: 1, presetId: 'p' })

        const before = DBState.db.utilityWorkspaces?.[0].config
        expect(setWorkspaceFolderLabel('w', null)).toEqual({ ok: true })
        expect(DBState.db.utilityWorkspaces?.[0].config).toBe(before)
    })

    test('an unreadable config is refused and kept', () => {
        reset({ v: 9 })

        expect(reason(setWorkspaceFolderLabel('w', 'a'))).toBe('config-unreadable')
        expect(configOf()).toEqual({ v: 9 })
    })
})

describe('F33 hostile labels', () => {
    test.each([
        ['a slash', 'a/b'],
        ['a backslash', 'a\\b'],
        ['a colon', 'C:'],
        ['NUL', 'a\u0000b'],
        ['a C1 control', 'a\u009fb'],
        ['DEL', 'a\u007fb'],
        ['an empty label', ''],
    ])('the writer refuses %s as bad-entry and writes nothing', (_name, label) => {
        reset({ v: 1 })

        expect(reason(setWorkspaceFolderLabel('w', label))).toBe('bad-entry')
        expect(configOf()).toEqual({ v: 1 })
    })

    test('a label of 200 code points is stored and read at 80', () => {
        const long = '\u{1F600}'.repeat(200)

        expect(setWorkspaceFolderLabel('w', long)).toEqual({ ok: true })

        const stored = (configOf() as { folder: { label: string } }).folder.label
        expect(Array.from(stored)).toHaveLength(FOLDER_LABEL_MAX)
        const read = readWorkspaceFolderLabel(DBState.db.utilityWorkspaces?.[0].config)
        expect(read.kind === 'label' && Array.from(read.label).length).toBe(FOLDER_LABEL_MAX)
    })

    test('the reader treats the same hostile values of a newer device record as not a label', () => {
        for (const label of ['a/b', 'a\\b', 'a:b', 'a\u0000b', 'a\u009fb', '', 5]) {
            expect(readWorkspaceFolderLabel({ v: 1, folder: { v: 1, label } })).toEqual({ kind: 'other' })
        }
    })
})

describe('the reader', () => {
    test('none without a folder key or a config, label for a v1 object, other for everything else', () => {
        expect(readWorkspaceFolderLabel(undefined)).toEqual({ kind: 'none' })
        expect(readWorkspaceFolderLabel({ v: 1 })).toEqual({ kind: 'none' })
        expect(readWorkspaceFolderLabel({ v: 1, folder: { v: 1, label: 'notes' } })).toEqual({ kind: 'label', label: 'notes' })
        expect(readWorkspaceFolderLabel({ v: 1, folder: { v: 2, label: 'notes' } })).toEqual({ kind: 'other' })
        expect(readWorkspaceFolderLabel({ v: 1, folder: 'x' })).toEqual({ kind: 'other' })
        expect(readWorkspaceFolderLabel({ v: 7, folder: { v: 1, label: 'x' } })).toEqual({ kind: 'other' })
        expect(readWorkspaceFolderLabel('junk')).toEqual({ kind: 'other' })
    })

    test('F18 a record holding a path-shaped folder value reads as other and carries no path in the result', () => {
        const read = readWorkspaceFolderLabel({ v: 1, folder: { path: 'C:\\Users\\x' } })

        expect(read).toEqual({ kind: 'other' })
        expect(JSON.stringify(read)).not.toContain('Users')
    })
})
