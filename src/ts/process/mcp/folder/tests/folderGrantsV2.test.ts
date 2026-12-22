// @vitest-environment happy-dom
/**
 * The page side of grants file v2 (#2672): the list view that carries `name`, `auto` and `always`, the alias rule
 * (MC-15010), the `name` argument of create and the three "always" wrappers. The reply shapes are the ones the native
 * serializer produces; the Rust test `folder_grant_c7_list_view_carries_name_auto_always` pins the same shape.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../../storage/pageStorageMode'
import type { WireOs } from '../../../../storage/tests/tauriWireFake'
import {
    clearFolderGrantAlways, clearFolderGrantsDeleteAlways, createFolderGrant, grantAlias, grantRunEntries, listFolderGrants, resetFolderGrantsForTests,
    sealFolderGrants, setFolderGrantAlways,
} from '../folderGrants'
import { installFolderWire, type FolderWire } from './folderWire'

const h = vi.hoisted(() => ({ db: { db: {} as Record<string, unknown> } }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => null }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: h.db, selIdState: { selId: 0 } }))

const A1 = { kind: 'assistant', id: 'a1' } as const
const EPOCH = '0123456789abcdef0123456789abcdef'

/** One entry exactly as `folder_grants_list` answers it for a Session grant that was never named. */
const nativeEntry = () => ({
    id: 'e'.repeat(32),
    subject: { kind: 'assistant', id: 'a1' },
    label: 'proj',
    canon: 'C:\\work\\proj',
    rights: ['discover', 'read', 'create'],
    duration: 'session',
    state: 'ok',
    at: 1700000000000,
    name: null,
    auto: null,
    always: { changes: false, delete: null },
})

let fw: FolderWire
let replies: Record<string, unknown>

function install(os: WireOs = 'windows'): void {
    fw?.uninstall()
    fw = installFolderWire(os)
    fw.reply = (cmd) => replies[cmd] ?? (cmd === 'folder_grants_list' ? { grants: [], store: 'loaded' } : {})
}

beforeEach(() => {
    replies = {}
    resetFolderGrantsForTests()
    resetPageStorageModeForTests()
    h.db.db = { utilityAssistants: [{ v: 1, id: 'a1', presetId: 'p1' }] }
    install('windows')
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    fw.uninstall()
    vi.restoreAllMocks()
})

async function listWith(entry: unknown) {
    replies.folder_grants_list = { grants: [entry], store: 'loaded' }
    return await listFolderGrants()
}

describe('the list view (C-T7)', () => {
    test('a native-shaped entry parses with name, auto and always', async () => {
        const listed = await listWith({ ...nativeEntry(), name: 'Notes', auto: { create: 5 }, always: { changes: true, delete: EPOCH } })
        expect(listed.ok).toBe(true)
        if (listed.ok) {
            expect(listed.grants[0]).toMatchObject({ name: 'Notes', auto: { create: 5 }, always: { changes: true, delete: EPOCH } })
        }
        const plain = await listWith(nativeEntry())
        expect(plain.ok && plain.grants[0].always).toEqual({ changes: false, delete: null })
    })

    test.each([
        ['name is a number', { name: 5 }],
        ['name is missing', { name: undefined }],
        ['auto is missing', { auto: undefined }],
        ['auto.create is a string', { auto: { create: 'x' } }],
        ['always is missing', { always: undefined }],
        ['always is null', { always: null }],
        ['always.changes is not a boolean', { always: { changes: 'yes', delete: null } }],
        ['always.delete is missing', { always: { changes: true } }],
        ['always.delete is a number', { always: { changes: true, delete: 3 } }],
    ])('%s: the whole list fails', async (_name, over) => {
        expect(await listWith({ ...nativeEntry(), ...over })).toEqual({ ok: false, code: 'io' })
    })

    test('grantAlias prefers the edited name and otherwise gives the full label', () => {
        expect(grantAlias({ name: 'Notes', label: 'proj' })).toBe('Notes')
        const long = 'x'.repeat(200)
        expect(grantAlias({ name: null, label: long })).toBe(long)
    })

    test('grantRunEntries addresses a grant by its edited name, else its label, and numbers a repeated name', async () => {
        const rows = [
            { ...nativeEntry(), id: 'a'.repeat(32), label: 'proj', name: 'Notes' },
            { ...nativeEntry(), id: 'b'.repeat(32), label: 'other', name: null },
            { ...nativeEntry(), id: 'c'.repeat(32), label: 'third', name: 'Notes' },
        ]
        replies.folder_grants_list = { grants: rows, store: 'loaded' }
        const listed = await listFolderGrants()
        if (!listed.ok) {
            throw new Error('list failed')
        }
        const handles = listed.grants.map((view) => ({ grant: view.id, handle: `h${view.id.slice(1)}`, rights: view.rights, auto: null }))
        const entries = await grantRunEntries(A1, handles, listed.grants)
        expect(entries.map((entry) => entry.alias)).toEqual(['Notes', 'other', 'Notes (2)'])
    })
})

describe('create carries the edited name only', () => {
    const base = { claim: 'c'.repeat(32), subject: A1, rights: ['read'], duration: 'session' } as const

    test('name is sent only when defined', async () => {
        replies.folder_grant_create = { grant: nativeEntry(), kept: true }
        expect((await createFolderGrant({ ...base })).ok).toBe(true)
        expect((await createFolderGrant({ ...base, name: 'Notes' })).ok).toBe(true)
        const sent = fw.callsOf('folder_grant_create').map((call) => call.args as Record<string, unknown>)
        expect('name' in sent[0]).toBe(false)
        expect(sent[1].name).toBe('Notes')
    })
})

describe('the "always" wrappers (C-T10)', () => {
    test('set goes through the gate: reset first, then the command with its arguments', async () => {
        replies.folder_grant_always_set = { kept: true }
        expect(await setFolderGrantAlways(A1, 'h'.repeat(32), 'delete', EPOCH)).toEqual({ ok: true, kept: true })
        expect(await setFolderGrantAlways(A1, 'h'.repeat(32), 'changes')).toEqual({ ok: true, kept: true })
        expect(fw.names()).toEqual(['folder_page_reset', 'folder_grant_always_set', 'folder_grant_always_set'])
        const sent = fw.callsOf('folder_grant_always_set').map((call) => call.args as Record<string, unknown>)
        expect(sent[0]).toEqual({ handle: 'h'.repeat(32), slot: 'delete', epoch: EPOCH })
        expect(sent[1]).toEqual({ handle: 'h'.repeat(32), slot: 'changes' })
    })

    test('set is refused while the grants are sealed, and a malformed reply is io', async () => {
        const release = sealFolderGrants()
        expect(await setFolderGrantAlways(A1, 'h'.repeat(32), 'changes')).toEqual({ ok: false, code: 'grant-expired' })
        expect(fw.calls).toEqual([])
        release()
        replies.folder_grant_always_set = { kept: 'yes' }
        expect(await setFolderGrantAlways(A1, 'h'.repeat(32), 'changes')).toEqual({ ok: false, code: 'io' })
    })

    test('the clears are never gated: no page reset, even while sealed', async () => {
        const release = sealFolderGrants()
        replies.folder_grant_always_clear = { kept: true }
        replies.folder_grants_clear_delete_always = { kept: false }
        expect(await clearFolderGrantAlways('g'.repeat(32))).toEqual({ ok: true, kept: true })
        expect(await clearFolderGrantAlways('g'.repeat(32), 'delete')).toEqual({ ok: true, kept: true })
        expect(await clearFolderGrantsDeleteAlways()).toEqual({ ok: true, kept: false })
        release()
        expect(fw.names()).toEqual(['folder_grant_always_clear', 'folder_grant_always_clear', 'folder_grants_clear_delete_always'])
        const sent = fw.callsOf('folder_grant_always_clear').map((call) => call.args as Record<string, unknown>)
        expect('slot' in sent[0]).toBe(false)
        expect(sent[1].slot).toBe('delete')
    })

    test.each([
        ['android', 'store2', { kind: 'store2' }],
        ['windows', 'unset', { kind: 'unset' }],
        ['windows', 'read-only', { kind: 'read-only', reason: 'too-new', source: 'main' }],
    ] as const)('nothing is sent on %s with %s storage', async (os, _label, mode) => {
        install(os)
        setPageStorageMode(mode as Parameters<typeof setPageStorageMode>[0])
        const unsupported = { ok: false, code: 'folder-unsupported' }
        expect(await setFolderGrantAlways(A1, 'h'.repeat(32), 'changes')).toEqual(unsupported)
        expect(await clearFolderGrantAlways('g'.repeat(32))).toEqual(unsupported)
        expect(await clearFolderGrantsDeleteAlways()).toEqual(unsupported)
        expect(fw.calls).toEqual([])
    })
})
