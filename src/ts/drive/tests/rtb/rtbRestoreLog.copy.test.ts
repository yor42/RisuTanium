/**
 * The restore-timing recorder (#2111 E3 kit) driven through the real `copyRtbEntries` over a real `.rtb` writer file, with
 * the native command mocked at `@tauri-apps/api/core`. The same fixture runs again in a separate module graph where
 * `MEASURE` is false: that run is the reference every "the copy did not notice" assertion compares against.
 *
 * Labels: T1 is a new-behaviour check (the base has no defect; it fails there by assertion because no command call is
 * made). T2 is a compatibility guard that passes on the base. In T4, T7 and T7b the comparison with the unlogged run is a
 * compatibility guard that passes on the base; the assertions about the recorder's own rows and call counts are new-behaviour
 * checks. A mocked invoke says nothing about the native
 * command; the Rust tests and the device rows cover that.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { copyRtbEntries, type CopyEnd, type RtbCopyDeps, type RtbCopyPlan } from 'src/ts/drive/rtbRestoreCopy'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { writeRtbFile } from './rtbRestoreFixtures'
import { MemoryByteStore, planOfBytes } from './rtbInstallFixtures'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
const mocks = vi.hoisted(() => ({
    invoke: vi.fn(),
    alertError: vi.fn(),
    pageFault: { on: false },
}))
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
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({ ...await importOriginal<typeof import('@tauri-apps/api/core')>(), invoke: mocks.invoke }))
vi.mock('src/ts/alert', async (importOriginal) => ({ ...await importOriginal<typeof import('src/ts/alert')>(), alertError: mocks.alertError }))
vi.mock('src/ts/drive/rtbCopyTimers', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/drive/rtbCopyTimers')>()
    return {
        ...original,
        // The copy hands this one to the recorder as its page source.
        rtbCopyLogPage: () => {
            if (mocks.pageFault.on) {
                throw new Error('page snapshot fault')
            }
            return original.rtbCopyLogPage()
        },
    }
})

const LOG = 'restore-timing.jsonl'
const PROFILE = 'restore-profile.json'
const COMMAND = 'measure_restore_log_write'
const encoder = new TextEncoder()

interface LogWrite {
    file: string
    text: string
    append: boolean
}

type LogRow = { type: string } & Record<string, unknown>

let world: RtbWorld
let unlogged: CopyFn
let unloggedLog: typeof import('src/ts/drive/rtbRestoreLog')
const unhandled: unknown[] = []
const uncaught: unknown[] = []
const recordUnhandled = (reason: unknown): void => { unhandled.push(reason) }
const recordUncaught = (error: unknown): void => { uncaught.push(error) }

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
    unlogged = await unloggedCopy()
    // The recorder loads these lazily; the graph reset above emptied the registry, so load them again before any run to keep a run's timing independent of module loading.
    await import('@tauri-apps/api/core')
    await import('src/ts/storage/database.svelte')
})

beforeEach(() => {
    unhandled.length = 0
    uncaught.length = 0
    process.on('unhandledRejection', recordUnhandled)
    process.on('uncaughtException', recordUncaught)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    mocks.invoke.mockReset()
    mocks.alertError.mockReset()
    mocks.pageFault.on = false
    mocks.invoke.mockImplementation(async (command: string) => command === 'measure_asset_status' ? statusOf() : null)
})

afterEach(() => {
    process.off('unhandledRejection', recordUnhandled)
    process.off('uncaughtException', recordUncaught)
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

function statusOf(windows: number[] = [], closed = windows.length): Record<string, unknown> {
    return {
        window: 1000,
        files: closed * 1000,
        elapsedMs: 1234,
        totals: { write: { n: 1, us: 2, maxUs: 3 } },
        windows: windows.map((w) => ({ w, files: (w + 1) * 1000, wallMs: 5, stages: {} })),
        windowsClosed: closed,
    }
}

async function fileOfEntries(count: number): Promise<Uint8Array> {
    const assets: Record<string, Uint8Array> = {}
    for (let i = 0; i < count; i++) {
        assets[`entry-${i}.png`] = encoder.encode(`body-${i}`)
    }
    return (await writeRtbFile({ world, assets })).bytes
}

function logWrites(): LogWrite[] {
    return mocks.invoke.mock.calls
        .filter((call) => call[0] === COMMAND)
        .map((call) => call[1] as LogWrite)
}

function logRows(): LogRow[] {
    return logWrites()
        .filter((write) => write.file === LOG && write.append)
        .flatMap((write) => write.text.split('\n').filter((line) => line !== ''))
        .map((line) => JSON.parse(line) as LogRow)
}

function endRow(): LogRow {
    const rows = logRows().filter((row) => row.type === 'end')
    expect(rows).toHaveLength(1)
    return rows[0]
}

/** A yield budget that advances the fake clock by one flush period at each of its first `ticks` calls, then stays still. */
function advancingBudget(ticks: number): RtbCopyDeps['yieldBudget'] {
    let used = 0
    return () => ({
        noteYielded() { },
        async maybeYield() {
            if (used < ticks) {
                used++
                await vi.advanceTimersByTimeAsync(5000)
            }
        },
    })
}

async function settle(): Promise<void> {
    // Lets the chain's pending steps and the profile's timeouts finish; no copy is running.
    for (let i = 0; i < 4; i++) {
        await vi.advanceTimersByTimeAsync(3000)
        for (let turn = 0; turn < 5; turn++) {
            await new Promise<void>((resolve) => setImmediate(resolve))
        }
    }
}

interface Outcome {
    end: CopyEnd
    errors: string[]
}

type CopyFn = typeof copyRtbEntries

async function runCopy(copy: CopyFn, plan: RtbCopyPlan, ticks: number, deps: Partial<RtbCopyDeps> = {}): Promise<Outcome> {
    const errors: string[] = []
    const end = await copy(plan, { busy: { end() { } } as never }, {
        store: async () => new MemoryByteStore(),
        createPipeline: async () => null,
        noteAndSettle: async () => { },
        refuseWhileBusy: () => false,
        yieldBudget: advancingBudget(ticks),
        error: (text) => { errors.push(text) },
        wait: () => { },
        ...deps,
    })
    return { end, errors }
}

/** The copy of a build whose `MEASURE` is false, in its own module graph. */
async function unloggedCopy(): Promise<CopyFn> {
    vi.resetModules()
    vi.doMock('src/ts/process/memory/measureFlag', () => ({ MEASURE: false }))
    try {
        unloggedLog = await import('src/ts/drive/rtbRestoreLog')
        return (await import('src/ts/drive/rtbRestoreCopy')).copyRtbEntries
    } finally {
        vi.doUnmock('src/ts/process/memory/measureFlag')
    }
}

describe('the recorder through the copy', () => {
    test('T1 (new-behaviour check; fails on the base by assertion): a copy writes a header, native rows and one end row that matches the CopyEnd, and rewrites the profile', async () => {
        const plan = await planOfBytes(await fileOfEntries(10))
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date', 'performance'] })
        const { end } = await runCopy(copyRtbEntries, plan, 3)
        await settle()
        expect(end.kind).toBe('copied')
        const writes = logWrites()
        expect(writes.length).toBeGreaterThan(0)
        const rows = logRows()
        expect(rows[0]).toMatchObject({ type: 'header', v: 2, profile: PROFILE, assets: 10, inlays: 0, sourceSize: plan.source.size })
        expect(rows.filter((row) => row.type === 'native').length).toBeGreaterThanOrEqual(3)
        expect(endRow()).toMatchObject({ outcome: 'copied', cause: null })
        expect(new Set(rows.map((row) => row.runId)).size).toBe(1)
        const profiles = writes.filter((write) => write.file === PROFILE)
        expect(profiles.length).toBeGreaterThanOrEqual(1)
        expect(profiles.every((write) => !write.append)).toBe(true)
        expect(JSON.parse(profiles[profiles.length - 1].text)).toMatchObject({ v: 2, measure: true })
        expect(JSON.parse(profiles[profiles.length - 1].text).finishedAt).not.toBeNull()
        expect(unhandled).toEqual([])
    })

    test('T2 (guard; passes before and after): with MEASURE false the copy makes no command call, no interval and no listener, and ends the same', async () => {
        const plan = await planOfBytes(await fileOfEntries(10))
        const interval = vi.spyOn(globalThis, 'setInterval')
        const listener = vi.spyOn(document, 'addEventListener')
        const calls = mocks.invoke.mock.calls.length
        const reference = await runCopy(unlogged, plan, 0)
        expect(reference.end.kind).toBe('copied')
        expect(interval).not.toHaveBeenCalled()
        expect(listener).not.toHaveBeenCalled()
        expect(mocks.invoke.mock.calls.length).toBe(calls)
        expect(logWrites()).toEqual([])
    })

    test('T2b (guard; passes before and after): with MEASURE false the recorder itself starts no interval and no listener and makes no command call', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date', 'performance'] })
        const interval = vi.spyOn(globalThis, 'setInterval')
        const listener = vi.spyOn(document, 'addEventListener')
        const calls = mocks.invoke.mock.calls.length
        unloggedLog.startRestoreLog(
            () => ({ assets: 1, inlays: 0, bytesTotal: 1, sourceSize: 1 }),
            () => ({ entries: 0, bytes: 0 }),
            { page: () => null, series: () => [], native: async () => null, generation: () => 0 },
        )
        unloggedLog.noteRestoreLogError(new Error('x'))
        unloggedLog.stopRestoreLog('threw')
        await settle()
        expect(interval).not.toHaveBeenCalled()
        expect(listener).not.toHaveBeenCalled()
        expect(mocks.invoke.mock.calls.length).toBe(calls)
    })

    test('T4 (guard; passes on the base with no writes): the number of command calls does not depend on the number of entries', async () => {
        const counts: number[] = []
        for (const entries of [10, 200]) {
            mocks.invoke.mockClear()
            const plan = await planOfBytes(await fileOfEntries(entries))
            vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date', 'performance'] })
            const { end } = await runCopy(copyRtbEntries, plan, 4)
            await settle()
            vi.useRealTimers()
            expect(end.kind).toBe('copied')
            counts.push(logWrites().length)
        }
        expect(counts[0]).toBeGreaterThan(0)
        expect(counts[0]).toBe(counts[1])
    })
})

describe('a failing or silent native side', () => {
    async function referenceRun(plan: RtbCopyPlan, ticks: number, deps: Partial<RtbCopyDeps> = {}): Promise<Outcome> {
        return runCopy(unlogged, plan, ticks, deps)
    }

    test('T7 (guard; passes on the base): a write that rejects leaves the CopyEnd as it was, raises no unhandled rejection and stops after three failures', async () => {
        const plan = await planOfBytes(await fileOfEntries(20))
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date', 'performance'] })
        const reference = await referenceRun(plan, 10)
        mocks.invoke.mockImplementation(async (command: string) => {
            if (command === COMMAND) {
                throw new Error('disk full')
            }
            return command === 'measure_asset_status' ? statusOf() : null
        })
        const logged = await runCopy(copyRtbEntries, plan, 10)
        await settle()
        expect(logged.end).toEqual(reference.end)
        expect(logged.errors).toEqual(reference.errors)
        expect(unhandled).toEqual([])
        expect(uncaught).toEqual([])
        expect(logWrites()).toHaveLength(3)
    })

    test('T7 (guard; passes on the base): a write that never settles does not hold the copy and leaves the CopyEnd as it was', async () => {
        const plan = await planOfBytes(await fileOfEntries(20))
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date', 'performance'] })
        const reference = await referenceRun(plan, 10)
        mocks.invoke.mockImplementation((command: string) => command === COMMAND
            ? new Promise<never>(() => { })
            : Promise.resolve(command === 'measure_asset_status' ? statusOf() : null))
        const logged = await runCopy(copyRtbEntries, plan, 10)
        await settle()
        expect(logged.end).toEqual(reference.end)
        expect(logged.errors).toEqual(reference.errors)
        expect(unhandled).toEqual([])
        expect(uncaught).toEqual([])
        // One call is in flight and the chain waits for it: nothing else is issued.
        expect(logWrites()).toHaveLength(1)
    })
})

describe('T7b (guard; passes on the base: no recorder exists): recorder faults leave the copy, its facts and its messages as they were', () => {
    interface Fault {
        name: string
        arm(): void
        deps?: Partial<RtbCopyDeps>
        /** The end row must exist and report a fault. */
        endRow?: boolean
    }

    const throwingName = (): unknown => ({
        get name(): string {
            throw new Error('name getter')
        },
    })

    const faults: Fault[] = [
        {
            name: '(a) navigator.getBattery rejects',
            arm: () => {
                vi.stubGlobal('navigator', { userAgent: 'UA-FIXTURE', hardwareConcurrency: 4, getBattery: () => Promise.reject(new Error('battery')) })
            },
        },
        {
            name: '(b) the page snapshot throws',
            arm: () => { mocks.pageFault.on = true },
        },
        {
            name: '(c) startRestoreLog fails synchronously (visibilitychange listener throws)',
            arm: () => {
                const original = document.addEventListener.bind(document)
                vi.spyOn(document, 'addEventListener').mockImplementation((type: string, ...rest: unknown[]) => {
                    if (type === 'visibilitychange') {
                        throw new Error('listener')
                    }
                    return (original as (...args: unknown[]) => void)(type, ...rest)
                })
            },
        },
        {
            name: '(d) the copy\'s catch-all meets an error whose name getter throws',
            arm: () => { },
            deps: { store: async () => { throw throwingName() } },
        },
        {
            name: '(e1) screen throws while the profile is built',
            arm: () => {
                vi.stubGlobal('screen', { get width(): number { throw new Error('screen') }, height: 1 })
            },
        },
        {
            name: '(e2) navigator.hardwareConcurrency throws while the profile is built',
            arm: () => {
                vi.stubGlobal('navigator', { userAgent: 'UA-FIXTURE', get hardwareConcurrency(): number { throw new Error('cores') } })
            },
        },
        {
            name: '(e3) navigator.storage.estimate rejects',
            arm: () => {
                vi.stubGlobal('navigator', { userAgent: 'UA-FIXTURE', hardwareConcurrency: 4, storage: { estimate: () => Promise.reject(new Error('estimate')) } })
            },
        },
    ]

    for (const fault of faults) {
        test(fault.name, async () => {
            const plan = await planOfBytes(await fileOfEntries(20))
            vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date', 'performance'] })
            fault.arm()
            const reference = await runCopy(unlogged, plan, 8, fault.deps)
            mocks.invoke.mockClear()
            const logged = await runCopy(copyRtbEntries, plan, 8, fault.deps)
            await settle()
            expect(logged.end).toEqual(reference.end)
            expect(logged.errors).toEqual(reference.errors)
            expect(mocks.alertError).not.toHaveBeenCalled()
            expect(unhandled).toEqual([])
            expect(uncaught).toEqual([])
            // Only (e3) is a fault the profile's own per-source fallback absorbs; each counts or is absorbed without a trace in the copy.
            expect(Number(endRow().faults)).toBeGreaterThan(0)
        })
    }
})
