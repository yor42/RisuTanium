// @vitest-environment happy-dom
/**
 * The places the undo journal is hooked into (#1269, T6-3b): the audit vocabulary, the workspace delete, the launch work's
 * default gate and its never-rejects rule. Real consent, backend and journal over the memory store and the write fake.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { buildAuditEntry, mergeAuditEntries } from '../../toolAudit'
import { executeFolderUndo, folderJournalAtBoot, journaledWrite, precheckFolderUndo, settleFolderJournalForTests } from '../folderUndo'
import { FOLDER_UNDO_BLOB_PREFIX } from '../folderUndoPlan'
import { createRig, entryOf, putIndex, readIndexOf, sha, type Rig } from './folderUndoRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: { utilityWorkspaces: [{ id: 'ws1', name: 'One', createdAt: 1, files: [] }] } as unknown as Database },
    selIdState: { selId: 0 },
    selectedCharID: writable(-1),
}))
vi.mock('../../toolGrants', () => ({ removeWorkspaceToolGrants: async () => undefined }))

const enc = (text: string) => new TextEncoder().encode(text)
let rig: Rig | null = null

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    rig?.dispose()
    rig = null
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('the audit vocabulary (J6)', () => {
    test('an undone path is recorded with a relative target and no size', () => {
        const entry = buildAuditEntry({
            dec: 'undone', src: 'undo', url: 'internal:folder', tool: 'folder_write', cap: 'folder-write',
            args: { path: 'notes/a.md' }, ws: 'ws1', conv: 'c1', mode: 'utility',
        }, null)
        expect(entry).toMatchObject({ dec: 'undone', src: 'undo', tgt: 'notes/a.md', n: null, ws: 'ws1', conv: 'c1', mode: 'utility' })
    })

    test('a stored element with a decision this build does not know is kept by the merge', () => {
        const stranger = { t: Date.now(), seq: 1, launch: 'x', dec: 'something-newer' }
        expect(mergeAuditEntries([stranger], [], Date.now())).toEqual([stranger])
    })
})

describe('the workspace delete (J18b)', () => {
    test('deleting a workspace on a desktop store2 page removes its journal entries and copies', async () => {
        rig = createRig(h)
        await rig.bind()
        rig.fake.file('a.md', 'old')
        await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal,
            op: { op: 'replace', rel: 'a.md', bytes: enc('new'), preHash: sha('old'), preImage: enc('old') },
        })
        expect(readIndexOf(rig.store).entries).toHaveLength(1)
        const { deleteWorkspaceSettled } = await import('../../../utility/workspace/workspaceModel.svelte')
        expect(await deleteWorkspaceSettled('ws1')).toBe(true)
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect([...rig.store.files.keys()].filter((key) => key.startsWith(FOLDER_UNDO_BLOB_PREFIX))).toEqual([])
    })
})

describe('the launch work gate (B1u)', () => {
    test('the default gate on a desktop wire runs the pass: a 31-day-old entry is trimmed with its copy', async () => {
        rig = createRig(h)
        const old = entryOf({ op: 'replace', rel: 'a.md', at: Date.now() - 31 * 24 * 3_600_000, preKey: `${FOLDER_UNDO_BLOB_PREFIX}old` })
        rig.store.files.set(old.preKey as string, enc('old'))
        putIndex(rig.store, [old])
        await folderJournalAtBoot()
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect(rig.store.files.has(old.preKey as string)).toBe(false)
    })

    test('T-S2a4 the default gate covers the android transport: an android wire runs the pass and trims a 31-day-old entry with its copy', async () => {
        rig = createRig(h, { os: 'android' })
        const old = entryOf({ op: 'replace', rel: 'a.md', at: Date.now() - 31 * 24 * 3_600_000, preKey: `${FOLDER_UNDO_BLOB_PREFIX}old` })
        rig.store.files.set(old.preKey as string, enc('old'))
        putIndex(rig.store, [old])
        await folderJournalAtBoot()
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect(rig.store.files.has(old.preKey as string)).toBe(false)
    })

    test('a transport that is neither desktop nor android makes zero store calls', async () => {
        rig = createRig(h)
        const { store } = rig
        putIndex(store, [entryOf({ op: 'create', rel: 'a.md', state: 'pending' })])
        const calls = store.log.length
        const reads = vi.spyOn(store, 'read')
        const lists = vi.spyOn(store, 'list')
        // Without the wire there is no operating-system plugin, so the transport is neither desktop nor android.
        rig.dispose()
        rig = null
        await folderJournalAtBoot()
        expect(reads).not.toHaveBeenCalled()
        expect(lists).not.toHaveBeenCalled()
        expect(store.log.length).toBe(calls)
    })

    test('a page that is not store2 makes zero store calls', async () => {
        rig = createRig(h)
        resetPageStorageModeForTests()
        const reads = vi.spyOn(rig.store, 'read')
        await folderJournalAtBoot({ desktop: () => true })
        expect(reads).not.toHaveBeenCalled()
    })
})

describe('the launch work never rejects (B1v)', () => {
    test('a store whose read throws', async () => {
        rig = createRig(h)
        rig.store.read = async () => { throw new Error('boom') }
        await expect(folderJournalAtBoot({ desktop: () => true })).resolves.toBeUndefined()
    })

    test('a store that cannot be reached', async () => {
        rig = createRig(h)
        h.store = null
        await expect(folderJournalAtBoot({ desktop: () => true })).resolves.toBeUndefined()
    })

    test('T-S2d a resolution whose hash answers root-revoked aborts and leaves the entry pending', async () => {
        rig = createRig(h)
        await rig.bind()
        rig.fake.file('a.md', 'x')
        const { folderRootKey } = await import('../folderUndo')
        const pending = entryOf({ op: 'create', rel: 'a.md', state: 'pending', at: Date.now(), rootKey: await folderRootKey(rig.canon) })
        putIndex(rig.store, [pending])
        rig.failNext('folder_hash', 'root-revoked')
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.map((entry) => [entry.id, entry.state])).toEqual([[pending.id, 'pending']])
    })

    test('a resolution whose hash rejects with a non-code value', async () => {
        rig = createRig(h)
        await rig.bind()
        rig.fake.file('a.md', 'x')
        const { folderRootKey } = await import('../folderUndo')
        putIndex(rig.store, [entryOf({ op: 'create', rel: 'a.md', state: 'pending', rootKey: await folderRootKey(rig.canon) })])
        rig.failNext('folder_hash', new Error('weird'))
        await expect(folderJournalAtBoot({ desktop: () => true })).resolves.toBeUndefined()
    })
})

describe('a held undo dialog across a workspace delete (J18c)', () => {
    test('the ticket is refused as not-consented after the delete, with no mutation and an empty journal', async () => {
        rig = createRig(h)
        await rig.bind()
        rig.fake.file('a.md', 'old')
        const written = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal,
            op: { op: 'replace', rel: 'a.md', bytes: enc('new'), preHash: sha('old'), preImage: enc('old') },
        })
        if (!written.ok || written.entryId === null) {
            throw new Error('the setup write failed')
        }
        rig.fake.file('a.md', 'external')
        const pre = await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id: written.entryId })
        if (pre.kind !== 'choose') {
            throw new Error(`expected choose, got ${pre.kind}`)
        }
        const { DBState } = await import('src/ts/stores.svelte')
        DBState.db.utilityWorkspaces = [{ id: 'ws1', name: 'One', createdAt: 1, files: [] }] as unknown as Database['utilityWorkspaces']
        const { deleteWorkspaceSettled } = await import('../../../utility/workspace/workspaceModel.svelte')
        expect(await deleteWorkspaceSettled('ws1')).toBe(true)
        const mutations = rig.sent.filter((call) => call.cmd === 'folder_write').length
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'not-consented' })
        expect(rig.sent.filter((call) => call.cmd === 'folder_write').length).toBe(mutations)
        expect(rig.fake.dump().files['a.md'].text).toBe('external')
        expect(readIndexOf(rig.store).entries).toEqual([])
    })
})
