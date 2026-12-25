/**
 * The native route of the `.rtb` restore copy stage (`copyRtbEntries`, #2505 S3): the decision between the native and the
 * in-page copy, rule 7 (no asset copy starts while either native slot is `copying`), the mapping of the driver's results onto
 * `CopyEnd`, and the order of pipeline creation. Files are the product's own (`writeRtbFile`, `planOfBytes`); the commands are
 * the TypeScript fake of `native_rtb_restore_*`, which is a model of Rust and no evidence about the native side (the device
 * rows and the `src-tauri` tests cover that).
 *
 * Labels: T4, T5, T7, T11, T12, T14, T15, T16 and the refused rows of T19 are regression reproducers (on the base the copy
 * ignores the content link and rule 7, so the native commands are never sent and `copied` ends the run). T10 and the proceed
 * rows of T19 are guards that pass before and after.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const harness = vi.hoisted(() => import('./nativeRtbRestoreFake').then((module) => module.createNativeRtbRestoreFake(new Map<string, Uint8Array>())))
// Every native command the page sent (short name), the pipeline creation and the copy's own notes, in order.
const events = vi.hoisted(() => [] as string[])
const probe = vi.hoisted(() => ({ busy: (): boolean => false, busyAtCall: [] as { command: string, busy: boolean }[] }))

vi.mock('@tauri-apps/api/core', async () => {
    const made = await harness
    return {
        invoke: async (command: string, args?: unknown) => {
            const record = (args ?? {}) as Record<string, unknown>
            // The measurement recorder of a test build sends its own commands; they are no native job traffic.
            if (!made.handles(command)) {
                return undefined
            }
            events.push(command.startsWith('native_rtb_restore_') ? `native:${command.slice('native_rtb_restore_'.length)}` : command)
            probe.busyAtCall.push({ command, busy: probe.busy() })
            return made.invoke(command, record)
        },
    }
})

// False while the modules load (the desktop window is only created when the platform is Tauri at import); each test sets it.
const platformBox = vi.hoisted(() => ({ tauri: false }))
vi.mock('src/ts/platform', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/platform')>()),
    get isTauri() { return platformBox.tauri },
}))

const alerts = vi.hoisted(() => ({ normal: [] as string[] }))
vi.mock('src/ts/alert', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/alert')>()),
    alertNormal: (text: string) => { alerts.normal.push(text) },
}))

const cardBox = vi.hoisted(() => ({ opened: 0 }))
vi.mock('src/ts/drive/restoreProgress', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/drive/restoreProgress')>()),
    nativeReattachCardDef: () => ({}),
    cardRestoreProgress: () => {
        cardBox.opened += 1
        return { bytes: () => { }, leave: () => { } }
    },
}))

// The pipeline mode the real `nativeOffered` default reads.
const modeBox = vi.hoisted(() => ({ mode: 'raw' as 'raw' | 'b64' | 'none' }))
vi.mock('src/ts/drive/backuplocal', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/drive/backuplocal')>()),
    restoreAssetPipelineMode: async () => modeBox.mode,
}))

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

import { language } from 'src/lang'
import { listAssetsWrittenThisPage } from 'src/ts/globalApi.svelte'
import { beginBusy, isBusy, resetBusyActionsForTest, type BusyHandle } from 'src/ts/process/memory/busyActions'
import { assetEntryName } from 'src/ts/drive/rtb/assetName'
import { copyRtbEntries, withCopiedKept, type CopyEnd, type RtbAssetPipeline, type RtbCopyDeps, type RtbCopyPlan } from 'src/ts/drive/rtbRestoreCopy'
import { runRtbRestore, type RtbRestoreDeps } from 'src/ts/drive/rtbRestoreEntry'
import type { RtbInstallEnd } from 'src/ts/drive/rtbRestoreInstall'
import { verifyAndConfirm, type PickedRtb } from 'src/ts/drive/rtbRestorePlan'
import { importSourceOfBytes } from 'src/ts/importSource'
import { verifyRtb } from 'src/ts/drive/rtb/rtbVerify'
import { prepareSeal } from 'src/ts/drive/rtb/sealed/sealWriter'
import { overrideNativeKeyAllocationForTests } from 'src/ts/drive/rtb/sealed/nativeKeyHandoff'
import { nativeRestoreJobActive, setNativeRestoreJob } from 'src/ts/drive/nativeRestoreFlag'
import { overrideNativeRtbPollSleepForTests, type NativeContentLink } from 'src/ts/drive/nativeRtbRestore'
import { holdAssetDeletion, resetAssetDeleteHoldForTests } from 'src/ts/storage/assetDeleteHold'
import { StoreInvalidKeyError } from 'src/ts/storage/store/errors'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { inlayFixture, repackRtb, writeRtbFile, type InlayFixture } from './rtb/rtbRestoreFixtures'
import { MemoryByteStore, planOfBytes, type PlanOptions } from './rtb/rtbInstallFixtures'
import type { NativeRtbRestoreFake, RestoreFakeItem } from './nativeRtbRestoreFake'

probe.busy = () => isBusy()

const URI = 'content://example.invalid/document/restore-1'
const LINK: NativeContentLink = { kind: 'contentUri', uri: URI }
const encoder = new TextEncoder()
const INLAY_A = '0123abcd-0123-4123-a123-0123456789ab'
const HASH = `${'a1'.repeat(32)}.png`
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
const cmd = (name: string): string => `native_rtb_restore_${name}`

let fake: NativeRtbRestoreFake
let world: RtbWorld

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
})

beforeEach(async () => {
    fake = await harness
    fake.reset()
    fake.files.clear()
    events.length = 0
    probe.busyAtCall.length = 0
    cardBox.opened = 0
    alerts.normal.length = 0
    modeBox.mode = 'raw'
    platformBox.tauri = true
    resetBusyActionsForTest()
    setNativeRestoreJob(false)
    resetAssetDeleteHoldForTests()
    overrideNativeRtbPollSleepForTests(tick)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    try {
        await vi.waitFor(() => { expect(isBusy()).toBe(false) })
    } catch {
        // A test that leaves a follower holding its entry asserted that; the next test resets the entries.
    }
    overrideNativeRtbPollSleepForTests(null)
    resetAssetDeleteHoldForTests()
    vi.restoreAllMocks()
})

interface Arranged {
    bytes: Uint8Array
    plan: RtbCopyPlan
    keys: string[]
}

interface ArrangeOptions {
    inlays?: readonly InlayFixture[]
    planOptions?: PlanOptions
    /** `false` leaves the plan without a content link. */
    link?: boolean
    /** Replaces the file bytes after they were written (a repacked file). */
    repack?: (bytes: Uint8Array) => Promise<Uint8Array>
}

async function arrange(assets: Record<string, string>, options: ArrangeOptions = {}): Promise<Arranged> {
    const bodies: Record<string, Uint8Array> = {}
    for (const [name, text] of Object.entries(assets)) {
        bodies[name] = encoder.encode(text)
    }
    const built = await writeRtbFile({ world, assets: bodies, inlays: options.inlays ?? [] })
    const bytes = options.repack === undefined ? built.bytes : await options.repack(built.bytes)
    const plan = await planOfBytes(bytes, options.planOptions)
    fake.sources.set(URI, bytes)
    return { bytes, plan: options.link === false ? plan : { ...plan, native: LINK }, keys: Object.keys(assets).map((name) => `assets/${name}`) }
}

interface Run {
    end: CopyEnd
    store: MemoryByteStore
    errors: string[]
    adds: string[]
    progress: { done: number, total: number }[]
    pipelines: number
    /** Whether an entry other than the restore's own was held the moment the copy returned. */
    otherHeldAtReturn: boolean
}

interface RunOptions {
    store?: MemoryByteStore
    deps?: Partial<RtbCopyDeps>
    /** Leaves `nativeOffered` to the copy's own default. */
    realOffered?: true
}

function pipelineOf(adds: string[], store: MemoryByteStore): RtbAssetPipeline {
    return {
        batchBytes: 1 << 20,
        failure: null,
        add: async (entry) => {
            adds.push(entry.key)
            await store.write(entry.key, entry.data, 'unconditional')
        },
        drain: async () => { },
        invalidAssets: () => [],
        stopStreams: () => { },
    }
}

/** Runs the copy with every real default except the page's alerts, the store and the pipeline; the busy and rule-7 checks are the real ones. */
async function run(a: Arranged, options: RunOptions = {}): Promise<Run> {
    const store = options.store ?? new MemoryByteStore()
    const busy = beginBusy('backupLoad')
    const errors: string[] = []
    const adds: string[] = []
    const progress: { done: number, total: number }[] = []
    let pipelines = 0
    try {
        const deps: Partial<RtbCopyDeps> = {
            store: async () => store,
            createPipeline: async () => {
                pipelines += 1
                events.push('pipeline')
                return pipelineOf(adds, store)
            },
            nativeOffered: async () => true,
            error: (text) => { errors.push(text) },
            wait: () => { },
            bytes: (done, total) => { progress.push({ done, total }) },
            ...options.deps,
        }
        if (options.realOffered === true) {
            delete deps.nativeOffered
        }
        const end = await copyRtbEntries(a.plan, { busy }, deps)
        return { end, store, errors, adds, progress, pipelines, otherHeldAtReturn: isBusy({ except: busy }) }
    } finally {
        busy.end()
    }
}

const stoppedOf = (end: CopyEnd) => {
    if (end.kind !== 'stopped') {
        throw new Error('the copy did not stop')
    }
    return end
}

const copiedOf = (end: CopyEnd) => {
    if (end.kind !== 'copied') {
        throw new Error(`the copy ended ${end.kind} (${end.kind === 'stopped' ? end.cause : ''})`)
    }
    return end
}

const sent = (name: string) => fake.calls.filter((call) => call.command === cmd(name))
const nativeCommandsSent = (): string[] => fake.calls.map((call) => call.command).filter((command) => command !== 'native_rtb_restore_status' && command !== 'native_import_status')
const noStoreCalls = (store: MemoryByteStore): void => { expect(store.log).toEqual([]) }

async function followerGone(): Promise<void> {
    await vi.waitFor(() => {
        expect(isBusy()).toBe(false)
        expect(nativeRestoreJobActive()).toBe(false)
    })
}

describe('the native route (T4, T5, T7)', () => {
    test('T4 the file is opened by its link with its size, Rust writes the assets, the pipeline gets no add and is made after the native end', async () => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbbbb', 'three.png': 'cc' })
        const r = await run(a)
        const facts = copiedOf(r.end).facts
        const opens = sent('open_uri')
        expect(opens).toHaveLength(1)
        expect(opens[0].args).toEqual({ uri: URI, expectedSize: a.bytes.length })
        expect(r.adds).toEqual([])
        expect(facts.assetsWritten).toBe(3)
        expect([...fake.files.keys()].sort()).toEqual([...a.keys].sort())
        expect(r.store.files.size).toBe(0)
        expect(events.indexOf('pipeline')).toBeGreaterThan(events.indexOf('native:close'))
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('T4 the keys are noted and the deletion in flight settles before the first start', async () => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbbbb' })
        let finishDelete: () => void = () => undefined
        const pending = holdAssetDeletion(() => new Promise<void>((resolve) => { finishDelete = resolve }))
        const running = run(a)
        try {
            await vi.waitFor(() => { expect(sent('plan').length).toBeGreaterThan(0) })
            await new Promise((resolve) => setTimeout(resolve, 20))
            expect(sent('start')).toHaveLength(0)
            for (const key of a.keys) {
                expect(listAssetsWrittenThisPage()).toContain(key)
            }
        } finally {
            finishDelete()
        }
        await pending
        copiedOf((await running).end)
        expect(sent('start')).toHaveLength(1)
    })

    test('T5 parity: hash-present, mode-1 equal and different, a fold pair, an invalid key and an inlay give the same bytes and the same facts as the in-page copy', async () => {
        const SAME = 'same.png'
        const CHANGED = 'sub/changed.png'
        const assets = {
            [HASH]: 'hash-body', [SAME]: 'literal-body', [CHANGED]: 'banner-body', 'Fold.png': 'upper', 'fold.png': 'lower', 'bad.png': 'rejected', 'new.png': 'fresh',
        }
        const inlay = inlayFixture(INLAY_A, 'an inlay body')
        const seeds: Record<string, Uint8Array> = {
            [`assets/${HASH}`]: encoder.encode('hash-body'), [`assets/${SAME}`]: encoder.encode('literal-body'), [`assets/${CHANGED}`]: encoder.encode('BANNER-BODY'),
        }
        const listing = { kind: 'tauri-sized' as const, items: [{ key: `assets/${HASH}`, size: 9 }, { key: `assets/${SAME}`, size: 12 }, { key: `assets/${CHANGED}`, size: 11 }] }
        const viaJs = await arrange(assets, { inlays: [inlay], planOptions: { listing }, link: false })
        const jsStore = new MemoryByteStore({ failWrite: (key) => key === 'assets/bad.png' ? new StoreInvalidKeyError(key, 'refused') : null }, seeds)
        const js = copiedOf((await run(viaJs, { store: jsStore })).end).facts
        expect(sent('open_uri')).toHaveLength(0)

        const viaNative = await arrange(assets, { inlays: [inlay], planOptions: { listing } })
        for (const [key, bytes] of Object.entries(seeds)) {
            fake.files.set(key, bytes.slice())
        }
        fake.ctl.invalidKeys.add('assets/bad.png')
        const nativeStore = new MemoryByteStore()
        const native = copiedOf((await run(viaNative, { store: nativeStore })).end).facts

        expect(sent('open_uri')).toHaveLength(1)
        const jsAssets = new Map([...jsStore.files].filter(([key]) => key.startsWith('assets/')))
        expect(new Map([...fake.files])).toEqual(jsAssets)
        // An inlay body's key ends in a per-write suffix; the inlay's own names are what must match.
        const inlayKeys = (store: MemoryByteStore) => [...store.files.keys()].filter((key) => !key.startsWith('assets/')).map((key) => key.replace(/\.[0-9a-f]{16}$/, '')).sort()
        expect(inlayKeys(nativeStore)).toEqual(inlayKeys(jsStore))
        expect(inlayKeys(nativeStore)).toHaveLength(2)
        expect(native.assetsWritten).toBe(js.assetsWritten)
        expect(native.assetsPresent).toBe(js.assetsPresent)
        expect(native.assetsPresent).toBeGreaterThanOrEqual(2)
        expect(native.inlays.written).toBe(js.inlays.written)
        expect(native.inlays.written).toBe(1)
        const sorted = (items: readonly { name: string, reason: string }[]) => [...items].sort((x, y) => x.name.localeCompare(y.name))
        expect(sorted(native.skippedAssets)).toEqual(sorted(js.skippedAssets))
        // The name is the unescaped key without its folder.
        expect(native.skippedAssets).toEqual([{ name: 'bad.png', reason: 'invalidName' }])
    })

    test('T7 a mode-1 entry above the chunk bound is planned as mode 0 and one within it keeps mode 1', async () => {
        const assets = { 'tiny.png': 'abc', 'large.png': 'abcdefgh' }
        const listing = { kind: 'tauri-sized' as const, items: [{ key: 'assets/tiny.png', size: 3 }, { key: 'assets/large.png', size: 8 }] }
        const a = await arrange(assets, { planOptions: { listing } })
        expect([...a.plan.assets.mode]).toEqual([1, 1])
        fake.files.set('assets/tiny.png', encoder.encode('abc'))
        fake.files.set('assets/large.png', encoder.encode('abcdefgh'))
        const r = await run(a, { deps: { chunkMax: 4 } })
        copiedOf(r.end)
        const items = fake.planned.flat()
        expect(Object.fromEntries(items.map((item) => [item.key, item.mode]))).toEqual({ 'assets/tiny.png': 1, 'assets/large.png': 0 })
    })

    test('T4 progress never decreases, stays within the asset bytes until the native end and ends at the total with the inlays', async () => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbbbb' }, { inlays: [inlayFixture(INLAY_A, 'an inlay body')] })
        const assetBytes = a.plan.assets.copyBytes
        fake.ctl.copyingPolls = 3
        fake.ctl.samples = [1, 4, 2, 9999]
        const r = await run(a)
        copiedOf(r.end)
        expect(sent('start')).toHaveLength(1)
        const done = r.progress.map((row) => row.done)
        expect(done.length).toBeGreaterThan(2)
        for (let n = 1; n < done.length; n++) {
            expect(done[n]).toBeGreaterThanOrEqual(done[n - 1])
        }
        const firstTop = done.indexOf(assetBytes)
        expect(firstTop).toBeGreaterThanOrEqual(0)
        expect(done.slice(0, firstTop).every((value) => value <= assetBytes)).toBe(true)
        const total = assetBytes + a.plan.inlays.copyBytes
        expect(done[done.length - 1]).toBe(total)
        expect(r.progress.every((row) => row.total === total)).toBe(true)
    })
})

describe('the decision (T10)', () => {
    async function noNative(a: Arranged, options: RunOptions = {}): Promise<Run> {
        const r = await run(a, options)
        expect(nativeCommandsSent()).toEqual([])
        return r
    }

    test('T10 check 1: no link, or a path link, runs the in-page copy with no native call (guard)', async () => {
        const without = await arrange({ 'one.png': 'aaaa' }, { link: false })
        const r = await noNative(without)
        copiedOf(r.end)
        expect(r.adds).toEqual(['assets/one.png'])
        const viaPath = await arrange({ 'two.png': 'bbbb' })
        const path: RtbCopyPlan = { ...viaPath.plan, native: { kind: 'path', path: '/data/user/0/example/files/backup.rtb' } }
        expect((await noNative({ ...viaPath, plan: path })).adds).toEqual(['assets/two.png'])
    })

    test('T10 check 2: a Node plan (an asset limit) runs the in-page copy (guard)', async () => {
        const a = await arrange({ 'one.png': 'aaaa' }, { planOptions: { node: { assetLimit: 1 << 20, inlayLimit: 1 << 20 } } })
        expect(a.plan.assets.limit).not.toBeNull()
        const r = await noNative(a)
        expect(r.adds).toEqual(['assets/one.png'])
    })

    test('T10 check 3: nativeOffered false runs the in-page copy (guard)', async () => {
        const a = await arrange({ 'one.png': 'aaaa' })
        const r = await noNative(a, { deps: { nativeOffered: async () => false } })
        expect(r.adds).toEqual(['assets/one.png'])
    })

    test('T10 check 3 with the real default: the pipeline mode none keeps the copy in the page, another mode offers the native route (guard)', async () => {
        const a = await arrange({ 'one.png': 'aaaa' })
        modeBox.mode = 'none'
        const refused = await noNative(a, { realOffered: true })
        expect(refused.adds).toEqual(['assets/one.png'])
        fake.reset()
        fake.sources.set(URI, a.bytes)
        modeBox.mode = 'b64'
        const offered = await run(a, { realOffered: true })
        copiedOf(offered.end)
        expect(sent('open_uri')).toHaveLength(1)
        expect(offered.adds).toEqual([])
    })

    test('T10 check 4: no asset to copy runs the in-page copy (guard)', async () => {
        const a = await arrange({})
        expect(a.plan.assets.copy.length).toBe(0)
        copiedOf((await noNative(a)).end)
    })

    test('NR-DEF-T1 T10 check 5: a deflated asset runs the native copy (reproducer: the gate declined every deflated asset)', async () => {
        const name = assetEntryName('z.png')
        const a = await arrange({ 'plain.png': 'abcd' }, { repack: (bytes) => repackRtb(bytes, { add: [{ name, bytes: encoder.encode('z'.repeat(400)), method: 8 }] }) })
        const deflated = [...a.plan.assets.copy].map((i) => a.plan.index.entry(i)).filter((entry) => entry.compressedSize !== entry.uncompressedSize)
        expect(deflated.length).toBe(1)
        const r = await run(a)
        copiedOf(r.end)
        expect(sent('open_uri')).toHaveLength(1)
        const planned = sent('plan').flatMap((call) => call.args.entries as RestoreFakeItem[])
        const z = planned.find((item) => item.key === 'assets/z.png')
        expect(z?.method).toBe(8)
        expect(z!.compressedSize).toBeLessThan(z!.size)
        expect(r.adds).toEqual([])
        expect(fake.files.get('assets/z.png')).toEqual(encoder.encode('z'.repeat(400)))
        expect(fake.files.get('assets/plain.png')).toEqual(encoder.encode('abcd'))
    })
})

describe('the tone of the copy', () => {
    const toneSpy = () => vi.fn<RtbCopyDeps['playToneForPageCopy']>(() => { events.push('tone') })

    test('a native copy that ends done does not ask for the tone (guard)', async () => {
        const a = await arrange({ 'one.png': 'aaaa' })
        const play = toneSpy()
        copiedOf((await run(a, { deps: { playToneForPageCopy: play } })).end)
        expect(sent('open_uri')).toHaveLength(1)
        expect(play).not.toHaveBeenCalled()
    })

    test('a native fallback asks once, after the native refusal and before the first asset is added (reproducer)', async () => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbb' })
        fake.ctl.fail(cmd('open_uri'), 1, 'refused-target: scratch')
        const store = new MemoryByteStore()
        const writesAtCall: number[] = []
        const play = vi.fn<RtbCopyDeps['playToneForPageCopy']>(() => {
            events.push('tone')
            writesAtCall.push(store.log.length)
        })
        const r = await run(a, { store, deps: { playToneForPageCopy: play } })
        copiedOf(r.end)
        expect(r.adds).toHaveLength(2)
        expect(play).toHaveBeenCalledTimes(1)
        expect(writesAtCall).toEqual([0])
        expect(events.indexOf('tone')).toBeGreaterThan(events.indexOf('native:open_uri'))
    })
})

describe('refusals and the pipeline order (T11)', () => {
    test('T11 an open refused as fallback runs the in-page copy, and the pipeline is made only then', async () => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbb' })
        fake.ctl.fail(cmd('open_uri'), 1, 'refused-target: scratch')
        const r = await run(a)
        copiedOf(r.end)
        expect(r.adds.sort()).toEqual(a.keys.slice().sort())
        expect(events).toContain('native:open_uri')
        expect(events.indexOf('pipeline')).toBeGreaterThan(events.indexOf('native:open_uri'))
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test.each([
        ['a plan refused as unsupported', cmd('plan'), 'unsupported'],
        ['a start refused as badPlan', cmd('start'), 'badPlan'],
    ])('T11 %s with a close that answers closed runs the in-page copy only after the close', async (_name, command, text) => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbb' })
        fake.ctl.fail(command, 1, text)
        const r = await run(a)
        copiedOf(r.end)
        expect(r.adds.sort()).toEqual(a.keys.slice().sort())
        expect(events.indexOf('native:close')).toBeGreaterThanOrEqual(0)
        expect(events.indexOf('pipeline')).toBeGreaterThan(events.indexOf('native:close'))
        expect(fake.startedCount).toBe(0)
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test.each([
        ['plan', 'unsupported', 'busy'],
        ['plan', 'unsupported', 'internal: scratch'],
        ['start', 'badPlan', 'busy'],
        ['start', 'badPlan', 'internal: scratch'],
    ])('T11 a %s refused as %s whose close then answers %s: busy, nothing replaced, no pipeline, no store call, and the follower already holds the page busy at return', async (command, refusal, closeText) => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbb' })
        fake.ctl.fail(cmd(command), 1, refusal)
        fake.ctl.fail(cmd('close'), 1, closeText)
        // Rule 7's read is status call 1; the follower's first poll is call 2.
        const held = fake.ctl.hold(cmd('status'), 2)
        let r: Run
        try {
            r = await run(a)
            expect(r.otherHeldAtReturn).toBe(true)
            expect(nativeRestoreJobActive()).toBe(true)
        } finally {
            held.release()
        }
        const end = stoppedOf(r.end)
        expect(end.outcome).toBe('nothing-replaced')
        expect(end.cause).toBe('busy')
        expect(r.errors).toEqual([language.backupLoadWorkInProgress])
        expect(r.pipelines).toBe(0)
        expect(r.adds).toEqual([])
        noStoreCalls(r.store)
        expect(cardBox.opened).toBe(0)
        expect(alerts.normal).toEqual([])
        await followerGone()
        expect(alerts.normal).toEqual([])
        expect(cardBox.opened).toBe(0)
    })
})

describe('the mapping of the native results (T12)', () => {
    async function ended(setup: () => void, assets: Record<string, string> = { 'one.png': 'aaaa', 'two.png': 'bbbb' }): Promise<{ r: Run, a: Arranged }> {
        const a = await arrange(assets, { inlays: [inlayFixture(INLAY_A, 'an inlay body')] })
        setup()
        return { r: await run(a), a }
    }

    function expectBusyStop(r: Run): void {
        const end = stoppedOf(r.end)
        expect([end.outcome, end.cause, end.shown]).toEqual(['nothing-replaced', 'busy', true])
        expect(r.errors).toEqual([language.backupLoadWorkInProgress])
        expect(r.pipelines).toBe(0)
        noStoreCalls(r.store)
    }

    test('T12 an open that answers busy stops busy, nothing replaced', async () => {
        const { r } = await ended(() => fake.ctl.fail(cmd('open_uri'), 1, 'busy'))
        expectBusyStop(r)
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('T12 a start that answers busy stops busy, closes the job and leaves the flag false', async () => {
        const { r } = await ended(() => fake.ctl.fail(cmd('start'), 1, 'busy'))
        expectBusyStop(r)
        expect(events).toContain('native:close')
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test.each([
        ['a start that finds the file changed', () => { fake.ctl.startRefuse = 'changed' }],
        ['a start that cannot read the source', () => { fake.ctl.startRefuse = 'sourceRead' }],
        ['a copy that ends changed', () => { fake.ctl.terminal = 'changed' }],
        ['a copy that ends sourceRead', () => { fake.ctl.terminal = 'sourceRead' }],
    ])('T12 %s: could not read, the file changed text, no copied-kept line', async (_name, setup) => {
        const { r } = await ended(setup)
        const end = stoppedOf(r.end)
        expect([end.outcome, end.cause]).toEqual(['nothing-replaced', 'could-not-read'])
        expect(r.errors).toEqual([language.backupFileChangedWhileReading])
        expect(r.pipelines).toBe(0)
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('T12 a copy that ends corrupt: damaged text with the copied-kept line', async () => {
        const { r } = await ended(() => { fake.ctl.terminal = 'corrupt' })
        const end = stoppedOf(r.end)
        expect([end.outcome, end.cause]).toEqual(['nothing-replaced', 'corrupt-entry'])
        expect(r.errors).toEqual([withCopiedKept(language.rtbRestoreDamaged)])
        expect(r.pipelines).toBe(0)
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test.each([['failed'], ['aborted']] as const)('T12 a copy that ends %s ends failed with the write-failed text, the job closed and no inlay written', async (terminal) => {
        const { r } = await ended(() => { fake.ctl.terminal = terminal })
        const end = stoppedOf(r.end)
        expect([end.outcome, end.cause]).toEqual(['failed', 'write-failed'])
        expect(r.errors).toEqual([language.restoreWriteFailed])
        expect(r.pipelines).toBe(0)
        noStoreCalls(r.store)
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test.each([
        ['plan', 'noJob'],
        ['plan', 'badState'],
        ['start', 'noJob'],
        ['start', 'badState'],
    ])('T12 a %s that answers %s ends failed after a close, with no in-page asset write', async (command, text) => {
        const { r } = await ended(() => fake.ctl.fail(cmd(command), 1, text))
        const end = stoppedOf(r.end)
        expect([end.outcome, end.cause]).toEqual(['failed', 'write-failed'])
        expect(r.errors).toEqual([language.restoreWriteFailed])
        expect(r.pipelines).toBe(0)
        expect(r.adds).toEqual([])
        noStoreCalls(r.store)
        expect(events).toContain('native:close')
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('T12 a flush that failed in Rust warns and does not stop the copy', async () => {
        const a = await arrange({ 'one.png': 'aaaa' })
        // Status call 1 is rule 7's read; call 2 is the driver's terminal poll.
        fake.ctl.reply(cmd('status'), 2, (): Record<string, unknown> => ({
            job: 'x', state: 'done', size: 1, plannedBytes: 4, counts: { written: 1, present: 0, invalid: 0 }, bytes: 4, invalid: [], invalidNext: null, flushFailed: true,
        }))
        // The scripted reply stands for the terminal poll; the real close that follows needs a job in the slot.
        fake.ctl.reply(cmd('close'), 1, null)
        const warn = vi.spyOn(console, 'warn')
        const r = await run(a)
        copiedOf(r.end)
        expect(warn).toHaveBeenCalled()
    })
})

describe('the C1d count check (T15)', () => {
    test('T15 counts that do not cover the plan end failed, with no inlay written', async () => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbb' }, { inlays: [inlayFixture(INLAY_A, 'an inlay body')] })
        fake.ctl.countSkew = 1
        const r = await run(a)
        const end = stoppedOf(r.end)
        expect([end.outcome, end.cause]).toEqual(['failed', 'write-failed'])
        noStoreCalls(r.store)
        expect(nativeRestoreJobActive()).toBe(false)
    })
})

describe('the handover (T14)', () => {
    test('T14 a terminal job whose close answers busy ends failed, and the follower owns the flag and the page busy at return, shows nothing and closes the job later', async () => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbb' }, { inlays: [inlayFixture(INLAY_A, 'an inlay body')] })
        fake.ctl.fail(cmd('close'), 1, 'busy')
        // Rule 7's read is status call 1 and the driver's own read is call 2; the follower's first poll is call 3.
        const held = fake.ctl.hold(cmd('status'), 3)
        let r: Run
        try {
            r = await run(a)
            expect(r.otherHeldAtReturn).toBe(true)
            expect(nativeRestoreJobActive()).toBe(true)
        } finally {
            held.release()
        }
        const end = stoppedOf(r.end)
        expect([end.outcome, end.cause]).toEqual(['failed', 'write-failed'])
        expect(r.errors).toEqual([language.restoreWriteFailed])
        noStoreCalls(r.store)
        expect(r.pipelines).toBe(0)
        await followerGone()
        expect(sent('close').length).toBe(2)
        expect(fake.slotState()).toBe('none')
        expect(cardBox.opened).toBe(0)
        expect(alerts.normal).toEqual([])
    })
})

describe('backupLoad across the copy (T16)', () => {
    test('T16 through the restore shell, backupLoad is held at every poll and at the close, and the install runs only after the close', async () => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbb' })
        fake.ctl.copyingPolls = 3
        fake.ctl.samples = [2, 4, 6]
        const store = new MemoryByteStore()
        // The shell only passes the plan and the hold from `prepare` to `install`; the copy reads the part of the plan it needs.
        const picked = { name: 'backup.rtb', size: a.bytes.length, lastModified: 0 } as unknown as PickedRtb
        const deps: Partial<RtbRestoreDeps> = {
            settled: async () => { },
            prepare: async (_picked, busy) => ({ kind: 'ready', plan: a.plan, hold: { busy } }) as unknown as Awaited<ReturnType<RtbRestoreDeps['prepare']>>,
            install: async (plan, hold): Promise<RtbInstallEnd> => {
                const end = await copyRtbEntries(plan, hold, {
                    store: async () => store, createPipeline: async () => null, nativeOffered: async () => true, error: () => { }, wait: () => { },
                })
                events.push('installed')
                if (end.kind !== 'copied') {
                    return { kind: 'stopped', outcome: end.outcome, cause: 'write-failed', facts: end.facts }
                }
                return { kind: 'landed', flushed: undefined, facts: end.facts, staged: null }
            },
            finish: async () => { },
        }
        const result = await runRtbRestore(picked, deps)
        expect(result).toEqual({ outcome: 'committed', cause: null })
        const polls = probe.busyAtCall.filter((row) => row.command === cmd('status') || row.command === cmd('close'))
        expect(polls.length).toBeGreaterThanOrEqual(5)
        expect(polls.every((row) => row.busy)).toBe(true)
        expect(events.indexOf('native:close')).toBeGreaterThanOrEqual(0)
        expect(events.indexOf('installed')).toBeGreaterThan(events.lastIndexOf('native:close'))
    })
})

describe('rule 7 at C0 (T19)', () => {
    async function plain(): Promise<Arranged> {
        return await arrange({ 'one.png': 'aaaa' }, { link: false })
    }

    interface Refusal {
        label: string
        arm: () => void
    }

    const refused: Refusal[] = [
        { label: 'the restore slot is copying', arm: () => fake.ctl.reply(cmd('status'), 1, { state: 'copying' }) },
        { label: 'the import slot is copying', arm: () => { fake.ctl.importStatus = { state: 'copying' } } },
        { label: 'the restore status rejects badReply', arm: () => fake.ctl.fail(cmd('status'), 1, 'badReply') },
        { label: 'the restore status rejects with transport text', arm: () => fake.ctl.fail(cmd('status'), 1, 'transport error: the channel closed') },
        { label: 'the import status rejects', arm: () => fake.ctl.fail('native_import_status', 1, 'internal: scratch') },
        { label: 'the restore status answers {}', arm: () => fake.ctl.reply(cmd('status'), 1, {}) },
        { label: 'the restore status answers null', arm: () => fake.ctl.reply(cmd('status'), 1, null) },
        { label: 'the restore status answers undefined', arm: () => fake.ctl.reply(cmd('status'), 1, undefined) },
        { label: 'the import status answers undefined', arm: () => { fake.ctl.importStatus = undefined } },
        { label: 'the restore status answers the string none', arm: () => fake.ctl.reply(cmd('status'), 1, 'none') },
        { label: 'the import status answers true', arm: () => { fake.ctl.importStatus = true } },
    ]

    test.each(refused)('T19 refused: $label; busy text, no write, no pipeline', async ({ arm }) => {
        const a = await plain()
        arm()
        const r = await run(a)
        const end = stoppedOf(r.end)
        expect([end.outcome, end.cause, end.shown]).toEqual(['nothing-replaced', 'busy', true])
        expect(r.errors).toEqual([language.backupLoadWorkInProgress])
        expect(r.pipelines).toBe(0)
        expect(r.adds).toEqual([])
        noStoreCalls(r.store)
        expect(nativeCommandsSent()).toEqual([])
    })

    const proceeding: Refusal[] = [
        { label: 'a planned restore slot', arm: () => fake.ctl.reply(cmd('status'), 1, { state: 'planned' }) },
        { label: 'an empty slot', arm: () => { } },
        { label: 'a done restore slot with null counts', arm: () => fake.ctl.reply(cmd('status'), 1, { state: 'done', counts: null }) },
        { label: 'an aborted import slot', arm: () => { fake.ctl.importStatus = { state: 'aborted' } } },
        { label: 'a command that is not registered', arm: () => fake.ctl.fail(cmd('status'), 1, 'Command native_rtb_restore_status not found') },
    ]

    test.each(proceeding)('T19 proceeds (guard): $label', async ({ arm }) => {
        const a = await plain()
        arm()
        const r = await run(a)
        copiedOf(r.end)
        expect(r.adds).toEqual(['assets/one.png'])
        expect(fake.calls.every((call) => call.command === cmd('status') || call.command === 'native_import_status')).toBe(true)
    })

    test('T19 off Tauri nothing is invoked and the copy proceeds (guard)', async () => {
        const a = await plain()
        platformBox.tauri = false
        const r = await run(a)
        copiedOf(r.end)
        expect(fake.calls).toEqual([])
    })

    test('T19 a replaced assetJobs dep is the one C0 asks', async () => {
        const a = await plain()
        const r = await run(a, { deps: { assetJobs: async () => true } })
        expect(stoppedOf(r.end).cause).toBe('busy')
        expect(fake.calls).toEqual([])
    })
})


describe('a sealed file on a content link (#2506: NP-R1, NP-R3, NP-D1, NP-K3, NP-R4)', () => {
    const PASSWORD = 'native-seal-pw'
    const zero = (bytes: Uint8Array): boolean => bytes.every((byte) => byte === 0)

    async function sealBytes(plain: Uint8Array): Promise<Uint8Array> {
        const parts: Uint8Array[] = []
        const seal = await prepareSeal(PASSWORD, { m: 256, t: 2, chunkSize: 4096 })
        const sink = seal.sink((chunk) => { parts.push(chunk.slice()) })
        await sink.write(plain)
        await sink.finish()
        return Buffer.concat(parts)
    }

    interface SealedArranged {
        plan: RtbCopyPlan
        keys: string[]
        outer: Uint8Array
        /** The allocations of the handoff's storage, the first being the payload key's. */
        storage: Uint8Array[]
    }

    /** A sealed file verified by the real page code, registered with the fake at `URI` as a source that a good unseal turns into the plain file. */
    async function arrangeSealed(assets: Record<string, string>, options: { repack?: (bytes: Uint8Array) => Promise<Uint8Array>, native?: NativeContentLink | null } = {}): Promise<SealedArranged> {
        const bodies: Record<string, Uint8Array> = {}
        for (const [name, text] of Object.entries(assets)) {
            bodies[name] = encoder.encode(text)
        }
        const built = await writeRtbFile({ world, assets: bodies })
        const plain = options.repack === undefined ? built.bytes : await options.repack(built.bytes)
        const outer = await sealBytes(plain)
        const storage: Uint8Array[] = []
        overrideNativeKeyAllocationForTests(() => {
            const made = new Uint8Array(new ArrayBuffer(32))
            storage.push(made)
            return made
        })
        const native = options.native === undefined ? LINK : options.native
        const picked: PickedRtb = { name: 'backup.rtb', size: outer.length, lastModified: 1_700_000_000_000, source: importSourceOfBytes('backup.rtb', outer), ...(native === null ? {} : { native }) }
        let end
        try {
            end = await verifyAndConfirm(picked, {
                verify: verifyRtb,
                password: async () => PASSWORD,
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
            }, { newerBase: null })
        } finally {
            overrideNativeKeyAllocationForTests(null)
        }
        if (end.kind !== 'ok') {
            throw new Error('the sealed file did not verify')
        }
        const verified = end.verified
        const handoff = verified.nativeSealed
        if (handoff !== undefined) {
            fake.sealSource(URI, outer, { key: storage[0].slice(), twin: plain, headerLen: handoff.headerLen, chunkSize: handoff.chunkSize })
        } else {
            fake.sources.set(URI, outer)
        }
        return { plan: verified, keys: Object.keys(assets).map((name) => `assets/${name}`), outer, storage }
    }

    const runSealed = (s: SealedArranged, options: RunOptions = {}): Promise<Run> => run({ bytes: s.outer, plan: s.plan, keys: s.keys }, options)

    test('NP-R1 a sealed file is opened by its stored size, unsealed before the first plan page, copied by Rust and its key storage is zero (guard for the new rule; MP4, MP9)', async () => {
        const s = await arrangeSealed({ 'one.png': 'aaaa', 'two.png': 'bbbbbb', 'three.png': 'cc' })
        expect(s.plan.nativeSealed).toBeDefined()
        const r = await runSealed(s)
        const facts = copiedOf(r.end).facts
        expect(sent('open_uri')[0].args).toEqual({ uri: URI, expectedSize: s.outer.length })
        expect(nativeCommandsSent().slice(0, 3)).toEqual([cmd('open_uri'), cmd('unseal'), cmd('plan')])
        expect(r.adds).toEqual([])
        expect(facts.assetsWritten).toBe(3)
        expect([...fake.files.keys()].sort()).toEqual([...s.keys].sort())
        for (const key of s.keys) {
            expect(fake.files.get(key)).toBeDefined()
        }
        expect(events.indexOf('pipeline')).toBeGreaterThan(events.indexOf('native:close'))
        expect(zero(s.storage[0])).toBe(true)
        expect(s.plan.nativeSealed!.take()).toBeNull()
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('NP-R3 an unseal refusal in the fallback set closes the job and the page decrypts and writes every asset itself (guard for the new rule)', async () => {
        const s = await arrangeSealed({ 'one.png': 'aaaa', 'two.png': 'bbbb' })
        fake.ctl.fail(cmd('unseal'), 1, 'sealAuth')
        const r = await runSealed(s)
        copiedOf(r.end)
        expect(r.adds.sort()).toEqual([...s.keys].sort())
        expect(sent('plan')).toHaveLength(0)
        expect(sent('start')).toHaveLength(0)
        expect(sent('close')).toHaveLength(1)
        expect(fake.slotState()).toBe('none')
        expect(zero(s.storage[0])).toBe(true)
        expect(events.indexOf('pipeline')).toBeGreaterThan(events.indexOf('native:close'))
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('NR-DEF-T2 NP-D1 a sealed file with a deflated asset runs the native copy after the unseal, and the key storage is zero (reproducer: the gate declined it and wiped the key)', async () => {
        const name = assetEntryName('z.png')
        const s = await arrangeSealed({ 'plain.png': 'abcd' }, { repack: (bytes) => repackRtb(bytes, { add: [{ name, bytes: encoder.encode('z'.repeat(400)), method: 8 }] }) })
        expect(s.plan.nativeSealed).toBeDefined()
        const r = await runSealed(s)
        copiedOf(r.end)
        expect(nativeCommandsSent().slice(0, 3)).toEqual([cmd('open_uri'), cmd('unseal'), cmd('plan')])
        expect(r.adds).toEqual([])
        expect(fake.files.get('assets/z.png')).toEqual(encoder.encode('z'.repeat(400)))
        expect(fake.files.get('assets/plain.png')).toEqual(encoder.encode('abcd'))
        expect(zero(s.storage[0])).toBe(true)
        expect(s.plan.nativeSealed!.take()).toBeNull()
    })

    test('NP-D1 a sealed file whose native offer is refused copies in the page and wipes the key (guard for the new rule)', async () => {
        const s = await arrangeSealed({ 'one.png': 'aaaa' })
        const r = await runSealed(s, { deps: { nativeOffered: async () => false } })
        copiedOf(r.end)
        expect(nativeCommandsSent()).toEqual([])
        expect(r.adds).toEqual(['assets/one.png'])
        expect(zero(s.storage[0])).toBe(true)
    })

    test('NP-K3 a sealed file with no link and a path link allocates no key and copies in the page (guard for the new rule; MP6)', async () => {
        const s = await arrangeSealed({ 'one.png': 'aaaa' }, { native: null })
        expect(s.storage).toHaveLength(0)
        expect(s.plan.nativeSealed).toBeUndefined()
        const r = await runSealed(s)
        copiedOf(r.end)
        expect(nativeCommandsSent()).toEqual([])
        expect(r.adds).toEqual(['assets/one.png'])
    })

    test('NP-R4 a plain file keeps the native copy with no unseal (compatibility guard, passes before and after)', async () => {
        const a = await arrange({ 'one.png': 'aaaa' })
        copiedOf((await run(a)).end)
        expect(sent('unseal')).toHaveLength(0)
        expect(sent('open_uri')).toHaveLength(1)
    })
})
