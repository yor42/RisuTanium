/**
 * The restore's grant history clear (`folderGrantHistory.ts`) over an in-memory byte store: the journal half and the audit half
 * are both always attempted, an unreadable or newer file fails its half and keeps its bytes (MC-350, MC-13513), `removed` is read
 * from what the files hold, and workspace journal entries and ordinary audit entries stay.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { decodeIndex, encodeIndex, FOLDER_UNDO_INDEX_KEY, type FolderUndoEntry } from 'src/ts/process/mcp/folder/folderUndoPlan'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))

const AUDIT_KEY = 'consent/tool-audit.json'
const HASH = 'b'.repeat(64)
const encode = (text: string) => new TextEncoder().encode(text)
let store: MemoryByteStore

type Page = {
    history: typeof import('src/ts/process/mcp/folder/folderGrantHistory')
    audit: typeof import('src/ts/process/mcp/toolAudit')
}

/** A fresh page over the same store: the journal and the audit modules are loaded again, so each state is read again. */
async function load(): Promise<Page> {
    vi.resetModules()
    const page: Page = {
        history: await import('src/ts/process/mcp/folder/folderGrantHistory'),
        audit: await import('src/ts/process/mcp/toolAudit'),
    }
    page.audit.resetToolAuditForTests()
    return page
}

function entry(id: string, over: Partial<FolderUndoEntry> & ({ ws: string } | { owner: NonNullable<Extract<FolderUndoEntry, { owner: object }>['owner']> })): FolderUndoEntry {
    return {
        id, at: 1_700_000_000_000, state: 'done', run: 'r1', conv: 'c1', rootKey: 'rk', op: 'replace', rel: `${id}.txt`,
        preKey: `consent/folder-undo/p-${id}`, preHash: HASH, postHash: 'c'.repeat(64), mode: null, tmp: null, size: 3, ...over,
    } as FolderUndoEntry
}

const WORKSPACE = entry('w1', { ws: 'ws1' })
const GRANT = entry('g1', { ws: null, owner: { kind: 'grant', sub: { kind: 'assistant', id: 'x' } } })

function seedJournal(entries: FolderUndoEntry[]): void {
    store.files.set(FOLDER_UNDO_INDEX_KEY, encodeIndex(entries))
    for (const item of entries) {
        if (item.preKey !== null) {
            store.files.set(item.preKey, encode(`copy of ${item.id}`))
        }
    }
}

function journalIds(): string[] {
    const decoded = decodeIndex(store.files.get(FOLDER_UNDO_INDEX_KEY)!)
    return decoded.kind === 'ok' ? decoded.index.entries.map((item) => item.id) : []
}

async function seedAudit(page: Page, kinds: Array<'grant' | 'ordinary'>): Promise<void> {
    for (const kind of kinds) {
        page.audit.appendAudit(kind === 'grant'
            ? { dec: 'grant', src: 'settings', tool: null, url: null, folderGrant: { subject: { kind: 'assistant', id: 'x' }, grant: 'a1'.repeat(16), rights: ['read'], duration: 'session' } }
            : { dec: 'once', src: 'dialog', tool: 'write_file', url: 'internal:workspace' })
    }
    await page.audit.flushAudit()
}

function auditText(): string {
    return new TextDecoder().decode(store.files.get(AUDIT_KEY) ?? new Uint8Array())
}

const grantAuditCount = () => (JSON.parse(auditText() || '{"entries":[]}') as { entries: Array<{ sub?: unknown }> }).entries.filter((item) => typeof item.sub === 'string').length

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('clearGrantHistoryForRestore with keep-sealed', () => {
    test('T25a the journal half only: removed is true, the workspace entry and both copies stay as asked', async () => {
        seedJournal([WORKSPACE, GRANT])
        const page = await load()

        const result = await page.history.clearGrantHistoryForRestore({ onFailure: 'keep-sealed' })

        expect(result).toEqual({ ok: true, release: expect.any(Function), removed: true })
        expect(journalIds()).toEqual(['w1'])
        expect(store.files.has(WORKSPACE.preKey!)).toBe(true)
        expect(store.files.has(GRANT.preKey!)).toBe(false)
    })

    test('T25b the audit half only: removed is true, ordinary entries stay', async () => {
        const page = await load()
        await seedAudit(page, ['ordinary', 'grant'])
        expect(grantAuditCount()).toBe(1)

        const result = await page.history.clearGrantHistoryForRestore({ onFailure: 'keep-sealed' })

        expect(result).toEqual({ ok: true, release: expect.any(Function), removed: true })
        expect(grantAuditCount()).toBe(0)
        expect(auditText()).toContain('write_file')
    })

    test('T25c nothing to remove: removed is false and no file is written', async () => {
        seedJournal([WORKSPACE])
        const page = await load()
        await seedAudit(page, ['ordinary'])
        const journal = [...store.files.get(FOLDER_UNDO_INDEX_KEY)!]
        const audit = auditText()
        store.writes.length = 0

        const result = await page.history.clearGrantHistoryForRestore({ onFailure: 'keep-sealed' })

        expect(result).toEqual({ ok: true, release: expect.any(Function), removed: false })
        expect(store.writes).toEqual([])
        expect([...store.files.get(FOLDER_UNDO_INDEX_KEY)!]).toEqual(journal)
        expect(auditText()).toBe(audit)
    })

    test('T25d a newer journal fails its half with the bytes kept, and the audit half is still cleared', async () => {
        const newer = encode('{"v":3,"entries":[]}')
        store.files.set(FOLDER_UNDO_INDEX_KEY, newer.slice())
        const page = await load()
        await seedAudit(page, ['grant'])

        const result = await page.history.clearGrantHistoryForRestore({ onFailure: 'keep-sealed' })

        expect(result).toEqual({ ok: false, detail: 'folder undo index: unreadable or newer', release: expect.any(Function) })
        expect([...store.files.get(FOLDER_UNDO_INDEX_KEY)!]).toEqual([...newer])
        expect(grantAuditCount()).toBe(0)
    })

    test('T25e an unreadable audit file fails its half with the bytes kept, and the journal half is still cleared', async () => {
        seedJournal([WORKSPACE, GRANT])
        const junk = encode('\u0000not json')
        store.files.set(AUDIT_KEY, junk.slice())
        const page = await load()

        const result = await page.history.clearGrantHistoryForRestore({ onFailure: 'keep-sealed' })

        expect(result).toEqual({ ok: false, detail: 'tool audit: unreadable or newer', release: expect.any(Function) })
        expect([...store.files.get(AUDIT_KEY)!]).toEqual([...junk])
        expect(journalIds()).toEqual(['w1'])
    })

    test('T25f both halves failing name both causes', async () => {
        store.files.set(FOLDER_UNDO_INDEX_KEY, encode('{"v":3,"entries":[]}'))
        store.files.set(AUDIT_KEY, encode('{"v":2,"entries":[]}'))
        const page = await load()

        const result = await page.history.clearGrantHistoryForRestore({ onFailure: 'keep-sealed' })

        expect(result).toMatchObject({ ok: false, detail: 'folder undo index: unreadable or newer; tool audit: unreadable or newer' })
    })

    test('T25g a write failure of the journal reports its message and keeps the index', async () => {
        seedJournal([GRANT])
        const before = [...store.files.get(FOLDER_UNDO_INDEX_KEY)!]
        store.failWrite = (key) => (key === FOLDER_UNDO_INDEX_KEY ? new Error('disk full') : null)
        const page = await load()

        const result = await page.history.clearGrantHistoryForRestore({ onFailure: 'keep-sealed' })

        expect(result).toMatchObject({ ok: false, detail: 'disk full' })
        expect([...store.files.get(FOLDER_UNDO_INDEX_KEY)!]).toEqual(before)
    })
})

describe('clearGrantHistoryForRestore with the default option', () => {
    test('T25h the answer has the shape of the other restore clears: ok with a release, or a detail', async () => {
        seedJournal([GRANT])
        const page = await load()

        expect(await page.history.clearGrantHistoryForRestore()).toEqual({ ok: true, release: expect.any(Function) })

        store.files.set(FOLDER_UNDO_INDEX_KEY, encode('{"v":3,"entries":[]}'))
        const again = await load()
        expect(await again.history.clearGrantHistoryForRestore()).toEqual({ ok: false, detail: 'folder undo index: unreadable or newer' })
    })

    test('T25i the release is a no-op that can be called any number of times', async () => {
        const page = await load()
        const result = await page.history.clearGrantHistoryForRestore()

        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(() => { result.release(); result.release() }).not.toThrow()
        }
    })
})
