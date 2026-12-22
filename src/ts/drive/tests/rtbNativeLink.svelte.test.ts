/**
 * The content link of a `.rtb` restore (#2505, stage S1): the picker's or the opener's link travels from the router into
 * `PickedRtb.native` and, through `verifyAndConfirm`, onto the plan only when it is a content link; a sealed file carries it
 * with a `NativeKeyHandoff` of its payload key (#2506). Files are the product's own: `writeRtbFile` over the real world
 * fixture for the plain file, and the committed sealed golden with its unencrypted twin for the sealed case. The router tests
 * replace `runRtbRestore` to observe the `PickedRtb` and the run options the router builds; no restore runs.
 *
 * Labels: T1 and T3 are regression reproducers (on the base the link is dropped at `pickedRtbOf`, `pickedRtbOfSource`,
 * `verifyAndConfirm` and the router, so each assertion on the link fails). T2 is a compatibility guard that passes before and
 * after for a path link and the boot route without a captured link; its sealed rows guard the new rule (a sealed content
 * link carries the link and the handoff, and fails on the base by design). R9 (the Welcome first-run picker forwards the link
 * and keeps `firstRun`) and R10 (the Welcome opened route forwards its link; mechanism only, the desktop link is a path the
 * `.rtb` copy ignores) are regression reproducers: on the base both strip the link. R11 and R12 are reproducers for the boot
 * route (the base never passes a link to `loadRtb`). M1 (a link or key forwarded where it must not be) and MP6 and MP9 turn T2
 * red.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { importSourceOfBytes } from 'src/ts/importSource'
import { verifyRtb } from 'src/ts/drive/rtb/rtbVerify'
import type { NativeSource } from 'src/ts/drive/nativeImport'
import { overrideNativeKeyAllocationForTests } from 'src/ts/drive/rtb/sealed/nativeKeyHandoff'
import { routeBootPickedBackup, routeOpenedBackup, routePickedBackup } from 'src/ts/drive/backupRouter'
import type { OpenedBin } from 'src/ts/drive/backuplocal'
import type { BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import { pickedRtbOf, pickedRtbOfSource } from 'src/ts/drive/rtbRestoreEntry'
import { verifyAndConfirm, type PickedRtb, type RtbVerifyDeps } from 'src/ts/drive/rtbRestorePlan'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { writeRtbFile } from './rtb/rtbRestoreFixtures'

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

// The router reaches the restore through these two entries; each records what it was given and runs nothing.
const seen = vi.hoisted(() => ({
    rtb: [] as { picked: PickedRtb, run: unknown }[],
    boot: [] as PickedRtb[],
}))
vi.mock('src/ts/drive/rtbRestoreEntry', async (importOriginal) => ({
    ...await importOriginal<typeof import('src/ts/drive/rtbRestoreEntry')>(),
    runRtbRestore: vi.fn(async (picked: PickedRtb, _options: unknown, run: unknown) => {
        seen.rtb.push({ picked, run })
        return { outcome: 'committed', cause: null }
    }),
}))
vi.mock('src/ts/drive/rtbBootRestore', async (importOriginal) => ({
    ...await importOriginal<typeof import('src/ts/drive/rtbBootRestore')>(),
    runRtbBootRestore: vi.fn(async (picked: PickedRtb) => {
        seen.boot.push(picked)
        return { kind: 'cancelled' }
    }),
}))

const GOLDEN_DIR = path.resolve(process.env.RTB_GOLDENS_DIR ?? path.join(process.cwd(), 'src/ts/drive/tests/rtbGoldens'))
const GOLDEN_PASSWORD = 'rtb-golden-pw'
const goldenSealed = (): Uint8Array => fs.readFileSync(path.join(GOLDEN_DIR, 'v1-sealed-small.rtb'))
const goldenPlain = (): Uint8Array => fs.readFileSync(path.join(GOLDEN_DIR, 'v1-sealed-small.plain.rtb'))

const LINK: NativeSource = { kind: 'contentUri', uri: 'content://example.invalid/doc/backup.rtb' }
const PATH_LINK: NativeSource = { kind: 'path', path: '/synthetic/backup.rtb' }

let world: RtbWorld
let plainBytes: Uint8Array

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
    plainBytes = (await writeRtbFile({ world })).bytes
})

beforeEach(() => {
    seen.rtb.length = 0
    seen.boot.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

function pickedOf(bytes: Uint8Array, native?: NativeSource | null): PickedRtb {
    const picked: PickedRtb = { name: 'backup.rtb', size: bytes.length, lastModified: 1_700_000_000_000, source: importSourceOfBytes('backup.rtb', bytes) }
    if (native !== undefined) {
        picked.native = native
    }
    return picked
}

function depsOf(password: string | null): RtbVerifyDeps {
    return {
        verify: verifyRtb,
        password: async () => password,
        assetDeps: () => ({
            isNodeStore: () => false,
            probePieceStore: async () => { },
            assetLimit: () => Number.MAX_SAFE_INTEGER,
            inlayLimit: () => Number.MAX_SAFE_INTEGER,
            rule: async () => ({ kind: 'tauri', platform: 'posix' }),
            sizedListing: async () => null,
        }),
        confirmScale: async () => true,
        confirm: async () => true,
        error: () => { },
        wait: () => { },
    }
}

async function verifiedOf(picked: PickedRtb, password: string | null = null) {
    const end = await verifyAndConfirm(picked, depsOf(password), { newerBase: null })
    if (end.kind !== 'ok') {
        throw new Error(`the verification ended ${end.kind === 'ended' ? `${end.outcome} (${end.cause})` : end.kind}`)
    }
    return end.verified
}

function fileOf(bytes: Uint8Array): File {
    // A copy into a fresh ArrayBuffer-backed view: a File part is never backed by a shared buffer.
    return new File([Uint8Array.from(bytes)], 'backup.rtb', { lastModified: 1_700_000_000_000 })
}

function openedOf(bytes: Uint8Array, native?: NativeSource): OpenedBin {
    const opened: OpenedBin = { source: importSourceOfBytes('backup.rtb', bytes), name: 'backup.rtb', lastModified: 1_700_000_000_000 }
    if (native !== undefined) {
        opened.native = native
    }
    return opened
}

describe('the link on the verified file (T1, T2)', () => {
    test('T1 a content link on a plain file reaches verified.native (regression reproducer: the base drops it; a verification that never copies it fails)', async () => {
        const verified = await verifiedOf(pickedOf(plainBytes, LINK))
        expect(verified.native).toEqual(LINK)
    })

    test('T1 a plain file without a link carries none (compatibility guard, passes before and after)', async () => {
        const verified = await verifiedOf(pickedOf(plainBytes))
        expect(verified.native ?? null).toBeNull()
        const captured = await verifiedOf(pickedOf(plainBytes, null))
        expect(captured.native ?? null).toBeNull()
    })

    test('T2 a path link is never copied onto the plan (compatibility guard; a verification that copies every link fails it)', async () => {
        const verified = await verifiedOf(pickedOf(plainBytes, PATH_LINK))
        expect(verified.native ?? null).toBeNull()
    })

    test('T2 a sealed file with a content link carries the link and a handoff of the payload key; its twin carries the link only (guard for the new rule; M1 and MP9 fail it)', async () => {
        const sealed = await verifiedOf(pickedOf(goldenSealed(), LINK), GOLDEN_PASSWORD)
        expect(sealed.native).toEqual(LINK)
        const handoff = sealed.nativeSealed
        expect(handoff).toBeDefined()
        expect({ outer: handoff!.outerSize, header: handoff!.headerLen, chunk: handoff!.chunkSize, plain: handoff!.plainSize }).toEqual({ outer: 96661, header: 168, chunk: 4096, plain: 96109 })
        handoff!.wipe()
        const twin = await verifiedOf(pickedOf(goldenPlain(), LINK))
        expect(twin.native).toEqual(LINK)
        expect(twin.nativeSealed).toBeUndefined()
    })

    test('T2 a sealed file with a path link or no link carries neither the link nor a key (guard for the new rule; MP6 fails it)', async () => {
        const allocated: Uint8Array[] = []
        overrideNativeKeyAllocationForTests(() => {
            const storage = new Uint8Array(new ArrayBuffer(32))
            allocated.push(storage)
            return storage
        })
        try {
            for (const native of [PATH_LINK, undefined]) {
                const sealed = await verifiedOf(pickedOf(goldenSealed(), native), GOLDEN_PASSWORD)
                expect(sealed.native ?? null).toBeNull()
                expect(sealed.nativeSealed).toBeUndefined()
            }
            expect(allocated).toHaveLength(0)
        } finally {
            overrideNativeKeyAllocationForTests(null)
        }
    })
})

describe('the link through the picker entries and the router (T2, T3)', () => {
    test('T3 pickedRtbOf and pickedRtbOfSource keep the link (regression reproducer: the base builds a PickedRtb with none)', () => {
        const file = fileOf(plainBytes)
        expect(pickedRtbOf(file, LINK).native).toEqual(LINK)
        expect(pickedRtbOf(file).native).toBeUndefined()
        expect(pickedRtbOfSource(openedOf(plainBytes, LINK)).native).toEqual(LINK)
        expect(pickedRtbOfSource(openedOf(plainBytes)).native ?? null).toBeNull()
    })

    test('T3 the picker route forwards route.native into the run, with and without the card (regression reproducer: the base reads it in the .bin route only)', async () => {
        await routePickedBackup(fileOf(plainBytes), {}, { native: LINK })
        await routePickedBackup(fileOf(plainBytes), {}, { card: true, native: LINK })
        expect(seen.rtb.map((call) => call.picked.native)).toEqual([LINK, LINK])
    })

    test('T3 an armed pick that captured nothing forwards a null link (regression reproducer: the base builds no link field)', async () => {
        await routePickedBackup(fileOf(plainBytes), {}, { card: true, native: null })
        expect(seen.rtb[0].picked.native).toBeNull()
    })

    test('T3 the opened-file route forwards opened.native into the run (regression reproducer: the base drops it in pickedRtbOfSource)', async () => {
        await routeOpenedBackup(openedOf(plainBytes, LINK), {}, { card: true })
        await routeOpenedBackup(openedOf(plainBytes, LINK))
        expect(seen.rtb.map((call) => call.picked.native)).toEqual([LINK, LINK])
    })

    test('R9 a first-run picker route forwards the link and keeps firstRun (regression reproducer: the base strips the link)', async () => {
        await routePickedBackup(fileOf(plainBytes), {}, { firstRun: true, card: true, native: LINK })
        expect(seen.rtb).toHaveLength(1)
        expect(seen.rtb[0].picked.native).toEqual(LINK)
        expect(seen.rtb[0].run).toEqual({ firstRun: true, card: true })
    })

    test('R10 a first-run opened route forwards its link (regression reproducer, mechanism only: the base strips it; the desktop link is a path the copy ignores)', async () => {
        await routeOpenedBackup(openedOf(plainBytes, PATH_LINK), {}, { firstRun: true, card: true })
        expect(seen.rtb).toHaveLength(1)
        expect(seen.rtb[0].picked.native).toEqual(PATH_LINK)
        expect(seen.rtb[0].run).toEqual({ firstRun: true, card: true })
    })

    test('T2 the boot picker route without a captured link carries none (compatibility guard)', async () => {
        const target = {} as BootImportTarget
        await routeBootPickedBackup(fileOf(plainBytes), target)
        expect(seen.boot).toHaveLength(1)
        expect(seen.boot[0].native).toBeUndefined()
    })

    test('R11 the boot picker route forwards the captured link into the .rtb boot restore (regression reproducer: the base builds the PickedRtb with none)', async () => {
        const target = {} as BootImportTarget
        await routeBootPickedBackup(fileOf(plainBytes), target, {}, LINK)
        expect(seen.boot).toHaveLength(1)
        expect(seen.boot[0].native).toEqual(LINK)
    })

    test('R12 an armed boot pick that captured nothing forwards a null link (regression reproducer: the base builds none)', async () => {
        await routeBootPickedBackup(fileOf(plainBytes), {} as BootImportTarget, {}, null)
        expect(seen.boot[0].native).toBeNull()
    })
})
