// @vitest-environment node
/**
 * The store2 protocol against the real `server/node/server.cjs` process: a live
 * run of committers, a restorer and a collection loop with lost replies and one
 * server restart, judged by an observer that checks I1 after every operation; the
 * client's refusal of a stub proxy's answers; a real 431 and 429; write errors;
 * and the protocol between this build and the published releases, in both
 * directions: the current page on a released server, and a released page (a tab
 * left open across a server update) on the current server.
 *
 * Labels: the live run and the 431 test are new-behaviour tests against the
 * current server; the published-release tests are compatibility guards, red when a
 * change to the wire leaves a published client or server behind. The stub-proxy
 * tests are compatibility guards: any correct client passes them. The 429 tests on the write side are new-behaviour guards of the
 * current server and client (a 429 is answered before anything is applied, so a refused write is a definite failure);
 * their failure modes are shown by mutants of the committer and the loop, outside the tree.
 * The write-error tests are reproducers of the HTML error page that oversized and failed writes
 * used to get (red against the earlier server), except the revision-conflict test, which is a
 * compatibility guard (G) that passes before and after.
 *
 * Environment: RISU_LIVE_SECONDS (default 30) sets the length of the live run (extended in short
 * slices, up to three times that length, while the collector has applied no batch),
 * RISU_LIVE_SEED its seed, RISU_LIVE_COMMITTERS (2 to 4, default 3) its writers.
 * The released files are read from the captures in `releases/` and unpacked into the OS temp
 * directory; a missing capture fails the tests that need it. No git and no network are used.
 */
import { createRequire } from 'node:module'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { ServerLacksCapabilityError, StoreCheckListTooLongError, StoreOutcomeUnknownError } from 'src/ts/storage/store/errors'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { STORE2_PREFIX } from 'src/ts/storage/store/keyRules'
import { createNodeHttpStore, NODE_PIECE_BYTES, type FetchLike } from 'src/ts/storage/store/nodeHttpStore'
import { BULK_UNIT_THRESHOLD, createNodeBackend, Store2BackendFailureError, Store2UnknownOutcomeError, type Store2Backend } from 'src/ts/storage/store2/backend'
import { createCommitter, type BuildContext } from 'src/ts/storage/store2/commit'
import { classifyCommitRead, firstCommitKey, nextCommitKey } from 'src/ts/storage/store2/commitKey'
import {
    defaultKeyEnv, encodeUnit, newManifestKey, newShardKey, newUnitKey, UNIT_TYPE,
    type CommitKey, type KeyEnv, type Manifest,
} from 'src/ts/storage/store2/format'
import { COMMIT_KEY, FENCE_KEY } from 'src/ts/storage/store2/format/keys'
import { gcPass } from 'src/ts/storage/store2/gc/pass'
import { freshOwnerId } from 'src/ts/storage/store2/owner'
import { startGuardedProxy, type GuardedProxy } from './nodeGuardedProxy'
import { hexOfKey, headerLimitArgs, startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import {
    captureDigest, copyCurrentServer, createObserver, extractRelease, guardedKindOf, openLiveClient, readReleaseCapture, RELEASES_DIRECTORY, RESTART_MARGIN_MS,
    RetireWindow, runLiveWorkload, saveDirectoryContents, Tally,
    type ExtractedRelease, type ExtractedServer, type Observer,
} from './nodeLiveServerFixture'
import { buildTree, treeRequest, type BuildRecord } from './store2/commitFixtures'
import { buildSmall } from './store2/codecFixtures'
import { previousFrom } from 'src/ts/storage/store2/codec'
import { runStore2SaveLoop, type Store2LoopPort } from 'src/ts/storage/store2/saveLoop'
import type { Store2SaveContext } from 'src/ts/storage/store2/saveActive'
import type { Database } from 'src/ts/storage/database.svelte'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { until } from './saveLoopWorld'
import { createPeerDouble, fakeLists, seedTree } from './store2SaveKit'

function numberFromEnv(name: string, fallback: number, min: number, max: number): number {
    const raw = process.env[name]
    if (raw === undefined) {
        return fallback
    }
    const value = Number(raw)
    if (!Number.isFinite(value) || value < min || value > max) {
        throw new Error(`${name}=${raw} is not a number from ${min} to ${max}.`)
    }
    return value
}

const LIVE_SECONDS = numberFromEnv('RISU_LIVE_SECONDS', 30, 5, 86_400)
const LIVE_SEED = numberFromEnv('RISU_LIVE_SEED', 1, 0, 1_000_000)
const LIVE_COMMITTERS = Math.floor(numberFromEnv('RISU_LIVE_COMMITTERS', 3, 2, 4))
const LIVE_STARVE = process.env.RISU_LIVE_STARVE === '1'

async function caught(promise: Promise<unknown>): Promise<unknown> {
    return await promise.then(() => {
        throw new Error('The call resolved; it was expected to reject.')
    }, (error: unknown) => error)
}

function bytes(...values: number[]): Uint8Array {
    return Uint8Array.from(values)
}

// ---- the live run ----

describe('a live run of several clients against one server', () => {
    let fixture: NodeServerFixture | undefined

    afterAll(async () => {
        await fixture?.stop()
    }, 30_000)

    test('keeps I1 after every operation through lost replies and a restart, and ends clean', async () => {
        fixture = await startNodeServer()
        const report = await runLiveWorkload(fixture, { seconds: LIVE_SECONDS, seed: LIVE_SEED, committers: LIVE_COMMITTERS, restartAt: 0.5, starveCollector: LIVE_STARVE })
        console.info(`LIVE-REPORT ${JSON.stringify({ ...report, endState: { ...report.endState, wanted: report.endState.wanted.length, listing: report.endState.listing.length, serverKeys: report.endState.serverKeys.length } })}`)

        expect(report.violations).toEqual([])
        expect(report.unexpected).toEqual([])
        expect(report.counts['server:restart']).toBe(1)

        // The faults really happened, on every kind of write the protocol makes.
        expect(report.repliesDropped['unit-write'] ?? 0).toBeGreaterThan(0)
        expect(report.repliesDropped['commit-write'] ?? 0).toBeGreaterThan(0)
        expect(report.repliesDropped['remove-checked'] ?? 0).toBeGreaterThan(0)

        // The run did protocol work and the observer judged it.
        expect(report.counts['commit:committed'] ?? 0).toBeGreaterThan(0)

        // Collection applied batches in the main run, whose writers kept committing. A main run whose collector had applied none
        // at the end of its length was extended (up to three times that length); if it still had none, the writers paused and the
        // collector ran alone for a bounded number of passes. Those batches are counted under '-quiet', so the report shows which
        // phase applied them; they count here because commits that outpace every removal starve a collector without a defect in it.
        expect(report.extendedMs).toBeLessThanOrEqual(LIVE_SECONDS * 1000 * 3)
        const appliedLive = report.mainCounts['gc:batches-applied'] ?? 0
        const appliedQuiet = report.mainCounts['gc:batches-applied-quiet'] ?? 0
        expect(
            appliedLive + appliedQuiet,
            `The collector applied no batch: ${appliedLive} with the writers active, ${appliedQuiet} after they paused (${report.mainCounts['gc:quiet-passes'] ?? 0} writer-free passes)`,
        ).toBeGreaterThan(0)
        expect((report.mainCounts['gc:keys-deleted'] ?? 0) + (report.mainCounts['gc:keys-deleted-quiet'] ?? 0)).toBeGreaterThan(0)
        expect(report.counts['observer:ok'] ?? 0).toBeGreaterThan(0)

        // A check reports an unreachable server only while the server restarts, plus a margin for a request
        // that was already in flight when it answered again.
        const restarted = report.restartWindow
        expect(restarted).not.toBeNull()
        if (restarted !== null) {
            expect(report.unavailableAt.filter((at) => at < restarted.from || at > restarted.to + RESTART_MARGIN_MS)).toEqual([])
        }

        // Partial visibility of a multi-key retire was exercised: the observer walked during a retire and a
        // sampler read a listing that held some of a batch's keys and not all of them, in the main run or in
        // the retire phase (the two counts are reported apart).
        expect(report.counts['observer:walks-during-retire'] ?? 0).toBeGreaterThan(0)
        expect((report.mainCounts['retire:partial-seen'] ?? 0) + (report.phaseCounts['retire:partial-seen'] ?? 0)).toBeGreaterThan(0)

        // The end state is quiet: no marker, no pin, the last pass found nothing to collect, and the
        // server holds exactly the commit key and the trees it names.
        const end = report.endState
        expect(end.snapshot).toBe('stable')
        expect(end.missing).toEqual([])
        expect(end.damaged).toEqual([])
        expect(end.commit.staging).toBe(false)
        expect(end.commit.pins).toBe(0)
        expect(end.lastGc).toMatchObject({ status: 'done', deleted: 0 })
        expect(end.lastGc !== null && end.lastGc.status === 'done' ? end.lastGc.stopped : 'refused').toBeUndefined()
        expect(end.listing).toEqual(end.wanted)
        expect(end.serverKeys).toEqual([COMMIT_KEY, ...end.wanted].sort())
    }, (LIVE_SECONDS * 4 + 240) * 1000)
})

describe('a live run with the aged collector', () => {
    let fixture: NodeServerFixture | undefined

    afterAll(async () => {
        await fixture?.stop()
    }, 30_000)

    const AGED_MIN_AGE_MS = 1500

    // Guard and diagnostic of the age rule under the live workload (L1): the same writers, lost replies and restart, with a
    // collector that retires a unit only on its third sighting a minimum age apart. The observer judges I1 as above; the ledger
    // judges each retire that applied with a reply (a lost-reply retire is not judged) against the observed namings, except units
    // whose flight from upload to commit exceeded the minimum age (counted and printed). While the writers run, bulk markers and
    // commits usually refuse or conflict the aged pass, so most judged retires apply in the writer-free phase; the binding of the
    // record and the retires to the commit key is pinned by the real-server cases of gcPassAged.test.ts. The minimum age is
    // injected through the pass's dependencies, never a page option.
    test('keeps I1, and retires only units no observed state named within the minimum age', async () => {
        fixture = await startNodeServer()
        const report = await runLiveWorkload(fixture, { seconds: LIVE_SECONDS, seed: LIVE_SEED, committers: LIVE_COMMITTERS, restartAt: 0.5, aged: { minAgeMs: AGED_MIN_AGE_MS } })
        console.info(`LIVE-AGED-REPORT ${JSON.stringify({ counts: report.counts, mainCounts: report.mainCounts, agedWindow: report.agedWindow })}`)

        expect(report.violations).toEqual([])
        expect(report.unexpected).toEqual([])
        expect(report.counts['server:restart']).toBe(1)
        expect(report.counts['commit:committed'] ?? 0).toBeGreaterThan(0)
        expect(report.counts['observer:ok'] ?? 0).toBeGreaterThan(0)

        const window = report.agedWindow
        expect(window).not.toBeNull()
        expect(window?.violations).toEqual([])
        expect(window?.retired ?? 0, `No aged retire was applied (mainCounts ${JSON.stringify(report.mainCounts)})`).toBeGreaterThan(0)
        expect(report.endState.snapshot).toBe('stable')
        expect(report.endState.missing).toEqual([])
        expect(report.endState.damaged).toEqual([])
    }, (LIVE_SECONDS * 4 + 240) * 1000)
})

// ---- the client's refusal of a stub proxy ----

describe('the client refuses a proxy that answers a guarded route with a page or a 405', () => {
    let fixture: NodeServerFixture
    let proxy: GuardedProxy

    beforeAll(async () => {
        fixture = await startNodeServer()
        proxy = await startGuardedProxy(fixture.baseUrl)
    }, 60_000)

    afterAll(async () => {
        await proxy?.stop()
        await fixture?.stop()
    }, 30_000)

    test.each([
        ['html-200', '200 without the guarded marker'],
        ['method-405', '405'],
    ] as const)('%s: every guarded call fails as a backend failure that applied nothing, and collection refuses', async (mode, observed) => {
        const env = defaultKeyEnv
        const direct = openLiveClient(fixture, 'direct', env)
        await buildSeed(direct.store, env)
        const before = await saveDirectoryContents(fixture)

        proxy.setMode(mode)
        proxy.forwarded.length = 0
        const store = createNodeHttpStore({ baseUrl: proxy.baseUrl, authHeader: () => fixture.authHeader() })
        const backend = createNodeBackend(store)
        const committer = createCommitter(backend, { owner: freshOwnerId(env), env })
        const read = await backend.readCommit()
        const orphan = newUnitKey(env)

        const lacks = (capability: 'check-only' | 'retire') => ({
            name: 'Store2BackendFailureError',
            cause: { name: 'ServerLacksCapabilityError', capability, mayHaveApplied: false },
        })
        const described = (error: unknown) => {
            expect(error).toBeInstanceOf(Store2BackendFailureError)
            const cause = error instanceof Error ? error.cause : undefined
            expect(cause).toBeInstanceOf(ServerLacksCapabilityError)
            expect(cause instanceof ServerLacksCapabilityError ? cause.observed : '').toContain(observed)
            return {
                name: (error as Error).name,
                cause: cause instanceof ServerLacksCapabilityError ? { name: cause.name, capability: cause.capability, mayHaveApplied: cause.mayHaveApplied } : null,
            }
        }
        expect(described(await caught(backend.casCommit(read.token, bytes(1))))).toEqual(lacks('check-only'))
        expect(described(await caught(backend.putUnit(orphan, bytes(1))))).toEqual(lacks('check-only'))
        expect(described(await caught(backend.commitOrdinary(read.token, [{ key: orphan, bytes: bytes(1) }], bytes(2))))).toEqual(lacks('check-only'))
        expect(described(await caught(backend.casFence((await backend.readFence()).token, bytes(3))))).toEqual(lacks('check-only'))
        expect(described(await caught(backend.removeBatch([orphan], read.token, (await backend.readFence()).token)))).toEqual(lacks('retire'))

        const committed = await committer.commit(read, treeRequest(1))
        expect(committed.status).toBe('failed')
        expect(committed.status === 'failed' ? committed.cause : null).toBeInstanceOf(Store2BackendFailureError)

        const guarded = store.guarded
        if (guarded === undefined) {
            throw new Error('The Node store offers no guarded operations.')
        }
        const collected = await gcPass({ backend, kind: 'node', idleReason: () => null, probe: () => guarded.probe() })
        expect(collected).toMatchObject({ status: 'refused', reason: 'capability-missing' })

        // No request reached the server's write or remove routes, guarded or not, and the store is unchanged.
        expect(proxy.forwarded.filter((entry) => /\/api\/(write|remove|caps)/.test(entry))).toEqual([])
        expect(await saveDirectoryContents(fixture)).toEqual(before)
    })
})

// ---- a real 431 ----

describe('a real 431 from the server\'s own header limit', () => {
    let fixture: NodeServerFixture

    afterAll(async () => {
        await fixture?.stop()
    }, 30_000)

    test('a commit whose check-only list does not fit is refused as a list-too-long failure that applied nothing', async () => {
        // A request with a few units fits; one naming sixty units does not.
        fixture = await startNodeServer({ nodeArgs: headerLimitArgs(3000) })
        const env = defaultKeyEnv
        const store = createNodeHttpStore({
            baseUrl: fixture.baseUrl,
            authHeader: () => fixture.authHeader(),
            maxCheckOnlyKeys: 1000,
            guardedHeaderBytes: 1_000_000,
        })
        const backend = createNodeBackend(store)
        const unitsOf = (count: number) => Array.from({ length: count }, () => ({ key: newUnitKey(env), bytes: bytes(7) }))

        await backend.commitOrdinary((await backend.readCommit()).token, unitsOf(3), bytes(1))
        expect((await store.read(COMMIT_KEY)).bytes).toEqual(bytes(1))

        const units = unitsOf(60)
        const error = await caught(backend.commitOrdinary((await backend.readCommit()).token, units, bytes(2)))
        // A 431 sent while the request is still being written can surface as a socket reset instead; the client
        // then reports an unknown outcome, which is safe because nothing was applied.
        if (error instanceof Store2BackendFailureError) {
            expect(error.cause).toBeInstanceOf(StoreCheckListTooLongError)
            expect(error.cause).toMatchObject({ keyCount: 60, sent: true, mayHaveApplied: false })
        } else {
            expect(error).toBeInstanceOf(Store2UnknownOutcomeError)
            expect((error as Error).cause).toBeInstanceOf(StoreOutcomeUnknownError)
        }
        console.info(`LIVE-431 ${error instanceof Error ? `${error.name} / ${error.cause instanceof Error ? error.cause.name : 'none'}` : String(error)}`)
        expect((await store.read(COMMIT_KEY)).bytes).toEqual(bytes(1))
        for (const unit of units) {
            expect((await store.read(unit.key)).bytes).toEqual(bytes(7))
        }
    }, 120_000)
})

// ---- write errors ----

const BODY_LIMIT = createRequire(import.meta.url)('../../../../server/node/bodyLimit.cjs') as { NODE_BODY_LIMIT_BYTES: number }

const WRITE_FAULT_PRELOAD = fileURLToPath(new URL('./nodeWriteFaults.cjs', import.meta.url))
const OVERSIZED_BODY_BYTES = BODY_LIMIT.NODE_BODY_LIMIT_BYTES + 1024 * 1024

interface WriteAnswer {
    status: number
    contentType: string
    text: string
    json: { error?: unknown, code?: unknown, message?: unknown, stack?: unknown } | null
    guardedMarker: string | null
}

// The parsed message is checked, not the raw text: a JSON body escapes newlines, so a stack inside `message` never shows in the text.
function expectNoStackOrAbsolutePath(fixture: NodeServerFixture, answer: WriteAnswer): void {
    const message = String(answer.json?.message)
    expect(message).not.toMatch(/\n\s+at /)
    expect(message).not.toMatch(/:\d+:\d+/)
    expect(message).not.toMatch(/[A-Za-z]:[\\/]|(?:^|[\s'"])\/[^\s'"]+\/[^\s'"]+/)
    expect(message).not.toContain(dirname(fixture.saveDir))
    expect(answer.text).not.toContain(dirname(fixture.saveDir))
}

async function writeAnswer(fixture: NodeServerFixture, route: '/api/write' | '/api/write-checked', key: string, body: Uint8Array): Promise<WriteAnswer> {
    const response = await fetch(`${fixture.baseUrl}${route}`, {
        method: 'POST',
        headers: { 'file-path': hexOfKey(key), 'risu-auth': await fixture.authHeader(), 'content-type': 'application/octet-stream', ...(route === '/api/write-checked' ? { 'check-only-count': '0', 'own-condition-count': '0' } : {}) },
        body: body as Uint8Array<ArrayBuffer>,
    })
    const text = await response.text()
    let json: WriteAnswer['json'] = null
    try {
        json = JSON.parse(text)
    } catch {
        // A non-JSON answer is reported as such by the assertions on `json`.
    }
    return { status: response.status, contentType: response.headers.get('content-type') ?? '', text, json, guardedMarker: response.headers.get('risu-storage-guarded') }
}

describe('write errors of the server are JSON without stack or absolute paths', () => {
    let fixture: NodeServerFixture

    beforeAll(async () => {
        fixture = await startNodeServer({ nodeArgs: ['--require', WRITE_FAULT_PRELOAD] })
    }, 60_000)

    afterAll(async () => {
        await fixture?.stop()
    }, 30_000)

    test.each(['/api/write', '/api/write-checked'] as const)('%s answers a body over the limit with 413 JSON, code PAYLOAD_TOO_LARGE and the limit from the shared constant', async (route) => {
        const answer = await writeAnswer(fixture, route, `oversized/${route}`, new Uint8Array(OVERSIZED_BODY_BYTES))

        expect(answer.status).toBe(413)
        expect(answer.contentType).toContain('application/json')
        expect(answer.json).toMatchObject({ error: 'Storage payload is too large', code: 'PAYLOAD_TOO_LARGE', message: `Storage writes are limited to ${BODY_LIMIT.NODE_BODY_LIMIT_BYTES / (1024 * 1024)} MiB.` })
        expect(answer.text).not.toContain('node_modules')
        expectNoStackOrAbsolutePath(fixture, answer)
        // Only the guarded route marks its answers, so the client can tell a refusal of the guarded write from the plain one.
        expect(answer.guardedMarker).toBe(route === '/api/write-checked' ? '1' : null)
    }, 60_000)

    test.each(['/api/write', '/api/write-checked'] as const)('%s answers a failed file write with JSON, a path relative to the working directory and no stack', async (route) => {
        const key = `directory-target/${route}`
        // A directory in the key's place makes the final rename fail.
        await mkdir(join(fixture.saveDir, hexOfKey(key)))

        const answer = await writeAnswer(fixture, route, key, new Uint8Array([1, 2, 3]))

        expect(answer.status).toBe(500)
        expect(answer.contentType).toContain('application/json')
        expect(answer.json).toMatchObject({ error: 'Failed to write storage item' })
        expect(typeof answer.json?.code).toBe('string')
        expect(answer.json?.stack).toBeUndefined()
        expectNoStackOrAbsolutePath(fixture, answer)
        expect(String(answer.json?.message)).toContain(`.${sep}save${sep}${hexOfKey(key)}`)
    })

    test.each([['ENOSPC'], ['EDQUOT']] as const)('%s on the file write answers 507 JSON on both routes, and the next write succeeds once the fault is gone', async (code) => {
        const marker = join(dirname(fixture.saveDir), 'inject-write-fail')
        await writeFile(marker, code)
        try {
            for (const route of ['/api/write', '/api/write-checked'] as const) {
                const answer = await writeAnswer(fixture, route, `full-disk/${code}/${route}`, new Uint8Array([1]))
                expect(answer.status).toBe(507)
                expect(answer.contentType).toContain('application/json')
                expect(answer.json).toMatchObject({ error: 'Failed to write storage item', code })
                expectNoStackOrAbsolutePath(fixture, answer)
            }
        } finally {
            await rm(marker, { force: true })
        }
        expect((await writeAnswer(fixture, '/api/write', `full-disk/${code}/after`, new Uint8Array([1]))).status).toBe(200)
    })

    test('guard: a revision conflict is still a 409 with the current revision', async () => {
        const key = 'conflict/key'
        const first = await writeAnswer(fixture, '/api/write', key, new Uint8Array([1]))
        expect(first.status).toBe(200)
        const response = await fetch(`${fixture.baseUrl}/api/write`, {
            method: 'POST',
            headers: { 'file-path': hexOfKey(key), 'risu-auth': await fixture.authHeader(), 'content-type': 'application/octet-stream', 'if-match-revision': '0' },
            body: new Uint8Array([2]),
        })
        expect(response.status).toBe(409)
        expect(await response.json()).toMatchObject({ error: 'Revision conflict', currentRevision: 1 })
    })
})

// ---- a real 429 ----

// The storage routes' limiter, found by its name and not by its figure: the asset limiter beside it has the same one.
const STORAGE_LIMITER_MAX = /(const storageRouteLimiter = rateLimit\(\{[^}]*?)max: 20000,/

describe('a real 429 from the server\'s storage limiter', () => {
    let extracted: ExtractedServer | undefined
    let fixture: NodeServerFixture | undefined

    afterAll(async () => {
        await fixture?.stop()
        await extracted?.dispose()
    }, 30_000)

    test('a removal or a mark read that is answered 429 past the client\'s retries stops the pass with nothing deleted, and I1 holds', async () => {
        // The current server, copied into a temporary directory, with the storage limiter alone refusing
        // every request that carries a test header. Nothing under `server/node/` changes.
        extracted = await copyCurrentServer()
        const original = await readFile(extracted.script, 'utf8')
        expect(original.match(/max: 20000,/g)).toHaveLength(2)
        const patched = original.replace(STORAGE_LIMITER_MAX, '$1max: (req) => (req.headers[\'x-test-deny\'] === \'1\' ? 0 : 20000),')
        expect(patched).not.toBe(original)
        expect(patched.match(/max: 20000,/g)).toHaveLength(1)
        await writeFile(extracted.script, patched)
        const live = await startNodeServer({ serverScript: extracted.script })
        fixture = live

        const env = defaultKeyEnv
        const seeded = await buildSeed(openLiveClient(live, 'direct', env).store, env)
        const watcher = createNodeHttpStore({ baseUrl: live.baseUrl, authHeader: () => live.authHeader() })
        const observer = createObserver(watcher, new RetireWindow(), new Tally())
        await observer.check('seed')

        const deny = { removals: false, unitReads: false }
        const counts = { answered429: 0, slept: 0 }
        const topLevel = new Set([hexOfKey(COMMIT_KEY), hexOfKey(FENCE_KEY)])
        const denying: FetchLike = async (url, init) => {
            const kind = guardedKindOf(url, init)
            const headers = new Headers(init?.headers)
            const targeted = (deny.removals && kind === 'remove-checked') || (deny.unitReads && kind === 'read' && !topLevel.has(headers.get('file-path') ?? ''))
            if (targeted) {
                headers.set('x-test-deny', '1')
            }
            const response = await fetch(url, { ...init, headers })
            if (response.status === 429) {
                counts.answered429++
            }
            return response
        }
        // The client retries a 429; its wait is injected, so the five tries are spent at once and the last 429 reaches the caller.
        const store = createNodeHttpStore({
            baseUrl: live.baseUrl,
            authHeader: () => live.authHeader(),
            fetch: denying,
            sleep: async () => { counts.slept++ },
        })
        const guarded = store.guarded
        if (guarded === undefined) {
            throw new Error('The Node store offers no guarded operations.')
        }
        const backend = createNodeBackend(store)
        const pass = () => gcPass({ backend, kind: 'node', idleReason: () => null, probe: () => guarded.probe() })
        const expectI1 = async (label: string) => {
            await observer.check(label)
            expect(observer.violations).toEqual([])
            const outcome = await observer.snapshot()
            expect(outcome.status).toBe('stable')
            expect(outcome.status === 'stable' ? outcome.snapshot.missing : null).toEqual([])
        }
        const before = await saveDirectoryContents(live)
        const commitBefore = (await watcher.read(COMMIT_KEY)).bytes

        // The removal batch is refused: a definite failure, and the first batch deleted nothing.
        deny.removals = true
        const removalAnswers = counts.answered429
        const refusedRemoval = await pass()
        expect(counts.answered429 - removalAnswers).toBeGreaterThanOrEqual(5)
        expect(counts.slept).toBeGreaterThanOrEqual(4)
        expect(refusedRemoval).toEqual({ status: 'done', deleted: 0, batches: 0, stopped: 'backend-failure' })
        expect((await watcher.read(COMMIT_KEY)).bytes).toEqual(commitBefore)
        expect(await saveDirectoryContents(live)).toEqual(before)
        await expectI1('after the refused removal')

        // The mark's unit reads are refused: the pass is refused before any batch.
        deny.removals = false
        deny.unitReads = true
        const readAnswers = counts.answered429
        const refusedMark = await pass()
        expect(counts.answered429 - readAnswers).toBeGreaterThanOrEqual(5)
        expect(refusedMark).toMatchObject({ status: 'refused', reason: 'mark-refused' })
        expect((await watcher.read(COMMIT_KEY)).bytes).toEqual(commitBefore)
        expect(await saveDirectoryContents(live)).toEqual(before)
        await expectI1('after the refused mark')

        // Control: the same client and server, nothing refused, collect exactly the two orphans.
        deny.unitReads = false
        expect(await pass()).toEqual({ status: 'done', deleted: seeded.orphans.length, batches: 1 })
        for (const key of seeded.orphans) {
            expect((await watcher.read(key)).bytes).toBeNull()
        }
        await expectI1('after the control pass')
    }, 120_000)
})

// ---- a real 429 on the write side ----

describe('a real 429 on the write side: unit writes and commit-key writes', () => {
    // Every test opens its own server; each is stopped and its copy removed after that test, so none outlives it.
    const opened: { extracted: ExtractedServer, fixture: NodeServerFixture | undefined }[] = []

    afterEach(async () => {
        for (const entry of opened.splice(0)) {
            await entry.fixture?.stop()
            await entry.extracted.dispose()
        }
    }, 30_000)

    /** The current server with the storage limiter refusing requests that carry the test header, a seeded store and a committer whose client sends it for the kinds `deny` names. */
    async function openLimited(database?: Database) {
        const extracted = await copyCurrentServer()
        const entry: { extracted: ExtractedServer, fixture: NodeServerFixture | undefined } = { extracted, fixture: undefined }
        opened.push(entry)
        const original = await readFile(extracted.script, 'utf8')
        expect(original.match(/max: 20000,/g)).toHaveLength(2)
        const patched = original.replace(STORAGE_LIMITER_MAX, '$1max: (req) => (req.headers[\'x-test-deny\'] === \'1\' ? 0 : 20000),')
        expect(patched).not.toBe(original)
        expect(patched.match(/max: 20000,/g)).toHaveLength(1)
        await writeFile(extracted.script, patched)
        const live = await startNodeServer({ serverScript: extracted.script })
        entry.fixture = live

        const env = defaultKeyEnv
        const direct = openLiveClient(live, 'direct', env)
        // A database seeds the tree of the page's own save loop; without one, two plain trees and two orphans.
        const seededTree = database === undefined ? undefined : await seedTree(direct.backend, database, env, fakeLists)
        const seeded = seededTree === undefined ? await buildSeed(direct.store, env) : undefined
        const watcher = createNodeHttpStore({ baseUrl: live.baseUrl, authHeader: () => live.authHeader() })
        const observer = createObserver(watcher, new RetireWindow(), new Tally())
        await observer.check('seed')

        // `kinds` are refused from the start; `afterFirstCommitWrite` lets one commit-key write through and refuses every later one.
        const deny = { kinds: new Set<string>(), afterFirstCommitWrite: false, commitWritesLanded: 0 }
        const counts = { answered429: 0, slept: 0 }
        const denying: FetchLike = async (url, init) => {
            const kind = guardedKindOf(url, init)
            const headers = new Headers(init?.headers)
            if (deny.kinds.has(kind) || (deny.afterFirstCommitWrite && kind === 'commit-write' && deny.commitWritesLanded >= 1)) {
                headers.set('x-test-deny', '1')
            }
            const response = await fetch(url, { ...init, headers })
            if (response.status === 429) {
                counts.answered429++
            } else if (kind === 'commit-write' && response.ok) {
                deny.commitWritesLanded++
            }
            return response
        }
        // The client retries a 429; its wait is injected, so the tries are spent at once and the last 429 reaches the caller.
        const store = createNodeHttpStore({ baseUrl: live.baseUrl, authHeader: () => live.authHeader(), fetch: denying, sleep: async () => { counts.slept++ } })
        const backend = createNodeBackend(store)
        const owner = freshOwnerId(env)
        const committer = createCommitter(backend, { owner, env })
        const expectI1 = async (label: string) => {
            await observer.check(label)
            expect(observer.violations).toEqual([])
            const outcome = await observer.snapshot()
            expect(outcome.status).toBe('stable')
            expect(outcome.status === 'stable' ? outcome.snapshot.missing : null).toEqual([])
        }
        return { live, seeded, seededTree, watcher, deny, counts, committer, owner, env, expectI1 }
    }

    // New behaviour against the current server: a write answered 429 past the client's tries is a definite failure (`NOTHING_APPLIED_STATUSES`),
    // so the commit reports `failed`, the commit key is byte-identical, and the next pass after the limiter lifts commits.
    test('a unit write or a commit-key write answered 429 past the client\'s tries leaves the commit key unchanged, I1 holds, and the next pass commits', async () => {
        const { watcher, deny, counts, committer, expectI1 } = await openLimited()
        const commitBefore = (await watcher.read(COMMIT_KEY)).bytes
        const tryCommit = async (extra: number, tag: string) => await committer.commit(await committer.readCommit(), treeRequest(extra, { tag }))

        // An ordinary commit whose unit uploads are refused.
        deny.kinds = new Set(['unit-write'])
        let answers = counts.answered429
        const refusedUnits = await tryCommit(0, 'u')
        expect(counts.answered429 - answers).toBeGreaterThanOrEqual(5)
        expect(refusedUnits.status).toBe('failed')
        expect((await watcher.read(COMMIT_KEY)).bytes).toEqual(commitBefore)
        await expectI1('after the refused unit write')

        // An ordinary commit whose commit-key write is refused.
        deny.kinds = new Set(['commit-write'])
        answers = counts.answered429
        const refusedCommit = await tryCommit(0, 'c')
        expect(counts.answered429 - answers).toBeGreaterThanOrEqual(5)
        expect(refusedCommit.status).toBe('failed')
        expect((await watcher.read(COMMIT_KEY)).bytes).toEqual(commitBefore)
        await expectI1('after the refused commit-key write')

        // A bulk commit whose marker write is refused: nothing is staged and no marker stands.
        answers = counts.answered429
        const refusedMarker = await tryCommit(BULK_UNIT_THRESHOLD - 8, 'b')
        expect(counts.answered429 - answers).toBeGreaterThanOrEqual(5)
        expect(refusedMarker.status).toBe('failed')
        expect((await watcher.read(COMMIT_KEY)).bytes).toEqual(commitBefore)
        await expectI1('after the refused marker write')

        // The limiter lifts: the next pass commits, ordinary and bulk.
        deny.kinds = new Set()
        const ordinary = await tryCommit(0, 'ok-ordinary')
        expect(ordinary.status).toBe('committed')
        await expectI1('after the ordinary commit')
        const bulk = await tryCommit(BULK_UNIT_THRESHOLD - 8, 'ok-bulk')
        expect(bulk).toMatchObject({ status: 'committed', mode: 'bulk' })
        const landed = classifyCommitRead(await watcher.read(COMMIT_KEY))
        expect(landed.status === 'parsed' ? [landed.value.current?.key, landed.value.staging] : landed.status).toEqual([bulk.status === 'committed' ? bulk.manifestKey : null, null])
        await expectI1('after the bulk commit')
        expect(counts.slept).toBeGreaterThanOrEqual(12)
    }, 120_000)

    // New behaviour: a bulk commit whose marker landed and whose later commit-key writes are refused leaves its marker standing
    // (the clear is refused too); the marker is its own owner's, a peer's bulk commit is refused while it stands, and the owner clears it
    // once the limiter lifts. A bulk commit whose unit uploads are refused clears its own marker in the same call.
    test('a bulk marker left by refused commit-key writes is the owner\'s to clear; refused unit uploads clear it at once', async () => {
        const { live, watcher, deny, counts, committer, owner, expectI1 } = await openLimited()
        const commitBefore = (await watcher.read(COMMIT_KEY)).bytes
        const bulkRequest = (tag: string) => treeRequest(BULK_UNIT_THRESHOLD - 8, { tag })

        // The marker lands, then the final write and the clear are both refused.
        deny.afterFirstCommitWrite = true
        const answers = counts.answered429
        const stranded = await committer.commit(await committer.readCommit(), bulkRequest('stranded'))
        expect(counts.answered429 - answers).toBeGreaterThanOrEqual(10)
        expect(stranded).toMatchObject({ status: 'abandoned', reason: 'upload-failed', cleared: { status: 'failed' } })
        const standing = classifyCommitRead(await watcher.read(COMMIT_KEY))
        expect(standing.status).toBe('parsed')
        const marker = standing.status === 'parsed' ? standing.value.staging : null
        expect(marker?.owner).toBe(owner)
        await expectI1('with the marker standing')

        // The limiter lifts. Another owner's bulk commit is refused by the standing marker; the owner clears its own.
        deny.afterFirstCommitWrite = false
        const peer = createCommitter(createNodeBackend(createNodeHttpStore({ baseUrl: live.baseUrl, authHeader: () => live.authHeader() })), { owner: freshOwnerId(defaultKeyEnv), env: defaultKeyEnv })
        const refused = await peer.commit(await peer.readCommit(), bulkRequest('peer'))
        expect(refused).toMatchObject({ status: 'refused', reason: 'marker-present' })
        const cleared = await committer.abandonClear(await committer.readCommit(), owner, marker?.prefix ?? '')
        expect(cleared.status).toBe('cleared')
        const after = classifyCommitRead(await watcher.read(COMMIT_KEY))
        const first = classifyCommitRead({ bytes: commitBefore })
        expect(after.status === 'parsed' && first.status === 'parsed' ? [after.value.staging, after.value.current?.key] : 'unparsed').toEqual([null, first.status === 'parsed' ? first.value.current?.key : 'unparsed'])
        await expectI1('after the owner\'s clear')

        // The marker landed and every unit upload is refused: the bulk commit clears its own marker before it returns.
        deny.kinds = new Set(['unit-write'])
        const selfCleared = await committer.commit(await committer.readCommit(), bulkRequest('self-cleared'))
        expect(selfCleared).toMatchObject({ status: 'abandoned', reason: 'upload-failed', cleared: { status: 'cleared' } })
        const clean = classifyCommitRead(await watcher.read(COMMIT_KEY))
        expect(clean.status === 'parsed' ? clean.value.staging : clean.status).toBeNull()
        await expectI1('after the self-cleared bulk')

        // And the next pass commits.
        deny.kinds = new Set()
        const next = await committer.commit(await committer.readCommit(), bulkRequest('next'))
        expect(next).toMatchObject({ status: 'committed', mode: 'bulk' })
        await expectI1('after the next bulk commit')
    }, 120_000)

    // New behaviour against the current server: the page's own save loop, over the live Node backend, reports the refused write as a
    // failed save, keeps the edit, retries while the limiter refuses, and commits it once the limiter lifts.
    test('the save loop reports a save whose commit-key write is answered 429, retries it, and commits the edit once the limiter lifts', async () => {
        const database = JSON.parse(JSON.stringify(buildSmall(3))) as Database
        const { watcher, deny, counts, committer, env, seededTree, expectI1 } = await openLimited(database)
        if (seededTree === undefined) {
            throw new Error('The database was not seeded.')
        }
        const previous = previousFrom(seededTree.tree)
        const live = JSON.parse(JSON.stringify(database)) as Database
        const state = { due: false, dirty: false, saved: 0, stopped: false }
        const failures: Array<{ error: unknown, attempts: number }> = []
        const crashed: unknown[] = []
        const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
        const reloadFlag = { state: false }
        let tail: Promise<void> = Promise.resolve()
        const idle = () => new Promise<void>((resolve) => { if (!state.stopped) { setTimeout(resolve, 2) } })
        const port: Store2LoopPort = {
            tracker,
            reloadFlag,
            getDatabase: () => live,
            mergeBack(target, snapshot) {
                for (const chaId of snapshot.character) {
                    if (!target.character.includes(chaId)) {
                        target.character.push(chaId)
                    }
                }
            },
            liveCheck: () => {},
            sweep: () => {},
            isDue: () => state.due,
            isDirty: () => state.dirty,
            hasDrafts: () => false,
            beginIteration() { state.due = false },
            endIteration() {},
            snapshotTaken() { state.dirty = false },
            requestPass() { state.dirty = true; state.due = true },
            unsavable() {},
            saved() { state.saved += 1 },
            broadcast() {},
            peerHeard: () => false,
            setStopped() {},
            reportFailure(error, attempts) {
                failures.push({ error, attempts })
                return 1
            },
            reportUncountedFailure: () => 1,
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
            wait: idle,
            sleep: () => idle(),
            sleepForever: () => new Promise<never>(() => {}),
            now: () => Date.now(),
        }
        const context: Store2SaveContext = { session: { kind: 'node', committer }, previous, lists: fakeLists, env, peer: createPeerDouble(), idleNet: null }
        const running = runStore2SaveLoop(context, port).catch((error: unknown) => { crashed.push(error) })
        try {
            const commitBefore = (await watcher.read(COMMIT_KEY)).bytes
            const answers = counts.answered429

            // One edit, saved while every commit-key write is refused.
            deny.kinds = new Set(['commit-write'])
            ;(live.characters[0] as unknown as { name: string }).name = 'edited under a 429'
            tracker.character.push(String((live.characters[0] as unknown as { chaId: string }).chaId))
            state.dirty = true
            state.due = true
            await until(() => failures.length >= 2, 'two reported failures', 20_000)
            expect(state.saved).toBe(0)
            expect(counts.answered429 - answers).toBeGreaterThanOrEqual(5)
            expect(failures[0].error).toBeInstanceOf(Store2BackendFailureError)
            expect(failures[1].attempts).toBeGreaterThan(failures[0].attempts)
            expect((await watcher.read(COMMIT_KEY)).bytes).toEqual(commitBefore)
            await expectI1('while the save loop is refused')

            // The limiter lifts: the next pass commits the same edit.
            deny.kinds = new Set()
            await until(() => state.saved >= 1, 'a saved pass', 20_000)
            expect((await watcher.read(COMMIT_KEY)).bytes).not.toEqual(commitBefore)
            const stored = classifyCommitRead(await watcher.read(COMMIT_KEY))
            expect(stored.status === 'parsed' ? stored.value.staging : stored.status).toBeNull()
            await expectI1('after the save loop committed')
            expect(crashed).toEqual([])
        } finally {
            state.stopped = true
            void running
        }
    }, 120_000)
})

// ---- the published releases ----

interface SeededStore {
    a: { manifest: string, at: number }
    b: { manifest: string, at: number }
    commit: CommitKey
    orphans: string[]
}

/** Writes two complete trees, a commit key naming one as current and one as retained, and two orphan units, through plain writes. */
async function buildSeed(store: ByteStore, env: KeyEnv): Promise<SeededStore> {
    const context = (seq: number): BuildContext => ({
        mint: { shard: () => newShardKey(env), unit: () => newUnitKey(env), manifest: () => newManifestKey(env) },
        seq,
        now: env.now(),
    })
    const trees: { manifest: string, at: number, body: Manifest }[] = []
    for (const [index, tag] of ['a', 'b'].entries()) {
        const record: BuildRecord[] = []
        const built = buildTree(0, context(index + 1), tag, record)
        for (const unit of [...built.units, { key: built.manifest.key, bytes: encodeUnit(UNIT_TYPE.manifest, built.manifest.body) }]) {
            await store.write(unit.key, unit.bytes, 'unconditional')
        }
        trees.push({ manifest: built.manifest.key, at: env.now(), body: built.manifest.body })
    }
    const [a, b] = trees
    const first = firstCommitKey({ current: { key: a.manifest, at: a.at }, staging: null, manifests: [a.body] }, env)
    const commit = nextCommitKey(first, { current: { key: b.manifest, at: b.at }, retained: [{ key: a.manifest, at: a.at }], manifests: [b.body] }, env)
    await store.write(COMMIT_KEY, encodeUnit(UNIT_TYPE.commit, commit), 'unconditional')
    const orphans = [newUnitKey(env), newUnitKey(env)]
    for (const key of orphans) {
        await store.write(key, encodeUnit(UNIT_TYPE.preset, { v: 1, tag: 'orphan' }), 'unconditional')
    }
    return { a: { manifest: a.manifest, at: a.at }, b: { manifest: b.manifest, at: b.at }, commit, orphans }
}

// Each capture stands for every published version with the same files. `sha256` is over the captured paths and texts.
const RELEASES = [
    { version: '0.1.3', commit: 'e69ebe03ed9e885f2328e0d226cd24f444a297b8', sha256: '11cb9c57e28ae8335cf4803320746cd356f56fe489015e8d0aa7d815571e065c' },
    { version: '0.1.5', commit: '038304591f51e0bbe7e0d302856b61277c7170df', sha256: 'eed90fa5b5041b94213706e17f4db1657d67f9565e03908e6d4cc6510e4f27c8' },
    { version: '0.1.6', commit: '85fd31b7515d5160669dc6b57cedb9a1ce72e2ae', sha256: 'bc158cd76c68806037609596083c032fa34dad2be6d7080db169073dd692dc36' },
    { version: '0.1.7', commit: 'e1d9747aaa1d9cc3d353740da7e71fb622f6f0ff', sha256: '562a6b352cc48d0899960f02731f9eee20bce1ef610b057ef5356d8fe15652fc' },
] as const

describe('the captures of the published releases', () => {
    test('every capture in the directory is pinned here', async () => {
        const captured = (await readdir(RELEASES_DIRECTORY)).filter((name) => name.endsWith('.json.gz')).sort()
        expect(captured).toEqual(RELEASES.map((release) => `${release.version}.json.gz`))
    })

    test.each(RELEASES)('the capture of $version holds the pinned files of its commit', async ({ version, commit, sha256 }) => {
        const capture = await readReleaseCapture(version)
        expect([capture.version, capture.commit, captureDigest(capture.files)]).toEqual([version, commit, sha256])
    })
})

describe.each(RELEASES)('the protocol between this build and the published releases: $version', ({ version }) => {
    async function expectI1(observer: Observer, label: string): Promise<void> {
        await observer.check(label)
        expect(observer.violations).toEqual([])
        const outcome = await observer.snapshot()
        expect(outcome.status).toBe('stable')
        expect(outcome.status === 'stable' ? outcome.snapshot.missing : null).toEqual([])
    }

    /** A `fetch` over the real network that records `METHOD /path` of every request. */
    function recording(sent: string[]): FetchLike {
        return (url, init) => {
            sent.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`)
            return fetch(url, init)
        }
    }

    /** A value larger than one upload chunk, so it can only travel through the upload routes and the ranged read. */
    function bigValue(): Uint8Array {
        const value = new Uint8Array(NODE_PIECE_BYTES + 1024 * 1024)
        for (let i = 0; i < value.length; i += 4096) {
            value[i] = (i / 4096) % 251
        }
        return value
    }

    const UPLOAD_ROUTES = ['POST /api/upload/begin', 'POST /api/upload/append', 'POST /api/upload/commit', 'GET /api/read-range']

    describe('the current page on the released server', () => {
        let extracted: ExtractedRelease | undefined
        let fixture: NodeServerFixture | undefined

        beforeAll(async () => {
            extracted = await extractRelease(version)
            fixture = await startNodeServer({ serverScript: extracted.script })
        }, 120_000)

        afterAll(async () => {
            await fixture?.stop()
            await extracted?.dispose()
        }, 30_000)

        test('commits, pins, restores, refuses a stale token, uploads and collects through the guarded routes, holding I1', async () => {
            const live = fixture as NodeServerFixture
            const sent: string[] = []
            const store = createNodeHttpStore({ baseUrl: live.baseUrl, authHeader: () => live.authHeader(), fetch: recording(sent) })
            const env = defaultKeyEnv
            const seed = await buildSeed(store, env)
            const observer = createObserver(createNodeHttpStore({ baseUrl: live.baseUrl, authHeader: () => live.authHeader() }), new RetireWindow(), new Tally())
            await observer.check('seed')
            // The seed is written through the plain route; everything after it is the protocol's own traffic.
            sent.length = 0

            const guarded = store.guarded
            if (guarded === undefined) {
                throw new Error('The Node store offers no guarded operations.')
            }
            expect(await guarded.probe()).toEqual({ checkOnly: true, retire: true, pieces: true })

            const backend = createNodeBackend(store)
            const committer = createCommitter(backend, { owner: freshOwnerId(env), env })
            const storedCommit = async () => (await store.read(COMMIT_KEY)).bytes
            const expectCommitted = async (label: string, result: { status: string, bytes?: Uint8Array }) => {
                expect(result.status, label).toBe('committed')
                expect(await storedCommit(), label).toEqual(result.bytes)
                await expectI1(observer, label)
            }

            await expectCommitted('after the ordinary commit', await committer.commit(await committer.readCommit(), treeRequest(1)))
            await expectCommitted('after the pin', await committer.pin(await committer.readCommit(), seed.a.manifest, 'x'))
            await expectCommitted('after the unpin', await committer.unpin(await committer.readCommit(), seed.a.manifest))
            await expectCommitted('after the restore', await committer.restore(await committer.readCommit(), seed.a.manifest))

            const stale = await committer.readCommit()
            await expectCommitted('after the commit that makes the token stale', await committer.pin(stale, seed.a.manifest, 'y'))
            const beforeStale = await storedCommit()
            expect((await committer.commit(stale, treeRequest(2, { tag: 'stale' }))).status).toBe('conflict')
            expect(await storedCommit()).toEqual(beforeStale)
            await expectI1(observer, 'after the stale commit')

            const assetKey = 'assets/release-compatibility.bin'
            const big = bigValue()
            await store.write(assetKey, big, 'unconditional')
            const readBack = (await store.read(assetKey)).bytes
            expect(sent).toEqual(expect.arrayContaining(UPLOAD_ROUTES))
            expect(readBack !== null && Buffer.from(readBack).equals(Buffer.from(big))).toBe(true)
            await expectI1(observer, 'after the upload')

            const collected = await gcPass({ backend, kind: 'node', idleReason: () => null, probe: () => guarded.probe() })
            expect(collected).toMatchObject({ status: 'done' })
            expect(collected.status === 'done' ? collected.stopped : 'refused').toBeUndefined()
            for (const orphan of seed.orphans) {
                expect((await store.read(orphan)).bytes).toBeNull()
            }
            await expectI1(observer, 'after the collection')

            // Guarded writes and removals went through the guarded routes, and nothing fell back to the plain ones.
            expect(sent).toEqual(expect.arrayContaining(['POST /api/write-checked', 'GET /api/remove-checked']))
            expect(sent.filter((entry) => entry === 'POST /api/write' || entry === 'GET /api/remove')).toEqual([])
        }, 120_000)
    })

    describe('the released page on the current server', () => {
        let extracted: ExtractedRelease | undefined
        let fixture: NodeServerFixture | undefined

        beforeAll(async () => {
            extracted = await extractRelease(version)
            fixture = await startNodeServer()
        }, 120_000)

        afterAll(async () => {
            await fixture?.stop()
            await extracted?.dispose()
        }, 30_000)

        test('probes, writes, uploads, lists and retires, and the current page reads the result', async () => {
            const live = fixture as NodeServerFixture
            // The released client has its own error classes, so its errors are compared by name.
            const released = await import(/* @vite-ignore */ pathToFileURL((extracted as ExtractedRelease).clientStore).href) as typeof import('src/ts/storage/store/nodeHttpStore')
            const sent: string[] = []
            const store = released.createNodeHttpStore({ baseUrl: live.baseUrl, authHeader: () => live.authHeader(), fetch: recording(sent) })
            const guarded = store.guarded
            if (guarded === undefined) {
                throw new Error('The released Node store offers no guarded operations.')
            }
            const env = defaultKeyEnv
            expect(await guarded.probe()).toEqual({ checkOnly: true, retire: true, pieces: true })

            // A plain write and read.
            const plain = newUnitKey(env)
            await store.write(plain, bytes(1, 2), 'unconditional')
            expect((await store.read(plain)).bytes).toEqual(bytes(1, 2))

            // A create-only unit, then the commit key written under its own condition with the unit as a check-only entry.
            const unit = newUnitKey(env)
            const uploaded = await guarded.writeChecked(unit, bytes(3), { ifVersion: 0 }, [])
            const absent = await store.read(COMMIT_KEY)
            expect(absent.bytes).toBeNull()
            await guarded.writeChecked(COMMIT_KEY, bytes(4), { ifVersion: absent.version as number }, [{ key: unit, version: uploaded.version as number }])
            const committed = await store.read(COMMIT_KEY)
            expect(committed.bytes).toEqual(bytes(4))

            const stale = await caught(guarded.writeChecked(COMMIT_KEY, bytes(5), { ifVersion: absent.version as number }, []))
            expect(stale).toMatchObject({ name: 'StoreVersionConflictError', key: COMMIT_KEY })
            expect(await store.read(COMMIT_KEY)).toEqual(committed)

            expect((await store.list(STORE2_PREFIX)).sort()).toEqual([plain, unit].sort())

            const assetKey = 'assets/release-compatibility.bin'
            const big = bigValue()
            await store.write(assetKey, big, 'unconditional')
            const readBack = (await store.read(assetKey)).bytes
            expect(sent).toEqual(expect.arrayContaining(UPLOAD_ROUTES))
            expect(readBack !== null && Buffer.from(readBack).equals(Buffer.from(big))).toBe(true)

            // A retire compares the commit key and the fence key, and a top-level key is removed under its own condition.
            const fence = await store.read(FENCE_KEY)
            await guarded.writeChecked(FENCE_KEY, bytes(6), { ifVersion: fence.version as number }, [])
            const fenced = await store.read(FENCE_KEY)
            await guarded.retireChecked([{ key: plain, condition: 'unconditional' }], [
                { key: COMMIT_KEY, version: committed.version as number },
                { key: FENCE_KEY, version: fenced.version as number },
            ])
            await guarded.removeChecked([{ key: FENCE_KEY, condition: { ifVersion: fenced.version as number } }], [])
            // The one plain request is the plain write above: no guarded call fell back to it.
            expect(sent.filter((entry) => entry === 'POST /api/write' || entry === 'GET /api/remove')).toEqual(['POST /api/write'])

            const current = createNodeHttpStore({ baseUrl: live.baseUrl, authHeader: () => live.authHeader() })
            expect(await current.list(STORE2_PREFIX)).toEqual([unit])
            expect((await current.read(unit)).bytes).toEqual(bytes(3))
            expect((await current.read(plain)).bytes).toBeNull()
            expect((await current.read(COMMIT_KEY)).bytes).toEqual(bytes(4))
            expect((await current.read(FENCE_KEY)).bytes).toBeNull()
            const assetRead = (await current.read(assetKey)).bytes
            expect(assetRead !== null && Buffer.from(assetRead).equals(Buffer.from(big))).toBe(true)
        }, 120_000)
    })
})
