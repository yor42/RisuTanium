/**
 * The approval log over a shared store: two pages, conditional writes, a file another page makes unreadable or newer, and the
 * awaited entry's order and abort (MC-7194, MC-350; TS-31, F1, N1). Each "page" is a fresh copy of the module over one
 * in-memory store; nothing here says anything about the native store.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore, ReadResult, StoreCondition, WriteResult } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'

const h = vi.hoisted(() => {
    class ConflictError extends Error {
        constructor(public readonly key: string, public readonly currentVersion: number | null) {
            super('conflict')
            this.name = 'StoreVersionConflictError'
        }
    }
    return { store: null as ByteStore | null, notices: [] as string[], ConflictError }
})

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { h.notices.push(text) } }))
vi.mock('src/ts/storage/store/errors', () => ({ StoreVersionConflictError: h.ConflictError }))
// The language table is large and every page re-evaluates it after `vi.resetModules`; only the one key the notice reads is needed.
vi.mock('src/lang', () => ({ language: { alerts: { toolAuditUnwritable: 'AUDIT-UNWRITABLE-NOTICE' } } }))

const KEY = 'consent/tool-audit.json'
const WS = 'internal:workspace'
type AuditModule = typeof import('../toolAudit')

const pages: AuditModule[] = []

async function page(): Promise<AuditModule> {
    vi.resetModules()
    const module: AuditModule = await import('../toolAudit')
    module.resetToolAuditForTests()
    pages.push(module)
    return module
}

type Hooks = { afterFirstRead?: () => void, gate?: (readNumber: number) => Promise<void> | undefined }

/** An in-memory store with conditional writes; a read answers what the key held when it was called. */
function versionedStore(hooks: Hooks = {}) {
    const files = new Map<string, { bytes: Uint8Array, version: number }>()
    const log: string[] = []
    let reads = 0
    const store: ByteStore & { files: typeof files, log: string[], readCount: () => number } = {
        files,
        log,
        readCount: () => reads,
        capabilities: { conditionalWrites: true },
        async read(key: string): Promise<ReadResult> {
            const number = ++reads
            log.push(`read${number}`)
            const held = files.get(key)
            const snapshot: ReadResult = { bytes: held ? held.bytes.slice() : null, version: held?.version ?? 0 }
            if (number === 1) {
                hooks.afterFirstRead?.()
            }
            await hooks.gate?.(number)
            return snapshot
        },
        async write(key: string, bytes: Uint8Array, condition: StoreCondition): Promise<WriteResult> {
            const held = files.get(key)
            const current = held?.version ?? 0
            if (condition !== 'unconditional' && condition.ifVersion !== current) {
                log.push('conflict')
                throw new h.ConflictError(key, current)
            }
            log.push(condition === 'unconditional' ? 'write-unconditional' : 'write-conditional')
            files.set(key, { bytes: bytes.slice(), version: current + 1 })
            return { version: current + 1 }
        },
    } as unknown as ByteStore & { files: typeof files, log: string[], readCount: () => number }
    return store
}

const decode = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as { v: number, entries: Array<{ tool: string }> }
const tools = (store: ReturnType<typeof versionedStore>) => decode(store.files.get(KEY)!.bytes).entries.map((entry) => entry.tool).sort()
const V2 = new TextEncoder().encode('{"v":2,"entries":[]}')

// A page's debounce timer must not outlive its test: it would flush into the next test's store.
afterEach(() => {
    for (const module of pages.splice(0)) {
        module.resetToolAuditForTests()
    }
})

beforeEach(() => {
    h.notices.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('TS-31: awaited entries and the chain', () => {
    test('an awaited entry is durably written before it resolves true, and the flag follows the last flush', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        const result = a.appendAuditAwaited({ dec: 'covered', src: 'grant', cap: 'workspace-write', tool: 'write_file', url: WS })
        expect(store.files.has(KEY)).toBe(false)
        expect(await result).toBe(true)
        expect(tools(store)).toEqual(['write_file'])
        expect(a.auditWritable()).toBe(true)
        vi.spyOn(store, 'write').mockRejectedValueOnce(new Error('disk full'))
        expect(await a.appendAuditAwaited({ dec: 'covered', src: 'grant', tool: 'x', url: WS })).toBe(false)
        expect(a.auditWritable()).toBe(false)
        expect(await a.appendAuditAwaited({ dec: 'covered', src: 'grant', tool: 'y', url: WS })).toBe(true)
        expect(a.auditWritable()).toBe(true)
        // A failed awaited entry is dropped, so the later flush never records a cover that did not run on it (E2).
        expect(tools(store)).toEqual(['write_file', 'y'])
    })

    test('an awaited entry resolves false at once when the run is stopped, even with a store that never answers', async () => {
        const store = versionedStore({ gate: () => new Promise<void>(() => { }) })
        h.store = store
        const a = await page()
        const controller = new AbortController()
        const result = a.appendAuditAwaited({ dec: 'covered', src: 'grant', tool: 'x', url: WS }, controller.signal)
        await vi.waitFor(() => expect(store.readCount()).toBe(1))
        controller.abort()
        expect(await result).toBe(false)
        expect(await a.appendAuditAwaited({ dec: 'covered', src: 'grant', tool: 'y', url: WS }, controller.signal)).toBe(false)
    })

    test('a restore entry gives up after the wait bound with a store that never answers and is not written when the store recovers', async () => {
        let release: () => void = () => { }
        const store = versionedStore({ gate: (n) => (n === 1 ? new Promise<void>((resolve) => { release = resolve }) : undefined) })
        h.store = store
        const a = await page()
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
            let settled = false
            const result = a.auditRestore('restore').then((ok) => { settled = true; return ok })
            // vi.waitFor would advance the faked clock; microtasks alone carry the call to its first read.
            for (let turn = 0; turn < 50 && store.readCount() < 1; turn++) {
                await Promise.resolve()
            }
            expect(store.readCount()).toBe(1)
            await vi.advanceTimersByTimeAsync(a.RESTORE_AUDIT_WAIT_MS - 1)
            expect(settled).toBe(false)
            await vi.advanceTimersByTimeAsync(1)
            expect(await result).toBe(false)
        } finally {
            vi.useRealTimers()
        }
        release()
        expect(await a.appendAuditAwaited({ dec: 'once', src: 'dialog', tool: 'after', url: WS })).toBe(true)
        expect(decode(store.files.get(KEY)!.bytes).entries.map((entry) => (entry as { dec?: string }).dec)).toEqual(['once'])
    })

    test('a restore entry that the store answers in time is written and resolves true', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        expect(await a.auditRestore('restore')).toBe(true)
        expect(decode(store.files.get(KEY)!.bytes).entries.map((entry) => (entry as { dec?: string }).dec)).toEqual(['restore'])
    })

    test('two pages interleave read A, read B, write A, write B and both entries are present', async () => {
        const releases: Array<() => void> = []
        const store = versionedStore({
            gate: (n) => (n <= 2 ? new Promise<void>((resolve) => { releases[n - 1] = resolve }) : undefined),
        })
        h.store = store
        const a = await page()
        const b = await page()
        const writeA = a.appendAuditAwaited({ dec: 'once', src: 'dialog', tool: 'from-a', url: WS })
        await vi.waitFor(() => expect(store.readCount()).toBe(1))
        const writeB = b.appendAuditAwaited({ dec: 'once', src: 'dialog', tool: 'from-b', url: WS })
        await vi.waitFor(() => expect(store.readCount()).toBe(2))
        releases[0]()
        expect(await writeA).toBe(true)
        releases[1]()
        expect(await writeB).toBe(true)

        expect(tools(store)).toEqual(['from-a', 'from-b'])
        // Page B's first conditional write lost the race and was retried after a fresh read.
        expect(store.log).toContain('conflict')
    })

    test('a Clear log by page B is not undone by page A flushing its own later entry', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        const b = await page()
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'a-before', url: WS })
        await a.flushAudit()
        expect(tools(store)).toEqual(['a-before'])
        expect(await b.clearAudit()).toBe(true)
        expect(tools(store)).toEqual([])

        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'a-after', url: WS })
        await a.flushAudit()
        expect(tools(store)).toEqual(['a-after'])
    })

    test('a store without conditional writes takes the unconditional path', async () => {
        const memory = createMemoryByteStore()
        const write = vi.spyOn(memory, 'write')
        h.store = memory
        const a = await page()
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'a', url: WS })
        await a.flushAudit()
        expect(write).toHaveBeenCalledWith(KEY, expect.any(Uint8Array), 'unconditional')
    })

    test('a conditional write retries a version conflict at most three times, then fails the flush', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        vi.spyOn(store, 'write').mockImplementation(async (key) => { throw new h.ConflictError(key, 9) })
        expect(await a.appendAuditAwaited({ dec: 'once', src: 'dialog', tool: 'a', url: WS })).toBe(false)
        expect(store.readCount()).toBe(3)
    })
})

describe('F1 and N1: a file another page made unreadable or newer is never written', () => {
    test('a Clear log after the module loaded finds {v:2}: false, bytes byte-equal, then the next flush leaves them and one notice', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'first', url: WS })
        await a.flushAudit()
        expect(await a.auditClearAllowed()).toBe(true)

        store.files.set(KEY, { bytes: V2.slice(), version: 50 })
        expect(await a.clearAudit()).toBe(false)
        expect([...store.files.get(KEY)!.bytes]).toEqual([...V2])
        expect(await a.auditClearAllowed()).toBe(false)
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'later', url: WS })
        await a.flushAudit()
        expect([...store.files.get(KEY)!.bytes]).toEqual([...V2])
        expect((await a.listAudit()).map((entry) => entry.tool)).toEqual(['later'])
        await vi.waitFor(() => expect(h.notices).toHaveLength(1), { timeout: 15000 })
    })

    test('unparsable bytes written after load: the next flush keeps them and the entries stay listed', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'first', url: WS })
        await a.flushAudit()
        const junk = new TextEncoder().encode('\u0000not json')
        store.files.set(KEY, { bytes: junk.slice(), version: 50 })
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'second', url: WS })
        await a.flushAudit()
        expect([...store.files.get(KEY)!.bytes]).toEqual([...junk])
        expect((await a.listAudit()).map((entry) => entry.tool)).toEqual(['second'])
        await vi.waitFor(() => expect(h.notices).toHaveLength(1), { timeout: 15000 })
    })

    test('N1: a {v:2} file written after the flush first read conflicts, and the re-read keeps it byte-equal', async () => {
        const store = versionedStore({ afterFirstRead: () => { store.files.set(KEY, { bytes: V2.slice(), version: 7 }) } })
        h.store = store
        const a = await page()
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'mine', url: WS })
        await a.flushAudit()
        expect(store.log).toContain('conflict')
        expect([...store.files.get(KEY)!.bytes]).toEqual([...V2])
        expect(a.auditWritable()).toBe(false)
        await vi.waitFor(() => expect(h.notices).toHaveLength(1), { timeout: 15000 })
        expect((await a.listAudit()).map((entry) => entry.tool)).toEqual(['mine'])
    })
})

describe('clearGrantAudit: the folder grant entries go, every other element stays (MC-13513)', () => {
    const GRANT = { subject: { kind: 'assistant', id: 'x' }, grant: 'a1'.repeat(16), rights: ['read'], duration: 'session' } as const
    const grantEntry = (tool: string, url: string | null = null) => ({ dec: 'grant', src: 'settings', tool, url, folderGrant: GRANT }) as Parameters<AuditModule['appendAudit']>[0]
    const rows = (store: ReturnType<typeof versionedStore>) => (JSON.parse(new TextDecoder().decode(store.files.get(KEY)!.bytes)) as { entries: Array<unknown> }).entries
    const hasSub = (element: unknown) => typeof element === 'object' && element !== null && typeof (element as { sub?: unknown }).sub === 'string'

    test('T24a stored and pending grant entries are removed; ordinary entries and a non-record element are kept', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'keep-1', url: WS })
        a.appendAudit(grantEntry('stored-grant'))
        await a.flushAudit()
        const written = JSON.parse(new TextDecoder().decode(store.files.get(KEY)!.bytes)) as { v: number, entries: unknown[] }
        written.entries.push('a-string-element')
        store.files.set(KEY, { bytes: new TextEncoder().encode(JSON.stringify(written)), version: 20 })
        a.appendAudit(grantEntry('pending-grant'))
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'keep-2', url: WS })

        expect(await a.clearGrantAudit()).toEqual({ ok: true, removed: true })

        const left = rows(store)
        expect(left.some(hasSub)).toBe(false)
        expect(left).toContain('a-string-element')
        expect(left.filter((element) => typeof element === 'object').map((element) => (element as { tool: string }).tool)).toEqual(['keep-1'])
        // The pending grant entry is gone too: a later flush writes only the ordinary one.
        await a.flushAudit()
        expect(rows(store).some(hasSub)).toBe(false)
        expect(tools(store)).toEqual(expect.arrayContaining(['keep-1', 'keep-2']))
    })

    test('T24b with no grant entry nothing is written and removed is false', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'only', url: WS })
        await a.flushAudit()
        store.log.length = 0

        expect(await a.clearGrantAudit()).toEqual({ ok: true, removed: false })

        expect(store.log.filter((line) => line.startsWith('write'))).toEqual([])
        expect(tools(store)).toEqual(['only'])
    })

    test('T24c removed follows the file as it is now, not this page: another page wrote grant entries', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        const b = await page()
        a.appendAudit({ dec: 'once', src: 'dialog', tool: 'first', url: WS })
        await a.flushAudit()
        b.appendAudit(grantEntry('from-b'))
        await b.flushAudit()

        expect(await a.clearGrantAudit()).toEqual({ ok: true, removed: true })

        expect(rows(store).some(hasSub)).toBe(false)
    })

    test('T24d a pending grant entry alone is removed from memory with no write', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        a.appendAudit(grantEntry('only-pending'))

        expect(await a.clearGrantAudit()).toEqual({ ok: true, removed: true })

        await a.flushAudit()
        expect((await a.listAudit()).some((entry) => entry.sub !== undefined)).toBe(false)
    })

    test('T24g an entry still resolving its server name when the clear starts is waited for and removed', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        a.appendAudit(grantEntry('resolving', 'stdio:resolving'))

        expect(await a.clearGrantAudit()).toEqual({ ok: true, removed: true })

        await a.flushAudit()
        expect((await a.listAudit()).some((entry) => entry.sub !== undefined)).toBe(false)
    })

    test.each([
        ['a file of a newer version', '{"v":2,"entries":[]}'],
        ['unparsable bytes', '\u0000not json'],
    ])('T24e %s: failed with the bytes kept, and the next flush leaves them', async (_name, text) => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        a.appendAudit(grantEntry('g'))
        await a.flushAudit()
        const bytes = new TextEncoder().encode(text)
        store.files.set(KEY, { bytes: bytes.slice(), version: 50 })
        store.log.length = 0

        const result = await a.clearGrantAudit()

        expect(result).toEqual({ ok: false, detail: expect.any(String) })
        expect([...store.files.get(KEY)!.bytes]).toEqual([...bytes])
        expect(store.log.filter((line) => line.startsWith('write'))).toEqual([])
        expect(a.auditWritable()).toBe(false)
    })

    test('T24f a store that fails the write answers failed and never rejects', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        a.appendAudit(grantEntry('g'))
        await a.flushAudit()
        vi.spyOn(store, 'write').mockRejectedValueOnce(new Error('disk full'))

        expect(await a.clearGrantAudit()).toEqual({ ok: false, detail: 'disk full' })
    })
})

describe('the entry of a spawn consent (auditSpawnDecision)', () => {
    const HASH = 'ab'.repeat(32)

    test('a workspace answer carries the workspace and names the server by its definition hash, with no tool', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        a.auditSpawnDecision({ url: `wsmcp:stdio/srv1/${HASH}`, dec: 'always', ws: 'wsA' })
        await a.flushAudit()
        expect(await a.listAudit()).toMatchObject([{ dec: 'always', src: 'dialog', cap: 'stdio-call', tool: null, ws: 'wsA', srv: `wsmcp:stdio/srv1/${HASH}` }])
    })

    test('a module answer carries no workspace and names the program by its spec hash', async () => {
        const store = versionedStore()
        h.store = store
        const a = await page()
        a.auditSpawnDecision({ url: 'stdio:{"command":"node","args":["x"]}', dec: 'deny', ws: null })
        await a.flushAudit()
        const [entry] = await a.listAudit()
        expect(entry).toMatchObject({ dec: 'deny', cap: 'stdio-call', ws: null })
        expect(entry.srv).toMatch(/^stdio:[0-9a-f]{64}$/)
    })
})
