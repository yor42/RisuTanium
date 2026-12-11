/**
 * The block worker in the `.rtb` restore: the units pass of `verifyRtb` and the install's `rereadUnits` inflate each
 * `u/` block in a worker (the fake of `tests/fakeBlockWorker.ts`, which runs the real handler across a structured-clone
 * boundary), and every verdict stays the one the calling thread gives. Files come from the real `writeRtb` over stores of
 * the real producer; a damaged file is built the way real damage looks (a writer whose deflate output is one byte short,
 * a changed CRC, overwritten deflate bytes).
 *
 * Labels: T-R1, T-R2 and T-R2b are regression reproducers: on a base that ignores the `inflater` argument, the fake sees
 * 0 inflate jobs and `Inflate.push` runs on the calling thread over `u/` bodies. The equality of the verdicts in T-R3 is a
 * compatibility guard (it holds on a base that has no inflater); each of those tests also asserts that the worker took
 * jobs, which a base fails. T-R3c needs a writer that takes `deflate`, so its cut file can only be built after the
 * fix; it is new behaviour (I10). T-R4 to T-R9 are new behaviour, except that the failure cases of T-R5 and the
 * assertions of T-R6 and T-R8 hold on a base as well.
 */
import { createHash } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { ExportCancelledError } from 'src/ts/exportCancel'
import { importSourceOfBytes } from 'src/ts/importSource'
import { rangeSourceFrom, type RangeSource } from 'src/ts/drive/rtb/rangeSource'
import { BLOCK_MAX_BYTES, verifyRtb, type RtbVerdict, type VerifyOptions } from 'src/ts/drive/rtb/rtbVerify'
import { readDirectory, type ZipIndex } from 'src/ts/drive/rtb/zip64Reader'
import { createBlockInflater, type BlockInflaterHandle } from 'src/ts/drive/rtbBlockClient'
import { rereadUnits, installRtbRestore, type RtbInstallPlan } from 'src/ts/drive/rtbRestoreInstall'
import { runRtbBootRestore } from 'src/ts/drive/rtbBootRestore'
import type { RestoreHold } from 'src/ts/drive/rtbRestoreHold'
import { realVerifyDeps, type PickedRtb, type VerifiedRtb } from 'src/ts/drive/rtbRestorePlan'
import type { BusyHandle } from 'src/ts/process/memory/busyActions'
import type { BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import type { GzipFreezeWatch } from 'src/ts/drive/exportGzipClient'
import { installFakeBlockWorker, type FakeBlockController, type FakeBlockOptions } from 'src/ts/drive/tests/fakeBlockWorker'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { dataRangeOf, loggedSource, repackRtb, withBrokenCrc, withBrokenDeflate, withDeclaredSize, writeRtbFile } from './rtb/rtbRestoreFixtures'
import { rangeSourceOfBytes } from './rtb/sparseSource'

vi.setConfig({ testTimeout: 40_000 })

// The store2 fixtures import a Node server harness that the unit tests of this file never start.
vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({}))
// The install and plan modules reach the page's stores and alerts; the restore calls under test touch neither.
vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertWait: vi.fn(),
    alertError: vi.fn(),
    alertConfirm: vi.fn(),
    alertNormalWait: vi.fn(),
    waitAlert: vi.fn(),
    alertStore: { set: vi.fn() },
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/stores.svelte'), async () => {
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

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

// `Inflate.push` is counted when it runs on the calling thread over the body of a `u/` entry. The source below tells the
// probe which entry the read in progress belongs to; a push follows the read of its own slice.
const probe = vi.hoisted(() => ({ inWorker: (): boolean => false, inBlock: false, blockPushes: 0 }))
vi.mock('fflate', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fflate')>()
    class CountingInflate extends actual.Inflate {
        push(chunk: Uint8Array, final?: boolean): void {
            if (!probe.inWorker() && probe.inBlock) {
                probe.blockPushes += 1
            }
            super.push(chunk, final)
        }
    }
    return { ...actual, Inflate: CountingInflate }
})
const { Inflate: ReferenceInflate, deflateSync: reference } = await vi.importActual<typeof import('fflate')>('fflate')

// The page's inflater of the restore, with the size threshold lifted so the small fixture blocks reach the worker.
const live = vi.hoisted(() => ({ made: 0 }))
vi.mock('src/ts/drive/rtbBlockClient', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/drive/rtbBlockClient')>()
    return {
        ...actual,
        liveBlockInflater: () => {
            live.made += 1
            return actual.createBlockInflater({ minBytes: 0 })
        },
    }
})

const MIB = 1024 * 1024

let good: Uint8Array
let big: Uint8Array
let world: RtbWorld
let bigWorld: RtbWorld
let installed: FakeBlockController | null = null

/** Seeded pseudo-random base64 text: a chat message of it compresses to about three quarters of its size. */
function seededText(length: number): string {
    let state = 0x9E3779B9
    const raw = new Uint8Array(Math.ceil((length * 3) / 4))
    for (let i = 0; i < raw.length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        raw[i] = state >>> 24
    }
    return Buffer.from(raw).toString('base64').slice(0, length)
}

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
    good = (await writeRtbFile({ world })).bytes
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    const chat = ((database.characters as Obj[])[0].chats as Obj[])[0]
    ;((chat.message as Obj[])[0]).data = seededText(Math.round(1.6 * MIB))
    bigWorld = await rtbWorld({ layout: 1, database })
    big = (await writeRtbFile({ world: bigWorld })).bytes
})

beforeEach(() => {
    probe.blockPushes = 0
    probe.inBlock = false
    probe.inWorker = () => false
    live.made = 0
})

afterEach(() => {
    installed?.uninstall()
    installed = null
})

function fake(options: FakeBlockOptions = {}): FakeBlockController {
    installed = installFakeBlockWorker(options)
    probe.inWorker = installed.inWorker
    return installed
}

interface Located {
    index: ZipIndex
    /** Data ranges of the `u/` entries, by entry number. */
    blocks: { entry: number, name: string, start: number, end: number }[]
}

async function locateBlocks(bytes: Uint8Array): Promise<Located> {
    const walk = await readDirectory(rangeSourceOfBytes(bytes))
    if (walk.index === undefined) {
        throw new Error('the file does not read')
    }
    const blocks: Located['blocks'] = []
    for (let i = 0; i < walk.index.count; i++) {
        const name = walk.index.name(i)
        if (name.startsWith('u/')) {
            const range = await dataRangeOf(bytes, name)
            blocks.push({ entry: i, name, start: range.start, end: range.end })
        }
    }
    return { index: walk.index, blocks }
}

/** A range source whose reads tell the probe whether they belong to a `u/` body. */
function probed(bytes: Uint8Array, located: Located): RangeSource {
    return {
        size: bytes.length,
        async read(offset, length) {
            probe.inBlock = located.blocks.some((block) => offset >= block.start && offset < block.end)
            return bytes.slice(offset, offset + length)
        },
    }
}

/** The file with its first `u/` block declaring `size` uncompressed bytes in the directory, and the store2 row's byte count to match. */
async function withBlockDeclaring(bytes: Uint8Array, size: number): Promise<Uint8Array> {
    const located = await locateBlocks(bytes)
    const first = located.blocks[0]
    const real = located.index.entry(first.entry).uncompressedSize
    const repacked = await repackRtb(bytes, { rowBytesDelta: { 'u/': size - real } })
    return await withDeclaredSize(repacked, first.name, size)
}

function handleOf(options: { freeze?: GzipFreezeWatch, timeoutMs?: number } = {}): () => BlockInflaterHandle {
    return () => createBlockInflater({ minBytes: 0, ...options })
}

/** What a verdict says, without the objects that differ between two reads of the same file. */
function summary(verdict: RtbVerdict): unknown {
    if (verdict.kind !== 'ok') {
        return verdict
    }
    const { store2 } = verdict.verified
    return { kind: 'ok', tails: [...store2.tails], blocks: [...store2.blocks], reachable: store2.reachable, bytes: store2.bytes }
}

function digestOf(frames: ReadonlyMap<string, Uint8Array>): string[] {
    return [...frames].map(([tail, frame]) => `${tail}:${createHash('sha1').update(frame).digest('hex')}`).sort()
}

async function verifiedOf(bytes: Uint8Array): Promise<Extract<RtbVerdict, { kind: 'ok' }>['verified']> {
    const verdict = await verifyRtb(rangeSourceOfBytes(bytes))
    if (verdict.kind !== 'ok') {
        throw new Error(`expected an accepted file, got ${JSON.stringify(verdict)}`)
    }
    return verdict.verified
}

function planOf(verified: Awaited<ReturnType<typeof verifiedOf>>, source: RangeSource, index: ZipIndex = verified.index): Parameters<typeof rereadUnits>[0] {
    return { source, index, store2: verified.store2 }
}

describe('the fixtures', () => {
    test('the big file has blocks over 1 MiB compressed and more than one block', async () => {
        const located = await locateBlocks(big)
        expect(located.blocks.length).toBeGreaterThan(1)
        expect(Math.max(...located.blocks.map((block) => block.end - block.start))).toBeGreaterThan(MIB)
        expect((await locateBlocks(good)).blocks.length).toBeGreaterThan(1)
    })
})

describe('T-R1 the units pass inflates its blocks in the worker', () => {
    test.each([['small blocks', () => good], ['a block read in several 1 MiB reads', () => big]])('%s: same verdict, worker used, no Inflate.push on the calling thread over u/ bodies', async (_label, pick) => {
        const bytes = pick()
        const located = await locateBlocks(bytes)
        const expected = summary(await verifyRtb(rangeSourceOfBytes(bytes)))
        expect((expected as { kind: string }).kind).toBe('ok')
        probe.blockPushes = 0
        const controller = fake()
        const verdict = await verifyRtb(probed(bytes, located), { inflater: handleOf() })
        expect(summary(verdict)).toEqual(expected)
        expect(controller.inflateJobs()).toBeGreaterThanOrEqual(located.blocks.length)
        expect(probe.blockPushes).toBe(0)
        expect(controller.spawns()).toBe(1)
        expect(controller.terminations()).toBe(1)
        expect(controller.openSessions()).toBe(0)
    })

    test('the big file\'s long block is read in several pushes and only the last one is final', async () => {
        const located = await locateBlocks(big)
        const controller = fake()
        await verifyRtb(rangeSourceOfBytes(big), { inflater: handleOf() })
        const longest = located.blocks.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a))
        const posts = controller.inflatePosts.filter((post) => post.declared === located.index.entry(longest.entry).uncompressedSize)
        expect(posts.length).toBeGreaterThanOrEqual(2)
        expect(posts.map((post) => post.final)).toEqual(posts.map((_, n) => n === posts.length - 1))
    })

    test('the live deps of the restore (realVerifyDeps) verify through the worker and end it', async () => {
        const controller = fake()
        const verdict = await realVerifyDeps().verify(rangeSourceOfBytes(good), {})
        expect(verdict.kind).toBe('ok')
        expect(live.made).toBe(1)
        expect(controller.inflateJobs()).toBeGreaterThan(0)
        expect(controller.terminations()).toBe(controller.spawns())
    })
})

describe('T-R2 the install\'s re-read inflates in the worker', () => {
    test.each([['small blocks', () => good], ['a block read in several 1 MiB reads', () => big]])('%s: same frames, worker used, no Inflate.push on the calling thread over u/ bodies', async (_label, pick) => {
        const bytes = pick()
        const located = await locateBlocks(bytes)
        const verified = await verifiedOf(bytes)
        const expected = await rereadUnits(planOf(verified, rangeSourceOfBytes(bytes)))
        expect(expected.kind).toBe('ok')
        probe.blockPushes = 0
        const controller = fake()
        const got = await rereadUnits(planOf(verified, probed(bytes, located)), handleOf())
        expect(got.kind).toBe('ok')
        if (got.kind === 'ok' && expected.kind === 'ok') {
            expect(digestOf(got.frames)).toEqual(digestOf(expected.frames))
        }
        expect(controller.inflateJobs()).toBeGreaterThanOrEqual(located.blocks.length)
        expect(probe.blockPushes).toBe(0)
        expect(controller.terminations()).toBe(controller.spawns())
    })

    test('(T-R2b) installRtbRestore re-reads through the page inflater and ends it', async () => {
        const located = await locateBlocks(good)
        const verified = await verifiedOf(good)
        // A tail the file does not hold ends the re-read as `changed`, after every block was inflated: the run then stops
        // before anything the test would have to stand up.
        const tails = new Map(verified.store2.tails)
        tails.set('tail-the-file-lacks', [...verified.store2.tails.values()][0])
        const stub = { source: probed(good, located), index: verified.index, store2: { ...verified.store2, tails } }
        const controller = fake()
        const errors: string[] = []
        const end = await installRtbRestore(
            stub as unknown as RtbInstallPlan,
            { release: async () => undefined } as unknown as Parameters<typeof installRtbRestore>[1],
            { copy: async () => ({ kind: 'copied', facts: { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } } }), error: (text) => { errors.push(text) } },
        )
        expect(end.kind).toBe('stopped')
        expect(live.made).toBe(1)
        expect(controller.inflateJobs()).toBeGreaterThanOrEqual(located.blocks.length)
        expect(probe.blockPushes).toBe(0)
        expect(controller.terminations()).toBe(controller.spawns())
    })
})

describe('T-R2c the start-up restore\'s re-read inflates in the worker', () => {
    test('the boot deps re-read through the page inflater and end it', async () => {
        const located = await locateBlocks(good)
        const verified = await verifiedOf(good)
        // A tail the file does not hold ends the re-read as `changed` after every block was inflated, so the run stops
        // before the installer; only `reread` is the shell's own dep.
        const tails = new Map(verified.store2.tails)
        tails.set('tail-the-file-lacks', [...verified.store2.tails.values()][0])
        const stub = { source: probed(good, located), index: verified.index, store2: { ...verified.store2, tails } }
        const controller = fake()
        const errors: string[] = []
        const installBuiltTree = vi.fn()
        const end = await runRtbBootRestore({} as PickedRtb,{ installBuiltTree } as unknown as BootImportTarget, {
            openCard: () => { throw new Error('no card in this test') },
            beginBusy: () => ({ end: () => undefined }) as unknown as BusyHandle,
            settled: async () => undefined,
            refuseOnReadOnlyPage: async () => false,
            refuseWhileBusy: () => false,
            acquireHold: async () => ({ kind: 'held', hold: { release: async () => undefined } as unknown as RestoreHold }),
            verify: async () => ({ kind: 'ok', verified: stub as unknown as VerifiedRtb }),
            copy: async () => ({ kind: 'copied', facts: { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } } }),
            error: (text) => { errors.push(text) },
            clearAlert: () => undefined,
        })
        expect(end).toEqual({ kind: 'cancelled' })
        expect(installBuiltTree).not.toHaveBeenCalled()
        expect(errors.length).toBe(1)
        expect(live.made).toBe(1)
        expect(controller.inflateJobs()).toBeGreaterThanOrEqual(located.blocks.length)
        expect(probe.blockPushes).toBe(0)
        expect(controller.terminations()).toBe(controller.spawns())
    })
})

describe('T-R3 damaged files give the same verdict with and without the worker', () => {
    async function variants(): Promise<[string, Uint8Array][]> {
        const first = (await locateBlocks(good)).blocks[0].name
        return [
            ['a changed CRC', await withBrokenCrc(good, first)],
            ['overwritten deflate bytes', await withBrokenDeflate(good, first)],
        ]
    }

    test.each([0, 1])('variant %i: the verdict and the re-read result are equal', async (n) => {
        const [label, bytes] = (await variants())[n]
        const expected = await verifyRtb(rangeSourceOfBytes(bytes))
        expect(expected.kind, label).toBe('damaged')
        const controller = fake()
        const got = await verifyRtb(rangeSourceOfBytes(bytes), { inflater: handleOf() })
        expect(summary(got)).toEqual(summary(expected))
        expect(controller.inflateJobs()).toBeGreaterThan(0)

        const verified = await verifiedOf(good)
        const walk = await readDirectory(rangeSourceOfBytes(bytes))
        const plan = planOf(verified, rangeSourceOfBytes(bytes), walk.index)
        const main = await rereadUnits(plan)
        const off = await rereadUnits(plan, handleOf())
        expect(main.kind).toBe('changed')
        expect(off).toEqual(main)
    })
})

describe('T-R3c a block cut by one byte is the same finding with and without the worker', () => {
    // The producer is the real writer; its deflate seam returns the block one byte short, so the sizes and the CRC are
    // the ones of the whole data and only the end of the stream is missing.
    async function cutFile(source: Uint8Array, pick: (blocks: Located['blocks'], index: ZipIndex) => number): Promise<{ bytes: Uint8Array, name: string, located: Located }> {
        const before = await locateBlocks(source)
        const target = pick(before.blocks, before.index)
        const name = before.blocks.find((block) => block.entry === target)?.name as string
        const raw = before.index.entry(target).uncompressedSize
        let cut = false
        const built = await writeRtbFile({
            world: source === big ? bigWorld : world,
            deflate: async (data, level) => {
                const packed = reference(data, { level })
                if (!cut && data.length === raw) {
                    cut = true
                    return packed.subarray(0, packed.length - 1)
                }
                return packed
            },
        })
        return { bytes: built.bytes, name, located: await locateBlocks(built.bytes) }
    }

    test.each([
        ['a block read at once', () => good, (blocks: Located['blocks']) => blocks[0].entry],
        ['a block over 1 MiB compressed, read in several reads', () => big, (blocks: Located['blocks']) => blocks.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a)).entry],
    ])('%s', async (label, pickFile, pickBlock) => {
        const { bytes, name, located } = await cutFile(pickFile(), pickBlock)
        const range = await dataRangeOf(bytes, name)
        const body = bytes.subarray(range.start, range.end)
        const declared = located.index.entry(located.blocks.find((block) => block.name === name)?.entry as number).uncompressedSize
        // Self-check: without `final` the body yields exactly the declared size, so size and CRC hold; only `final` finds the damage.
        let yielded = 0
        new ReferenceInflate((chunk) => {
            yielded += chunk.length
        }).push(body, false)
        expect(yielded).toBe(declared)
        expect(() => new ReferenceInflate(() => undefined).push(body, true)).toThrow('unexpected EOF')
        expect(label.includes('several') ? body.length > MIB : true).toBe(true)

        const expected = await verifyRtb(rangeSourceOfBytes(bytes))
        expect(expected).toMatchObject({ kind: 'damaged' })
        expect((expected as { reason: string }).reason).toContain('inflate')
        const controller = fake()
        const got = await verifyRtb(rangeSourceOfBytes(bytes), { inflater: handleOf() })
        expect(got).toEqual(expected)
        expect(controller.inflateJobs()).toBeGreaterThan(0)

        // The re-read: `changed` both ways, with the same words.
        const source = rangeSourceOfBytes(bytes)
        const verified = await verifiedOf(label.includes('several') ? big : good)
        const plan = planOf(verified, source, located.index)
        const main = await rereadUnits(plan)
        const off = await rereadUnits(plan, handleOf())
        expect(main.kind).toBe('changed')
        expect(off).toEqual(main)
    })
})

describe('T-R4 a worker that is wrong never changes the verdict', () => {
    test.each<FakeBlockOptions['failure'] & string>(['falseNegative', 'corruptByte', 'oversize'])('%s: verify and re-read equal the calling thread\'s', async (failure) => {
        const expected = summary(await verifyRtb(rangeSourceOfBytes(big)))
        const verified = await verifiedOf(big)
        const main = await rereadUnits(planOf(verified, rangeSourceOfBytes(big)))
        const controller = fake({ failure })
        const verdict = await verifyRtb(rangeSourceOfBytes(big), { inflater: handleOf() })
        expect(summary(verdict)).toEqual(expected)
        const off = await rereadUnits(planOf(verified, rangeSourceOfBytes(big)), handleOf())
        expect(off.kind).toBe('ok')
        if (off.kind === 'ok' && main.kind === 'ok') {
            expect(digestOf(off.frames)).toEqual(digestOf(main.frames))
        }
        expect(controller.inflateJobs()).toBeGreaterThan(0)
        expect(controller.terminations()).toBe(controller.spawns())
    })
})

describe('T-R5 every worker failure is silent', () => {
    const freeze = (): { watch: GzipFreezeWatch, hide(): void } => {
        let frozen = false
        let callback: (() => void) | null = null
        return {
            watch: { frozen: () => frozen, onChange: (next) => { callback = next; return () => undefined } },
            hide: () => { frozen = true; callback?.() },
        }
    }

    test.each<[string, FakeBlockOptions]>([
        ['error event', { failure: 'error' }],
        ['messageerror event', { failure: 'messageerror' }],
        ['error reply', { failure: 'errorReply' }],
        ['malformed id', { failure: { malformed: 'id' } }],
        ['malformed parts', { failure: { malformed: 'parts' } }],
        ['no module workers', { throwOnSpawn: true }],
        ['a post that throws', { postThrowsAt: 1 }],
        ['a failure from the second block on', { failure: 'error', failFrom: 2 }],
    ])('%s: the verdict is the calling thread\'s and the worker is ended', async (_label, options) => {
        const expected = summary(await verifyRtb(rangeSourceOfBytes(good)))
        const controller = fake(options)
        const verdict = await verifyRtb(rangeSourceOfBytes(good), { inflater: handleOf() })
        expect(summary(verdict)).toEqual(expected)
        expect(controller.terminations()).toBe(controller.spawns())
    })

    test('a worker that never answers is given up on after its time and the verdict is the calling thread\'s', async () => {
        const expected = summary(await verifyRtb(rangeSourceOfBytes(good)))
        const controller = fake({ failure: 'silent' })
        const verdict = await verifyRtb(rangeSourceOfBytes(good), { inflater: handleOf({ timeoutMs: 25 }) })
        expect(summary(verdict)).toEqual(expected)
        expect(controller.terminations()).toBe(controller.spawns())
    })

    test('a page that turns hidden while a read is pending gives the verdict of the calling thread, without waiting for the timeout', async () => {
        const expected = summary(await verifyRtb(rangeSourceOfBytes(good)))
        const controller = fake({ policy: 'hold' })
        const hidden = freeze()
        const running = verifyRtb(rangeSourceOfBytes(good), { inflater: handleOf({ freeze: hidden.watch }) })
        expect(await controller.whenPending(50)).toBe(true)
        hidden.hide()
        expect(summary(await running)).toEqual(expected)
        expect(controller.terminations()).toBe(controller.spawns())
    })
})

describe('T-R6 a read that fails is the same outcome with and without the worker', () => {
    test('verify gives could-not-read and the re-read gives changed with the error message', async () => {
        const located = await locateBlocks(good)
        const first = located.blocks[0]
        const failing = () => loggedSource(good, (offset) => offset === first.start).source
        const expected = await verifyRtb(failing())
        expect(expected.kind).toBe('could-not-read')
        const controller = fake()
        expect(await verifyRtb(failing(), { inflater: handleOf() })).toEqual(expected)
        expect(controller.terminations()).toBe(controller.spawns())

        const verified = await verifiedOf(good)
        const main = await rereadUnits(planOf(verified, failing()))
        expect(main.kind).toBe('changed')
        expect(await rereadUnits(planOf(verified, failing()), handleOf())).toEqual(main)
        expect(controller.terminations()).toBe(controller.spawns())
    })
})

describe('T-R7 the worker ends with the pass', () => {
    test('verify: after an accepted file, a damaged one, a block over the limit and a cancel from onProgress', async () => {
        const first = (await locateBlocks(good)).blocks[0]
        const damaged = await withBrokenDeflate(good, first.name)
        const oversize = await withBlockDeclaring(good, BLOCK_MAX_BYTES + 1)
        const controller = fake()
        expect((await verifyRtb(rangeSourceOfBytes(good), { inflater: handleOf() })).kind).toBe('ok')
        expect((await verifyRtb(rangeSourceOfBytes(damaged), { inflater: handleOf() })).kind).toBe('damaged')
        expect((await verifyRtb(rangeSourceOfBytes(oversize), { inflater: handleOf() })).kind).toBe('damaged')
        let calls = 0
        const cancelling: VerifyOptions = {
            inflater: handleOf(),
            onProgress: () => {
                calls += 1
                if (calls === 3) {
                    throw new ExportCancelledError()
                }
            },
        }
        await expect(verifyRtb(rangeSourceOfBytes(good), cancelling)).rejects.toBeInstanceOf(ExportCancelledError)
        expect(controller.spawns()).toBe(4)
        expect(controller.terminations()).toBe(4)
        expect(controller.openSessions()).toBe(0)
    })

    test('re-read: after an ok, a changed result and a read that throws', async () => {
        const located = await locateBlocks(good)
        const verified = await verifiedOf(good)
        const controller = fake()
        expect((await rereadUnits(planOf(verified, rangeSourceOfBytes(good)), handleOf())).kind).toBe('ok')
        const damaged = await withBrokenDeflate(good, located.blocks[0].name)
        expect((await rereadUnits(planOf(verified, rangeSourceOfBytes(damaged)), handleOf())).kind).toBe('changed')
        const broken = { size: good.length, read: async () => { throw new Error('not a read failure of the file') } }
        await expect(rereadUnits(planOf(verified, broken), handleOf())).rejects.toThrow('not a read failure of the file')
        expect(controller.spawns()).toBe(2)
        expect(controller.terminations()).toBe(2)
    })

    test('a session that is open when a read throws mid-block is ended before the pass terminates the worker', async () => {
        const located = await locateBlocks(big)
        const longest = located.blocks.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a))
        const controller = fake()
        const real = handleOf()()
        // The sessions the worker holds when the pass calls `terminate`: the pass must have ended its own session by then.
        const openAtTerminate: number[] = []
        const handle: BlockInflaterHandle = {
            ...real,
            terminate: () => {
                openAtTerminate.push(controller.openSessions())
                real.terminate()
            },
        }
        const failing = loggedSource(big, (offset) => offset === longest.start + MIB).source
        const verified = await verifiedOf(big)
        const result = await rereadUnits(planOf(verified, failing), () => handle)
        expect(result.kind).toBe('changed')
        expect(openAtTerminate).toEqual([0])
        expect(controller.openSessions()).toBe(0)
    })
})

describe('T-R8 a block over the limit is never sent to the worker', () => {
    test('the verdict is the calling thread\'s damaged reason and no post declares more than the limit', async () => {
        const oversize = await withBlockDeclaring(good, BLOCK_MAX_BYTES + 1)
        const expected = await verifyRtb(rangeSourceOfBytes(oversize))
        expect(expected).toMatchObject({ kind: 'damaged' })
        expect((expected as { reason: string }).reason).toContain('byte limit')
        const controller = fake()
        expect(await verifyRtb(rangeSourceOfBytes(oversize), { inflater: handleOf() })).toEqual(expected)
        expect(controller.inflatePosts.every((post) => post.declared <= BLOCK_MAX_BYTES)).toBe(true)
    })
})

describe('T-R9 the source\'s own buffer is never detached', () => {
    test('a source whose reads are views of the file verifies twice with the same verdict, and the file stays attached', async () => {
        const copy = good.slice()
        const source = rangeSourceFrom(importSourceOfBytes('backup.rtb', copy))
        const controller = fake()
        const one = summary(await verifyRtb(source, { inflater: handleOf() }))
        const two = summary(await verifyRtb(source, { inflater: handleOf() }))
        expect((one as { kind: string }).kind).toBe('ok')
        expect(two).toEqual(one)
        expect(copy.buffer.byteLength).toBe(good.length)
        expect(Buffer.from(copy).equals(Buffer.from(good))).toBe(true)
        expect(controller.inflateJobs()).toBeGreaterThan(0)
    })
})
