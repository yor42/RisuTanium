// @vitest-environment node
/**
 * Check and repair of the sync folder (#410 S6): `syncCheck` over the recording fake of the native commands, which answers a
 * Check as Rust does. Synthetic data only. "Guard" has no pre-fix base and is falsified by the scratch mutant named beside it.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { busyKinds } from 'src/ts/process/memory/busyActions'
import type { Kdf } from '../../rtb/sealed/kdf'
import { clearLandedPageForTests, markLandedPageForTests } from '../pullCommit'
import type { PullDeps } from '../syncPull'
import { syncCheck, type CheckProgress, type CheckReport, type CheckResult, type SyncCheckInput } from '../syncCheck'
import {
    askOfResult, bytesOfText, editPreset, forgeRoot, killedSync, mineAnswer, NAMED_BYTES, NAMED_KEY, PUSH_PASSWORD, runWorld,
    syncedWorld, type RunWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
const begun = vi.hoisted(() => [] as string[])
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))
vi.mock('src/ts/process/memory/busyActions', async importOriginal => {
    const actual = await importOriginal<typeof import('src/ts/process/memory/busyActions')>()
    return {
        ...actual,
        withBusy: (kind: Parameters<typeof actual.withBusy>[0], work: Parameters<typeof actual.withBusy>[1]) => {
            begun.push(kind)
            return actual.withBusy(kind, work)
        },
    }
})

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const cheapKdf: Kdf = async (password, salt) => sha256(Uint8Array.from([...password, ...salt]))

/** The key of the one asset A's own database names, which it therefore holds without having pulled. */
const SHARED_KEY = 'assets/local-only.png'
const SHARED_BYTES = bytesOfText('bytes both devices hold')

const PROFILE_SPEC = {
    target: [[NAMED_KEY, NAMED_BYTES], [SHARED_KEY, SHARED_BYTES]],
    local: [[SHARED_KEY, SHARED_BYTES]],
} as const

/** Forgets what the set-up asked of the fake, so a row sees only the Check. */
function quiet(world: RunWorld): RunWorld {
    world.native.log.length = 0
    world.native.closes.length = 0
    world.native.cleanCalls.length = 0
    world.native.putLog.length = 0
    begun.length = 0
    return world
}

function inputOf(world: RunWorld, extra: Partial<SyncCheckInput> = {}, deps: Partial<PullDeps> = {}): SyncCheckInput {
    return {
        slots: world.native, session: world.native, password: PUSH_PASSWORD, slotOptions: { kdf: cheapKdf },
        deps: { ...world.deps, ...deps }, ...extra,
    }
}

async function reportOf(world: RunWorld, extra: Partial<SyncCheckInput> = {}, deps: Partial<PullDeps> = {}): Promise<CheckReport> {
    const result = await syncCheck(inputOf(world, extra, deps))
    expect(world.native.overlapped).toBe(false)
    if (result.kind !== 'done') {
        throw new Error(`Expected a report, got ${JSON.stringify(result)}`)
    }
    return result.report
}

/** The oid of the object that holds exactly `bytes`. */
function oidOfBytes(world: RunWorld, bytes: Uint8Array): string {
    const wanted = new TextDecoder().decode(bytes)
    const found = [...world.native.objects].find(([, held]) => new TextDecoder().decode(held.plain) === wanted)
    if (found === undefined) {
        throw new Error('No object holds those bytes.')
    }
    return found[0]
}

const count = (world: RunWorld, name: string): number => world.native.log.filter(entry => entry === name).length

/** The leaves a new root of B brought, which A holds none of, and that root's id. */
async function newerOnB(world: RunWorld): Promise<{ snapId: string, leaf: string }> {
    const before = new Set(world.native.objects.keys())
    const snapId = await world.advanceB('only B has this')
    const leaf = [...world.native.objects].find(([oid, held]) => held.kind === 1 && !before.has(oid))
    if (leaf === undefined) {
        throw new Error('B added no leaf.')
    }
    return { snapId, leaf: leaf[0] }
}

/** A leaf both A and B hold. */
function sharedLeaf(world: RunWorld): string {
    const found = [...world.native.objects].find(([, held]) => held.kind === 1)
    if (found === undefined) {
        throw new Error('The folder holds no leaf.')
    }
    return found[0]
}

const rootsOf = (world: RunWorld): string => JSON.stringify([...world.native.roots])

describe('S6-CHECK: Check and repair seals again what this PC holds and reports it only once it opens (guard; M67, G-K5)', () => {
    test('a flipped byte in an object of another device\'s sync that this PC holds too is repaired, and that sync pulls again', async () => {
        const world = quiet(await runWorld(PROFILE_SPEC))
        const damaged = oidOfBytes(world, SHARED_BYTES)
        world.native.damaged.add(damaged)
        const roots = rootsOf(world)

        const report = await reportOf(world)

        expect(report).toEqual({
            checked: report.total, total: report.total, cancelled: false, repaired: 1, elsewhere: [], unrepaired: 0, unchecked: 0,
            incomplete: false,
        })
        expect(report.total).toBeGreaterThan(1)
        expect(world.native.damaged.has(damaged)).toBe(false)
        expect(world.native.log.indexOf('leafHead')).toBeGreaterThan(world.native.log.indexOf('repairEnd'))
        expect(rootsOf(world)).toBe(roots)
        expect(world.native.record?.base ?? null).toBeNull()
        expect(world.native.record?.pending ?? null).toBeNull()
        expect(world.native.cleanCalls).toEqual([])
        expect(count(world, 'pushBegin')).toBe(0)
        expect(begun).toEqual(['sync'])
        expect(busyKinds()).toEqual([])
        expect(world.native.closes).toEqual([{ discard: false }])

        // A PC without the file has to fetch it from the folder.
        world.native.assets.delete(SHARED_KEY)
        world.native.folders.remove(SHARED_KEY)
        clearLandedPageForTests()
        expect((await world.pull()).kind).toBe('pulled')
        expect(world.native.assets.get(SHARED_KEY)).toEqual(SHARED_BYTES)
    })

    test('what this PC does not hold is listed with the sync that names it, and what it holds, a missing one too, is repaired', async () => {
        const world = await syncedWorld()
        const other = await newerOnB(world)
        quiet(world)
        const shared = sharedLeaf(world)
        world.native.damaged.add(other.leaf)
        world.native.objects.delete(shared)

        const report = await reportOf(world)

        expect(report.repaired).toBe(1)
        expect(report.unrepaired).toBe(0)
        const { createdAt, device } = JSON.parse(new TextDecoder().decode(world.native.roots.get(other.snapId)?.plain ?? new Uint8Array(0))) as
            { createdAt: number, device: { label: string } }
        expect(report.elsewhere).toEqual([{ snapId: other.snapId, createdAt, device: device.label, count: 1 }])
        expect(world.native.objects.has(shared)).toBe(true)
        expect(world.native.damaged.has(other.leaf)).toBe(true)
    })

    test('a sealed object whose new place does not open is not reported repaired and stays counted', async () => {
        const world = quiet(await syncedWorld())
        const leaf = sharedLeaf(world)
        world.native.damaged.add(leaf)
        world.native.onCall = name => {
            if (name === 'leafHead') {
                world.native.damaged.add(leaf)
            }
        }

        const report = await reportOf(world)

        expect(count(world, 'repairEnd')).toBe(1)
        expect(report).toMatchObject({ repaired: 0, unrepaired: 1, elsewhere: [] })
    })

    test('a file that changed before it was sealed does not count: this PC does not hold the object', async () => {
        const world = quiet(await runWorld(PROFILE_SPEC))
        const oid = oidOfBytes(world, SHARED_BYTES)
        world.native.objects.delete(oid)
        let reads = 0
        world.native.assetRead = key => {
            if (key !== SHARED_KEY) {
                return undefined
            }
            reads++
            return reads === 1 ? undefined : bytesOfText('edited since')
        }

        const report = await reportOf(world)

        expect(report).toMatchObject({ repaired: 0, unrepaired: 0, elsewhere: [{ count: 1 }] })
        expect(world.native.objects.has(oid)).toBe(false)
    })

    test('a local leaf that no longer seals under its hash leaves the table of the base as it is', async () => {
        const world = await syncedWorld()
        quiet(world)
        const leaf = sharedLeaf(world)
        world.native.objects.delete(leaf)
        world.native.mismatch.add(leaf)
        const base = structuredClone(world.native.record?.base)
        const tables = [...world.native.tables]

        const report = await reportOf(world)

        expect(report).toMatchObject({ repaired: 0, unrepaired: 0, elsewhere: [{ count: 1 }] })
        expect(count(world, 'repairEnd')).toBe(1)
        expect(world.native.record?.base).toEqual(base)
        expect([...world.native.tables]).toEqual(tables)
    })

    test('nothing wrong: no build, no repair, and a progress call for every step up to the whole size', async () => {
        const world = quiet(await syncedWorld())
        world.native.checkStepBytes = 1
        const seen: CheckProgress[] = []

        const report = await reportOf(world, { onProgress: progress => { seen.push(progress) } })

        expect(report).toEqual({
            checked: report.total, total: report.total, cancelled: false, repaired: 0, elsewhere: [], unrepaired: 0, unchecked: 0,
            incomplete: false,
        })
        expect(seen.length).toBeGreaterThan(2)
        expect(seen.map(progress => progress.bytes)).toEqual([...seen.map(progress => progress.bytes)].sort((a, b) => a - b))
        expect(seen.at(-1)?.bytes).toBe(seen.at(-1)?.totalBytes)
        expect(seen.map(progress => progress.done)).toEqual(seen.map((_, at) => at === seen.length - 1))
        for (const name of ['view', 'repairBegin', 'pullFree', 'sweep']) {
            expect(count(world, name), name).toBe(0)
        }
    })

    test('an object that could not be read now is counted unchecked and is not repaired', async () => {
        const world = quiet(await syncedWorld())
        world.native.unreadable.add(sharedLeaf(world))

        const report = await reportOf(world)

        expect(report).toMatchObject({ unchecked: 1, repaired: 0, unrepaired: 0, checked: report.total - 1 })
        expect(count(world, 'repairBegin')).toBe(0)
    })

    test('a sync whose tree this PC cannot read or repair is said to be incomplete', async () => {
        const world = await syncedWorld()
        const other = await newerOnB(world)
        quiet(world)
        const root = JSON.parse(new TextDecoder().decode(world.native.roots.get(other.snapId)?.plain ?? new Uint8Array(0))) as
            { manifest: { oid: string } }
        world.native.damaged.add(root.manifest.oid)

        expect((await reportOf(world)).incomplete).toBe(true)
    })
})

describe('S6-CHECK-CANCEL: a cancelled Check repairs nothing and reports what it has (guard; G-K6)', () => {
    test('cancelled after the second step: no further step, no view, no repair', async () => {
        const world = quiet(await syncedWorld())
        world.native.checkStepBytes = 1
        world.native.damaged.add(sharedLeaf(world))
        let calls = 0

        const report = await reportOf(world, { onProgress: () => (++calls === 2 ? 'cancel' : undefined) })

        expect(count(world, 'checkStep')).toBe(2)
        expect(report.cancelled).toBe(true)
        expect(report.checked).toBeLessThan(report.total)
        expect(report).toMatchObject({ repaired: 0, unrepaired: 0, elsewhere: [] })
        for (const name of ['view', 'repairBegin']) {
            expect(count(world, name), name).toBe(0)
        }
    })

    test('cancelled on the last step: what was found is counted and nothing is repaired', async () => {
        const world = quiet(await syncedWorld())
        world.native.damaged.add(sharedLeaf(world))

        const last: boolean[] = []
        const report = await reportOf(world, { onProgress: progress => { last.push(progress.done); return 'cancel' } })

        expect(last).toEqual([true])
        expect(report).toMatchObject({ cancelled: true, repaired: 0, unrepaired: 1, checked: report.total })
        expect(count(world, 'repairBegin')).toBe(0)
    })

    test('Cancel at the low-space question: nothing written, what is held counts unrepaired and the rest elsewhere', async () => {
        const world = await syncedWorld()
        const other = await newerOnB(world)
        quiet(world)
        world.native.damaged.add(sharedLeaf(world))
        world.native.damaged.add(other.leaf)
        world.native.freeBytes = { appDir: null, stage: null, folder: 0 }
        const onLowSpace = vi.fn(async () => 'cancel' as const)

        const report = await reportOf(world, {}, { onLowSpace })

        expect(onLowSpace).toHaveBeenCalledTimes(1)
        expect(report).toMatchObject({ cancelled: true, repaired: 0, unrepaired: 1, elsewhere: [{ snapId: other.snapId, count: 1 }] })
        expect(count(world, 'repairBegin')).toBe(0)
        expect(world.native.putLog).toEqual([])
    })

    test('Continue at the low-space question repairs', async () => {
        const world = quiet(await syncedWorld())
        world.native.damaged.add(sharedLeaf(world))
        world.native.freeBytes = { appDir: null, stage: null, folder: 0 }

        const report = await reportOf(world, {}, { onLowSpace: async () => 'continue' })

        expect(report).toMatchObject({ cancelled: false, repaired: 1 })
    })
})

describe('S6-CHECK-PENDING: Check runs whatever stands, and changes none of it (guard; G-K7)', () => {
    /** Damages an object this PC holds, checks, and compares the record's base and pending before and after. */
    async function checksOver(world: RunWorld): Promise<void> {
        quiet(world)
        const leaf = sharedLeaf(world)
        world.native.damaged.add(leaf)
        const standing = (): unknown => structuredClone({
            base: world.native.record?.base ?? null, pending: world.native.record?.pending ?? null,
        })
        const before = standing()
        const roots = rootsOf(world)

        const report = await reportOf(world)

        expect(report).toMatchObject({ repaired: 1, unrepaired: 0, cancelled: false })
        expect(standing()).toEqual(before)
        expect(rootsOf(world)).toBe(roots)
        expect(world.native.cleanCalls).toEqual([])
    }

    test('an unfinished pull', async () => {
        const world = await syncedWorld()
        await world.advanceB('a newer state of B')
        await killedSync(world, 'after:pullBegin')
        expect(world.native.record?.pending?.kind).toBe('pull')

        await checksOver(world)
    })

    test('a recorded choice', async () => {
        const world = await syncedWorld()
        await world.advanceB('a newer state of B')
        await editPreset(world.a.backend, 'A changed it too')
        const ask = askOfResult(await world.sync())
        await killedSync(world, 'after:pushBegin', mineAnswer(ask))
        expect(world.native.record?.pending?.choice).not.toBeNull()

        await checksOver(world)
    })

    test('no base', async () => {
        const world = await syncedWorld()
        world.native.record = null
        world.native.tables.clear()

        await checksOver(world)
    })
})

describe('S6-CHECK-STOPS: a stop writes nothing and is no report (guard; G-K9)', () => {
    const stopped = (result: CheckResult): unknown => (result.kind === 'stopped' ? result.stop : result)

    /** A damaged object this PC holds, so a Check that went on would write a pack. */
    async function damagedWorld(): Promise<RunWorld> {
        const world = quiet(await syncedWorld())
        world.native.damaged.add(sharedLeaf(world))
        return world
    }

    const newerByMax = (world: RunWorld): void => {
        forgeRoot(world, world.root, 'n'.repeat(26), {}, root => { root.max = { ...root.max, frameFmt: 99 } })
    }

    /** Runs `plant` while the build reads this PC's stores. */
    function duringBuild(world: RunWorld, plant: () => void): Partial<PullDeps> {
        return { assets: { listSized: async () => { plant(); return await world.deps.assets.listSized() } } }
    }

    const nothingWritten = (world: RunWorld): void => {
        expect(count(world, 'repairBegin')).toBe(0)
        expect(world.native.putLog).toEqual([])
    }

    test('a page that holds a landed pull restarts before the busy entry and before any command', async () => {
        const world = await damagedWorld()
        markLandedPageForTests()

        expect(stopped(await syncCheck(inputOf(world)))).toEqual({ code: 'restart' })
        expect(begun).toEqual([])
        expect(world.native.log).toEqual([])
    })

    test.each([
        ['a newer sync', 'newer', (world: RunWorld) => { world.native.plantRoot('n'.repeat(26), null, 'newer') }],
        ['a marker copy', 'set-up-twice', (world: RunWorld) => { world.native.markerCopies = 1 }],
    ] as const)('%s at the begin: stop, no step, discard on close', async (_name, code, plant) => {
        const world = await damagedWorld()
        plant(world)

        expect(stopped(await syncCheck(inputOf(world)))).toEqual({ code })
        expect(count(world, 'checkStep')).toBe(0)
        nothingWritten(world)
        expect(world.native.closes).toEqual([{ discard: true }])
    })

    test('a sync with a higher max arriving during the build: stop, no pack, discard on close', async () => {
        const world = await damagedWorld()

        const result = await syncCheck(inputOf(world, {}, duringBuild(world, () => newerByMax(world))))

        expect(stopped(result)).toEqual({ code: 'newer' })
        nothingWritten(world)
        expect(world.native.closes).toEqual([{ discard: true }])
    })

    test('a marker copy arriving during the build: stop, no pack, discard on close', async () => {
        const world = await damagedWorld()

        const result = await syncCheck(inputOf(world, {}, duringBuild(world, () => { world.native.markerCopies = 2 })))

        expect(stopped(result)).toEqual({ code: 'set-up-twice', count: 2 })
        nothingWritten(world)
        expect(world.native.closes).toEqual([{ discard: true }])
    })

    test.each([
        ['checkStep', 'io'], ['checkStep', 'session-gone'], ['repairEnd', 'session-gone'],
        ['leafHead', 'io'], ['checkBegin', 'io'], ['baseRead', 'session-gone'],
    ] as const)('%s failing with %s is a stop, never a report', async (command, code) => {
        const world = await damagedWorld()
        world.native.failAt(command, code)

        expect(stopped(await syncCheck(inputOf(world)))).toEqual({ code, message: code })
        expect(world.native.closes).toEqual([{ discard: false }])
    })

    test('a newer record met by a command closes discarding', async () => {
        const world = await damagedWorld()
        world.native.onCall = name => {
            if (name === 'baseRead') {
                world.native.recordNewer = true
            }
        }

        expect(stopped(await syncCheck(inputOf(world)))).toEqual({ code: 'newer', message: 'newer' })
        nothingWritten(world)
        expect(world.native.closes).toEqual([{ discard: true }])
    })

    test('a wrong password is the unlock result', async () => {
        const world = await damagedWorld()

        expect((await syncCheck({ ...inputOf(world), password: bytesOfText('not the password') })).kind).toBe('unlock')
        expect(count(world, 'checkBegin')).toBe(0)
    })
})
