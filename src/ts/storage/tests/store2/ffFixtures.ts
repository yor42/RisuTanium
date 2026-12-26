/**
 * Test-only fixtures of the fast-forward loop suites: a dispatch-booted page over a shared memory backend with the
 * fast-forward host a test supplies in place of the page modules, and the helpers that read what a page holds. The
 * peer is built by `peerPage` from the committer and encoder APIs only. Mocked storage here says nothing about a native
 * backend.
 */
import { afterEach, beforeEach, expect, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import {
    assembleDatabase, encodeScoped, planScopedEncode, previousFrom, sameJsonValue, storedEntryOf,
    type ConversationParams, type EncodedTree, type PreviousEncoding, type UnitSource,
} from 'src/ts/storage/store2/codec'
import { defaultKeyEnv, encodeUnit, keyOfRef, newUnitKey, readUnit, refOfFrame, UNIT_TYPE, type ConversationPage } from 'src/ts/storage/store2/format'
import { previousOfTree, type StoredTree } from 'src/ts/storage/store2/previousOfTree'
import { advancePrevious } from 'src/ts/storage/store2/fastForward/advancePrevious'
import { applyVerified, runAfter } from 'src/ts/storage/store2/fastForward/apply'
import { prepareFastForward, type Prepared } from 'src/ts/storage/store2/fastForward/prepare'
import { markIdentitySeen } from 'src/ts/storage/dbChangeEffects.svelte'
import { leavesDenyRule } from 'src/ts/process/utility/workspace/workspacePolicy'
import { uninstallDbWriteHook, withQuietCharacterInstall } from 'src/ts/storage/dbWriteHook'
import type { DbWriteMark } from 'src/ts/storage/characterSaveMarks'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { createMemoryBackend, createNodeBackend, type MemoryBackend, type Store2Backend } from 'src/ts/storage/store2/backend'
import { COMMIT_KEY } from 'src/ts/storage/store2/format/keys'
import { resetStore2BootForTest, type Store2BootNotice } from 'src/ts/storage/store2/bootActive'
import type { Store2BootUi } from 'src/ts/storage/store2/bootDispatch'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createNodeHttpStore } from 'src/ts/storage/store/nodeHttpStore'
import { setFastForwardHostForTest, type ConflictAnswers, type ConflictChoice, type ConflictRecord, type FastForwardHost, type FastForwardOutcome } from 'src/ts/storage/store2/fastForward'
import type { ConversationFastForwardHost } from 'src/ts/storage/store2/fastForward/prepare'
import { PERSONA_OPS } from 'src/ts/storage/store2/fastForward/records'
import { resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { getActiveStore2Save, resetStore2SaveForTest, type Store2SaveContext } from 'src/ts/storage/store2/saveActive'
import { runStore2SaveLoop, type IdleNetOptions, type Store2LoopPort } from 'src/ts/storage/store2/saveLoop'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetRetainedForTest } from 'src/ts/process/coldRetained'
import { bootThroughDispatch, createClock, createPeerDouble, seedTree, testEnv, type DispatchedBoot, type PeerDouble } from '../store2SaveKit'
import { encodeWith, fakeLists, seededEnv, storeOf, unitOf, type Obj } from './codecFixtures'
import { conversation, dbWith, turn } from './conversationFixtures'
import type { Hooks } from './commitFixtures'
import { proxiedDb, takeHookErrors } from './ffState'
import type { OpenedBackend } from './fenceFixtures'
import {
    chaIdOf, chars, lineSeededStore, parsedKey, peerPage, plantBytes, runLoopOver, seedProfile, stopAllLoops, until, type LoopHandle,
} from './lineFixtures'

export function resetPage(): void {
    resetStore2SaveForTest()
    resetResidencyForTest()
    resetStore2BootForTest()
    resetPageStorageModeForTests()
    resetRetainedForTest()
}

export interface HostState {
    inUse: Set<string>
    writing: Set<string>
    busy: boolean
    sending: boolean
    /** The chats written, by owner `chaId`; the owners also belong to `writing`. */
    writingChats?: Map<string, Set<string>>
    /** The selected character's index (-1 for none); the host's `select` sets it. */
    selected?: number
    /** Called by the host's mark, so a loop world can take the mark as a real page would. */
    onMark?: (chaId: string) => void
    /** What the host was asked to do, in order. */
    calls?: { marked: string[], forgotten: unknown[], selects: number[], installed: unknown[] }
    /** The conversation seam of the host; absent, the host has none and a peer change to a conversation parks. */
    conversations?: ConversationHostState
    /** Every `replaced` call of the workspace seam, in order. */
    replaced?: Array<{ id: string, before: unknown, after: unknown }>
    /** The host has no workspace seam, so a peer change to the workspace list parks. */
    noWorkspaces?: boolean
}

/** The conversation members of a test host: what is busy or tombstoned here, and every hook call in order. */
export interface ConversationHostState {
    busy: Set<string>
    /** Ids with a run that has not ended, aborted or not. */
    unwinding: Set<string>
    /** A reply runs or is prepared somewhere on the page. */
    replying: boolean
    tombstoned: Set<string>
    /** Every `taken`, `restored`, `dropped` and `copied` call in order, as `taken:<id>`, `restored:<id>`, `dropped:<id>` and `copied:<from>><to>`. */
    events: string[]
    /** Ids whose `dropped` or `taken` hook throws after recording its call. */
    throwOn: Set<string>
}

export function conversationHostState(): ConversationHostState {
    return { busy: new Set(), unwinding: new Set(), replying: false, tombstoned: new Set(), events: [], throwOn: new Set() }
}


let lastHostState: HostState | null = null

export function testHost(state: HostState = { inUse: new Set(), writing: new Set(), busy: false, sending: false }): { host: FastForwardHost, state: HostState } {
    const calls = state.calls ?? { marked: [], forgotten: [], selects: [], installed: [] }
    state.calls = calls
    state.selected ??= -1
    lastHostState = state
    const host: FastForwardHost = {
        inUse: () => state.inUse,
        writing: chaId => state.writing.has(chaId),
        writingTargets: () => ({ chars: state.writing, chats: state.writingChats ?? new Map<string, Set<string>>() }),
        busy: () => state.busy,
        sending: () => state.sending,
        installQuietly: fn => withQuietCharacterInstall(fn),
        forgetLoaded: (slot) => { calls.forgotten.push(slot) },
        installed: (slot) => {
            calls.installed.push(slot)
            markIdentitySeen(slot)
        },
        mark: (chaId) => {
            calls.marked.push(chaId)
            state.onMark?.(chaId)
        },
        selection: () => state.selected ?? -1,
        select: (index) => {
            state.selected = index
            calls.selects.push(index)
        },
        presetOps: () => PERSONA_OPS,
        get workspaces() {
            return state.noWorkspaces === true ? undefined : {
                replaced: (id: string, before: unknown, after: unknown) => { (state.replaced ??= []).push({ id, before, after }) },
                leavesDenyRule,
            }
        },
        // Read at each prepare, so a test may set `state.conversations` after the host was made.
        get conversations(): ConversationFastForwardHost | undefined {
            const seam = state.conversations
            if (seam === undefined) {
                return undefined
            }
            const record = (kind: 'taken' | 'dropped' | 'restored', id: string): void => {
                seam.events.push(`${kind}:${id}`)
                if (seam.throwOn.has(id)) {
                    throw new Error(`The ${kind} hook of ${id} failed.`)
                }
            }
            return {
                busy: id => seam.busy.has(id),
                unwinding: id => seam.unwinding.has(id),
                replying: () => seam.replying,
                tombstoned: id => seam.tombstoned.has(id),
                restored: (id) => {
                    seam.tombstoned.delete(id)
                    record('restored', id)
                },
                taken: id => record('taken', id),
                dropped: id => record('dropped', id),
                copied: (from, to) => { seam.events.push(`copied:${from}>${to}`) },
            }
        },
    }
    return { host, state }
}

export interface PageB {
    db: Database
    context: Store2SaveContext & { encoder: NonNullable<Store2SaveContext['encoder']> }
    peer: PeerDouble
}

/**
 * The kit's dispatch boot over the byte store a real Node page holds: the dispatch probes the store's guarded operations,
 * which the kit's memory byte store does not have. The UI port declines every question, as the kit's does.
 */
async function bootNodeDispatch(backend: Store2Backend, store: ByteStore): Promise<DispatchedBoot> {
    const { dispatchStore2Boot } = await import('src/ts/storage/store2/bootDispatch')
    const notices: Store2BootNotice[] = []
    const peer = createPeerDouble()
    const ui: Store2BootUi = {
        notice: (notice) => { notices.push(notice) },
        blocked: async () => { },
        offerRestoreOrImport: async () => 'import',
        confirmConvert: async () => false,
        declined: async () => 'import',
        confirmConvertWithout: async () => 'decline',
        confirmFromBackup: async () => 'decline',
        confirmIncomplete: async () => false,
        confirmFlaggedOpen: async () => 'decline',
        foreignMarker: async () => 'wait',
        recovery: async () => { },
        peer,
    }
    const result = await dispatchStore2Boot({
        store,
        upstreamMainFile: async () => false,
        readColdStorageItem: async () => ({ status: 'missing' }),
        listBackupTimes: async () => [],
    }, { ui, kind: 'node', backend: async () => backend, lists: fakeLists })
    return { result, notices, peer, foreignMarkerAsked: 0 }
}

/** The byte store of the Node server a test opened with `openNamed('node')`; set by that call. */
let nodeStore: ByteStore | null = null

/**
 * What `bootB` hands the page as its database: `'state'` is the raw boot database under Svelte's client state proxy, as
 * `$state` compiles to, with the real write hook, so every character reads back as a state proxy as in the running page;
 * `'plain'` is the raw object. In a `node` file the hook's self-check records `dbWriteHook.selfCheck` on the state host.
 */
export type FfHostMode = 'state' | 'plain'

/** Both host modes, for the `describe.each` of the suites that run their world-level rows on each. */
export const FF_HOSTS = ['state', 'plain'] as const satisfies readonly FfHostMode[]

const defaultHostMode = (): FfHostMode => process.env.FF_TEST_HOST === 'plain' ? 'plain' : 'state'

let hostMode: FfHostMode = defaultHostMode()

/** Sets the host mode of the next boots; no argument restores the default (`FF_TEST_HOST=plain` selects the plain host). */
export function setFfHost(mode?: FfHostMode): void {
    hostMode = mode ?? defaultHostMode()
}

/** Runs the tests of the enclosing `describe` on `mode` and restores the default afterwards; call it inside the `describe`. */
export function useFfHost(mode: FfHostMode): void {
    beforeEach(() => { setFfHost(mode) })
    afterEach(() => { setFfHost() })
}

export interface BootBOptions {
    /** Where the write hook of the `'state'` host reports its marks; the default drops them. */
    sink?: (mark: DbWriteMark) => void
}

/** A page is a Node page: over the server opened with `openNamed('node')` when one is open, else over `memory` through the kit's Node boot. */
export async function bootB(memory: Store2Backend, options: BootBOptions = {}): Promise<PageB> {
    resetPage()
    const booted = nodeStore !== null
        ? await bootNodeDispatch(memory, nodeStore)
        : await bootThroughDispatch(memory, { lists: fakeLists })
    if (booted.result.kind !== 'store2') {
        throw new Error(`The boot answered ${booted.result.kind}.`)
    }
    const context = getActiveStore2Save()
    if (context?.encoder === undefined) {
        throw new Error('No save context.')
    }
    // The fast-forward is what a Node page runs; a page without it is not the mode these suites test.
    if (context.fastForward === undefined) {
        throw new Error('The booted page has no fast-forward: it is not a Node page.')
    }
    const db = hostMode === 'state' ? proxiedDb(booted.result.database, { sink: options.sink ?? (() => { }) }) : booted.result.database
    return { db, context: context as PageB['context'], peer: booted.peer }
}

/** A line-seeded store, a host with nothing busy, and the cleanup of both; call `ffSetup()` in `beforeEach`. */
export function ffSetup(): { host: ReturnType<typeof testHost> } {
    const host = testHost()
    resetPage()
    setFastForwardHostForTest(host.host)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    return { host }
}

export function ffTeardown(): void {
    stopAllLoops()
    stopAllWorlds()
    uninstallDbWriteHook()
    resetPage()
    setFastForwardHostForTest(null)
    vi.restoreAllMocks()
    const hookErrors = takeHookErrors()
    if (hookErrors.length > 0) {
        throw new Error(`The database write hook reported ${hookErrors.length} error(s) during the test`, { cause: hookErrors })
    }
}

export async function ffWorld(options: { mintLine: boolean, count?: number } = { mintLine: true }) {
    const memory = createMemoryBackend()
    const clock = createClock()
    const store = await lineSeededStore(memory, clock, options)
    return { memory, clock, ...store }
}

/** The text a character holds in the page's live database. */
export function personalityOf(db: Database, index: number): unknown {
    return (db.characters as unknown as Array<Record<string, unknown>>)[index].personality
}

export const signal = (loop: { state: { peerHeard: boolean } }): void => { loop.state.peerHeard = true }

export const sleepMs = (ms: number): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, ms))

export interface LoopWorldOptions {
    /** Keeps the page's idle net with these options (the other loop worlds switch it off). */
    idleNet?: IdleNetOptions
    /** The back-off after a retry; the default is a 2 ms sleep. */
    sleep?: (ms: number) => Promise<void>
    /** The reply owners the page lists to the fast-forward. */
    replyOwners?: () => ReadonlySet<string>
}

export interface LoopWorld extends LoopHandle {
    /** Every failure the loop reported through `reportFailure`, in order. */
    failures: Array<{ error: unknown, attempts: number }>
    /** Every reason the loop passed to `setStopped`, in order (the empty reason clears). */
    stoppedLog: string[]
    /** Whether the loop's waiting line is on now, and every value it set, in order. */
    peerWaiting: boolean
    peerWaitingLog: boolean[]
    /** Every value of the waiting line as the loop set it, in order. */
    waitingLines: Array<boolean | 'question'>
    /** The page's visibility, read live by the loop. */
    hidden: boolean
    /** Whether the loop holds its write lock right now. */
    locked: boolean
}

const worlds: LoopWorld[] = []

export function stopAllWorlds(): void {
    for (const world of worlds) {
        world.stop()
    }
    worlds.length = 0
}

/**
 * The real save loop over `context` and `db` with a hand-built port, as `runLoopOver`, but one that records the failures
 * and stops the loop reports, can keep the idle net, and takes the back-off and the reply owners from the test.
 */
export function runLoopWorld(context: Store2SaveContext, db: Database, options: LoopWorldOptions = {}): LoopWorld {
    let stopped = false
    let tail: Promise<void> = Promise.resolve()
    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    const world: LoopWorld = {
        tracker,
        state: { due: false, dirty: false, saved: 0, peerHeard: false, stopped: '' },
        crashed: [],
        failures: [],
        stoppedLog: [],
        peerWaiting: false,
        peerWaitingLog: [],
        waitingLines: [],
        hidden: false,
        locked: false,
        mark(chaId) {
            tracker.character.push(chaId)
            world.state.dirty = true
            world.state.due = true
        },
        stop() {
            stopped = true
        },
    }
    context.idleNet = options.idleNet ?? null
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
            for (const chaId of snapshot.character) {
                if (!live.character.includes(chaId)) {
                    live.character.push(chaId)
                }
            }
        },
        liveCheck: () => { },
        sweep: () => { },
        isDue: () => world.state.due,
        isDirty: () => world.state.dirty,
        hasDrafts: () => false,
        beginIteration() {
            world.state.due = false
        },
        endIteration() { },
        snapshotTaken() {
            world.state.dirty = false
        },
        requestPass() {
            world.state.dirty = true
            world.state.due = true
        },
        unsavable() { },
        saved() {
            world.state.saved += 1
        },
        broadcast() { },
        peerHeard() {
            const heard = world.state.peerHeard
            world.state.peerHeard = false
            return heard
        },
        setStopped(reason) {
            world.state.stopped = reason
            world.stoppedLog.push(reason)
        },
        pageHidden: () => world.hidden,
        setPeerWaiting(waiting: boolean | 'question') {
            world.peerWaiting = waiting === true
            world.peerWaitingLog.push(waiting === true)
            world.waitingLines.push(waiting)
        },
        notifyTooLarge() { },
        reportFailure(error, attempts) {
            world.failures.push({ error, attempts })
            return 1
        },
        reportUncountedFailure() {
            return 1
        },
        async withWriteLock(run) {
            const before = tail
            let release: () => void = () => { }
            tail = new Promise<void>((resolve) => { release = resolve })
            await before
            world.locked = true
            try {
                return await run()
            } finally {
                world.locked = false
                release()
            }
        },
        wait: idle,
        sleep: options.sleep ?? idle,
        sleepForever: () => new Promise<never>(() => { }),
        now: () => Date.now(),
        replyOwners: options.replyOwners,
    }
    runStore2SaveLoop(context, port).catch((error: unknown) => {
        world.crashed.push(error)
    })
    worlds.push(world)
    return world
}

export type BackendName = 'memory' | 'node'

/** The memory or real-Node-server backend of the fence suites, opened fresh; the caller closes it. */
export async function openNamed(name: BackendName): Promise<OpenedBackend> {
    if (name === 'node') {
        const { startNodeServer } = await import('../nodeServerFixture')
        const fixture = await startNodeServer()
        const store = createNodeHttpStore({ baseUrl: fixture.baseUrl, authHeader: () => fixture.authHeader() })
        nodeStore = store
        return {
            backend: createNodeBackend(store),
            close: async () => {
                nodeStore = null
                await fixture.stop()
            },
        }
    }
    const { FENCE_BACKENDS } = await import('./fenceFixtures')
    const found = FENCE_BACKENDS.find((item) => item.name === name)
    if (found === undefined) {
        throw new Error(`No backend named ${name}.`)
    }
    return found.open()
}

/** `ffWorld` over any backend: the kit seed plus, optionally, one descending commit by a peer page that mints the line. */
export async function ffWorldOver(memory: Store2Backend, options: { mintLine: boolean, count?: number } = { mintLine: true }) {
    const clock = createClock()
    const seeded = await seedTree(memory, seedProfile(options.count), testEnv(clock, 4242), fakeLists)
    const page = peerPage(memory, clock, 7)
    if (options.mintLine) {
        clock.advance(10 * 60_000)
        await page.commitEdit((db) => { chars(db)[3].personality = 'line minting edit' })
    }
    return { memory, clock, page, firstManifest: seeded.manifestKey }
}

/** Waits until `b`'s acknowledged encoding names the manifest the store holds: the peer's tree was taken. */
export async function takenBy(b: PageB, backend: Store2Backend, timeoutMs = 8000): Promise<void> {
    await until(async () => b.context.encoder.manifestKey === (await parsedKey(backend)).current?.key, 'the page to take the peer tree', timeoutMs)
}

export async function ownEdit(loop: LoopHandle, b: PageB, index: number, text: string): Promise<void> {
    const before = loop.state.saved
    chars(b.db)[index].personality = text
    loop.mark(chaIdOf(b.db, index))
    await until(() => loop.state.saved > before, 'the own commit', 8000)
}

export function runSpyOf(b: PageB) {
    const fastForward = b.context.fastForward
    if (fastForward === undefined) {
        throw new Error('The page has no fast-forward.')
    }
    return vi.spyOn(fastForward, 'run')
}

const EXPORT_FIRST = ['reload', 'export-first']

/**
 * A bulk final that lands over this page's ordinary commit made under its marker: the descent is unproven, so the clean
 * page parks with Reload and Export this tab first, keeps its edit and never calls the fast-forward.
 */
export async function scenarioR25(name: BackendName, backend: Store2Backend): Promise<void> {
    // Loaded here: the module re-exports the fence fixtures, which need a Node environment that a page-module test lacks.
    const { hooked } = await import('./commitFixtures')
    const { clock } = await ffWorldOver(backend)
    const b = await bootB(backend)
    const run = runSpyOf(b)
    let markerSeen = false
    let gate: () => void = () => { }
    const held = new Promise<void>((resolve) => { gate = resolve })
    const hooks: Hooks = {
        async before(call, count) {
            if (call === 'putUnit' && count === 1) {
                markerSeen = (await parsedKey(backend)).staging !== null
                await held
            }
        },
    }
    const bulker = peerPage(hooked(backend, hooks).backend, clock, 13)
    const more = (db: Database): void => {
        for (let index = 0; index < 15; index++) {
            const added = JSON.parse(JSON.stringify(chars(db)[0])) as Record<string, unknown>
            added.chaId = `bulk-added-${index}`
            added.name = `Bulk ${index}`
            chars(db).push(added)
        }
    }
    const bulk = bulker.commitEdit(more)
    await until(() => markerSeen, 'the marker under the held upload', 8000)
    const loop = runLoopOver(b.context, b.db)
    await ownEdit(loop, b, 1, 'B edit under the marker')
    gate()
    const landed = await bulk
    expect(landed.staging).toBeNull()
    signal(loop)
    await until(() => b.peer.clean.length >= 1, 'the clean notice', 8000)
    expect(b.peer.clean[0]).toMatchObject({ reason: 'peer-commit' })
    expect(b.peer.clean[0].offers).toEqual(EXPORT_FIRST)
    expect(chars(b.db)[1].personality).toBe('B edit under the marker')
    expect(run).not.toHaveBeenCalled()
    expect(loop.crashed).toEqual([])
}

/**
 * Two fast-forwards, then the commit key is planted back to the first of them: the first read after the rollback parks,
 * applies nothing and does not call the fast-forward again.
 */
export async function scenarioR29(name: BackendName, backend: Store2Backend): Promise<void> {
    const { page } = await ffWorldOver(backend)
    const b = await bootB(backend)
    const loop = runLoopOver(b.context, b.db)
    await ownEdit(loop, b, 0, 'my edit')
    await page.commitEdit((db) => { chars(db)[1].personality = 'peer one' })
    signal(loop)
    await takenBy(b, backend)
    const captured = (await backend.readCommit()).bytes
    await page.commitEdit((db) => { chars(db)[2].personality = 'peer two' })
    signal(loop)
    await takenBy(b, backend)
    if (captured === null) {
        throw new Error('No commit key bytes.')
    }
    await plantBytes(backend, captured)
    const run = runSpyOf(b)
    const before = JSON.stringify(b.db.characters)
    signal(loop)
    await until(() => b.peer.clean.length >= 1, 'the clean notice', 8000)
    expect(b.peer.clean[0].offers).toEqual(EXPORT_FIRST)
    expect(run).not.toHaveBeenCalled()
    expect(JSON.stringify(b.db.characters)).toBe(before)
}

/** Alternating disjoint commits by a peer page and the booted page: every one is taken and none parks. */
export async function scenarioR30(name: BackendName, backend: Store2Backend): Promise<void> {
    const { page } = await ffWorldOver(backend)
    const b = await bootB(backend)
    const loop = runLoopOver(b.context, b.db)
    for (const [index, text] of ['a1', 'b1', 'a2', 'b2', 'a3', 'b3'].entries()) {
        if (index % 2 === 0) {
            await page.commitEdit((db) => { chars(db)[1].personality = text })
            signal(loop)
            await takenBy(b, backend)
        } else {
            await ownEdit(loop, b, 0, text)
        }
    }
    expect(b.peer.asked).toEqual([])
    expect(b.peer.clean).toEqual([])
    const final = await page.freeze()
    expect(personalityOf(final.db, 0)).toBe('b3')
    expect(personalityOf(final.db, 1)).toBe('a3')
    expect(loop.crashed).toEqual([])
}

/** The chats of the live or assembled character at `index`. */
export function chatsAt(db: Database, index: number): Array<Record<string, unknown>> {
    return chars(db)[index].chats as Array<Record<string, unknown>>
}

export interface MergeWorld {
    memory: Store2Backend
    /** The clock the store's peer pages run on; another peer page over `memory` takes it. */
    clock: ReturnType<typeof createClock>
    page: ReturnType<typeof peerPage>
    b: PageB
    world: LoopWorld
    run: ReturnType<typeof runSpyOf>
}

/** A dispatch-booted page over a line-seeded store with its save loop, and a spy on the fast-forward's runs. */
export async function mergeWorld(options: { count?: number, backend?: Store2Backend, before?: (page: ReturnType<typeof peerPage>) => Promise<void>, sink?: BootBOptions['sink'] } = {}): Promise<MergeWorld> {
    const memory = options.backend ?? createMemoryBackend()
    const seeded = await ffWorldOver(memory, { mintLine: true, count: options.count })
    await options.before?.(seeded.page)
    const b = await bootB(memory, { sink: options.sink })
    const world = runLoopWorld(b.context, b.db)
    if (lastHostState !== null) {
        lastHostState.onMark = chaId => world.mark(chaId)
    }
    return { memory, clock: seeded.clock, page: seeded.page, b, world, run: runSpyOf(b) }
}

export interface BootedPage {
    b: PageB
    world: LoopWorld
    run: ReturnType<typeof runSpyOf>
}

/**
 * A page dispatch-booted over a store that already holds a tree, with its save loop and a spy on its fast-forward runs. It
 * replaces the page-global state of an earlier booted page, so the earlier page's loop must be stopped first. The host's
 * mark callback now feeds this page's loop.
 */
export async function bootPageOver(backend: Store2Backend): Promise<BootedPage> {
    const b = await bootB(backend)
    const world = runLoopWorld(b.context, b.db)
    if (lastHostState !== null) {
        lastHostState.onMark = chaId => world.mark(chaId)
    }
    return { b, world, run: runSpyOf(b) }
}

/** A copy of every entry of the memory store the world runs over. */
export function snapshotOf(w: MergeWorld): Map<string, Uint8Array> {
    if (!('snapshot' in w.memory) || typeof w.memory.snapshot !== 'function') {
        throw new Error('The world does not run over a memory store.')
    }
    return (w.memory as MemoryBackend).snapshot()
}

/**
 * The peer page: a page booted at `atTree`, the tree it had committed, then handed this page's later commits. This page's
 * loop is stopped first, since the booted-page state is page-global.
 */
export async function handOver(w: MergeWorld, atTree: Map<string, Uint8Array>): Promise<BootedPage> {
    const final = snapshotOf(w)
    w.world.stop()
    const memory = createMemoryBackend()
    for (const [key, bytes] of atTree) {
        memory.poke(key, bytes)
    }
    const peer = await bootPageOver(memory)
    for (const [key, bytes] of final) {
        if (key === COMMIT_KEY || !atTree.has(key)) {
            memory.poke(key, bytes)
        }
    }
    return peer
}

export interface Resolver {
    /** The records of each `resolve` call, in call order. */
    calls: ConflictRecord[][]
    /** Lets a held dialog answer. */
    release(): void
}

/**
 * Installs a `resolve` handler on the page's peer double, so the fast-forward asks instead of parking with today's
 * prompt. `choose` gives the answer per record (a record it leaves out keeps its preselection); `held` keeps the dialog
 * open until `release()`.
 */
export function resolver(w: MergeWorld, choose: (record: ConflictRecord) => ConflictChoice | undefined = () => undefined, options: { held?: boolean } = {}): Resolver {
    const calls: ConflictRecord[][] = []
    let release: () => void = () => { }
    const gate = options.held === true ? new Promise<void>((resolve) => { release = resolve }) : Promise.resolve()
    w.b.peer.resolve = async ({ conflicts }) => {
        calls.push([...conflicts])
        await gate
        const answer: Record<string, ConflictChoice> = {}
        for (const record of conflicts) {
            const choice = choose(record)
            if (choice !== undefined) {
                answer[record.id] = choice
            }
        }
        return answer
    }
    return { calls, release: () => release() }
}

/** The peer commits `edit`, this page hears it, and the next fast-forward run's outcome is returned. */
export async function peerCommits(w: MergeWorld, edit: (db: Database) => void): Promise<FastForwardOutcome> {
    const before = w.run.mock.calls.length
    await w.page.commitEdit(edit)
    signal(w.world)
    await until(() => w.run.mock.calls.length > before, 'the fast-forward run', 8000)
    return await w.run.mock.results[before].value
}

// ---- saved Utility conversations: chains of committed trees and the lean read of the peer's tree (#2571) ----

export const NOW = 1_700_000_000_000
export const SCOPE = { modules: false, characters: new Set<string>() }
export const P: Partial<ConversationParams> = { pageEntries: 2 }

// ---- fixtures: conversations, chains of committed trees, lean read sources ----

export const conv = (id: string, count = 2, record: Obj = {}): Obj =>
    conversation(id, Array.from({ length: count }, (_, index) => turn(`${id}${index + 1}`, index % 2 === 0 ? 'user' : 'assistant', `text ${id} ${index + 1}`)), { title: id, ...record })

export const bigTurn = (id: string, index: number): Obj => turn(`${id}${index}`, index % 2 === 1 ? 'user' : 'assistant', `${id}-${index}-${'x'.repeat(70_000)}`)

export function listOf(db: Database): Obj[] {
    const holder = db as unknown as { utilityConversations?: Obj[] }
    holder.utilityConversations ??= []
    return holder.utilityConversations
}

export const idsOf = (db: Database): string[] => listOf(db).map(item => String(item.id))
export const find = (list: Obj[], id: string): Obj => {
    const found = list.find(item => item.id === id)
    if (found === undefined) {
        throw new Error(`No conversation ${id}.`)
    }
    return found
}
export const turnsOf = (item: Obj): Obj[] => item.turns as Obj[]
export const editTurn = (list: Obj[], id: string, content: string): void => { turnsOf(find(list, id))[1].content = content }
export const appendTurn = (list: Obj[], id: string): void => { turnsOf(find(list, id)).push(turn(`${id}x${turnsOf(find(list, id)).length}`, 'user', `more ${id}`)) }
export const retitle = (list: Obj[], id: string, title: string): void => { (find(list, id).record as Obj).title = title }
export const remove = (list: Obj[], id: string): void => { list.splice(list.findIndex(item => item.id === id), 1) }
export const insertAfter = (list: Obj[], after: string | null, item: Obj): void => { list.splice(after === null ? 0 : list.findIndex(held => held.id === after) + 1, 0, item) }

export interface Chain {
    trees: EncodedTree[]
    params: Partial<ConversationParams>
}

let seeds = 100

export function seedChain(list: Obj[], params: Partial<ConversationParams> = P): Chain {
    return { trees: [encodeWith(dbWith(list), { env: seededEnv(seeds++), conversationParams: params })], params }
}

export const sourceOf = (chain: Chain, count = chain.trees.length): UnitSource => storeOf(...chain.trees.slice(0, count))

/** The database of the tree at `index` (the last by default), assembled as a page does; `held` names the unit keys the boot left out as damaged. */
export function dbAt(chain: Chain, index = chain.trees.length - 1, held?: ReadonlySet<string>): Database {
    const tree = chain.trees[index]
    return assembleDatabase(tree.manifest, sourceOf(chain, index + 1), held === undefined ? {} : { placeholderConversations: held })
}

export function oldAt(chain: Chain, index = chain.trees.length - 1): PreviousEncoding {
    const tree = chain.trees[index]
    return previousOfTree({ manifestKey: tree.manifestKey, manifest: tree.manifest, source: sourceOf(chain, index + 1) })
}

export function encodeOver(previous: EncodedTree, db: Database, params: Partial<ConversationParams>): Promise<EncodedTree> {
    const seq = seeds++
    return encodeScoped(db, { env: seededEnv(seq), lists: fakeLists, seq, createdAt: NOW, previous: previousFrom(previous), conversationParams: params }, SCOPE)
}

/** A peer commit: the database of the head, edited by `edit`, encoded over the head. */
export async function commit(chain: Chain, edit: (list: Obj[], db: Database) => void, db: Database = dbAt(chain)): Promise<EncodedTree> {
    edit(listOf(db), db)
    const tree = await encodeOver(chain.trees[chain.trees.length - 1], db, chain.params)
    chain.trees.push(tree)
    return tree
}

/** What the read of a peer's tree leaves in the source: every unit the store holds except a record or chunk the old encoding already names, itself or as a kept unit. */
export function leanTarget(chain: Chain, old: PreviousEncoding, requested: string[] = []): StoredTree {
    const full = sourceOf(chain)
    const held = new Set<string>()
    for (const [identity, unit] of old.units) {
        if (/^uc[t]?:/.test(identity) || identity.startsWith('uck:')) {
            held.add(unit.key)
        }
    }
    const tree = chain.trees[chain.trees.length - 1]
    return {
        manifestKey: tree.manifestKey,
        manifest: tree.manifest,
        source: {
            get: (key) => {
                requested.push(key)
                return held.has(key) ? undefined : full.get(key)
            },
        },
    }
}

/** The tree with its first page rewritten by `edit` (a writer this build is not), under a new key, and the manifest naming it. */
export function repaged(target: StoredTree, edit: (page: Obj) => void): StoredTree {
    const ref = (target.manifest.fixed.utilityConversations ?? [])[0]
    const bytes = target.source.get(keyOfRef(ref))
    if (bytes === undefined) {
        throw new Error('The first page is not in the source.')
    }
    const parsed = readUnit(bytes, UNIT_TYPE.utilityConversationPage)
    if (parsed.status !== 'ok') {
        throw new Error('The first page does not read.')
    }
    const body = structuredClone(parsed.value.body) as unknown as Obj
    edit(body)
    const key = newUnitKey(seededEnv(seeds++))
    const edited = encodeUnit(UNIT_TYPE.utilityConversationPage, body as unknown as ConversationPage)
    const manifest = structuredClone(target.manifest)
    manifest.fixed.utilityConversations = [refOfFrame(key, edited), ...(manifest.fixed.utilityConversations ?? []).slice(1)]
    return { manifestKey: target.manifestKey, manifest, source: { get: k => k === key ? edited : target.source.get(k) } }
}

export interface Attempt {
    prepared: Prepared
    next: PreviousEncoding
    target: StoredTree
    old: PreviousEncoding
    db: Database
    state: ConversationHostState | undefined
}

export interface AttemptOptions {
    db: Database
    old: PreviousEncoding
    target: StoredTree
    /** The conversation seam of the host: a state, or `null` for a host without one. */
    state?: ConversationHostState | null
    /** The writer parameters given to prepare; `null` gives none. */
    params?: Partial<ConversationParams> | null
    /** The page can ask: a conversation both pages changed comes back as a `conflict`. */
    collect?: boolean
    answers?: ConflictAnswers
    /** The id a keep-both copy gets. */
    newId?: () => string
}

export function attempt(chain: Chain, options: AttemptOptions): Attempt {
    const { db, old, target } = options
    const host = testHost()
    const state = options.state === null ? undefined : options.state ?? conversationHostState()
    host.state.conversations = state
    const next = advancePrevious(old, target)
    const params = options.params === null ? undefined : options.params ?? chain.params
    const prepared = prepareFastForward({
        db, old, target, next, host: host.host, replyOwners: new Set(), env: defaultKeyEnv, lists: fakeLists, conversationParams: params,
        collect: options.collect, answers: options.answers, newId: options.newId,
    })
    return { prepared, next, target, old, db, state }
}

/**
 * An attempt that answers a `need` the way the run does: the units it names are read from the full source into the
 * target's source and everything is decided again, at most twice. Without a `need` it is `attempt`.
 */
export function attemptReading(chain: Chain, options: AttemptOptions): Attempt {
    let target = options.target
    for (let reads = 0; ; reads++) {
        const run = attempt(chain, { ...options, target })
        if (run.prepared.kind !== 'need') {
            return run
        }
        if (reads >= 2) {
            throw new Error('The prepare still needs units after two reads.')
        }
        const full = sourceOf(chain)
        const fetched = new Map(run.prepared.units.map(unit => [keyOfRef(unit.ref), full.get(keyOfRef(unit.ref))]))
        const held = target.source
        target = { ...target, source: { get: key => held.get(key) ?? fetched.get(key) } }
    }
}

/** Takes the head of `chain` over `db` acknowledged at `old`; the steps are applied and their hooks run. */
export function takeHead(chain: Chain, db: Database, old: PreviousEncoding, options: Partial<AttemptOptions> = {}): Attempt {
    const target = options.target ?? leanTarget(chain, old)
    const run = attemptReading(chain, { db, old, target, ...options })
    if (run.prepared.kind !== 'ready') {
        throw new Error(`The prepare came to ${run.prepared.kind} ${run.prepared.kind === 'park' ? run.prepared.reason : ''}.`)
    }
    expect(applyVerified(run.prepared.steps).result).toBe('applied')
    runAfter(run.prepared.steps)
    return run
}

export const parkReason = (run: Attempt): string => run.prepared.kind === 'park' ? run.prepared.reason : run.prepared.kind

export function planOver(db: Database, next: PreviousEncoding, params: Partial<ConversationParams>) {
    const seq = seeds++
    return planScopedEncode(db, { env: seededEnv(seq), lists: fakeLists, seq, createdAt: NOW, previous: next, conversationParams: params }, SCOPE)
}

/** The conversations a tree holds, as an assembled database lists them. */
export const savedOf = (chain: Chain): Obj[] => listOf(dbAt(chain))
export const sameList = (a: Obj[], b: Obj[]): boolean => sameJsonValue(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)))

/** What this page's conversation list held before a fast-forward applied: its objects, and the ids it had changed from the acknowledged encoding. */
export interface MineBefore {
    objects: readonly Obj[]
    changed: ReadonlySet<string>
}

/** The conversation ids that a plan's written units name (a record `uc:<id>` or a chunk `uct:<id>:<k>`). */
function conversationIdsWritten(written: ReadonlyMap<string, string>): Set<string> {
    const ids = new Set<string>()
    for (const identity of written.keys()) {
        if (identity.startsWith('uct:')) {
            const rest = identity.slice('uct:'.length)
            ids.add(rest.slice(0, rest.lastIndexOf(':')))
        } else if (identity.startsWith('uc:')) {
            ids.add(identity.slice('uc:'.length))
        }
    }
    return ids
}

/** Taken before the fast-forward applies: the changed ids are those a plan over the acknowledged encoding would write. */
export async function mineBeforeOf(db: Database, old: PreviousEncoding, params: Partial<ConversationParams>): Promise<MineBefore> {
    const plan = await planOver(db, old, params)
    return { objects: [...listOf(db)], changed: conversationIdsWritten(plan.written) }
}

const isPlaceholder = (item: Obj): boolean => !Array.isArray(item.turns)

/**
 * The conversation oracle, asked after a fast-forward applied (test side: a wrong apply fails here, not in the production run).
 * (a) Every readable conversation that was taken (the live object is not one of mine's before) or that this page had not
 * changed encodes with nothing to write over `run.next`. Ids this page changed and kept are left to (c).
 * (b) Every placeholder object is the same reference, and the placeholder count is unchanged.
 * (c) Every id this page changed that was not taken is still present as mine's object.
 */
export async function expectConversationOracle(chain: Chain, run: Attempt, mine: MineBefore): Promise<void> {
    const plan = await planOver(run.db, run.next, chain.params)
    const written = conversationIdsWritten(plan.written)
    const before = new Set<Obj>(mine.objects)
    const live = listOf(run.db)
    for (const item of live) {
        if (isPlaceholder(item)) {
            continue
        }
        const id = String(item.id)
        if (!before.has(item) || !mine.changed.has(id)) {
            expect(written.has(id), `conversation ${id} is taken or unchanged here, so the next plan writes nothing over it`).toBe(false)
        }
    }
    const heldBefore = mine.objects.filter(isPlaceholder)
    expect(live.filter(isPlaceholder).length, 'the placeholder count').toBe(heldBefore.length)
    for (const held of heldBefore) {
        expect(live.includes(held), 'a placeholder keeps its reference').toBe(true)
    }
    const takenIds = new Set((run.state?.events ?? []).filter(event => event.startsWith('taken:')).map(event => event.slice('taken:'.length)))
    for (const id of mine.changed) {
        if (takenIds.has(id)) {
            continue
        }
        const was = mine.objects.find(item => !isPlaceholder(item) && item.id === id)
        expect(was !== undefined && live.includes(was), `conversation ${id} changed here and not taken is still this page's object`).toBe(true)
    }
}


export interface ScheduledImport {
    /** The success key: the turn ids are `<key>/u` and `<key>/a`, as the intake builds them. */
    key: string
    /** The clock of the page that imports: the assistant turn's `at` and the record's `updatedAt`. */
    now: number
    /** The text of both turns; the default is a short one. */
    text?: string
    /** Estimated input tokens added to the record's usage after the import, as the intake's `addUsage` seam does. */
    usageTokens?: number
}

/**
 * What a scheduled run's intake writes into a page's saved conversation: the writer's own `importScheduledPair` (user turn
 * at the slot time, assistant turn at the page's clock) and then the real `addUsage` into the record. Runs over `db` as
 * the page's database; a test file mocks `stores.svelte` for this.
 */
export async function scheduledImporter(): Promise<(db: Database, id: string, options: ScheduledImport) => void> {
    const { DBState } = await import('src/ts/stores.svelte')
    const store = await import('src/ts/process/utility/conversations/conversationStore')
    const { addUsage, readUsage, usageJson } = await import('src/ts/process/utility/conversations/conversationUsage')
    return (db, id, options) => {
        const holder = DBState as unknown as { db: Database }
        const before = holder.db
        holder.db = db
        try {
            const text = options.text ?? 'scheduled reply'
            const user = { id: `${options.key}/u`, role: 'user', content: text, at: 1000, sched: { id: 'run-1', slot: '2026-12-19T07:00' } }
            const assistant = { id: `${options.key}/a`, role: 'assistant', content: text, at: options.now, state: 'done' }
            const written = store.importScheduledPair(id, user, assistant, null, 0)
            if (written.ok === false) {
                throw new Error(`The import of ${options.key} into ${id} answered ${written.reason}.`)
            }
            if (options.usageTokens !== undefined) {
                const held = store.getSavedConversation(id)
                if (held === undefined) {
                    throw new Error(`No conversation ${id}.`)
                }
                const usage = addUsage(readUsage(held.record.usage), { modelKey: 'scheduled', reported: null, estimated: { input: options.usageTokens, output: 0 } })
                store.writeRecordField(id, { key: 'usage', value: usageJson(usage) })
            }
        } finally {
            holder.db = before
        }
    }
}

/** The ids a prepared fast-forward waits on for conversations; null when it does not wait at all. */
export const conversationWaitsOf = (run: Attempt): string[] | null => {
    const prepared = run.prepared
    const waits = prepared.kind === 'ready' || prepared.kind === 'conflict' ? prepared.waits : null
    return waits === null ? null : (waits as unknown as { conversations: string[] }).conversations
}

/** A page whose conversation X was left out as damaged at the boot, after its own commit; the peer then edits Y. */
export async function heldWorld(): Promise<{ chain: Chain, db: Database, ack: PreviousEncoding, held: ReadonlySet<string>, xKeys: string[] }> {
    const chain = seedChain([conv('X'), conv('Y')])
    const first = chain.trees[0]
    const xKeys = [unitOf(first, 'uc:X').key, unitOf(first, 'uct:X:0').key]
    const held = new Set([xKeys[1]])
    const db = dbAt(chain, 0, held)
    // The boot's own previous encoding is read without the damaged unit; this page's own commit then carries X by its stored Refs.
    const boot = previousOfTree({ manifestKey: first.manifestKey, manifest: first.manifest, source: { get: key => key === xKeys[1] ? undefined : sourceOf(chain).get(key) } })
    retitle(listOf(db), 'Y', 'my title of Y')
    const own = await encodeScoped(db, { env: seededEnv(seeds++), lists: fakeLists, seq: seeds, createdAt: NOW, previous: boot, conversationParams: P }, SCOPE)
    chain.trees.push(own)
    const ack = previousFrom(own)
    expect(ack.units.has(`uck:${xKeys[1]}`)).toBe(true)
    return { chain, db, ack, held, xKeys }
}

export type HeldWorld = Awaited<ReturnType<typeof heldWorld>>

/** The page entry of `id` in `tree`'s conversation pages. */
function entryOfTree(chain: Chain, tree: EncodedTree, id: string): ConversationPage['conversations'][number] {
    for (const ref of tree.manifest.fixed.utilityConversations ?? []) {
        const parsed = readUnit(sourceOf(chain).get(keyOfRef(ref)) ?? new Uint8Array(), UNIT_TYPE.utilityConversationPage)
        const found = parsed.status === 'ok' ? (parsed.value.body as ConversationPage).conversations.find(entry => entry.id === id) : undefined
        if (found !== undefined) {
            return found
        }
    }
    throw new Error(`No page entry ${id}.`)
}

/**
 * A page that lists A twice: the committed tree holds [A, A', B, C] where A' is a `duplicate` placeholder whose entry names
 * C's units under the id A (so its stored entry is canonically distinct from A's), built by the real writer over the
 * placeholder object; the page boots over that tree and its acknowledged encoding is the boot base.
 */
export async function dupWorld(): Promise<{ chain: Chain, db: Database, old: PreviousEncoding }> {
    const chain = seedChain([conv('A'), conv('B'), conv('C')])
    const donor = storedEntryOf(entryOfTree(chain, chain.trees[0], 'C'))
    const withTwin = dbAt(chain)
    listOf(withTwin).splice(1, 0, { id: 'A', storedEntry: { ...donor, id: 'A' }, cause: 'duplicate' })
    await commit(chain, () => { }, withTwin)
    const db = dbAt(chain)
    expect(idsOf(db)).toEqual(['A', 'A', 'B', 'C'])
    expect(isPlaceholder(listOf(db)[1])).toBe(true)
    return { chain, db, old: oldAt(chain) }
}

/** The peer reads the same damaged unit, holds X as well, and edits Y. */
export const peerEditsY = (world: HeldWorld, text: string): Promise<EncodedTree> =>
    commit(world.chain, list => editTurn(list, 'Y', text), dbAt(world.chain, undefined, world.held))

/** A peer that booted over healthy units (X readable, its previous encoding holds `uc:X`) and edits; its record Ref of an unedited X is the one the placeholder names. */
export async function peerRebootEdits(chain: Chain, edit: (list: Obj[]) => void): Promise<EncodedTree> {
    const head = chain.trees[chain.trees.length - 1]
    const db = dbAt(chain)
    edit(listOf(db))
    const seq = seeds++
    const tree = await encodeScoped(db, { env: seededEnv(seq), lists: fakeLists, seq, createdAt: NOW, previous: oldAt(chain), conversationParams: chain.params }, SCOPE)
    expect(tree.manifestKey).not.toBe(head.manifestKey)
    chain.trees.push(tree)
    return tree
}


export interface Ops {
    apply(list: Obj[], rng: () => number, label: string): void
}

/** One random peer edit of a conversation list: an insert anywhere, a removal, an append, a record change. */
export const OPS: Ops = {
    apply(list, rng, label) {
        const pick = Math.floor(rng() * 4)
        if (pick === 0 || list.length === 0) {
            insertAfter(list, list.length === 0 || rng() < 0.2 ? null : String(list[Math.floor(rng() * list.length)].id), conv(`n${label}`, 1 + Math.floor(rng() * 3)))
        } else if (pick === 1 && list.length > 1) {
            remove(list, String(list[Math.floor(rng() * list.length)].id))
        } else if (pick === 2) {
            appendTurn(list, String(list[Math.floor(rng() * list.length)].id))
        } else {
            retitle(list, String(list[Math.floor(rng() * list.length)].id), `title ${label}`)
        }
    },
}


/**
 * The differences between `advanced` and the `previousOfTree` of the same tree, over the conversation identities, except
 * the three sets the advance is allowed to differ in: (i) a unit whose key the old encoding already holds under the
 * identity keeps the old record, (ii) a unit whose key the old encoding names as a kept unit is not read, so its
 * record is not registered and its chunk has no digest, (iii) the kept units a peer page still names are carried.
 */
export function advanceDifferences(advanced: PreviousEncoding, before: PreviousEncoding, full: PreviousEncoding): string[] {
    const own = (identity: string): boolean => /^uc[pt]?:/.test(identity)
    const differences: string[] = []
    const same = (identity: string, got: PreviousEncoding['units'] extends ReadonlyMap<string, infer U> ? U | undefined : never, want: typeof got): void => {
        if (got?.key !== want?.key || got?.type !== want?.type || got?.ref.join() !== want?.ref.join() || got?.digest !== want?.digest) {
            differences.push(`${identity} got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
        }
    }
    const named = new Set<string>()
    // A record held by its own key is not registered, and then neither are the chunks of its entry.
    const recordGone = (id: string): boolean => {
        const record = full.units.get(`uc:${id}`)
        return record !== undefined && before.units.get(`uc:${id}`)?.key !== record.key && before.units.has(`uck:${record.key}`)
    }
    for (const [identity, unit] of full.units) {
        if (!own(identity)) {
            continue
        }
        named.add(unit.key)
        const got = advanced.units.get(identity)
        const kept = before.units.get(identity)
        const chunkOf = /^uct:(.*):\d+$/.exec(identity)
        if (kept !== undefined && kept.key === unit.key && kept.type === unit.type) {
            same(identity, got, kept)
        } else if (identity.startsWith('uc:') && before.units.has(`uck:${unit.key}`)) {
            same(identity, got, undefined)
        } else if (chunkOf !== null && recordGone(chunkOf[1])) {
            same(identity, got, undefined)
        } else if (before.units.has(`uck:${unit.key}`)) {
            same(identity, got, { ...unit, digest: undefined })
        } else {
            same(identity, got, unit)
        }
    }
    for (const identity of advanced.units.keys()) {
        if (own(identity) && !full.units.has(identity)) {
            differences.push(`extra ${identity}`)
        }
    }
    const carried = [...before.units].filter(([identity, unit]) => identity.startsWith('uck:') && named.has(unit.key)).map(([identity]) => identity).sort()
    const got = [...advanced.units.keys()].filter(identity => identity.startsWith('uck:')).sort()
    if (carried.join() !== got.join()) {
        differences.push(`uck ${got.join()} != ${carried.join()}`)
    }
    return differences
}

