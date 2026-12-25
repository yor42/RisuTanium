/**
 * Machinery of the live-server test of the store2 protocol: store2 clients over
 * the real Node server process, a workload of committers, a restorer and a
 * collection loop, an observer that judges I1 from outside every client, and the
 * unpacking of the captured server and wire client files of published releases.
 * Import it only from a test that runs in the Vitest `node` environment.
 *
 * The observer is a second client with its own store and no injected faults. It
 * reads the commit key, walks the trees it names, lists `store2/`, and reads the
 * commit key again: only a snapshot whose two commit-key reads carry the same
 * revision is evidence, because while the commit key stands every unit it names
 * must exist (a commit that lands during the walk may legitimately let collection
 * remove a unit the older key named). Units are immutable, so the walk of a
 * manifest is cached once complete and later snapshots cost one listing.
 */
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { STORE2_PREFIX } from 'src/ts/storage/store/keyRules'
import { createNodeHttpStore } from 'src/ts/storage/store/nodeHttpStore'
import { createNodeBackend, Store2BackendError, type Store2Backend } from 'src/ts/storage/store2/backend'
import { ADMISSION_INTERVAL_MS, createCommitter, type Committer } from 'src/ts/storage/store2/commit'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import {
    defaultKeyEnv, encodeUnit, keyOfTail, newUnitKey, readUnit, refsOf, UNIT_TYPE,
    type CommitKey, type KeyEnv, type UnitType,
} from 'src/ts/storage/store2/format'
import { COMMIT_KEY } from 'src/ts/storage/store2/format/keys'
import { gcPass, type GcDeps, type GcResult } from 'src/ts/storage/store2/gc/pass'
import { buildNodeGcAge } from 'src/ts/storage/store2/gc/unitAge'
import { freshOwnerId } from 'src/ts/storage/store2/owner'
import { createReplyDropper, hexOfKey, type NodeServerFixture, type ReplyDropper } from './nodeServerFixture'
import { seedStore, treeRequest } from './store2/commitFixtures'
import { TEST_DESCENT } from './store2/descentTable'

// ---- small utilities ----

/** A seeded stream of numbers in [0, 1). */
export function seededRng(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6D2B79F5) >>> 0
        let t = state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Counts keyed by a label; a report is the sorted record. */
export class Tally {
    private readonly counts = new Map<string, number>()

    add(key: string, amount = 1): void {
        this.counts.set(key, (this.counts.get(key) ?? 0) + amount)
    }

    get(key: string): number {
        return this.counts.get(key) ?? 0
    }

    record(): Record<string, number> {
        return Object.fromEntries([...this.counts.entries()].sort(([a], [b]) => a.localeCompare(b)))
    }
}

/**
 * A key environment whose clock moves one admission interval at every reading, so every
 * commit is admitted to `retained`, retention overflows and collection has garbage.
 */
export function steppedEnv(): KeyEnv {
    let readings = 0
    const base = Date.now()
    return { ...defaultKeyEnv, now: () => base + readings++ * ADMISSION_INTERVAL_MS }
}

function pick<T>(rng: () => number, weighted: readonly (readonly [T, number])[]): T {
    const total = weighted.reduce((sum, [, weight]) => sum + weight, 0)
    let at = rng() * total
    for (const [value, weight] of weighted) {
        at -= weight
        if (at < 0) {
            return value
        }
    }
    return weighted[weighted.length - 1][0]
}

function outcomeOf(result: { status: string }): string {
    return 'reason' in result && typeof result.reason === 'string' ? `${result.status}:${result.reason}` : result.status
}

// ---- clients ----

export interface LiveClient {
    name: string
    owner: string
    store: ByteStore
    backend: Store2Backend
    committer: Committer
    dropper: ReplyDropper | null
}

/** The kind a reply-drop rule counts: a commit-key write apart from a unit write, every other route by its name. */
export function guardedKindOf(url: string, init: RequestInit | undefined): string {
    const route = new URL(url).pathname.replace(/^\/api\//, '')
    if (route === 'write-checked') {
        return new Headers(init?.headers).get('file-path') === hexOfKey(COMMIT_KEY) ? 'commit-write' : 'unit-write'
    }
    return route
}

export function openLiveClient(
    fixture: NodeServerFixture,
    name: string,
    env: KeyEnv,
    drops?: Readonly<Record<string, (nth: number) => boolean>>,
): LiveClient {
    const dropper = drops === undefined ? null : createReplyDropper({ kindOf: guardedKindOf, drops })
    const store = createNodeHttpStore({
        baseUrl: fixture.baseUrl,
        authHeader: () => fixture.authHeader(),
        fetch: dropper === null ? undefined : dropper.fetch,
    })
    const backend = createNodeBackend(store)
    const owner = freshOwnerId(env)
    return { name, owner, store, backend, committer: createCommitter(backend, { owner, env }), dropper }
}

// ---- the observer ----

/** Marks the batches of a multi-key retire that are in flight, so the observer can tell which walks overlapped one. */
export class RetireWindow {
    active = 0
    started = 0
}

export interface ObserverViolation {
    label: string
    kind: 'missing' | 'damaged' | 'commit-unparsable' | 'commit-removed'
    revision: number | null
    detail: string[]
}

export interface LiveSnapshot {
    /** When the second read of the commit key confirmed the state: the commit key named `wanted` at that moment. */
    observedAt: number
    revision: number
    commit: CommitKey
    /** Every key of the trees the commit key names. */
    wanted: Set<string>
    listing: Set<string>
    missing: string[]
    damaged: string[]
}

export type SnapshotOutcome =
    | { status: 'stable', snapshot: LiveSnapshot }
    | { status: 'absent' }
    | { status: 'unparsable', detail: string, revision: number }
    | { status: 'moved' }

export interface Observer {
    /** Judges I1 once, retrying a snapshot that a commit moved. Never throws for an unreachable server. */
    check(label: string): Promise<void>
    /** One snapshot, for the end state; throws `Error` when the server cannot be read. */
    snapshot(): Promise<SnapshotOutcome>
    readonly violations: readonly ObserverViolation[]
    /** The time, in milliseconds since the epoch, of each check that could not read the server. */
    readonly unavailableAt: readonly number[]
}

/**
 * What an aged run keeps to judge the age rule from outside every client: when each unit was first seen in a listing, when
 * a stable observed commit-key state first and last named it, and when each retire of it was sent. An observed naming is a
 * lower bound of the real ones, so the judgement can miss a violation but never invent one.
 */
export class RetireLedger {
    private readonly firstListed = new Map<string, number>()
    private readonly firstNamed = new Map<string, number>()
    private readonly lastNamed = new Map<string, number>()
    private readonly retiredAt = new Map<string, number>()

    listed(keys: Iterable<string>, at: number): void {
        for (const key of keys) {
            if (!this.firstListed.has(key)) {
                this.firstListed.set(key, at)
            }
        }
    }

    named(keys: Iterable<string>, at: number): void {
        for (const key of keys) {
            if (!this.firstNamed.has(key)) {
                this.firstNamed.set(key, at)
            }
            this.lastNamed.set(key, at)
        }
    }

    retired(keys: readonly string[], sentAt: number): void {
        for (const key of keys) {
            if (!this.retiredAt.has(key)) {
                this.retiredAt.set(key, sentAt)
            }
        }
    }

    /**
     * A retired unit is a violation when a stable observed state named it less than `minAgeMs` before its retire was sent,
     * unless its flight from the first listing to the first naming was longer than `minAgeMs` (the accepted flight limit:
     * counted as exempt, not judged).
     */
    judge(minAgeMs: number): AgedWindowReport {
        const violations: string[] = []
        let exempt = 0
        for (const [key, sentAt] of this.retiredAt) {
            const last = this.lastNamed.get(key)
            if (last === undefined) {
                continue
            }
            const flight = (this.firstNamed.get(key) ?? last) - (this.firstListed.get(key) ?? last)
            if (flight > minAgeMs) {
                exempt++
                continue
            }
            if (sentAt - last < minAgeMs) {
                violations.push(`${key}: named ${sentAt - last} ms before its retire`)
            }
        }
        return { retired: this.retiredAt.size, exempt, violations }
    }
}

export interface AgedWindowReport {
    /** Units whose retire was sent and applied. */
    retired: number
    /** Retired units that were named, whose flight exceeded the minimum age: not judged, counted. */
    exempt: number
    violations: string[]
}

class Unavailable extends Error {}

const SNAPSHOT_ATTEMPTS = 5

function manifestsNamed(key: CommitKey): string[] {
    return [
        ...(key.current === null ? [] : [key.current.key]),
        ...key.retained.map((entry) => entry.key),
        ...key.pins.map((pin) => pin.key),
    ]
}

export function createObserver(store: ByteStore, window: RetireWindow, tally: Tally, ledger?: RetireLedger): Observer {
    const violations: ObserverViolation[] = []
    const unavailableAt: number[] = []
    const trees = new Map<string, string[]>()
    let sawCommit = false

    const read = async (key: string) => {
        try {
            return await store.read(key)
        } catch (error) {
            throw new Unavailable(error instanceof Error ? error.message : String(error))
        }
    }

    async function treeOf(manifestKey: string): Promise<{ keys: string[], missing: string[], damaged: string[] }> {
        const cached = trees.get(manifestKey)
        if (cached !== undefined) {
            return { keys: cached, missing: [], damaged: [] }
        }
        const keys = [manifestKey]
        const missing: string[] = []
        const damaged: string[] = []
        const manifestBytes = (await read(manifestKey)).bytes
        if (manifestBytes === null) {
            return { keys, missing: [manifestKey], damaged }
        }
        const manifest = readUnit(manifestBytes, UNIT_TYPE.manifest)
        if (manifest.status !== 'ok' && manifest.status !== 'stale') {
            return { keys, missing, damaged: [manifestKey] }
        }
        const children: { key: string, type: UnitType | undefined }[] = []
        for (const target of refsOf(UNIT_TYPE.manifest, manifest.value.body)) {
            const key = keyOfTail(target.tail)
            keys.push(key)
            children.push({ key, type: TEST_DESCENT[target.path] })
        }
        await Promise.all(children.map(async (child) => {
            if (child.type === undefined) {
                return
            }
            const bytes = (await read(child.key)).bytes
            if (bytes === null) {
                missing.push(child.key)
                return
            }
            const unit = readUnit(bytes, child.type)
            if (unit.status !== 'ok' && unit.status !== 'stale') {
                damaged.push(child.key)
                return
            }
            for (const leaf of refsOf(child.type, unit.value.body)) {
                keys.push(keyOfTail(leaf.tail))
            }
        }))
        if (missing.length === 0 && damaged.length === 0) {
            trees.set(manifestKey, keys)
        }
        return { keys, missing, damaged }
    }

    async function snapshot(): Promise<SnapshotOutcome> {
        const first = await read(COMMIT_KEY)
        if (first.version === null) {
            throw new Unavailable('The store reported no revision for the commit key.')
        }
        const parsed = classifyCommitRead(first)
        if (parsed.status === 'absent') {
            return { status: 'absent' }
        }
        if (parsed.status !== 'parsed') {
            return { status: 'unparsable', detail: parsed.reason, revision: first.version }
        }
        const wanted = new Set<string>()
        const missing = new Set<string>()
        const damaged = new Set<string>()
        for (const manifestKey of manifestsNamed(parsed.value)) {
            const tree = await treeOf(manifestKey)
            tree.keys.forEach((key) => wanted.add(key))
            tree.missing.forEach((key) => missing.add(key))
            tree.damaged.forEach((key) => damaged.add(key))
        }
        let listing: Set<string>
        try {
            listing = new Set(await store.list(STORE2_PREFIX))
        } catch (error) {
            throw new Unavailable(error instanceof Error ? error.message : String(error))
        }
        for (const key of wanted) {
            if (!listing.has(key)) {
                missing.add(key)
            }
        }
        const second = await read(COMMIT_KEY)
        const observedAt = Date.now()
        if (second.version !== first.version) {
            return { status: 'moved' }
        }
        return {
            status: 'stable',
            snapshot: { observedAt, revision: first.version, commit: parsed.value, wanted, listing, missing: [...missing].sort(), damaged: [...damaged].sort() },
        }
    }

    function record(label: string, outcome: Exclude<SnapshotOutcome, { status: 'moved' }>): void {
        switch (outcome.status) {
            case 'absent':
                if (sawCommit) {
                    violations.push({ label, kind: 'commit-removed', revision: null, detail: ['The commit key was present before and is absent now.'] })
                } else {
                    tally.add('observer:no-commit-yet')
                }
                return
            case 'unparsable':
                violations.push({ label, kind: 'commit-unparsable', revision: outcome.revision, detail: [outcome.detail] })
                return
            case 'stable': {
                sawCommit = true
                const { snapshot: found } = outcome
                ledger?.listed(found.listing, found.observedAt)
                ledger?.named(found.wanted, found.observedAt)
                if (found.missing.length > 0) {
                    violations.push({ label, kind: 'missing', revision: found.revision, detail: found.missing })
                } else if (found.damaged.length > 0) {
                    violations.push({ label, kind: 'damaged', revision: found.revision, detail: found.damaged })
                } else {
                    tally.add('observer:ok')
                }
            }
        }
    }

    return {
        violations,
        unavailableAt,
        snapshot,
        async check(label) {
            const startedBefore = window.started
            const activeBefore = window.active
            try {
                for (let attempt = 0; attempt < SNAPSHOT_ATTEMPTS; attempt++) {
                    const outcome = await snapshot()
                    if (outcome.status === 'moved') {
                        tally.add('observer:moved')
                        continue
                    }
                    record(label, outcome)
                    return
                }
                tally.add('observer:inconclusive')
            } catch (error) {
                if (!(error instanceof Unavailable)) {
                    throw error
                }
                unavailableAt.push(Date.now())
                tally.add('observer:unavailable')
            } finally {
                if (activeBefore > 0 || window.active > 0 || window.started !== startedBefore) {
                    tally.add('observer:walks-during-retire')
                }
            }
        },
    }
}

/** Concurrent listings that watch one retire batch. */
const RETIRE_SAMPLERS = 3

/**
 * Wraps a backend so that every multi-key `removeBatch` is a window the observer can see, and samples
 * the batch while it is in flight with listings of `store2/` through `probe`: the server removes a batch
 * file by file, so a listing that holds some of the batch's keys and not all of them is a partly applied
 * retire seen by a reader.
 */
export function instrumentRetires(backend: Store2Backend, window: RetireWindow, probe: ByteStore, tally: Tally): Store2Backend {
    return {
        ...backend,
        async removeBatch(keys, expectedCommit, expectedFence) {
            if (keys.length < 2) {
                return backend.removeBatch(keys, expectedCommit, expectedFence)
            }
            window.started++
            window.active++
            tally.add('retire:batches')
            let stop = false
            let partial = false
            const sampler = async (): Promise<void> => {
                try {
                    while (!stop && !partial) {
                        // One listing is one reader's view of the directory: some of the batch gone and some still there is a partly applied retire.
                        const listing = new Set(await probe.list(STORE2_PREFIX))
                        const left = keys.filter((key) => listing.has(key)).length
                        partial = left > 0 && left < keys.length
                    }
                } catch {
                    // A probe that cannot reach the server shows nothing.
                }
            }
            const samplers = Promise.all(Array.from({ length: RETIRE_SAMPLERS }, sampler))
            try {
                return await backend.removeBatch(keys, expectedCommit, expectedFence)
            } finally {
                stop = true
                window.active--
                await samplers
                tally.add(partial ? 'retire:partial-seen' : 'retire:no-partial-seen')
            }
        },
    }
}

// ---- the workload ----

export interface LiveOptions {
    seconds: number
    seed: number
    /** 2 to 4 committer clients. */
    committers: number
    /** The fraction of the run after which the server restarts once. */
    restartAt: number
    /** Diagnostic: each live removal is preceded by a starver commit, which makes the collector's token stale, so most removals lose to a conflict while the writers run. A starver commit whose read throws is swallowed, leaving that removal unpreceded. */
    starveCollector?: boolean
    /**
     * The collector runs the aged pass with this minimum age between sightings (injected, never reachable from a page) and
     * the real clocks. The retire phase, which relies on a single-phase pass, is skipped, and the quiet fallback waits by
     * time instead of by passes, because an aged pass needs three sightings a minimum age apart.
     */
    aged?: { minAgeMs: number }
}

export interface EndState {
    commit: { staging: boolean, pins: number, retained: number, current: string | null }
    lastGc: GcResult | null
    /** The keys of every tree the commit key names. */
    wanted: string[]
    /** What the backend lists under `store2/`. */
    listing: string[]
    /** Every key the server's save directory holds, from its file names. */
    serverKeys: string[]
    missing: string[]
    damaged: string[]
    snapshot: SnapshotOutcome['status']
}

export interface LiveReport {
    options: LiveOptions
    elapsedMs: number
    /** How many extensions the main run needed before the collector had applied a batch, and their total length. */
    extensions: number
    extendedMs: number
    /** The shared tally: the main run and every observer check; collection and retire counts of the retire phase are in phaseCounts. */
    counts: Record<string, number>
    /** What the main run counted: live counts with the writers active, and the `-quiet` counts of passes applied after the writers paused, taken before the retire phase began. */
    mainCounts: Record<string, number>
    /** What the writer-free retire phase counted for its own collection passes and retires. */
    phaseCounts: Record<string, number>
    /** The span of the one server restart: from just before the call until the server answered again. */
    restartWindow: { from: number, to: number } | null
    /** The time of each observer check that could not read the server. */
    unavailableAt: number[]
    requestsSeen: Record<string, number>
    repliesDropped: Record<string, number>
    violations: ObserverViolation[]
    /** Errors that no outcome category covers: something other than a backend error escaped an operation. */
    unexpected: string[]
    partialRetireRounds: number
    endState: EndState
    /** The judgement of an aged run's retires against the observed namings; `null` for a single-phase run. */
    agedWindow: AgedWindowReport | null
}

/** The main run is extended by at most this many times its length when the collector has applied no batch yet. */
const MAX_EXTENSION_FACTOR = 3
const EXTENSION_SLICE_MS = 5000
/**
 * When the collector has still applied no batch after the extensions, the writers pause and the collector alone runs for at most
 * this many passes. Without writers only a dropped reply (one removal in four) stops a batch, and a pass retries once on a commit conflict, so a
 * collector that works applies one within a few passes; the bound is passes, not time, so a slow machine does not exhaust it.
 */
const QUIET_GC_MAX_PASSES = 30
/** One writer-free round of an aged run lasts at most this many minimum ages. */
const AGED_QUIET_AGES = 12
/**
 * An aged run's writer-free phase plants this many fresh orphan units at the start of each round, and runs up to this many rounds.
 * The third sighting needs candidates that no writer names for three minimum ages, and a retire whose reply is dropped removes
 * the batch it carried without counting as applied, so a round whose natural candidates were all spent that way is repeated with
 * a fresh stock. The assertion on the retires is unchanged: it still needs one retire sent and answered.
 */
const AGED_QUIET_ROUNDS = 3
const AGED_PLANTED_ORPHANS = 30
/**
 * The writer-free phase of an aged run ends only after the collector has completed this many passes in it, and no later than
 * this many times its wall-clock budget. The minimum age is measured in the server's clock, but the three sightings need three
 * completed passes, and a loaded runner stretches each pass: a budget counted only in time could end before the third pass.
 */
const AGED_QUIET_MIN_PASSES = 8
const AGED_QUIET_HARD_FACTOR = 3

/** Whether an aged run's writer-free round has run out: its time is spent and enough passes completed, or the hard ceiling passed. */
export function agedQuietExhausted(now: number, quietUntil: number, quietPasses: number, hardUntil: number): boolean {
    return now >= hardUntil || (now >= quietUntil && quietPasses >= AGED_QUIET_MIN_PASSES)
}
const PARTIAL_RETIRE_TARGET = 3
const PARTIAL_RETIRE_MAX_ROUNDS = 60
/** How long after the server answers again a check that began during the restart may still report an unreachable server. */
export const RESTART_MARGIN_MS = 3000

/** Each round clears a marker or removes a pin; the run leaves a few dozen pins at most. */
const CLEANUP_ROUNDS = 200
const FINAL_GC_PASSES = 6

function describeThrown(error: unknown): string {
    return error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : String(error)
}

/** `suffix` '-quiet' counts what the collector applied after the writers paused apart from what it applied under them. */
function tallyGc(tally: Tally, result: GcResult, suffix = ''): void {
    if (result.status === 'refused') {
        tally.add(`gc:refused${suffix}:${result.reason}`)
        return
    }
    tally.add(result.stopped === undefined ? 'gc:done' : `gc:done:${result.stopped}`)
    tally.add(`gc:keys-deleted${suffix}`, result.deleted)
    tally.add(`gc:batches-applied${suffix}`, result.batches)
}

function gcDepsOf(client: LiveClient, backend: Store2Backend, aged?: { minAgeMs: number }): GcDeps {
    const guarded = client.store.guarded
    if (guarded === undefined) {
        throw new Error('The Node store offers no guarded operations.')
    }
    const deps: GcDeps = { backend, kind: 'node', idleReason: () => null, probe: () => guarded.probe() }
    if (aged !== undefined) {
        const age = buildNodeGcAge(client.store)
        if (age === null) {
            throw new Error('The Node store offers no server clock.')
        }
        deps.age = { ...age, minAgeMs: aged.minAgeMs }
    }
    return deps
}

async function serverKeysOf(fixture: NodeServerFixture): Promise<string[]> {
    const keys: string[] = []
    for (const name of await readdir(fixture.saveDir)) {
        if (/^(?:[0-9a-f]{2})+$/i.test(name)) {
            keys.push(Buffer.from(name, 'hex').toString('utf8'))
        }
    }
    return keys.sort()
}

/**
 * Runs the committers, the restorer and the collection loop against `fixture` for `options.seconds`,
 * restarts the server once, then drives a short phase of multi-key retires under observation, cleans the
 * store to its quiet state and reports. The observer judges I1 after every operation of every worker.
 */
export async function runLiveWorkload(fixture: NodeServerFixture, options: LiveOptions): Promise<LiveReport> {
    const startedAt = Date.now()
    const env = steppedEnv()
    const tally = new Tally()
    const unexpected: string[] = []
    const window = new RetireWindow()
    const ledger = options.aged === undefined ? null : new RetireLedger()
    const observerStore = createNodeHttpStore({ baseUrl: fixture.baseUrl, authHeader: () => fixture.authHeader() })
    const observer = createObserver(observerStore, window, tally, ledger ?? undefined)

    const seeder = openLiveClient(fixture, 'seed', env)
    await seedStore(seeder.backend, env)
    await observer.check('seed')

    const committers = Array.from({ length: options.committers }, (_, index) => openLiveClient(fixture, `committer-${index}`, env, {
        'unit-write': (nth) => nth % (23 + 4 * index) === 0,
        'commit-write': (nth) => nth % (7 + 2 * index) === 0,
    }))
    const restorer = openLiveClient(fixture, 'restorer', env, { 'commit-write': (nth) => nth % 5 === 0 })
    const collector = openLiveClient(fixture, 'collector', env, { 'remove-checked': (nth) => nth % 4 === 0 })
    const windowedCollector = instrumentRetires(collector.backend, window, observerStore, tally)
    const instrumentedCollector: Store2Backend = ledger === null ? windowedCollector : {
        ...windowedCollector,
        async removeBatch(keys, expectedCommit, expectedFence) {
            const sentAt = Date.now()
            const applied = await windowedCollector.removeBatch(keys, expectedCommit, expectedFence)
            ledger.retired(keys, sentAt)
            return applied
        },
    }
    const starver = options.starveCollector === true ? openLiveClient(fixture, 'starver', env) : null
    const clients = starver === null ? [...committers, restorer, collector] : [...committers, restorer, collector, starver]

    let running = true
    // While the writers are paused the collector runs alone: `writersBusy` counts the writer turns still in flight, and `quiet`
    // is set once none is, so a batch tallied under it was applied after the writers paused.
    let writersPaused = false
    let writersBusy = 0
    let quiet = false
    let quietPasses = 0

    const collectorBackend: Store2Backend = starver === null ? instrumentedCollector : {
        ...instrumentedCollector,
        async removeBatch(keys, expectedCommit, expectedFence) {
            if (!writersPaused) {
                await guarded('starve', async () => {
                    const read = await starver.committer.readCommit()
                    tally.add(`starve:${outcomeOf(await starver.committer.commit(read, treeRequest(1, { tag: 'starve' })))}`)
                })
            }
            return instrumentedCollector.removeBatch(keys, expectedCommit, expectedFence)
        },
    }

    /** One turn of a committer or the restorer; a paused writer idles instead, and the pause waits for the turns in flight. */
    async function writerTurn(turn: () => Promise<void>): Promise<void> {
        if (writersPaused) {
            await pause(20)
            return
        }
        writersBusy++
        try {
            await turn()
        } finally {
            writersBusy--
        }
    }

    async function guarded(label: string, run: () => Promise<void>): Promise<void> {
        try {
            await run()
        } catch (error) {
            if (error instanceof Store2BackendError) {
                tally.add(`${label}:threw:${error.name}`)
            } else {
                unexpected.push(`${label}: ${describeThrown(error)}`)
            }
        }
    }

    async function committerOperation(client: LiveClient, op: string, rng: () => number, tag: string): Promise<void> {
        const read = await client.committer.readCommit()
        const classified = classifyCommitRead(read)
        if (classified.status !== 'parsed') {
            tally.add(`${op}:base-${classified.status}`)
            return
        }
        const value = classified.value
        if (value.staging !== null && value.staging.owner === client.owner) {
            // The page's own marker is cleared the way the start-up clear does.
            const cleared = await client.committer.clearMarker(read)
            tally.add(`clear-own-marker:${cleared.cleared === null ? cleared.decision.decision : outcomeOf(cleared.cleared)}`)
            return
        }
        switch (op) {
            case 'commit':
                tally.add(`commit:${outcomeOf(await client.committer.commit(read, treeRequest(Math.floor(rng() * 9), { tag })))}`)
                return
            case 'bulk':
                tally.add(`bulk:${outcomeOf(await client.committer.commit(read, treeRequest(50, { tag })))}`)
                return
            case 'pin': {
                const named = [...(value.current === null ? [] : [value.current.key]), ...value.retained.map((entry) => entry.key)]
                const candidates = named.filter((key) => !value.pins.some((pin) => pin.key === key))
                if (candidates.length === 0) {
                    tally.add('pin:no-candidate')
                    return
                }
                tally.add(`pin:${outcomeOf(await client.committer.pin(read, candidates[Math.floor(rng() * candidates.length)], 'live-test'))}`)
                return
            }
            default:
                if (value.pins.length === 0) {
                    tally.add('unpin:no-pin')
                    return
                }
                tally.add(`unpin:${outcomeOf(await client.committer.unpin(read, value.pins[Math.floor(rng() * value.pins.length)].key))}`)
        }
    }

    async function committerLoop(client: LiveClient, index: number): Promise<void> {
        const rng = seededRng(options.seed * 1000 + index)
        for (let n = 1; running; n++) {
            await writerTurn(async () => {
                const op = pick(rng, [['commit', 10], ['bulk', 1], ['pin', 2], ['unpin', 2]] as const)
                await guarded(`${client.name}:${op}`, () => committerOperation(client, op, rng, `${client.name}-${n}`))
                await observer.check(`${client.name}#${n}:${op}`)
                await pause(rng() * 15)
            })
        }
    }

    async function restorerLoop(): Promise<void> {
        const rng = seededRng(options.seed * 1000 + 100)
        for (let n = 1; running; n++) {
            await writerTurn(async () => {
                await guarded('restore', async () => {
                    const read = await restorer.committer.readCommit()
                    const classified = classifyCommitRead(read)
                    if (classified.status !== 'parsed' || classified.value.retained.length === 0) {
                        tally.add('restore:nothing-retained')
                        return
                    }
                    const retained = classified.value.retained
                    tally.add(`restore:${outcomeOf(await restorer.committer.restore(read, retained[Math.floor(rng() * retained.length)].key))}`)
                })
                await observer.check(`restorer#${n}`)
                await pause(20 + rng() * 60)
            })
        }
    }

    async function collectorLoop(): Promise<void> {
        const rng = seededRng(options.seed * 1000 + 200)
        for (let n = 1; running; n++) {
            const startedQuiet = quiet
            await guarded('gc', async () => {
                const result = await gcPass(gcDepsOf(collector, collectorBackend, options.aged))
                tallyGc(tally, result, quiet ? '-quiet' : '')
                if (options.aged !== undefined && result.status === 'done') {
                    // What each aged pass did with the record, so a run that retired nothing shows why in its report.
                    tally.add(`age-pass${quiet ? '-quiet' : ''}:${result.age?.phase ?? 'none'}:${result.age?.record ?? 'none'}:${result.stopped ?? 'ok'}`)
                }
            })
            if (startedQuiet) {
                quietPasses++
            }
            await observer.check(`collector#${n}`)
            await pause(10 + rng() * 40)
        }
    }

    let restartWindow: { from: number, to: number } | null = null

    async function restartOnce(): Promise<void> {
        await pause(options.seconds * 1000 * options.restartAt)
        const from = Date.now()
        await fixture.restart()
        restartWindow = { from, to: Date.now() }
        tally.add('server:restart')
    }

    const loops = [
        ...committers.map((client, index) => committerLoop(client, index)),
        restorerLoop(),
        collectorLoop(),
    ]
    const restart = restartOnce()
    await pause(options.seconds * 1000)
    // The collector must have applied a batch while the writers were active. When it has not, the writers and the collector keep
    // running in short extensions, up to MAX_EXTENSION_FACTOR times the run length, and the writer-free phase follows. A batch
    // applied in that phase satisfies the assertion; a run that applies none is reported with its counts and fails on them.
    const extensionBudgetMs = options.seconds * 1000 * MAX_EXTENSION_FACTOR
    let extendedMs = 0
    let extensions = 0
    while (tally.get('gc:batches-applied') === 0 && extendedMs < extensionBudgetMs) {
        const slice = Math.min(EXTENSION_SLICE_MS, extensionBudgetMs - extendedMs)
        await pause(slice)
        extendedMs += slice
        extensions++
    }
    // The extensions cannot help a collector that the writers' commits starve: every removal it tries conflicts. With no live batch
    // the writers pause, the observer and the collector keep running, and the collector gets a bounded number of passes. What it
    // applies then is counted apart ('-quiet'), so a run that collected nothing under the writers stays visible in the report.
    if (tally.get('gc:batches-applied') === 0) {
        writersPaused = true
        while (writersBusy > 0) {
            await pause(20)
        }
        quiet = true
        // A paused committer can leave a staging marker behind (for example after a dropped commit-write reply).
        // With writers paused nobody else would clear it, so every quiet GC pass would be refused with `staging`.
        // `quiet` is set first so any pass that runs as soon as the marker clears is tallied under `-quiet`.
        for (let attempt = 0; attempt < 5; attempt++) {
            const read = await seeder.committer.readCommit()
            const classified = classifyCommitRead(read)
            if (classified.status !== 'parsed' || classified.value.staging === null) {
                break
            }
            const owning = clients.find((client) => client.owner === classified.value.staging?.owner) ?? seeder
            await guarded('quiet-clear-marker', async () => {
                const cleared = await owning.committer.clearMarker(read)
                tally.add(`quiet-clear-marker:${cleared.cleared === null ? cleared.decision.decision : outcomeOf(cleared.cleared)}`)
            })
            await observer.check('quiet-clear-marker')
        }
        quietPasses = 0
        // An aged collector needs three sightings a minimum age apart, so its writer-free phase is bounded by time.
        const quietRounds = options.aged === undefined ? 1 : AGED_QUIET_ROUNDS
        for (let quietRound = 0; quietRound < quietRounds && tally.get('gc:batches-applied-quiet') === 0; quietRound++) {
            if (options.aged !== undefined) {
                for (let i = 0; i < AGED_PLANTED_ORPHANS; i++) {
                    await seeder.backend.putUnit(newUnitKey(env), encodeUnit(UNIT_TYPE.preset, { v: 1, tag: 'aged-orphan', quietRound, i }))
                }
                tally.add('gc:quiet-rounds')
                quietPasses = 0
            }
            const quietUntil = Date.now() + (options.aged === undefined ? 0 : AGED_QUIET_AGES * options.aged.minAgeMs)
            const hardUntil = Date.now() + (options.aged === undefined ? 0 : AGED_QUIET_HARD_FACTOR * AGED_QUIET_AGES * options.aged.minAgeMs)
            const quietExhausted = (): boolean => options.aged === undefined ? quietPasses >= QUIET_GC_MAX_PASSES : agedQuietExhausted(Date.now(), quietUntil, quietPasses, hardUntil)
            while (tally.get('gc:batches-applied-quiet') === 0 && !quietExhausted()) {
                await pause(20)
            }
        }
        tally.add('gc:quiet-passes', quietPasses)
        if (tally.get('gc:batches-applied-quiet') === 0) {
            tally.add('gc:quiet-exhausted')
        }
    }
    running = false
    await Promise.all([...loops, restart])
    const mainCounts = tally.record()

    // Multi-key retires under observation: plant a batch of orphans, collect it with the observer walking.
    const phase = openLiveClient(fixture, 'retire-phase', env)
    const phaseTally = new Tally()
    const phaseBackend = instrumentRetires(phase.backend, window, observerStore, phaseTally)
    let rounds = 0
    while (options.aged === undefined && rounds < PARTIAL_RETIRE_MAX_ROUNDS && (mainCounts['retire:partial-seen'] ?? 0) + phaseTally.get('retire:partial-seen') < PARTIAL_RETIRE_TARGET) {
        rounds++
        for (let i = 0; i < 25; i++) {
            await phase.backend.putUnit(newUnitKey(env), encodeUnit(UNIT_TYPE.preset, { v: 1, tag: 'orphan', rounds, i }))
        }
        let collecting = true
        const walker = (async () => {
            while (collecting) {
                await observer.check(`retire-phase#${rounds}`)
            }
        })()
        try {
            tallyGc(phaseTally, await gcPass(gcDepsOf(phase, phaseBackend)))
        } finally {
            collecting = false
            await walker
        }
    }

    // The quiet state: no marker, no pin, nothing collectable.
    const cleaner = phase
    for (let round = 0; round < CLEANUP_ROUNDS; round++) {
        const read = await cleaner.committer.readCommit()
        const classified = classifyCommitRead(read)
        if (classified.status !== 'parsed') {
            break
        }
        const value = classified.value
        if (value.staging !== null) {
            const owning = clients.find((client) => client.owner === value.staging?.owner) ?? cleaner
            await owning.committer.clearMarker(read)
            continue
        }
        if (value.pins.length > 0) {
            await cleaner.committer.unpin(read, value.pins[0].key)
            continue
        }
        break
    }
    let lastGc: GcResult | null = null
    for (let pass = 0; pass < FINAL_GC_PASSES; pass++) {
        lastGc = await gcPass(gcDepsOf(phase, phase.backend, options.aged))
        if (lastGc.status === 'done' && lastGc.deleted === 0 && lastGc.stopped === undefined) {
            break
        }
    }

    let final: SnapshotOutcome = { status: 'moved' }
    for (let attempt = 0; attempt < SNAPSHOT_ATTEMPTS && final.status === 'moved'; attempt++) {
        final = await observer.snapshot()
    }
    const stable = final.status === 'stable' ? final.snapshot : null
    const endState: EndState = {
        commit: {
            staging: stable !== null && stable.commit.staging !== null,
            pins: stable?.commit.pins.length ?? -1,
            retained: stable?.commit.retained.length ?? -1,
            current: stable?.commit.current?.key ?? null,
        },
        lastGc,
        wanted: stable === null ? [] : [...stable.wanted].sort(),
        listing: stable === null ? [] : [...stable.listing].sort(),
        serverKeys: await serverKeysOf(fixture),
        missing: stable?.missing ?? [],
        damaged: stable?.damaged ?? [],
        snapshot: final.status,
    }

    const seen: Record<string, number> = {}
    const dropped: Record<string, number> = {}
    for (const client of clients) {
        for (const [kind, count] of client.dropper?.seen ?? []) {
            seen[kind] = (seen[kind] ?? 0) + count
        }
        for (const [kind, count] of client.dropper?.dropped ?? []) {
            dropped[kind] = (dropped[kind] ?? 0) + count
        }
    }
    return {
        options,
        elapsedMs: Date.now() - startedAt,
        extensions,
        extendedMs,
        counts: tally.record(),
        mainCounts,
        phaseCounts: phaseTally.record(),
        restartWindow,
        unavailableAt: [...observer.unavailableAt],
        requestsSeen: seen,
        repliesDropped: dropped,
        violations: [...observer.violations],
        unexpected,
        partialRetireRounds: rounds,
        endState,
        agedWindow: ledger === null || options.aged === undefined ? null : ledger.judge(options.aged.minAgeMs),
    }
}

// ---- published releases ----

/** Where the captures are, one `<version>.json.gz` each, written by `capture.mjs` there. */
export const RELEASES_DIRECTORY = fileURLToPath(new URL('./releases/', import.meta.url))
const CURRENT_SERVER_DIRECTORY = fileURLToPath(new URL('../../../../server/node/', import.meta.url))

const SERVER_PREFIX = 'server/node/'
const CLIENT_STORE_PATH = 'src/ts/storage/store/nodeHttpStore.ts'
const ATOMIC_WRITE_PATH = 'src/ts/storage/tauriAtomicWrite.ts'
/** The one declaration the wire client takes from the atomic-write module. */
const ATOMIC_PATTERN_LINE = /^export const ATOMIC_TEMP_NAME_PATTERN = .*$/m

export interface ReleaseCapture {
    version: string
    commit: string
    /** Other published versions whose captured files are the same. */
    sameServerAs: string[]
    /** Repository path to text. */
    files: Record<string, string>
}

function isReleaseCapture(value: unknown): value is ReleaseCapture {
    if (typeof value !== 'object' || value === null) {
        return false
    }
    const { version, commit, sameServerAs, files } = value as Partial<Record<keyof ReleaseCapture, unknown>>
    return typeof version === 'string' && typeof commit === 'string'
        && Array.isArray(sameServerAs) && sameServerAs.every((entry) => typeof entry === 'string')
        && typeof files === 'object' && files !== null && Object.values(files).every((text) => typeof text === 'string')
}

/** The capture of `version`. A missing or unreadable capture throws; a test that needs it fails. */
export async function readReleaseCapture(version: string): Promise<ReleaseCapture> {
    const parsed: unknown = JSON.parse(gunzipSync(await readFile(join(RELEASES_DIRECTORY, `${version}.json.gz`))).toString('utf8'))
    if (!isReleaseCapture(parsed)) {
        throw new Error(`The capture of ${version} is not a release capture.`)
    }
    return parsed
}

/** SHA-256 over every captured path and its text, in path order. */
export function captureDigest(files: Readonly<Record<string, string>>): string {
    const hash = createHash('sha256')
    for (const path of Object.keys(files).sort()) {
        hash.update(`${path}\0${files[path]}\0`)
    }
    return hash.digest('hex')
}

export interface ExtractedServer {
    /** The unpacked `server.cjs`; its sibling modules sit beside it. */
    script: string
    dispose(): Promise<void>
}

export interface ExtractedRelease extends ExtractedServer {
    /** The unpacked page-side `nodeHttpStore.ts`, its imports beside it. */
    clientStore: string
}

async function temporaryDirectory(label: string): Promise<{ dir: string, dispose: () => Promise<void> }> {
    const dir = await mkdtemp(join(tmpdir(), `risu-live-server-${label}-`))
    return { dir, dispose: () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) }
}

/** Unpacks the capture of `version` into a fresh temporary directory, outside the repository. */
export async function extractRelease(version: string): Promise<ExtractedRelease> {
    const capture = await readReleaseCapture(version)
    const { dir, dispose } = await temporaryDirectory(version)
    const put = async (path: string, text: string) => {
        const target = join(dir, ...path.split('/'))
        await mkdir(dirname(target), { recursive: true })
        await writeFile(target, text)
    }
    try {
        for (const [path, text] of Object.entries(capture.files)) {
            if (path === ATOMIC_WRITE_PATH) {
                // The rest of that module belongs to the Tauri side and imports packages the wire client does not need.
                const line = ATOMIC_PATTERN_LINE.exec(text)
                if (line === null) {
                    throw new Error(`The capture of ${version} has no ATOMIC_TEMP_NAME_PATTERN declaration.`)
                }
                await put(path, `${line[0].trimEnd()}\n`)
                continue
            }
            await put(path, text)
        }
        const server = capture.files[`${SERVER_PREFIX}server.cjs`]
        if (server.includes("require('node-html-parser')")) {
            // Only `GET /` of these servers uses the package, the tests never call that route, and the repository no
            // longer installs it. A call would fail with this name instead of answering something else.
            await put(posix.join(SERVER_PREFIX, 'node_modules/node-html-parser/index.js'),
                "exports.parse = () => { const error = new Error('node-html-parser is a stand-in here'); error.name = 'ReleaseStandInError'; throw error }\n")
        }
        return { script: join(dir, 'server', 'node', 'server.cjs'), clientStore: join(dir, ...CLIENT_STORE_PATH.split('/')), dispose }
    } catch (error) {
        await dispose()
        throw error
    }
}

/** Copies the working tree's server files into a fresh temporary directory, so a test can patch one of them. */
export async function copyCurrentServer(): Promise<ExtractedServer> {
    const { dir, dispose } = await temporaryDirectory('current')
    try {
        for (const name of await readdir(CURRENT_SERVER_DIRECTORY)) {
            if (name.endsWith('.cjs')) {
                await copyFile(join(CURRENT_SERVER_DIRECTORY, name), join(dir, name))
            }
        }
        return { script: join(dir, 'server.cjs'), dispose }
    } catch (error) {
        await dispose()
        throw error
    }
}

/** The files under the server's save directory other than its own (`__`-prefixed) ones, by name, as base64 contents. */
export async function saveDirectoryContents(fixture: NodeServerFixture): Promise<Record<string, string>> {
    const out: Record<string, string> = {}
    for (const name of (await readdir(fixture.saveDir)).sort()) {
        if (!name.startsWith('__')) {
            out[name] = (await readFile(join(fixture.saveDir, name))).toString('base64')
        }
    }
    return out
}
