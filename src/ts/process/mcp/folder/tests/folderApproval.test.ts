/**
 * The approval binding and the step tags of the folder write tools (#1269 T6-4 Part A): one approval serves one call on the
 * very arguments object it was given for, and every coded refusal of the native side is tagged as MC-9284 and Q2 say.
 */
import { describe, expect, test } from 'vitest'
import type { FolderCode } from '../folderBackend'
import {
    FOLDER_WRITE_NAMES, folderArgsJson, folderCodeTag, folderWriteCodeContent, recordFolderApproval, takeFolderAuthority, type FolderBinding,
} from '../folderApproval'

const binding: FolderBinding = {
    tool: 'folder_write', op: 'replace', rels: ['a.txt'], rootKey: 'rk', argsJson: '{}', preHash: 'h', preImage: null, preSize: null,
    afterBytes: new Uint8Array(0), undo: 'keep', replacements: null,
}

describe('the approval binding', () => {
    test('(NR) one approval serves one call on one arguments object', () => {
        const args = { path: 'a.txt' }
        recordFolderApproval(args, binding)

        expect(takeFolderAuthority({ ...args })).toBeNull()
        expect(takeFolderAuthority(args)).toBe(binding)
        expect(takeFolderAuthority(args)).toBeNull()
    })

    test('(NR) arguments that are not an object hold and give no approval', () => {
        recordFolderApproval('text', binding)
        recordFolderApproval(null, binding)

        expect(takeFolderAuthority('text')).toBeNull()
        expect(takeFolderAuthority(null)).toBeNull()
        expect(takeFolderAuthority(undefined)).toBeNull()
    })

    test('(NR) the arguments are read as JSON the same way each time, and a value with no JSON form is null', () => {
        const cycle: Record<string, unknown> = {}
        cycle.self = cycle
        const throwing = { get path(): string { throw new Error('boom') } }

        expect(folderArgsJson({ a: 1 })).toBe('{"a":1}')
        expect(folderArgsJson(cycle)).toBeNull()
        expect(folderArgsJson(throwing)).toBeNull()
        expect(folderArgsJson(undefined)).toBeNull()
    })

    test('(CG) the four write tools are named', () => {
        expect([...FOLDER_WRITE_NAMES].sort()).toEqual(['folder_delete', 'folder_edit', 'folder_move', 'folder_write'])
    })
})

describe('the step tag of a coded refusal', () => {
    test.each([
        ['link', { outcome: 'refused', reason: 'floor' }],
        ['floor', { outcome: 'refused', reason: 'floor' }],
        ['invalid', { outcome: 'refused', reason: 'floor' }],
        ['root-missing', { outcome: 'refused', reason: 'folder-missing' }],
        ['not-consented', { outcome: 'refused', reason: 'no-folder' }],
        ['folder-unsupported', { outcome: 'refused', reason: 'no-folder' }],
        ['changed', { outcome: 'refused' }],
        ['io', { outcome: 'error' }],
        ['not-found', { outcome: 'error' }],
        ['in-use', { outcome: 'error' }],
        ['too-large', { outcome: 'error' }],
    ] as [FolderCode, unknown][])('(NR) %s', (code, tag) => {
        expect(folderCodeTag(code)).toEqual(tag)
    })

    test('(NR) a changed file never counts toward the error cap and has no reason', () => {
        expect(folderCodeTag('changed').reason).toBeUndefined()
        expect(folderCodeTag('changed').outcome).not.toBe('error')
    })

    test('(NR) no model text of a write refusal names a path or the folder', () => {
        const codes: FolderCode[] = ['not-found', 'not-exact', 'link', 'floor', 'invalid', 'root-missing', 'not-consented', 'changed', 'in-use', 'read-only', 'unsupported-fs', 'unverifiable', 'too-large', 'io']
        for (const code of codes) {
            const text = JSON.stringify(folderWriteCodeContent('folder_write', code))
            expect(text, code).not.toMatch(/C:|\/work|\\\\/)
            expect(text.length, code).toBeGreaterThan(20)
        }
    })
})