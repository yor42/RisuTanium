// @vitest-environment node
/**
 * The put measurement of the Tauri backend: with the measurement flag and the localStorage switch on, `putUnit` times
 * its `has` and its `write` apart into the page tally; with either off it records nothing. The timing only wraps: the
 * same commands run in the same order, the flush status is the same and the same errors are thrown. The native read is
 * best effort. Runs on the desktop command stand-ins, so a pass says nothing about the Rust commands.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = await vi.hoisted(async () => {
    const CAP_BYTES = 4 * 1024 * 1024
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const fake = await import('src/ts/storage/tests/tauriDesktopFake')
    const desktop = fake.createDesktopInvoke(fs, { cap: CAP_BYTES })
    const bounded = fake.createBoundedFs(fs, { cap: CAP_BYTES })
    const paths = (await import('src/ts/storage/tests/tauriPathFake')).createFakeTauriPaths()
    const flag = { measure: true }
    /** The platform the transport sees: `android` sends every body as base64 `write_chunk` calls. */
    const os = { type: 'windows' }
    /** Milliseconds a command waits before it runs, by command name. */
    const delays: Record<string, number> = {}
    /** The commands as they were called, in order. */
    const calls: string[] = []
    /** What `measure_put_status` answers; `undefined` makes the command fail as a normal build's would. */
    const native: { status: unknown, resets: number } = { status: undefined, resets: 0 }
    /** Rejects the next durable write when set. */
    const fault: { write: Error | undefined } = { write: undefined }
    async function invoke(command: string, args?: unknown, options?: { headers?: Record<string, string> }): Promise<unknown> {
        if (command === 'measure_put_status') {
            if (native.status === undefined) {
                throw new Error('unknown command')
            }
            return native.status
        }
        if (command === 'measure_put_reset') {
            native.resets++
            return undefined
        }
        calls.push(command)
        const wait = delays[command]
        if (wait !== undefined) {
            await new Promise<void>(resolve => setTimeout(resolve, wait))
        }
        if (command !== 'write_durable') {
            return desktop.invoke(command, args, options)
        }
        if (fault.write !== undefined) {
            throw fault.write
        }
        await desktop.invoke(command, args, options)
        return { flushed: true }
    }
    return { fs, desktop, bounded, paths, flag, os, delays, calls, native, fault, invoke }
})

vi.mock('@tauri-apps/plugin-fs', () => h.bounded.module)
vi.mock('@tauri-apps/api/path', () => h.paths.pathModule)
vi.mock('@tauri-apps/api/core', () => ({ ...h.paths.coreModule, invoke: h.invoke }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => h.os.type }))
vi.mock('src/ts/process/memory/measureFlag', () => ({
    get MEASURE() {
        return h.flag.measure
    },
}))

import { Store2OverwriteRefusedError, Store2UnknownOutcomeError, createTauriBackend, type Store2Backend } from 'src/ts/storage/store2/backend'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { putSplitNote, putTallySnapshot, readNativePutStatus, resetPutMeasure } from 'src/ts/storage/store2/putMeasure'
import { bytesOf, unitKey } from './backendConformance'

function stage(n: number, us: number): { n: number, us: number, maxUs: number } {
    return { n, us, maxUs: us }
}

function nativeStatus(): unknown {
    return {
        files: 3,
        totals: { decode: stage(3, 700), create: stage(3, 1000), write: stage(3, 2000), sync: stage(3, 3000), rename: stage(3, 4000), dirSync: stage(3, 5000), other: stage(3, 6000), wall: stage(3, 21700) },
        command: stage(3, 30000),
    }
}

async function open(platform: 'windows' | 'posix' = 'windows'): Promise<Store2Backend> {
    return createTauriBackend(createTauriFilesStore({ platform }))
}

describe('tauri backend put measurement', () => {
    beforeEach(async () => {
        h.fs.reset()
        h.desktop.reset()
        h.bounded.reset()
        h.paths.reset()
        h.fs.setPlatform('windows')
        resetByteTransportForTests()
        h.flag.measure = true
        h.os.type = 'windows'
        h.calls.length = 0
        h.native.status = undefined
        h.native.resets = 0
        h.fault.write = undefined
        for (const command of Object.keys(h.delays)) {
            delete h.delays[command]
        }
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'risu-measure-import' ? 'on' : null })
        await resetPutMeasure()
    })
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    test('with the switch on a put records its has time and its write time apart', async () => {
        const backend = await open()
        h.delays.app_fs_exists = 25
        h.delays.write_durable = 60
        h.calls.length = 0

        expect(await backend.putUnit(unitKey(1), bytesOf(1))).toEqual({ flushed: true })

        const tally = putTallySnapshot()
        expect(tally.puts).toBe(1)
        expect(tally.hasMs).toBeGreaterThanOrEqual(20)
        expect(tally.hasMs).toBeLessThan(55)
        expect(tally.writeMs).toBeGreaterThanOrEqual(55)
        expect(tally.hasMaxMs).toBe(tally.hasMs)
        expect(tally.writeMaxMs).toBe(tally.writeMs)
        expect(h.calls.indexOf('app_fs_exists')).toBeGreaterThanOrEqual(0)
        expect(h.calls.indexOf('app_fs_exists')).toBeLessThan(h.calls.indexOf('write_durable'))
    })

    test('the measured put runs the same commands in the same order as an unmeasured one', async () => {
        const backend = await open()
        h.calls.length = 0
        await backend.putUnit(unitKey(1), bytesOf(1))
        const measured = [...h.calls]

        vi.stubGlobal('localStorage', { getItem: () => null })
        h.calls.length = 0
        await backend.putUnit(unitKey(2), bytesOf(1))

        expect(h.calls).toEqual(measured)
        expect(putTallySnapshot().puts).toBe(1)
    })

    test.each(['flag off', 'switch off'])('with the %s a put records nothing and still writes', async (which) => {
        if (which === 'flag off') {
            h.flag.measure = false
        } else {
            vi.stubGlobal('localStorage', { getItem: () => null })
        }
        const backend = await open()
        expect(await backend.putUnit(unitKey(1), bytesOf(1))).toEqual({ flushed: true })
        expect(putTallySnapshot()).toEqual({ puts: 0, hasMs: 0, hasMaxMs: 0, writeMs: 0, writeMaxMs: 0 })
        expect(h.fs.files.has(unitKey(1))).toBe(true)
    })

    test('a put on an existing key still refuses and records nothing', async () => {
        const backend = await open()
        await backend.putUnit(unitKey(1), bytesOf(1))
        await resetPutMeasure()

        await expect(backend.putUnit(unitKey(1), bytesOf(2))).rejects.toBeInstanceOf(Store2OverwriteRefusedError)

        expect(putTallySnapshot().puts).toBe(0)
    })

    test('a rejected write is rethrown as before and records nothing', async () => {
        const backend = await open()
        const disk = new Error('disk full')
        h.fault.write = disk

        const failure = await backend.putUnit(unitKey(1), bytesOf(1)).catch((error: unknown) => error)

        expect(failure).toBeInstanceOf(Store2UnknownOutcomeError)
        expect((failure as Store2UnknownOutcomeError).cause).toBe(disk)
        expect(putTallySnapshot().puts).toBe(0)
    })

    test('the native status reads null when the build has none and the note says so', async () => {
        expect(await readNativePutStatus()).toBeNull()
        const backend = await open()
        await backend.putUnit(unitKey(1), bytesOf(1))
        const note = await putSplitNote()
        expect(note).toMatch(/^commit: put split, 1 puts, has [\d.]+ ms \(max [\d.]+\), write [\d.]+ ms \(max [\d.]+\), native n\/a$/)
    })

    test('a native status that is malformed reads as null', async () => {
        h.native.status = { files: 1, totals: {}, command: stage(1, 1) }
        expect(await readNativePutStatus()).toBeNull()
    })

    test('the note carries the native command wall and the stages in milliseconds', async () => {
        h.native.status = nativeStatus()
        const note = await putSplitNote()
        expect(note).toContain('native 3 puts, cmd 30.0 ms, wall 21.7, decode/create/write/sync/rename/dirSync/other 0.7/1.0/2.0/3.0/4.0/5.0/6.0 ms')
    })

    test('a reset clears the page tally and asks the native side to clear', async () => {
        const backend = await open()
        await backend.putUnit(unitKey(1), bytesOf(1))
        expect(putTallySnapshot().puts).toBe(1)
        const before = h.native.resets

        await resetPutMeasure()

        expect(putTallySnapshot().puts).toBe(0)
        expect(h.native.resets).toBe(before + 1)
    })

    test('on android a put goes out as write_chunk, the page tally counts it and the note shows the native count beside it', async () => {
        h.fs.setPlatform('posix')
        h.os.type = 'android'
        resetByteTransportForTests()
        // The Rust command always answers {flushed}; the stand-in does so only on request.
        h.desktop.chunk.reportFlushes()
        const backend = await open('posix')
        h.calls.length = 0

        expect(await backend.putUnit(unitKey(1), bytesOf(1))).toEqual({ flushed: true })

        expect(h.calls.filter(command => command === 'write_chunk')).toHaveLength(1)
        expect(h.calls).not.toContain('write_durable')
        expect(putTallySnapshot().puts).toBe(1)
        // The native stand-in answers with one timed entry per write_chunk command it saw.
        const nativeEntries = h.calls.filter(command => command === 'write_chunk').length
        const status = nativeStatus() as { files: number }
        status.files = nativeEntries
        h.native.status = status
        const note = await putSplitNote()
        expect(note).toContain(', 1 puts, has ')
        expect(note).toContain('native 1 puts, cmd 30.0 ms')
        expect(note).toContain('decode/create/write/sync/rename/dirSync/other')
    })

    test('the second note of a streamed commit says it is cumulative', async () => {
        h.native.status = nativeStatus()
        expect(await putSplitNote()).toMatch(/^commit: put split, /)
        expect(await putSplitNote(true)).toMatch(/^commit: put split \(cumulative\), /)
    })

    test('the note is empty with the flag off', async () => {
        h.flag.measure = false
        h.native.status = nativeStatus()
        expect(await putSplitNote()).toBe('')
    })

    test('with the flag off the helpers are inert', async () => {
        h.flag.measure = false
        h.native.status = nativeStatus()
        const before = h.native.resets
        expect(await readNativePutStatus()).toBeNull()
        await resetPutMeasure()
        expect(h.native.resets).toBe(before)
    })
})
