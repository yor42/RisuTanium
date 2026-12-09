// @vitest-environment node
/**
 * The batched store2 unit write (`put_store2_units_b64`) through the real Tauri backend over the real
 * `createTauriFilesStore`, on the desktop command and file system stand-ins with the platform chosen per test. The
 * stand-in is built like the Rust command over the shared case table, so a pass is not evidence about the native command
 * or the bridge. What is under test: the capability is decided once at backend creation, one call is one mutex hold and one
 * native invoke, the per-unit outcomes keep `putUnit`'s error classes, and a batch never overwrites or goes past a stop.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    /** `WRITE_CHUNK_BYTES`: the per-call payload bound of Android, which the stand-in enforces on every request. */
    const CAP_BYTES = 8 * 1024 * 1024
    const desktop = (await import('src/ts/storage/tests/tauriDesktopFake')).createDesktopInvoke(fs, { cap: CAP_BYTES })
    const paths = (await import('src/ts/storage/tests/tauriPathFake')).createFakeTauriPaths()
    /** What the operating-system plugin answers; `throw` is a page without the plugin. */
    const os: { kind: string } = { kind: 'android' }
    /** The page's `localStorage`. */
    const knobs = new Map<string, string>()
    const flag = { measure: true }
    /** The desktop `write_durable` answers `{ flushed }` as the Rust command does. */
    async function invoke(command: string, args?: unknown, options?: { headers?: Record<string, string> }): Promise<unknown> {
        const reply = await desktop.invoke(command, args, options)
        return command === 'write_durable' ? { flushed: true } : reply
    }
    return { fs, desktop, paths, os, knobs, flag, invoke }
})

vi.mock('@tauri-apps/plugin-fs', () => h.fs.module)
vi.mock('@tauri-apps/api/path', () => h.paths.pathModule)
vi.mock('@tauri-apps/api/core', () => ({ ...h.paths.coreModule, invoke: h.invoke }))
vi.mock('@tauri-apps/plugin-os', () => ({
    type: () => {
        if (h.os.kind === 'throw') {
            throw new Error('no operating-system plugin')
        }
        return h.os.kind
    },
}))
vi.mock('src/ts/process/memory/measureFlag', () => ({
    get MEASURE() {
        return h.flag.measure
    },
}))

import {
    PUT_UNITS_MAX, PUT_UNITS_MAX_BYTES, Store2OverwriteRefusedError, Store2UnknownOutcomeError, createMemoryBackend, createTauriBackend,
    type Store2Backend, type UnitWrite,
} from 'src/ts/storage/store2/backend'
import { COMMIT_KEY } from 'src/ts/storage/store2/format/keys'
import { StoreInvalidKeyError } from 'src/ts/storage/store/errors'
import { createTauriFilesStore } from 'src/ts/storage/store/tauriFilesStore'
import { WRITE_CHUNK_BYTES, resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import { PUT_KNOB_KEY, takeStore2PutBatchStats } from 'src/ts/storage/tauriStore2Batch'
import { absentCommit, bytesOf, runBackendConformance, unit, unitKey } from './backendConformance'

type Os = 'android' | 'windows'

beforeEach(() => {
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => h.knobs.get(key) ?? null,
        setItem: (key: string, value: string) => { h.knobs.set(key, value) },
        removeItem: (key: string) => { h.knobs.delete(key) },
    })
})

afterEach(() => {
    vi.unstubAllGlobals()
})

function reset(os: string): void {
    h.os.kind = os
    h.flag.measure = true
    h.knobs.clear()
    h.fs.reset()
    h.desktop.reset()
    h.paths.reset()
    h.desktop.chunk.reportFlushes()
    h.fs.setPlatform(os === 'windows' ? 'windows' : 'posix')
    resetByteTransportForTests()
    takeStore2PutBatchStats()
}

async function open(os: string): Promise<Store2Backend> {
    return createTauriBackend(createTauriFilesStore({ platform: os === 'windows' ? 'windows' : 'posix' }))
}

/** The `putUnits` of a backend that batches; a test of the batch path fails here when it does not. */
function batchOf(backend: Store2Backend): (units: readonly UnitWrite[]) => ReturnType<NonNullable<Store2Backend['putUnits']>> {
    const offered = backend.putUnits
    if (offered === undefined) {
        throw new Error('the backend does not batch unit puts')
    }
    return (units) => offered.call(backend, units)
}

function putCalls(): number {
    return h.desktop.commands.filter((command) => command === 'put_store2_units_b64').length
}

function stored(key: string): number[] | null {
    const bytes = h.fs.files.get(key)
    return bytes === undefined ? null : [...bytes]
}

const OSES: readonly Os[] = ['android', 'windows']

for (const os of OSES) {
    describe(`tauri batched puts (${os})`, () => {
        runBackendConformance(`tauri putUnits (${os})`, async () => {
            reset(os)
            const backend = await open(os)
            return {
                backend,
                plant: async (key, bytes) => {
                    if (key !== 'store2') {
                        h.fs.plant(key, bytes)
                    }
                },
                failBatchFlushes: () => {
                    h.desktop.chunk.rewritePutReply((reply) => reply.map(() => ({ k: 'ok', flushed: false })))
                },
            }
        }, { compare: 'bytes', atomicUnits: false, putUnits: true })

        describe('one call', () => {
            beforeEach(() => reset(os))

            test('B2: ten units are one invoke, with no per-key existence check or chunk write, and their bytes are stored', async () => {
                const backend = await open(os)
                h.desktop.commands.length = 0
                const units = Array.from({ length: 10 }, (_, i) => unit(i + 1))
                const outcomes = await batchOf(backend)(units)

                expect(outcomes.every((outcome) => outcome.status === 'written' && outcome.flushed)).toBe(true)
                expect(putCalls()).toBe(1)
                expect(h.desktop.commands.filter((command) => command !== 'put_store2_units_b64')).toEqual([])
                for (const u of units) {
                    expect(stored(u.key)).toEqual([...u.bytes])
                }
            })

            test('P1: a batch at the byte cap stays within one chunk of payload and the cap plus its frame overhead', async () => {
                const backend = await open(os)
                const filler = Array.from({ length: PUT_UNITS_MAX - 1 }, (_, i) => unit(i + 2))
                const rest = PUT_UNITS_MAX_BYTES - filler.reduce((sum, u) => sum + u.bytes.length, 0)
                const units = [{ key: unitKey(1), bytes: new Uint8Array(rest) }, ...filler]
                await batchOf(backend)(units)

                expect(h.desktop.chunk.putBodySizes.length).toBe(1)
                const framed = PUT_UNITS_MAX_BYTES + PUT_UNITS_MAX * (8 + unitKey(1).length)
                expect(h.desktop.chunk.putBodySizes[0]).toBeLessThanOrEqual(framed)
                expect(Math.max(...h.desktop.payloads)).toBeLessThanOrEqual(WRITE_CHUNK_BYTES)
                expect(h.desktop.payloads.some((size) => size >= PUT_UNITS_MAX_BYTES)).toBe(true)
            })

            test('B3: an existing file is Store2OverwriteRefusedError and the later units are skipped', async () => {
                const backend = await open(os)
                h.fs.plant(unitKey(2), bytesOf(9, 9))
                const outcomes = await batchOf(backend)([unit(1), unit(2), unit(3)])

                expect(outcomes.map((outcome) => outcome.status)).toEqual(['written', 'failed', 'skipped'])
                const failed = outcomes[1]
                expect(failed.status === 'failed' && failed.error).toBeInstanceOf(Store2OverwriteRefusedError)
                expect(stored(unitKey(2))).toEqual([9, 9])
                expect(stored(unitKey(3))).toBeNull()
            })

            test.each(['write', 'check'] as const)('B3: a native %s error is Store2UnknownOutcomeError that keeps the native message as its cause', async (fault) => {
                const backend = await open(os)
                h.desktop.chunk.failPutKey(unitKey(2), fault)
                const outcomes = await batchOf(backend)([unit(1), unit(2), unit(3)])

                expect(outcomes.map((outcome) => outcome.status)).toEqual(['written', 'failed', 'skipped'])
                const failed = outcomes[1]
                expect(failed.status === 'failed' && failed.error).toBeInstanceOf(Store2UnknownOutcomeError)
                const cause = failed.status === 'failed' ? (failed.error as Error).cause : undefined
                expect(cause).toBeInstanceOf(Error)
                expect((cause as Error).message).toContain(unitKey(2))
                expect((cause as Error).message).toContain('injected fault')
                expect(stored(unitKey(3))).toBeNull()
            })

            test('B3: an unflushed unit is reported written with flushed false, and the later units are skipped', async () => {
                const backend = await open(os)
                h.desktop.chunk.failPutKey(unitKey(2), 'unflushed')
                const outcomes = await batchOf(backend)([unit(1), unit(2), unit(3)])

                expect(outcomes).toEqual([{ status: 'written', flushed: true }, { status: 'written', flushed: false }, { status: 'skipped' }])
                expect(stored(unitKey(2))).not.toBeNull()
                expect(stored(unitKey(3))).toBeNull()
            })

            test('B3: an ok entry without a flushed flag is not flushed', async () => {
                const backend = await open(os)
                h.desktop.chunk.rewritePutReply(() => [{ k: 'ok' }])
                expect(await batchOf(backend)([unit(1)])).toEqual([{ status: 'written', flushed: false }])
            })

            test('B3: a rejected call is an unknown outcome of the whole call, never all skipped', async () => {
                const backend = await open(os)
                h.desktop.chunk.failPutCalls('the reply was lost')
                const error = await batchOf(backend)([unit(1), unit(2)]).catch((e: unknown) => e)

                expect(error).toBeInstanceOf(Store2UnknownOutcomeError)
                expect((error as Error).cause).toBe('the reply was lost')
            })

            test('B3: a reply that breaks the stop rule is an unknown outcome', async () => {
                const backend = await open(os)
                h.desktop.chunk.rewritePutReply(() => [{ k: 'error', message: 'x' }, { k: 'ok', flushed: true }])
                await expect(batchOf(backend)([unit(1), unit(2)])).rejects.toBeInstanceOf(Store2UnknownOutcomeError)
            })

            test('B4: a commit-key write started during a batch waits for it to resolve', async () => {
                const backend = await open(os)
                const token = await absentCommit(backend)
                let release!: () => void
                h.desktop.chunk.holdPutCalls(new Promise<void>((resolve) => { release = resolve }))

                const batch = batchOf(backend)([unit(1)])
                await new Promise((resolve) => setTimeout(resolve, 20))
                const commit = backend.casCommit(token, bytesOf(1))
                await new Promise((resolve) => setTimeout(resolve, 20))
                expect(h.fs.files.has(COMMIT_KEY)).toBe(false)

                release()
                await batch
                await commit
                expect(h.fs.files.has(COMMIT_KEY)).toBe(true)
                expect(stored(unitKey(1))).not.toBeNull()
            })

            test('a rejected key never reaches the native side', async () => {
                const backend = await open(os)
                h.desktop.commands.length = 0
                await expect(batchOf(backend)([unit(1), { key: 'assets/x', bytes: bytesOf(1) }])).rejects.toBeInstanceOf(RangeError)
                expect(putCalls()).toBe(0)
            })
        })
    })
}

describe('the store call', () => {
    beforeEach(() => reset('android'))

    async function offered(platform: 'windows' | 'posix') {
        const store = createTauriFilesStore({ platform })
        await createTauriBackend(store)
        h.desktop.commands.length = 0
        const write = store.writeUnitBatch
        if (write === undefined) {
            throw new Error('the Tauri store has no writeUnitBatch')
        }
        return (units: readonly UnitWrite[]) => write.call(store, units)
    }

    test.each([
        ['a key the platform cannot name', 'store2/a:b'],
        ['a reserved temp name', 'store2/risu-write-0123456789abcdef.tmp'],
        ['a traversal segment', 'store2/../x'],
    ])('%s is refused with StoreInvalidKeyError before anything is sent', async (_name, key) => {
        reset('windows')
        const write = await offered('windows')
        await expect(write([unit(1), { key, bytes: bytesOf(1) }])).rejects.toBeInstanceOf(StoreInvalidKeyError)
        expect(putCalls()).toBe(0)
    })

    test('more than the unit cap, or a body over the command cap, is a RangeError before anything is sent', async () => {
        const write = await offered('posix')
        const many = Array.from({ length: PUT_UNITS_MAX + 1 }, (_, i) => unit(i + 1))
        await expect(write(many)).rejects.toBeInstanceOf(RangeError)
        const heavy = Array.from({ length: 3 }, (_, i) => ({ key: unitKey(i + 1), bytes: new Uint8Array(3 * 1024 * 1024) }))
        await expect(write(heavy)).rejects.toBeInstanceOf(RangeError)
        expect(putCalls()).toBe(0)
    })

    test('a rejected call is not caught: the caller sees the native refusal', async () => {
        const write = await offered('posix')
        h.desktop.chunk.failPutCalls('refused: injected')
        await expect(write([unit(1)])).rejects.toBe('refused: injected')
    })
})

describe('capability', () => {
    beforeEach(() => reset('android'))

    test('B5: putUnits is present on android and desktop and is no property of a backend without it', async () => {
        for (const os of OSES) {
            reset(os)
            const backend = await open(os)
            expect('putUnits' in backend).toBe(true)
        }
        reset('throw')
        const other = await open('android')
        expect('putUnits' in other).toBe(false)
        expect(other.putUnits).toBeUndefined()
    })

    test('B5: the memory backend has no putUnits', () => {
        expect('putUnits' in createMemoryBackend()).toBe(false)
    })

    test('B5: a store without writeUnitBatch gives a backend without putUnits', async () => {
        const store = createTauriFilesStore({ platform: 'posix' })
        const { writeUnitBatch: _dropped, ...rest } = store
        const backend = await createTauriBackend(rest)
        expect('putUnits' in backend).toBe(false)
    })

    test('B5: the measurement knob off at creation keeps the backend per unit; it is read once', async () => {
        h.knobs.set(PUT_KNOB_KEY, 'off')
        const off = await open('android')
        expect('putUnits' in off).toBe(false)

        h.knobs.delete(PUT_KNOB_KEY)
        expect('putUnits' in off).toBe(false)
        const on = await open('android')
        expect('putUnits' in on).toBe(true)

        h.knobs.set(PUT_KNOB_KEY, 'off')
        expect('putUnits' in on).toBe(true)
        expect(await batchOf(on)([unit(1)])).toEqual([{ status: 'written', flushed: true }])
    })

    test('B5: outside a measurement build the knob is ignored', async () => {
        h.flag.measure = false
        h.knobs.set(PUT_KNOB_KEY, 'off')
        expect('putUnits' in await open('android')).toBe(true)
    })

    test('a backend that does not batch still writes with putUnit', async () => {
        h.knobs.set(PUT_KNOB_KEY, 'off')
        const backend = await open('android')
        await backend.putUnit(unitKey(1), bytesOf(1))
        expect(stored(unitKey(1))).toEqual([1])
    })
})
