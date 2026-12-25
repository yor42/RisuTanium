// @vitest-environment happy-dom
/**
 * The folder a call acts on (assistant folder grants, gate and tools): the pure resolver, the audit attribution, the rights
 * table, the undo rule and the grant tool list. (NR) = new rule; each row is held by the mutants named in its test.
 */
import { describe, expect, test, vi } from 'vitest'
import { newToolLoop, type ToolLoopGrantEntry, type ToolLoopState } from '../../../request/toolLoop'
import {
    FOLDER_GRANT_ARG, folderAddressOf, folderChangedKey, folderGrantAuditOf, folderGrantUndoMode, folderRunSubjectOf,
    folderTargetOf, folderToolRightsAllow, folderWriteRightOf,
} from '../folderApproval'
import type { FolderRight } from '../folderRights'
import { FOLDER_GRANT_TOOLS, FOLDER_READ_TOOLS, FOLDER_WRITE_TOOLS } from '../../folderclient'
import { folderTargetCheck } from '../folderGate'
import { installFolderWire, RejectWith } from './folderWire'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

const HEX = (char: string) => char.repeat(32)

function entry(alias: string, over: Partial<ToolLoopGrantEntry> = {}): ToolLoopGrantEntry {
    return {
        alias, grant: HEX('1'), handle: HEX('a'), rights: ['discover', 'read'], rootKey: 'k'.repeat(64),
        sub: { kind: 'assistant', id: 'asst1' }, duration: 'session', ...over,
    }
}

function grantLoop(...entries: ToolLoopGrantEntry[]): ToolLoopState {
    const loop = newToolLoop(null)
    loop.grants = { run: 'run1', entries }
    return loop
}

describe('folderTargetOf', () => {
    test('(NR) a workspace folder is the root target and ignores any alias key', () => {
        const loop = newToolLoop(null)
        loop.folder = { workspaceId: 'ws1', canon: 'C:\\work' }

        expect(folderTargetOf(loop, {})).toEqual({ kind: 'root', folder: loop.folder })
        expect(folderTargetOf(loop, { [FOLDER_GRANT_ARG]: 'whatever' })).toEqual({ kind: 'root', folder: loop.folder })
    })

    test('(NR) grants alone resolve exactly one entry by the exact alias', () => {
        const docs = entry('docs')
        const loop = grantLoop(docs, entry('other', { handle: HEX('b') }))

        expect(folderTargetOf(loop, { folder: 'docs' })).toEqual({ kind: 'grant', entry: docs })
        expect(folderTargetOf(loop, { folder: 'other' })).toMatchObject({ kind: 'grant', entry: { handle: HEX('b') } })
    })

    test('(NR) an unknown, case-variant, padded, missing or non-string alias resolves nothing', () => {
        const loop = grantLoop(entry('docs'))

        for (const alias of ['nope', 'DOCS', ' docs', 'docs ', '', undefined, 5, null, ['docs']]) {
            expect(folderTargetOf(loop, alias === undefined ? {} : { folder: alias }), String(alias)).toBeNull()
        }
        expect(folderTargetOf(loop, undefined)).toBeNull()
        expect(folderTargetOf(loop, 'docs')).toBeNull()
    })

    test('(NR) a duplicate alias resolves nothing', () => {
        expect(folderTargetOf(grantLoop(entry('docs'), entry('docs', { handle: HEX('b') })), { folder: 'docs' })).toBeNull()
    })

    test('(NR) a workspace folder together with grants, even with no entries, resolves nothing', () => {
        const both = grantLoop(entry('docs'))
        both.folder = { workspaceId: 'ws1', canon: 'C:\\work' }
        const empty = grantLoop()
        empty.folder = { workspaceId: 'ws1', canon: 'C:\\work' }

        expect(folderTargetOf(both, { folder: 'docs' })).toBeNull()
        expect(folderTargetOf(empty, {})).toBeNull()
    })

    test('(NR) a mixed-subject run, an empty run, no run state and neither input resolve nothing', () => {
        const mixed = grantLoop(entry('docs'), entry('other', { sub: { kind: 'assistant', id: 'asst2' } }))
        const kinds = grantLoop(entry('docs'), entry('other', { sub: { kind: 'utility-task', id: 'asst1' } }))

        expect(folderTargetOf(mixed, { folder: 'docs' })).toBeNull()
        expect(folderTargetOf(kinds, { folder: 'docs' })).toBeNull()
        expect(folderTargetOf(grantLoop(), { folder: 'docs' })).toBeNull()
        expect(folderTargetOf(undefined, { folder: 'docs' })).toBeNull()
        expect(folderTargetOf(newToolLoop(null), { folder: 'docs' })).toBeNull()
    })
})

describe('folderRunSubjectOf and folderGrantAuditOf', () => {
    test('(NR) the run subject is the one every entry shares, else null', () => {
        expect(folderRunSubjectOf({ run: 'r', entries: [entry('a'), entry('b')] })).toEqual({ kind: 'assistant', id: 'asst1' })
        expect(folderRunSubjectOf({ run: 'r', entries: [entry('a'), entry('b', { sub: { kind: 'assistant', id: 'x' } })] })).toBeNull()
        expect(folderRunSubjectOf({ run: 'r', entries: [] })).toBeNull()
    })

    test('(NR) a run with no grants is audited as before; a grant run is always attributed', () => {
        const docs = entry('docs')
        const loop = grantLoop(docs, entry('other'))
        const target = folderTargetOf(loop, { folder: 'docs' })
        const root = newToolLoop(null)

        expect(folderGrantAuditOf(root, null)).toBeUndefined()
        expect(folderGrantAuditOf(undefined, null)).toBeUndefined()
        expect(folderGrantAuditOf(loop, target)).toEqual({ subject: docs.sub, grant: docs.grant, rights: docs.rights, duration: docs.duration })
        expect(folderGrantAuditOf(loop, null)).toEqual({ subject: docs.sub, grant: null, rights: null, duration: null })
        expect(folderGrantAuditOf(grantLoop(docs, entry('o', { sub: { kind: 'assistant', id: 'x' } })), null)).toEqual({ subject: null, grant: null, rights: null, duration: null })
    })
})

describe('the address, the ledger key and the rights table', () => {
    test('(NR) a root target is addressed by its canon and a grant by its handle alone', () => {
        const docs = entry('docs')

        expect(folderAddressOf({ kind: 'root', folder: { workspaceId: 'ws1', canon: 'C:\\work' } })).toBe('C:\\work')
        expect(folderAddressOf({ kind: 'grant', entry: docs })).toEqual({ handle: docs.handle })
    })

    test('(NR) a grant counts changed files per alias, a root by path', () => {
        const root = { kind: 'root' as const, folder: { workspaceId: 'ws1', canon: 'C:\\work' } }

        expect(folderChangedKey(root, 'a.txt')).toBe('a.txt')
        expect(folderChangedKey({ kind: 'grant', entry: entry('A') }, 'a.txt')).not.toBe(folderChangedKey({ kind: 'grant', entry: entry('B') }, 'a.txt'))
    })

    test('(NR) each tool needs exactly its rights, and a name outside the folder tools is never allowed', () => {
        const allows = (name: string, rights: FolderRight[]) => folderToolRightsAllow(name, rights)

        expect(allows('folder_list', ['discover'])).toBe(true)
        expect(allows('folder_list', ['read'])).toBe(false)
        expect(allows('folder_read', ['read'])).toBe(true)
        expect(allows('folder_read', ['discover'])).toBe(false)
        expect(allows('folder_search', ['discover', 'read'])).toBe(true)
        expect(allows('folder_search', ['discover'])).toBe(false)
        expect(allows('folder_search', ['read'])).toBe(false)
        expect(allows('folder_write', ['read', 'create'])).toBe(true)
        expect(allows('folder_write', ['read', 'modify'])).toBe(true)
        expect(allows('folder_write', ['create', 'modify'])).toBe(false)
        expect(allows('folder_write', ['read'])).toBe(false)
        expect(allows('folder_edit', ['read', 'modify'])).toBe(true)
        expect(allows('folder_edit', ['read', 'create'])).toBe(false)
        expect(allows('folder_move', ['read', 'move'])).toBe(true)
        expect(allows('folder_move', ['move'])).toBe(false)
        expect(allows('folder_delete', ['read', 'delete'])).toBe(true)
        expect(allows('folder_delete', ['read', 'move'])).toBe(false)
        for (const name of ['nothing', '__proto__', 'constructor', '']) {
            expect(allows(name, ['discover', 'read', 'create', 'modify', 'move', 'delete']), name).toBe(false)
        }
    })

    test('(NR) each write op maps to its right', () => {
        expect(['create', 'replace', 'move', 'delete'].map((op) => folderWriteRightOf(op as 'create'))).toEqual(['create', 'modify', 'move', 'delete'])
    })
})

describe('the grant undo rule', () => {
    test('(NR) a Once change is never journaled; any other follows the journal mode', () => {
        expect(folderGrantUndoMode('once', 'keep')).toBe('off')
        expect(folderGrantUndoMode('once', 'no-copy')).toBe('off')
        expect(folderGrantUndoMode('session', 'keep')).toBe('keep')
        expect(folderGrantUndoMode('remembered', 'no-copy')).toBe('no-copy')
    })
})

describe('the root check of a grant folder', () => {
    async function checkWith(code: string) {
        const fw = installFolderWire('windows')
        try {
            fw.reply = () => new RejectWith(code)
            const answer = await folderTargetCheck({ kind: 'grant', entry: entry('docs') })
            expect(fw.callsOf('folder_check_root')).toHaveLength(1)
            return answer
        } finally {
            fw.uninstall()
        }
    }

    test.each(['io', 'root-revoked'])('(NR) %s reads as a folder that cannot be opened', async (code) => {
        expect(await checkWith(code)).toBe('folder-unopened')
    })

    test.each([
        ['root-missing', 'folder-missing'],
        ['identity-changed', 'folder-missing'],
        ['grant-expired', 'grant-ended'],
        ['bad-handle', 'grant-ended'],
        ['not-consented', 'no-folder'],
        ['sync-folder', 'sync-folder'],
    ])('(CG) %s answers %s', async (code, expected) => {
        expect(await checkWith(code)).toBe(expected)
    })

    test('(NR) a check that throws reads as a folder that cannot be opened, for a grant and for a workspace folder', async () => {
        const backend = await import('../folderBackend')
        const broken = vi.spyOn(backend, 'createFolderBackend').mockImplementation(() => { throw new Error('no backend') })
        try {
            expect(await folderTargetCheck({ kind: 'grant', entry: entry('docs') })).toBe('folder-unopened')
            expect(await folderTargetCheck({ kind: 'root', folder: { workspaceId: 'ws1', canon: 'C:\\work' } })).toBe('folder-unopened')
            expect(broken).toHaveBeenCalledTimes(2)
        } finally {
            broken.mockRestore()
        }
    })
})

describe('FOLDER_GRANT_TOOLS', () => {
    test('(NR) the names are the root tools names, each requires the alias first, and none mentions Undo', () => {
        expect(FOLDER_GRANT_TOOLS.map((tool) => tool.name)).toEqual([...FOLDER_READ_TOOLS, ...FOLDER_WRITE_TOOLS].map((tool) => tool.name))
        for (const tool of FOLDER_GRANT_TOOLS) {
            expect(tool.inputSchema.required[0], tool.name).toBe(FOLDER_GRANT_ARG)
            expect(Object.keys(tool.inputSchema.properties)[0], tool.name).toBe(FOLDER_GRANT_ARG)
            expect(tool.description, tool.name).not.toContain('Undo')
            expect(tool.description, tool.name).not.toContain('real folder on this computer')
        }
    })
})
