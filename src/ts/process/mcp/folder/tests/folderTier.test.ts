/**
 * The pure rules of the file-changes tier (#2411): which changes are runnable, the per-reply count, the ceiling and the
 * limit read. (D) = diagnostic of one rule; each rule is also pinned through the gate in `toolGateFolderTier.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { newToolLoop } from '../../../request/toolLoop'
import type { FolderBinding } from '../folderApproval'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))

import {
    ceilingAllows, FOLDER_CHANGE_LIMIT_DEFAULT, FOLDER_CHANGE_LIMIT_KEY, folderChangeLimitOf, folderRunnable, folderTierEligible,
    readFolderChangeLimit, reserveFolderCover, writeFolderChangeLimit,
} from '../folderTier'

const enc = (text: string) => new TextEncoder().encode(text)

function binding(over: Partial<FolderBinding> = {}): FolderBinding {
    return {
        tool: 'folder_write', op: 'create', rels: ['notes.txt'], rootKey: 'a'.repeat(64), alias: null, handle: null, argsJson: '{}',
        preHash: 'absent', preImage: new Uint8Array(0), preSize: null, preMode: null, afterBytes: enc('text\n'), undo: 'keep', inPlaceRoot: false, replacements: null,
        ...over,
    }
}

describe('T17 folderRunnable', () => {
    test.each(['a.exe', 'a.BAT', 'dir/a.ps1', 'a.sh', 'a.js', 'a.py', 'a.lnk', 'a.url', 'a.desktop', 'a.msi', 'a.jar', 'a.ws', 'a.command', 'a.xll'])('(D) %s is runnable by its extension', (rel) => {
        expect(folderRunnable(binding({ rels: [rel] }))).toBe(true)
    })

    test.each(['a.bat.', 'a.bat ', 'a.BAT. .', 'dir/x.ps1...'])('(D) %s is runnable with trailing dots and spaces dropped', (rel) => {
        expect(folderRunnable(binding({ rels: [rel] }))).toBe(true)
    })

    test.each(['notes.txt', 'a.md', 'dir.bat/notes.txt', 'script', 'a.json', '.gitignore', 'a.tsx'])('(D) %s is not runnable by its name', (rel) => {
        expect(folderRunnable(binding({ rels: [rel] }))).toBe(false)
    })

    test('(D) a leaf holding a colon is runnable', () => {
        expect(folderRunnable(binding({ rels: ['a:b'] }))).toBe(true)
        expect(folderRunnable(binding({ rels: ['dir/notes.txt:stream'] }))).toBe(true)
    })

    test('(D) either end of a move is judged', () => {
        expect(folderRunnable(binding({ tool: 'folder_move', op: 'move', rels: ['a.txt', 'a.bat'], afterBytes: null }))).toBe(true)
        expect(folderRunnable(binding({ tool: 'folder_move', op: 'move', rels: ['a.bat', 'a.txt'], afterBytes: null }))).toBe(true)
        expect(folderRunnable(binding({ tool: 'folder_move', op: 'move', rels: ['a.txt', 'b.txt'], afterBytes: null }))).toBe(false)
    })

    test.each([[0o755, true], [0o700, true], [0o010, true], [0o001, true], [0o644, false], [0o600, false], [null, false], [undefined, false]])('(D) a replaced file with mode %o runnable=%s', (preMode, expected) => {
        expect(folderRunnable(binding({ op: 'replace', preMode }))).toBe(expected)
    })

    test('(D) bytes that start with a shebang are runnable and a shebang later in the text is not', () => {
        expect(folderRunnable(binding({ afterBytes: enc('#!/bin/sh\n') }))).toBe(true)
        expect(folderRunnable(binding({ afterBytes: enc('# comment\n#!/bin/sh\n') }))).toBe(false)
        expect(folderRunnable(binding({ afterBytes: enc('#') }))).toBe(false)
    })

    test('(D) a move of a file whose content starts with a shebang is not made runnable by the move', () => {
        expect(folderRunnable(binding({ tool: 'folder_move', op: 'move', rels: ['a.txt', 'b.txt'], preImage: enc('#!/bin/sh\n'), afterBytes: null }))).toBe(false)
    })
})

describe('the count of a reply', () => {
    test('(D) a reply gets exactly its limit, never refunded, and another reply starts at none', () => {
        const one = newToolLoop(null)
        const two = newToolLoop(null)

        expect([1, 2, 3].map(() => reserveFolderCover(one, 2))).toEqual([true, true, false])
        expect(reserveFolderCover(two, 2)).toBe(true)
        expect(reserveFolderCover(one, 50)).toBe(true)
    })
})

describe('the ceiling', () => {
    const request = { cap: 'folder-write' as const, url: 'internal:folder', ws: 'ws1' }

    test('(D) unset allows, false and a throw refuse, true allows', () => {
        const loop = newToolLoop(null)
        expect(ceilingAllows(loop, request)).toBe(true)
        loop.authorityCeiling = () => false
        expect(ceilingAllows(loop, request)).toBe(false)
        loop.authorityCeiling = () => { throw new Error('broken') }
        expect(ceilingAllows(loop, request)).toBe(false)
        loop.authorityCeiling = () => true
        expect(ceilingAllows(loop, request)).toBe(true)
        expect(ceilingAllows(undefined, request)).toBe(true)
    })

    test('(D) eligibility needs the root target, the tier class, an Undo copy, nothing runnable and the ceiling', () => {
        const loop = newToolLoop(null)
        const root = { kind: 'root' as const, folder: { workspaceId: 'ws1', canon: 'C:\\x' } }
        const grant = { kind: 'grant' as const, entry: { alias: 'a', handle: 'h', rootKey: 'r', duration: 'session' as const, rights: [], sub: { kind: 'chat' as const, id: '1' }, grant: 'g' } }

        expect(folderTierEligible(root, 'folder-write', 'folder-write', binding(), loop)).toBe(true)
        expect(folderTierEligible(root, 'instruction-write', 'folder-write', binding(), loop)).toBe(false)
        expect(folderTierEligible(root, 'folder-write', 'folder-delete', binding(), loop)).toBe(false)
        expect(folderTierEligible(root, 'folder-delete', 'folder-delete', binding(), loop)).toBe(false)
        expect(folderTierEligible(root, 'folder-write', 'folder-write', binding({ undo: 'no-copy' }), loop)).toBe(false)
        expect(folderTierEligible(root, 'folder-write', 'folder-write', binding({ undo: 'off' }), loop)).toBe(false)
        expect(folderTierEligible(root, 'folder-write', 'folder-write', binding({ rels: ['a.bat'] }), loop)).toBe(false)
        loop.authorityCeiling = () => false
        expect(folderTierEligible(root, 'folder-write', 'folder-write', binding(), loop)).toBe(false)
        expect(folderTierEligible(grant as never, 'folder-write', 'folder-write', binding(), newToolLoop(null))).toBe(false)
    })
})

describe('the limit', () => {
    let store: MemoryByteStore

    beforeEach(() => {
        store = createMemoryByteStore()
        h.store = store
    })

    afterEach(() => {
        h.store = null
    })

    const put = (value: unknown) => store.files.set(FOLDER_CHANGE_LIMIT_KEY, typeof value === 'string' ? enc(value) : enc(JSON.stringify(value)))

    test('(D) absent, unreadable, wrong version and non-number values read as the default', async () => {
        expect(await readFolderChangeLimit()).toBe(FOLDER_CHANGE_LIMIT_DEFAULT)
        put('not json')
        expect(await readFolderChangeLimit()).toBe(20)
        put({ v: 2, limit: 5 })
        expect(await readFolderChangeLimit()).toBe(20)
        put({ v: 1, limit: '5' })
        expect(await readFolderChangeLimit()).toBe(20)
        put({ v: 1 })
        expect(await readFolderChangeLimit()).toBe(20)
        put([1])
        expect(await readFolderChangeLimit()).toBe(20)
    })

    test.each([[1, 1], [20, 20], [50, 50], [0, 1], [-4, 1], [51, 50], [9999, 50], [7.9, 7]])('(D) a stored %s reads as %s', async (stored, read) => {
        put({ v: 1, limit: stored })
        expect(await readFolderChangeLimit()).toBe(read)
    })

    test('(D) a store that cannot be read gives the default', async () => {
        h.store = null
        expect(await readFolderChangeLimit()).toBe(20)
    })

    test('(D) the value is clamped on read and on write, and written as {v:1, limit}', async () => {
        expect(folderChangeLimitOf(NaN)).toBe(20)
        expect(folderChangeLimitOf(Infinity)).toBe(20)
        expect(await writeFolderChangeLimit(99)).toBe(true)
        expect(JSON.parse(new TextDecoder().decode(store.files.get(FOLDER_CHANGE_LIMIT_KEY)!))).toEqual({ v: 1, limit: 50 })
        expect(await writeFolderChangeLimit(3)).toBe(true)
        expect(await readFolderChangeLimit()).toBe(3)
    })

    test('(D) a limit that cannot be written reports false', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => { })
        store.write = async () => { throw new Error('disk full') }

        expect(await writeFolderChangeLimit(3)).toBe(false)
    })
})
