// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
    Store2BackendFailureError, Store2PayloadTooLargeError, Store2StalePageError, Store2UnknownOutcomeError,
} from '../../store2/backend'
import { language } from 'src/lang'
import { checkTree, createCommitter, IMPORT_REPLACES_BASE, Store2BulkAbortError, type AbandonResult, type CommitResult, type Committer, type CommitRequest } from '../../store2/commit'
import { classifyCommitRead, nextCommitKey } from '../../store2/commitKey'
import { encodeUnit, newUnitKey, readUnit, refOfFrame, UNIT_TYPE, type CommitKey, type Manifest } from '../../store2/format'
import type { Store2Read } from '../../store2/backend'
import type { ListDerivation } from '../../store2/codec'
import { gcPass } from '../../store2/gc/pass'
import { createListDerivation } from '../../store2/lists'
import { moduleStubOf } from '../../store2/moduleStubMatch'
import { buildColdStub } from '../../../process/tests/coldStubFixture'
import { MODULE_STUB_KEY, MODULE_STUB_VALUE } from '../../moduleStub'
import { createSaveEncoder, type SavePassRequest, type SavePlan } from '../../store2/saveEncoder'
import {
    backedOffWait, blockedOf, isSaveLoopStopped, runStore2SaveLoop, Store2CommitRefusedError, stubNamesOf, takeStore2Snapshot, type CharacterCommit, type Store2LoopPort, type UnsavableCharacter,
} from '../../store2/saveLoop'
import type { Database, character } from '../../database.svelte'
import type { toSaveType } from '../../risuSave'
import { WHOLE, type ChatLedgerEntry } from '../../characterSaveMarks'
import { closeCounter, newFamilyCover, newRunCover, openCounter, type RunCover } from '../../treeCover'
import { until } from '../saveLoopWorld'
import {
    createPeerDouble, peerCommit, peerPin, startStore2, testEnv, type Hooks, type PeerDouble, type Store2Kit, type Store2StartOptions,
} from '../store2SaveKit'
import { asDatabase, buildSmall, fakeLists, type Obj } from './codecFixtures'

/**
 * The store2 save loop's engine over a real memory backend and committer, with a hand-built port in place of the
 * page's glue. Labels in the titles: new behaviour (a property the loop is built to have), guard (passes before and
 * after), mutant (a recorded temporary edit that turns the named test red).
 */

type Entry = Record<string, unknown>

function clone(db: Database): Database {
    return JSON.parse(JSON.stringify(db)) as Database
}

function chars(db: Database): Entry[] {
    return db.characters as unknown as Entry[]
}

function chaIdOf(db: Database, index: number): string {
    return String(chars(db)[index].chaId)
}

interface Loop {
    kit: Store2Kit
    db: Database
    tracker: toSaveType
    reloadFlag: { state: boolean }
    state: { due: boolean, dirty: boolean, saved: number, saving: boolean, stopped: string, peerHeard: boolean, marks: number, drafts: boolean }
    failures: Array<{ error: unknown, attempts: number }>
    /** Failures reported through `reportUncountedFailure`: the peer handler's throws and a throw after a commit landed. */
    uncounted: Array<{ error: unknown, attempts: number }>
    /** The waits the loop asked for through `sleep`, in order. */
    sleeps: number[]
    /**
     * Holds every later `sleep` until the returned release runs. The loop's catch sleeps right after it reports a
     * failure and reads the base only after that sleep, so a held sleep keeps the retry from adopting a landed commit
     * while the test edits the page. Open by default.
     */
    holdSleeps(): () => void
    /** When set, the next `saved` call throws once: the bookkeeping that follows a commit that has landed. */
    savedThrows: Error | null
    /** What the loop told the port about unsavable characters, in order, with `saved` calls interleaved as 'saved'. */
    unsavableCalls: Array<{ current: UnsavableCharacter[], newly: UnsavableCharacter[] }>
    order: string[]
    /** How many times the loop folded a snapshot back into the live tracker. */
    merges: number
    /** When set, `unsavable` throws it: the loop must stay quiet about a notice that fails. */
    unsavableThrows: Error | null
    broadcasts: string[]
    crashed: unknown[]
    /** Every `setStopped` call, in order. */
    stopCalls: Array<{ reason: string, detail: string | undefined }>
    /** Every too-large notice the loop asked the port to show, in order. */
    tooLargeNotices: string[]
    /** What each landed pass told the port about its characters, in order. */
    commits: CharacterCommit[]
    /** What the port answers to `viewMarksTrusted`. */
    viewTrusted: boolean
    mark(chaId: string): void
    /** Asks for a pass the way a debounce that elapsed does. */
    due(): void
    stop(): void
}

const loops: Loop[] = []

afterEach(() => {
    for (const loop of loops) {
        loop.stop()
    }
    loops.length = 0
})

function mergeBack(live: toSaveType, snapshot: toSaveType): void {
    for (const chaId of snapshot.character) {
        if (!live.character.includes(chaId)) {
            live.character.push(chaId)
        }
    }
    for (const pair of snapshot.chat) {
        if (!live.chat.some(([a, b]) => a === pair[0] && b === pair[1])) {
            live.chat.push(pair)
        }
    }
    live.botPreset ||= snapshot.botPreset
    live.modules ||= snapshot.modules
    live.loadouts ||= snapshot.loadouts
    live.plugins ||= snapshot.plugins
    live.pluginCustomStorage ||= snapshot.pluginCustomStorage
}

async function startLoop(db: Database, options: Partial<Store2StartOptions> = {}): Promise<Loop> {
    const kit = await startStore2({ db, ...options })
    return runLoop(kit, db)
}

function runLoop(kit: Store2Kit, db: Database): Loop {
    let stopped = false
    let tail: Promise<void> = Promise.resolve()
    let held: Promise<void> | null = null
    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    const reloadFlag = { state: false }
    const loop: Loop = {
        kit, db, tracker, reloadFlag,
        state: { due: false, dirty: false, saved: 0, saving: false, stopped: '', peerHeard: false, marks: 0, drafts: false },
        failures: [],
        uncounted: [],
        sleeps: [],
        holdSleeps() {
            let release: () => void = () => {}
            held = new Promise<void>((resolve) => { release = resolve })
            return () => {
                held = null
                release()
            }
        },
        savedThrows: null,
        unsavableCalls: [],
        order: [],
        merges: 0,
        unsavableThrows: null,
        broadcasts: [],
        crashed: [],
        stopCalls: [],
        tooLargeNotices: [],
        commits: [],
        viewTrusted: true,
        mark(chaId) {
            tracker.character.push(chaId)
            loop.state.marks += 1
            loop.state.dirty = true
            loop.state.due = true
        },
        due() {
            loop.state.due = true
            loop.state.dirty = true
            loop.state.marks += 1
        },
        stop() {
            stopped = true
        },
    }
    const idle = () => new Promise<void>((resolve) => {
        if (!stopped) {
            setTimeout(resolve, 2)
        }
    })
    const port: Store2LoopPort = {
        tracker,
        reloadFlag,
        getDatabase: () => loop.db,
        mergeBack(live, snapshot) {
            loop.merges += 1
            mergeBack(live, snapshot)
        },
        liveCheck: () => {},
        sweep: () => {},
        isDue: () => loop.state.due,
        isDirty: () => loop.state.dirty,
        hasDrafts: () => loop.state.drafts,
        beginIteration() {
            loop.state.saving = true
            loop.state.due = false
        },
        endIteration() {
            loop.state.saving = false
        },
        snapshotTaken() {
            loop.state.dirty = false
        },
        requestPass() {
            loop.state.dirty = true
            loop.state.marks += 1
            loop.state.due = true
        },
        unsavable(current, newly) {
            loop.order.push('unsavable')
            loop.unsavableCalls.push({ current: [...current], newly: [...newly] })
            if (loop.unsavableThrows !== null) {
                throw loop.unsavableThrows
            }
        },
        saved(_hold, characters) {
            loop.commits.push(characters)
            loop.order.push('saved')
            if (loop.savedThrows !== null) {
                const error = loop.savedThrows
                loop.savedThrows = null
                throw error
            }
            loop.state.saved += 1
        },
        broadcast(epoch) {
            loop.broadcasts.push(epoch)
        },
        peerHeard() {
            const heard = loop.state.peerHeard
            loop.state.peerHeard = false
            return heard
        },
        setStopped(reason, detail) {
            loop.state.stopped = reason
            loop.stopCalls.push({ reason, detail })
        },
        notifyTooLarge(label) {
            loop.tooLargeNotices.push(label)
        },
        reportFailure(error, attempts) {
            loop.failures.push({ error, attempts })
            return 1
        },
        reportUncountedFailure(error, attempts) {
            loop.uncounted.push({ error, attempts })
            return 1
        },
        async withWriteLock(run) {
            const before = tail
            let release: () => void = () => {}
            tail = new Promise<void>((resolve) => { release = resolve })
            await before
            try {
                return await run()
            } finally {
                release()
            }
        },
        viewMarksTrusted: () => loop.viewTrusted,
        chatKeyOf: (chat) => chat,
        wait: idle,
        sleep: (ms) => {
            loop.sleeps.push(ms)
            return held === null ? idle() : held.then(idle)
        },
        sleepForever: () => new Promise<never>(() => {}),
        now: () => Date.now(),
    }
    runStore2SaveLoop(kit.context, port).catch((error: unknown) => {
        loop.crashed.push(error)
    })
    loops.push(loop)
    return loop
}

async function savedBy(loop: Loop, count = 1): Promise<void> {
    await until(() => loop.state.saved >= count, `${count} saved pass(es)`, 4000)
}

const healthy = (loop: Loop) => expect(loop.crashed).toEqual([])

describe('new behaviour: a pass commits what it carries and says so', () => {
    test('a marked edit lands in the store, the epoch is broadcast, and the acknowledged encoding moved', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db)
        chars(db)[0].personality = 'a new personality'
        loop.mark(chaIdOf(db, 0))
        await savedBy(loop)
        const saved = await loop.kit.saved()
        expect((saved.characters[0] as unknown as Entry).personality).toBe('a new personality')
        expect(loop.broadcasts).toEqual([(await loop.kit.commitKey()).epoch])
        // The next pass is a plain commit over the new base: no park, no failure.
        chars(db)[1].personality = 'a second edit'
        loop.mark(chaIdOf(db, 1))
        await savedBy(loop, 2)
        expect((await loop.kit.saved()).characters[1]).toMatchObject({ personality: 'a second edit' })
        expect(loop.failures).toEqual([])
        expect(loop.kit.peer.asked).toEqual([])
        expect(loop.kit.peer.clean).toEqual([])
        healthy(loop)
    })

    // New behaviour: a throw after the commit landed is not a failed save pass, so it is told without counting and records no failure.
    test('reproducer: a throw after a commit landed is reported uncounted with the fixed escalation and records no failure', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db)
        const boom = new Error('bookkeeping after the commit')
        loop.savedThrows = boom
        chars(db)[0].personality = 'a landed edit'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.uncounted.length >= 1, 'the uncounted failure report', 4000)
        expect((await loop.kit.saved()).characters[0]).toMatchObject({ personality: 'a landed edit' })
        expect(loop.uncounted[0]).toEqual({ error: boom, attempts: 5 })
        expect(loop.failures).toEqual([])
        healthy(loop)
    })

    test('a pass that changed nothing writes nothing and still reports saved', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db)
        loop.mark(chaIdOf(db, 0))
        await savedBy(loop)
        expect(loop.kit.counted.writeCalls()).toBe(0)
        expect(loop.broadcasts).toEqual([])
        healthy(loop)
    })

    test('an edit that no mark names is not written by a mark-only loop (the carried part is carried)', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db)
        chars(db)[2].personality = 'unmarked'
        loop.mark(chaIdOf(db, 0))
        await savedBy(loop)
        expect(loop.kit.counted.writeCalls()).toBe(0)
        healthy(loop)
    })
})

describe('new behaviour: the full-reload flag and the module flag reach the encoder', () => {
    test('whole mode writes every resident character, and the flag is consumed by the snapshot', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db)
        chars(db)[2].personality = 'whole edit'
        loop.reloadFlag.state = true
        loop.due()
        await savedBy(loop)
        expect((await loop.kit.saved()).characters[2]).toMatchObject({ personality: 'whole edit' })
        expect(loop.reloadFlag.state).toBe(false)
        healthy(loop)
    })

    // A permanent removal (`removeChar` 'permanent', `removeTrashedCharacters`) splices the list, sets the full-reload
    // flag and marks the removed id in one synchronous stretch. Landing after a pass has copied the list, the pass may
    // still store the removed character; the next pass must drop it, whether the first one committed or not.
    for (const first of ['committed', 'refused'] as const) {
        test(`a permanent removal during a pass is gone from the store after the next pass (first pass ${first})`, async () => {
            const db = clone(buildSmall(4))
            const removedId = chaIdOf(db, 1)
            const kit = await startStore2({ db })
            let loopRef: Loop | null = null
            let storedByFirst: string[] = []
            script(kit, [async (read, request) => {
                chars(db).splice(1, 1)
                loopRef!.reloadFlag.state = true
                loopRef!.mark(removedId)
                if (first === 'refused') {
                    return { status: 'refused', reason: 'marker-present', detail: 'x' } as CommitResult
                }
                const result = await kit.committer.commit(read, request)
                storedByFirst = (await kit.saved()).characters.map((c) => c.chaId)
                return result
            }])
            const loop = runLoop(kit, db)
            loopRef = loop
            chars(db)[2].personality = 'edited before the removal'
            loop.mark(chaIdOf(db, 2))
            await savedBy(loop, first === 'committed' ? 2 : 1)
            await until(() => !loop.state.saving && !loop.state.due && !loop.reloadFlag.state, 'the loop to settle', 4000)
            if (first === 'committed') {
                // The pass had copied the list before the removal, so its commit still holds the removed character.
                expect(storedByFirst).toContain(removedId)
            }
            const stored = await kit.saved()
            expect(stored.characters.map((c) => c.chaId)).not.toContain(removedId)
            expect(stored.characters).toHaveLength(3)
            expect(stored.characters[1]).toMatchObject({ personality: 'edited before the removal' })
            healthy(loop)
        })
    }

    test('a flagged module is written, an unflagged module edit is carried', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db)
        ;(db.modules as unknown as Entry[])[1].description = 'unflagged module edit'
        loop.due()
        await savedBy(loop)
        expect(loop.kit.counted.writeCalls()).toBe(0)
        ;(db.modules as unknown as Entry[])[1].description = 'flagged module edit'
        loop.tracker.modules = true
        loop.due()
        await savedBy(loop, 2)
        expect(((await loop.kit.saved()).modules as unknown as Entry[])[1].description).toBe('flagged module edit')
        healthy(loop)
    })
})

describe('new behaviour: the idle net writes what no mark named', () => {
    // Guard: the character cadence is unchanged; the module half moved to saveLoopModuleCadence.test.ts (MC-372 1).
    test('guard: with the net on, an unmarked character edit is written within one cycle', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db, { idleNet: { intervalMs: 1 } })
        chars(db)[2].personality = 'unmarked edit'
        await until(async () => {
            const saved = await loop.kit.saved()
            return (saved.characters[2] as unknown as Entry).personality === 'unmarked edit'
        }, 'the idle net to write the character edit', 4000)
        healthy(loop)
    })

    test('guard: with the net off nothing runs a pass without a request', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db, { idleNet: null })
        chars(db)[2].personality = 'unmarked edit'
        await new Promise<void>((resolve) => setTimeout(resolve, 80))
        expect(loop.kit.counted.writeCalls()).toBe(0)
        expect(loop.state.saved).toBe(0)
        healthy(loop)
    })

    test('a tick that writes nothing neither reports saved nor fires callbacks', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db, { idleNet: { intervalMs: 1 } })
        await new Promise<void>((resolve) => setTimeout(resolve, 80))
        expect(loop.state.saved).toBe(0)
        expect(loop.kit.counted.writeCalls()).toBe(0)
        healthy(loop)
    })
})

describe('new behaviour: marks are kept for the pass that encodes them (O2)', () => {
    test('a character edited and marked during a pass is written by the next pass', async () => {
        const db = clone(buildSmall(4))
        let fired = false
        let loopRef: Loop | null = null
        const lists: ListDerivation = {
            ...fakeLists,
            characterAssets: (owner) => {
                // Called while the pass encodes the third character, after the first one's turn.
                if (!fired && String(owner.chaId) === chaIdOf(db, 2) && loopRef !== null) {
                    fired = true
                    chars(db)[0].personality = 'edited during the pass'
                    loopRef.mark(chaIdOf(db, 0))
                }
                return fakeLists.characterAssets(owner)
            },
        }
        const kit = await startStore2({ db, lists })
        const loop = runLoop(kit, db)
        loopRef = loop
        loop.reloadFlag.state = true
        loop.due()
        await savedBy(loop, 2)
        expect(fired).toBe(true)
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: 'edited during the pass' })
        healthy(loop)
    })
})

type Script = Array<(read: Store2Read, request: CommitRequest) => Promise<CommitResult>>

/** The kit's committer with its next commits scripted; once the script runs out it commits for real. */
function script(kit: Store2Kit, steps: Script): Committer {
    const real = kit.committer
    const scripted: Committer = {
        ...real,
        async commit(read, request) {
            const step = steps.shift()
            return step === undefined ? real.commit(read, request) : step(read, request)
        },
    }
    kit.context.session = { ...kit.context.session, committer: scripted }
    return scripted
}

describe('new behaviour: result mapping', () => {
    async function edited(options: Partial<Store2StartOptions> = {}): Promise<{ db: Database, kit: Store2Kit }> {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db, ...options })
        return { db, kit }
    }

    test('flushed:false is a failed save the person is told about; the commit stays acknowledged and the next pass commits again', async () => {
        const { db, kit } = await edited()
        script(kit, [async (read, request) => {
            const result = await kit.committer.commit(read, request)
            return result.status === 'committed' ? { ...result, flushed: false } : result
        }])
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'durable edit'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.failures.length >= 1 && loop.state.saved >= 1, 'the failure report and the forced commit', 4000)
        expect(loop.failures[0].attempts).toBe(1)
        expect((loop.failures[0].error as Error).name).toBe('Store2NotFlushedError')
        // The landed commit was broadcast, and the forced second commit is a fresh manifest even though nothing changed.
        expect(loop.broadcasts).toHaveLength(2)
        expect(kit.counted.writes.filter(write => write.call === 'commitOrdinary' && write.key === 'store2-commit')).toHaveLength(2)
        // Never a park: the acknowledged encoding followed the landed commit.
        expect(kit.peer.asked).toEqual([])
        expect(kit.peer.clean).toEqual([])
        expect(loop.state.stopped).toBe('')
        healthy(loop)
    })

    test('a commit with flushed:false does not count as saved and does not fire the callbacks', async () => {
        const { db, kit } = await edited()
        let releaseThird = (): void => {}
        const third = new Promise<void>((resolve) => {
            releaseThird = resolve
        })
        script(kit, [async (read, request) => {
            const result = await kit.committer.commit(read, request)
            return result.status === 'committed' ? { ...result, flushed: false } : result
        }, async (read, request) => {
            const result = await kit.committer.commit(read, request)
            return result.status === 'committed' ? { ...result, flushed: false } : result
        }, async (read, request) => {
            // The retry after the second report would commit flushed and count as saved. It waits here until the
            // assertions ran, so they do not depend on how long the retry's sleep takes against the poll interval.
            await third
            return kit.committer.commit(read, request)
        }])
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'durable edit'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.failures.length >= 2, 'two failure reports', 4000)
        expect(loop.state.saved).toBe(0)
        expect(loop.failures.map(failure => failure.attempts)).toEqual([1, 2])
        releaseThird()
        healthy(loop)
    })

    test('a conflict that shows this page\'s own manifest still current is retried, not parked', async () => {
        const { db, kit } = await edited()
        script(kit, [async () => ({ status: 'conflict', current: await kit.committer.readCommit() })])
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'retried edit'
        loop.mark(chaIdOf(db, 0))
        await savedBy(loop)
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: 'retried edit' })
        expect(loop.failures).toEqual([])
        expect(kit.peer.asked).toEqual([])
        expect(loop.state.stopped).toBe('')
        healthy(loop)
    })

    test.each([
        ['failed with a backend failure', async () => ({ status: 'failed', cause: new Store2BackendFailureError('down') }) as CommitResult],
        ['refused for a bad unit set', async () => ({ status: 'refused', reason: 'bad-unit-set', detail: 'x' }) as CommitResult],
    ])('%s: reported with its attempt count, the marks come back, and the next pass saves', async (_label, step) => {
        const { db, kit } = await edited()
        script(kit, [step])
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'second try'
        loop.mark(chaIdOf(db, 0))
        await savedBy(loop)
        expect(loop.failures).toHaveLength(1)
        expect(loop.failures[0].attempts).toBe(1)
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: 'second try' })
        expect(loop.state.stopped).toBe('')
        healthy(loop)
    })

    test.each([
        ['a marker-present refusal', async () => ({ status: 'refused', reason: 'marker-present', detail: 'x' }) as CommitResult],
        ['an abandoned bulk with no cause', async () => ({ status: 'abandoned', reason: 'marker-lost', cleared: null }) as CommitResult],
    ])('guard: a single %s is retried quietly and the next pass saves', async (_label, step) => {
        const { db, kit } = await edited()
        script(kit, [step])
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'after one retry'
        loop.mark(chaIdOf(db, 0))
        await savedBy(loop)
        expect(loop.failures).toEqual([])
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: 'after one retry' })
        healthy(loop)
    })

    test.each([
        ['marker-present', async () => ({ status: 'refused', reason: 'marker-present', detail: 'a marker stands' }) as CommitResult],
        ['marker-lost', async () => ({ status: 'abandoned', reason: 'marker-lost', cleared: null }) as CommitResult],
        ['rejudge-exhausted', async () => ({ status: 'abandoned', reason: 'rejudge-exhausted', cleared: null }) as CommitResult],
    ])('a persistent %s run is reported through the failure path, counted, with the marks kept', async (_label, step) => {
        const { db, kit } = await edited()
        script(kit, Array.from({ length: 6 }, () => step))
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'blocked then saved'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.failures.length >= 2, 'the escalation', 4000)
        expect((loop.failures[0].error as Error).name).toBe('Store2CommitRefusedError')
        expect(loop.failures.map(failure => failure.attempts).slice(0, 2)).toEqual([1, 2])
        await savedBy(loop)
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: 'blocked then saved' })
        healthy(loop)
    })

    test('a persistent conflict run is reported after the quiet retries', async () => {
        const { db, kit } = await edited()
        script(kit, Array.from({ length: 6 }, () => async () => ({ status: 'conflict', current: await kit.committer.readCommit() }) as CommitResult))
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'conflicted'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.failures.length >= 1, 'the escalation', 4000)
        expect(loop.failures[0].attempts).toBe(1)
        await savedBy(loop)
        healthy(loop)
    })

    test('an abandoned bulk with a backend cause is a failed save: reported and counted like a failure, never retried silently', async () => {
        const { db, kit } = await edited()
        script(kit, Array.from({ length: 6 }, () => async () => ({
            status: 'abandoned', reason: 'upload-failed', cleared: null, cause: new Store2BackendFailureError('QuotaExceededError: disk full'),
        }) as CommitResult))
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'told'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.failures.length >= 6, 'six reports', 4000)
        expect(loop.failures.map(failure => failure.attempts).slice(0, 6)).toEqual([1, 2, 3, 4, 5, 6])
        expect((loop.failures[0].error as Error).name).toBe('Store2BackendFailureError')
        await savedBy(loop)
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: 'told' })
        healthy(loop)
    })

    test('an abandoned bulk whose cause is a stale page parks as replaced and asks', async () => {
        const { db, kit } = await edited()
        script(kit, [async () => ({
            status: 'abandoned', reason: 'upload-failed', cleared: null, cause: new Store2StalePageError('a newer page registered'),
        }) as CommitResult])
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'unsaved'
        loop.mark(chaIdOf(db, 0))
        await until(() => kit.peer.asked.length === 1, 'the prompt', 4000)
        expect(kit.peer.asked[0]).toMatchObject({ reason: 'replaced', offers: ['reload'] })
        expect(loop.failures).toEqual([])
        healthy(loop)
    })

    describe('a marker-present refusal whose own-marker clear comes to a stale page', () => {
        /**
         * The kit's committer whose base read carries a standing bulk marker of this page load, whose commits are scripted
         * and whose clear answers `clear`. `clears` counts the clears the loop asked for.
         */
        function withOwnMarker(kit: Store2Kit, steps: Script, clear: (read: Store2Read) => Promise<AbandonResult>): { clears: number } {
            const real = kit.committer
            const seen = { clears: 0 }
            const scripted: Committer = {
                ...real,
                async readCommit() {
                    const read = await real.readCommit()
                    const parsed = classifyCommitRead(read)
                    // The marker stands only while scripted commits remain: once they run out the real committer sees a plain base.
                    if (parsed.status !== 'parsed' || steps.length === 0) {
                        return read
                    }
                    const marked: CommitKey = { ...parsed.value, staging: { owner: real.owner, prefix: 'store2/g-0000000000000001-', startedAt: 1, label: 'bulk' } }
                    return { ...read, bytes: encodeUnit(UNIT_TYPE.commit, marked) }
                },
                async commit(read, request) {
                    const step = steps.shift()
                    return step === undefined ? real.commit(read, request) : step(read, request)
                },
                async abandonClear(read) {
                    seen.clears += 1
                    return clear(read)
                },
            }
            kit.context.session = { ...kit.context.session, committer: scripted }
            return seen
        }

        const markerPresent = async () => ({ status: 'refused', reason: 'marker-present', detail: 'a marker stands' }) as CommitResult

        test.each([
            ['failed', 'reworded cause one', (cause: Store2StalePageError): AbandonResult => ({ status: 'failed', cause })],
            ['unknown', 'a different wording', (cause: Store2StalePageError): AbandonResult => ({ status: 'unknown', cause })],
        ])('reproducer: a clear that %s with a stale page cause parks as replaced and asks, never retried', async (_label, message, result) => {
            const { db, kit } = await edited()
            const seen = withOwnMarker(kit, Array.from({ length: 8 }, () => markerPresent), async () => result(new Store2StalePageError(message)))
            const loop = runLoop(kit, db)
            chars(db)[0].personality = 'unsaved'
            loop.mark(chaIdOf(db, 0))
            await until(() => kit.peer.asked.length === 1, 'the replaced prompt', 4000)
            expect(kit.peer.asked[0]).toMatchObject({ reason: 'replaced', offers: ['reload'] })
            expect(loop.failures).toEqual([])
            // The refusal raised the release flag, so the park asks once more; that clear ends on the same stale-page answer.
            expect(seen.clears).toBe(2)
            healthy(loop)
        })

        test('guard: a clear that fails for another backend reason keeps the quiet retry and the next pass saves', async () => {
            const { db, kit } = await edited()
            withOwnMarker(kit, [markerPresent], async () => ({ status: 'failed', cause: new Store2BackendFailureError('down') }))
            const loop = runLoop(kit, db)
            chars(db)[0].personality = 'after the retry'
            loop.mark(chaIdOf(db, 0))
            await savedBy(loop)
            expect(kit.peer.asked).toEqual([])
            expect(loop.failures).toEqual([])
            healthy(loop)
        })

        test('guard: a cleared marker is retried and the next pass saves', async () => {
            const { db, kit } = await edited()
            withOwnMarker(kit, [markerPresent], async (read) => {
                const parsed = classifyCommitRead(read)
                if (parsed.status !== 'parsed') {
                    throw new Error('The base read is not a commit key.')
                }
                return { status: 'cleared', value: parsed.value, bytes: read.bytes as Uint8Array }
            })
            const loop = runLoop(kit, db)
            chars(db)[0].personality = 'after the clear'
            loop.mark(chaIdOf(db, 0))
            await savedBy(loop)
            expect(kit.peer.asked).toEqual([])
            expect(loop.failures).toEqual([])
            healthy(loop)
        })
    })

    describe('the real committer over a bulk pass', () => {
        const BULK_ROWS = 80

        function editEverything(db: Database, loop: Loop): void {
            for (const entry of chars(db)) {
                entry.personality = `${String(entry.personality)} edited`
            }
            loop.reloadFlag.state = true
            loop.due()
        }

        test('a unit upload that fails with a quota-style error is reported, and the data stays marked', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            let armed = false
            const kit = await startStore2({
                db,
                hooks: {
                    before: (name) => {
                        if (armed && name === 'putUnit') {
                            throw new Store2BackendFailureError('QuotaExceededError: disk full')
                        }
                    },
                },
            })
            armed = true
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await until(() => loop.failures.length >= 2, 'the reports', 8000)
            expect(loop.failures.map(failure => failure.attempts).slice(0, 2)).toEqual([1, 2])
            expect(loop.state.saved).toBe(0)
            // The whole pass is still owed and the page is still dirty.
            await until(() => loop.reloadFlag.state && loop.state.dirty, 'the owed whole pass and the dirty page after the fold-back', 4000)
            healthy(loop)
        })

        test('a stale page during a bulk upload parks as replaced and asks', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            let armed = false
            const kit = await startStore2({
                db,
                hooks: {
                    before: (name) => {
                        if (armed && name === 'putUnit') {
                            throw new Store2StalePageError('a newer page registered')
                        }
                    },
                },
            })
            armed = true
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await until(() => kit.peer.asked.length === 1, 'the prompt', 8000)
            expect(loop.state.stopped).toBe('replaced')
            expect(kit.peer.asked[0]).toMatchObject({ reason: 'replaced', offers: ['reload'] })
            expect(loop.failures).toEqual([])
            healthy(loop)
        })

        /** A marker left standing by a bulk that never finished: its build never returns. */
        async function leaveMarker(kit: Store2Kit, by: Committer): Promise<void> {
            void by.commit(await by.readCommit(), {
                newUnits: 100,
                carry: IMPORT_REPLACES_BASE,
                label: 'bulk',
                build: () => new Promise(() => {}),
            })
            await until(async () => (await kit.commitKey()).staging !== null, 'the marker', 4000)
        }

        test('this page load\'s own marker that an earlier bulk left standing is cleared through the library and the bulk then lands', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            const kit = await startStore2({ db })
            await leaveMarker(kit, kit.committer)
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await savedBy(loop)
            expect((await kit.commitKey()).staging).toBeNull()
            expect((await kit.saved()).characters[0]).toMatchObject({ personality: expect.stringContaining('edited') })
            expect(loop.failures).toEqual([])
            healthy(loop)
        })

        test('a foreign marker stays: the persistent refusal is reported and the data stays marked', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            const kit = await startStore2({ db })
            await leaveMarker(kit, createCommitter(kit.memory, { owner: 'peer-page' }))
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await until(() => loop.failures.length >= 1, 'the report', 8000)
            expect((loop.failures[0].error as Error).name).toBe('Store2CommitRefusedError')
            expect((await kit.commitKey()).staging?.owner).toBe('peer-page')
            expect(loop.state.saved).toBe(0)
            await until(() => loop.reloadFlag.state, 'the owed whole pass after the fold-back', 4000)
            healthy(loop)
        })

        test('a foreign marker whose owner a probe answers gone is cleared and the bulk lands with no report', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            const kit = await startStore2({ db, kind: 'node' })
            await leaveMarker(kit, createCommitter(kit.memory, { owner: 'peer-page' }))
            const asked: string[] = []
            kit.context.markerOwnerProbe = async (marker) => {
                asked.push(marker.owner)
                return 'gone'
            }
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await savedBy(loop)
            expect((await kit.commitKey()).staging).toBeNull()
            expect((await kit.saved()).characters[0]).toMatchObject({ personality: expect.stringContaining('edited') })
            expect(asked).toEqual(['peer-page'])
            expect(loop.failures).toEqual([])
            healthy(loop)
        })

        test('a foreign marker whose owner a probe answers alive stays: the refusal is reported and the data stays marked', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            const kit = await startStore2({ db, kind: 'node' })
            await leaveMarker(kit, createCommitter(kit.memory, { owner: 'peer-page' }))
            kit.context.markerOwnerProbe = async () => 'alive'
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await until(() => loop.failures.length >= 1, 'the report', 8000)
            expect((loop.failures[0].error as Error).name).toBe('Store2CommitRefusedError')
            expect((await kit.commitKey()).staging?.owner).toBe('peer-page')
            expect(loop.state.saved).toBe(0)
            await until(() => loop.reloadFlag.state, 'the owed whole pass after the fold-back', 4000)
            healthy(loop)
        })

        test('a peer that dies after the reports began: the next refusal clears its marker and the save lands with one report', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            const kit = await startStore2({ db, kind: 'node' })
            await leaveMarker(kit, createCommitter(kit.memory, { owner: 'peer-page' }))
            const loop = runLoop(kit, db)
            kit.context.markerOwnerProbe = async () => (loop.failures.length >= 1 ? 'gone' : 'alive')
            editEverything(db, loop)
            await savedBy(loop)
            expect((await kit.commitKey()).staging).toBeNull()
            expect(loop.failures.length).toBe(1)
            healthy(loop)
        })

        test('an own marker whose clears keep failing reports as before on every host: the probe is never asked', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            let armed = false
            let armedCasCommits = 0
            const kit = await startStore2({
                db,
                kind: 'node',
                hooks: {
                    before: (name) => {
                        if (armed && name === 'casCommit') {
                            armedCasCommits += 1
                            if (armedCasCommits <= 3) {
                                throw new Store2BackendFailureError('down')
                            }
                        }
                    },
                },
            })
            await leaveMarker(kit, kit.committer)
            let probed = 0
            kit.context.markerOwnerProbe = async () => {
                probed += 1
                return 'unknown'
            }
            armed = true
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await savedBy(loop)
            expect((await kit.commitKey()).staging).toBeNull()
            expect(probed).toBe(0)
            expect(loop.failures.length).toBe(2)
            healthy(loop)
        })

        const isPrompted = (failure: { error: unknown }): boolean => (failure.error as Store2CommitRefusedError).prompted === true

        /** A Node page that no host probe can vouch for, over a dead page's bulk marker. */
        async function unprovenWorld(kind: 'node', answers: Array<'wait' | 'clear' | Error>, held: boolean) {
            const db = clone(buildSmall(BULK_ROWS))
            const peer = createPeerDouble()
            peer.foreignAnswers.push(...answers)
            let releaseHold: () => void = () => {}
            if (held) {
                peer.foreignHold = new Promise<void>((resolve) => { releaseHold = resolve })
            }
            const kit = await startStore2({ db, kind, peer })
            await leaveMarker(kit, createCommitter(kit.memory, { owner: 'peer-page' }))
            kit.context.markerOwnerProbe = async () => 'unknown'
            const loop = runLoop(kit, db)
            return { db, kit, peer, loop, releaseHold }
        }

        test.each(['node'] as const)('new behaviour: on %s with no proof, the question is asked after the quiet retries and Clear lets the save land', async (kind) => {
            const world = await unprovenWorld(kind, ['clear'], false)
            const marker = (await world.kit.commitKey()).staging
            const baseline = world.loop.merges
            const mergesAtAsk: number[] = []
            world.peer.onForeignAsk = () => { mergesAtAsk.push(world.loop.merges - baseline) }
            editEverything(world.db, world.loop)
            await savedBy(world.loop)
            expect(world.peer.foreignAsked).toHaveLength(1)
            expect(world.peer.foreignAsked[0]).toMatchObject({ owner: 'peer-page', prefix: marker?.prefix, label: 'bulk' })
            expect(mergesAtAsk).toEqual([3])
            expect(world.loop.failures).toHaveLength(1)
            expect(isPrompted(world.loop.failures[0])).toBe(true)
            expect((await world.kit.commitKey()).staging).toBeNull()
            expect((await world.kit.saved()).characters[0]).toMatchObject({ personality: expect.stringContaining('edited') })
            healthy(world.loop)
        })

        test.each(['node'] as const)('new behaviour: on %s Wait keeps the marker, the question covers every report while up and is never asked again', async (kind) => {
            const world = await unprovenWorld(kind, ['wait'], true)
            editEverything(world.db, world.loop)
            await until(() => world.loop.failures.length >= 7, 'seven reports while the question is up', 8000)
            expect(world.loop.failures.slice(0, 7).every(isPrompted)).toBe(true)
            expect(world.loop.failures.slice(0, 7).map((failure) => failure.attempts)).toEqual([1, 2, 3, 4, 5, 6, 7])
            world.releaseHold()
            // A report computed in the pass that was running at the release may still be prompted; the last two are not.
            await until(() => world.loop.failures.length >= 10, 'reports after the question settled', 8000)
            expect(world.loop.failures.slice(-2).some(isPrompted)).toBe(false)
            expect(world.peer.foreignAsked).toHaveLength(1)
            expect((await world.kit.commitKey()).staging?.owner).toBe('peer-page')
            expect(world.loop.state.saved).toBe(0)
            await until(() => world.loop.reloadFlag.state, 'the owed whole pass after the fold-back', 4000)
            healthy(world.loop)
        })

        test('new behaviour: a rejected question counts as Wait: the marker stands and later reports are unprompted', async () => {
            const world = await unprovenWorld('node', [new Error('select failed')], true)
            editEverything(world.db, world.loop)
            await until(() => world.loop.failures.length >= 3, 'reports while the question is up', 8000)
            expect(world.loop.failures.slice(0, 3).every(isPrompted)).toBe(true)
            world.releaseHold()
            await until(() => world.loop.failures.length >= 6, 'reports after the question settled', 8000)
            expect(world.loop.failures.slice(-2).some(isPrompted)).toBe(false)
            expect(world.peer.foreignAsked).toHaveLength(1)
            expect((await world.kit.commitKey()).staging?.owner).toBe('peer-page')
            expect(world.loop.state.saved).toBe(0)
            healthy(world.loop)
        })

        test('new behaviour: a question that throws synchronously counts as Wait and is not asked again', async () => {
            const world = await unprovenWorld('node', [], false)
            let calls = 0
            world.peer.foreignMarker = (): Promise<'wait' | 'clear'> => {
                calls += 1
                throw new Error('select threw')
            }
            editEverything(world.db, world.loop)
            await until(() => world.loop.failures.length >= 4, 'the reports', 8000)
            expect(calls).toBe(1)
            expect(world.loop.failures.some(isPrompted)).toBe(false)
            expect((await world.kit.commitKey()).staging?.owner).toBe('peer-page')
            healthy(world.loop)
        })

        test.each([
            ['tauri with no probe', 'tauri', null],
            ['node with an alive owner', 'node', 'alive'],
        ] as const)('guard: %s asks nothing and clears nothing', async (_name, kind, answer) => {
            const db = clone(buildSmall(BULK_ROWS))
            const peer = createPeerDouble()
            peer.foreignAnswers.push('clear')
            const kit = await startStore2({ db, kind, peer })
            await leaveMarker(kit, createCommitter(kit.memory, { owner: 'peer-page' }))
            if (answer !== null) {
                kit.context.markerOwnerProbe = async () => answer
            }
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await until(() => loop.failures.length >= 3, 'the reports', 8000)
            expect(peer.foreignAsked).toHaveLength(0)
            expect((await kit.commitKey()).staging?.owner).toBe('peer-page')
            expect(loop.failures.some(isPrompted)).toBe(false)
            healthy(loop)
        })

        test('guard: an owner a probe answers gone whose clears keep failing asks nothing and reports unprompted', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            const peer = createPeerDouble()
            peer.foreignAnswers.push('clear')
            let armed = false
            const kit = await startStore2({
                db,
                kind: 'node',
                peer,
                hooks: {
                    before: (name) => {
                        if (armed && name === 'casCommit') {
                            throw new Store2BackendFailureError('down')
                        }
                    },
                },
            })
            await leaveMarker(kit, createCommitter(kit.memory, { owner: 'peer-page' }))
            kit.context.markerOwnerProbe = async () => 'gone'
            armed = true
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await until(() => loop.failures.length >= 3, 'the reports', 8000)
            expect(peer.foreignAsked).toHaveLength(0)
            expect(loop.failures.some(isPrompted)).toBe(false)
            armed = false
            expect((await kit.commitKey()).staging?.owner).toBe('peer-page')
            healthy(loop)
        })

        test.each(['peer-page', 'peer-page-2'])('new behaviour: a new marker (owner %s) after a settled question is asked about anew and not cleared on the old consent', async (secondOwner) => {
            const world = await unprovenWorld('node', ['clear', 'wait'], false)
            editEverything(world.db, world.loop)
            await savedBy(world.loop)
            await leaveMarker(world.kit, createCommitter(world.kit.memory, { owner: secondOwner }))
            const second = (await world.kit.commitKey()).staging
            editEverything(world.db, world.loop)
            await until(() => world.peer.foreignAsked.length >= 2, 'the second question', 8000)
            expect(world.peer.foreignAsked[1]).toMatchObject({ owner: secondOwner, prefix: second?.prefix })
            await until(() => world.loop.failures.some((failure) => !isPrompted(failure)), 'an unprompted report after Wait', 8000)
            expect((await world.kit.commitKey()).staging).toMatchObject({ owner: secondOwner, prefix: second?.prefix })
            expect(world.peer.foreignAsked).toHaveLength(2)
            healthy(world.loop)
        })

        test('guard: an own marker on Node is cleared silently and nothing is asked', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            const peer = createPeerDouble()
            peer.foreignAnswers.push('clear')
            const kit = await startStore2({ db, kind: 'node', peer })
            await leaveMarker(kit, kit.committer)
            kit.context.markerOwnerProbe = async () => 'unknown'
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await savedBy(loop)
            expect(peer.foreignAsked).toHaveLength(0)
            expect(loop.failures).toEqual([])
            healthy(loop)
        })

        test('guard: an own marker on Node whose clears keep failing is reported unprompted and nothing is asked', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            const peer = createPeerDouble()
            peer.foreignAnswers.push('clear')
            let armed = false
            let armedCasCommits = 0
            const kit = await startStore2({
                db,
                kind: 'node',
                peer,
                hooks: {
                    before: (name) => {
                        if (armed && name === 'casCommit') {
                            armedCasCommits += 1
                            if (armedCasCommits <= 3) {
                                throw new Store2BackendFailureError('down')
                            }
                        }
                    },
                },
            })
            await leaveMarker(kit, kit.committer)
            kit.context.markerOwnerProbe = async () => 'unknown'
            armed = true
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await savedBy(loop)
            expect(peer.foreignAsked).toHaveLength(0)
            expect(loop.failures.some(isPrompted)).toBe(false)
            expect(loop.failures.length).toBe(2)
            expect((await kit.commitKey()).staging).toBeNull()
            healthy(loop)
        })

        test('new behaviour: one question is on screen at a time; a new marker waits until it is answered and its refusals are prompted meanwhile', async () => {
            const world = await unprovenWorld('node', ['wait', 'wait'], true)
            let releaseSleeps: () => void = () => {}
            world.peer.onForeignAsk = () => {
                if (world.peer.foreignAsked.length === 1) {
                    releaseSleeps = world.loop.holdSleeps()
                }
            }
            editEverything(world.db, world.loop)
            await until(() => world.peer.foreignAsked.length >= 1, 'the first question', 8000)
            const first = (await world.kit.commitKey()).staging
            const peerCommitter = createCommitter(world.kit.memory, { owner: 'peer-page' })
            await peerCommitter.abandonClear(await peerCommitter.readCommit(), 'peer-page', first?.prefix ?? '')
            await leaveMarker(world.kit, createCommitter(world.kit.memory, { owner: 'peer-page-2' }))
            const second = (await world.kit.commitKey()).staging
            const before = world.loop.failures.length
            releaseSleeps()
            await until(() => world.loop.failures.length >= before + 3, 'three reports over the second marker', 8000)
            expect(world.peer.foreignAsked).toHaveLength(1)
            expect(world.loop.failures.slice(before, before + 3).every(isPrompted)).toBe(true)
            world.releaseHold()
            await until(() => world.peer.foreignAsked.length >= 2, 'the second question', 8000)
            expect(world.peer.foreignAsked[1]).toMatchObject({ owner: 'peer-page-2', prefix: second?.prefix })
            healthy(world.loop)
        })

        test('new behaviour: a refusal that names no standing marker is unprompted even while a question is still up', async () => {
            const db = clone(buildSmall(BULK_ROWS))
            const peer = createPeerDouble()
            peer.foreignAnswers.push('wait')
            peer.foreignHold = new Promise<void>(() => {})
            const kit = await startStore2({ db, kind: 'node', peer })
            await leaveMarker(kit, createCommitter(kit.memory, { owner: 'peer-page' }))
            kit.context.markerOwnerProbe = async () => 'unknown'
            // Once the peer's marker is gone, every commit is abandoned as lost, which the loop reports as a refusal naming no marker.
            let lost = false
            const real = kit.committer
            kit.context.session = {
                ...kit.context.session,
                committer: {
                    ...real,
                    commit: async (read, request) => lost
                        ? ({ status: 'abandoned', reason: 'marker-lost', cleared: null }) as CommitResult
                        : real.commit(read, request),
                },
            }
            const loop = runLoop(kit, db)
            editEverything(db, loop)
            await until(() => peer.foreignAsked.length >= 1, 'the question', 8000)
            const marker = (await kit.commitKey()).staging
            const peerCommitter = createCommitter(kit.memory, { owner: 'peer-page' })
            await peerCommitter.abandonClear(await peerCommitter.readCommit(), 'peer-page', marker?.prefix ?? '')
            const before = loop.failures.length
            lost = true
            await until(() => loop.failures.length >= before + 2, 'refusals over no marker', 8000)
            expect(loop.failures.slice(before, before + 2).some(isPrompted)).toBe(false)
            expect(peer.foreignAsked).toHaveLength(1)
        })
    })

    test.each(['absent', 'no-current', 'damaged', 'too-new'] as const)('refused %s parks the page as replaced: reload is the only offer', async (reason) => {
        const { db, kit } = await edited()
        script(kit, [async () => ({ status: 'refused', reason, detail: 'x' })])
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'unsaved'
        loop.mark(chaIdOf(db, 0))
        await until(() => kit.peer.asked.length === 1, 'the prompt', 4000)
        expect(loop.state.stopped).toBe('replaced')
        expect(kit.peer.asked[0]).toMatchObject({ reason: 'replaced', unsaved: true, offers: ['reload'], saveMineUnavailable: 'replaced' })
        expect(loop.state.saved).toBe(0)
        healthy(loop)
    })

    test('a stale page (the Tauri gate) parks as replaced rather than retrying', async () => {
        const { db, kit } = await edited()
        script(kit, [async () => ({ status: 'failed', cause: new Store2StalePageError('a newer page registered') })])
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'unsaved'
        loop.mark(chaIdOf(db, 0))
        await until(() => kit.peer.asked.length === 1, 'the prompt', 4000)
        expect(kit.peer.asked[0].reason).toBe('replaced')
        expect(loop.failures).toEqual([])
        healthy(loop)
    })

    test('an unknown outcome is reported and kept as pending; the next base read that shows it current adopts it, and a pass that reverts it commits', async () => {
        const { db, kit } = await edited()
        script(kit, [async (read, request) => {
            // The write lands and its response is lost.
            await kit.committer.commit(read, request)
            return { status: 'unknown', cause: new Store2UnknownOutcomeError('lost') }
        }])
        const loop = runLoop(kit, db)
        const original = chars(db)[0].personality
        // The retry sleeps right after the report and reads the base only afterwards, so holding the sleep keeps it from
        // adopting the landed commit before the revert below.
        const release = loop.holdSleeps()
        chars(db)[0].personality = 'landed edit'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.failures.length === 1, 'the report of the unknown outcome', 4000)
        // The page reverts the edit before the retry: the retry must write the revert over the adopted commit.
        chars(db)[0].personality = original
        release()
        await savedBy(loop)
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: original })
        expect(kit.peer.asked).toEqual([])
        expect(kit.peer.clean).toEqual([])
        expect(loop.state.stopped).toBe('')
        healthy(loop)
    })

    test('reproducer: an unknown outcome that ended before the build ran reports its own cause, keeps nothing pending, and the retry commits', async () => {
        const { db, kit } = await edited()
        const cause = new Store2UnknownOutcomeError('the marker write was lost before any build')
        let builds = 0
        script(kit, [async () => ({ status: 'unknown', cause })])
        const scripted = kit.context.session.committer
        kit.context.session = {
            ...kit.context.session,
            committer: {
                ...scripted,
                async commit(read, request) {
                    return scripted.commit(read, { ...request, build: (context) => { builds += 1; return request.build(context) } })
                },
            },
        }
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'the edit after the lost marker'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.failures.length === 1, 'the report of the unknown outcome', 4000)
        expect(loop.failures[0]).toEqual({ error: cause, attempts: 1 })
        await savedBy(loop)
        expect(builds).toBe(1)
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: 'the edit after the lost marker' })
        expect(loop.state.stopped).toBe('')
        healthy(loop)
    })
})

describe('new behaviour: a peer\'s commit parks the page and the person decides', () => {
    async function startPeerWorld(options: Partial<Store2StartOptions> = {}): Promise<{ db: Database, kit: Store2Kit, loop: Loop }> {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db, ...options })
        return { db, kit, loop: runLoop(kit, db) }
    }

    async function parkedDirty(options: Partial<Store2StartOptions> = {}) {
        const world = await startPeerWorld(options)
        await peerCommit(world.kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
        chars(world.db)[0].personality = 'my edit'
        world.loop.mark(chaIdOf(world.db, 0))
        await until(() => world.kit.peer.asked.length >= 1, 'the prompt', 4000)
        return world
    }

    test('non-Node with unsaved edits: Reload is first and the default, Save mine is offered', async () => {
        const { kit, loop } = await parkedDirty({ kind: 'tauri' })
        expect(kit.peer.asked[0]).toMatchObject({ reason: 'peer-commit', unsaved: true, offers: ['reload', 'save-mine'] })
        expect(kit.peer.asked[0].saveMineUnavailable).toBeUndefined()
        await until(() => kit.peer.reloads === 1, 'the reload', 4000)
        expect(loop.state.saved).toBe(0)
        // Nothing was written over the peer's commit.
        expect(kit.counted.writeCalls()).toBe(0)
        healthy(loop)
    })

    test('Node with unsaved edits: Reload or export this tab first; Save mine is never offered', async () => {
        const { kit, loop } = await parkedDirty({ kind: 'node' })
        expect(kit.peer.asked[0]).toMatchObject({ unsaved: true, offers: ['reload', 'export-first'], saveMineUnavailable: 'node' })
        expect(kit.peer.asked[0].offers).not.toContain('save-mine')
        healthy(loop)
    })

    test('a page with nothing unsaved is told once and nothing is asked', async () => {
        const { kit, loop } = await startPeerWorld()
        await peerCommit(kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
        loop.state.peerHeard = true
        await until(() => kit.peer.clean.length === 1, 'the notice', 4000)
        await new Promise<void>((resolve) => setTimeout(resolve, 60))
        expect(kit.peer.clean).toHaveLength(1)
        expect(kit.peer.clean[0]).toMatchObject({ reason: 'peer-commit', unsaved: false, offers: ['reload'] })
        expect(kit.peer.asked).toEqual([])
        healthy(loop)
    })

    test('Node with nothing unsaved: only reload, with the Node reason', async () => {
        const { kit, loop } = await startPeerWorld({ kind: 'node' })
        await peerCommit(kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
        loop.state.peerHeard = true
        await until(() => kit.peer.clean.length === 1, 'the notice', 4000)
        expect(kit.peer.clean[0]).toMatchObject({ offers: ['reload'], saveMineUnavailable: 'node' })
        healthy(loop)
    })

    test('a parked clean page that gains an edit is asked once', async () => {
        const { db, kit, loop } = await startPeerWorld()
        await peerCommit(kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
        loop.state.peerHeard = true
        await until(() => kit.peer.clean.length === 1, 'the notice', 4000)
        chars(db)[0].personality = 'late edit'
        loop.mark(chaIdOf(db, 0))
        await until(() => kit.peer.asked.length === 1, 'the prompt', 4000)
        await new Promise<void>((resolve) => setTimeout(resolve, 60))
        expect(kit.peer.asked).toHaveLength(1)
        expect(kit.peer.asked[0].offers).toEqual(['reload', 'save-mine'])
        healthy(loop)
    })

    test('the clean prompt\'s live state reads the park, the dirty flag and the drafts when it is called: a tab that gains an edit after the notice ends in the unsaved question', async () => {
        const { db, kit, loop } = await startPeerWorld()
        await peerCommit(kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
        loop.state.peerHeard = true
        await until(() => kit.peer.clean.length === 1, 'the notice', 4000)
        expect(kit.peer.live).toHaveLength(1)
        expect(kit.peer.live[0]()).toEqual({ parked: true, dirty: false, drafts: false })
        loop.state.drafts = true
        expect(kit.peer.live[0]()).toEqual({ parked: true, dirty: false, drafts: true })
        loop.state.drafts = false
        chars(db)[0].personality = 'late edit'
        loop.mark(chaIdOf(db, 0))
        // The state handed over earlier now sees the edit, so a Reload pressed on the clean prompt would do nothing.
        expect(kit.peer.live[0]()).toMatchObject({ parked: true, dirty: true })
        // The loop's next settle asks with the unsaved wording: `asked` was still false after the clean notice.
        await until(() => kit.peer.asked.length === 1, 'the unsaved question', 4000)
        expect(kit.peer.asked[0]).toMatchObject({ unsaved: true, offers: ['reload', 'save-mine'] })
        healthy(loop)
    })

    test('Save mine overwrites the peer commit: the store holds this page\'s whole state afterwards', async () => {
        const peer: PeerDouble = createPeerDouble('save-mine')
        const { db, kit, loop } = await parkedDirty({ peer })
        await savedBy(loop)
        const saved = await kit.saved()
        expect((saved.characters[0] as unknown as Entry).personality).toBe('my edit')
        // The peer's edit is gone: Save mine is consent to overwrite, and it rewrote this page's state.
        expect((saved.characters[3] as unknown as Entry).personality).toBe((chars(db)[3]).personality)
        expect(kit.peer.reloads).toBe(0)
        healthy(loop)
    })

    test('Save mine\'s consent covers the epoch asked about only: a commit made while the question was open is asked about again', async () => {
        const peer: PeerDouble = createPeerDouble('save-mine')
        let release: () => void = () => {}
        peer.hold = new Promise<void>((resolve) => { release = resolve })
        const world = await startPeerWorld({ peer })
        await peerCommit(world.kit, (peerDb) => { chars(peerDb)[3].personality = 'first peer edit' })
        chars(world.db)[0].personality = 'my edit'
        world.loop.mark(chaIdOf(world.db, 0))
        await until(() => peer.asked.length === 1, 'the first prompt', 4000)
        // A newer commit lands while the person is still deciding.
        await peerPin(world.kit)
        release()
        await until(() => peer.asked.length === 2, 'the second prompt', 4000)
        expect(peer.asked[1].offers).toEqual(['reload', 'save-mine'])
        healthy(world.loop)
    })

    test('export-first on Node reports the request with this page\'s manifest key and then reloads', async () => {
        const peer = createPeerDouble('export-first')
        const { kit, loop } = await parkedDirty({ kind: 'node', peer })
        await until(() => kit.peer.reloads === 1, 'the reload after the export', 4000)
        expect(kit.peer.exports).toEqual([kit.seeded.manifestKey])
        healthy(loop)
    })

    test('an export that fails tells the person and the page asks again: Reload or export stays available', async () => {
        const peer = createPeerDouble('export-first')
        peer.exportFails = true
        const { kit, loop } = await parkedDirty({ kind: 'node', peer })
        await until(() => loop.uncounted.length >= 1, 'the failure report', 4000)
        expect(kit.peer.reloads).toBe(0)
        expect(loop.uncounted[0].attempts).toBeGreaterThan(4)
        expect(loop.failures).toHaveLength(0)
        peer.exportFails = false
        await until(() => kit.peer.reloads === 1, 'the second question and the reload after a working export', 4000)
        expect(kit.peer.asked.length).toBeGreaterThanOrEqual(2)
        expect(kit.peer.asked[kit.peer.asked.length - 1].offers).toEqual(['reload', 'export-first'])
        healthy(loop)
    })

    // Guard (passes before and after): the reload follows an export that resolved 'saved' (the handler resolves after the person's answer).
    test('guard: export-first reloads only after the export has resolved saved, never while it is pending', async () => {
        const peer = createPeerDouble('export-first')
        let release: () => void = () => {}
        peer.exportHold = new Promise<void>((resolve) => { release = resolve })
        const { kit, loop } = await parkedDirty({ kind: 'node', peer })
        await until(() => kit.peer.exports.length === 1, 'the export request', 4000)
        await new Promise<void>((resolve) => setTimeout(resolve, 150))
        expect(kit.peer.reloads).toBe(0)
        release()
        await until(() => kit.peer.reloads === 1, 'the reload after the export resolved', 4000)
        healthy(loop)
    })

    // New behaviour: a declined export is a cancel, not a failed save.
    test('reproducer: a declined export does not reload, asks again and raises no failure; a later saved export reloads', async () => {
        const peer = createPeerDouble('export-first')
        peer.exportResult = 'declined'
        const { kit, loop } = await parkedDirty({ kind: 'node', peer })
        await until(() => kit.peer.asked.length >= 2, 'the second question', 4000)
        expect(kit.peer.reloads).toBe(0)
        expect(loop.failures).toHaveLength(0)
        expect(kit.peer.asked[kit.peer.asked.length - 1].offers).toEqual(['reload', 'export-first'])
        peer.exportResult = 'saved'
        await until(() => kit.peer.reloads === 1, 'the reload after a saved export', 4000)
        healthy(loop)
    })

    // New behaviour: a peer handler that throws is not a save attempt, so it is told without counting and records no failure.
    test('reproducer: a peer decide that throws is reported uncounted, records no failure, and the question is asked again', async () => {
        const peer = createPeerDouble('reload')
        const answer = peer.decide.bind(peer)
        const boom = new Error('the prompt could not be shown')
        let thrown = false
        peer.decide = async (prompt) => {
            if (!thrown) {
                thrown = true
                throw boom
            }
            return answer(prompt)
        }
        const world = await startPeerWorld({ peer })
        await peerCommit(world.kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
        chars(world.db)[0].personality = 'my edit'
        world.loop.mark(chaIdOf(world.db, 0))
        await until(() => world.loop.uncounted.length >= 1, 'the uncounted failure report', 4000)
        expect(world.loop.uncounted[0].error).toBe(boom)
        expect(world.loop.failures).toEqual([])
        await until(() => world.kit.peer.asked.length >= 1, 'the question asked again', 4000)
        healthy(world.loop)
    })

    // Guard (passes before and after): a failed export was already told by its writer, so the loop adds no second alert and asks again.
    test('guard: a failed export does not reload, asks again and reports nothing through either failure path; a later saved export reloads', async () => {
        const peer = createPeerDouble('export-first')
        peer.exportResult = 'failed'
        const { kit, loop } = await parkedDirty({ kind: 'node', peer })
        await until(() => kit.peer.asked.length >= 2, 'the second question', 4000)
        expect(kit.peer.reloads).toBe(0)
        expect(loop.failures).toHaveLength(0)
        expect(loop.uncounted).toHaveLength(0)
        peer.exportResult = 'saved'
        await until(() => kit.peer.reloads === 1, 'the reload after a saved export', 4000)
        healthy(loop)
    })

    test('a parked page unparks when a peer announces and the base is this page\'s own again', async () => {
        const { db, kit, loop } = await (async () => {
            const world = await startPeerWorld()
            return world
        })()
        // The seed manifest enters `retained` only when the previous `current` is old enough.
        kit.clock.advance(6 * 60 * 1000)
        await peerCommit(kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
        loop.state.peerHeard = true
        await until(() => kit.peer.clean.length === 1, 'the notice', 4000)
        const peerCommitter = createCommitter(kit.memory, { owner: 'peer-page' })
        const restored = await peerCommitter.restore(await peerCommitter.readCommit(), kit.seeded.manifestKey)
        expect(restored.status).toBe('committed')
        loop.state.peerHeard = true
        await until(() => loop.state.stopped === '' && kit.peer.clean.length === 1, 'the recheck', 4000)
        // The clean prompt still on screen reads the unpark: its Reload must do nothing.
        await until(() => !kit.peer.live[0]().parked, 'the unpark', 4000)
        chars(db)[0].personality = 'after the restore'
        loop.mark(chaIdOf(db, 0))
        await savedBy(loop)
        expect(kit.peer.asked).toEqual([])
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: 'after the restore' })
        healthy(loop)
    })

    test('a page parked as replaced unparks when a peer announces and the base still names this page\'s manifest', async () => {
        const { db, kit } = await (async () => {
            const db = clone(buildSmall(4))
            return { db, kit: await startStore2({ db }) }
        })()
        let announce: () => void = () => {}
        script(kit, [async () => {
            announce()
            return { status: 'refused', reason: 'absent', detail: 'x' }
        }])
        const loop = runLoop(kit, db)
        announce = () => { loop.state.peerHeard = true }
        chars(db)[0].personality = 'kept'
        loop.mark(chaIdOf(db, 0))
        await savedBy(loop)
        expect(kit.peer.asked).toEqual([])
        expect(loop.state.stopped).toBe('')
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: 'kept' })
        healthy(loop)
    })

    test('a failed whole pass restores the full-reload flag: the next pass is whole again', async () => {
        const { db, kit } = await (async () => {
            const db = clone(buildSmall(4))
            return { db, kit: await startStore2({ db }) }
        })()
        script(kit, [async () => ({ status: 'failed', cause: new Store2BackendFailureError('down') })])
        const loop = runLoop(kit, db)
        // No mark names this edit: only a whole pass writes it.
        chars(db)[2].personality = 'whole edit'
        loop.reloadFlag.state = true
        loop.due()
        await until(() => loop.failures.length === 1, 'the failure', 4000)
        await savedBy(loop)
        expect((await kit.saved()).characters[2]).toMatchObject({ personality: 'whole edit' })
        healthy(loop)
    })

    test('persistent flushed:false backs off after the fifth report instead of recommitting every second', async () => {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db })
        script(kit, Array.from({ length: 9 }, () => async (read: Store2Read, request: CommitRequest) => {
            const result = await kit.committer.commit(read, request)
            return result.status === 'committed' ? { ...result, flushed: false } : result
        }))
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'unconfirmed'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.failures.length >= 9, 'nine reports', 8000)
        // reportFailure answers 1 ms here; the sixth report onward doubles the wait.
        expect(loop.sleeps.slice(0, 9)).toEqual([1, 1, 1, 1, 1, 2, 4, 8, 16])
        healthy(loop)
    })

    test('guard: backedOffWait leaves the first five waits alone, doubles after, and is capped', () => {
        expect([1, 2, 3, 4, 5].map(attempt => backedOffWait(1000, attempt))).toEqual([1000, 1000, 1000, 1000, 1000])
        expect(backedOffWait(1000, 6)).toBe(2000)
        expect(backedOffWait(1000, 7)).toBe(4000)
        expect(backedOffWait(1000, 40)).toBe(60_000)
    })

    test('a peer\'s pin changes the epoch and not the current manifest: it does not park the page', async () => {
        const { db, kit, loop } = await startPeerWorld()
        chars(db)[0].personality = 'saved before a pin'
        loop.mark(chaIdOf(db, 0))
        await savedBy(loop, 1)
        await peerPin(kit)
        loop.state.peerHeard = true
        chars(db)[1].personality = 'saved after a pin'
        loop.mark(chaIdOf(db, 1))
        await savedBy(loop, 2)
        const saved = await kit.saved()
        expect(saved.characters[0]).toMatchObject({ personality: 'saved before a pin' })
        expect(saved.characters[1]).toMatchObject({ personality: 'saved after a pin' })
        expect(kit.peer.asked).toEqual([])
        expect(kit.peer.clean).toEqual([])
        healthy(loop)
    })

    test('a peer commit that lands between the base read and this page\'s commit is a real conflict: the page parks and writes nothing', async () => {
        let armed = false
        let fired = false
        const holder: { kit: Store2Kit | null } = { kit: null }
        const db = clone(buildSmall(4))
        const kit = await startStore2({
            db,
            hooks: {
                before: async (name) => {
                    if (armed && !fired && name === 'commitOrdinary' && holder.kit !== null) {
                        fired = true
                        await peerCommit(holder.kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
                    }
                },
            },
        })
        holder.kit = kit
        const loop = runLoop(kit, db)
        armed = true
        chars(db)[0].personality = 'my edit'
        loop.mark(chaIdOf(db, 0))
        await until(() => kit.peer.asked.length >= 1, 'the prompt', 4000)
        expect(fired).toBe(true)
        expect(kit.peer.asked[0]).toMatchObject({ reason: 'peer-commit', unsaved: true, offers: ['reload', 'save-mine'] })
        expect(loop.state.saved).toBe(0)
        expect(loop.failures).toEqual([])
        const saved = await kit.saved()
        expect((saved.characters[0] as unknown as Entry).personality).not.toBe('my edit')
        expect((saved.characters[3] as unknown as Entry).personality).toBe('the peer edit')
        healthy(loop)
    })

    test('Save mine with a stub is offered only while the base still names this page\'s manifest', async () => {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db })
        const live = clone(db)
        const source = JSON.parse(JSON.stringify(chars(live)[1])) as Entry
        chars(live)[1] = buildColdStub(source as unknown as character, 'unit-key', ['chat-a']) as unknown as Entry
        const loop = runLoop(kit, live)
        // The seed manifest is dropped from the base: 21 peer commits, each at least admission-interval apart.
        for (let round = 0; round < 22; round++) {
            kit.clock.advance(6 * 60 * 1000)
            await peerCommit(kit, (peerDb) => { chars(peerDb)[3].personality = `peer ${round}` }, 100 + round)
        }
        chars(live)[0].personality = 'my edit'
        loop.mark(chaIdOf(live, 0))
        await until(() => kit.peer.asked.length === 1, 'the prompt', 4000)
        expect(kit.peer.asked[0]).toMatchObject({
            offers: ['reload'], saveMineUnavailable: 'carries', blocked: { names: [String(chars(live)[1].name)], count: 1 },
        })
        healthy(loop)
    })

    test('parked-module-stub-over-unnamed-base-offers-reload-only: a module stub withholds Save mine once the base no longer names this page\'s manifest', async () => {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db })
        const live = clone(db)
        const slots = live.modules as unknown as Record<string, unknown>[]
        slots[1] = { id: slots[1].id, name: slots[1].name, [MODULE_STUB_KEY]: MODULE_STUB_VALUE }
        const loop = runLoop(kit, live)
        for (let round = 0; round < 22; round++) {
            kit.clock.advance(6 * 60 * 1000)
            await peerCommit(kit, (peerDb) => { chars(peerDb)[3].personality = `peer ${round}` }, 100 + round)
        }
        chars(live)[0].personality = 'my edit'
        loop.mark(chaIdOf(live, 0))
        await until(() => kit.peer.asked.length === 1, 'the prompt', 4000)
        expect(kit.peer.asked[0].offers).toEqual(['reload'])
        expect(kit.peer.asked[0]).toMatchObject({ saveMineUnavailable: 'carries', blocked: { names: [String(slots[1].name)], count: 1 } })
        healthy(loop)
    })

    test('guard: parked-module-stub-over-named-base-offers-save-mine. The same stub does not withhold Save mine while the base names this page\'s manifest', async () => {
        let armed = false
        let fired = false
        const holder: { kit: Store2Kit | null } = { kit: null }
        const db = clone(buildSmall(4))
        const kit = await startStore2({
            db,
            hooks: {
                before: async (name) => {
                    if (armed && !fired && name === 'commitOrdinary' && holder.kit !== null) {
                        fired = true
                        await peerCommit(holder.kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
                    }
                },
            },
        })
        holder.kit = kit
        const live = clone(db)
        const slots = live.modules as unknown as Record<string, unknown>[]
        slots[1] = { id: slots[1].id, name: slots[1].name, [MODULE_STUB_KEY]: MODULE_STUB_VALUE }
        const loop = runLoop(kit, live)
        armed = true
        chars(live)[0].personality = 'my edit'
        loop.mark(chaIdOf(live, 0))
        await until(() => kit.peer.asked.length >= 1, 'the prompt', 4000)
        expect(fired).toBe(true)
        expect(kit.peer.asked[0]).toMatchObject({ reason: 'peer-commit', unsaved: true, offers: ['reload', 'save-mine'] })
        expect(kit.peer.asked[0]).not.toHaveProperty('saveMineUnavailable')
        healthy(loop)
    })
})

describe('new behaviour: a pending attempt is resolved against the base before the plan (F2)', () => {
    test('the adopted attempt is the base the next plan is made over: its acknowledgement does not throw and nothing parks', async () => {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db })
        script(kit, [async (read, request) => {
            await kit.committer.commit(read, request)
            return { status: 'unknown', cause: new Store2UnknownOutcomeError('lost') }
        }])
        const loop = runLoop(kit, db)
        const original = chars(db)[0].personality
        // Held so the retry cannot adopt the landed commit before the revert (see the unknown-outcome test above).
        const release = loop.holdSleeps()
        chars(db)[0].personality = 'landed edit'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.failures.length === 1, 'the report', 4000)
        chars(db)[0].personality = original
        release()
        await savedBy(loop)
        // The revert was committed over the adopted commit, so a plan made over the adopted base was acknowledged.
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: original })
        // A plan made before the adoption would be acknowledged against a moved encoding and fail loudly.
        expect(loop.failures).toHaveLength(1)
        expect(kit.peer.asked).toEqual([])
        expect(kit.peer.clean).toEqual([])
        // The next ordinary pass commits over what the revert wrote, with no park.
        chars(db)[1].personality = 'after the revert'
        loop.mark(chaIdOf(db, 1))
        await savedBy(loop, 2)
        expect((await kit.saved()).characters[1]).toMatchObject({ personality: 'after the revert' })
        healthy(loop)
    })
})

describe('new behaviour: a stub that shares its id with a resident character', () => {
    function sharedWorld(): { db: Database, stub: Entry, resident: Entry } {
        const db = clone(buildSmall(4))
        const full = JSON.parse(JSON.stringify(chars(db)[1])) as Entry
        return { db, stub: buildColdStub(full as unknown as character, 'unit-key', ['chat-a']) as unknown as Entry, resident: full }
    }

    test('the stub is loaded through the loader and the pass is retried once', async () => {
        const { db, stub, resident } = sharedWorld()
        const kit0 = await startStore2({ db })
        const live = clone(db)
        chars(live)[1] = stub
        chars(live).push(JSON.parse(JSON.stringify(resident)) as Entry)
        const loaded: string[] = []
        kit0.context.loadStub = async (chaId) => {
            loaded.push(chaId)
            chars(live)[1] = resident
            return true
        }
        const loop = runLoop(kit0, live)
        chars(live)[0].personality = 'saved with the retry'
        loop.mark(chaIdOf(live, 0))
        await savedBy(loop)
        expect(loaded).toEqual([chaIdOf(db, 1)])
        expect((await kit0.saved()).characters[0]).toMatchObject({ personality: 'saved with the retry' })
        expect(loop.failures).toEqual([])
        healthy(loop)
    })

    test('a stub that cannot be loaded keeps the save blocked and the person is told, pass after pass', async () => {
        const { db, stub, resident } = sharedWorld()
        const kit0 = await startStore2({ db })
        const live = clone(db)
        chars(live)[1] = stub
        chars(live).push(JSON.parse(JSON.stringify(resident)) as Entry)
        let calls = 0
        kit0.context.loadStub = async () => {
            calls += 1
            return false
        }
        const loop = runLoop(kit0, live)
        chars(live)[0].personality = 'blocked'
        loop.mark(chaIdOf(live, 0))
        await until(() => loop.failures.length >= 2, 'two reports', 4000)
        expect((loop.failures[0].error as Error).name).toBe('SharedChaIdStubError')
        expect(loop.failures.map(failure => failure.attempts).slice(0, 2)).toEqual([1, 2])
        expect(calls).toBeGreaterThanOrEqual(2)
        expect(loop.state.saved).toBe(0)
        expect(kit0.counted.writeCalls()).toBe(0)
        healthy(loop)
    })

    test('without a loader the save is blocked the same way', async () => {
        const { db, stub, resident } = sharedWorld()
        const kit0 = await startStore2({ db })
        const live = clone(db)
        chars(live)[1] = stub
        chars(live).push(JSON.parse(JSON.stringify(resident)) as Entry)
        const loop = runLoop(kit0, live)
        loop.mark(chaIdOf(live, 0))
        await until(() => loop.failures.length >= 1, 'a report', 4000)
        expect((loop.failures[0].error as Error).name).toBe('SharedChaIdStubError')
        healthy(loop)
    })
})

describe('new behaviour: a stub that names units its entry no longer holds', () => {
    /** A live list whose second character is a stub naming something other than its entity. */
    function foreignStubWorld(): { db: Database, live: Database, resident: Entry } {
        const db = clone(buildSmall(4))
        const live = clone(db)
        const resident = JSON.parse(JSON.stringify(chars(db)[1])) as Entry
        chars(live)[1] = buildColdStub(resident as unknown as character, 'a-key-the-entry-does-not-name', ['chat-a']) as unknown as Entry
        return { db, live, resident }
    }

    test('the stub is loaded through the loader and the pass is retried once', async () => {
        const { db, live, resident } = foreignStubWorld()
        const kit = await startStore2({ db })
        const loaded: string[] = []
        kit.context.loadStub = async (chaId) => {
            loaded.push(chaId)
            chars(live)[1] = resident
            return true
        }
        const loop = runLoop(kit, live)
        chars(live)[0].personality = 'saved with the retry'
        loop.mark(chaIdOf(live, 0))
        await savedBy(loop)
        expect(loaded).toEqual([chaIdOf(db, 1)])
        expect((await kit.saved()).characters[0]).toMatchObject({ personality: 'saved with the retry' })
        expect(loop.failures).toEqual([])
        healthy(loop)
    })

    test('a chat pointer is not loadable that way: the refusal stands and the loader is not asked', async () => {
        const db = clone(buildSmall(4))
        const live = clone(db)
        ;((chars(live)[1].chats as Entry[])[0].message as Entry[])[0].data = 'COLDSTORAGEsome-key'
        const kit = await startStore2({ db })
        let asked = 0
        kit.context.loadStub = async () => {
            asked += 1
            return true
        }
        const loop = runLoop(kit, live)
        loop.mark(chaIdOf(live, 1))
        await until(() => loop.failures.length >= 1, 'a report', 4000)
        expect((loop.failures[0].error as Error).name).toBe('StubRefusedError')
        expect(asked).toBe(0)
        healthy(loop)
    })

    test('a stub that cannot be loaded keeps the save blocked, and without a loader the refusal is reported as it is', async () => {
        const { db, live } = foreignStubWorld()
        const kit = await startStore2({ db })
        let calls = 0
        kit.context.loadStub = async () => {
            calls += 1
            return false
        }
        const loop = runLoop(kit, live)
        loop.mark(chaIdOf(live, 0))
        await until(() => loop.failures.length >= 1, 'a report', 4000)
        expect((loop.failures[0].error as Error).name).toBe('StubRefusedError')
        expect(calls).toBeGreaterThanOrEqual(1)
        expect(loop.state.saved).toBe(0)
        expect(kit.counted.writeCalls()).toBe(0)
        healthy(loop)

        const { db: db2, live: live2 } = foreignStubWorld()
        const bare = await startStore2({ db: db2 })
        const bareLoop = runLoop(bare, live2)
        bareLoop.mark(chaIdOf(live2, 0))
        await until(() => bareLoop.failures.length >= 1, 'a report', 4000)
        expect((bareLoop.failures[0].error as Error).name).toBe('StubRefusedError')
        healthy(bareLoop)
    })
})

describe('new behaviour: the loop saves through the encoder the context carries', () => {
    test('a pass moves the carried encoder\'s acknowledged encoding, and the one the loop would have made stays out of it', async () => {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db })
        const encoder = createSaveEncoder({ previous: kit.context.previous, lists: kit.context.lists, env: kit.context.env })
        const before = encoder.manifestKey
        kit.context.encoder = encoder
        const live = clone(db)
        const loop = runLoop(kit, live)
        chars(live)[1].personality = 'saved through the carried encoder'
        loop.mark(chaIdOf(live, 1))
        await savedBy(loop)
        expect(encoder.manifestKey).not.toBe(before)
        expect((await kit.saved()).characters[1]).toMatchObject({ personality: 'saved through the carried encoder' })
        healthy(loop)
    })
})

describe('new behaviour: a character that cannot be saved is skipped, noticed once, and retried quietly', () => {
    function cyclic(): Entry {
        const value: Entry = {}
        value.self = value
        return value
    }

    interface Counted {
        loop: Loop
        /** The base reads so far: one per pass, a tick included. */
        passes(): number
    }

    async function startCounted(db: Database): Promise<Counted> {
        const kit = await startStore2({ db, idleNet: { intervalMs: 1 } })
        const real = kit.committer
        let passes = 0
        kit.context.session = { ...kit.context.session, committer: { ...real, readCommit: () => { passes++; return real.readCommit() } } }
        return { loop: runLoop(kit, db), passes: () => passes }
    }

    async function quietPasses(counted: Counted, count: number): Promise<void> {
        const before = counted.passes()
        await until(() => counted.passes() >= before + count, `${count} more passes`, 4000)
    }

    function noticesOf(loop: Loop): UnsavableCharacter[][] {
        return loop.unsavableCalls.filter(call => call.newly.length > 0).map(call => call.newly)
    }

    test('new behaviour: the rest is saved, the saved character keeps its last copy, one notice, and nothing is reported as a failure', async () => {
        const db = clone(buildSmall(4))
        const counted = await startCounted(db)
        const { loop } = counted
        const original = chars(db)[1].personality
        chars(db)[1].personality = cyclic()
        chars(db)[2].personality = 'edited next to the unsavable one'
        loop.mark(chaIdOf(db, 1))
        loop.mark(chaIdOf(db, 2))
        await until(() => loop.unsavableCalls.length >= 1, 'the unsavable report', 4000)
        const saved = await loop.kit.saved()
        expect(saved.characters[2]).toMatchObject({ personality: 'edited next to the unsavable one' })
        expect(saved.characters[1]).toMatchObject({ personality: original })

        const marks = loop.state.marks
        await quietPasses(counted, 10)
        expect(loop.failures).toEqual([])
        expect(loop.uncounted).toEqual([])
        expect(loop.sleeps).toEqual([])
        // No extra pass is requested and no mark is put back for the character.
        expect(loop.state.marks).toBe(marks)
        expect(loop.merges).toBe(0)
        expect(loop.unsavableCalls).toHaveLength(1)
        expect(loop.unsavableCalls[0].newly.map(({ chaId, saved }) => ({ chaId, saved }))).toEqual([{ chaId: chaIdOf(db, 1), saved: true }])
        expect(loop.unsavableCalls[0].current.map(({ chaId }) => chaId)).toEqual([chaIdOf(db, 1)])
        // The port hears about it before the commit callbacks run.
        expect(loop.order.slice(0, 2)).toEqual(['unsavable', 'saved'])
        healthy(loop)
    })

    test('new behaviour: a fix clears the set, and a new break is a new notice', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db, { idleNet: { intervalMs: 1 } })
        const id1 = chaIdOf(db, 1)
        chars(db)[1].personality = cyclic()
        loop.mark(id1)
        await until(() => loop.unsavableCalls.length >= 1, 'the first report', 4000)

        chars(db)[1].personality = 'fixed'
        loop.mark(id1)
        await until(() => loop.unsavableCalls.length >= 2, 'the report that clears it', 4000)
        expect(loop.unsavableCalls[1].current).toEqual([])
        expect(loop.unsavableCalls[1].newly).toEqual([])
        expect((await loop.kit.saved()).characters[1]).toMatchObject({ personality: 'fixed' })

        chars(db)[1].personality = cyclic()
        loop.mark(id1)
        await until(() => loop.unsavableCalls.length >= 3, 'the second notice', 4000)
        expect(noticesOf(loop).map(newly => newly.map(({ chaId }) => chaId))).toEqual([[id1], [id1]])
        expect(loop.failures).toEqual([])
        healthy(loop)
    })

    test('new behaviour: a character that was never saved is left out, noticed as never saved, and stays out of the store', async () => {
        const db = clone(buildSmall(4))
        const counted = await startCounted(db)
        const { loop } = counted
        chars(db).push({ ...JSON.parse(JSON.stringify(chars(db)[0])) as Entry, chaId: 'never-saved-character', name: 'Never saved', personality: cyclic() })
        chars(db)[2].personality = 'edited next to the new one'
        loop.mark(chaIdOf(db, 2))
        const marksAfterMark = loop.state.marks
        await until(() => loop.unsavableCalls.length >= 1, 'the unsavable report', 4000)
        const saved = await loop.kit.saved()
        expect(saved.characters).toHaveLength(4)
        expect(saved.characters[2]).toMatchObject({ personality: 'edited next to the new one' })
        await quietPasses(counted, 10)
        expect(loop.failures).toEqual([])
        // The skipped character asks for no further pass and no mark is put back for it.
        expect(loop.state.marks).toBe(marksAfterMark)
        expect(loop.merges).toBe(0)
        expect(loop.unsavableCalls).toHaveLength(1)
        expect(loop.unsavableCalls[0].newly.map(({ chaId, saved: held }) => ({ chaId, saved: held }))).toEqual([{ chaId: 'never-saved-character', saved: false }])
        healthy(loop)
    })

    test('new behaviour: a character deleted with no replacement leaves the set', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db, { idleNet: null })
        chars(db)[1].personality = cyclic()
        loop.mark(chaIdOf(db, 1))
        await until(() => loop.unsavableCalls.length >= 1, 'the unsavable report', 4000)
        chars(db).splice(1, 1)
        loop.due()
        await until(() => loop.unsavableCalls.length >= 2, 'the report after the deletion', 4000)
        expect(loop.unsavableCalls[1].current).toEqual([])
        expect(loop.unsavableCalls[1].newly).toEqual([])
        healthy(loop)
    })

    test('new behaviour: a not-flushed commit that skipped a saved character still reports it once', async () => {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db, idleNet: null })
        script(kit, [async (read, request) => {
            const result = await kit.committer.commit(read, request)
            return result.status === 'committed' ? { ...result, flushed: false } : result
        }])
        const loop = runLoop(kit, db)
        const original = chars(db)[1].personality
        chars(db)[1].personality = cyclic()
        chars(db)[2].personality = 'edited next to it'
        loop.mark(chaIdOf(db, 2))
        loop.mark(chaIdOf(db, 1))
        await until(() => loop.failures.length >= 1 && loop.state.saved >= 1, 'the not-flushed report and the forced commit', 4000)
        // Passes that do not name the offender must not be what reports it.
        for (let i = 0; i < 3; i++) {
            loop.due()
            await new Promise(resolve => setTimeout(resolve, 60))
        }
        const stored = await loop.kit.saved()
        expect(stored.characters[1]).toMatchObject({ personality: original })
        expect(stored.characters[2]).toMatchObject({ personality: 'edited next to it' })
        expect(loop.failures.map(failure => (failure.error as Error).name)).toEqual(['Store2NotFlushedError'])
        expect(noticesOf(loop)).toHaveLength(1)
        expect(loop.unsavableCalls[0].newly.map(({ chaId, saved }) => ({ chaId, saved }))).toEqual([{ chaId: chaIdOf(db, 1), saved: true }])
        healthy(loop)
    })

    test('new behaviour: the idle net alone reports a break nothing marked and clears a fix nothing marked', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db, { idleNet: { intervalMs: 1, backstopMs: 0 } })
        const original = chars(db)[1].personality
        await new Promise(resolve => setTimeout(resolve, 50))
        chars(db)[1].personality = cyclic()
        await until(() => loop.unsavableCalls.length >= 1, 'a tick report of the break', 4000)
        expect(loop.unsavableCalls[0].newly.map(({ chaId }) => chaId)).toEqual([chaIdOf(db, 1)])
        chars(db)[1].personality = original
        await until(() => loop.unsavableCalls.length >= 2, 'a tick report of the fix', 4000)
        expect(loop.unsavableCalls[1].current).toEqual([])
        expect(loop.failures).toEqual([])
        healthy(loop)
    })

    test('a character deleted while its pass commits gets no notice', async () => {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db })
        script(kit, [async (read, request) => {
            chars(db).splice(1, 1)
            return kit.committer.commit(read, request)
        }])
        const loop = runLoop(kit, db)
        chars(db)[1].personality = cyclic()
        chars(db)[2].personality = 'edited during the same pass'
        loop.mark(chaIdOf(db, 1))
        loop.mark(chaIdOf(db, 2))
        await savedBy(loop)
        expect(loop.unsavableCalls).toEqual([])
        healthy(loop)
    })

    test('an attempt that does not save tells the port nothing, and the notice comes with the attempt that saves', async () => {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db })
        script(kit, [async () => ({ status: 'refused', reason: 'marker-present', detail: 'x' }) as CommitResult])
        const loop = runLoop(kit, db)
        const release = loop.holdSleeps()
        chars(db)[1].personality = cyclic()
        chars(db)[2].personality = 'edited during the retry'
        loop.mark(chaIdOf(db, 1))
        loop.mark(chaIdOf(db, 2))
        await until(() => loop.sleeps.length >= 1, 'the quiet retry', 4000)
        expect(loop.unsavableCalls).toEqual([])
        release()
        await until(() => loop.unsavableCalls.length >= 1, 'the report after the retry saved', 4000)
        await savedBy(loop)
        expect(noticesOf(loop)).toHaveLength(1)
        expect(loop.failures).toEqual([])
        healthy(loop)
    })

    test('a port whose notice throws does not turn the pass that saved into a failed one', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db, { idleNet: null })
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        try {
            loop.unsavableThrows = new Error('the notice failed')
            chars(db)[1].personality = cyclic()
            chars(db)[2].personality = 'edited next to it'
            loop.mark(chaIdOf(db, 1))
            loop.mark(chaIdOf(db, 2))
            await savedBy(loop)
            expect(loop.failures).toEqual([])
            expect(loop.uncounted).toEqual([])
            expect(logged).toHaveBeenCalledWith(loop.unsavableThrows)
            expect((await loop.kit.saved()).characters[2]).toMatchObject({ personality: 'edited next to it' })
        } finally {
            logged.mockRestore()
        }
        healthy(loop)
    })

    test('reproducer: a cyclic plugin no longer fails the pass, which lands with the plugin list held', async () => {
        const db = clone(buildSmall(4))
        const loop = await startLoop(db, { idleNet: null })
        ;((db as unknown as { pluginV2: Array<Record<string, unknown>> }).pluginV2)[0].cycle = cyclic()
        loop.reloadFlag.state = true
        loop.due()
        await until(() => loop.state.saved >= 1, 'the landed pass', 4000)
        expect(loop.failures).toEqual([])
        expect(loop.unsavableCalls).toEqual([])
    })
})

describe('guard: the loop does not start without a committer', () => {
    test('a context whose session has no committer is refused', async () => {
        const db = clone(buildSmall(2))
        const kit = await startStore2({ db })
        const orphan = { ...kit.context, session: { kind: kit.context.session.kind, committer: null } }
        const never = vi.fn()
        await expect(runStore2SaveLoop(orphan, { getDatabase: never } as unknown as Store2LoopPort)).rejects.toThrow('no-committer')
    })
})

describe('new behaviour: a body the server refuses as too large stops this tab', () => {
    const REFUSED_BYTES = 3 * 1024 * 1024
    const label = language.saveUnitLabel('chatPart', REFUSED_BYTES)
    const refusal = () => new Store2PayloadTooLargeError('The Node server answered 413.', 'store2/example', REFUSED_BYTES, UNIT_TYPE.chatChunk)

    async function edited(): Promise<{ db: Database, kit: Store2Kit }> {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db })
        return { db, kit }
    }

    /**
     * The kit's committer whose every commit answers `result` and counts itself. After the first commit a bulk marker of
     * this page load stands on the base reads until a scripted clear removes it; `clear` answers each clear the loop asks for.
     */
    function refusingCommitter(kit: Store2Kit, result: CommitResult, clear: (attempt: number, standing: { value: boolean }) => AbandonResult): { commits: number, clears: number, reads: number } {
        const real = kit.committer
        const seen = { commits: 0, clears: 0, reads: 0 }
        const standing = { value: false }
        const scripted: Committer = {
            ...real,
            async readCommit() {
                seen.reads += 1
                const read = await real.readCommit()
                const parsed = classifyCommitRead(read)
                if (!standing.value || parsed.status !== 'parsed') {
                    return read
                }
                const marked: CommitKey = { ...parsed.value, staging: { owner: real.owner, prefix: 'store2/g-0000000000000001-', startedAt: 1, label: 'bulk' } }
                return { ...read, bytes: encodeUnit(UNIT_TYPE.commit, marked) }
            },
            async commit() {
                seen.commits += 1
                standing.value = result.status === 'abandoned' && result.cleared !== null && result.cleared.status !== 'cleared' && result.cleared.status !== 'nothing'
                return result
            },
            async abandonClear() {
                seen.clears += 1
                return clear(seen.clears, standing)
            },
        }
        kit.context.session = { ...kit.context.session, committer: scripted }
        return seen
    }

    const settle = (ms = 150) => new Promise<void>((resolve) => setTimeout(resolve, ms))

    async function stopThenTick(loop: Loop, db: Database): Promise<void> {
        chars(db)[0].personality = 'cannot be saved'
        loop.mark(chaIdOf(db, 0))
        await until(() => loop.stopCalls.length >= 1, 'the stop', 4000)
        // Further requests for a pass over several ticks: a stopped loop runs none.
        for (let round = 0; round < 3; round++) {
            loop.due()
            await settle(40)
        }
    }

    test.each([
        ['an ordinary commit that failed', (): CommitResult => ({ status: 'failed', cause: refusal() })],
        ['a bulk commit abandoned after its marker was cleared', (): CommitResult => ({ status: 'abandoned', reason: 'upload-failed', cleared: { status: 'nothing' }, cause: refusal() })],
        ['a bulk commit abandoned with no own marker to clear', (): CommitResult => ({ status: 'abandoned', reason: 'upload-failed', cleared: null, cause: refusal() })],
    ])('new behaviour: %s with the too-large cause stops once, tells once, retries nothing and keeps the tab dirty', async (_name, result) => {
        const { db, kit } = await edited()
        const seen = refusingCommitter(kit, result(), () => ({ status: 'nothing' }))
        const loop = runLoop(kit, db)
        await stopThenTick(loop, db)
        expect(loop.stopCalls).toEqual([{ reason: 'too-large', detail: label }])
        expect(loop.tooLargeNotices).toEqual([label])
        expect(loop.failures).toEqual([])
        expect(loop.uncounted).toEqual([])
        expect(seen.commits).toBe(1)
        expect(seen.clears).toBe(0)
        // The edits of the refused snapshot are folded back into the live database, once, so none is lost.
        expect(loop.merges).toBe(1)
        expect(loop.state.dirty).toBe(true)
        expect(loop.state.saved).toBe(0)
        expect(isSaveLoopStopped()).toBe(true)
        expect(kit.peer.asked).toEqual([])
        healthy(loop)
    })

    test('new behaviour: the stop logs the refusal once, with the error itself as the cause', async () => {
        const { db, kit } = await edited()
        const error = refusal()
        refusingCommitter(kit, { status: 'failed', cause: error }, () => ({ status: 'nothing' }))
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { })
        try {
            const loop = runLoop(kit, db)
            await stopThenTick(loop, db)
            expect(logged.mock.calls.filter((call) => call[0] === error)).toHaveLength(1)
        } finally {
            logged.mockRestore()
        }
    })

    test('new behaviour: a stop that left the own marker standing keeps clearing it until the clear succeeds, then runs no commit', async () => {
        const { db, kit } = await edited()
        const seen = refusingCommitter(
            kit,
            { status: 'abandoned', reason: 'upload-failed', cleared: { status: 'failed', cause: new Store2BackendFailureError('down') }, cause: refusal() },
            (attempt, standing) => {
                if (attempt === 1) {
                    return { status: 'failed', cause: new Store2BackendFailureError('down again') }
                }
                standing.value = false
                return { status: 'nothing' }
            },
        )
        const loop = runLoop(kit, db)
        await stopThenTick(loop, db)
        await until(() => seen.clears >= 2, 'the second clear', 4000)
        await settle()
        // Exactly two clears: the one that failed and the one that succeeded; the marker is gone, so nothing is retried.
        expect(seen.clears).toBe(2)
        expect(seen.commits).toBe(1)
        // Once the marker is gone the stopped loop only waits: it does not even read the commit key again.
        const readsWhenDone = seen.reads
        await settle()
        expect(seen.reads).toBe(readsWhenDone)
        expect(loop.stopCalls).toHaveLength(1)
        expect(loop.tooLargeNotices).toHaveLength(1)
        expect(loop.failures).toEqual([])
        healthy(loop)
    })

    test('new behaviour: a clear whose answer was lost but whose marker is gone ends on the fresh read, with one clear and no further reads', async () => {
        const { db, kit } = await edited()
        const seen = refusingCommitter(
            kit,
            { status: 'abandoned', reason: 'upload-failed', cleared: { status: 'unknown', cause: new Store2UnknownOutcomeError('lost') }, cause: refusal() },
            (_attempt, standing) => {
                standing.value = false
                return { status: 'unknown', cause: new Store2UnknownOutcomeError('lost') }
            },
        )
        const loop = runLoop(kit, db)
        await stopThenTick(loop, db)
        await until(() => seen.clears >= 1, 'the clear', 4000)
        await settle()
        const readsWhenDone = seen.reads
        await settle()
        expect(seen.clears).toBe(1)
        expect(seen.reads).toBe(readsWhenDone)
        healthy(loop)
    })

    test('new behaviour: a stop does not clear a marker that a refused clear can never remove (refused ends the retry)', async () => {
        const { db, kit } = await edited()
        const seen = refusingCommitter(
            kit,
            { status: 'abandoned', reason: 'upload-failed', cleared: { status: 'failed', cause: new Store2BackendFailureError('down') }, cause: refusal() },
            () => ({ status: 'refused', reason: 'damaged', detail: 'x' }),
        )
        const loop = runLoop(kit, db)
        await stopThenTick(loop, db)
        await until(() => seen.clears >= 1, 'the clear', 4000)
        await settle()
        expect(seen.clears).toBe(1)
        healthy(loop)
    })

    test.each([
        ['failed', (): AbandonResult => ({ status: 'failed', cause: new Store2StalePageError('replaced') })],
        ['unknown', (): AbandonResult => ({ status: 'unknown', cause: new Store2StalePageError('replaced') })],
    ])('new behaviour: a clear answered %s by a replaced page ends the retry, with one clear and no further reads', async (_name, answer) => {
        const { db, kit } = await edited()
        const seen = refusingCommitter(
            kit,
            { status: 'abandoned', reason: 'upload-failed', cleared: { status: 'failed', cause: new Store2BackendFailureError('down') }, cause: refusal() },
            () => answer(),
        )
        const loop = runLoop(kit, db)
        await stopThenTick(loop, db)
        await until(() => seen.clears >= 1, 'the clear', 4000)
        await settle()
        const readsWhenDone = seen.reads
        await settle(1300)
        // The marker still stands on the base reads, yet a page that was replaced never retries the clear.
        expect(seen.clears).toBe(1)
        expect(seen.reads).toBe(readsWhenDone)
        healthy(loop)
    })

    test('guard: a backend failure that is not a too-large refusal is still a counted, retried failure and does not stop the tab', async () => {
        const { db, kit } = await edited()
        const seen = refusingCommitter(kit, { status: 'failed', cause: new Store2BackendFailureError('down') }, () => ({ status: 'nothing' }))
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'retried'
        loop.mark(chaIdOf(db, 0))
        await until(() => seen.commits >= 2, 'a retry', 4000)
        expect(loop.stopCalls).toEqual([])
        expect(loop.tooLargeNotices).toEqual([])
        expect(loop.failures.length).toBeGreaterThanOrEqual(1)
    })
})

describe('the carry rule at the loop: Save mine and bulk passes never write over a base that dropped what they carry', () => {
    const MINUTE = 60 * 1000

    /** The garbage collector's keep set for one manifest, written out here so the rule's own predicate is not the oracle. */
    function keeps(key: CommitKey, manifestKey: string): boolean {
        return key.current?.key === manifestKey || key.retained.some(entry => entry.key === manifestKey) || key.pins.some(pin => pin.key === manifestKey)
    }

    interface RuleWorld {
        db: Database
        live: Database
        kit: Store2Kit
        loop: Loop
        peer: PeerDouble
    }

    async function dropSeedManifest(kit: Store2Kit, edit: (peerDb: Database) => void = () => {}): Promise<void> {
        for (let round = 0; round < 22; round++) {
            kit.clock.advance(6 * MINUTE)
            await peerCommit(kit, (peerDb) => {
                chars(peerDb)[3].personality = `peer ${round}`
                edit(peerDb)
            }, 100 + round)
        }
        expect(keeps(await kit.commitKey(), kit.seeded.manifestKey)).toBe(false)
    }

    async function collect(kit: Store2Kit): Promise<void> {
        const result = await gcPass({ backend: kit.memory, kind: 'tauri', idleReason: () => null })
        expect(result.status).toBe('done')
    }

    function ruleWorld(db: Database, options: Partial<Store2StartOptions> = {}): Promise<RuleWorld> {
        return (async () => {
            const peer = options.peer ?? createPeerDouble('save-mine')
            const kit = await startStore2({ db, ...options, peer })
            const live = clone(db)
            return { db, live, kit, loop: runLoop(kit, live), peer }
        })()
    }

    function coldStubOf(world: RuleWorld, index: number): Entry {
        const source = JSON.parse(JSON.stringify(chars(world.live)[index])) as Entry
        const u = world.kit.seeded.tree.index.entities.get(`${chaIdOf(world.live, index)}#0`) as string
        return buildColdStub(source as unknown as character, u, ['chat-a']) as unknown as Entry
    }

    async function expectNothingWritten(world: RuleWorld, before: CommitKey): Promise<void> {
        const after = await world.kit.commitKey()
        expect(after.current?.key).toBe(before.current?.key)
        expect(after.seq).toBe(before.seq)
        expect(world.loop.state.saved).toBe(0)
        expect(world.loop.failures).toEqual([])
        expect(await checkTree(world.kit.memory, after.current?.key as string)).toMatchObject({ status: 'complete' })
        healthy(world.loop)
    }

    function expectBlockedPrompt(world: RuleWorld, names: string[]): void {
        const asked = world.kit.peer.asked
        expect(asked[0]).toMatchObject({ reason: 'peer-commit', unsaved: true, offers: ['reload', 'save-mine'] })
        expect(asked[1].offers).toEqual(['reload'])
        expect(asked[1]).toMatchObject({ saveMineUnavailable: 'carries', blocked: { names, count: names.length } })
        expect(world.kit.peer.reloads).toBe(1)
    }

    function cyclic(): Entry {
        const value: Entry = {}
        value.self = value
        return value
    }

    test('R1: a skipped saved character that a peer rewrote and the collector swept is not carried by Save mine: nothing is written and the second prompt offers Reload only, naming it', async () => {
        const world = await ruleWorld(clone(buildSmall(4)))
        chars(world.live)[1].personality = cyclic()
        await dropSeedManifest(world.kit, (peerDb) => { chars(peerDb)[1].personality = 'a peer rewrote this' })
        await collect(world.kit)
        const before = await world.kit.commitKey()
        chars(world.live)[0].personality = 'my edit'
        world.loop.mark(chaIdOf(world.live, 0))
        await until(() => world.kit.peer.asked.length >= 2 || world.loop.state.saved >= 1, 'the second prompt or a landed save', 6000)
        expect(world.loop.state.saved).toBe(0)
        await until(() => world.kit.peer.reloads === 1, 'the reload', 4000)
        expectBlockedPrompt(world, ['Small 1'])
        await expectNothingWritten(world, before)
    })

    test('R2: a saved character that a peer deleted is not carried by Save mine either', async () => {
        const world = await ruleWorld(clone(buildSmall(4)))
        chars(world.live)[1].personality = cyclic()
        await dropSeedManifest(world.kit, (peerDb) => { chars(peerDb).splice(1, 1) })
        await collect(world.kit)
        const before = await world.kit.commitKey()
        chars(world.live)[0].personality = 'my edit'
        world.loop.mark(chaIdOf(world.live, 0))
        await until(() => world.kit.peer.asked.length >= 2 || world.loop.state.saved >= 1, 'the second prompt or a landed save', 6000)
        expect(world.loop.state.saved).toBe(0)
        await until(() => world.kit.peer.reloads === 1, 'the reload', 4000)
        expectBlockedPrompt(world, ['Small 1'])
        await expectNothingWritten(world, before)
    })

    test('R3: a cold stub made after the first prompt is caught by the commit-time check: the second prompt offers Reload only', async () => {
        const peer = createPeerDouble('save-mine')
        let release: () => void = () => {}
        peer.hold = new Promise<void>((resolve) => { release = resolve })
        const world = await ruleWorld(clone(buildSmall(4)), { peer })
        await dropSeedManifest(world.kit, (peerDb) => { chars(peerDb)[1].personality = 'a peer rewrote this' })
        await collect(world.kit)
        const before = await world.kit.commitKey()
        chars(world.live)[0].personality = 'my edit'
        world.loop.mark(chaIdOf(world.live, 0))
        await until(() => peer.asked.length === 1, 'the first prompt', 4000)
        expect(peer.asked[0].offers).toEqual(['reload', 'save-mine'])
        chars(world.live)[1] = coldStubOf(world, 1)
        peer.hold = null
        release()
        await until(() => peer.asked.length >= 2 || world.loop.state.saved >= 1, 'the second prompt or a landed save', 6000)
        expect(world.loop.state.saved).toBe(0)
        await until(() => peer.reloads === 1, 'the reload', 6000)
        expectBlockedPrompt(world, ['Small 1'])
        await expectNothingWritten(world, before)
    })

    test('R5: a Save mine that carries nothing over an unnamed base writes the base\'s keep, not the page\'s own that nobody names', async () => {
        const world = await ruleWorld(clone(buildSmall(4)))
        const keepKey = newUnitKey(testEnv(world.kit.clock, 61))
        const keepBytes = encodeUnit(UNIT_TYPE.legacyList, { v: 1, iv: 1, files: [], h: '', l: [], i: { v: 1, u: [], h: '', o: [] } })
        // A copy: the peers' commits are built from the seed tree's own manifest, which must keep no keep.
        const previous = world.kit.context.previous
        const manifest = previous.objects?.manifest
        expect(manifest).toBeDefined()
        if (manifest !== undefined) {
            const kept = structuredClone(manifest)
            kept.fixed.legacyKeep = { unit: refOfFrame(keepKey, keepBytes), v: 1, files: [] }
            previous.objects = { ...previous.objects, manifest: kept }
        }
        await dropSeedManifest(world.kit)
        await collect(world.kit)
        chars(world.live)[0].personality = 'my edit'
        world.loop.mark(chaIdOf(world.live, 0))
        await savedBy(world.loop)
        const key = await world.kit.commitKey()
        const tree = await checkTree(world.kit.memory, key.current?.key as string)
        const stored = readUnit((await world.kit.memory.readUnits([key.current?.key as string])).get(key.current?.key as string) as Uint8Array, UNIT_TYPE.manifest)
        expect(stored.status === 'ok' ? (stored.value.body as Manifest).fixed.legacyKeep : 'unreadable').toBeNull()
        expect(tree.status === 'incomplete' ? tree.missing : []).toEqual([])
        healthy(world.loop)
    })

    test('G2: a Save mine that carries nothing lands over an unnamed base', async () => {
        const world = await ruleWorld(clone(buildSmall(4)))
        await dropSeedManifest(world.kit)
        await collect(world.kit)
        chars(world.live)[0].personality = 'my edit'
        world.loop.mark(chaIdOf(world.live, 0))
        await savedBy(world.loop)
        expect((await world.kit.saved()).characters[0]).toMatchObject({ personality: 'my edit' })
        expect(await checkTree(world.kit.memory, (await world.kit.commitKey()).current?.key as string)).toMatchObject({ status: 'complete' })
        expect(world.kit.peer.asked).toHaveLength(1)
        healthy(world.loop)
    })

    test('G1: a Save mine that carries a cold stub lands while the base still names this page\'s manifest', async () => {
        const world = await ruleWorld(clone(buildSmall(4)))
        chars(world.live)[1] = coldStubOf(world, 1)
        await peerCommit(world.kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
        chars(world.live)[0].personality = 'my edit'
        world.loop.mark(chaIdOf(world.live, 0))
        await savedBy(world.loop)
        expect(world.kit.peer.asked[0]).toMatchObject({ offers: ['reload', 'save-mine'] })
        expect(await checkTree(world.kit.memory, (await world.kit.commitKey()).current?.key as string)).toMatchObject({ status: 'complete' })
        expect(world.kit.peer.asked).toHaveLength(1)
        healthy(world.loop)
    })

    describe('a module stub (the real list derivation makes it eligible)', () => {
        function moduleSeed(): Database {
            const modules = [
                { id: 'm0', name: 'Zero', description: 'first', assets: [] },
                { id: 'm1', name: 'One', description: 'plain', assets: [] },
                { id: 'm2', name: 'Two', description: 'third' },
            ]
            return asDatabase({ ...(clone(buildSmall(4)) as unknown as Obj), modules })
        }

        function mintModuleStub(world: RuleWorld): void {
            const entry = world.kit.seeded.tree.index.objects?.moduleIndex?.entries[1]
            expect(entry).toBeDefined()
            if (entry !== undefined) {
                ;(world.live.modules as unknown as Entry[])[1] = moduleStubOf(entry) as Entry
            }
        }

        test('R6: a module stub made after the first prompt is caught at commit time and named by its module', async () => {
            const peer = createPeerDouble('save-mine')
            let release: () => void = () => {}
            peer.hold = new Promise<void>((resolve) => { release = resolve })
            const world = await ruleWorld(moduleSeed(), { peer, lists: createListDerivation() })
            await dropSeedManifest(world.kit)
            const before = await world.kit.commitKey()
            chars(world.live)[0].personality = 'my edit'
            world.loop.mark(chaIdOf(world.live, 0))
            await until(() => peer.asked.length === 1, 'the first prompt', 4000)
            mintModuleStub(world)
            peer.hold = null
            release()
            await until(() => peer.asked.length >= 2 || world.loop.state.saved >= 1, 'the second prompt or a landed save', 6000)
            expect(world.loop.state.saved).toBe(0)
            await until(() => peer.reloads === 1, 'the reload', 6000)
            expectBlockedPrompt(world, ['One'])
            await expectNothingWritten(world, before)
        })

        test('G13: the same module stub is carried by a Save mine over a base that names this page\'s manifest', async () => {
            const world = await ruleWorld(moduleSeed(), { lists: createListDerivation() })
            mintModuleStub(world)
            await peerCommit(world.kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
            chars(world.live)[0].personality = 'my edit'
            world.loop.mark(chaIdOf(world.live, 0))
            await savedBy(world.loop)
            expect(await checkTree(world.kit.memory, (await world.kit.commitKey()).current?.key as string)).toMatchObject({ status: 'complete' })
            healthy(world.loop)
        })
    })

    describe('after a refused Save mine, a newer commit decides whether Save mine is offered again', () => {
        async function refusedWorld(): Promise<RuleWorld> {
            const world = await ruleWorld(clone(buildSmall(4)))
            chars(world.live)[1].personality = cyclic()
            await dropSeedManifest(world.kit, (peerDb) => { chars(peerDb)[1].personality = 'a peer rewrote this' })
            await collect(world.kit)
            return world
        }

        /** The second question is answered by a peer commit and a throw, which asks the question again over the newer park. */
        function interveneOnSecondQuestion(world: RuleWorld, intervene: () => Promise<void>): void {
            const answer = world.peer.decide.bind(world.peer)
            let calls = 0
            world.peer.decide = async (prompt) => {
                calls += 1
                if (calls === 2) {
                    world.peer.asked.push(prompt)
                    await intervene()
                    world.loop.state.peerHeard = true
                    throw new Error('Asked again after a newer commit.')
                }
                return answer(prompt)
            }
        }

        test('R17: a newer peer commit that still does not name this page\'s manifest keeps Reload only, with the same blocked items, and asks again', async () => {
            const world = await refusedWorld()
            interveneOnSecondQuestion(world, async () => {
                world.kit.clock.advance(6 * MINUTE)
                await peerCommit(world.kit, (peerDb) => { chars(peerDb)[3].personality = 'a newer peer edit' }, 900)
            })
            chars(world.live)[0].personality = 'my edit'
            world.loop.mark(chaIdOf(world.live, 0))
            await until(() => world.peer.asked.length >= 3 || world.loop.state.saved >= 1, 'the third prompt or a landed save', 8000)
            expect(world.loop.state.saved).toBe(0)
            expect(world.peer.asked[2].offers).toEqual(['reload'])
            expect(world.peer.asked[2]).toMatchObject({ saveMineUnavailable: 'carries', blocked: { names: ['Small 1'], count: 1 } })
            expect(world.loop.state.saved).toBe(0)
            healthy(world.loop)
        })

        test('G12: a commit key that names this page\'s manifest again offers Save mine again and drops the blocked items', async () => {
            const world = await refusedWorld()
            interveneOnSecondQuestion(world, async () => {
                // The hand-built key only names the manifest; its units were collected, so the third question is answered with Reload.
                world.peer.answer = 'reload'
                const key = await world.kit.commitKey()
                const named = nextCommitKey(key, { pins: [...key.pins, { key: world.kit.seeded.manifestKey, reason: 'named again' }] }, testEnv(world.kit.clock, 901))
                const read = await world.kit.memory.readCommit()
                await world.kit.memory.casCommit(read.token, encodeUnit(UNIT_TYPE.commit, named))
            })
            chars(world.live)[0].personality = 'my edit'
            world.loop.mark(chaIdOf(world.live, 0))
            await until(() => world.peer.asked.length >= 3 || world.loop.state.saved >= 1, 'the third prompt or a landed save', 8000)
            expect(world.loop.state.saved).toBe(0)
            expect(world.peer.asked[2].offers).toEqual(['reload', 'save-mine'])
            expect(world.peer.asked[2].blocked).toBeUndefined()
            healthy(world.loop)
        })
    })

    describe('a bulk pass overtaken by a peer commit that does not name its manifest', () => {
        const BULK_ROWS = 80

        interface BulkWorld extends RuleWorld {
            armed: { value: boolean }
        }

        /** The peer drops this page's manifest during the first unit upload; with `failClear`, the second compare-and-write after that (the refusal's own-marker clear) fails. */
        async function bulkWorld(failClear: boolean): Promise<BulkWorld> {
            const db = clone(buildSmall(BULK_ROWS))
            const armed = { value: false }
            let fired = false
            let casAfterFire = 0
            const holder: { kit: Store2Kit | null } = { kit: null }
            const peer = createPeerDouble('reload')
            const kit = await startStore2({
                db,
                peer,
                hooks: {
                    before: async (name) => {
                        if (!armed.value || holder.kit === null) {
                            return
                        }
                        if (name === 'putUnit' && !fired) {
                            fired = true
                            await dropSeedManifest(holder.kit)
                        }
                        if (failClear && fired && name === 'casCommit') {
                            casAfterFire += 1
                            if (casAfterFire === 2) {
                                throw new Store2BackendFailureError('Injected: the own-marker clear did not land.')
                            }
                        }
                    },
                },
            })
            holder.kit = kit
            return { db, live: db, kit, loop: runLoop(kit, db), peer, armed }
        }

        function editEverything(world: BulkWorld): void {
            for (const entry of chars(world.live)) {
                entry.personality = `${String(entry.personality)} edited`
            }
            world.loop.reloadFlag.state = true
            world.armed.value = true
            world.loop.due()
        }

        test('R4: the final write is refused, the peer\'s commit stands, no marker remains and the page parks with the ordinary prompt', async () => {
            const world = await bulkWorld(false)
            editEverything(world)
            await until(() => world.peer.asked.length >= 1 || world.loop.state.saved >= 1, 'the prompt or a landed save', 20000)
            expect(world.loop.state.saved).toBe(0)
            const key = await world.kit.commitKey()
            expect(world.peer.asked[0]).toMatchObject({ reason: 'peer-commit', unsaved: true, offers: ['reload', 'save-mine'] })
            expect(world.peer.asked[0].blocked).toBeUndefined()
            expect(key.staging).toBeNull()
            expect(keeps(key, world.kit.seeded.manifestKey)).toBe(false)
            expect(world.loop.state.saved).toBe(0)
            expect(world.loop.failures).toEqual([])
            expect(await checkTree(world.kit.memory, key.current?.key as string)).toMatchObject({ status: 'complete' })
            healthy(world.loop)
        })

        test('R18: when the own-marker clear of the refusal does not land, the parked loop releases the marker on its next iteration', async () => {
            const world = await bulkWorld(true)
            editEverything(world)
            await until(() => world.peer.asked.length >= 1 || world.loop.state.saved >= 1, 'the prompt or a landed save', 20000)
            expect(world.loop.state.saved).toBe(0)
            await until(async () => (await world.kit.commitKey()).staging === null, 'the marker released while parked', 8000)
            expect(world.peer.asked).toHaveLength(1)
            expect(world.loop.state.saved).toBe(0)
            healthy(world.loop)
        })
    })
})

describe('a commit that did not land may have left this page load\'s own bulk marker, so the next park or stop releases it', () => {
    const REFUSED_BYTES = 3 * 1024 * 1024
    const refusal = () => new Store2PayloadTooLargeError('The Node server answered 413.', 'store2/example', REFUSED_BYTES, UNIT_TYPE.chatChunk)
    const down = () => new Store2BackendFailureError('down')
    const settle = (ms = 150) => new Promise<void>((resolve) => setTimeout(resolve, ms))

    type ExitScript = (attempt: number, real: Committer, request: CommitRequest) => Promise<CommitResult>

    interface ExitOptions {
        /** A peer's commit lands inside the first commit call, before its scripted result. */
        peerFirst: boolean
        /** Whose marker the overlaid reads show: this page's from the first commit on, a peer's from the start, or none. */
        marker: 'own' | 'peer' | 'none'
    }

    interface ExitWorld {
        db: Database
        kit: Store2Kit
        loop: Loop
        seen: { commits: number, clears: number }
        markerOwner(): Promise<string | null>
    }

    /**
     * The kit's committer whose commits answer `script` and whose commit-key reads overlay a bulk marker, as a bulk that
     * exited after its marker landed leaves one. A scripted `abandonClear` counts itself and removes the overlay.
     */
    async function exitWorld(script: ExitScript, options: ExitOptions): Promise<ExitWorld> {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db, peer: createPeerDouble('reload') })
        const real = kit.committer
        const seen = { commits: 0, clears: 0 }
        const standing = { value: options.marker === 'peer' }
        const overlayOwner = options.marker === 'peer' ? 'peer-page' : real.owner
        const scripted: Committer = {
            ...real,
            async readCommit() {
                const read = await real.readCommit()
                const parsed = classifyCommitRead(read)
                if (!standing.value || parsed.status !== 'parsed') {
                    return read
                }
                const marked: CommitKey = { ...parsed.value, staging: { owner: overlayOwner, prefix: 'store2/g-0000000000000001-', startedAt: 1, label: 'bulk' } }
                return { ...read, bytes: encodeUnit(UNIT_TYPE.commit, marked) }
            },
            async commit(_read: Store2Read, request: CommitRequest) {
                seen.commits += 1
                if (seen.commits === 1) {
                    if (options.peerFirst) {
                        await peerCommit(kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
                    }
                    standing.value = standing.value || options.marker === 'own'
                }
                return script(seen.commits, real, request)
            },
            async abandonClear() {
                seen.clears += 1
                standing.value = false
                return { status: 'nothing' }
            },
        }
        kit.context.session = { ...kit.context.session, committer: scripted }
        const loop = runLoop(kit, db)
        chars(db)[0].personality = 'my edit'
        loop.mark(chaIdOf(db, 0))
        async function markerOwner(): Promise<string | null> {
            const parsed = classifyCommitRead(await scripted.readCommit())
            return parsed.status === 'parsed' ? (parsed.value.staging?.owner ?? null) : null
        }
        return { db, kit, loop, seen, markerOwner }
    }

    const unexpected: ExitScript = async (attempt) => {
        throw new Error(`Unexpected commit #${attempt}.`)
    }

    test.each([
        ['abandoned upload-failed with a backend cause and a failed clear', async (): Promise<CommitResult> => ({ status: 'abandoned', reason: 'upload-failed', cleared: { status: 'failed', cause: down() }, cause: down() })],
        ['abandoned rejudge-exhausted with no cause and a failed clear', async (): Promise<CommitResult> => ({ status: 'abandoned', reason: 'rejudge-exhausted', cleared: { status: 'failed', cause: down() } })],
        ['refused bad-unit-set with a failed clear', async (): Promise<CommitResult> => ({ status: 'refused', reason: 'bad-unit-set', detail: 'x', cleared: { status: 'failed', cause: down() } })],
        ['conflict', async (_attempt: number, real: Committer): Promise<CommitResult> => ({ status: 'conflict', current: await real.readCommit() })],
        ['unknown', async (): Promise<CommitResult> => ({ status: 'unknown', cause: new Store2UnknownOutcomeError('lost') })],
        ['failed', async (): Promise<CommitResult> => ({ status: 'failed', cause: down() })],
        ['a thrown Store2BulkAbortError', async (): Promise<CommitResult> => {
            throw new Store2BulkAbortError(new TypeError('x'), { status: 'failed', cause: down() })
        }],
        ['a thrown plain error', async (): Promise<CommitResult> => {
            throw new TypeError('x')
        }],
    ] as Array<[string, (attempt: number, real: Committer) => Promise<CommitResult>]>)('a bulk exit by %s, then a park, releases the own marker while parked', async (_name, first) => {
        const world = await exitWorld((attempt, real, request) => attempt === 1 ? first(attempt, real) : unexpected(attempt, real, request), { peerFirst: true, marker: 'own' })
        await until(() => world.seen.clears >= 1, 'the release while parked', 6000)
        await until(() => world.kit.peer.asked.length >= 1, 'the park prompt', 6000)
        expect(world.seen.commits).toBe(1)
        expect(await world.markerOwner()).toBeNull()
    })

    test('an own marker leaked by an exit is still released on a later park when an ordinary commit landed in between', async () => {
        const world = await exitWorld(async (attempt, real, request) => {
            if (attempt === 1) {
                return { status: 'abandoned', reason: 'rejudge-exhausted', cleared: { status: 'failed', cause: down() } }
            }
            if (attempt === 2) {
                return real.commit(await real.readCommit(), request)
            }
            throw new Error(`Unexpected commit #${attempt}.`)
        }, { peerFirst: false, marker: 'own' })
        await until(() => world.loop.state.saved >= 1, 'the ordinary commit that landed after the exit', 6000)
        expect(world.seen.clears).toBe(0)
        await peerCommit(world.kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' })
        chars(world.db)[0].personality = 'my second edit'
        world.loop.mark(chaIdOf(world.db, 0))
        await until(() => world.seen.clears >= 1, 'the release while parked', 6000)
        await until(() => world.kit.peer.asked.length >= 1, 'the park prompt', 6000)
        expect(world.seen.commits).toBe(2)
        expect(await world.markerOwner()).toBeNull()
    })

    test('an own marker left by an abandoned bulk is released by the stop of a later too-large commit that cleared nothing', async () => {
        const world = await exitWorld(async (attempt) => {
            if (attempt === 1) {
                return { status: 'abandoned', reason: 'upload-failed', cleared: { status: 'failed', cause: down() }, cause: down() }
            }
            return { status: 'failed', cause: refusal() }
        }, { peerFirst: false, marker: 'own' })
        await until(() => world.loop.stopCalls.length >= 1, 'the stop', 8000)
        await until(() => world.seen.clears >= 1, 'the release while stopped', 6000)
        expect(world.seen.commits).toBe(2)
        expect(await world.markerOwner()).toBeNull()
    })

    test('guard: a non-committed exit with no marker standing releases nothing and writes nothing', async () => {
        const world = await exitWorld((attempt, real, request) => attempt === 1 ? Promise.resolve({ status: 'failed', cause: down() }) : unexpected(attempt, real, request), { peerFirst: true, marker: 'none' })
        await until(() => world.kit.peer.asked.length >= 1, 'the park prompt', 6000)
        await settle()
        expect(world.seen.clears).toBe(0)
        expect(await world.markerOwner()).toBeNull()
    })

    test('guard: a non-committed exit with a peer\'s marker standing never clears it', async () => {
        const world = await exitWorld((attempt, real, request) => attempt === 1 ? Promise.resolve({ status: 'failed', cause: down() }) : unexpected(attempt, real, request), { peerFirst: true, marker: 'peer' })
        await until(() => world.kit.peer.asked.length >= 1, 'the park prompt', 6000)
        await settle()
        expect(world.seen.clears).toBe(0)
        expect(await world.markerOwner()).toBe('peer-page')
    })

    describe('through the real committer', () => {
        const BULK_ROWS = 80

        interface RealBulkWorld {
            kit: Store2Kit
            loop: Loop
            peerKeys: CommitKey[]
        }

        /** The hooks see every backend call of the kit's committer once armed; `peerCommit` writes outside them. */
        async function realBulkWorld(make: (world: { kit: () => Store2Kit, armed: () => boolean, peer: () => Promise<void> }) => Hooks): Promise<RealBulkWorld> {
            const db = clone(buildSmall(BULK_ROWS))
            const holder: { kit: Store2Kit | null } = { kit: null }
            const armed = { value: false }
            const peerKeys: CommitKey[] = []
            const kit = await startStore2({
                db,
                peer: createPeerDouble('reload'),
                hooks: make({
                    kit: () => holder.kit as Store2Kit,
                    armed: () => armed.value,
                    peer: async () => {
                        peerKeys.push(await peerCommit(holder.kit as Store2Kit, (peerDb) => { chars(peerDb)[3].personality = 'the peer edit' }))
                    },
                }),
            })
            holder.kit = kit
            const loop = runLoop(kit, db)
            for (const entry of chars(db)) {
                entry.personality = `${String(entry.personality)} edited`
            }
            loop.reloadFlag.state = true
            armed.value = true
            loop.due()
            return { kit, loop, peerKeys }
        }

        async function expectReleasedWhileParked(world: RealBulkWorld): Promise<void> {
            await until(() => world.kit.peer.asked.length >= 1 || world.loop.state.saved >= 1, 'the prompt or a landed save', 20000)
            await until(async () => (await world.kit.commitKey()).staging === null, 'the marker released while parked', 8000)
            expect(world.kit.peer.asked).toHaveLength(1)
            expect(world.loop.state.saved).toBe(0)
            expect((await world.kit.commitKey()).current?.key).toBe(world.peerKeys[0].current?.key)
            healthy(world.loop)
        }

        test('a unit upload that throws a plain error while the own-marker clear fails, with a peer commit landing in the clear, ends parked with the marker released', async () => {
            let fired = false
            let cleared = false
            const world = await realBulkWorld(({ armed, peer }) => ({
                before: async (name) => {
                    if (!armed()) {
                        return
                    }
                    if (name === 'putUnit' && !fired) {
                        fired = true
                        throw new TypeError('x')
                    }
                    if (name === 'casCommit' && fired && !cleared) {
                        cleared = true
                        await peer()
                        throw new Store2BackendFailureError('Injected: the own-marker clear did not land.')
                    }
                },
            }))
            await expectReleasedWhileParked(world)
        })

        test('a peer commit landing right after the marker makes the bulk conflict, and the parked page releases its marker', async () => {
            let fired = false
            const world = await realBulkWorld(({ armed, peer }) => ({
                after: async (name) => {
                    if (armed() && name === 'casCommit' && !fired) {
                        fired = true
                        await peer()
                    }
                },
            }))
            await expectReleasedWhileParked(world)
        })

        test('a failed read after the marker leaves it unknown, and the parked page releases its marker', async () => {
            let markerLanded = false
            let fired = false
            const world = await realBulkWorld(({ armed, peer }) => ({
                after: (name) => {
                    if (armed() && name === 'casCommit') {
                        markerLanded = true
                    }
                },
                before: async (name) => {
                    if (armed() && name === 'readCommit' && markerLanded && !fired) {
                        fired = true
                        await peer()
                        throw new Store2BackendFailureError('Injected: the read after the marker failed.')
                    }
                },
            }))
            await expectReleasedWhileParked(world)
            expect(world.loop.failures.length).toBeGreaterThanOrEqual(1)
        })

        test('a failed reread of the final write after a peer commit leaves the marker, and the parked page releases it', async () => {
            let fired = false
            let finalWrite = false
            let readFailed = false
            const world = await realBulkWorld(({ armed, peer }) => ({
                before: async (name) => {
                    if (!armed()) {
                        return
                    }
                    if (name === 'putUnit' && !fired) {
                        fired = true
                        await peer()
                    } else if (name === 'casCommit' && fired && !finalWrite) {
                        finalWrite = true
                    } else if (name === 'readCommit' && finalWrite && !readFailed) {
                        readFailed = true
                        throw new Store2BackendFailureError('Injected: the reread of the final write failed.')
                    }
                },
            }))
            await expectReleasedWhileParked(world)
        })
    })
})

describe('a manifest-only change commits (CHORE-780)', () => {
    const settle = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

    /** Real list derivation: the fake one puts the list lengths into a unit, which hides a change that touches only the manifest. */
    function profile(): Database {
        const db = clone(buildSmall(2)) as unknown as Obj
        db.taskPresets = [{ name: 'T0', prompt: 'a' }, { name: 'T1', prompt: 'b' }]
        db.botPresetsId = 0
        return db as unknown as Database
    }

    const taskPresetsOf = async (loop: Loop) => (((await loop.kit.saved()) as unknown as Obj).taskPresets ?? []) as unknown[]

    // T10, reproducer: the base reports the pass saved with no write and the stored plugins stay at 3.
    test('T10 a marked plugin removal is written by the next pass', async () => {
        const db = profile()
        const loop = await startLoop(db, { lists: createListDerivation() })
        ;((db as unknown as Obj).plugins as unknown[]).pop()
        loop.tracker.plugins = true
        loop.due()
        await savedBy(loop)
        expect((((await loop.kit.saved()) as unknown as Obj).plugins as unknown[]).length).toBe(2)
        expect(loop.kit.counted.writeCalls()).toBeGreaterThan(0)
        healthy(loop)
    })

    // T11, reproducer: with no mark the module-due idle tick is the only path; the base never lands the removal.
    test('T11 an idle tick with no mark lands a task preset removal and then writes nothing more', async () => {
        const db = profile()
        const loop = await startLoop(db, { lists: createListDerivation(), stubs: [], idleNet: { intervalMs: 1, moduleIntervalMs: 1, quiet: null } })
        ;(db as unknown as Obj).taskPresets = []
        await until(async () => (await taskPresetsOf(loop)).length === 0, 'the removal landed', 4000)
        const written = loop.kit.counted.writeCalls()
        await settle(150)
        expect(loop.kit.counted.writeCalls()).toBe(written)
        healthy(loop)
    })

    // T12a and T12b, guards (pass before and after): an unedited profile commits nothing, on every tick the net plans.
    test.each<[string, Store2StartOptions['idleNet'], boolean]>([
        ['T12a quiet:null', { intervalMs: 1, moduleIntervalMs: 1, quiet: null }, false],
        ['T12a quiet:null, boot-read previous', { intervalMs: 1, moduleIntervalMs: 1, quiet: null }, true],
        ['T12b default quiet', { intervalMs: 1, moduleIntervalMs: 1 }, false],
        ['T12b default quiet, boot-read previous', { intervalMs: 1, moduleIntervalMs: 1 }, true],
    ])('%s: an unedited profile is never written', async (_name, idleNet, bootRead) => {
        const loop = await startLoop(profile(), { lists: createListDerivation(), idleNet, ...(bootRead ? { stubs: [] } : {}) })
        await settle(150)
        expect(loop.kit.counted.writeCalls()).toBe(0)
        expect(loop.state.saved).toBe(0)
        healthy(loop)
    })
})

describe('blockedOf and stubNamesOf: the items a prompt names', () => {
    const carried = (owners: Array<[string, string]>, modules: string[], units: number) => ({
        carried: { units, owners: new Map(owners), modules },
    })

    test('blockedOf names the plan\'s owners then its modules, and counts them', () => {
        expect(blockedOf(carried([['c1', 'Alice'], ['c2', 'Bob']], ['Mod'], 40))).toEqual({ names: ['Alice', 'Bob', 'Mod'], count: 3 })
    })

    test('blockedOf with nothing named falls back to the carried unit count, never zero', () => {
        expect(blockedOf(carried([], [], 5))).toEqual({ names: [], count: 5 })
    })

    test('stubNamesOf names cold stubs and module stubs by name, else by id, and counts every one', () => {
        const db = {
            characters: [{ chaId: 'c1', name: 'Alice', coldstorage: 'u1' }, { chaId: 'c2', name: 'Full' }, { chaId: 'c3', name: '', coldstorage: 'u3' }],
            modules: [{ id: 'm1', name: 'Mod', [MODULE_STUB_KEY]: MODULE_STUB_VALUE }, { id: 'm2', name: 'Loaded' }, { id: 'm3', [MODULE_STUB_KEY]: MODULE_STUB_VALUE }],
        } as unknown as Database
        expect(stubNamesOf(db)).toEqual({ names: ['Alice', 'c3', 'Mod', 'm3'], count: 4 })
    })

    test('stubNamesOf counts a stub with no usable name and does not throw on odd slots', () => {
        const db = { characters: [null, 3, { coldstorage: 'u' }], modules: 'none' } as unknown as Database
        expect(stubNamesOf(db)).toEqual({ names: [''], count: 1 })
    })
})

describe('takeStore2Snapshot: the save evidence travels with the marks of a pass', () => {
    function snapshotOf(tracker: toSaveType) {
        return takeStore2Snapshot({ tracker, reloadFlag: { state: false }, snapshotTaken: () => {} })
    }
    function trackerWith(evidence?: Map<string, 'view' | 'content'>, evidenceTainted?: boolean): toSaveType {
        return {
            character: ['front', 'other'], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false,
            pluginCustomStorage: false, evidence, evidenceTainted,
        }
    }

    test('the snapshot holds a copy of the evidence and the taint, and the live tracker restarts empty and untainted', () => {
        const live = trackerWith(new Map([['front', 'view'], ['other', 'content']]), true)
        const liveLedger = live.evidence

        const { toSave } = snapshotOf(live)

        expect([...toSave.evidence!]).toEqual([['front', 'view'], ['other', 'content']])
        expect(toSave.evidence).not.toBe(liveLedger)
        expect(toSave.evidenceTainted).toBe(true)
        expect(live.evidence?.size).toBe(0)
        expect(live.evidence).not.toBe(liveLedger)
        expect(live.evidenceTainted).toBe(false)
        expect(live.character).toEqual(['front'])
    })

    test('a tracker that never had evidence yields an empty ledger and no taint', () => {
        const { toSave } = snapshotOf(trackerWith())
        expect(toSave.evidence?.size).toBe(0)
        expect(toSave.evidenceTainted).toBe(false)
    })

    test('marks made after the snapshot land in the fresh ledger, not the snapshot', () => {
        const live = trackerWith(new Map([['front', 'view']]))
        const { toSave } = snapshotOf(live)
        live.evidence!.set('late', 'content')
        expect(toSave.evidence?.has('late')).toBe(false)
    })

    test('T10 the window bookkeeping: the snapshot hands over the previous sticky front and its window number, and the live tracker moves on', () => {
        const live = trackerWith()
        live.stickyFront = 'previous'
        live.epoch = 3
        const ended = newRunCover({})
        ended.endedAt = 3
        const alive = newRunCover({})
        live.covers = [ended, alive]

        const { toSave } = snapshotOf(live)

        expect(toSave.stickyFront).toBe('previous')
        expect(toSave.epoch).toBe(3)
        expect(toSave.covers).toEqual([ended, alive])
        expect(live.stickyFront).toBe('front')
        expect(live.epoch).toBe(4)
        // A run that ended in the window is seen by this snapshot and dropped after it.
        expect(live.covers).toEqual([alive])
    })

    test('T10 the chat ledger: the snapshot holds a copy, and the live tracker restarts with an empty one', () => {
        const keyA = {}
        const keyB = {}
        const live = trackerWith(new Map([['front', 'content'], ['other', 'content']]))
        live.chats = new Map<string, ChatLedgerEntry>([['front', new Set([keyA, keyB])], ['other', WHOLE]])
        const liveLedger = live.chats

        const { toSave } = snapshotOf(live)

        expect([...toSave.chats!.keys()]).toEqual(['front', 'other'])
        expect([...(toSave.chats!.get('front') as Set<object>)]).toEqual([keyA, keyB])
        expect(toSave.chats!.get('other')).toBe(WHOLE)
        expect(toSave.chats).not.toBe(liveLedger)
        expect(live.chats.size).toBe(0)
        expect(live.chats).not.toBe(liveLedger)
        // A note made after the snapshot lands in the live ledger only.
        live.chats.set('late', WHOLE)
        expect(toSave.chats!.has('late')).toBe(false)
    })

    test('T10 a tracker that never had a chat ledger yields an empty one', () => {
        const live = trackerWith()
        const { toSave } = snapshotOf(live)
        expect(toSave.chats?.size).toBe(0)
        expect(live.chats?.size).toBe(0)
    })
    test('T10 a tracker with no window state starts at window 0, and an empty tracker has no sticky front', () => {
        const fresh = trackerWith()
        fresh.character = []
        const { toSave } = snapshotOf(fresh)
        expect(toSave.stickyFront).toBeUndefined()
        expect(toSave.epoch).toBe(0)
        expect(toSave.covers).toEqual([])
        expect(fresh.stickyFront).toBeUndefined()
        expect(fresh.epoch).toBe(1)
        expect(fresh.covers).toEqual([])
    })
})

describe('the view path at the loop: which marks reach the encoder as view-only (MC-9261)', () => {
    interface Watched {
        loop: Loop
        requests: SavePassRequest[]
        plans: SavePlan[]
        live: Database
        /** The next plan throws once. */
        failNext: boolean
    }

    /** A loop over the carried encoder, which records every request it plans and every plan it makes. */
    async function watched(lists?: ListDerivation): Promise<Watched> {
        const db = clone(buildSmall(4))
        const kit = await startStore2({ db, ...(lists === undefined ? {} : { lists }) })
        const real = createSaveEncoder({ previous: kit.context.previous, lists: kit.context.lists, env: kit.context.env })
        const requests: SavePassRequest[] = []
        const plans: SavePlan[] = []
        const spy = Object.create(real) as typeof real
        const w = { requests, plans, failNext: false } as Pick<Watched, 'requests' | 'plans' | 'failNext'>
        spy.plan = async (planned, request) => {
            if (w.failNext) {
                w.failNext = false
                throw new Error('plan refused')
            }
            requests.push(request)
            const plan = await real.plan(planned, request)
            plans.push(plan)
            return plan
        }
        kit.context.encoder = spy
        const live = clone(db)
        return Object.assign(w, { loop: runLoop(kit, live), live })
    }

    /** A content pass that changes the character, so that it lands and records the character's basis. */
    async function warm(w: Watched, chaId: string): Promise<void> {
        const slot = chars(w.live).find(one => one.chaId === chaId)
        if (slot === undefined) {
            throw new Error('no such character')
        }
        slot.personality = 'warm edit'
        w.loop.tracker.evidence = new Map([[chaId, 'content']])
        w.loop.mark(chaId)
        await savedBy(w.loop, w.loop.state.saved + 1)
    }

    async function nextPass(w: Watched, chaId: string, evidence: 'view' | 'content', tainted = false): Promise<SavePassRequest> {
        const before = w.requests.length
        w.loop.tracker.evidence = new Map([[chaId, evidence]])
        w.loop.tracker.evidenceTainted = tainted
        w.loop.mark(chaId)
        await savedBy(w.loop, w.loop.state.saved + 1)
        return w.requests[before]
    }

    test('T16: a view mark of a trusted hook reaches the encoder as view-only and not as marked, and the pass writes it from its entry', async () => {
        const w = await watched()
        const chaId = chaIdOf(w.live, 1)
        await warm(w, chaId)
        chars(w.live)[1].chatPage = 1
        const request = await nextPass(w, chaId, 'view')
        expect([...request.viewOnly ?? []]).toEqual([chaId])
        expect(request.marked.has(chaId)).toBe(false)
        expect(request.viewBasisReset).toBeUndefined()
        expect(w.plans[w.plans.length - 1].viewed).toEqual([chaId])
        expect((await w.loop.kit.saved()).characters[1]).toMatchObject({ chatPage: 1 })
        healthy(w.loop)
    })

    test('T20: a viewed character is listed but never reported as encoded', async () => {
        const w = await watched()
        const chaId = chaIdOf(w.live, 1)
        await warm(w, chaId)
        chars(w.live)[1].chatPage = 1
        await nextPass(w, chaId, 'view')
        const commit = w.loop.commits[w.loop.commits.length - 1]
        expect(commit.listed?.has(chaId)).toBe(true)
        expect(commit.encoded.has(chaId)).toBe(false)
        expect(commit.skipped.has(chaId)).toBe(false)
    })

    test('a content mark is a plain mark', async () => {
        const w = await watched()
        const chaId = chaIdOf(w.live, 1)
        await warm(w, chaId)
        chars(w.live)[1].chatPage = 1
        const request = await nextPass(w, chaId, 'content')
        expect(request.viewOnly).toBeUndefined()
        expect(request.marked.has(chaId)).toBe(true)
    })

    test('a mark with no evidence at all is a plain mark', async () => {
        const w = await watched()
        const chaId = chaIdOf(w.live, 1)
        await warm(w, chaId)
        w.loop.tracker.evidence = new Map()
        w.loop.mark(chaId)
        const before = w.requests.length
        await savedBy(w.loop, w.loop.state.saved + 1)
        expect(w.requests[before].viewOnly).toBeUndefined()
        expect(w.requests[before].marked.has(chaId)).toBe(true)
    })

    test('a hook that is not trusted gives no view-only mark', async () => {
        const w = await watched()
        const chaId = chaIdOf(w.live, 1)
        await warm(w, chaId)
        w.loop.viewTrusted = false
        chars(w.live)[1].chatPage = 1
        const request = await nextPass(w, chaId, 'view')
        expect(request.viewOnly).toBeUndefined()
        expect(request.marked.has(chaId)).toBe(true)
    })

    test('a tainted snapshot gives no view-only mark and asks the encoder to drop its basis', async () => {
        const w = await watched()
        const chaId = chaIdOf(w.live, 1)
        await warm(w, chaId)
        chars(w.live)[1].chatPage = 1
        const request = await nextPass(w, chaId, 'view', true)
        expect(request.viewOnly).toBeUndefined()
        expect(request.marked.has(chaId)).toBe(true)
        expect(request.viewBasisReset).toBe(true)
        expect(w.plans[w.plans.length - 1].viewed).toEqual([])
    })

    test('a full-reload pass gives no view-only mark', async () => {
        const w = await watched()
        const chaId = chaIdOf(w.live, 1)
        await warm(w, chaId)
        w.loop.reloadFlag.state = true
        const request = await nextPass(w, chaId, 'view')
        expect(request.whole).toBe(true)
        expect(request.viewOnly).toBeUndefined()
        expect(request.marked.has(chaId)).toBe(true)
    })

    test('a character that cannot be saved now is marked, never view-only', async () => {
        const w = await watched()
        const chaId = chaIdOf(w.live, 1)
        await warm(w, chaId)
        const cyclic: Entry = {}
        cyclic.self = cyclic
        chars(w.live)[1].personality = cyclic
        await nextPass(w, chaId, 'content')
        expect(w.loop.unsavableCalls.length).toBeGreaterThan(0)
        const request = await nextPass(w, chaId, 'view')
        expect(request.viewOnly).toBeUndefined()
        expect(request.marked.has(chaId)).toBe(true)
    })

    test('a pass whose plan failed is retried, and the retry writes the view change', async () => {
        const w = await watched()
        const chaId = chaIdOf(w.live, 1)
        await warm(w, chaId)
        chars(w.live)[1].chatPage = 1
        w.failNext = true
        w.loop.tracker.evidence = new Map([[chaId, 'view']])
        w.loop.tracker.evidenceTainted = true
        w.loop.mark(chaId)
        await savedBy(w.loop, w.loop.state.saved + 1)
        expect(w.loop.failures.length).toBeGreaterThan(0)
        expect((await w.loop.kit.saved()).characters[1]).toMatchObject({ chatPage: 1 })
    })

    describe('the sticky front: a mark with no evidence that the effect tree covers is carried (T13)', () => {
        // The run records are built by the tree's own counter rules over the live character object, as the real tree
        // leaves them for a character whose effects all ran cleanly before the window. Labels: reproducer where a row
        // fails on the base (a no-evidence mark is a plain mark there), guard where it passes before and after.

        /** A sealed run over `slot` with a closed family for each of its chats, all ready from window 0. */
        function coverOf(slot: Entry): RunCover {
            const run = newRunCover(slot)
            run.sealed = true
            for (const chat of (Array.isArray(slot.chats) ? slot.chats : []) as object[]) {
                const family = newFamilyCover()
                openCounter(family)
                closeCounter(family, 0)
                run.families.set(chat, family)
            }
            openCounter(run)
            closeCounter(run, 0)
            return run
        }

        /** One pass over a window in which only the sticky front's id is marked, after the character was written once. */
        async function stickyPass(w: Watched, chaId: string, options: {
            stickyFront?: string, evidence?: Map<string, 'view' | 'content'>, tainted?: boolean, cover?: (run: RunCover, slot: Entry) => RunCover[], warmed?: boolean,
        } = {}): Promise<SavePassRequest> {
            if (options.warmed !== true) {
                await warm(w, chaId)
            }
            const slot = chars(w.live).find(one => one.chaId === chaId)!
            const run = coverOf(slot)
            const tracker = w.loop.tracker
            tracker.stickyFront = options.stickyFront ?? chaId
            tracker.epoch = 2
            tracker.covers = options.cover?.(run, slot) ?? [run]
            tracker.evidence = options.evidence ?? new Map()
            tracker.evidenceTainted = options.tainted === true
            const before = w.requests.length
            w.loop.mark(chaId)
            await until(() => w.requests.length > before, 'the pass to be planned', 4000)
            return w.requests[before]
        }

        test('reproducer: the covered sticky front with no evidence is carried: named by no mark', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            const request = await stickyPass(w, chaId)
            expect(request.marked.has(chaId)).toBe(false)
            expect(request.viewOnly).toBeUndefined()
        })

        test('guard: a mark that is not the sticky front is a plain mark', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            const request = await stickyPass(w, chaId, { stickyFront: chaIdOf(w.live, 2) })
            expect(request.marked.has(chaId)).toBe(true)
        })

        test('guard: a sticky front with content evidence is a plain mark', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            const request = await stickyPass(w, chaId, { evidence: new Map([[chaId, 'content']]) })
            expect(request.marked.has(chaId)).toBe(true)
        })

        test('guard: a tainted snapshot carries nothing', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            const request = await stickyPass(w, chaId, { tainted: true })
            expect(request.marked.has(chaId)).toBe(true)
        })

        test('guard: a hook that is not trusted carries nothing', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            w.loop.viewTrusted = false
            const request = await stickyPass(w, chaId)
            expect(request.marked.has(chaId)).toBe(true)
        })

        test('guard: a character that cannot be saved now is marked, never carried', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            await warm(w, chaId)
            const cyclic: Entry = {}
            cyclic.self = cyclic
            chars(w.live)[1].personality = cyclic
            await nextPass(w, chaId, 'content')
            expect(w.loop.unsavableCalls.length).toBeGreaterThan(0)
            const request = await stickyPass(w, chaId, { warmed: true })
            expect(request.marked.has(chaId)).toBe(true)
        })

        test('guard: a run with an effect still open does not carry its character', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            const request = await stickyPass(w, chaId, { cover: (run) => { openCounter(run); return [run] } })
            expect(request.marked.has(chaId)).toBe(true)
        })

        test('guard: an unsealed run does not carry its character', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            const request = await stickyPass(w, chaId, { cover: (run) => { run.sealed = false; return [run] } })
            expect(request.marked.has(chaId)).toBe(true)
        })

        test('guard: a run for another character object, or no run at all, does not carry', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            expect((await stickyPass(w, chaId, { cover: () => [] })).marked.has(chaId)).toBe(true)
            const other = await stickyPass(w, chaId, { cover: (_run, slot) => [coverOf({ ...slot })] })
            expect(other.marked.has(chaId)).toBe(true)
        })

        test('guard: a chat the run has no family for is read with its character', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            const request = await stickyPass(w, chaId, { cover: (run, slot) => { (slot.chats as object[]).push({ id: 'unseen', message: [] }); return [run] } })
            expect(request.marked.has(chaId)).toBe(true)
        })

        test('guard: two present slots with one id are never carried', async () => {
            const w = await watched()
            const chaId = chaIdOf(w.live, 1)
            // Each slot has a covering run of its own, so only the ambiguity of the id keeps either from carrying it.
            const request = await stickyPass(w, chaId, { cover: (run) => { chars(w.live)[2].chaId = chaId; return [run, coverOf(chars(w.live)[2])] } })
            expect(request.marked.has(chaId)).toBe(true)
        })
    })

    describe('narrowed marks: which chats of a marked character the encoder may leave unread (Stage B)', () => {
        /** A sealed run over `slot` with a closed family for each chat, ready from window 0. */
        function coverOf(slot: Entry): RunCover {
            const run = newRunCover(slot)
            run.sealed = true
            for (const chat of slot.chats as object[]) {
                const family = newFamilyCover()
                openCounter(family)
                closeCounter(family, 0)
                run.families.set(chat, family)
            }
            openCounter(run)
            closeCounter(run, 0)
            return run
        }

        interface Narrowed {
            request: SavePassRequest
            slot: Entry
            chats: object[]
            run: RunCover
            chaId: string
            tracker: toSaveType
        }

        /** One pass over a window whose note named `named` (chat indexes; null: WHOLE; undefined: no ledger entry) in a covered run. */
        async function narrowedPass(options: {
            named?: number[] | null, noEntry?: boolean, tainted?: boolean, trusted?: boolean, cover?: (run: RunCover, slot: Entry) => RunCover[], ended?: number,
            /** The character failed its last read and is in the loop's unsavable set when the window is marked. */
            unsavable?: boolean,
        } = {}): Promise<Narrowed> {
            const w = await watched(createListDerivation())
            const chaId = chaIdOf(w.live, 1)
            await warm(w, chaId)
            const slot = chars(w.live).find(one => one.chaId === chaId)!
            if (options.unsavable === true) {
                const cyclic: Entry = {}
                cyclic.self = cyclic
                slot.personality = cyclic
                w.loop.mark(chaId)
                await until(() => w.loop.unsavableCalls.length > 0, 'the character to be reported unsavable', 4000)
                slot.personality = 'readable again'
            }
            const chats = slot.chats as object[]
            const run = coverOf(slot)
            if (options.ended !== undefined) {
                run.endedAt = options.ended
            }
            const tracker = w.loop.tracker
            tracker.epoch = 2
            tracker.covers = options.cover?.(run, slot) ?? [run]
            tracker.evidence = new Map([[chaId, 'content']])
            tracker.evidenceTainted = options.tainted === true
            if (options.noEntry !== true) {
                tracker.chats = new Map<string, ChatLedgerEntry>([[chaId, options.named === null ? WHOLE : new Set<object>((options.named ?? [0]).map(index => chats[index]))]])
            }
            w.loop.viewTrusted = options.trusted !== false
            const before = w.requests.length
            w.loop.mark(chaId)
            await until(() => w.requests.length > before, 'the pass to be planned', 4000)
            return { request: w.requests[before], slot, chats, run, chaId, tracker }
        }

        test('reproducer: a covered marked character whose note named one chat is narrowed: that chat must be read, the others need not', async () => {
            const n = await narrowedPass({ named: [0] })
            const spec = n.request.narrow?.get(n.chaId)
            expect(spec).toBeDefined()
            expect(spec?.mustRead(n.chats[0], n.chats[0])).toBe(true)
            expect(spec?.mustRead(n.chats[1], n.chats[1])).toBe(false)
        })

        test('a note that named only the core (an empty set) narrows every chat to carried', async () => {
            const n = await narrowedPass({ named: [] })
            const spec = n.request.narrow?.get(n.chaId)
            expect(n.chats.some(chat => spec?.mustRead(chat, chat) === true)).toBe(false)
        })

        test('guard: a chat with no key is read', async () => {
            const n = await narrowedPass({ named: [0] })
            expect(n.request.narrow?.get(n.chaId)?.mustRead(n.chats[1], undefined)).toBe(true)
        })

        test('a write the live tracker saw after the snapshot, naming the chat or the whole character, reads that chat (F6)', async () => {
            const n = await narrowedPass({ named: [0] })
            const spec = n.request.narrow?.get(n.chaId)
            const live = n.tracker.chats ?? new Map<string, ChatLedgerEntry>()
            n.tracker.chats = live
            expect(spec?.mustRead(n.chats[1], n.chats[1])).toBe(false)
            live.set(n.chaId, new Set<object>([n.chats[1]]))
            expect(spec?.mustRead(n.chats[1], n.chats[1])).toBe(true)
            live.set(n.chaId, WHOLE)
            expect(spec?.mustRead(n.chats[1], n.chats[1])).toBe(true)
        })

        test('a chat whose family is open, swept or missing is read', async () => {
            const n = await narrowedPass({ named: [0] })
            const spec = n.request.narrow?.get(n.chaId)
            const family = n.run.families.get(n.chats[1])!
            expect(spec?.mustRead(n.chats[1], n.chats[1])).toBe(false)
            openCounter(family)
            expect(spec?.mustRead(n.chats[1], n.chats[1])).toBe(true)
            closeCounter(family, 2)
            expect(spec?.mustRead(n.chats[1], n.chats[1])).toBe(true)
            family.readyAt = 0
            expect(spec?.mustRead(n.chats[1], n.chats[1])).toBe(false)
            family.swept = true
            expect(spec?.mustRead(n.chats[1], n.chats[1])).toBe(true)
            family.swept = false
            n.run.families.delete(n.chats[1])
            expect(spec?.mustRead(n.chats[1], n.chats[1])).toBe(true)
        })
        test('guard: no narrowing for a WHOLE note, no ledger entry, a taint, an untrusted hook, a run that ended in the window, an unsealed run or an ambiguous id', async () => {
            expect((await narrowedPass({ named: null })).request.narrow).toBeUndefined()
            expect((await narrowedPass({ noEntry: true })).request.narrow).toBeUndefined()
            expect((await narrowedPass({ tainted: true })).request.narrow).toBeUndefined()
            expect((await narrowedPass({ trusted: false })).request.narrow).toBeUndefined()
            expect((await narrowedPass({ ended: 2 })).request.narrow).toBeUndefined()
            expect((await narrowedPass({ cover: (run) => { run.sealed = false; return [run] } })).request.narrow).toBeUndefined()
            expect((await narrowedPass({ cover: () => [] })).request.narrow).toBeUndefined()
            const twoRuns = await narrowedPass({ cover: (run, slot) => [run, coverOf(slot)] })
            expect(twoRuns.request.narrow).toBeUndefined()
            const shared = await narrowedPass({ cover: (run) => { run.char = {}; return [run] } })
            expect(shared.request.narrow).toBeUndefined()
        })

        test('D-unit: a character in the unsavable set gets no narrow spec, so its retry never carries a chat from a stale acknowledged entry', async () => {
            const n = await narrowedPass({ named: [0], unsavable: true })
            expect(n.request.marked.has(n.chaId)).toBe(true)
            expect(n.request.narrow).toBeUndefined()
        })
    })})
