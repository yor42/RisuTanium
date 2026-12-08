// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { Sha256 } from 'src/ts/assetHash'
import type { DbWriteMark } from 'src/ts/storage/characterSaveMarks'
import * as hookModule from 'src/ts/storage/dbWriteHook'
import { installDbWriteHook, isDbWriteHookLive, uninstallDbWriteHook, withQuietCharacterInstall, withQuietPresetSlotWrite } from 'src/ts/storage/dbWriteHook'
import { applyUsageRetention } from 'src/ts/usage/usageRetention'
import { recordUsage, withoutClearedUsage } from 'src/ts/usage/usageLedger'
import { previousFrom, unitsToWrite, type PreviousEncoding } from 'src/ts/storage/store2/codec'
import type { BuildContext, BuiltCommit } from 'src/ts/storage/store2/commit'
import { keyOfRef, newManifestKey, newShardKey, newUnitKey } from 'src/ts/storage/store2/format'
import { createSaveEncoder, type SaveEncoder, type SavePassRequest, type SavePlan } from 'src/ts/storage/store2/saveEncoder'
import { asDatabase, buildSmall, encodeWith, fakeLists, seededEnv, unitOf, type Obj } from './codecFixtures'

/**
 * The statics memo over the real write hook (#1589): the page's database is a state proxy with the real hook installed
 * (a `$state({ db })` root, in a jsdom file so the install-time self-check is
 * live), and the encoder is given the production signal and tracked predicate. Reads are measured with the statics-sized
 * Sha256 and TextEncoder spies, never with a `get` count: a counting wrapper stored into state is wrapped again, and its
 * `get` results are cached in sources, so that count stays 0 for reasons unrelated to reuse. Every statics frame is above
 * `FRAME_FLOOR`; no other unit is.
 *
 * Labels: G compatibility guard (the write is saved: passes on the base, where every pass reads), N new behaviour (the
 * positive control of a writer row, "the pass before the write reused": red on the base by construction, so it is not a
 * regression reproducer; it keeps a dead signal from passing a writer row vacuously), D diagnostic pin.
 * The new modules are loaded at run time so a missing module fails only the rows that need it and the G parts run on the base.
 */

const FRAME_FLOOR = 60_000
const KEYS = 4000
const VERIFY_MS = 60_000

type SignalModule = typeof import('src/ts/storage/staticsWriteSignal')

// Empty while the file is absent, a loader once it exists: a missing module fails only the rows that need it.
const signalFiles = import.meta.glob<SignalModule>('../../staticsWriteSignal.ts')

async function loadSignal(): Promise<SignalModule | null> {
    const load = Object.values(signalFiles)[0]
    return load === undefined ? null : await load()
}

interface Watch { signal: () => number | null, tracked: (node: object, top: boolean) => boolean }

async function productionWatch(): Promise<Watch | undefined> {
    const signal = await loadSignal()
    const tracked = hookModule.isStaticsNodeTracked as Watch['tracked'] | undefined
    return signal !== null && tracked !== undefined ? { signal: signal.staticsWriteGeneration, tracked } : undefined
}

const calls = { hash: 0, encode: 0 }
const marks: DbWriteMark[] = []
const hookErrors: unknown[] = []
const clock = { t: 1_000_000 }

beforeEach(() => {
    calls.hash = 0
    calls.encode = 0
    marks.length = 0
    hookErrors.length = 0
    clock.t = 1_000_000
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
})
afterEach(() => {
    uninstallDbWriteHook()
    vi.restoreAllMocks()
    expect(hookErrors).toEqual([])
})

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

function plainDbOf(statics: Obj | undefined, extra: Obj = {}): Obj {
    return { ...JSON.parse(SMALL) as Obj, ...(statics === undefined ? { statics: undefined } : { statics }), ...extra }
}

function install(root: object): void {
    installDbWriteHook(root, {
        sink: (mark) => { marks.push(mark) },
        onError: (error) => { hookErrors.push(error) },
        selectedChaId: () => undefined,
    })
}

const REQUEST: SavePassRequest = { marked: new Set(), modules: false, whole: false }

let seq = 1
function buildContext(): BuildContext {
    seq++
    const env = seededEnv(seq + 900)
    return { mint: { shard: () => newShardKey(env), unit: () => newUnitKey(env), manifest: () => newManifestKey(env) }, seq, now: 1 }
}

interface Rig {
    encoder: SaveEncoder
    root: { db: Database }
    plain: Obj
}

interface BootOptions {
    statics?: Obj | undefined
    extra?: Obj
    /** 'none' builds the encoder with no `staticsWatch`. */
    watch?: 'production' | 'none'
    install?: boolean
}

async function boot(options: BootOptions = {}): Promise<Rig> {
    const statics = 'statics' in options ? options.statics : staticsOf(KEYS)
    const plain = plainDbOf(statics, options.extra)
    if (statics === undefined) {
        delete plain.statics
    }
    const previous: PreviousEncoding = previousFrom(encodeWith(asDatabase(plain), { env: seededEnv(1) }))
    const root: { db: Database } = $state({ db: plain as unknown as Database })
    if (options.install !== false) {
        install(root)
    }
    const watch = options.watch === 'none' ? undefined : await productionWatch()
    const encoder = createSaveEncoder({
        previous,
        lists: fakeLists,
        env: seededEnv(78),
        now: () => clock.t,
        ...(watch === undefined ? {} : { staticsWatch: watch }),
    })
    return { encoder, root, plain }
}

/** The statics object the page holds, through the state proxy. */
function live(rig: Rig): Obj {
    return (rig.root.db as unknown as { statics: Obj }).statics
}

interface Pass {
    plan: SavePlan
    hash: number
    encode: number
    built: BuiltCommit | null
}

async function pass(rig: Rig, options: { settle?: 'ack' | 'none', request?: Partial<SavePassRequest> } = {}): Promise<Pass> {
    calls.hash = 0
    calls.encode = 0
    const plan = await rig.encoder.plan(rig.root.db, { ...REQUEST, ...options.request })
    const counts = { hash: calls.hash, encode: calls.encode }
    if (plan.unchanged || options.settle === 'none') {
        return { plan, ...counts, built: null }
    }
    const built = await plan.commitRequest().build(buildContext())
    plan.acknowledge()
    return { plan, ...counts, built }
}

function staticsBytesOf(built: BuiltCommit | null): Uint8Array | undefined {
    const ref = built?.manifest.body.fixed.statics
    return ref === undefined ? undefined : built?.units.find(unit => unit.key === keyOfRef(ref))?.bytes
}

/** The statics unit a full encode of the live database writes. */
function fullStaticsBytes(rig: Rig): Uint8Array {
    return (unitOf(encodeWith(rig.root.db), 'statics') as { bytes: Uint8Array }).bytes
}

/** The first pass after boot frames the statics; the next two take them from the memo. The signal must be live for the control to mean anything. */
async function warm(rig: Rig): Promise<void> {
    const first = await pass(rig)
    expect(first.hash).toBeGreaterThanOrEqual(1)
    expect(isDbWriteHookLive()).toBe(true)
    const signal = await loadSignal()
    expect.soft(signal?.staticsWriteGeneration()).not.toBeNull()
    for (let i = 0; i < 2; i++) {
        const next = await pass(rig)
        expect(next.plan.unchanged).toBe(true)
        // Control (N): an unchanged pass reuses, so a write that is lost cannot hide behind a pass that always reads.
        expect.soft(next.hash).toBe(0)
        expect.soft(next.encode).toBe(0)
    }
}

/** One mutation of a warm rig: it is written, the bytes are those of a full encode, and the pass after it reuses (N). */
async function writeRow(rig: Rig, mutate: () => void): Promise<void> {
    mutate()
    const changed = await pass(rig)
    expect(changed.plan.unchanged).toBe(false)
    expect(changed.plan.written.has('statics')).toBe(true)
    expect(staticsBytesOf(changed.built)).toEqual(fullStaticsBytes(rig))
    const next = await pass(rig)
    expect(next.plan.unchanged).toBe(true)
    expect.soft(next.hash).toBe(0)
}

/** The same, for a mutation whose pass is written but whose follow-up needs no reuse claim (a memo that cannot form reads each pass). */
async function writtenRow(rig: Rig, mutate: () => void): Promise<void> {
    mutate()
    const changed = await pass(rig)
    expect(changed.plan.unchanged).toBe(false)
    expect(changed.plan.written.has('statics')).toBe(true)
    expect(staticsBytesOf(changed.built)).toEqual(fullStaticsBytes(rig))
}

const ENTRY = { modelKey: 'model-b', purpose: 'chat', reported: { input: 7, output: 3, cacheRead: 0, cacheWrite: 0 }, estimated: null } as const

describe('the new modules exist (N)', () => {
    test('staticsWriteSignal and isStaticsNodeTracked are exported', async () => {
        expect(await loadSignal()).not.toBeNull()
        expect(typeof hookModule.isStaticsNodeTracked).toBe('function')
    })
})

describe('W1-W9 (G with an N control): every production writer shape is written by the next pass', () => {
    test('W1 messages += 1', async () => {
        const rig = await boot()
        await warm(rig)
        await writeRow(rig, () => { live(rig).messages = (live(rig).messages as number) + 1 })
    })

    test('W2 the real recordUsage on the live statics', async () => {
        const rig = await boot()
        await warm(rig)
        await writeRow(rig, () => { recordUsage(live(rig), ENTRY, new Date(2026, 5, 20)) })
    })

    test('W3 the real applyUsageRetention replaces the statics', async () => {
        const rig = await boot({ extra: { usageRetentionMonths: 3 } })
        await warm(rig)
        await writeRow(rig, () => {
            const before = live(rig)
            expect(applyUsageRetention(rig.root.db as never, new Date(2026, 5, 20), { force: true })).toBeGreaterThan(0)
            expect(live(rig)).not.toBe(before)
        })
    })

    test('W4 Clear usage: withoutClearedUsage and an assignment', async () => {
        const rig = await boot()
        await warm(rig)
        await writeRow(rig, () => {
            const cleared = withoutClearedUsage(live(rig), { kind: 'all' })
            expect(cleared.removed).toBeGreaterThan(0)
            ;(rig.root.db as unknown as { statics: Obj }).statics = cleared.statics
        })
    })

    test('W5 imports += 1 through the page database (the characterCards shape; the real getDatabase is not mocked in)', async () => {
        const rig = await boot()
        await warm(rig)
        await writeRow(rig, () => { live(rig).imports = (live(rig).imports as number) + 1 })
    })

    test('W6a statics ??= on a database that has none', async () => {
        const rig = await boot({ statics: undefined })
        await pass(rig)
        await writeRow(rig, () => {
            const db = rig.root.db as unknown as { statics?: Obj }
            db.statics ??= { messages: 0, imports: 0 }
        })
    })

    test('W6b delete db.statics gives a body with no value', async () => {
        const rig = await boot()
        await warm(rig)
        await writtenRow(rig, () => { delete (rig.root.db as unknown as { statics?: Obj }).statics })
    })

    test('W7 the fast-forward field step: a replacement write, then the undo restoring the old object', async () => {
        const rig = await boot()
        await warm(rig)
        const db = rig.root.db as unknown as { statics: Obj }
        const before: unknown = Reflect.get(db, 'statics')
        const next = structuredClone(JSON.parse(JSON.stringify(live(rig))) as Obj)
        next.messages = (next.messages as number) + 5
        await writeRow(rig, () => { Reflect.set(db, 'statics', structuredClone(next)) })
        // The undo puts the object read earlier back: the container is one the encoder has seen, the generation moved.
        await writtenRow(rig, () => { Reflect.set(db, 'statics', before) })
    })

    test('W8 root.db replaced by a database with different statics', async () => {
        const rig = await boot()
        await warm(rig)
        const replacement = plainDbOf(staticsOf(KEYS, { messages: 77 }))
        await writeRow(rig, () => { rig.root.db = replacement as unknown as Database })
    })

    test('W9a defineProperty on the live statics', async () => {
        const rig = await boot()
        await warm(rig)
        await writeRow(rig, () => { Object.defineProperty(live(rig), 'dp', { value: 1, enumerable: true, configurable: true, writable: true }) })
    })

    test('W9b delete of a key', async () => {
        const rig = await boot()
        await warm(rig)
        await writeRow(rig, () => { delete live(rig).imports })
    })

    test('W9c a nested write, statics.o.x = 1', async () => {
        const rig = await boot({ statics: staticsOf(KEYS, { o: { x: 0 } }) })
        await warm(rig)
        await writeRow(rig, () => { (live(rig).o as Obj).x = 1 })
    })

    test('W9d a write through an alias of a replaced statics changes nothing the page holds', async () => {
        const rig = await boot()
        await warm(rig)
        const alias = live(rig)
        await writeRow(rig, () => { (rig.root.db as unknown as { statics: Obj }).statics = { ...(JSON.parse(JSON.stringify(alias)) as Obj), messages: 31 } })
        alias.messages = 9999
        const next = await pass(rig)
        // The alias is no longer the page's statics, so the live content is unchanged; whatever the hook marks, the answer equals a full encode.
        expect(next.plan.unchanged).toBe(true)
        expect(unitOf(encodeWith(rig.root.db), 'statics').key).toBeDefined()
        expect(rig.encoder.acknowledged().objects?.statics?.value).toEqual(JSON.parse(JSON.stringify(live(rig))))
    })
})

describe('W10 (G with an N control): a node the state proxy never sees keeps today\'s full read', () => {
    test('W10a a null-prototype object and a class instance: later raw writes are written', async () => {
        const rig = await boot({ statics: staticsOf(KEYS) })
        await warm(rig)
        class Box { v = 0 }
        const bag = Object.create(null) as Obj
        const box = new Box()
        await writtenRow(rig, () => { live(rig).bag = bag; live(rig).box = box })
        // Positive control (N): with an object the proxy cannot track under statics, every pass reads.
        const reads = await pass(rig)
        expect.soft(reads.hash).toBeGreaterThanOrEqual(1)
        const stored = live(rig)
        ;(stored.bag as Obj).x = 1
        ;(stored.box as Box).v = 1
        const written = await pass(rig)
        expect(written.plan.written.has('statics')).toBe(true)
        expect(staticsBytesOf(written.built)).toEqual(fullStaticsBytes(rig))
    })

    test('W10b a Date under statics changed in place is written', async () => {
        const rig = await boot({ statics: staticsOf(KEYS) })
        await warm(rig)
        await writtenRow(rig, () => { live(rig).when = new Date(0) })
        const reads = await pass(rig)
        expect(reads.hash).toBeGreaterThanOrEqual(1)
        ;(live(rig).when as Date).setTime(5)
        const written = await pass(rig)
        expect(written.plan.written.has('statics')).toBe(true)
        expect(staticsBytesOf(written.built)).toEqual(fullStaticsBytes(rig))
    })
})

describe('W11 (G with an N control): a proxy placed two levels inside a raw container', () => {
    test('a write through the old reference before the read, and later writes, are all written', async () => {
        const rig = await boot({ extra: { scratch: { q: 1 } } })
        await warm(rig)
        const P = (rig.root.db as unknown as { scratch: Obj }).scratch
        await writtenRow(rig, () => {
            live(rig).x = { inner: { deep: P } }
            P.q = 2
        })
        await writtenRow(rig, () => { P.q = 3 })
        await writtenRow(rig, () => { P.q = 4 })
    })
})

describe('W12 (G with an N control): a database the hook does not classify is never remembered', () => {
    test('an encoder over a database under a second, uninstalled state root reads every pass and writes a later change', async () => {
        const page = await boot()
        await warm(page)
        const plain = plainDbOf(staticsOf(KEYS))
        const other: { db: Database } = $state({ db: plain as unknown as Database })
        const watch = await productionWatch()
        const encoder = createSaveEncoder({
            previous: previousFrom(encodeWith(asDatabase(plain), { env: seededEnv(1) })),
            lists: fakeLists,
            env: seededEnv(78),
            now: () => clock.t,
            ...(watch === undefined ? {} : { staticsWatch: watch }),
        })
        const rig: Rig = { encoder, root: other, plain }
        await pass(rig)
        const second = await pass(rig)
        expect(second.hash).toBeGreaterThanOrEqual(1)
        await writtenRow(rig, () => { live(rig).messages = (live(rig).messages as number) + 1 })
    })
})

describe('T-HOOK (G with an N control): the memo needs a live hook', () => {
    test('(a) uninstalled: every pass reads, and an unseen write is written', async () => {
        const rig = await boot()
        await warm(rig)
        uninstallDbWriteHook()
        const reads = await pass(rig)
        expect(reads.hash).toBeGreaterThanOrEqual(1)
        await writtenRow(rig, () => { live(rig).messages = (live(rig).messages as number) + 1 })
    })

    test('(b) a memo, an uninstall, a write, a reinstall: the next pass writes', async () => {
        const rig = await boot()
        await warm(rig)
        uninstallDbWriteHook()
        live(rig).messages = (live(rig).messages as number) + 1
        install(rig.root)
        const changed = await pass(rig)
        expect(changed.plan.written.has('statics')).toBe(true)
        expect(staticsBytesOf(changed.built)).toEqual(fullStaticsBytes(rig))
    })
})

describe('T-NOSIG (G with an N control): an encoder with no staticsWatch reads every pass, even with the hook live', () => {
    test('no watch reads on pass 2; an encoder given the production watch reuses', async () => {
        const none = await boot({ watch: 'none' })
        await pass(none)
        const second = await pass(none)
        expect(second.hash).toBe(1)
        expect(second.encode).toBe(1)
        expect(isDbWriteHookLive()).toBe(true)

        const watched = await boot()
        await pass(watched)
        const reuse = await pass(watched)
        expect(reuse.hash).toBe(0)
        expect(reuse.encode).toBe(0)
    })
})

describe('T-GEN-Q (G with an N control): a quiet scope never hides a statics write', () => {
    test.each([
        ['withQuietCharacterInstall', withQuietCharacterInstall],
        ['withQuietPresetSlotWrite', withQuietPresetSlotWrite],
    ] as const)('%s', async (_label, scope) => {
        const rig = await boot()
        await warm(rig)
        await writeRow(rig, () => { scope(() => { live(rig).messages = (live(rig).messages as number) + 1 }) })
    })
})

describe('T-VERIFY on the real hook (D): a raw write is written at the first plan one interval after the last full read', () => {
    test('reused before the interval, written at it', async () => {
        const rig = await boot()
        await warm(rig)
        // A raw write: the plain object under the state proxy changes without a trap.
        ;(rig.plain.statics as Obj).added = 1
        clock.t += VERIFY_MS - 1000
        const early = await pass(rig)
        expect(early.plan.unchanged).toBe(true)
        expect(early.hash).toBe(0)
        clock.t += 1000
        const verified = await pass(rig)
        expect(verified.plan.written.has('statics')).toBe(true)
    })
})
