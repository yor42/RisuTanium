/**
 * The page-side driver of the native `.rtb` restore copy (`src/ts/drive/nativeRtbRestore.ts`) over the TypeScript fake of
 * the commands: the items it plans (names, CRCs, extents, groups, modes), the paging and the `expect` totals, the order of
 * notes, settle and start, every exit of the custody table (flag, handover, follower), the strict status reader against the
 * lenient rule-7 read, and the follower and boot paths. Files are the product's own: `writeRtbFile` over the real world
 * fixture and `planOfBytes`. A mocked command is not evidence about the native side: `native_rtb_restore` in `src-tauri`
 * covers that side.
 *
 * Labels: the driver module is new, so a pre-fix run fails on the import and not on an assertion; every test here is
 * DIAGNOSTIC on that base (as the plan states) and a regression guard after. The mutants named per test are in the report.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const harness = vi.hoisted(() => import('./nativeRtbRestoreFake').then((module) => module.createNativeRtbRestoreFake(new Map<string, Uint8Array>())))
// The commands the page sent, by short name, interleaved with the notes the test's own deps record.
const order = vi.hoisted(() => [] as string[])
// While `frozen`, the untokened status of a follower that began after `begun` waits; the driver's own reads pass.
const gate = vi.hoisted(() => ({ frozen: false, begun: 0, wait: Promise.resolve() }))
const busyProbe = vi.hoisted(() => ({ begun: (): number => 0 }))

vi.mock('@tauri-apps/api/core', async () => {
    const made = await harness
    return {
        invoke: async (command: string, args?: unknown) => {
            const record = (args ?? {}) as Record<string, unknown>
            if (command.startsWith('native_rtb_restore_')) {
                order.push(command.slice('native_rtb_restore_'.length))
            }
            if (gate.frozen && command === 'native_rtb_restore_status' && record.job === null && busyProbe.begun() > gate.begun) {
                await gate.wait
            }
            return made.invoke(command, record)
        },
    }
})

const platformBox = vi.hoisted(() => ({ tauri: true }))
vi.mock('src/ts/platform', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/platform')>()),
    get isTauri() { return platformBox.tauri },
}))

const alerts = vi.hoisted(() => ({ normal: [] as string[] }))
vi.mock('../../alert', () => ({ alertNormal: (text: string) => { alerts.normal.push(text) } }))

// The marker module is replaced so no follower waits on the real page store; each adoption and each end records its outcome and
// how many texts were shown at that moment.
const markerBox = vi.hoisted(() => ({ adopts: 0, ends: [] as { outcome: string, texts: number }[] }))
vi.mock('../restoreMarker', () => ({
    clearAdoptedRestoreMarker: async () => { },
    adoptRestoreMarker: () => {
        markerBox.adopts += 1
        return { end: async (outcome: string) => { markerBox.ends.push({ outcome, texts: alerts.normal.length }) } }
    },
}))

const cardBox = vi.hoisted(() => ({ opened: 0, left: 0, bytes: [] as number[] }))
vi.mock('../restoreProgress', () => ({
    nativeReattachCardDef: () => ({}),
    cardRestoreProgress: () => {
        cardBox.opened += 1
        return {
            bytes: (_step: string, done: number) => { cardBox.bytes.push(done) },
            leave: () => { cardBox.left += 1 },
        }
    },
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
import { beginBusy, busySnapshot, isBusy, resetBusyActionsForTest, type BusyHandle } from '../../process/memory/busyActions'
import { assetEntryName } from '../rtb/assetName'
import { CRC32_INIT, crc32Final, crc32Update } from '../rtb/crc32Running'
import { NativeRefusal } from '../nativeImport'
import { NativeKeyHandoff, overrideNativeKeyAllocationForTests } from '../rtb/sealed/nativeKeyHandoff'
import { nativeRestoreJobActive, setNativeRestoreJob } from '../nativeRestoreFlag'
import {
    assetCopyRunning, closeEndedNativeRtbJob, handOverNativeRtbRestore, nativePagesOf, nativeRtbRestoreAtBoot, overrideNativeRtbPollSleepForTests, runNativeRtbAssets,
    type NativeAssetsDeps, type NativeAssetsEnd, type NativeContentLink, type NativeRtbPlan,
} from '../nativeRtbRestore'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { planOfBytes } from './rtb/rtbInstallFixtures'
import { writeRtbFile } from './rtb/rtbRestoreFixtures'
import type { NativeRtbRestoreFake } from './nativeRtbRestoreFake'

busyProbe.begun = () => busySnapshot().begun

const URI = 'content://example.invalid/document/restore-1'
const LINK: NativeContentLink = { kind: 'contentUri', uri: URI }
const CHUNK_MAX = 1 << 20
const encoder = new TextEncoder()
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
const cmd = (name: string): string => `native_rtb_restore_${name}`

let fake: NativeRtbRestoreFake
let world: RtbWorld
let own: BusyHandle
const stash: { big: Arranged | null } = { big: null }

interface Arranged {
    bytes: Uint8Array
    plan: NativeRtbPlan
    keys: string[]
}

async function arrange(assets: Record<string, string>): Promise<Arranged> {
    const bodies: Record<string, Uint8Array> = {}
    for (const [name, text] of Object.entries(assets)) {
        bodies[name] = encoder.encode(text)
    }
    const built = await writeRtbFile({ world, assets: bodies })
    const plan = await planOfBytes(built.bytes)
    return { bytes: built.bytes, plan, keys: Object.keys(assets).map((name) => `assets/${name}`) }
}

async function bigArranged(): Promise<Arranged> {
    if (stash.big === null) {
        const assets: Record<string, string> = {}
        for (let n = 0; n < 4097; n++) {
            assets[`n${String(n).padStart(4, '0')}.bin`] = `b${n}`
        }
        stash.big = await arrange(assets)
    }
    return stash.big
}

interface Probe {
    deps: NativeAssetsDeps
    progress: number[]
    notes: string[]
    sleeps: number[]
}

function depsOf(overrides: Partial<NativeAssetsDeps> = {}): Probe {
    const progress: number[] = []
    const notes: string[] = []
    const sleeps: number[] = []
    const deps: NativeAssetsDeps = {
        onBytes: (done) => { progress.push(done) },
        noteWritten: (key) => { notes.push(key); order.push('note') },
        deletionSettled: async () => { order.push('settle') },
        sleep: async (ms) => { sleeps.push(ms) },
        ...overrides,
    }
    return { deps, progress, notes, sleeps }
}

function offer(a: Arranged): void {
    fake.sources.set(URI, a.bytes)
}

async function run(a: Arranged, probe: Probe = depsOf(), chunkMax = CHUNK_MAX): Promise<NativeAssetsEnd> {
    offer(a)
    return runNativeRtbAssets(LINK, a.plan, a.bytes.length, chunkMax, probe.deps)
}

async function outcomeOf(a: Arranged, probe: Probe = depsOf(), chunkMax = CHUNK_MAX): Promise<{ result: NativeAssetsEnd | null, error: unknown, begun: number }> {
    const before = busySnapshot().begun
    let result: NativeAssetsEnd | null = null
    let error: unknown = null
    try {
        result = await run(a, probe, chunkMax)
    } catch (thrown) {
        error = thrown
    }
    return { result, error, begun: busySnapshot().begun - before }
}

function freeze(): void {
    gate.frozen = true
    gate.begun = busySnapshot().begun
    gate.wait = new Promise<void>((resolve) => { thaw = resolve })
}
let thaw: () => void = () => { }

async function followerDone(): Promise<void> {
    thaw()
    await vi.waitFor(() => {
        expect(isBusy({ except: own })).toBe(false)
        expect(nativeRestoreJobActive()).toBe(false)
    })
}

function reasonOf(error: unknown): string | null {
    return error instanceof NativeRefusal ? error.reason : null
}

function commandsOf(name: string) {
    return fake.calls.filter((call) => call.command === cmd(name))
}

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
})

beforeEach(async () => {
    fake = await harness
    fake.reset()
    fake.files.clear()
    order.length = 0
    cardBox.opened = 0
    cardBox.left = 0
    cardBox.bytes.length = 0
    alerts.normal.length = 0
    markerBox.adopts = 0
    markerBox.ends.length = 0
    platformBox.tauri = true
    gate.frozen = false
    thaw = () => { }
    resetBusyActionsForTest()
    setNativeRestoreJob(false)
    overrideNativeRtbPollSleepForTests(tick)
    own = beginBusy('backupLoad')
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    thaw()
    gate.frozen = false
    try {
        await vi.waitFor(() => { expect(isBusy({ except: own })).toBe(false) })
    } catch {
        // A test that leaves a follower holding its entry has asserted that; the next test resets the entries.
    }
    own.end()
    overrideNativeRtbPollSleepForTests(null)
    vi.restoreAllMocks()
})

describe('the items the driver plans (T6)', () => {
    test('T6 names, CRCs, extents, ascending entries, fold groups and keys come from the entry itself (M15, M16, M17)', async () => {
        const a = await arrange({ '한글.png': 'k1', 'plain.png': 'p22', 'Dir/Sub.PNG': 'd333', 'Aa.png': 'f4444', 'aA.png': 'g55555' })
        const end = await run(a)
        expect(end.kind).toBe('ended')
        const items = fake.planned.flat()
        expect(items.map((item) => item.key).sort()).toEqual([...a.keys].sort())
        expect(items.map((item) => item.entry)).toEqual([...items.map((item) => item.entry)].sort((x, y) => x - y))
        const allOffsets: number[] = []
        for (let j = 0; j < a.plan.index.count; j++) {
            allOffsets.push(a.plan.index.entry(j).offset)
        }
        for (const item of items) {
            const name = encoder.encode(assetEntryName(item.key.slice('assets/'.length)))
            expect(item.nameLength).toBe(name.length)
            expect(item.nameCrc).toBe(crc32Final(crc32Update(CRC32_INIT, name)))
            const next = allOffsets.filter((offset) => offset > item.offset)
            expect(item.limit).toBe(next.length > 0 ? Math.min(...next) : item.limit)
            expect(item.limit).toBeGreaterThanOrEqual(item.offset + 30 + item.nameLength + item.compressedSize)
            expect(item.method).toBe(0)
            expect(item.compressedSize).toBe(item.size)
        }
        const byKey = new Map(items.map((item) => [item.key, item]))
        expect(byKey.get('assets/Aa.png')!.group).toBe(byKey.get('assets/aA.png')!.group)
        const groups = [...new Set(items.map((item) => item.group))].sort((x, y) => x - y)
        expect(groups).toEqual(groups.map((_, n) => n))
        expect(items[0].group).toBe(0)
        expect(groups.length).toBe(4)
        expect(fake.files.size).toBe(5)
    })

    test('T6 the limit is the next local header, not the end of the data (M17)', async () => {
        const a = await arrange({ 'one.png': 'aaaa', 'two.png': 'bbbbbb' })
        await run(a)
        const items = fake.planned.flat()
        const first = [...items].sort((x, y) => x.offset - y.offset)[0]
        const second = [...items].sort((x, y) => x.offset - y.offset)[1]
        expect(first.limit).toBe(second.offset)
    })

    test('T6 a descriptor-form entry (a body over the writer buffer limit) is bounded by the next local header, so its local extra and data descriptor are inside the limit (M17)', async () => {
        const huge = new Uint8Array(16 * 1024 * 1024 + 1)
        huge[5] = 7
        const built = await writeRtbFile({ world, assets: { 'huge.bin': huge, 'small.bin': encoder.encode('s') } })
        const plan = await planOfBytes(built.bytes)
        fake.sources.set(URI, built.bytes)
        const end = await runNativeRtbAssets(LINK, plan, built.bytes.length, CHUNK_MAX, depsOf().deps)
        const item = fake.planned.flat().find((row) => row.key === 'assets/huge.bin')!
        expect(item.limit).toBeGreaterThan(item.offset + 30 + item.nameLength + item.compressedSize)
        expect(end.kind === 'ended' ? end.state : end.kind).toBe('done')
        expect(Buffer.from(fake.files.get('assets/huge.bin')!).equals(Buffer.from(huge))).toBe(true)
    })

    test('T6 mode 1 is sent only up to chunkMax, and every key is noted, mode 1 included (M3, M8)', async () => {
        const a = await arrange({ 'small.png': 'ab', 'big.png': 'x'.repeat(40) })
        const plan: NativeRtbPlan = { ...a.plan, assets: { ...a.plan.assets, mode: Uint8Array.from(a.plan.assets.copy, () => 1) } }
        const probe = depsOf()
        offer(a)
        await runNativeRtbAssets(LINK, plan, a.bytes.length, 10, probe.deps)
        const byKey = new Map(fake.planned.flat().map((item) => [item.key, item.mode]))
        expect(byKey.get('assets/small.png')).toBe(1)
        expect(byKey.get('assets/big.png')).toBe(0)
        expect([...probe.notes].sort()).toEqual([...a.keys].sort())
    })

    test('T6 a name that is not the canonical escaped form throws before any plan call (the builder is lazy)', () => {
        const bad: NativeRtbPlan = {
            index: { entry: () => ({ name: 'a/%ZZ', offset: 0, method: 0, compressedSize: 0, uncompressedSize: 0, crc: 0 }), nameBytes: () => new Uint8Array(0), nextOffset: () => 0 } as unknown as NativeRtbPlan['index'],
            assets: { copy: Uint32Array.from([0]), mode: Uint8Array.from([0]), copyBytes: 0 } as NativeRtbPlan['assets'],
        }
        expect(() => [...nativePagesOf(bad, CHUNK_MAX, () => { })]).toThrow(TypeError)
    })
})

describe('paging and the expect totals (T8, T8b, T9)', () => {
    test('T8 4097 entries with one invalid key go as pages of 4096 and 1; expect is the plan totals, invalid included (M18)', async () => {
        const a = await bigArranged()
        fake.ctl.invalidKeys.add('assets/n0007.bin')
        const end = await run(a)
        expect(end.kind).toBe('ended')
        expect(fake.planned.map((page) => page.length)).toEqual([4096, 1])
        const start = commandsOf('start')[0].args
        expect(start).toEqual({ job: expect.any(String), expect: { items: 4097, bytes: a.plan.assets.copyBytes }, workers: null })
        if (end.kind === 'ended') {
            expect(end.status.counts.invalid).toBe(1)
            expect(end.invalid).toEqual([{ entry: expect.any(Number), reason: 'invalid' }])
        }
        expect(fake.files.size).toBe(4096)
    })

    test('T8b a pager that drops the last page makes start answer badPlan: the job is closed and the result is a fallback (M34)', async () => {
        const a = await bigArranged()
        const probe = depsOf({ pages: (plan, chunkMax, note) => [...nativePagesOf(plan, chunkMax, note)].slice(0, -1) })
        const { result, begun } = await outcomeOf(a, probe)
        expect(result).toEqual({ kind: 'fallback', reason: 'badPlan' })
        expect(begun).toBe(0)
        expect(nativeRestoreJobActive()).toBe(false)
        expect(fake.slotState()).toBe('none')
        expect(fake.startedCount).toBe(0)
        expect(fake.files.size).toBe(0)
    })

    test('T9 each page is noted before its own plan call, then one settle, then start (M7, M9)', async () => {
        const a = await bigArranged()
        await run(a)
        const runs: [string, number][] = []
        for (const name of order) {
            const last = runs[runs.length - 1]
            if (last !== undefined && last[0] === name) {
                last[1] += 1
            } else {
                runs.push([name, 1])
            }
        }
        expect(runs.slice(0, 7)).toEqual([['open_uri', 1], ['note', 4096], ['plan', 1], ['note', 1], ['plan', 1], ['settle', 1], ['start', 1]])
    })
})

describe('the custody exits before the copy (T11, T12, T18)', () => {
    test('T11 an open refused before install falls back with the flag false and no handover (X2)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        for (const text of ['open-failed', 'changed', 'refused-target: not on this platform']) {
            fake.reset()
            fake.ctl.fail(cmd('open_uri'), 1, text)
            const { result, begun } = await outcomeOf(a)
            expect(result?.kind).toBe('fallback')
            expect(begun).toBe(0)
            expect(nativeRestoreJobActive()).toBe(false)
            expect(fake.files.size).toBe(0)
        }
        fake.reset()
        offer(a)
        const wrongSize = await runNativeRtbAssets(LINK, a.plan, a.bytes.length + 1, CHUNK_MAX, depsOf().deps)
        expect(wrongSize.kind).toBe('fallback')
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('T11 a fallback-class plan refusal and start badPlan fall back only after a closed close (X4, X7)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        for (const [command, text] of [['plan', 'overBound'], ['plan', 'badKey'], ['start', 'badPlan']] as const) {
            fake.reset()
            fake.ctl.fail(cmd(command), 1, text)
            const { result, begun } = await outcomeOf(a)
            expect(result).toEqual({ kind: 'fallback', reason: text })
            expect(begun).toBe(0)
            expect(commandsOf('close')).toHaveLength(1)
            expect(fake.slotState()).toBe('none')
            expect(nativeRestoreJobActive()).toBe(false)
            expect(fake.files.size).toBe(0)
        }
    })

    test('T11 a refusal whose close is busy or rejects ends busy, holds the flag and the follower owns backupLoad before the driver returns, with no card (X4, X7, M25, M36, M45)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        for (const [command, text, closeText] of [['plan', 'overBound', 'busy'], ['plan', 'unsupported', 'internal'], ['start', 'badPlan', 'busy'], ['start', 'badPlan', 'internal']] as const) {
            fake.reset()
            fake.files.clear()
            alerts.normal.length = 0
            fake.ctl.fail(cmd(command), 1, text)
            fake.ctl.fail(cmd('close'), 1, closeText)
            freeze()
            const { result, begun } = await outcomeOf(a)
            expect(result).toEqual({ kind: 'busy' })
            expect(begun).toBe(1)
            expect(nativeRestoreJobActive()).toBe(true)
            expect(isBusy({ except: own })).toBe(true)
            expect(fake.files.size).toBe(0)
            expect(cardBox.opened).toBe(0)
            await followerDone()
            expect(fake.slotState()).toBe('none')
            expect(cardBox.opened).toBe(0)
            expect(alerts.normal).toEqual([])
        }
    })

    test('T12 open busy and start busy end busy; start busy closes the job (X1, X6, M12)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        fake.ctl.fail(cmd('open_uri'), 1, 'busy')
        const first = await outcomeOf(a)
        expect(first.result).toEqual({ kind: 'busy' })
        expect(first.begun).toBe(0)
        expect(nativeRestoreJobActive()).toBe(false)
        expect(commandsOf('plan')).toHaveLength(0)
        fake.reset()
        fake.ctl.fail(cmd('start'), 1, 'busy')
        const second = await outcomeOf(a)
        expect(second.result).toEqual({ kind: 'busy' })
        expect(second.begun).toBe(0)
        expect(fake.slotState()).toBe('none')
        expect(nativeRestoreJobActive()).toBe(false)
        expect(fake.files.size).toBe(0)
    })

    test('T12 a start that finds the source moved ends changed or sourceRead after a closed close (X8, M11)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        for (const state of ['changed', 'sourceRead'] as const) {
            fake.reset()
            fake.ctl.startRefuse = state
            const { result, begun } = await outcomeOf(a)
            expect(result?.kind).toBe('ended')
            expect(result?.kind === 'ended' ? result.state : null).toBe(state)
            expect(begun).toBe(0)
            expect(fake.slotState()).toBe('none')
            expect(nativeRestoreJobActive()).toBe(false)
            expect(fake.files.size).toBe(0)
        }
    })

    test('T12 the runtime end states map: changed, sourceRead and corrupt end; failed and aborted throw after a closed close (M13, M14)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        for (const state of ['changed', 'sourceRead', 'corrupt'] as const) {
            fake.reset()
            fake.ctl.terminal = state
            const { result } = await outcomeOf(a)
            expect(result?.kind === 'ended' ? result.state : null).toBe(state)
            expect(nativeRestoreJobActive()).toBe(false)
        }
        for (const state of ['failed', 'aborted'] as const) {
            fake.reset()
            fake.ctl.terminal = state
            const { result, error, begun } = await outcomeOf(a)
            expect(result).toBeNull()
            expect(reasonOf(error)).toBe(state)
            expect(begun).toBe(0)
            expect(nativeRestoreJobActive()).toBe(false)
            expect(fake.slotState()).toBe('none')
        }
    })

    test('T12 plan and start noJob or badState are out of contract: failed after a close, never a fallback (M46)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        for (const [command, text] of [['plan', 'noJob'], ['plan', 'badState'], ['start', 'noJob'], ['start', 'badState']] as const) {
            fake.reset()
            fake.ctl.fail(cmd(command), 1, text)
            const { result, error, begun } = await outcomeOf(a)
            expect(result).toBeNull()
            expect(reasonOf(error)).toBe(text)
            expect(begun).toBe(0)
            expect(commandsOf('close')).toHaveLength(1)
            expect(fake.startedCount).toBe(0)
            expect(nativeRestoreJobActive()).toBe(false)
            expect(fake.files.size).toBe(0)
        }
    })

    test('T18 the flag and the owner after every exit of the custody table', async () => {
        const a = await arrange({ 'a.png': 'aa', 'b.png': 'bb' })
        interface Row { name: string, setup: (probe: Probe) => void, kind: 'ended' | 'fallback' | 'busy' | 'throws', handover: boolean, polls?: number }
        const garbage = (_: Record<string, unknown>) => 'garbage'
        const rows: Row[] = [
            { name: 'X1 open busy', setup: () => fake.ctl.fail(cmd('open_uri'), 1, 'busy'), kind: 'busy', handover: false },
            { name: 'X2 open fallback', setup: () => fake.ctl.fail(cmd('open_uri'), 1, 'open-failed'), kind: 'fallback', handover: false },
            { name: 'X3 open lost, none', setup: () => fake.ctl.fail(cmd('open_uri'), 1, 'internal'), kind: 'throws', handover: false },
            { name: 'X3 open lost, job opened', setup: () => fake.ctl.lose(cmd('open_uri'), 1, 'internal'), kind: 'throws', handover: false },
            { name: 'X3 open lost, status rejects', setup: () => { fake.ctl.lose(cmd('open_uri'), 1, 'internal'); fake.ctl.fail(cmd('status'), 1, 'internal') }, kind: 'throws', handover: true },
            { name: 'X4 plan fallback, closed', setup: () => fake.ctl.fail(cmd('plan'), 1, 'overBound'), kind: 'fallback', handover: false },
            { name: 'X4 plan fallback, close busy', setup: () => { fake.ctl.fail(cmd('plan'), 1, 'overBound'); fake.ctl.fail(cmd('close'), 1, 'busy') }, kind: 'busy', handover: true },
            { name: 'X5 plan unexpected', setup: () => fake.ctl.fail(cmd('plan'), 1, 'internal'), kind: 'throws', handover: false },
            { name: 'X5 settle rejects', setup: (probe) => { probe.deps.deletionSettled = async () => { throw new Error('settle') } }, kind: 'throws', handover: false },
            { name: 'X6 start busy', setup: () => fake.ctl.fail(cmd('start'), 1, 'busy'), kind: 'busy', handover: false },
            { name: 'X7 start badPlan', setup: () => fake.ctl.fail(cmd('start'), 1, 'badPlan'), kind: 'fallback', handover: false },
            { name: 'X8 start changed', setup: () => { fake.ctl.startRefuse = 'changed' }, kind: 'ended', handover: false },
            { name: 'X9 start lost, copying', setup: () => { fake.ctl.lose(cmd('start'), 1, 'internal'); fake.ctl.copyingPolls = 1 }, kind: 'ended', handover: false },
            { name: 'X9 start unexpected, planned', setup: () => fake.ctl.fail(cmd('start'), 1, 'internal'), kind: 'throws', handover: false },
            { name: 'X9 start lost, status rejects', setup: () => { fake.ctl.lose(cmd('start'), 1, 'internal'); fake.ctl.fail(cmd('status'), 1, 'noJob') }, kind: 'throws', handover: true },
            { name: 'X10 poll none', setup: () => fake.ctl.reply(cmd('status'), 1, () => { fake.emptySlot(); return { state: 'none' } }), kind: 'throws', handover: false },
            { name: 'X11 poll noJob', setup: () => fake.ctl.fail(cmd('status'), 1, 'noJob'), kind: 'throws', handover: true },
            { name: 'X12 four poll errors', setup: () => { for (let k = 1; k <= 4; k++) { fake.ctl.fail(cmd('status'), k, 'internal') } }, kind: 'throws', handover: true },
            { name: 'X12 badReply', setup: () => fake.ctl.reply(cmd('status'), 1, garbage), kind: 'throws', handover: true },
            { name: 'X13 poll planned', setup: () => fake.ctl.reply(cmd('status'), 1, (args: Record<string, unknown>) => ({ job: args.job, state: 'planned', size: 1, plannedBytes: 0, counts: { written: 0, present: 0, invalid: 0 }, bytes: 0, invalid: [], invalidNext: null })), kind: 'throws', handover: true },
            { name: 'X14 invalid paging error', setup: () => { fake.ctl.reply(cmd('status'), 1, (args: Record<string, unknown>) => ({ job: args.job, state: 'done', size: 1, plannedBytes: 0, counts: { written: 2, present: 0, invalid: 0 }, bytes: 0, invalid: [{ entry: 0, reason: 'x' }], invalidNext: 1 })); fake.ctl.fail(cmd('status'), 2, 'internal') }, kind: 'throws', handover: true },
            { name: 'X15 close busy', setup: () => fake.ctl.fail(cmd('close'), 1, 'busy'), kind: 'throws', handover: true },
            { name: 'X15 close throws', setup: () => fake.ctl.fail(cmd('close'), 1, 'internal'), kind: 'throws', handover: true },
            { name: 'X16 failed closed', setup: () => { fake.ctl.terminal = 'failed' }, kind: 'throws', handover: false },
            { name: 'X16 done mismatch', setup: () => { fake.ctl.countSkew = -1 }, kind: 'throws', handover: false },
            { name: 'X16 done', setup: () => { fake.ctl.copyingPolls = 1 }, kind: 'ended', handover: false },
            { name: 'X17 onBytes throws', setup: (probe) => { fake.ctl.copyingPolls = 1; fake.ctl.samples = [1]; probe.deps.onBytes = () => { throw new Error('card') } }, kind: 'throws', handover: true },
            { name: 'X17 sleep rejects', setup: (probe) => { probe.deps.sleep = async () => { throw new Error('sleep') } }, kind: 'throws', handover: true },
        ]
        for (const row of rows) {
            fake.reset()
            fake.files.clear()
            const probe = depsOf()
            row.setup(probe)
            freeze()
            const { result, error, begun } = await outcomeOf(a, probe)
            const label = row.name
            if (row.kind === 'throws') {
                expect(result, label).toBeNull()
                expect(error, label).not.toBeNull()
            } else {
                expect(result?.kind, label).toBe(row.kind)
            }
            expect(begun, label).toBe(row.handover ? 1 : 0)
            expect(nativeRestoreJobActive(), label).toBe(row.handover)
            expect(isBusy({ except: own }), label).toBe(row.handover)
            if (row.kind === 'fallback') {
                expect(fake.startedCount, label).toBe(0)
                expect(fake.slotState(), label).toBe('none')
            }
            await followerDone()
            expect(fake.slotState(), label).toBe('none')
            expect(cardBox.opened, label).toBe(0)
            expect(alerts.normal, label).toEqual([])
            gate.frozen = false
        }
    })
})

describe('supervision (T13, T14, T15, T17, T25, T26)', () => {
    test('T13 a token poll that reads {state:none} is out of contract: failed with the reason vanished, flag false, no close (X10, M4)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        fake.ctl.reply(cmd('status'), 1, () => { fake.emptySlot(); return { state: 'none' } })
        const { result, error, begun } = await outcomeOf(a)
        expect(result).toBeNull()
        expect(reasonOf(error)).toBe('vanished')
        expect(begun).toBe(0)
        expect(nativeRestoreJobActive()).toBe(false)
        expect(commandsOf('close')).toHaveLength(0)
    })

    test('T13 a slot emptied mid-copy answers noJob to the token poll: failed, the follower holds busy and the flag until its untokened poll reads none, with no card (X11, M35)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        fake.ctl.copyingPolls = 3
        fake.ctl.samples = [1]
        const probe = depsOf({ onBytes: () => { fake.emptySlot() } })
        freeze()
        const { result, error, begun } = await outcomeOf(a, probe)
        expect(result).toBeNull()
        expect(reasonOf(error)).toBe('noJob')
        expect(begun).toBe(1)
        expect(nativeRestoreJobActive()).toBe(true)
        expect(isBusy({ except: own })).toBe(true)
        await followerDone()
        expect(cardBox.opened).toBe(0)
        expect(alerts.normal).toEqual([])
    })

    test('T14 a terminal job whose close is busy ends failed with the flag and the follower owning the job; a later closed close clears both and shows nothing (X15, M6, M21, M45)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        fake.ctl.fail(cmd('close'), 1, 'busy')
        freeze()
        const { result, error, begun } = await outcomeOf(a)
        expect(result).toBeNull()
        expect(reasonOf(error)).toBe('busy')
        expect(begun).toBe(1)
        expect(nativeRestoreJobActive()).toBe(true)
        expect(isBusy({ except: own })).toBe(true)
        expect(cardBox.opened).toBe(0)
        await followerDone()
        expect(commandsOf('close')).toHaveLength(2)
        expect(cardBox.opened).toBe(0)
        expect(cardBox.left).toBe(0)
        expect(alerts.normal).toEqual([])
    })

    test('T14 the flag stays true while the close is pending (M21)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        const held = fake.ctl.hold(cmd('close'), 1)
        const pending = run(a)
        await held.reached
        expect(nativeRestoreJobActive()).toBe(true)
        held.release()
        const end = await pending
        expect(end.kind).toBe('ended')
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('T14 a done job whose close answers noJob counts as closed: ended, flag false, nothing handed over (C7c)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        fake.ctl.fail(cmd('close'), 1, 'noJob')
        const end = await run(a)
        expect(end.kind).toBe('ended')
        expect(end.kind === 'ended' ? end.state : null).toBe('done')
        expect(nativeRestoreJobActive()).toBe(false)
        expect(commandsOf('close')).toHaveLength(1)
    })

    test('T14 the flag is already true while open_uri is held, before it resolves (N4)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        const held = fake.ctl.hold(cmd('open_uri'), 1)
        const pending = run(a)
        await held.reached
        expect(nativeRestoreJobActive()).toBe(true)
        held.release()
        const end = await pending
        expect(end.kind).toBe('ended')
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('T15 counts that do not cover the plan fail the restore after the close (C1d, M19)', async () => {
        const a = await arrange({ 'a.png': 'aa', 'b.png': 'bb' })
        fake.ctl.countSkew = -1
        const { result, error } = await outcomeOf(a)
        expect(result).toBeNull()
        expect(reasonOf(error)).toBe('countMismatch')
        expect(nativeRestoreJobActive()).toBe(false)
        expect(fake.slotState()).toBe('none')
    })

    test('T17 reported bytes never decrease, never pass copyBytes and end at the total (M28)', async () => {
        const a = await arrange({ 'a.png': 'aaaa', 'b.png': 'bbbbbb' })
        const total = a.plan.assets.copyBytes
        fake.ctl.copyingPolls = 4
        fake.ctl.samples = [4, 2, 1_000_000, 3]
        const probe = depsOf()
        const end = await run(a, probe)
        expect(end.kind).toBe('ended')
        expect(probe.progress.length).toBeGreaterThan(0)
        expect(probe.progress).toEqual([...probe.progress].sort((x, y) => x - y))
        expect(Math.max(...probe.progress)).toBe(total)
        expect(probe.progress[probe.progress.length - 1]).toBe(total)
    })

    test('T17 an invalid key leaves the copied bytes short: the report is topped up to the total at done', async () => {
        const a = await arrange({ 'a.png': 'aaaa', 'b.png': 'bbbbbb' })
        fake.ctl.invalidKeys.add('assets/b.png')
        fake.ctl.copyingPolls = 1
        fake.ctl.samples = [2]
        const probe = depsOf()
        await run(a, probe)
        expect(probe.progress[0]).toBe(2)
        expect(probe.progress[probe.progress.length - 1]).toBe(a.plan.assets.copyBytes)
    })

    test('T25 ten minutes between polls change nothing: the copy completes (no timeout)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        fake.ctl.copyingPolls = 3
        let clock = 0
        const sleeps: number[] = []
        const probe = depsOf({ sleep: async (ms) => { sleeps.push(ms); clock += 600_000 } })
        const end = await run(a, probe)
        expect(end.kind).toBe('ended')
        expect(sleeps).toHaveLength(4)
        expect(clock).toBe(2_400_000)
        expect(fake.files.size).toBe(1)
    })

    test('T26 a start whose answer was lost while the job copies is supervised to done (X9)', async () => {
        const a = await arrange({ 'a.png': 'aa', 'b.png': 'bb' })
        fake.ctl.lose(cmd('start'), 1, 'internal')
        fake.ctl.copyingPolls = 2
        const { result, begun } = await outcomeOf(a)
        expect(result?.kind).toBe('ended')
        expect(begun).toBe(0)
        expect(fake.files.size).toBe(2)
        expect(nativeRestoreJobActive()).toBe(false)
    })
})

describe('fault injection and bounded failures (T27 to T32)', () => {
    /** The custody facts every exit must satisfy: the job is closed and the flag false, or the follower owns both. */
    async function expectCustody(label: string, outcome: { result: NativeAssetsEnd | null, begun: number }): Promise<void> {
        if (outcome.begun === 0) {
            expect(nativeRestoreJobActive(), label).toBe(false)
            expect(isBusy({ except: own }), label).toBe(false)
            expect(fake.slotState(), label).toBe('none')
        } else {
            expect(outcome.begun, label).toBe(1)
            expect(nativeRestoreJobActive(), label).toBe(true)
            expect(isBusy({ except: own }), label).toBe(true)
        }
        if (outcome.result?.kind === 'fallback') {
            expect(fake.startedCount, label).toBe(0)
            expect(fake.files.size, label).toBe(0)
        }
        if (outcome.result?.kind === 'ended') {
            expect(fake.slotState(), label).toBe('none')
        }
        await followerDone()
        expect(fake.slotState(), label).toBe('none')
        expect(cardBox.opened, label).toBe(0)
        expect(alerts.normal, label).toEqual([])
        gate.frozen = false
    }

    function scenario(): void {
        fake.reset()
        fake.files.clear()
        order.length = 0
        fake.ctl.copyingPolls = 2
        fake.ctl.samples = [1, 2]
    }

    test('T27 (i) the k-th restore command rejects internal, for every k: custody holds each time', async () => {
        const a = await arrange({ 'a.png': 'aa', 'b.png': 'bb' })
        scenario()
        offer(a)
        await runNativeRtbAssets(LINK, a.plan, a.bytes.length, CHUNK_MAX, depsOf().deps)
        const clean = fake.calls.filter((call) => call.command.startsWith('native_rtb_restore_')).length
        expect(clean).toBeGreaterThan(6)
        for (let k = 1; k <= clean; k++) {
            scenario()
            fake.ctl.fail(null, k, 'internal')
            freeze()
            const outcome = await outcomeOf(a)
            await expectCustody(`invoke ${k}`, outcome)
        }
    })

    test('T27 (ii) onBytes throws at poll k, for every k: the job is handed over, the restore fails, the follower closes the job (X17, M44)', async () => {
        const a = await arrange({ 'a.png': 'aaaa', 'b.png': 'bb' })
        scenario()
        const clean = depsOf()
        await run(a, clean)
        const calls = clean.progress.length
        expect(calls).toBeGreaterThan(1)
        for (let k = 1; k <= calls; k++) {
            scenario()
            let seen = 0
            const probe = depsOf({ onBytes: () => { seen += 1; if (seen === k) { throw new Error('card') } } })
            freeze()
            const outcome = await outcomeOf(a, probe)
            expect(outcome.result, `onBytes ${k}`).toBeNull()
            expect((outcome.error as Error).message, `onBytes ${k}`).toBe('card')
            expect(outcome.begun, `onBytes ${k}`).toBe(1)
            await expectCustody(`onBytes ${k}`, outcome)
        }
    })

    test('T27 (iii) sleep rejects at poll k, for every k: the job is handed over, the restore fails (X17, M44)', async () => {
        const a = await arrange({ 'a.png': 'aa', 'b.png': 'bb' })
        scenario()
        const clean = depsOf()
        await run(a, clean)
        for (let k = 1; k <= clean.sleeps.length; k++) {
            scenario()
            let seen = 0
            const probe = depsOf({ sleep: async () => { seen += 1; if (seen === k) { throw new Error('sleep') } } })
            freeze()
            const outcome = await outcomeOf(a, probe)
            expect((outcome.error as Error).message, `sleep ${k}`).toBe('sleep')
            expect(outcome.begun, `sleep ${k}`).toBe(1)
            await expectCustody(`sleep ${k}`, outcome)
        }
    })

    test('T28 a pager that throws on page 2 closes the job: flag false, failed, no JS write (X5, M33, M41)', async () => {
        const a = await bigArranged()
        const probe = depsOf({
            pages: function* (plan, chunkMax, note) {
                const pages = nativePagesOf(plan, chunkMax, note)
                yield pages.next().value as never
                throw new Error('pager')
            },
        })
        const { result, error, begun } = await outcomeOf(a, probe)
        expect(result).toBeNull()
        expect((error as Error).message).toBe('pager')
        expect(begun).toBe(0)
        expect(commandsOf('plan')).toHaveLength(1)
        expect(commandsOf('close')).toHaveLength(1)
        expect(nativeRestoreJobActive()).toBe(false)
        expect(fake.slotState()).toBe('none')
        expect(fake.files.size).toBe(0)
    })

    test('T29 an open whose answer was lost: an opened job is closed, an empty slot is proven, an unreadable slot is handed over (X3, M41)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        fake.ctl.lose(cmd('open_uri'), 1, 'internal')
        const opened = await outcomeOf(a)
        expect(reasonOf(opened.error)).toBe('internal')
        expect(opened.begun).toBe(0)
        expect(commandsOf('close')).toHaveLength(1)
        expect(nativeRestoreJobActive()).toBe(false)
        fake.reset()
        fake.ctl.fail(cmd('open_uri'), 1, 'internal')
        const none = await outcomeOf(a)
        expect(reasonOf(none.error)).toBe('internal')
        expect(none.begun).toBe(0)
        expect(commandsOf('close')).toHaveLength(0)
        expect(nativeRestoreJobActive()).toBe(false)
        fake.reset()
        fake.ctl.lose(cmd('open_uri'), 1, 'internal')
        fake.ctl.fail(cmd('status'), 1, 'internal')
        freeze()
        const unreadable = await outcomeOf(a)
        expect(unreadable.begun).toBe(1)
        expect(nativeRestoreJobActive()).toBe(true)
        await followerDone()
    })

    test('T30 a deletion settle that rejects closes the job: flag false, failed, start never sent (M9, M33)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        const probe = depsOf({ deletionSettled: async () => { throw new Error('settle') } })
        const { result, error, begun } = await outcomeOf(a, probe)
        expect(result).toBeNull()
        expect((error as Error).message).toBe('settle')
        expect(begun).toBe(0)
        expect(commandsOf('start')).toHaveLength(0)
        expect(commandsOf('close')).toHaveLength(1)
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('T31 two poll errors then success complete; four in a row hand over; badReply hands over at once (X12, M37)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        fake.ctl.fail(cmd('status'), 1, 'internal')
        fake.ctl.fail(cmd('status'), 2, 'internal')
        const ok = depsOf()
        const done = await outcomeOf(a, ok)
        expect(done.result?.kind).toBe('ended')
        expect(done.begun).toBe(0)
        expect(ok.sleeps).toHaveLength(3)
        fake.reset()
        fake.files.clear()
        for (let k = 1; k <= 4; k++) {
            fake.ctl.fail(cmd('status'), k, 'internal')
        }
        const four = depsOf()
        freeze()
        const failed = await outcomeOf(a, four)
        expect(reasonOf(failed.error)).toBe('internal')
        expect(failed.begun).toBe(1)
        expect(four.sleeps).toHaveLength(4)
        await followerDone()
        fake.reset()
        fake.files.clear()
        fake.ctl.reply(cmd('status'), 1, 'garbage')
        const bad = depsOf()
        freeze()
        const immediate = await outcomeOf(a, bad)
        expect(reasonOf(immediate.error)).toBe('badReply')
        expect(immediate.begun).toBe(1)
        expect(bad.sleeps).toHaveLength(1)
        await followerDone()
    })

    test('T32 a start answer that was lost on a job that never started (planned) closes it: failed, no JS write (X9, M40)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        fake.ctl.fail(cmd('start'), 1, 'internal')
        const { result, error, begun } = await outcomeOf(a)
        expect(result).toBeNull()
        expect(reasonOf(error)).toBe('internal')
        expect(begun).toBe(0)
        expect(commandsOf('close')).toHaveLength(1)
        expect(fake.startedCount).toBe(0)
        expect(fake.files.size).toBe(0)
        expect(nativeRestoreJobActive()).toBe(false)
    })
})

describe('rule 7: the lenient read (T19 at driver level)', () => {
    const copying = { state: 'copying', job: 'x' }
    test.each([
        ['restore copying', () => fake.ctl.reply(cmd('status'), 1, copying), true],
        ['import copying', () => { fake.ctl.importStatus = { state: 'copying' } }, true],
        ['restore badReply reject', () => fake.ctl.fail(cmd('status'), 1, 'badReply'), true],
        ['transport text', () => fake.ctl.fail(cmd('status'), 1, 'the ipc channel closed'), true],
        ['import reject', () => fake.ctl.fail('native_import_status', 1, 'internal'), true],
        ['reply {}', () => fake.ctl.reply(cmd('status'), 1, {}), true],
        ['reply null', () => fake.ctl.reply(cmd('status'), 1, null), true],
        ['restore reply undefined', () => fake.ctl.reply(cmd('status'), 1, undefined), true],
        ['import reply undefined', () => { fake.ctl.importStatus = undefined }, true],
        ['restore reply the string none', () => fake.ctl.reply(cmd('status'), 1, 'none'), true],
        ['import reply true', () => { fake.ctl.importStatus = true }, true],
        ['restore reply array', () => fake.ctl.reply(cmd('status'), 1, []), true],
        ['restore planned', () => fake.ctl.reply(cmd('status'), 1, { state: 'planned', job: 'x' }), false],
        ['both none', () => { }, false],
        ['restore done with null counts', () => fake.ctl.reply(cmd('status'), 1, { state: 'done', job: 'x', counts: null }), false],
        ['import aborted', () => { fake.ctl.importStatus = { state: 'aborted' } }, false],
        ['restore unavailable', () => fake.ctl.fail(cmd('status'), 1, 'Command native_rtb_restore_status not found'), false],
        ['import unavailable', () => fake.ctl.fail('native_import_status', 1, 'Command native_import_status not found'), false],
    ] as const)('T19 %s: running is %s (M10a-g, M42, M43)', async (_name, setup, expected) => {
        setup()
        expect(await assetCopyRunning()).toBe(expected)
        expect(fake.countOf(cmd('status'))).toBeGreaterThanOrEqual(1)
    })

    test('T19 off Tauri nothing is invoked and nothing runs', async () => {
        platformBox.tauri = false
        expect(await assetCopyRunning()).toBe(false)
        expect(fake.calls).toHaveLength(0)
    })

    test('T19 both reads send the untokened null arguments', async () => {
        await assetCopyRunning()
        expect(fake.calls.map((call) => [call.command, call.args])).toEqual([
            [cmd('status'), { job: null, invalidFrom: null }],
            ['native_import_status', { job: null, invalidFrom: null }],
        ])
    })
})

describe('boot and the follower (T22)', () => {
    test('T22 an empty slot and a read error leave no flag, no busy entry and no card (M38)', async () => {
        const before = busySnapshot().begun
        await nativeRtbRestoreAtBoot()
        fake.ctl.fail(cmd('status'), 2, 'internal')
        await nativeRtbRestoreAtBoot()
        expect(busySnapshot().begun).toBe(before)
        expect(nativeRestoreJobActive()).toBe(false)
        expect(cardBox.opened).toBe(0)
        expect(commandsOf('close')).toHaveLength(0)
    })

    test('T22 a job that never started copying is closed quietly at boot', async () => {
        const before = busySnapshot().begun
        for (const state of ['opened', 'planned', 'refused'] as const) {
            fake.seedSlot({ state })
            await nativeRtbRestoreAtBoot()
            expect(fake.slotState()).toBe('none')
        }
        expect(busySnapshot().begun).toBe(before)
        expect(nativeRestoreJobActive()).toBe(false)
        expect(cardBox.opened).toBe(0)
    })

    test('T22 a copying job sets the flag and busy before boot returns, shows the card, never closes while copying, then shows the text (M22, M23)', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 2, plannedBytes: 100, bytesDone: 10 })
        const before = busySnapshot().begun
        freeze()
        await nativeRtbRestoreAtBoot()
        expect(nativeRestoreJobActive()).toBe(true)
        expect(busySnapshot().begun).toBe(before + 1)
        expect(isBusy({ except: own })).toBe(true)
        expect(cardBox.opened).toBe(1)
        await followerDone()
        expect(commandsOf('close')).toHaveLength(1)
        expect(cardBox.left).toBe(1)
        expect(cardBox.bytes.length).toBeGreaterThan(0)
        expect(alerts.normal).toEqual([language.nativeImportReattachDone])
    })

    test('T22 a follower status error keeps polling with busy held and still ends normally (M39)', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 2 })
        fake.ctl.fail(cmd('status'), 2, 'internal')
        await nativeRtbRestoreAtBoot()
        await followerDone()
        expect(alerts.normal).toEqual([language.nativeImportReattachDone])
        expect(fake.slotState()).toBe('none')
    })

    test('T22 twenty failed closes of a terminal job give up: busy ends, the card leaves and the flag stays', async () => {
        fake.seedSlot({ state: 'done' })
        for (let k = 1; k <= 20; k++) {
            fake.ctl.fail(cmd('close'), k, 'internal')
        }
        await nativeRtbRestoreAtBoot()
        await vi.waitFor(() => { expect(isBusy({ except: own })).toBe(false) })
        expect(nativeRestoreJobActive()).toBe(true)
        expect(commandsOf('close')).toHaveLength(20)
        expect(cardBox.left).toBe(1)
        expect(alerts.normal).toEqual([])
        // A follower that gave up shows nothing and ends as kept: the marker stays for the next start's one notice.
        await vi.waitFor(() => { expect(markerBox.ends).toEqual([{ outcome: 'kept', texts: 0 }]) })
    })

    test('the boot check answers what it found: none, closed, following, status-failed (M8 status-failed as none, M4 following ignored)', async () => {
        await expect(nativeRtbRestoreAtBoot()).resolves.toBe('none')
        for (const state of ['opened', 'planned', 'refused'] as const) {
            fake.seedSlot({ state })
            await expect(nativeRtbRestoreAtBoot()).resolves.toBe('closed')
        }
        fake.seedSlot({ state: 'done' })
        await expect(nativeRtbRestoreAtBoot()).resolves.toBe('following')
        await followerDone()
        fake.reset()
        fake.ctl.fail(cmd('status'), 1, 'internal')
        await expect(nativeRtbRestoreAtBoot()).resolves.toBe('status-failed')
    })

    test('the follower ends its adoption as shown only after the text was shown (M13 shown on give-up, M14 never ends shown)', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 1, plannedBytes: 10, bytesDone: 1 })
        await nativeRtbRestoreAtBoot()
        await followerDone()
        expect(alerts.normal).toEqual([language.nativeImportReattachDone])
        // One adoption, ended as shown when exactly one text had been shown.
        expect(markerBox.adopts).toBe(1)
        expect(markerBox.ends).toEqual([{ outcome: 'shown', texts: 1 }])
    })

    test('a handover follower shows no text and clears no marker: its shell cleared as the marker\'s owner', async () => {
        fake.seedSlot({ state: 'done' })
        handOverNativeRtbRestore()
        await vi.waitFor(() => { expect(fake.slotState()).toBe('none') })
        await followerDone()
        expect(alerts.normal).toEqual([])
        expect(markerBox.adopts).toBe(0)
        expect(markerBox.ends).toEqual([])
    })

    test('T10 beforeFollow is awaited once before the flag, the busy entry and the card on an adopted copy', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 1, plannedBytes: 10, bytesDone: 1 })
        const before = busySnapshot().begun
        let release: () => void = () => { }
        const gated = new Promise<void>((resolve) => { release = resolve })
        const hook = vi.fn(() => gated)
        const boot = nativeRtbRestoreAtBoot({ beforeFollow: hook })
        await vi.waitFor(() => { expect(hook).toHaveBeenCalledTimes(1) })
        expect(nativeRestoreJobActive()).toBe(false)
        expect(busySnapshot().begun).toBe(before)
        expect(cardBox.opened).toBe(0)
        release()
        await expect(boot).resolves.toBe('following')
        expect(nativeRestoreJobActive()).toBe(true)
        expect(busySnapshot().begun).toBe(before + 1)
        expect(cardBox.opened).toBe(1)
        expect(hook).toHaveBeenCalledTimes(1)
        await followerDone()
    })

    test('T10 beforeFollow is not called for an empty, a never-started or a failed status read', async () => {
        const hook = vi.fn(async () => { })
        await nativeRtbRestoreAtBoot({ beforeFollow: hook })
        fake.seedSlot({ state: 'opened' })
        await nativeRtbRestoreAtBoot({ beforeFollow: hook })
        fake.reset()
        fake.ctl.fail(cmd('status'), 1, 'internal')
        await nativeRtbRestoreAtBoot({ beforeFollow: hook })
        expect(hook).not.toHaveBeenCalled()
    })

    test('T10 a beforeFollow that rejects is logged and the copy is still adopted', async () => {
        fake.seedSlot({ state: 'copying', copyingPolls: 1, plannedBytes: 10, bytesDone: 1 })
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { })
        await expect(nativeRtbRestoreAtBoot({ beforeFollow: async () => { throw new Error('locale chunk failed') } })).resolves.toBe('following')
        expect(logged).toHaveBeenCalled()
        expect(nativeRestoreJobActive()).toBe(true)
        expect(cardBox.opened).toBe(1)
        await followerDone()
        logged.mockRestore()
    })
})

describe('closing an earlier page\'s ended job before a start-up restore (MC-15044)', () => {
    test.each(['done', 'changed', 'sourceRead', 'corrupt', 'failed', 'aborted', 'opened', 'planned', 'refused'] as const)('a %s job is closed and the flag is cleared (M38 terminal states skipped)', async (state) => {
        fake.seedSlot({ state })
        setNativeRestoreJob(true)
        await closeEndedNativeRtbJob()
        expect(fake.slotState()).toBe('none')
        expect(commandsOf('close')).toHaveLength(1)
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('an empty slot and a copying job are left alone and the flag is untouched', async () => {
        await closeEndedNativeRtbJob()
        expect(commandsOf('close')).toHaveLength(0)
        fake.seedSlot({ state: 'copying', copyingPolls: 5 })
        setNativeRestoreJob(true)
        await closeEndedNativeRtbJob()
        expect(commandsOf('close')).toHaveLength(0)
        expect(fake.slotState()).toBe('copying')
        expect(nativeRestoreJobActive()).toBe(true)
    })

    test.each([
        ['a close that fails', () => fake.ctl.fail(cmd('close'), 1, 'internal: scratch')],
        ['a close that answers busy', () => fake.ctl.fail(cmd('close'), 1, 'busy')],
        ['a status read that fails', () => fake.ctl.fail(cmd('status'), 1, 'internal: scratch')],
    ])('%s never throws and leaves the job (M35 a failed close stops the copy)', async (_name, arm) => {
        fake.seedSlot({ state: 'done' })
        setNativeRestoreJob(true)
        arm()
        await expect(closeEndedNativeRtbJob()).resolves.toBeUndefined()
        expect(fake.slotState()).toBe('done')
        expect(nativeRestoreJobActive()).toBe(true)
    })

    test('commands that are not registered are a silent no-op, and off Tauri nothing is invoked', async () => {
        fake.ctl.missing = true
        await closeEndedNativeRtbJob()
        expect(console.error).not.toHaveBeenCalled()
        fake.ctl.missing = false
        platformBox.tauri = false
        order.length = 0
        await closeEndedNativeRtbJob()
        expect(order).toEqual([])
    })
})


describe('the unseal phase of a sealed file (#2506: NP-R1, NP-R3, NP-K1)', () => {
    const KEY = Uint8Array.from({ length: 32 }, (_, i) => 0xa0 + i)
    const GEOMETRY = { headerLen: 168, chunkSize: 4096 }
    const forms = (key: Uint8Array): string[] => [Buffer.from(key).toString('hex'), Buffer.from(key).toString('base64'), Array.from(key).join(','), Array.from(key).join(', ')]

    interface Sealed {
        a: Arranged
        outer: Uint8Array
        plan: NativeRtbPlan
        handoff: NativeKeyHandoff
        storage: Uint8Array
    }

    /** A plain file's plan carried by a fake sealed source: the stored bytes are filler, a good unseal turns them into the plain file. */
    async function arrangeSealed(handoffKey: Uint8Array = KEY): Promise<Sealed> {
        const a = await arrange({ 'a.png': 'aa', 'b.png': 'bbb' })
        const outer = new Uint8Array(a.bytes.length + 1000).fill(9)
        fake.sealSource(URI, outer, { key: KEY, twin: a.bytes, ...GEOMETRY })
        let storage: Uint8Array | null = null
        overrideNativeKeyAllocationForTests(() => {
            storage = new Uint8Array(new ArrayBuffer(32))
            return storage
        })
        const handoff = new NativeKeyHandoff(handoffKey, { outerSize: outer.length, plainSize: a.bytes.length, ...GEOMETRY })
        overrideNativeKeyAllocationForTests(null)
        return { a, outer, plan: { ...a.plan, nativeSealed: handoff }, handoff, storage: storage as unknown as Uint8Array }
    }

    const zero = (bytes: Uint8Array): boolean => bytes.every((byte) => byte === 0)
    const warned = (): string => vi.mocked(console.warn).mock.calls.map((call) => call.map(String).join(' ')).join('\n')

    afterEach(() => {
        overrideNativeKeyAllocationForTests(null)
    })

    test('NP-R1 a sealed file opens, unseals before the first plan page, copies and ends done, and the storage is zero (guard for the new rule; MP9)', async () => {
        const s = await arrangeSealed()
        const end = await runNativeRtbAssets(LINK, s.plan, s.outer.length, CHUNK_MAX, depsOf().deps)
        expect(end.kind === 'ended' ? end.state : end.kind).toBe('done')
        expect(order.filter((name) => name !== 'note' && name !== 'settle').slice(0, 3)).toEqual(['open_uri', 'unseal', 'plan'])
        expect(commandsOf('open_uri')[0].args.expectedSize).toBe(s.outer.length)
        expect([...fake.files.keys()].sort()).toEqual(s.a.keys)
        expect(zero(s.storage)).toBe(true)
        expect(s.handoff.take()).toBeNull()
        expect(nativeRestoreJobActive()).toBe(false)
    })

    test('NP-R1 the unseal arguments are the camelCase set with the base64 key and the page geometry, and the key is in no other call (guard)', async () => {
        const s = await arrangeSealed()
        await runNativeRtbAssets(LINK, s.plan, s.outer.length, CHUNK_MAX, depsOf().deps)
        const [call, ...more] = commandsOf('unseal')
        expect(more).toHaveLength(0)
        expect(Object.keys(call.args).sort()).toEqual(['chunkSize', 'headerLen', 'job', 'key', 'plainSize'])
        expect(Buffer.from(call.args.key as string, 'base64')).toEqual(Buffer.from(KEY))
        expect({ chunk: call.args.chunkSize, header: call.args.headerLen, plain: call.args.plainSize }).toEqual({ chunk: 4096, header: 168, plain: s.a.bytes.length })
        for (const other of fake.calls.filter((row) => row.command !== cmd('unseal'))) {
            const text = JSON.stringify(other.args)
            for (const form of forms(KEY)) {
                expect(text).not.toContain(form)
            }
        }
    })

    test('NP-R3 each unseal refusal in the fallback set closes the job and falls back with one warn of the code alone: no plan, no start, no key form (MP5, MP12)', async () => {
        for (const code of ['sealBad', 'sealHeader', 'sealAuth', 'sourceRead', 'internal']) {
            fake.reset()
            fake.files.clear()
            vi.mocked(console.warn).mockClear()
            const s = await arrangeSealed()
            fake.ctl.fail(cmd('unseal'), 1, code)
            const end = await runNativeRtbAssets(LINK, s.plan, s.outer.length, CHUNK_MAX, depsOf().deps)
            expect(end, code).toEqual({ kind: 'fallback', reason: code })
            expect(commandsOf('plan'), code).toHaveLength(0)
            expect(fake.startedCount, code).toBe(0)
            expect(commandsOf('close'), code).toHaveLength(1)
            expect(fake.slotState(), code).toBe('none')
            expect(nativeRestoreJobActive(), code).toBe(false)
            expect(zero(s.storage), code).toBe(true)
            expect(vi.mocked(console.warn).mock.calls, code).toHaveLength(1)
            // One text argument naming the code: the error object and the command arguments are never passed along.
            expect(vi.mocked(console.warn).mock.calls[0], code).toEqual([`The native restore refused the sealed file: ${code}`])
            expect(warned(), code).toContain(code)
            for (const form of forms(KEY)) {
                expect(warned(), code).not.toContain(form)
            }
        }
    })

    test('NP-R3 a refusal whose close answers busy hands the job over and ends busy, not fallback (MP5)', async () => {
        const s = await arrangeSealed()
        fake.ctl.fail(cmd('unseal'), 1, 'sealAuth')
        fake.ctl.fail(cmd('close'), 1, 'busy')
        freeze()
        const end = await runNativeRtbAssets(LINK, s.plan, s.outer.length, CHUNK_MAX, depsOf().deps)
        expect(end).toEqual({ kind: 'busy' })
        expect(nativeRestoreJobActive()).toBe(true)
        await followerDone()
        expect(zero(s.storage)).toBe(true)
    })

    test('NP-R3 noJob, badState and an unknown refusal close or hand over and throw, never fall back, and the storage is zero (MP10)', async () => {
        for (const code of ['noJob', 'badState', 'weird']) {
            fake.reset()
            fake.files.clear()
            vi.mocked(console.warn).mockClear()
            const s = await arrangeSealed()
            fake.ctl.fail(cmd('unseal'), 1, code)
            let error: unknown = null
            try {
                await runNativeRtbAssets(LINK, s.plan, s.outer.length, CHUNK_MAX, depsOf().deps)
            } catch (thrown) {
                error = thrown
            }
            expect(reasonOf(error), code).toBe(code)
            expect(commandsOf('close'), code).toHaveLength(1)
            expect(commandsOf('plan'), code).toHaveLength(0)
            expect(fake.startedCount, code).toBe(0)
            expect(fake.files.size, code).toBe(0)
            expect(warned(), code).toBe('')
            expect(zero(s.storage), code).toBe(true)
        }
    })

    test('NP-K1 a wrong key reaches the real refusal of the model: sealAuth, fallback, storage zero', async () => {
        const wrong = KEY.slice()
        wrong[0] ^= 1
        const s = await arrangeSealed(wrong)
        const end = await runNativeRtbAssets(LINK, s.plan, s.outer.length, CHUNK_MAX, depsOf().deps)
        expect(end).toEqual({ kind: 'fallback', reason: 'sealAuth' })
        expect(fake.slotState()).toBe('none')
        expect(zero(s.storage)).toBe(true)
    })

    test('NP-K1 a handoff already wiped falls back as sealBad with no unseal call (E4 take null)', async () => {
        const s = await arrangeSealed()
        s.handoff.wipe()
        const end = await runNativeRtbAssets(LINK, s.plan, s.outer.length, CHUNK_MAX, depsOf().deps)
        expect(end).toEqual({ kind: 'fallback', reason: 'sealBad' })
        expect(commandsOf('unseal')).toHaveLength(0)
        expect(commandsOf('close')).toHaveLength(1)
        expect(fake.slotState()).toBe('none')
    })

    test('NP-K1 the storage is zero when the unseal call rejects and when it resolves (MP1)', async () => {
        const rejected = await arrangeSealed()
        fake.ctl.fail(cmd('unseal'), 1, 'internal')
        await runNativeRtbAssets(LINK, rejected.plan, rejected.outer.length, CHUNK_MAX, depsOf().deps)
        expect(zero(rejected.storage)).toBe(true)
        fake.reset()
        const resolved = await arrangeSealed()
        const held = new Promise<void>((resolve) => { fake.ctl.onStart = resolve })
        await runNativeRtbAssets(LINK, resolved.plan, resolved.outer.length, CHUNK_MAX, depsOf().deps)
        await held
        expect(zero(resolved.storage)).toBe(true)
    })

    test('NP-R4 a plan without a handoff sends no unseal (compatibility guard, passes before and after)', async () => {
        const a = await arrange({ 'a.png': 'aa' })
        const end = await run(a)
        expect(end.kind).toBe('ended')
        expect(commandsOf('unseal')).toHaveLength(0)
    })
})
