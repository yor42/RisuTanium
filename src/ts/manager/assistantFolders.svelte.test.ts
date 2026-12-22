/**
 * B-T7 (G): the app-wide folder grants snapshot. Every case has pre-fix base "none"; the evidence is the mutant kill named
 * beside it. Killed here: MB12 (no generation check), MB12b (a superseded caller settles on its own reply), MB5/MB16 (the
 * `holds` answer counts Once rows, or answers off desktop). The pure form helpers are covered at the end (MB9, MB10).
 *
 * REAL: the snapshot module, `grantAlias`, the form helpers and the en.ts copy. MOCKED: `grantsAvailable` and the list call
 * (deferred replies, in the exact `FolderGrantView` shape `parseList` emits), and `DBState`.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { FolderGrantView, FolderGrantsStore } from 'src/ts/process/mcp/folder/folderGrants'

type ListReply = { ok: true, grants: FolderGrantView[], store: FolderGrantsStore } | { ok: false, code: 'io' | 'folder-unsupported' }

const h = vi.hoisted(() => ({
    available: true,
    list: vi.fn(),
}))

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/process/mcp/folder/folderGrants', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderGrants')>()),
    grantsAvailable: () => h.available,
    listFolderGrants: () => h.list(),
}))

import {
    assistantFolderGrants, assistantHoldsFolderAccess, folderGrantsSnapshot, grantFormRequest, grantRefusalText, initialFormRights, refreshFolderGrants,
    resetFolderGrantsCacheForTests, withRequiredRead, type GrantForm,
} from './assistantFolders.svelte'
import { language } from 'src/lang'

function grant(id: string, assistant: string, over: Partial<FolderGrantView> = {}): FolderGrantView {
    return {
        id,
        subject: { kind: 'assistant', id: assistant },
        label: `label-${id}`,
        canon: `C:\\canon\\${id}`,
        rights: ['discover', 'read'],
        duration: 'session',
        state: 'ok',
        at: 1,
        name: null,
        auto: null,
        always: { changes: false, delete: null },
        ...over,
    }
}

const ok = (grants: FolderGrantView[], store: FolderGrantsStore = 'loaded'): ListReply => ({ ok: true, grants, store })

function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((done) => { resolve = done })
    return { promise, resolve }
}

const flush = async () => {
    for (let round = 0; round < 8; round++) {
        await Promise.resolve()
    }
}

beforeEach(() => {
    h.available = true
    h.list.mockReset()
    resetFolderGrantsCacheForTests()
})

describe('B-T7: the grants snapshot', () => {
    test('refresh_last_issued_wins: the late reply of an older call is not applied', async () => {
        const first = deferred<ListReply>()
        const second = deferred<ListReply>()
        h.list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

        const one = refreshFolderGrants()
        const two = refreshFolderGrants()
        second.resolve(ok([grant('g2', 'A')]))
        await two
        first.resolve(ok([grant('g1', 'A')]))
        await one

        expect(assistantFolderGrants('A')?.map((row) => row.id)).toEqual(['g2'])
    })

    test('superseded_caller_settles_on_newest: the older promise waits for the newer call and ends on its reply', async () => {
        const first = deferred<ListReply>()
        const second = deferred<ListReply>()
        h.list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

        const one = refreshFolderGrants()
        const two = refreshFolderGrants()
        let oneSettled = false
        void one.then(() => { oneSettled = true })
        first.resolve(ok([grant('g1', 'A')]))
        await flush()

        expect(oneSettled).toBe(false)
        second.resolve(ok([grant('g2', 'A')]))
        await one
        await two
        expect(assistantFolderGrants('A')?.map((row) => row.id)).toEqual(['g2'])
    })

    test('snapshot_kept_while_pending: a ready snapshot stays ready, with its rows, during a refresh', async () => {
        h.list.mockResolvedValueOnce(ok([grant('g1', 'A')]))
        await refreshFolderGrants()
        const pending = deferred<ListReply>()
        h.list.mockReturnValueOnce(pending.promise)

        const again = refreshFolderGrants()
        await flush()

        expect(folderGrantsSnapshot().kind).toBe('ready')
        expect(assistantFolderGrants('A')?.map((row) => row.id)).toEqual(['g1'])
        pending.resolve(ok([]))
        await again
        expect(assistantFolderGrants('A')).toEqual([])
    })

    test('a failed list and an unsupported page are told apart', async () => {
        h.list.mockResolvedValueOnce({ ok: false, code: 'io' })
        await refreshFolderGrants()
        expect(folderGrantsSnapshot()).toEqual({ kind: 'failed', code: 'io' })
        expect(assistantFolderGrants('A')).toBeNull()

        h.list.mockResolvedValueOnce({ ok: false, code: 'folder-unsupported' })
        await refreshFolderGrants()
        expect(folderGrantsSnapshot()).toEqual({ kind: 'unavailable' })
    })

    test('holds_counts_non_once_only: yes for a Session or Remembered row of the assistant, no for Once or another assistant, unknown before and after a failure', async () => {
        expect(assistantHoldsFolderAccess('A')).toBe('unknown')

        h.list.mockResolvedValueOnce(ok([grant('g1', 'A', { duration: 'once' }), grant('g2', 'B')]))
        await refreshFolderGrants()
        expect(assistantHoldsFolderAccess('A')).toBe('no')
        expect(assistantHoldsFolderAccess('B')).toBe('yes')

        h.list.mockResolvedValueOnce(ok([grant('g1', 'A', { duration: 'remembered' })]))
        await refreshFolderGrants()
        expect(assistantHoldsFolderAccess('A')).toBe('yes')

        h.list.mockResolvedValueOnce({ ok: false, code: 'io' })
        await refreshFolderGrants()
        expect(assistantHoldsFolderAccess('A')).toBe('unknown')
    })

    test('holds answers no whenever the page cannot use grants, even over a ready snapshot', async () => {
        h.list.mockResolvedValueOnce(ok([grant('g1', 'A')]))
        await refreshFolderGrants()
        expect(assistantHoldsFolderAccess('A')).toBe('yes')

        h.available = false

        expect(assistantHoldsFolderAccess('A')).toBe('no')
        await refreshFolderGrants()
        expect(folderGrantsSnapshot()).toEqual({ kind: 'unavailable' })
        expect(assistantHoldsFolderAccess('A')).toBe('no')
    })
})

describe('the form helpers', () => {
    const SUBJECT = { kind: 'assistant', id: 'A' } as const
    const pick = { claim: 'claim-1', canon: 'C:\\canon\\x', label: 'Docs' }
    const form = (over: Partial<GrantForm> = {}): GrantForm => ({ subject: SUBJECT, replaces: null, name: 'Docs', rights: ['discover', 'read'], duration: 'session', ...over })

    test('an unedited or empty name sends no name key; an edited one is trimmed and sent', () => {
        for (const name of ['Docs', '', '   ']) {
            const request = grantFormRequest(form({ name }), pick, [])
            expect(request.ok).toBe(true)
            if (request.ok) expect('name' in request.input).toBe(false)
        }
        const edited = grantFormRequest(form({ name: '  Notes ' }), pick, [])
        expect(edited.ok && edited.input.name).toBe('Notes')
    })

    test('the name limit counts UTF-8 bytes, not characters, and a control character is refused', () => {
        const longHangul = '\uAC00'.repeat(43)
        expect(grantFormRequest(form({ name: longHangul }), pick, [])).toEqual({ ok: false, refusal: 'name-too-long' })
        expect(grantFormRequest(form({ name: '\uAC00'.repeat(42) }), pick, []).ok).toBe(true)
        expect(grantFormRequest(form({ name: 'a\u0007b' }), pick, [])).toEqual({ ok: false, refusal: 'name-control' })
    })

    test('a duplicate alias is refused ignoring case across every duration, and the replaced row is excluded', () => {
        const rows = [grant('g1', 'A', { name: 'Notes', duration: 'remembered', canon: 'C:\\canon\\other' }), grant('g2', 'A', { label: 'Docs', canon: pick.canon })]
        expect(grantFormRequest(form({ name: 'notes' }), pick, rows)).toEqual({ ok: false, refusal: 'name-duplicate' })
        expect(grantFormRequest(form({ name: 'Docs' }), pick, [grant('g3', 'A', { label: 'x', name: 'docs' })])).toEqual({ ok: false, refusal: 'name-duplicate' })
        expect(grantFormRequest(form({ name: 'Docs', replaces: rows[1] }), pick, rows).ok).toBe(true)
    })

    test('rights are sent in the native order and a write right keeps Read', () => {
        expect(withRequiredRead(['delete', 'discover'])).toEqual(['discover', 'read', 'delete'])
        const request = grantFormRequest(form({ rights: ['modify', 'discover'] }), pick, [])
        expect(request.ok && request.input.rights).toEqual(['discover', 'read', 'modify'])
        expect(initialFormRights(null)).toEqual(['discover', 'read'])
    })

    test('every refusal code has its own text; pick-class codes read as the workspace manager text', () => {
        const folders = language.utility.manager.folders
        expect(grantRefusalText('io')).toBe(folders.refusedIo)
        expect(grantRefusalText('invalid')).toBe(folders.refusedInvalid)
        expect(grantRefusalText('folder-unsupported')).toBe(folders.refusedUnsupported)
        expect(grantRefusalText('claim-gone')).toBe(folders.claimGone)
        expect(grantRefusalText('not-saved')).toBe(folders.notSaved)
        expect(grantRefusalText('overlap')).toBe(folders.overlap)
        expect(grantRefusalText('grant-expired')).toBe(language.utility.workspaces.folderBindRestoring)
        expect(grantRefusalText('drive-root')).toBe(language.utility.workspaces.folderRefusedDriveRoot)
        expect(grantRefusalText('other-share')).toBe(language.utility.workspaces.folderRefusedOtherShareUnnamed)
        expect(grantRefusalText('bad-handle')).toBe(folders.refusedGeneric)
    })
})
