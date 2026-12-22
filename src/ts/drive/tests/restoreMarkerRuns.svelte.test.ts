/**
 * Where the real `.rtb` restore stages set and clear the interrupted-restore marker (`restoreMarker.ts`): the copy
 * (`copyRtbEntries`) sets it after its refusals and before its first asset write; the page finish and the page shell clear it
 * at every reached end; a refused run owns nothing. Files are the product's own (`writeRtbFile`, `planOfBytes`,
 * `finishPlanOf`); the store is the in-memory byte store of the restore tests, injected as the page's store of kind `tauri`.
 * A memory store says nothing about the native store.
 *
 * Labels: every row is a post-fix behaviour test of the new set and clears (the pre-fix base writes no marker, so each row
 * would fail there); each names the scratch mutant it turns red on. The pre-fix reproducers are in
 * `restoreMarkerBoot.svelte.test.ts` and `rtbBootStaleJob.svelte.test.ts`, which do not import the new module.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { copyRtbEntries, type CopyEnd, type RtbCopyDeps, type RtbCopyPlan } from 'src/ts/drive/rtbRestoreCopy'
import { finishRtbRestore, type RtbFinishDeps, type RtbFinishLanded } from 'src/ts/drive/rtbRestoreFinish'
import { runRtbRestore } from 'src/ts/drive/rtbRestoreEntry'
import { markRestoreEnded, markRestoreStarted } from 'src/ts/drive/restoreMarker'
import { beginBusy, resetBusyActionsForTest, type BusyHandle } from 'src/ts/process/memory/busyActions'
import { injectAppStore } from 'src/ts/storage/store/appStore'
import { resetAssetDeleteHoldForTests } from 'src/ts/storage/assetDeleteHold'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { writeRtbFile } from './rtb/rtbRestoreFixtures'
import { finishPlanOf, MemoryByteStore, planOfBytes, sideFakes } from './rtb/rtbInstallFixtures'

const KEY = 'derived/restore-interrupted/restore.flag'
const HASH = `${'a1'.repeat(32)}.png`
const ASSET_BYTES = new TextEncoder().encode('a synthetic asset body')

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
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

let world: RtbWorld

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
})

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    resetBusyActionsForTest()
    resetAssetDeleteHoldForTests()
})

afterEach(() => {
    injectAppStore(null)
    resetBusyActionsForTest()
    resetAssetDeleteHoldForTests()
    vi.restoreAllMocks()
})

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text)
const never = (): Promise<never> => new Promise<never>(() => { })

async function planOf(): Promise<RtbCopyPlan> {
    const built = await writeRtbFile({ world, assets: { [HASH]: ASSET_BYTES } })
    return planOfBytes(built.bytes)
}

/** A store injected as the page's own, so the marker and the copy see the same files. */
function pageStore(store: MemoryByteStore = new MemoryByteStore()): MemoryByteStore {
    injectAppStore(store, 'tauri')
    return store
}

/** The copy with the page's own alerts and no pipeline; `deps` replaces any call. */
function copy(plan: RtbCopyPlan, busy: BusyHandle, store: MemoryByteStore, deps: Partial<RtbCopyDeps> = {}): Promise<CopyEnd> {
    return copyRtbEntries(plan, { busy }, {
        store: async () => store,
        createPipeline: async () => null,
        assetJobs: async () => false,
        nativeOffered: async () => false,
        error: () => { },
        wait: () => { },
        ...deps,
    })
}

describe('the copy sets the marker', () => {
    test('after the closer and before the first asset write; the copy itself never clears it (M1 set removed)', async () => {
        const store = pageStore()
        const plan = await planOf()
        const busy = beginBusy('backupLoad')
        const events: string[] = []
        const end = await copy(plan, busy, store, { closeEndedNative: async () => { events.push('closer') } })
        expect(end.kind).toBe('copied')
        const log = store.log.filter((entry) => entry.includes(KEY) || entry.includes(`assets/${HASH}`))
        expect(events).toEqual(['closer'])
        expect(log[0]).toBe(`write:${KEY}`)
        expect(log.slice(1).every((entry) => entry.includes(`assets/${HASH}`))).toBe(true)
        expect(store.files.has(KEY)).toBe(true)
        busy.end()
    })

    test('the closer runs after every refusal and before the set (M34 closer above the checks, M37 closer after the set is equivalent)', async () => {
        const store = pageStore()
        const plan = await planOf()
        const busy = beginBusy('backupLoad')
        const order: string[] = []
        store.write = ((realWrite) => async (key: string, bytes: Uint8Array, condition: Parameters<typeof realWrite>[2]) => {
            if (key === KEY) {
                order.push('set')
            }
            return realWrite(key, bytes, condition)
        })(store.write.bind(store))
        await copy(plan, busy, store, {
            refuseWhileBusy: () => { order.push('busy-check'); return false },
            assetJobs: async () => { order.push('rule-7'); return false },
            closeEndedNative: async () => { order.push('closer') },
        })
        expect(order).toEqual(['busy-check', 'rule-7', 'closer', 'set'])
        busy.end()
    })

    test.each([
        ['the busy entry refuses', { refuseWhileBusy: () => true }],
        ['rule 7 refuses (a native slot is copying)', { assetJobs: async () => true }],
    ] as const)('a run refused because %s sets nothing, closes nothing and writes nothing (M17 set above C0, M34)', async (_name, deps) => {
        const store = pageStore()
        const plan = await planOf()
        const busy = beginBusy('backupLoad')
        const closer = vi.fn(async () => { })
        const end = await copy(plan, busy, store, { ...deps, closeEndedNative: closer })
        expect(end.kind).toBe('stopped')
        expect(closer).not.toHaveBeenCalled()
        expect(store.log).toEqual([])
        busy.end()
    })

    test('a run refused while another run copies leaves that run\'s marker standing after its own end (M5 clear without the owner check)', async () => {
        const store = pageStore()
        const plan = await planOf()
        const first = beginBusy('backupLoad')
        // The first run sets its marker and never gets past its first asset write: the copy's own store hangs on assets.
        const hung = Object.create(store) as MemoryByteStore
        hung.write = () => never()
        hung.openWriter = () => ({ write: () => never(), finish: () => never(), abort: async () => { } }) as never
        void copy(plan, first, store, { store: async () => hung })
        await vi.waitFor(() => { expect(store.files.has(KEY)).toBe(true) })
        const second = beginBusy('backupLoad')
        // The real busy check refuses the second run, which then ends: it was never an owner.
        const end = await copy(await planOf(), second, store)
        expect(end.kind).toBe('stopped')
        await markRestoreEnded(second)
        expect(store.files.has(KEY)).toBe(true)
    })

    test('a set that fails does not stop the copy and leaves an older marker untouched when the run ends (M18 a failed set still owns)', async () => {
        const store = pageStore(new MemoryByteStore({ failWrite: (key) => key === KEY ? new Error('scratch: marker write failed') : null }, { [KEY]: bytesOf('older') }))
        const plan = await planOf()
        const busy = beginBusy('backupLoad')
        const end = await copy(plan, busy, store)
        expect(end.kind).toBe('copied')
        expect(store.files.get(`assets/${HASH}`)).toEqual(ASSET_BYTES)
        await markRestoreEnded(busy)
        expect(new TextDecoder().decode(store.files.get(KEY))).toBe('older')
        busy.end()
    })
})

const noFacts = (): RtbFinishLanded => ({ flushed: true, facts: { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }, staged: null })

describe('the page finish clears the marker of its own run', () => {
    async function finishOver(landed: RtbFinishLanded, deps: Partial<RtbFinishDeps>, sidesThrow = false): Promise<{ store: MemoryByteStore, seen: Record<string, boolean> }> {
        const store = pageStore()
        const busy = beginBusy('backupLoad')
        await markRestoreStarted(busy)
        expect(store.files.has(KEY)).toBe(true)
        const seen: Record<string, boolean> = {}
        const built = await writeRtbFile({ world })
        const plan = await finishPlanOf(built.bytes)
        // A plan whose side list cannot be read: the side data throws before the try path reaches its clear.
        const used = sidesThrow ? { ...plan, get side(): never { throw new Error('scratch: side data unreadable') } } : plan
        await finishRtbRestore(used, { busy, release: async () => { } }, landed, {
            sideBackends: sideFakes().backends,
            notice: async (text) => { seen[`notice:${text}`] = store.files.has(KEY) },
            wait: (text) => { seen[`wait:${text}`] = store.files.has(KEY) },
            markReload: () => { seen.markReload = store.files.has(KEY) },
            reload: async () => { seen.reload = store.files.has(KEY) },
            ...deps,
        })
        busy.end()
        return { store, seen }
    }

    test('before the first notice, so a notice that never closes cannot keep it (M2 clear after the notices)', async () => {
        const { store, seen } = await finishOver({ ...noFacts(), flushed: false }, {})
        expect(seen[`notice:${language.store2ImportNotFlushed}`]).toBe(false)
        expect(store.files.has(KEY)).toBe(false)
    })

    test('before the reload mark when nothing is noticed (M2 clear not awaited)', async () => {
        const { store, seen } = await finishOver(noFacts(), {})
        expect(seen.markReload).toBe(false)
        expect(seen.reload).toBe(false)
        expect(store.files.has(KEY)).toBe(false)
    })

    test('in the catch when the side data throws, before the saved-but-reload text (M3 no catch clear)', async () => {
        const { store, seen } = await finishOver(noFacts(), {}, true)
        expect(seen[`wait:${language.restoreSavedReloadOrRestart}`]).toBe(false)
        expect(store.files.has(KEY)).toBe(false)
    })

    test('a reload that throws after the clear leaves no marker either', async () => {
        const { store, seen } = await finishOver(noFacts(), { reload: async () => { throw new Error('scratch: reload failed') } })
        expect(seen[`wait:${language.restoreSavedReloadOrRestart}`]).toBe(false)
        expect(store.files.has(KEY)).toBe(false)
    })
})

describe('the page shell clears the marker at every other end', () => {
    test('a run that set the marker and ended without landing clears it before its entry ends (M3 no finally clear)', async () => {
        const store = pageStore()
        const picked = { name: 'backup.rtb', size: 0, lastModified: 0, source: undefined as never }
        let busyAtEnd: boolean | null = null
        const entryEnded: string[] = []
        await runRtbRestore(picked, {
            beginBusy: () => {
                const busy = beginBusy('backupLoad')
                const end = busy.end.bind(busy)
                busy.end = () => { entryEnded.push(`end:marker=${store.files.has(KEY)}`); end() }
                return busy
            },
            settled: async () => { },
            prepare: async (_picked, busy) => {
                await markRestoreStarted(busy)
                busyAtEnd = store.files.has(KEY)
                return { kind: 'ended', outcome: 'failed', cause: 'write-failed' } as never
            },
            wait: () => { },
        })
        expect(busyAtEnd).toBe(true)
        expect(entryEnded).toEqual(['end:marker=false'])
        expect(store.files.has(KEY)).toBe(false)
    })
})
