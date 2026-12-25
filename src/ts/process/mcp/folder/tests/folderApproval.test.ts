/**
 * The approval binding and the step tags of the folder write tools (#1269 T6-4 Part A): one approval serves one call on the
 * very arguments object it was given for, and every coded refusal of the native side is tagged as MC-9284 and Q2 say.
 */
import { describe, expect, test } from 'vitest'
import { NATIVE_FOLDER_CODES, type FolderCode } from '../folderBackend'
import { newToolLoop, refusedToolContent, folderMissingToolContent, reportToolStep } from '../../../request/toolLoop'
import {
    FOLDER_IO_WRITE_TEXT, FOLDER_NOT_ALLOWED_TEXT, FOLDER_WRITE_NAMES, folderArgsJson, folderChangedContent, folderCodeTag, folderSharedCodeContent, folderWriteCodeContent, recordFolderApproval, takeFolderAuthority, type FolderBinding,
} from '../folderApproval'

const binding: FolderBinding = {
    tool: 'folder_write', op: 'replace', rels: ['a.txt'], rootKey: 'rk', alias: null, handle: null, argsJson: '{}', preHash: 'h', preImage: null, preSize: null,
    afterBytes: new Uint8Array(0), undo: 'keep', inPlaceRoot: false, replacements: null,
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
        ['root-revoked', { outcome: 'refused', reason: 'folder-missing' }],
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

    test('T-S2f a revoked root is tagged like a missing folder and reads as one that cannot be opened (MC-14733, MC-16539)', () => {
        const unopened = (name: string) => [{ type: 'text', text: `Tool ${name} was not run: this workspace's folder can't be opened right now.` }]
        expect(folderCodeTag('root-revoked')).toEqual(folderCodeTag('root-missing'))
        expect(folderSharedCodeContent('folder_read', 'root-revoked')).toEqual(unopened('folder_read'))
        expect(folderWriteCodeContent('folder_write', 'root-revoked')).toEqual(unopened('folder_write'))
        expect(folderSharedCodeContent('folder_read', 'root-missing')).toEqual(folderMissingToolContent('folder_read'))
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

const PRE_GRANT_TAGS: [FolderCode, unknown][] = [
    ['link', { outcome: 'refused', reason: 'floor' }],
    ['floor', { outcome: 'refused', reason: 'floor' }],
    ['invalid', { outcome: 'refused', reason: 'floor' }],
    ['root-missing', { outcome: 'refused', reason: 'folder-missing' }],
    ['not-consented', { outcome: 'refused', reason: 'no-folder' }],
    ['folder-unsupported', { outcome: 'refused', reason: 'no-folder' }],
    ['changed', { outcome: 'refused' }],
    ...(['app-data', 'drive-root', 'profile-root', 'floor-dir', 'unusable', 'not-exact', 'not-found', 'in-use', 'read-only', 'unsupported-fs', 'unverifiable', 'too-large', 'io'] as FolderCode[]).map((code): [FolderCode, unknown] => [code, { outcome: 'error' }]),
]
const GRANT_TOOL_CODES: FolderCode[] = ['bad-handle', 'grant-expired', 'no-right', 'once-used', 'identity-changed', 'root-revoked', 'sync-folder']
const PICK_TIME_CODES: FolderCode[] = ['claim-gone', 'overlap', 'not-saved', 'run-limit', 'other-share', 'this-pc', 'wsl-folder', 'profile-share', 'provider-unsupported', 'store-write-failed']
const GRANT_ERA_CODES = NATIVE_FOLDER_CODES.slice(NATIVE_FOLDER_CODES.indexOf('bad-handle'))

describe('the grant-era codes (D1-3a)', () => {
    test('C1 new_grant_codes_map_to_refusals_not_errors', () => {
        const expected: [FolderCode, unknown, unknown][] = [
            ['bad-handle', { outcome: 'refused', reason: 'folder-changed' }, folderChangedContent('folder_write')],
            ['grant-expired', { outcome: 'refused', reason: 'folder-changed' }, folderChangedContent('folder_write')],
            ['no-right', { outcome: 'refused', reason: 'floor' }, [{ type: 'text', text: 'This folder access does not allow that; nothing was done.' }]],
            ['once-used', { outcome: 'refused', reason: 'floor' }, [{ type: 'text', text: 'This folder access does not allow that; nothing was done.' }]],
            ['identity-changed', { outcome: 'refused', reason: 'folder-missing' }, folderMissingToolContent('folder_write')],
            ['sync-folder', { outcome: 'refused', reason: 'floor' }, [{ type: 'text', text: 'This is the folder the app syncs backups to; it cannot be used by tools. Nothing was done.' }]],
        ]
        for (const [code, tag, content] of expected) {
            expect(folderCodeTag(code), code).toEqual(tag)
            expect(folderWriteCodeContent('folder_write', code), code).toEqual(content)
        }
        expect(FOLDER_NOT_ALLOWED_TEXT).toBe('This folder access does not allow that; nothing was done.')
    })

    test('C3 grant_code_refusals_do_not_cap_the_run', () => {
        expect(GRANT_ERA_CODES).toHaveLength(17)
        for (const code of GRANT_ERA_CODES) {
            const state = newToolLoop(null)
            state.maxConsecutiveErrors = 1
            const tag = folderCodeTag(code)
            reportToolStep(state, 'folder_read', {}, tag.outcome, tag.reason)
            expect(state.capped, code).toBe(false)
            expect(state.errorCapped, code).toBeUndefined()
        }
    })

    test('C4 pick_time_codes_are_refusals_without_a_reason', () => {
        for (const code of PICK_TIME_CODES) {
            const tag = folderCodeTag(code)
            expect(tag, code).toEqual({ outcome: 'refused' })
            expect(tag.reason, code).toBeUndefined()
            expect(folderWriteCodeContent('folder_write', code), code).toEqual([{ type: 'text', text: FOLDER_IO_WRITE_TEXT }])
        }
        for (const code of GRANT_ERA_CODES) {
            expect(folderCodeTag(code).outcome, code).not.toBe('error')
        }
        expect([...GRANT_TOOL_CODES, ...PICK_TIME_CODES].sort()).toEqual([...GRANT_ERA_CODES].sort())
    })

    test('C5 pre_grant_codes_keep_their_tags (compatibility guard: passes before and after)', () => {
        expect(PRE_GRANT_TAGS).toHaveLength(20)
        for (const [code, tag] of PRE_GRANT_TAGS) {
            expect(folderCodeTag(code), code).toEqual(tag)
        }
        expect(new Set([...PRE_GRANT_TAGS.map(([code]) => code), ...GRANT_ERA_CODES]).size).toBe(NATIVE_FOLDER_CODES.length)
    })
})

describe('the Node workspace code', () => {
    test('workspace-full has its own model text and is a refusal that never counts toward the error cap', () => {
        expect(folderWriteCodeContent('folder_write', 'workspace-full')).toEqual([{ type: 'text', text: 'The workspace is full (its size or file cap); nothing was written.' }])
        expect(folderCodeTag('workspace-full')).toEqual({ outcome: 'refused' })
    })
})
