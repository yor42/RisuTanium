// @vitest-environment happy-dom
/**
 * Who runs the journal's launch work (Node workspace W2a): a desktop page, or a Node page whose server offers workspaces; a
 * runner page and a page with no workspace service do none. Real journal over the memory store; the page checks are the
 * boot's own injected predicates, and the default Node check is the real one over a stub caps source.
 * (RR) = regression reproducer; (CG) = compatibility guard.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { StoreVersionConflictError } from 'src/ts/storage/store/errors'
import { folderJournalAtBoot, folderRootKey, journaledWrite, settleFolderJournalForTests } from '../folderUndo'
import { FOLDER_UNDO_BLOB_PREFIX, newEntryId } from '../folderUndoPlan'
import { createRig, entryOf, putIndex, readIndexOf, sha, type Rig } from './folderUndoRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

const enc = (text: string) => new TextEncoder().encode(text)
let rig: Rig
let orphan = ''

beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h)
    await rig.bind()
    orphan = `${FOLDER_UNDO_BLOB_PREFIX}${newEntryId(Date.now() - 2 * 3_600_000, 'c'.repeat(16))}`
    rig.store.files.set(orphan, enc('stray'))
})

afterEach(() => {
    rig.dispose()
    resetPageStorageModeForTests()
    delete (globalThis as { __NODE__?: boolean }).__NODE__
    vi.restoreAllMocks()
})

const swept = async () => {
    await settleFolderJournalForTests()
    return !rig.store.files.has(orphan)
}

describe('W2-T24 the boot gate', () => {
    test('(RR) a Node page whose server offers workspaces sweeps the journal', async () => {
        await folderJournalAtBoot({ desktop: () => false, node: async () => true, runnerPage: () => false })
        expect(await swept()).toBe(true)
    })

    test('(CG) a page that is neither desktop nor a workspace Node page does no boot work', async () => {
        await folderJournalAtBoot({ desktop: () => false, node: async () => false, runnerPage: () => false })
        expect(await swept()).toBe(false)
    })

    test('(CG) a runner page does no boot work, whatever else holds', async () => {
        await folderJournalAtBoot({ desktop: () => true, node: async () => true, runnerPage: () => true })
        expect(await swept()).toBe(false)
    })

    test('(CG) a desktop page sweeps and never asks the Node check', async () => {
        const node = vi.fn(async () => false)
        await folderJournalAtBoot({ desktop: () => true, node, runnerPage: () => false })
        expect(await swept()).toBe(true)
        expect(node).not.toHaveBeenCalled()
    })

    test('(RR) the default Node check does no boot work when the caps read fails', async () => {
        const { setNodeCapsSourceForTests } = await import('src/ts/storage/nodeStorage')
        const { setNodeFolderSourceForTests } = await import('../folderBackendNode')
        ;(globalThis as { __NODE__?: boolean }).__NODE__ = true
        delete (window as unknown as Record<string, unknown>).__TAURI_OS_PLUGIN_INTERNALS__
        const failing = vi.fn(async () => { throw new Error('offline') })
        setNodeCapsSourceForTests({ url: 'http://127.0.0.1:1/api/caps', fetch: failing as unknown as typeof fetch, authHeader: async () => '' })
        setNodeFolderSourceForTests({ origin: 'http://127.0.0.1:1', fetch: failing as unknown as typeof fetch, authHeader: async () => '' })
        try {
            await folderJournalAtBoot({ desktop: () => false, runnerPage: () => false })
            expect(await swept()).toBe(false)
        }
        finally {
            setNodeCapsSourceForTests()
            setNodeFolderSourceForTests()
        }
    })

    test('(RR) the default Node check sweeps when the caps read says workspaces are on', async () => {
        const { setNodeCapsSourceForTests } = await import('src/ts/storage/nodeStorage')
        ;(globalThis as { __NODE__?: boolean }).__NODE__ = true
        delete (window as unknown as Record<string, unknown>).__TAURI_OS_PLUGIN_INTERNALS__
        const caps = vi.fn(async () => new Response(JSON.stringify({ workspace: 1, now: Date.now() }), { status: 200 }))
        setNodeCapsSourceForTests({ url: 'http://127.0.0.1:1/api/caps', fetch: caps as unknown as typeof fetch, authHeader: async () => '' })
        try {
            await folderJournalAtBoot({ desktop: () => false, runnerPage: () => false })
            expect(caps).toHaveBeenCalled()
            expect(await swept()).toBe(true)
        }
        finally {
            setNodeCapsSourceForTests()
        }
    })
})

describe('W2-T9 a desktop journal keeps its own rules', () => {
    test('(CG) a pending entry only seconds old is resolved at boot: the grace is a shared-journal rule', async () => {
        rig.fake.file('a.md', 'old')
        putIndex(rig.store, [entryOf({ op: 'replace', rel: 'a.md', state: 'pending', at: Date.now(), rootKey: await folderRootKey(rig.canon), preHash: sha('old'), postHash: sha('new') })])
        await folderJournalAtBoot({ desktop: () => true, runnerPage: () => false })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries).toEqual([])
    })

    test('(CG) index writes are unconditional even when the store hands out versions and refuses a conditional write', async () => {
        rig.fake.file('a.md', 'old')
        const read = rig.store.read.bind(rig.store)
        rig.store.read = async (key) => ({ ...(await read(key)), version: 7 })
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            if (typeof condition === 'object') {
                throw new StoreVersionConflictError(key, 8)
            }
            return await write(key, bytes, condition)
        }
        const result = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal,
            op: { op: 'replace', rel: 'a.md', bytes: enc('new'), preHash: sha('old'), preImage: enc('old') },
        })
        expect(result).toMatchObject({ ok: true })
        expect(readIndexOf(rig.store).entries.map((entry) => entry.rel)).toEqual(['a.md'])
    })
})

describe('the caps of a desktop journal', () => {
    test('(CG) boot counts the entries of all workspaces together', async () => {
        const now = Date.now()
        const entries = Array.from({ length: 51 }, (_, n) => entryOf({ op: 'create', rel: `f${n}.md`, ws: n < 25 ? 'ws1' : 'ws2', at: now }))
        putIndex(rig.store, entries)
        await folderJournalAtBoot({ desktop: () => true, runnerPage: () => false })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.map((entry) => entry.id)).toEqual(entries.slice(1).map((entry) => entry.id))
    })

    test('(CG) a desktop journal keeps the fixed limits and never reads a server\'s', async () => {
        const { setNodeCapsSourceForTests } = await import('src/ts/storage/nodeStorage')
        const caps = vi.fn(async () => new Response(JSON.stringify({ workspace: 1, workspaceUndo: { changes: 200, bytes: 104857600, days: 365 } }), { status: 200 }))
        setNodeCapsSourceForTests({ url: 'http://127.0.0.1:1/api/caps', fetch: caps as unknown as typeof fetch, authHeader: async () => '' })
        try {
            const now = Date.now()
            const old = entryOf({ op: 'create', rel: 'old.md', at: now - 31 * 24 * 3_600_000 })
            const fresh = Array.from({ length: 51 }, (_, n) => entryOf({ op: 'create', rel: `f${n}.md`, at: now }))
            putIndex(rig.store, [old, ...fresh])
            await folderJournalAtBoot({ desktop: () => true, runnerPage: () => false })
            await settleFolderJournalForTests()
            expect(readIndexOf(rig.store).entries.map((entry) => entry.id)).toEqual(fresh.slice(1).map((entry) => entry.id))
            expect(caps).not.toHaveBeenCalled()
        }
        finally {
            setNodeCapsSourceForTests()
        }
    })
})
