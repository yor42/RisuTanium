// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const caught = vi.hoisted(() => ({ sites: [] as string[] }))

vi.mock(import('src/ts/caughtErrors'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        recordCaughtError: (site: string, error: unknown) => {
            caught.sites.push(site)
            actual.recordCaughtError(site, error)
        },
    }
})

import type { Database } from 'src/ts/storage/database.svelte'
import { Sha256 } from 'src/ts/assetHash'
import { recordUsage } from 'src/ts/usage/usageLedger'
import { previousFrom, unitsToWrite, type PreviousEncoding } from 'src/ts/storage/store2/codec'
import type { BuildContext, BuiltCommit } from 'src/ts/storage/store2/commit'
import { mergeStatics } from 'src/ts/storage/store2/fastForward/delta'
import { newManifestKey, newShardKey, newUnitKey } from 'src/ts/storage/store2/format'
import { createListDerivation } from 'src/ts/storage/store2/lists'
import { InlayIdCollector } from 'src/ts/storage/store2/lists/scan'
import { previousOfTree, type StoredTree } from 'src/ts/storage/store2/previousOfTree'
import { createSaveEncoder, type SaveEncoder, type SavePassRequest, type SavePlan } from 'src/ts/storage/store2/saveEncoder'
import { asDatabase, buildSmall, encodeWith, fakeLists, seededEnv, type Obj } from './codecFixtures'
import type { ListDerivation } from 'src/ts/storage/store2/codec'

/**
 * The statics unit of an unchanged pass over a plain database (#1589): no read of `db.statics`, no frame, no hash, no
 * inlay walk. The signal and the tracked predicate are injected, so no hook is involved; a JS Proxy over the statics
 * counts `ownKeys` and `get` traps. Labels: R regression reproducer (red on the base at its count assertion, the base
 * ignores the unknown options), G compatibility guard (passes with and without the change), N new behaviour (red on the
 * base by construction: it asserts a reuse or a log the base cannot produce, so it is not a regression reproducer), D
 * diagnostic pin of an accepted residual. A pass follows the save loop's protocol: an unchanged plan is neither built nor
 * acknowledged; any other is built and acknowledged unless the row simulates a failure.
 */

const BASE_TIME = 1_700_000_000_000
/** Larger than every unit but statics, so one hash or UTF-8 conversion of this size is the statics frame. */
const FRAME_FLOOR = 200_000
const STATICS_KEYS = 30_000
/** The encoder's statics verify interval; the encoder owns the constant, a test restates it to place the clock. */
const VERIFY_MS = 60_000

const calls = { hash: 0, encode: 0, inlay: 0 }
beforeEach(() => {
    calls.hash = 0
    calls.encode = 0
    calls.inlay = 0
    caught.sites.length = 0
    const update = Sha256.prototype.update
    vi.spyOn(Sha256.prototype, 'update').mockImplementation(function (this: Sha256, data: Uint8Array) {
        if (data.length >= FRAME_FLOOR) calls.hash++
        return update.call(this, data)
    })
    const encode = globalThis.TextEncoder.prototype.encode
    vi.spyOn(globalThis.TextEncoder.prototype, 'encode').mockImplementation(function (this: TextEncoder, input?: string) {
        if (input !== undefined && input.length >= FRAME_FLOOR) calls.encode++
        return encode.call(this, input)
    })
    const add = InlayIdCollector.prototype.add
    vi.spyOn(InlayIdCollector.prototype, 'add').mockImplementation(function (this: InlayIdCollector, text: string) {
        if (text.startsWith('d|') || text.startsWith('u1|')) calls.inlay++
        return add.call(this, text)
    })
})
afterEach(() => {
    vi.restoreAllMocks()
})

interface Traps { ownKeys: number, get: number }
interface Reads { get: number, ownKeys: number }

/** A JS Proxy over `target` that counts the traps a full read of the object takes. */
function counted(target: Obj, traps: Traps): Obj {
    return new Proxy(target, {
        ownKeys(t) { traps.ownKeys++; return Reflect.ownKeys(t) },
        get(t, p, r) { traps.get++; return Reflect.get(t, p, r) },
    })
}

/** Month keys from the real ledger writer, then daily-shaped filler up to `count` keys. */
function staticsOf(count: number, extra: Obj = {}): Obj {
    const statics: Obj = { messages: 12, imports: 3, ...extra }
    for (let month = 0; month < 12; month++) {
        recordUsage(statics, { modelKey: 'model-a', purpose: 'chat', reported: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }, estimated: null }, new Date(2026, month, 15))
    }
    for (let i = Object.keys(statics).length; i < count; i++) {
        statics[`d|2026-01-${String(i % 28 + 1).padStart(2, '0')}|k${i}`] = i
    }
    return statics
}

const SMALL = JSON.stringify(buildSmall(1))

function stored(db: Database, lists: ListDerivation, seed = 1): StoredTree {
    const tree = encodeWith(db, { env: seededEnv(seed), lists })
    const bytes = new Map(unitsToWrite(tree).map(unit => [unit.key, unit.bytes]))
    return { manifestKey: tree.manifestKey, manifest: tree.manifest, source: { get: key => bytes.get(key) } }
}

const REQUEST: SavePassRequest = { marked: new Set(), modules: false, whole: false }

function buildContextAt(seq: number): BuildContext {
    const env = seededEnv(seq + 900)
    return { mint: { shard: () => newShardKey(env), unit: () => newUnitKey(env), manifest: () => newManifestKey(env) }, seq, now: 1 }
}

interface Rig {
    encoder: SaveEncoder
    db: Obj
    /** The raw statics object the counting Proxy wraps: writing it is a write no mark sees. */
    target: Obj
    traps: Traps
    sig: { v: number | null }
    tracked: { fn: (node: object, top: boolean) => boolean }
    clock: { t: number }
    start: number
    lists: ListDerivation
}

interface RigOptions {
    route?: 'commit' | 'boot'
    lists?: ListDerivation
    keys?: number
    statics?: Obj
    /** False builds the encoder with no `staticsWatch`, as an encoder with no signal is built. */
    watch?: boolean
}

function createRig(options: RigOptions = {}): Rig {
    const lists = options.lists ?? fakeLists
    const traps: Traps = { ownKeys: 0, get: 0 }
    const target = options.statics ?? staticsOf(options.keys ?? STATICS_KEYS)
    const db: Obj = { ...JSON.parse(SMALL) as Obj, statics: counted(target, traps) }
    const previous: PreviousEncoding = options.route === 'boot'
        ? previousOfTree(stored(asDatabase(db), lists))
        : previousFrom(encodeWith(asDatabase(db), { env: seededEnv(1), lists }))
    const sig: Rig['sig'] = { v: 1 }
    const tracked: Rig['tracked'] = { fn: () => true }
    const clock = { t: 1_000_000 }
    const encoder = createSaveEncoder({
        previous,
        lists,
        env: seededEnv(78),
        now: () => clock.t,
        ...(options.watch === false ? {} : { staticsWatch: { signal: () => sig.v, tracked: (node: object, top: boolean) => tracked.fn(node, top) } }),
    })
    return { encoder, db, target, traps, sig, tracked, clock, start: clock.t, lists }
}

/** A write the signal sees: the value changes and the generation moves. */
function signalledWrite(rig: Rig, key = 'messages'): void {
    rig.target[key] = (typeof rig.target[key] === 'number' ? rig.target[key] : 0) as number + 1
    rig.sig.v = (rig.sig.v ?? 0) + 1
}

/** A write no mark can see: the raw target is changed, the signal does not move. */
function rawWrite(rig: Rig, key = 'added'): void {
    rig.target[key] = 1
}

function takeCounts(): { hash: number, encode: number, inlay: number } {
    const counts = { ...calls }
    calls.hash = 0
    calls.encode = 0
    calls.inlay = 0
    return counts
}

interface Pass {
    plan: SavePlan
    reads: Reads
    counts: { hash: number, encode: number, inlay: number }
    built: BuiltCommit | null
}

let seq = 1

function resetMeters(rig: Rig): void {
    rig.traps.get = 0
    rig.traps.ownKeys = 0
    takeCounts()
}

/** Plans once, counting the statics reads, frames and inlay strings of the plan alone. */
async function pass(rig: Rig, options: { settle?: 'ack' | 'fail' | 'pending' | 'none', request?: Partial<SavePassRequest> } = {}): Promise<Pass> {
    resetMeters(rig)
    const plan = await rig.encoder.plan(rig.db as unknown as Database, { ...REQUEST, ...options.request })
    const reads = { get: rig.traps.get, ownKeys: rig.traps.ownKeys }
    const counts = takeCounts()
    const settle = options.settle ?? 'ack'
    if (plan.unchanged || settle === 'none') {
        return { plan, reads, counts, built: null }
    }
    seq++
    const built = await plan.commitRequest().build(buildContextAt(seq))
    if (settle === 'ack') {
        plan.acknowledge()
    } else if (settle === 'pending') {
        plan.keepAsPending()
    }
    return { plan, reads, counts, built }
}

async function front(rig: Rig): Promise<{ verdict: string, reads: Reads }> {
    resetMeters(rig)
    const verdict = await rig.encoder.frontVerdictOf(rig.db as unknown as Database)
    return { verdict, reads: { get: rig.traps.get, ownKeys: rig.traps.ownKeys } }
}

const NO_READS: Reads = { get: 0, ownKeys: 0 }
const read = (p: { reads: Reads }): boolean => p.reads.get > 0 || p.reads.ownKeys > 0

function staticsKeyOf(rig: Rig): string | undefined {
    return rig.encoder.acknowledged().units.get('statics')?.key
}

describe('R1: an unchanged pass neither reads nor frames the statics', () => {
    test.each([['R1a commit route', 'commit'], ['R1b boot route', 'boot']] as const)('%s (R): pass 2 and 3 take no trap, no frame and no UTF-8 conversion', async (_label, route) => {
        const rig = createRig({ route })
        const first = await pass(rig)
        // Control: the counters count a read, and the first pass after boot reads.
        expect(first.reads.get).toBeGreaterThanOrEqual(STATICS_KEYS)
        for (let i = 0; i < 2; i++) {
            const next = await pass(rig)
            expect(next.plan.unchanged).toBe(true)
            expect(next.reads).toEqual(NO_READS)
            expect(next.counts).toEqual({ hash: 0, encode: 0, inlay: 0 })
        }
    })
})

describe('R2 (R): an unchanged pass does not walk the statics for il:config', () => {
    test('the inlay collector sees no statics string on pass 2 or 3, and the first pass saw them', async () => {
        const lists = createListDerivation()
        const rig = createRig({ lists })
        const first = await pass(rig)
        expect(first.counts.inlay).toBeGreaterThanOrEqual(STATICS_KEYS - 100)
        for (let i = 0; i < 2; i++) {
            const next = await pass(rig)
            expect(next.plan.unchanged).toBe(true)
            expect(next.counts.inlay).toBe(0)
        }
    })

    test('a statics write is walked once, then not again', async () => {
        const lists = createListDerivation()
        const rig = createRig({ lists })
        await pass(rig)
        await pass(rig)
        signalledWrite(rig)
        const changed = await pass(rig)
        expect(changed.plan.unchanged).toBe(false)
        expect(changed.counts.inlay).toBeGreaterThanOrEqual(STATICS_KEYS - 100)
        const after = await pass(rig)
        expect(after.counts.inlay).toBe(0)
    })
})

describe('G-BYTES (G): a reuse pass and a fresh encoder write the same bytes', () => {
    test('manifest, written units, acknowledged statics and il:config are equal', async () => {
        const lists = createListDerivation()
        const uuid = '11111111-2222-4333-8444-555555555555'
        const statics = staticsOf(2000, { [`k|${uuid}`]: 1, note: 'see {{inlay::99999999-2222-4333-8444-555555555555}} and {{inlay::plain id}}' })
        const rig = createRig({ lists, statics })
        ;(rig.db as Obj).temperature = 1
        await pass(rig)
        const afterFirst = rig.encoder.acknowledged()
        ;(rig.db as Obj).temperature = 2
        const reused = await pass(rig)
        expect(reused.plan.unchanged).toBe(false)
        // The fresh encoder takes the same acknowledged encoding and has no memo and no signal.
        const fresh = createSaveEncoder({ previous: afterFirst, lists, env: seededEnv(78), now: () => rig.clock.t })
        const plan = await fresh.plan(rig.db as unknown as Database, REQUEST)
        const freshBuilt = await plan.commitRequest().build(buildContextAt(seq))
        plan.acknowledge()
        const view = (built: BuiltCommit | null) => ({
            manifest: JSON.stringify(built?.manifest.body),
            units: (built?.units ?? []).map(unit => ({ key: unit.key, bytes: Buffer.from(unit.bytes).toString('base64') })),
        })
        expect(view(reused.built)).toEqual(view(freshBuilt))
        for (const identity of ['statics', 'il:config']) {
            const left = rig.encoder.acknowledged().units.get(identity)
            const right = fresh.acknowledged().units.get(identity)
            expect(left, identity).toBeDefined()
            expect({ key: left?.key, digest: left?.digest }).toEqual({ key: right?.key, digest: right?.digest })
        }
        expect(rig.encoder.acknowledged().objects?.statics).toEqual(fresh.acknowledged().objects?.statics)
    })
})

describe('T-NOSIG (G): an encoder with no staticsWatch reads every pass', () => {
    test('pass 2 takes the traps and frames the statics once', async () => {
        const rig = createRig({ watch: false })
        await pass(rig)
        const next = await pass(rig)
        expect(next.reads.get).toBeGreaterThanOrEqual(STATICS_KEYS)
        expect(next.counts.hash).toBe(1)
        expect(next.counts.encode).toBe(1)
    })
})

describe('T-ABANDON, T-PENDING, T-RACE (G with an N control): no commit state is lost', () => {
    test('T-ABANDON: a write, a plan that is built and abandoned, then the next plan writes it again', async () => {
        const rig = createRig()
        await pass(rig)
        signalledWrite(rig)
        const failed = await pass(rig, { settle: 'fail' })
        expect(failed.plan.written.has('statics')).toBe(true)
        const retry = await pass(rig)
        expect(retry.plan.unchanged).toBe(false)
        expect(retry.plan.written.has('statics')).toBe(true)
        const settled = await pass(rig)
        expect(settled.plan.unchanged).toBe(true)
        // Control (N): once acknowledged, the unit is taken from the memo.
        expect(settled.reads).toEqual(NO_READS)
    })

    test('T-PENDING: a pending attempt is written again over the old base; its adoption then settles it', async () => {
        const rig = createRig()
        await pass(rig)
        signalledWrite(rig)
        const pending = await pass(rig, { settle: 'pending' })
        expect(pending.plan.written.has('statics')).toBe(true)
        const key = rig.encoder.pendingKey
        const during = await rig.encoder.plan(rig.db as unknown as Database, REQUEST)
        expect(during.unchanged).toBe(false)
        expect(during.written.has('statics')).toBe(true)
        expect(rig.encoder.adoptIfCurrent(key ?? '')).toBe(true)
        const after = await pass(rig)
        expect(after.plan.unchanged).toBe(true)
        // Control (N): the adopted unit holds the memo's body, so the pass after the adoption reuses it.
        expect(after.reads).toEqual(NO_READS)
        signalledWrite(rig)
        const written = await pass(rig)
        expect(written.plan.written.has('statics')).toBe(true)
    })

    test('T-RACE: a write between plan and build, and between build and acknowledge, is written by the next pass', async () => {
        const rig = createRig()
        await pass(rig)
        signalledWrite(rig)
        const first = await rig.encoder.plan(rig.db as unknown as Database, REQUEST)
        signalledWrite(rig)
        seq++
        await first.commitRequest().build(buildContextAt(seq))
        first.acknowledge()
        const next = await pass(rig)
        expect(next.plan.unchanged).toBe(false)
        expect(next.plan.written.has('statics')).toBe(true)

        const second = await rig.encoder.plan(rig.db as unknown as Database, REQUEST)
        seq++
        await second.commitRequest().build(buildContextAt(seq))
        signalledWrite(rig)
        second.acknowledge()
        const last = await pass(rig)
        expect(last.plan.unchanged).toBe(false)
        expect(last.plan.written.has('statics')).toBe(true)
    })
})

describe('T-FAULT (G): a statics value the pass cannot read is never remembered', () => {
    test('two passes with the signal unchanged both report the kept value', async () => {
        const rig = createRig({ keys: 500 })
        await pass(rig)
        rig.target.messages = 10n
        rig.sig.v = 2
        const brief = (plan: SavePlan) => plan.skippedItems.map(item => ({ scope: item.scope, saved: item.saved }))
        const first = await pass(rig)
        expect(brief(first.plan)).toEqual([{ scope: 'statics', saved: true }])
        const second = await pass(rig)
        expect(brief(second.plan)).toEqual([{ scope: 'statics', saved: true }])
        expect(read(second)).toBe(true)
    })
})

describe('T-RW and T-NEW (G with an N control)', () => {
    test('T-RW: rewriteAll writes the statics under a fresh key, and the pass after it reuses', async () => {
        const rig = createRig({ keys: 500 })
        await pass(rig)
        const before = staticsKeyOf(rig)
        const rewritten = await pass(rig, { request: { rewriteAll: true } })
        expect(rewritten.plan.unchanged).toBe(false)
        expect(rewritten.plan.written.has('statics')).toBe(true)
        const after = staticsKeyOf(rig)
        expect(after).not.toBe(before)
        const next = await pass(rig)
        expect(next.plan.unchanged).toBe(true)
        expect(staticsKeyOf(rig)).toBe(after)
        expect(next.reads).toEqual(NO_READS)
    })

    test('T-NEW: a second encoder over the same acknowledged encoding and database reads on its first pass', async () => {
        const rig = createRig()
        await pass(rig)
        const reuse = await pass(rig)
        expect(reuse.reads).toEqual(NO_READS)
        // A write no mark sees, then an encoder that has never read: it cannot trust a memo another encoder made.
        rawWrite(rig)
        const other = createSaveEncoder({
            previous: rig.encoder.acknowledged(),
            lists: rig.lists,
            env: seededEnv(79),
            now: () => rig.clock.t,
            staticsWatch: { signal: () => rig.sig.v, tracked: () => true },
        })
        resetMeters(rig)
        const plan = await other.plan(rig.db as unknown as Database, REQUEST)
        expect(rig.traps.get).toBeGreaterThan(0)
        expect(plan.written.has('statics')).toBe(true)
    })
})

describe('T-ID (G): a replaced statics container is never reused', () => {
    test('a different object is written; an equal one is read and its unit is taken by digest', async () => {
        const rig = createRig({ keys: 500 })
        await pass(rig)
        await pass(rig)
        rig.db.statics = counted({ messages: 99 }, rig.traps)
        const different = await pass(rig)
        expect(different.plan.written.has('statics')).toBe(true)
        const key = staticsKeyOf(rig)
        rig.db.statics = counted({ messages: 99 }, rig.traps)
        const same = await pass(rig)
        expect(read(same)).toBe(true)
        expect(same.plan.written.has('statics')).toBe(false)
        expect(same.plan.unchanged).toBe(true)
        expect(staticsKeyOf(rig)).toBe(key)
    })
})

describe('T-TRK (N): a read that is not fully tracked is never remembered', () => {
    test.each([
        ['no node tracked', () => false],
        ['only the top refused', (_node: object, top: boolean) => !top],
        ['only a nested node refused', (_node: object, top: boolean) => top],
    ] as const)('%s: pass 2 reads', async (_label, predicate) => {
        const control = createRig({ keys: 500 })
        await pass(control)
        expect((await pass(control)).reads).toEqual(NO_READS)

        const rig = createRig({ keys: 500 })
        rig.tracked.fn = predicate
        await pass(rig)
        const next = await pass(rig)
        expect(read(next)).toBe(true)
    })
})

describe('T-FV and T-PARK: the front verdict always reads', () => {
    test('T-FV (G): a write is dirty, the plan commits it, and the verdict after reads and is clean', async () => {
        const rig = createRig({ keys: 500 })
        await pass(rig)
        signalledWrite(rig)
        expect((await front(rig)).verdict).toBe('dirty')
        const changed = await pass(rig)
        expect(changed.plan.written.has('statics')).toBe(true)
        const clean = await front(rig)
        expect(clean.verdict).toBe('clean')
        expect(read(clean)).toBe(true)
    })

    test('T-PARK (N for the log; the dirty verdict holds on the base): an unseen write is dirty at the front, logged once, and written by the next plan', async () => {
        const rig = createRig({ keys: 500 })
        await pass(rig)
        expect((await pass(rig)).reads).toEqual(NO_READS)
        rawWrite(rig)
        const verdict = await front(rig)
        expect(verdict.verdict).toBe('dirty')
        expect(caught.sites.filter(site => site === 'saveEncoder.staticsSignal')).toHaveLength(1)
        const next = await pass(rig)
        expect(next.plan.written.has('statics')).toBe(true)
    })
})

describe('T-VCLK (N): the verify clock is stamped only by a read that happened', () => {
    test('a plan that fails before reading the statics does not restart the clock', async () => {
        const rig = createRig({ keys: 500 })
        await pass(rig)
        const characters = (rig.db as Obj).characters
        let failing = false
        Object.defineProperty(rig.db, 'characters', {
            configurable: true,
            enumerable: true,
            get: () => {
                if (failing) {
                    throw new Error('the characters are not readable')
                }
                return characters
            },
        })
        rig.clock.t = rig.start + VERIFY_MS
        failing = true
        resetMeters(rig)
        await expect(rig.encoder.plan(rig.db as unknown as Database, REQUEST)).rejects.toThrow('the characters are not readable')
        // Proof that the failure came before any statics read.
        expect(rig.traps.get).toBe(0)
        expect(rig.traps.ownKeys).toBe(0)
        failing = false
        rawWrite(rig)
        rig.clock.t = rig.start + VERIFY_MS + 1000
        const verifying = await pass(rig)
        expect(read(verifying)).toBe(true)
        expect(verifying.plan.written.has('statics')).toBe(true)
        expect(caught.sites.filter(site => site === 'saveEncoder.staticsSignal')).toHaveLength(1)
    })
})

describe('G-VERIFY (D, with N parts): the interval backstop', () => {
    test('a write no mark sees is reused until the interval, then written, logged once, and the memo is off', async () => {
        const rig = createRig({ keys: 500 })
        await pass(rig)
        rawWrite(rig)
        for (const offset of [30_000, VERIFY_MS - 1000]) {
            rig.clock.t = rig.start + offset
            const reused = await pass(rig)
            expect(reused.plan.unchanged, `at +${offset}`).toBe(true)
            expect(reused.reads, `at +${offset}`).toEqual(NO_READS)
        }
        rig.clock.t = rig.start + VERIFY_MS
        const verified = await pass(rig)
        expect(verified.plan.written.has('statics')).toBe(true)
        expect(caught.sites.filter(site => site === 'saveEncoder.staticsSignal')).toHaveLength(1)
        rig.clock.t = rig.start + VERIFY_MS + 1000
        const later = await pass(rig)
        expect(read(later)).toBe(true)
        expect(caught.sites.filter(site => site === 'saveEncoder.staticsSignal')).toHaveLength(1)
    })

    test('an agreeing verify logs nothing and keeps the memo', async () => {
        const rig = createRig({ keys: 500 })
        await pass(rig)
        rig.clock.t = rig.start + VERIFY_MS
        const verified = await pass(rig)
        expect(read(verified)).toBe(true)
        expect(caught.sites).toEqual([])
        rig.clock.t = rig.start + VERIFY_MS + 1000
        expect((await pass(rig)).reads).toEqual(NO_READS)
    })

    test('a clock that went backwards counts as due', async () => {
        const rig = createRig({ keys: 500 })
        await pass(rig)
        rig.clock.t = rig.start - 1
        expect(read(await pass(rig))).toBe(true)
    })

    test('O2 pin: a read the signal asked for restarts the clock, so the next verify is one interval later', async () => {
        const rig = createRig({ keys: 500 })
        await pass(rig)
        rig.clock.t = rig.start + 30_000
        signalledWrite(rig)
        expect(read(await pass(rig))).toBe(true)
        rig.clock.t = rig.start + VERIFY_MS
        expect((await pass(rig)).reads).toEqual(NO_READS)
        rig.clock.t = rig.start + 90_000
        expect(read(await pass(rig))).toBe(true)
    })
})

describe('G-OBJ and G-IMM (G): the remembered value is the one the encoding holds, and nothing mutates it', () => {
    test('G-OBJ: after a reuse pass the acknowledged statics object equals the live statics', async () => {
        const rig = createRig({ keys: 2000 })
        ;(rig.db as Obj).temperature = 1
        await pass(rig)
        ;(rig.db as Obj).temperature = 2
        const reused = await pass(rig)
        expect(reused.plan.unchanged).toBe(false)
        expect(rig.encoder.acknowledged().objects?.statics).toEqual({ v: 1, value: JSON.parse(JSON.stringify(rig.target)) })
        const body = rig.encoder.acknowledged().objects?.statics
        const value = body?.value as never
        expect(JSON.stringify(mergeStatics(value, value, value))).toBe(JSON.stringify(mergeStatics(JSON.parse(JSON.stringify(value)), JSON.parse(JSON.stringify(value)), JSON.parse(JSON.stringify(value)))))
    })

    function deepFreeze(value: unknown): void {
        if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
            Object.freeze(value)
            for (const child of Object.values(value)) {
                deepFreeze(child)
            }
        }
    }

    async function run(freeze: boolean): Promise<unknown> {
        const rig = createRig({ keys: 2000 })
        ;(rig.db as Obj).temperature = 1
        await pass(rig)
        if (freeze) {
            deepFreeze(rig.encoder.acknowledged().objects?.statics)
        }
        ;(rig.db as Obj).temperature = 2
        await pass(rig)
        const verdict = await front(rig)
        signalledWrite(rig)
        await pass(rig)
        const value = rig.encoder.acknowledged().objects?.statics?.value as never
        return { verdict: verdict.verdict, statics: JSON.stringify(rig.encoder.acknowledged().objects?.statics), merged: JSON.stringify(mergeStatics(value, value, value)) }
    }

    test('G-IMM: a frozen acknowledged value changes no output and raises no error', async () => {
        const frozen = await run(true)
        const plain = await run(false)
        expect(frozen).toEqual(plain)
    })
})
