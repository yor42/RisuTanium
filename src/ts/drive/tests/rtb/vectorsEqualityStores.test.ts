// @vitest-environment node
/**
 * The `.rtb` carriage of the ChroMemory vector folders over the page stores that hold them in the product: the real
 * Tauri files store (`createTauriFilesStore`) over the in-memory IPC boundary of `tauriWireFake.ts` (its real key rules
 * and directory creation, on a Windows and an Android page), and the real Node store (`createNodeHttpStore`) against the
 * real `server/node/server.cjs`. The source and the target are two separate stores of the same kind: the Tauri fake is
 * installed afresh between the export and the restore, and the Node server is emptied between them. Export and restore
 * are the real `runRtbExportGuarded` and `finishRtbRestore`, as in `vectorsEquality.test.ts`.
 *
 * A pass says nothing about the native shell or a browser: the IPC fake proves which commands a page sends and which keys
 * its rules accept, not what the file system does with them.
 *
 * Labels: every test is a compatibility guard of the existing carriage contract (no pre-fix base exists). Mutant (e), a
 * restore that writes or deletes with a conditional mode, is caught here: these stores reject every conditional call, so
 * the restore fails with a write failure and the equality below does not hold.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

// The Tauri wire fake and the IPC client read `window`; in the node environment it is the global itself, set before any module loads.
vi.hoisted(() => {
    Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true, writable: true })
    const memory = new Map<string, string>()
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: (key: string) => memory.get(key) ?? null,
            setItem: (key: string, value: string) => { memory.set(key, String(value)) },
            removeItem: (key: string) => { memory.delete(key) },
            clear: () => memory.clear(),
            key: (index: number) => Array.from(memory.keys())[index] ?? null,
            get length() { return memory.size },
        },
    })
})
const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(''),
        frozenSaveKeysStore: writable([]),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/store/appStore', async () => (await import('src/ts/drive/tests/rtb/vectorFixtures')).appStoreModuleMock())
vi.mock('src/ts/storage/database.svelte', async () => (await import('src/ts/drive/tests/rtb/vectorFixtures')).databaseModuleMock())
// The export and the finish are driven through injected deps; these modules only need to load without a page behind them.
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('src/ts/globalApi.svelte', () => ({ LocalWriter: class { }, TauriWriter: class { }, isSaveClean: () => true, moduleCommitVerdict: () => 'saved' as const }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn(), alertNormalWait: vi.fn(), alertClear: vi.fn(), alertWait: vi.fn() }))
// The finish takes only the notice helpers from the backup module; its page graph needs a DOM this file does not have.
vi.mock('src/ts/drive/backuplocal', () => ({ shownSkippedNames: (names: string[]) => names, skippedNoticesOf: () => [] as string[] }))
vi.mock('src/ts/drive/exportModules', () => ({ ExportModuleUnreadableError: class extends Error { } }))
vi.mock('src/ts/drive/storeRestore', () => ({ saveFirst: vi.fn(async () => { }), SAVE_FIRST_BOUND_MS: 10_000 }))
vi.mock('src/ts/process/files/inlayStore', () => ({
    fieldsOf: () => ({}),
    inlayBodyOf: async () => null,
    legacyInlayStore: { keys: async () => [], getItem: async () => null },
    listAppInlayKeys: async () => ({ ids: [], keys: new Set<string>() }),
    readAppInlayRecord: async () => null,
    withInlayLock: <T>(_id: string, work: () => Promise<T>) => work(),
}))

import { language } from 'src/lang'
import { VECTORS_ID } from 'src/ts/drive/rtb/entryNames'
import { applySideAction, type SideBackends, type SideRestoreResult } from 'src/ts/drive/rtb/sideStores'
import { runRtbExportGuarded } from 'src/ts/drive/rtbExport'
import { finishRtbRestore, type RtbFinishLanded } from 'src/ts/drive/rtbRestoreFinish'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { PREFIX, MAX_RECORD_BYTES } from 'src/ts/process/memory/chroMemory/vectorPersist'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createNodeHttpStore } from 'src/ts/storage/store/nodeHttpStore'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { rtbDeps, rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { installTauriWire, type TauriWire, type WireOs } from 'src/ts/storage/tests/tauriWireFake'
import { finishPlanOf, sideFakes } from './rtbInstallFixtures'
import {
    FOREIGN_SEG,
    digestStore, expectSameStoreContents, noiseBytes, persistChat, resetVectorWorld, seedVectorWorld, writeDamagedFolder, writeForeignFolder,
    type VectorWorld,
} from './vectorFixtures'

vi.setConfig({ testTimeout: 240_000, hookTimeout: 60_000 })

const NO_FACTS: RtbFinishLanded = { flushed: true, facts: { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }, staged: null }
const UNTOUCHED = 'database/untouched'
// The interrupted-restore marker (MC-350): an exact key beside the vectors prefix that no export carries and no restore clear removes.
const MARKER = 'derived/restore-interrupted/restore.flag'

let world: RtbWorld

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
})

beforeEach(() => {
    resetBusyActionsForTest()
    resetPageStorageModeForTests()
    resetVectorWorld()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'info').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

async function exportRtb(source: ByteStore): Promise<Uint8Array> {
    const backend = await world.open()
    const built = rtbDeps({ backend, env: world.env })
    built.deps.sideBackends = { ...built.deps.sideBackends, vectors: async () => source }
    const result = await runRtbExportGuarded(built.deps, { fileName: 'vectors.rtb' })
    if (result.status !== 'ended' || result.outcome.status !== 'saved') {
        throw new Error(`the export did not save: ${JSON.stringify(result)}`)
    }
    return built.writer.bytes()
}

async function restoreInto(bytes: Uint8Array, target: ByteStore): Promise<{ vectors: SideRestoreResult, notices: string[] }> {
    const fakes = sideFakes()
    const results: SideRestoreResult[] = []
    const notices: string[] = []
    const backends: SideBackends = { ...fakes.backends, vectors: async () => target }
    await finishRtbRestore(await finishPlanOf(bytes), { busy: { kind: 'backupLoad', end: () => { } }, release: async () => { } }, NO_FACTS, {
        sideBackends: backends,
        applySide: async (action, body, sideBackends) => {
            const result = await applySideAction(action, body, sideBackends)
            results.push(result)
            return result
        },
        notice: async (text) => { notices.push(text) },
        wait: () => { },
        markReload: () => { },
        reload: async () => { },
    })
    const vectors = results.find((result) => result.id === VECTORS_ID)
    if (vectors === undefined) {
        throw new Error('the finish restored no vectors section')
    }
    return { vectors, notices }
}

async function seedStale(target: ByteStore): Promise<string[]> {
    await persistChat(target, { label: 'stale chat', owner: 'stale-owner', chat: 'stale-chat', units: 3, dim: 8, salt: 9 })
    await writeDamagedFolder(target, 'stale-damaged')
    await target.write(`${PREFIX}stale-stray`, Uint8Array.of(3), 'unconditional')
    await target.write(UNTOUCHED, Uint8Array.of(4, 5, 6), 'unconditional')
    return (await target.list(PREFIX)).sort()
}

interface Kit {
    /** A fresh, empty store of this kind; the previous one is gone. */
    fresh(): Promise<ByteStore>
}

/** The shared body: a source world exported, a stale target restored, then key set, bytes and loaded rows compared. */
async function carryWorld(kit: Kit): Promise<void> {
    const source = await kit.fresh()
    const seeded: VectorWorld = await seedVectorWorld(source)
    const sourceDigest = await digestStore(source)
    expect(sourceDigest.size).toBeGreaterThan(15)
    const bound = noiseBytes(MAX_RECORD_BYTES, 7)
    await source.write(`${PREFIX}bound-record/c1`, bound, 'unconditional')
    await source.write(`${PREFIX}bound-record/head`, Uint8Array.of(1), 'unconditional')
    const sourceFull = await digestStore(source)
    expect(sourceFull.get(`${PREFIX}bound-record/c1`)?.length).toBe(MAX_RECORD_BYTES)
    await source.write(MARKER, Uint8Array.of(7), 'unconditional')
    const bytes = await exportRtb(source)
    expect(new TextDecoder('latin1').decode(bytes)).not.toContain('restore-interrupted')

    // The loader's view of the source is read before the source is replaced, as bit patterns.
    const sourceRows = new Map<string, Awaited<ReturnType<typeof loadRows>>>()
    for (const chat of seeded.chats) {
        sourceRows.set(chat.seg, await loadRows(source, chat))
    }

    const target = await kit.fresh()
    const stale = await seedStale(target)
    expect(stale.length).toBeGreaterThan(3)
    await target.write(MARKER, Uint8Array.of(8), 'unconditional')
    const run = await restoreInto(bytes, target)

    expect(run.vectors).toMatchObject({ status: 'ok', skipped: [] })
    expect(run.notices).toEqual([])
    expectSameStoreContents(await digestStore(target), sourceFull)
    for (const key of stale) {
        expect(await target.has(key), key).toBe(false)
    }
    expect((await target.read(UNTOUCHED)).bytes).toEqual(Uint8Array.of(4, 5, 6))
    // Compatibility guard (passes before and after the marker): the vectors clear and the restore leave the target's own marker as it was.
    expect((await target.read(MARKER)).bytes).toEqual(Uint8Array.of(8))
    for (const chat of seeded.chats) {
        const rows = await loadRows(target, chat)
        expect(rows.length).toBe(chat.spec.units)
        expect(rows).toEqual(sourceRows.get(chat.seg))
    }
}

/** A chat's loaded rows as key, hash and the SHA-256 of the f32 bit view, so rows compare without walking big arrays. */
async function loadRows(store: ByteStore, chat: VectorWorld['big']): Promise<{ id: string, bits: string }[]> {
    const { loadPersisted } = await import('src/ts/process/memory/chroMemory/vectorPersist')
    const { createHash } = await import('node:crypto')
    const { MODEL } = await import('./vectorFixtures')
    const loaded = await loadPersisted(store, { owner: chat.spec.owner, chat: chat.spec.chat, modelKey: MODEL })
    expect(loaded.kind).toBe('loaded')
    return loaded.rows
        .map((row) => ({
            id: `${row.key}|${row.ordinal}|${row.textHash}|${row.seq}`,
            bits: createHash('sha256').update(new Uint8Array(row.vec.buffer, row.vec.byteOffset, row.vec.byteLength)).digest('hex'),
        }))
        .sort((a, b) => (a.id < b.id ? -1 : 1))
}

describe.each(['windows', 'android'] as const)('the real Tauri files store over the IPC fake (%s page)', (os: WireOs) => {
    let wire: TauriWire | null = null

    afterEach(() => {
        wire?.uninstall()
        wire = null
    })

    const kit: Kit = {
        fresh: async () => {
            wire?.uninstall()
            wire = installTauriWire({ os })
            return createTauriFilesStore({ platform: os === 'windows' ? 'windows' : 'posix' })
        },
    }

    test('the whole world, a bound-sized record and a stale target: key set, bytes and loaded rows are equal after the restore (guard; mutants a, b, d, e)', async () => {
        await carryWorld(kit)
        expect(wire?.callsOf('app_fs_mkdir_all').length).toBeGreaterThan(0)
    })

    test('a newer version\'s folder on the target survives byte for byte and the backup\'s records under its seg are skipped and named (guard; mutant c)', async () => {
        const source = await kit.fresh()
        await persistChat(source, { label: 'one', owner: 'o', chat: 'c', units: 3, dim: 8 })
        await writeForeignFolder(source, FOREIGN_SEG)
        const bytes = await exportRtb(source)
        const sourceDigest = await digestStore(source)

        const target = await kit.fresh()
        await writeForeignFolder(target, FOREIGN_SEG)
        await target.write(`${PREFIX}${FOREIGN_SEG}/head`, new TextEncoder().encode(JSON.stringify({ f: 'chromemory-vectors', v: 4, own: 'target' })), 'unconditional')
        await seedStale(target)
        const survivors = await digestStore(target, `${PREFIX}${FOREIGN_SEG}/`)

        const run = await restoreInto(bytes, target)

        expect(run.vectors.status).toBe('ok')
        expect(run.vectors.status === 'ok' && run.vectors.skipped.every((skip) => skip.why === 'foreign-folder')).toBe(true)
        expect(run.vectors.status === 'ok' && run.vectors.skipped.length).toBe(3)
        expect(run.notices).toEqual([language.rtbRestoreLeftOut([language.rtbRestoreLineSideFailed([language.rtbRestoreSideNames.chroMemoryVectors])])])
        const restored = await digestStore(target)
        const expected = new Map([...sourceDigest].filter(([key]) => !key.startsWith(`${PREFIX}${FOREIGN_SEG}/`)))
        for (const [key, digest] of survivors) {
            expected.set(key, digest)
        }
        expectSameStoreContents(restored, expected)
    })
})

describe('the real Node store against the real Node server', () => {
    let server: NodeServerFixture

    beforeAll(async () => {
        server = await startNodeServer({})
    }, 60_000)

    afterAll(async () => {
        await server?.stop()
    })

    const kit: Kit = {
        fresh: async () => {
            await server.clearKeys()
            return createNodeHttpStore({
                baseUrl: server.baseUrl,
                authHeader: () => server.authHeader(),
                fetch: (url, init) => fetch(url.startsWith('/') ? `${server.baseUrl}${url}` : url, init),
            })
        },
    }

    test('the whole world, a bound-sized record and a stale target: key set, bytes and loaded rows are equal after the restore (guard; mutants a, b, d, e)', async () => {
        await carryWorld(kit)
    })

    test('a newer version\'s folder on the target survives byte for byte and the backup\'s records under its seg are skipped and named (guard; mutant c)', async () => {
        const source = await kit.fresh()
        await persistChat(source, { label: 'one', owner: 'o', chat: 'c', units: 3, dim: 8 })
        await writeForeignFolder(source, FOREIGN_SEG)
        const bytes = await exportRtb(source)
        const sourceDigest = await digestStore(source)

        const target = await kit.fresh()
        await writeForeignFolder(target, FOREIGN_SEG)
        await target.write(`${PREFIX}${FOREIGN_SEG}/head`, new TextEncoder().encode(JSON.stringify({ f: 'chromemory-vectors', v: 4, own: 'target' })), 'unconditional')
        await seedStale(target)
        const survivors = await digestStore(target, `${PREFIX}${FOREIGN_SEG}/`)

        const run = await restoreInto(bytes, target)

        expect(run.vectors.status).toBe('ok')
        expect(run.vectors.status === 'ok' && run.vectors.skipped.length).toBe(3)
        const restored = await digestStore(target)
        const expected = new Map([...sourceDigest].filter(([key]) => !key.startsWith(`${PREFIX}${FOREIGN_SEG}/`)))
        for (const [key, digest] of survivors) {
            expected.set(key, digest)
        }
        expectSameStoreContents(restored, expected)
    })
})
