// @vitest-environment node
/**
 * The split timers of a measurement build (CHORE-205 stage 0 a). The clock is a counting clock that advances by one per
 * read, so every span is the number of clock reads it contains plus one. The expected put counts come from the
 * identities of an independent encode of the same database and scope (grouped by identity prefix, nothing hard-coded),
 * and the expected spans are computed from those counts and from the position of every clock read in the hooks. A
 * dropped hook, a wrong section tag or a wrong identity grouping therefore fails the exact comparison.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const flag = vi.hoisted(() => ({ measure: true }))

vi.mock('src/ts/process/memory/measureFlag', () => ({
    get MEASURE() {
        return flag.measure
    },
}))

import { previousFrom } from '../../store2/codec'
import { createKeyMint } from '../../store2/commit'
import { createListDerivation } from '../../store2/lists/derive'
import { ChunkMemo } from '../../store2/codec/chunkMemo'
import { encodeScoped } from '../../store2/codec/scoped'
import type { EncodedTree } from '../../store2/codec'
import { createSaveEncoder, type SaveEncoder, type SavePassRequest } from '../../store2/saveEncoder'
import {
    beginSavePre, finishSavePass, noteLiveCheck, noteSavePre, setSplitClockForTest, startSavePass, type SavePassMeterHandle, type SavePassSplit,
} from '../../store2/savePassMeter'
import { runStore2SaveLoop, type Store2LoopPort } from '../../store2/saveLoop'
import type { Database } from '../../database.svelte'
import type { toSaveType } from '../../risuSave'
import { until } from '../saveLoopWorld'
import { startStore2 } from '../store2SaveKit'
import { asDatabase, buildSmall, chat, encodeWith, fakeLists, message, mulberry32, profileWithChats, prosePool, seededEnv, type Obj } from './codecFixtures'
import { MODULE_BUCKET_IDENTITY } from './descentTable'

const NOW = 1_700_000_000_000

type MeterGlobal = { __risuSavePassMeter?: SavePassMeterHandle }
type Section = 'front' | 'modules' | 'characters' | 'finish'

function meterOf(): SavePassMeterHandle {
    const found = (globalThis as MeterGlobal).__risuSavePassMeter
    if (found === undefined) {
        throw new Error('The meter handle is not installed.')
    }
    return found
}

function request(extra: Partial<SavePassRequest> = {}): SavePassRequest {
    return { marked: new Set(), modules: false, whole: false, ...extra }
}

function encoderOf(db: Database): SaveEncoder {
    return createSaveEncoder({ previous: previousFrom(encodeWith(db)), lists: fakeLists, env: seededEnv(77), now: () => NOW })
}

function clone(db: Database): Obj {
    return JSON.parse(JSON.stringify(db)) as Obj
}

function chaIdOf(db: Database, index = 0): string {
    return (db.characters[index] as { chaId: string }).chaId
}

/** Counts every read, starting at 0. */
function countingClock(): () => number {
    let reads = 0
    return () => reads++
}

function groupOf(identity: string): Section {
    if (identity.startsWith('preset:') || identity.startsWith('plugin:') || identity.startsWith('psv:') || identity.startsWith('bucket:')) {
        return 'front'
    }
    if (identity.startsWith('module:') || identity.startsWith('al:module:') || identity.startsWith('il:module:') || identity === 'moduleIndex' || identity.startsWith(MODULE_BUCKET_IDENTITY)) {
        return 'modules'
    }
    if (identity.startsWith('char:') || identity.startsWith('chat:') || identity.startsWith('al:char:') || identity.startsWith('il:char:')) {
        return 'characters'
    }
    return 'finish'
}

function entityOfCharacterUnit(identity: string): string | null {
    const body = /^(?:char|chat):([^:]+):/.exec(identity) ?? /^(?:al|il):char:(.+)$/.exec(identity)
    return body === null ? null : body[1]
}

function handleOfModuleUnit(identity: string): string | null {
    const match = /^(?:al:|il:)?module:(.+)$/.exec(identity)
    return match === null ? null : match[1]
}

/** The fields of the record the exact comparison covers (the per-character list and the sections are compared apart). */
type ComparedSplit = Omit<SavePassSplit, 'characters' | 'sections' | 'framedBytes' | 'chunkMemo'>

interface Expectation {
    puts: Record<Section, number>
    split: ComparedSplit
}

function comparedOf(split: SavePassSplit): ComparedSplit {
    const { characters: _characters, sections: _sections, framedBytes: _framedBytes, chunkMemo: _chunkMemo, ...rest } = split
    return rest
}

/**
 * The counts and spans a pass must record under the counting clock, from the tree of an independent encode of the same
 * database and scope. `named` is the number of characters the pass encoded, `modulesScoped` whether it encoded the modules.
 */
function expectationOf(tree: EncodedTree, characterCount: number, modulesScoped: boolean): Expectation {
    const puts: Record<Section, number> = { front: 0, modules: 0, characters: 0, finish: 0 }
    // In these fixtures the previous encoding comes from the encoder, so a reused shard is taken without being framed and is no put.
    const isTakenShard = (unit: EncodedTree['units'][number]): boolean => unit.reused && unit.identity.startsWith('shard:')
    const shardPuts = tree.units.filter(unit => unit.identity.startsWith('shard:') && !isTakenShard(unit)).length
    // Each bucket of the module index is one more put in the module section, beyond the root the base cost already holds.
    const bucketPuts = tree.units.filter(unit => unit.identity.startsWith(MODULE_BUCKET_IDENTITY)).length
    const perCharacter = new Map<string, number>()
    const perModule = new Map<string, { puts: number, derived: boolean }>()
    for (const unit of tree.units) {
        if (isTakenShard(unit)) {
            continue
        }
        puts[groupOf(unit.identity)]++
        const owner = entityOfCharacterUnit(unit.identity)
        if (owner !== null) {
            perCharacter.set(owner, (perCharacter.get(owner) ?? 0) + 1)
        }
        const handle = handleOfModuleUnit(unit.identity)
        if (handle !== null) {
            const row = perModule.get(handle) ?? { puts: 0, derived: false }
            row.puts++
            row.derived = row.derived || unit.identity.startsWith('al:module:')
            perModule.set(handle, row)
        }
    }
    let modulesMs = 1
    let readMs = 0
    let listsMs = 0
    if (modulesScoped) {
        modulesMs = 4 + 3 * bucketPuts
        for (const row of perModule.values()) {
            modulesMs += 2 + 3 * row.puts + (row.derived ? 4 : 0)
            readMs += 1
            listsMs += row.derived ? 2 : 0
        }
    }
    let charactersMs = 0
    for (const count of perCharacter.values()) {
        charactersMs += 2 + 3 * count
    }
    const named = perCharacter.size
    const carriedCount = characterCount - named
    const carriedMs = carriedCount + (carriedCount > 0 ? 2 : 0)
    const frontMs = 3 * puts.front + 1
    const finishTreeMs = 8 + 3 * puts.finish
    const syncMs = 1 + 1 + 1 + frontMs + modulesMs + charactersMs + carriedMs + 1 + finishTreeMs + 1
    return {
        puts,
        split: {
            scopeMs: 1,
            sinkMs: 1,
            listMs: 1,
            frontMs,
            modulesMs,
            moduleCount: modulesScoped ? perModule.size : 0,
            module: modulesScoped
                ? { readMs, listsMs, unitEncodeMs: puts.modules, unitDigestMs: puts.modules }
                : null,
            charactersCount: named,
            charactersMs,
            carriedMs,
            previousEntriesMs: carriedCount > 0 ? 1 : 0,
            carriedUnitsMs: 1,
            finishTreeMs,
            finish: { shardsMs: 1 + 3 * shardPuts, fixedMs: 10, configMs: 10, manifestMs: 4 },
            planTailMs: 1,
            unitEncodeMs: puts.front + puts.modules + puts.characters + puts.finish,
            unitDigestMs: puts.front + puts.modules + puts.characters + puts.finish,
            puts: puts.front + puts.modules + puts.characters + puts.finish,
            syncMs,
            narrowed: false,
            carried: 0,
            read: 0,
        },
    }
}

beforeEach(() => {
    flag.measure = true
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'risu-measure-savepass' ? 'on' : null })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    startSavePass()
    meterOf().reset()
    setSplitClockForTest(countingClock())
})

afterEach(() => {
    setSplitClockForTest(null)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    delete (globalThis as MeterGlobal).__risuSavePassMeter
})

function editedModule(db: Database): Database {
    const next = clone(db)
    ;(next.modules as Obj[])[1].description = 'a description no fixture holds'
    return asDatabase(next)
}

function renamedFirst(db: Database): Database {
    const next = clone(db)
    ;(next.characters as Obj[])[0].name = 'a name no fixture holds'
    return asDatabase(next)
}

describe('the split of a module tick', () => {
    test('every section, put count and span equals what the pass\'s own units imply', async () => {
        const original = buildSmall(4)
        const db = editedModule(renamedFirst(original))
        const chaId = chaIdOf(db)
        const encoder = encoderOf(original)
        await encoder.plan(db, request({ net: { chaId, modules: true } }))

        const independent = await encodeScoped(
            db,
            { env: seededEnv(5), lists: fakeLists, seq: 0, createdAt: NOW, previous: previousFrom(encodeWith(original)) },
            { modules: true, characters: new Set([chaId]), skipUnsavableCharacters: true },
        )
        const expected = expectationOf(independent, db.characters.length, true)
        const record = meterOf().last()
        const split = record?.split
        expect(split).toBeDefined()
        if (split === undefined) {
            return
        }

        expect(split.sections.front.puts).toBe(expected.puts.front)
        expect(split.sections.modules.puts).toBe(expected.puts.modules)
        expect(split.sections.characters.puts).toBe(expected.puts.characters)
        expect(split.sections.finish.puts).toBe(expected.puts.finish)
        // Every put costs one framing read pair and one digest read pair under the counting clock.
        for (const name of ['front', 'modules', 'characters', 'finish'] as const) {
            expect(split.sections[name].unitEncodeMs).toBe(expected.puts[name])
            expect(split.sections[name].unitDigestMs).toBe(expected.puts[name])
        }
        expect(split.puts).toBe(independent.units.filter(unit => !(unit.reused && unit.identity.startsWith('shard:'))).length)

        expect(split.moduleCount).toBe((db.modules as unknown[]).length)
        expect(comparedOf(split)).toEqual(expected.split)
        // Bytes framed are the frame lengths of the units this pass put; a first plan has no memo hit, so every chunk is a miss.
        // The manifest's text is specific to its pass, so the independent encode matches every other frame exactly and
        // the manifest within a few bytes.
        const putUnits = independent.units.filter(unit => !(unit.reused && unit.identity.startsWith('shard:')))
        const withoutManifest = putUnits.filter(unit => unit.identity !== 'manifest').reduce((sum, unit) => sum + unit.ref[1], 0)
        expect(split.framedBytes).toBeGreaterThan(withoutManifest)
        expect(split.framedBytes - withoutManifest).toBeLessThan(putUnits.find(unit => unit.identity === 'manifest')!.ref[1] + 16)
        expect(split.framedBytes - withoutManifest).toBeGreaterThan(putUnits.find(unit => unit.identity === 'manifest')!.ref[1] - 16)
        expect(split.chunkMemo.chunks).toBeGreaterThan(0)
        expect(split.chunkMemo.hits).toBe(0)
        expect(split.chunkMemo.chunks).toBe(split.chunkMemo.hits + split.chunkMemo.misses)
        expect(split.chunkMemo.refused).toBeLessThanOrEqual(split.chunkMemo.misses)
        expect(split.characters.map(entry => [entry.chaId, entry.ms, entry.skipped])).toEqual([[chaId, split.charactersMs, false]])
        expect(split.characters[0].normalizeMs).toBe(1)
        expect(split.characters[0].emitMs).toBe(split.charactersMs - 1)
        expect(record?.seq).toBeGreaterThan(0)
        expect(typeof record?.at).toBe('number')
    })

    test('a marked pass that carries the modules records the carried branch and no module sub-split', async () => {
        const original = buildSmall(4)
        const db = renamedFirst(original)
        const chaId = chaIdOf(db)
        const encoder = encoderOf(original)
        await encoder.plan(db, request({ marked: new Set([chaId]) }))

        const independent = await encodeScoped(
            db,
            { env: seededEnv(5), lists: fakeLists, seq: 0, createdAt: NOW, previous: previousFrom(encodeWith(original)) },
            { modules: false, characters: new Set([chaId]), skipUnsavableCharacters: true },
        )
        const expected = expectationOf(independent, db.characters.length, false)
        const split = meterOf().last()?.split
        expect(split).toBeDefined()
        if (split === undefined) {
            return
        }
        expect(split.module).toBeNull()
        expect(split.moduleCount).toBe(0)
        expect(split.modulesMs).toBe(expected.split.modulesMs)
        expect(split.sections.modules.puts).toBe(0)
        expect(split.carriedMs).toBe(expected.split.carriedMs)
        expect(split.previousEntriesMs).toBe(1)
        expect(split.charactersMs).toBe(expected.split.charactersMs)
        expect(split.characters.map(entry => entry.chaId)).toEqual([chaId])
        expect(split.frontMs).toBe(expected.split.frontMs)
        expect(split.finishTreeMs).toBe(expected.split.finishTreeMs)
        expect(split.finish).toEqual(expected.split.finish)
        expect(split.syncMs).toBe(expected.split.syncMs)
    })

    test('a character whose data cannot be read is recorded as skipped and the others as encoded', async () => {
        const original = buildSmall(3)
        const db = renamedFirst(original)
        const cyclic: Obj = { name: 'cycle' }
        cyclic.self = cyclic
        ;(db.characters[1] as unknown as Obj).extra = cyclic
        const encoder = encoderOf(original)
        await encoder.plan(db, request({ marked: new Set([chaIdOf(db, 0), chaIdOf(db, 1)]) }))
        const split = meterOf().last()?.split
        expect(split?.characters.map(entry => [entry.chaId, entry.skipped])).toEqual([[chaIdOf(db, 0), false], [chaIdOf(db, 1), true]])
        expect(split?.charactersCount).toBe(2)
        expect(meterOf().last()?.characters).toBe(1)
    })

    // A chunk the memo answers costs one clock read pair and no digest: the hit path adds no read of its own, and the memo is
    // asked once per chunk. The fixture holds no workspace file, so every digestOf call is a chunk's.
    test('a memo hit records one read pair and no digest, and asks the memo once per chunk', async () => {
        const original = buildSmall(4)
        const db = renamedFirst(original)
        const chaId = chaIdOf(db)
        const encoder = encoderOf(original)
        const asked = vi.spyOn(ChunkMemo.prototype, 'digestOf')
        await encoder.plan(db, request({ marked: new Set([chaId]) }))
        const first = meterOf().last()?.split
        asked.mockClear()
        await encoder.plan(db, request({ marked: new Set([chaId]) }))
        const second = meterOf().last()?.split
        expect(first?.chunkMemo.chunks).toBeGreaterThan(0)
        expect(second?.chunkMemo.hits).toBe(first?.chunkMemo.chunks)
        expect(second?.chunkMemo.misses).toBe(0)
        expect(second?.chunkMemo.hitMs).toBe(second?.chunkMemo.hits)
        expect(second?.unitEncodeMs).toBe(second?.puts)
        expect(second?.unitDigestMs).toBe((second?.puts ?? 0) - (second?.chunkMemo.hits ?? 0))
        expect(asked).toHaveBeenCalledTimes(second?.chunkMemo.chunks ?? -1)
    })
    test('the pass record is cumulative with a monotonic seq and carries the page\'s isolation state', async () => {
        const db = buildSmall(2)
        const encoder = encoderOf(db)
        await encoder.plan(db, request())
        await encoder.plan(db, request())
        const [first, second] = meterOf().all()
        expect(second.seq).toBe((first.seq ?? 0) + 1)
        expect(first.crossOriginIsolated === null || typeof first.crossOriginIsolated === 'boolean').toBe(true)
        expect(first.retry).toBe(false)
    })
})

describe('the pre-plan scans and the liveCheck tally (CHORE-17 stage 0)', () => {
    const SPIN_MS = 4

    function spin(ms: number): void {
        const end = performance.now() + ms
        while (performance.now() < end) {
            // Busy wait: a span the meter must see.
        }
    }

    interface LoopRig {
        tracker: toSaveType
        state: { due: boolean, dirty: boolean }
        liveChecks: { calls: number }
        stop(): void
    }

    /** The save loop over a real memory backend with a hand-built port; `snapshotTaken` and `liveCheck` each take SPIN_MS. */
    async function startLoop(db: Database, idleNet: { intervalMs: number, moduleIntervalMs: number, backstopMs: number } | null): Promise<LoopRig> {
        const kit = await startStore2({ db, idleNet })
        const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
        const state = { due: false, dirty: false }
        const liveChecks = { calls: 0 }
        let stopped = false
        let tail: Promise<void> = Promise.resolve()
        const idle = () => new Promise<void>((resolve) => {
            if (!stopped) {
                setTimeout(resolve, 2)
            }
        })
        const port: Store2LoopPort = {
            tracker,
            reloadFlag: { state: false },
            getDatabase: () => db,
            mergeBack(live, snapshot) {
                live.modules ||= snapshot.modules
            },
            liveCheck: () => {
                liveChecks.calls += 1
                spin(SPIN_MS)
            },
            sweep: () => {},
            isDue: () => state.due,
            isDirty: () => state.dirty,
            hasDrafts: () => false,
            beginIteration() {
                state.due = false
            },
            endIteration: () => {},
            snapshotTaken() {
                spin(SPIN_MS)
                state.dirty = false
            },
            requestPass() {
                state.dirty = true
                state.due = true
            },
            unsavable: () => {},
            saved: () => {},
            broadcast: () => {},
            peerHeard: () => false,
            setStopped: () => {},
            reportFailure: () => 1,
            reportUncountedFailure: () => 1,
            async withWriteLock(work) {
                const before = tail
                let release: () => void = () => {}
                tail = new Promise<void>((resolve) => { release = resolve })
                await before
                try {
                    return await work()
                } finally {
                    release()
                }
            },
            wait: idle,
            sleep: () => idle(),
            sleepForever: () => new Promise<never>(() => {}),
            now: () => Date.now(),
            yieldNow: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
        }
        vi.spyOn(console, 'error').mockImplementation(() => {})
        runStore2SaveLoop(kit.context, port).catch(() => {})
        const rig: LoopRig = { tracker, state, liveChecks, stop: () => { stopped = true } }
        rigs.push(rig)
        return rig
    }

    const rigs: LoopRig[] = []

    // A stopped loop finishes its turn in flight and then waits forever; the pause lets it do so before the next test resets the meter.
    afterEach(async () => {
        for (const rig of rigs.splice(0)) {
            rig.stop()
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 50))
    })

    test('a marked pass records the snapshot and the marks scans and no residents scan', async () => {
        const db = buildSmall(3)
        const rig = await startLoop(db, null)
        rig.tracker.character.push(chaIdOf(db, 0))
        rig.state.dirty = true
        rig.state.due = true
        await until(() => meterOf().all().some(record => record.pre !== undefined), 'the marked pass record', 4000)
        const pre = meterOf().all().find(record => record.pre !== undefined)?.pre
        expect(pre?.snapshotMs).toBeGreaterThanOrEqual(SPIN_MS - 1)
        expect(typeof pre?.marksMs).toBe('number')
        expect(pre?.residentsMs).toBeNull()
    })

    test('a modules-only tick pass records no snapshot, no marks scan and no residents scan', async () => {
        const db = buildSmall(3)
        await startLoop(db, { intervalMs: 1, moduleIntervalMs: 1, backstopMs: 30_000 })
        await until(() => meterOf().all().some(record => record.kind === 'tick'), 'a tick pass record', 4000)
        const pre = meterOf().all().find(record => record.kind === 'tick')?.pre
        // Due modules as the only reason name no resident, so the tick scans none.
        expect(pre?.residentsMs).toBeNull()
        expect(pre?.snapshotMs).toBeNull()
        expect(pre?.marksMs).toBeNull()
    })

    test('every loop turn counts one liveCheck, and the last turn\'s span is the call\'s own', async () => {
        const db = buildSmall(2)
        const rig = await startLoop(db, null)
        await until(() => rig.liveChecks.calls >= 2, 'two loop turns', 4000)
        const tally = meterOf().liveCheck()
        expect(tally.n).toBe(rig.liveChecks.calls)
        expect(tally.lastMs).toBeGreaterThanOrEqual(SPIN_MS - 1)
        expect(tally.totalMs).toBeGreaterThanOrEqual(tally.n * (SPIN_MS - 1))
    })

    test('a scan noted outside an attempt, or with the switch off, leaves no pre and no tally', () => {
        vi.stubGlobal('localStorage', { getItem: () => null })
        beginSavePre()
        noteSavePre('marksMs', 5)
        noteLiveCheck(5)
        const started = startSavePass()
        expect(started).toBeNull()
        finishSavePass(1, { whole: false }, false, 0)
        expect(meterOf().all().every(record => record.pre === undefined)).toBe(true)
        expect(meterOf().liveCheck()).toEqual({ n: 0, totalMs: 0, lastMs: 0 })
    })

    test('scans of an attempt that never reached the encoder do not leak into the next attempt\'s record', () => {
        const target = {}
        beginSavePre()
        noteSavePre('marksMs', 9)
        beginSavePre()
        noteSavePre('snapshotMs', 2)
        const started = startSavePass(target)
        finishSavePass(started, { whole: false }, false, 0)
        expect(meterOf().last()?.pre).toEqual({ snapshotMs: 2, marksMs: null, residentsMs: null })
    })
})

describe('the split of a narrowed pass', () => {
    /** One pass the way a committed attempt runs it: plan, build under the attempt's mint, acknowledge. */
    async function commit(encoder: SaveEncoder, db: Database, extra: Partial<SavePassRequest>, attempt: number): Promise<void> {
        const plan = await encoder.plan(db, request(extra))
        const { mint } = createKeyMint(seededEnv(900 + attempt), null)
        await plan.commitRequest().build({ mint, seq: 2, now: NOW })
        plan.acknowledge()
    }

    test('T2: a narrowed pass names its carried and read chats and frames only the changed chat\'s chunks', async () => {
        const rng = mulberry32(31)
        const pool = prosePool(rng, 20, 100, 300)
        const chats = Array.from({ length: 4 }, (_, index) => chat(rng, index, Array.from({ length: 5 }, (_, at) => message(rng, pool, at, 200))))
        const db = profileWithChats(chats)
        const lists = createListDerivation()
        const encoder = createSaveEncoder({ previous: previousFrom(encodeWith(db, { lists })), lists, env: seededEnv(77), now: () => NOW })
        const chaId = chaIdOf(db)
        const live = (db.characters as unknown as { chats: Obj[] }[])[0].chats
        const named = new Set([chaId])
        const keyOf = (one: object): object => one
        await commit(encoder, db, { marked: named, chatKeyOf: keyOf }, 1)
        ;(live[2].message as Obj[])[1].data = 'an edited reply'
        meterOf().reset()
        await commit(encoder, db, { marked: named, chatKeyOf: keyOf }, 2)
        const whole = meterOf().last()?.split
        expect(whole?.narrowed).toBe(false)
        ;(live[1].message as Obj[])[1].data = 'another edit'
        meterOf().reset()
        const changed = live[1]
        await commit(encoder, db, { marked: named, chatKeyOf: keyOf, narrow: new Map([[chaId, { mustRead: (one: object) => one === changed }]]) }, 3)
        const narrowed = meterOf().last()?.split
        expect(narrowed?.narrowed).toBe(true)
        // Chat 2 was framed by the pass before, under that pass's own refs, so it is read once more with the edited chat.
        expect((narrowed?.carried ?? 0) + (narrowed?.read ?? 0)).toBe(4)
        expect(narrowed?.carried).toBeGreaterThanOrEqual(2)
        expect(narrowed?.chunkMemo.chunks).toBeLessThan(whole?.chunkMemo.chunks ?? 0)
    })
})