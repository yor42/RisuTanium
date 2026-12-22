/**
 * The `.rtb` carriage of the ChroMemory vector folders, end to end and byte for byte: the real `runRtbExportGuarded`
 * reads a source store through `sideBackends.vectors` and writes the real file (real writer, zip and sealed envelope when
 * a password is given); the real `finishRtbRestore` over the real plan (`verifyRtb`, `planAssets`) restores it into a
 * target that holds stale keys. The finish is used whole: only its page effects (notices, reload mark, reload) are
 * recorded. Stores here are in-memory byte stores that reject conditional writes like the native ones; the native
 * stores have their own file (`vectorsEqualityStores.test.ts`).
 *
 * Every assertion is made straight after the restore, before any boot sweep: `sweepVectorsAtBoot` keeps a folder only
 * while the retrieval is on and a chat holds it, so a sweep would hide a lost folder.
 *
 * Labels: every test is a compatibility guard of the existing carriage contract (no pre-fix base exists), like G3 and G4
 * of `vectorsSection.test.ts`; each names the scratch mutants that turn it red.
 * Mutants (a) one byte trimmed or padded in the side-value encoder or decoder, (b) `vectorRecords` dropping the unknown
 * sibling key, (c) `vectorOps.clear` deleting foreign folders again, (d) the record cap lowered by one byte, (e) the
 * restore writing or deleting with a conditional mode.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
// The world fixture's Node-server helper resolves a file URL that the DOM environment's URL class refuses; this file never starts a server.
vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: vi.fn() }))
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
vi.mock('src/ts/storage/store/appStore', async (importOriginal) => ({
    ...await importOriginal<Record<string, unknown>>(),
    ...(await import('src/ts/drive/tests/rtb/vectorFixtures')).appStoreModuleMock(),
}))
vi.mock('src/ts/storage/database.svelte', async (importOriginal) => (await import('src/ts/drive/tests/rtb/vectorFixtures')).databaseOverride(await importOriginal<Record<string, unknown>>()))

import { nobleAead } from 'src/ts/drive/rtb/sealed/aead'
import { openSealedRtb } from 'src/ts/drive/rtb/sealed/decryptingSource'
import { VECTORS_ID } from 'src/ts/drive/rtb/entryNames'
import { applySideAction, sideResultIsNamed, type SideBackends, type SideRestoreResult } from 'src/ts/drive/rtb/sideStores'
import type { RangeSource } from 'src/ts/drive/rtb/rangeSource'
import { VECTORS_KEY_PREFIX, VECTORS_MAX_RECORD_BYTES } from 'src/ts/drive/rtb/sideStoreConfig'
import { runRtbExportGuarded } from 'src/ts/drive/rtbExport'
import { finishRtbRestore, type RtbFinishLanded } from 'src/ts/drive/rtbRestoreFinish'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { PREFIX, MAX_RECORD_BYTES } from 'src/ts/process/memory/chroMemory/vectorPersist'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { readRtbFile, rtbDeps, rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { finishPlanOf, sideFakes } from './rtbInstallFixtures'
import { rangeSourceOfBytes } from './sparseSource'
import {
    DAMAGED_SEG, FOREIGN_SEG, SPECIAL_SEG,
    digestStore, expectSameLoadedRows, expectSameStoreContents, noiseBytes, persistChat, resetVectorWorld, seedVectorWorld, strictConditions,
    writeForeignFolder, writeDamagedFolder,
} from './vectorFixtures'

vi.setConfig({ testTimeout: 180_000 })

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

function memoryStore(): MemoryByteStore {
    return strictConditions(createMemoryByteStore())
}

const NO_FACTS: RtbFinishLanded = { flushed: true, facts: { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }, staged: null }

/** Exports with the real guarded entry, the vectors read from `source`; returns the file's bytes. */
async function exportRtb(source: MemoryByteStore, password?: string): Promise<Uint8Array> {
    const backend = await world.open()
    const built = rtbDeps({ backend, env: world.env })
    built.deps.sideBackends = { ...built.deps.sideBackends, vectors: async () => source }
    if (password !== undefined) {
        built.deps.seal = { params: { m: 8, t: 1, chunkSize: 65_536 }, kdf: async () => new Uint8Array(32).fill(9), aead: nobleAead() }
    }
    const result = await runRtbExportGuarded(built.deps, { fileName: 'vectors.rtb', password })
    if (result.status !== 'ended' || result.outcome.status !== 'saved') {
        throw new Error(`the export did not save: ${JSON.stringify(result)}`)
    }
    return built.writer.bytes()
}

interface Restored {
    results: SideRestoreResult[]
    vectors: SideRestoreResult
    notices: string[]
    log: string[]
}

/** The real finish over `bytes` (or over the plaintext of a sealed file, via `opened`); the vectors go into `target`. */
async function restoreInto(bytes: Uint8Array, target: MemoryByteStore, opened?: RangeSource): Promise<Restored> {
    const fakes = sideFakes()
    const results: SideRestoreResult[] = []
    const notices: string[] = []
    const log: string[] = []
    const backends: SideBackends = { ...fakes.backends, vectors: async () => target }
    const plan = await finishPlanOf(bytes, opened === undefined ? {} : { source: () => opened })
    await finishRtbRestore(plan, { busy: { kind: 'backupLoad', end: () => { } }, release: async () => { log.push('release') } }, NO_FACTS, {
        sideBackends: backends,
        applySide: async (action, body, sideBackends) => {
            const result = await applySideAction(action, body, sideBackends)
            results.push(result)
            return result
        },
        notice: async (text) => { notices.push(text) },
        wait: () => { },
        markReload: () => { log.push('mark') },
        reload: async () => { log.push('reload') },
    })
    const vectors = results.find((result) => result.id === VECTORS_ID)
    if (vectors === undefined) {
        throw new Error('the finish restored no vectors section')
    }
    expect(log).toEqual(['release', 'mark', 'reload'])
    return { results, vectors, notices, log }
}

/** Keys a stale target holds that no backup of the fixture world carries. */
async function seedStaleTarget(target: MemoryByteStore): Promise<string[]> {
    await persistChat(target, { label: 'stale chat', owner: 'stale-owner', chat: 'stale-chat', units: 3, dim: 8, salt: 9 })
    target.files.set(`${PREFIX}stale-damaged/head`, Uint8Array.of(1))
    target.files.set(`${PREFIX}stale-damaged/c9`, Uint8Array.of(2, 2))
    target.files.set(`${PREFIX}stale-stray`, Uint8Array.of(3))
    target.files.set('database/untouched', Uint8Array.of(4, 5, 6))
    return [...target.files.keys()].filter((key) => key.startsWith(PREFIX))
}

describe('the round trip of the whole fixture world (memory stores)', () => {
    test('the world holds each producer shape the equality below must cover', async () => {
        const source = memoryStore()
        const seeded = await seedVectorWorld(source)
        const keys = [...source.files.keys()]
        const chunkCount = (seg: string): number => keys.filter((key) => key.startsWith(`${PREFIX}${seg}/c`)).length
        expect(chunkCount(seeded.big.seg)).toBeGreaterThanOrEqual(2)
        expect(keys).toContain(`${PREFIX}${seeded.big.seg}/x1`)
        expect(keys).toContain(`${PREFIX}${FOREIGN_SEG}/future-index`)
        expect(keys).toContain(`${PREFIX}${DAMAGED_SEG}/head`)
        expect(keys).toContain(`${PREFIX}${SPECIAL_SEG}/c1`)
        // The compacted folder has no chunk below its head's smallest chunk number, and the shadowed one still holds its first chunk.
        expect(keys).not.toContain(`${PREFIX}${seeded.compacted.seg}/c1`)
        expect(keys).toContain(`${PREFIX}${seeded.shadowed.seg}/c1`)
        expect(seeded.korean.seg).toMatch(/^[\x21-\x7e]+$/)
        expect(Buffer.byteLength(FOREIGN_SEG)).toBeGreaterThan(FOREIGN_SEG.length)
    })

    test('export then restore into a stale-seeded target gives the same key set and bytes, before any sweep (guard; mutants a, b, d, e turn it red)', async () => {
        const source = memoryStore()
        const seeded = await seedVectorWorld(source)
        const sourceDigest = await digestStore(source)

        const bytes = await exportRtb(source)
        const target = memoryStore()
        const stale = await seedStaleTarget(target)
        expect(stale.length).toBeGreaterThan(3)
        const run = await restoreInto(bytes, target)

        expect(run.vectors).toMatchObject({ status: 'ok', skipped: [] })
        expect(sideResultIsNamed(run.vectors)).toBe(false)
        expect(run.notices).toEqual([])
        const restoredDigest = await digestStore(target)
        expectSameStoreContents(restoredDigest, sourceDigest)
        for (const key of stale) {
            expect(target.files.has(key), key).toBe(false)
        }
        expect(target.files.get('database/untouched')).toEqual(Uint8Array.of(4, 5, 6))
        for (const chat of seeded.chats) {
            await expectSameLoadedRows(target, source, chat)
        }
    })

    test('the same file sealed under a password restores to the same key set and bytes through the real sealed open (guard; mutants a, b, d, e)', async () => {
        const source = memoryStore()
        const seeded = await seedVectorWorld(source)
        const sourceDigest = await digestStore(source)

        const sealed = await exportRtb(source, 'correct horse')
        const kdf = async () => new Uint8Array(32).fill(9)
        const opened = await openSealedRtb(
            rangeSourceOfBytes(sealed),
            { askPassword: async () => 'correct horse', kdf, aead: nobleAead() },
        )
        if (opened.kind !== 'open') {
            throw new Error(`the sealed file did not open: ${opened.detail}`)
        }
        const target = memoryStore()
        await seedStaleTarget(target)
        const run = await restoreInto(sealed, target, opened.source)

        expect(run.vectors).toMatchObject({ status: 'ok', skipped: [] })
        expectSameStoreContents(await digestStore(target), sourceDigest)
        for (const chat of seeded.chats) {
            await expectSameLoadedRows(target, source, chat)
        }
    })
})

describe('records at the bound and rows above 1 MiB, through the real writer, zip and reader', () => {
    test('a record of exactly the cache bound and two records of 1.5 MB come back equal (guard; mutants a and d)', async () => {
        const source = memoryStore()
        source.files.set(`${PREFIX}bound/head`, Uint8Array.of(1, 2, 3))
        source.files.set(`${PREFIX}bound/c1`, noiseBytes(MAX_RECORD_BYTES, 1))
        source.files.set(`${PREFIX}bound/c2`, noiseBytes(1_500_000, 2))
        source.files.set(`${PREFIX}bound/c3`, noiseBytes(1_500_001, 3))
        const sourceDigest = await digestStore(source)
        expect(sourceDigest.get(`${PREFIX}bound/c1`)?.length).toBe(MAX_RECORD_BYTES)

        const bytes = await exportRtb(source)
        const row = (await readRtbFile(bytes)).get('s/chromemory-vectors/data.jsonl')
        // One section entry carries several records and is larger than one record bound once the bytes are encoded.
        expect(row?.length ?? 0).toBeGreaterThan(MAX_RECORD_BYTES + 3_000_000)

        const target = memoryStore()
        const run = await restoreInto(bytes, target)
        expect(run.vectors).toMatchObject({ status: 'ok', skipped: [] })
        expectSameStoreContents(await digestStore(target), sourceDigest)
    })

    test('the adapter and the cache agree on the bound, and a record one byte over it is left out while the bound-sized one stays (guard; mutant d)', async () => {
        expect(VECTORS_KEY_PREFIX).toBe(PREFIX)
        expect(VECTORS_MAX_RECORD_BYTES).toBe(MAX_RECORD_BYTES)
        const source = memoryStore()
        source.files.set(`${PREFIX}edge/c1`, noiseBytes(MAX_RECORD_BYTES, 4))
        source.files.set(`${PREFIX}edge/c2`, noiseBytes(MAX_RECORD_BYTES + 1, 5))
        source.files.set(`${PREFIX}edge/head`, Uint8Array.of(7))
        const target = memoryStore()
        const run = await restoreInto(await exportRtb(source), target)
        expect(run.vectors).toMatchObject({ status: 'ok', skipped: [] })
        expect([...(await digestStore(target)).keys()]).toEqual([`${PREFIX}edge/c1`, `${PREFIX}edge/head`])
    })
})

describe('a newer version\'s folder on the target survives the restore (MC-6930, MC-6931)', () => {
    test('the target\'s folder under the same seg keeps its bytes, the backup\'s records under it are skipped and named, everything else equals the source (guard; mutant c turns it red)', async () => {
        const source = memoryStore()
        const seeded = await seedVectorWorld(source)
        const bytes = await exportRtb(source)
        const sourceDigest = await digestStore(source)

        const target = memoryStore()
        await seedStaleTarget(target)
        await writeForeignFolder(target, FOREIGN_SEG)
        target.files.set(`${PREFIX}${FOREIGN_SEG}/head`, new TextEncoder().encode(JSON.stringify({ f: 'chromemory-vectors', v: 3, own: 'the target\'s newer build' })))
        target.files.set(`${PREFIX}${FOREIGN_SEG}/only-on-target`, Uint8Array.of(8, 8, 8))
        await writeForeignFolder(target, 'target-only-foreign')
        const survivors = await digestStore(target, `${PREFIX}${FOREIGN_SEG}/`)
        const otherForeign = await digestStore(target, `${PREFIX}target-only-foreign/`)
        expect(survivors.size).toBe(4)

        const run = await restoreInto(bytes, target)

        expect(run.vectors.status).toBe('ok')
        const skipped = run.vectors.status === 'ok' ? run.vectors.skipped : []
        const backupForeignKeys = [...sourceDigest.keys()].filter((key) => key.startsWith(`${PREFIX}${FOREIGN_SEG}/`)).map((key) => key.slice(PREFIX.length)).sort()
        expect(skipped.map((skip) => skip.key).sort()).toEqual(backupForeignKeys)
        expect(skipped.every((skip) => skip.why === 'foreign-folder')).toBe(true)
        expect(sideResultIsNamed(run.vectors)).toBe(true)
        expect(run.notices).toEqual([language.rtbRestoreLeftOut([language.rtbRestoreLineSideFailed([language.rtbRestoreSideNames.chroMemoryVectors])])])

        const restored = await digestStore(target)
        for (const [key, digest] of survivors) {
            expect(restored.get(key), key).toEqual(digest)
        }
        for (const [key, digest] of otherForeign) {
            expect(restored.get(key), key).toEqual(digest)
        }
        const expected = new Map([...sourceDigest].filter(([key]) => !key.startsWith(`${PREFIX}${FOREIGN_SEG}/`)))
        for (const [key, digest] of [...survivors, ...otherForeign]) {
            expected.set(key, digest)
        }
        expectSameStoreContents(restored, expected)
        expect(target.files.get('database/untouched')).toEqual(Uint8Array.of(4, 5, 6))
        for (const chat of seeded.chats) {
            await expectSameLoadedRows(target, source, chat)
        }
    })

    test('a target holding only a damaged folder and a newer one keeps the newer one and loses the damaged one (guard; mutant c)', async () => {
        const source = memoryStore()
        await persistChat(source, { label: 'one', owner: 'o', chat: 'c', units: 3, dim: 8 })
        const bytes = await exportRtb(source)
        const target = memoryStore()
        await writeForeignFolder(target, 'newer-seg')
        await writeDamagedFolder(target, DAMAGED_SEG)
        const before = await digestStore(target, `${PREFIX}newer-seg/`)

        const run = await restoreInto(bytes, target)

        expect(run.vectors).toMatchObject({ status: 'ok', skipped: [] })
        const after = await digestStore(target)
        for (const [key, digest] of before) {
            expect(after.get(key), key).toEqual(digest)
        }
        expect([...after.keys()].some((key) => key.includes(`/${DAMAGED_SEG}/`) || key.includes(`${DAMAGED_SEG}/`))).toBe(false)
    })
})
