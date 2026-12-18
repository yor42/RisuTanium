/**
 * The restore-timing recorder (#2111 E3 kit) called directly, with the copy's timers driven by hand and the native command
 * mocked at `@tauri-apps/api/core`. Every test is a new-module guard: the module did not exist before this change, so the
 * base fails each of them only by import. A mocked invoke says nothing about the native command.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    noteRtbCopyEntries,
    noteRtbCopyStage,
    readRtbCopyNativeStatus,
    resetRtbCopyTimers,
    rtbCopyLogPage,
    rtbCopyPageSnapshot,
    rtbCopyResetGeneration,
    rtbCopySeriesSnapshot,
} from 'src/ts/drive/rtbCopyTimers'
import { noteRestoreLogError, startRestoreLog, stopRestoreLog, type RestoreLogProgress } from 'src/ts/drive/rtbRestoreLog'

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('src/ts/storage/database.svelte', () => ({
    appVer: '1.2.3-FIXTURE',
    DBState: { db: { openAIKey: 'sk-FIXTURE-DB' } },
}))

const LOG = 'restore-timing.jsonl'
const PROFILE = 'restore-profile.json'
const COMMAND = 'measure_restore_log_write'
const SECRET = 'sk-FIXTURE'

interface LogWrite {
    file: string
    text: string
    append: boolean
}

type LogRow = { type: string } & Record<string, unknown>

let statusNow: () => unknown
let done: RestoreLogProgress
const unhandled: unknown[] = []
const recordUnhandled = (reason: unknown): void => { unhandled.push(reason) }

function statusOf(windows: number[], closed: number): Record<string, unknown> {
    return {
        window: 1000,
        files: closed * 1000,
        elapsedMs: 4321,
        totals: { write: { n: 1, us: 2, maxUs: 3 } },
        windows: windows.map((w) => ({ w, files: (w + 1) * 1000, wallMs: 5, stages: {} })),
        windowsClosed: closed,
    }
}

function range(first: number, last: number): number[] {
    return Array.from({ length: last - first + 1 }, (_, i) => first + i)
}

beforeEach(() => {
    unhandled.length = 0
    process.on('unhandledRejection', recordUnhandled)
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date', 'performance'] })
    mocks.invoke.mockReset()
    statusNow = () => statusOf([], 0)
    done = { entries: 0, bytes: 0 }
    mocks.invoke.mockImplementation(async (command: string) => command === 'measure_asset_status' ? statusNow() : null)
    vi.stubGlobal('navigator', {
        userAgent: 'UA-FIXTURE',
        hardwareConcurrency: 8,
        deviceMemory: 4,
        userAgentData: { getHighEntropyValues: async () => ({ model: 'M-FIXTURE', platformVersion: '14', uaFullVersion: '120.0', brands: [{ brand: SECRET }] }) },
        storage: { estimate: async () => ({ usage: 10, quota: 20, usageDetails: { secret: SECRET } }) },
        getBattery: async () => ({ level: 0.5, charging: true, addEventListener() { }, removeEventListener() { } }),
    })
    vi.stubGlobal('screen', { width: 1080, height: 2400 })
})

afterEach(async () => {
    // A run a test left open writes its stop rows on its chain; let them land before the next test's mock is reset.
    stopRestoreLog('threw')
    await settle()
    process.off('unhandledRejection', recordUnhandled)
    vi.useRealTimers()
    vi.unstubAllGlobals()
    localStorage.clear()
})

const sources = { page: rtbCopyLogPage, series: rtbCopySeriesSnapshot, native: readRtbCopyNativeStatus, generation: rtbCopyResetGeneration }

function begin(): void {
    startRestoreLog(() => ({ assets: 3, inlays: 1, bytesTotal: 99, sourceSize: 1234 }), () => done, sources)
}

function writes(): LogWrite[] {
    return mocks.invoke.mock.calls.filter((call) => call[0] === COMMAND).map((call) => call[1] as LogWrite)
}

function rows(): LogRow[] {
    return writes()
        .filter((write) => write.file === LOG && write.append)
        .flatMap((write) => write.text.split('\n').filter((line) => line !== ''))
        .map((line) => JSON.parse(line) as LogRow)
}

async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await vi.advanceTimersByTimeAsync(3000)
        for (let turn = 0; turn < 5; turn++) {
            await new Promise<void>((resolve) => setImmediate(resolve))
        }
    }
}

/** Advances `ms` in flush periods, letting each tick's chain step finish before the next. */
async function run(ms: number): Promise<void> {
    for (let at = 0; at < ms; at += 5000) {
        await vi.advanceTimersByTimeAsync(5000)
        for (let turn = 0; turn < 5; turn++) {
            await new Promise<void>((resolve) => setImmediate(resolve))
        }
    }
}

describe('T5 rows of one run', () => {
    test('a tick row carries the page snapshot of its tick, dueAt counts from the start, and the series rows cross a 5000 boundary', async () => {
        begin()
        resetRtbCopyTimers()
        noteRtbCopyStage('crc', 5)
        noteRtbCopyEntries(5000)
        done = { entries: 5000, bytes: 77 }
        await run(30000)
        noteRtbCopyStage('crc', 7)
        const expectedPage = rtbCopyPageSnapshot()
        await run(5000)
        done = { entries: 5001, bytes: 78 }
        await run(25000)
        await settle()
        const all = rows()
        const ticks = all.filter((row) => row.type === 'tick')
        expect(ticks.length).toBeGreaterThanOrEqual(2)
        const head = all[0]
        expect(head).toMatchObject({ type: 'header', v: 2, sourceSize: 1234, assets: 3, inlays: 1, bytesTotal: 99, profile: PROFILE })
        expect(ticks[0].dueAt).toBe(Number(head.pt) + 30000)
        expect(ticks[1].dueAt).toBe(Number(head.pt) + 60000)
        expect(ticks[0].page).toMatchObject({ crc: { n: 1, ms: 5, maxMs: 5 } })
        expect(ticks[1].page).toMatchObject({ crc: { n: 2, ms: 12, maxMs: 7 } })
        expect(ticks[1].page).toEqual(expectedPage)
        expect(ticks[0].done).toEqual({ entries: 5000, bytes: 77 })
        const series = all.filter((row) => row.type === 'series')
        expect(series.map((row) => row.entries)).toEqual([5000])
    })

    test('stop appends the outstanding series rows and the end row before the final native row, which is flagged final', async () => {
        begin()
        resetRtbCopyTimers()
        noteRtbCopyEntries(5000)
        noteRtbCopyEntries(10000)
        stopRestoreLog({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'busy', facts: { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }, shown: true })
        await settle()
        const all = rows()
        const order = all.map((row) => row.type)
        expect(order.filter((type) => type === 'series')).toHaveLength(2)
        expect(order.lastIndexOf('series')).toBeLessThan(order.indexOf('end'))
        expect(order.indexOf('end')).toBeLessThan(order.lastIndexOf('native'))
        const final = all[all.length - 1]
        expect(final).toMatchObject({ type: 'native', final: true })
        expect(all.find((row) => row.type === 'end')).toMatchObject({ outcome: 'nothing-replaced', cause: 'busy', faults: 0 })
    })

    test('native rows carry each window once, a gap is counted as missed, and totals follow only a tick row and the final read', async () => {
        begin()
        resetRtbCopyTimers()
        statusNow = () => statusOf([0, 1, 2], 3)
        await run(5000)
        statusNow = () => statusOf([0, 1, 2, 3, 4], 5)
        await run(5000)
        statusNow = () => statusOf(range(7, 14), 15)
        await run(5000)
        await run(15000)
        statusNow = () => statusOf(range(7, 16), 17)
        await run(5000)
        stopRestoreLog({ kind: 'copied', facts: { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } } })
        await settle()
        const natives = rows().filter((row) => row.type === 'native')
        const seen = natives.flatMap((row) => (row.windows as Array<{ w: number }>).map((window) => window.w))
        expect(seen).toEqual([...new Set(seen)])
        expect(seen).toEqual([0, 1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
        expect(natives.map((row) => row.windowsMissed).filter((missed) => missed !== 0)).toEqual([2])
        const withTotals = natives.filter((row) => row.totals !== undefined)
        expect(withTotals.length).toBe(2)
        expect(withTotals[withTotals.length - 1]).toMatchObject({ final: true, elapsedMs: 4321 })
        expect(natives[0].totals).toBeUndefined()
    })

    test('a second run in the same page starts from zero: no page, series or native data until the copy resets the timers, and no window of the first run hides one of the second', async () => {
        begin()
        resetRtbCopyTimers()
        noteRtbCopyEntries(5000)
        statusNow = () => statusOf(range(0, 4), 5)
        await run(5000)
        stopRestoreLog({ kind: 'copied', facts: { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } } })
        await settle()
        const first = rows()
        const firstRunId = first[0].runId
        mocks.invoke.mockClear()
        statusNow = () => statusOf(range(0, 2), 3)
        begin()
        await run(30000)
        await settle()
        const before = rows()
        expect(before[0].runId).not.toBe(firstRunId)
        expect(before.filter((row) => row.type === 'native' || row.type === 'series')).toEqual([])
        expect(before.filter((row) => row.type === 'tick').every((row) => row.page === null)).toBe(true)
        resetRtbCopyTimers()
        await run(5000)
        await settle()
        const after = rows().filter((row) => row.type === 'native')
        expect(after.flatMap((row) => (row.windows as Array<{ w: number }>).map((window) => window.w))).toEqual([0, 1, 2])
        expect(rows().filter((row) => row.type === 'series')).toEqual([])
    })
})

describe('stop order and a run that was never stopped', () => {
    test('the end row is written even when the final native read never settles', async () => {
        begin()
        resetRtbCopyTimers()
        let stopped = false
        mocks.invoke.mockImplementation((command: string) => command === 'measure_asset_status' && stopped
            ? new Promise<never>(() => { })
            : Promise.resolve(command === 'measure_asset_status' ? statusOf([], 0) : null))
        stopped = true
        stopRestoreLog('threw')
        await settle()
        expect(rows().map((row) => row.type)).toEqual(['header', 'end'])
    })

    test('a run started over one that was never stopped begins from zero and leaves the first one detached', async () => {
        begin()
        resetRtbCopyTimers()
        statusNow = () => statusOf(range(0, 4), 5)
        await run(5000)
        const clear = vi.spyOn(globalThis, 'clearInterval')
        begin()
        expect(clear).toHaveBeenCalledTimes(1)
        resetRtbCopyTimers()
        statusNow = () => statusOf(range(0, 2), 3)
        mocks.invoke.mockClear()
        await run(5000)
        await settle()
        const second = rows().filter((row) => row.type === 'native')
        expect(second.flatMap((row) => (row.windows as Array<{ w: number }>).map((window) => window.w))).toEqual([0, 1, 2])
    })
})

describe('a run stopped before the copy reset the timers', () => {
    test('its rows carry no windows, totals or elapsed time of an earlier run, and its final native row is null', async () => {
        begin()
        resetRtbCopyTimers()
        statusNow = () => statusOf(range(0, 4), 5)
        await run(5000)
        stopRestoreLog('threw')
        await settle()
        mocks.invoke.mockClear()
        begin()
        stopRestoreLog('threw')
        await settle()
        const second = rows()
        expect(second.map((row) => row.type)).toEqual(['header', 'end', 'native'])
        expect(second[2]).toMatchObject({ native: null, final: true })
        expect(second[2].windows).toBeUndefined()
        expect(second[2].totals).toBeUndefined()
        expect(second[2].elapsedMs).toBeUndefined()
    })
})

describe('T6 no secrets and a closed profile', () => {
    test('the profile has exactly the listed keys, no fixture secret is written anywhere, and an error is recorded by its name only', async () => {
        localStorage.setItem('risu-api-key', `${SECRET}-LS`)
        begin()
        await vi.advanceTimersByTimeAsync(0)
        await settle()
        noteRestoreLogError(new Error(`${SECRET} /private/path`))
        stopRestoreLog('threw')
        await settle()
        const profiles = writes().filter((write) => write.file === PROFILE)
        expect(profiles).toHaveLength(2)
        expect(profiles.every((write) => !write.append)).toBe(true)
        const stopProfile = JSON.parse(profiles[1].text) as Record<string, unknown>
        expect(Object.keys(stopProfile).sort()).toEqual([
            'appVer', 'battery', 'deviceMemory', 'finishedAt', 'hardwareConcurrency', 'measure', 'mode', 'runId',
            'screen', 'startedAt', 'storage', 'uaData', 'userAgent', 'v',
        ])
        expect(stopProfile).toMatchObject({
            v: 2,
            appVer: '1.2.3-FIXTURE',
            measure: true,
            userAgent: 'UA-FIXTURE',
            hardwareConcurrency: 8,
            deviceMemory: 4,
            storage: { usage: 10, quota: 20 },
            screen: { width: 1080, height: 2400 },
            battery: { level: 0.5, charging: true },
            uaData: { model: 'M-FIXTURE', platformVersion: '14', uaFullVersion: '120.0' },
        })
        expect(Object.keys(stopProfile.uaData as object).sort()).toEqual(['model', 'platformVersion', 'uaFullVersion'])
        expect(Object.keys(stopProfile.storage as object).sort()).toEqual(['quota', 'usage'])
        expect(Object.keys(stopProfile.screen as object).sort()).toEqual(['dpr', 'height', 'width'])
        expect(stopProfile.finishedAt).not.toBeNull()
        expect(JSON.parse(profiles[0].text).finishedAt).toBeNull()
        const text = writes().map((write) => write.text).join('\n')
        expect(text).not.toContain(SECRET)
        expect(text).not.toContain('/private/path')
        expect(rows().find((row) => row.type === 'end')).toMatchObject({ outcome: 'threw', errorClass: 'Error' })
    })

    test('a source that never answers is cut off after its bound and the profile is still written', async () => {
        vi.stubGlobal('navigator', {
            userAgent: 'UA-FIXTURE',
            userAgentData: { getHighEntropyValues: () => new Promise<never>(() => { }) },
        })
        begin()
        await settle()
        const profiles = writes().filter((write) => write.file === PROFILE)
        expect(profiles).toHaveLength(1)
        expect(JSON.parse(profiles[0].text)).toMatchObject({ uaData: null, userAgent: 'UA-FIXTURE', finishedAt: null })
    })

    test('a run stopped before its profile was built writes the profile once, with finishedAt', async () => {
        begin()
        stopRestoreLog('threw')
        await settle()
        const profiles = writes().filter((write) => write.file === PROFILE)
        expect(profiles).toHaveLength(1)
        expect(JSON.parse(profiles[0].text).finishedAt).not.toBeNull()
    })

    test('a battery manager that arrives after stop gets no listener, and one that arrives in time reports its changes', async () => {
        const live = { level: 0.4, charging: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }
        let release: (value: typeof live) => void = () => { }
        vi.stubGlobal('navigator', { userAgent: 'UA', getBattery: () => new Promise<typeof live>((resolve) => { release = resolve }) })
        begin()
        stopRestoreLog('threw')
        release(live)
        await settle()
        expect(live.addEventListener).not.toHaveBeenCalled()

        const attached: Record<string, () => void> = {}
        const manager = {
            level: 0.9,
            charging: true,
            addEventListener: (type: string, listener: () => void) => { attached[type] = listener },
            removeEventListener: vi.fn(),
        }
        vi.stubGlobal('navigator', { userAgent: 'UA', getBattery: async () => manager })
        begin()
        await settle()
        attached.levelchange()
        stopRestoreLog('threw')
        await settle()
        expect(rows().filter((row) => row.type === 'event')).toEqual([expect.objectContaining({ ev: 'battery', level: 0.9, charging: true })])
        expect(manager.removeEventListener).toHaveBeenCalledTimes(2)
    })
})

describe('T7c a status read that never settles', () => {
    test('exactly one status call is made, the later ticks are counted as skipped, and the count shows in the next tick row', async () => {
        let release: (value: unknown) => void = () => { }
        let statusCalls = 0
        mocks.invoke.mockImplementation((command: string) => {
            if (command === 'measure_asset_status') {
                statusCalls++
                if (statusCalls === 1) {
                    return new Promise((resolve) => { release = resolve })
                }
                return Promise.resolve(statusOf([], 0))
            }
            return Promise.resolve(null)
        })
        begin()
        resetRtbCopyTimers()
        const k = 6
        await run(k * 5000)
        expect(statusCalls).toBe(1)
        release(statusOf([], 0))
        await settle()
        await run(5000)
        await settle()
        const ticks = rows().filter((row) => row.type === 'tick')
        expect(ticks.length).toBeGreaterThanOrEqual(1)
        expect(ticks[0].skippedTicks).toBe(k - 1)
    })
})

describe('the write cut-off and the copy-independent guards', () => {
    test('after three failed writes in a row no further write is made, even at stop', async () => {
        let fail = true
        mocks.invoke.mockImplementation(async (command: string) => {
            if (command === COMMAND && fail) {
                throw new Error('disk full')
            }
            return command === 'measure_asset_status' ? statusNow() : null
        })
        begin()
        resetRtbCopyTimers()
        await run(60000)
        await settle()
        expect(writes()).toHaveLength(3)
        expect(unhandled).toEqual([])
        fail = false
        stopRestoreLog('threw')
        await settle()
        expect(writes()).toHaveLength(3)
    })

    test('every export is inert and every call total when the run is missing', () => {
        expect(() => noteRestoreLogError(new Error('x'))).not.toThrow()
        expect(() => stopRestoreLog('threw')).not.toThrow()
        expect(() => startRestoreLog(() => { throw new Error('meta') }, () => done, sources)).not.toThrow()
        expect(mocks.invoke).not.toHaveBeenCalled()
    })
})
