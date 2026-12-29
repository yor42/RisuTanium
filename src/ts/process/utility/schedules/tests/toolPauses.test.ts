// @vitest-environment node
/**
 * The desktop's waiting calls (`toolPauses.ts` over `toolPausesFile.ts`). The rules are compared with the Node server's real
 * `createSchedulePauses`: one list of operations goes to both, with one clock and one set of permissions, and status, code and
 * stored state must agree. Entries come from the real builder (`pausedCall.ts`). MOCKED: the page's byte store.
 */
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { cleanupTempDirs, createRandom, createStateRig, writeStateDoc } from '../../../../storage/tests/scheduleTestHarness'

const rig = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})

import { isDurableKey } from 'src/ts/storage/tauriDurableWrite'
import { irisCardsMember } from '../../conversations/irisCards'
import { buildPauseEntry, PAUSE_CARDS_BYTES, postPause, readFullPause, readPauseListing, readQuestion, type PauseEntry, type PauseEntryInput } from '../pausedCall'
import { schedRecordKey } from '../scheduleRecordKey'
import { clearScheduleArmsForRestore, resetScheduleStateForTests } from '../scheduleState'
import { createToolPauses, type ToolPauses } from '../toolPauses'
import { clearToolPausesForRestore, resetToolPausesForTests, setToolPausesListener, TOOL_PAUSES_KEY } from '../toolPausesFile'

type Answer = { status: number, body?: unknown }
type ServerPauses = {
    create(request: unknown): Answer
    list(): Answer
    readOne(key: string): Promise<Answer>
    answer(key: string, request: unknown): Promise<Answer>
    claim(key: string, request: unknown): Promise<Answer>
    proceed(key: string, request: unknown): Promise<Answer>
    again(key: string, request: unknown): Promise<Answer>
    finish(key: string, request: unknown): Answer
    remove(key: string): Answer
    releaseEntry(key: string, landing?: boolean): boolean
}

const requireCjs = createRequire(import.meta.url)
const SERVER_DIR = '../../../../../../server/node'
const { createSchedulePauses } = requireCjs(`${SERVER_DIR}/schedulePauses.cjs`) as { createSchedulePauses(options: Record<string, unknown>): ServerPauses }
const { createScheduleOutbox } = requireCjs(`${SERVER_DIR}/scheduleOutbox.cjs`) as {
    createScheduleOutbox(options: Record<string, unknown>): unknown
}

const ASSISTANT = '11111111-2222-4333-8444-555555555555'
const HOUR = 3_600_000
const START = 1_800_000_000_000
const keyOf = (n: number) => schedRecordKey(`item-${n}`, '2026-12-25T10:00', 1_000_000 + n, 6)

function entryInput(overrides: Partial<PauseEntryInput> = {}): PauseEntryInput {
    return {
        blob: { kind: 'sched', v: 1, id: 'item', slot: '2026-12-25T10:00', slotAt: 1_000_000, conversationId: 'c', stamp: 's', text: 't' },
        arm: { hash: 'h'.repeat(64), at: 10 },
        itemAt: 20,
        assistant: ASSISTANT,
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'notes.txt', content: 'hello' }, pre: 'absent' },
        request: { summary: 'write notes.txt', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: null,
        ...overrides,
    }
}

function builtEntry(overrides: Partial<PauseEntryInput> = {}): PauseEntry {
    const entry = buildPauseEntry(entryInput(overrides))
    if (entry === null) {
        throw new Error('the entry builder refused')
    }
    return entry
}

const askedRun = (asked: number) => ({ asked, rounds: asked, covers: 0, rows: [] })
const withRun = (asked: number) => builtEntry({ run: askedRun(asked) })
const createBody = (key: string, pause: PauseEntry = builtEntry(), hours = 24) => ({ key, restoreGen: 0, hours, pause })

function header(key: string, extra: { call?: Record<string, unknown>, header?: Record<string, unknown> } = {}): string {
    return JSON.stringify({
        v: 1, kind: 'reply', key, restoreGen: 0, at: 5, needs: ['paused-call'], bodyBytes: 0,
        blob: { ...builtEntry().blob, call: extra.call ?? { name: 'folder_write', summary: 'notes.txt', outcome: 'ran' } },
        ...extra.header,
    })
}

const now = { value: START }
const auth: { grants: number, epoch: string | null } = { grants: 3, epoch: 'a'.repeat(32) }
let store: MemoryByteStore
let bindings = 0
let failBinding = false
let local: ToolPauses

function makeLocal(): ToolPauses {
    return createToolPauses({
        now: () => now.value,
        binding: async () => {
            bindings += 1
            if (failBinding) {
                throw new Error('no grant list')
            }
            return { epoch: auth.epoch, grants: auth.grants }
        },
    })
}

beforeEach(() => {
    now.value = START
    auth.grants = 3
    auth.epoch = 'a'.repeat(32)
    bindings = 0
    failBinding = false
    store = createMemoryByteStore()
    rig.store = store
    resetScheduleStateForTests()
    resetToolPausesForTests()
    local = makeLocal()
})

afterEach(() => {
    cleanupTempDirs()
})

const text = () => new TextDecoder().decode(store.files.get(TOOL_PAUSES_KEY))
const doc = () => JSON.parse(text()) as { v: number, items: Record<string, Record<string, unknown>> }
const plant = (value: string) => store.files.set(TOOL_PAUSES_KEY, new TextEncoder().encode(value))
const bytes = () => Array.from(store.files.get(TOOL_PAUSES_KEY) ?? [])

const bodyOf = (answer: Answer) => (answer.body ?? {}) as Record<string, unknown>
const shape = (answer: Answer) => {
    const body = bodyOf(answer)
    return { status: answer.status, code: body.code, stored: body.stored, exists: body.exists, absent: body.absent, result: body.result }
}

function stateOf(answer: Answer): unknown {
    const items = bodyOf(answer).items as Array<Record<string, unknown>>
    return items.map((item) => ({
        key: item.key, class: item.class, state: item.class === 'live' ? item.state : undefined,
        question: item.class === 'live' ? item.question : undefined, firstQuestion: item.class === 'live' ? item.firstQuestion : undefined,
        expired: item.class === 'live' ? item.expired : undefined, expires: item.class === 'live' ? item.expires : undefined,
        voided: item.voided, answer: (item.answer as { d?: string } | undefined)?.d, claim: (item.claim as { id?: string } | undefined)?.id,
    }))
}

function serverRig() {
    const state = createStateRig()
    writeStateDoc(state.dir, 1, { restoreGen: 0 }, { outboxEpoch: 'e'.repeat(32) })
    let tail: Promise<unknown> = Promise.resolve()
    const transaction = <T,>(fn: () => T | Promise<T>): Promise<T> => {
        const result = tail.then(fn, fn)
        tail = result.then(() => undefined, () => undefined)
        return result
    }
    const releases: { pauses?: ServerPauses } = {}
    const outbox = createScheduleOutbox({
        fs: state.rec.fs, saveDir: state.dir, lease: state.lease, state: state.state, randomBytes: createRandom(3),
        releaseEntry: (key: string, landing: boolean) => releases.pauses?.releaseEntry(key, landing) ?? false,
    })
    const pauses = createSchedulePauses({
        fs: state.rec.fs, saveDir: state.dir, lease: state.lease, state: state.state, outbox, transaction, randomBytes: createRandom(5),
        grantsRevision: () => auth.grants, epochOf: () => auth.epoch, wallNow: () => now.value,
    })
    releases.pauses = pauses
    return { pauses, entryFile: (key: string) => join(state.dir, '__schedule-pauses', `${key}.json`) }
}

/** Every step on both stores: the answers must agree and have `status`, and the listings must agree afterwards. */
function both(server: ReturnType<typeof serverRig>) {
    const same = async (status: number, onServer: () => Answer | Promise<Answer>, onLocal: () => Promise<Answer>, code?: string) => {
        const theirs = await onServer()
        const ours = await onLocal()
        expect(shape(ours)).toEqual(shape(theirs))
        expect(ours.status).toBe(status)
        expect(bodyOf(ours).code).toBe(code)
        expect(stateOf(await local.list())).toEqual(stateOf(server.pauses.list()))
        return ours
    }
    const p = server.pauses
    const shown = () => ({ epoch: auth.epoch as string, grants: auth.grants })
    return {
        same,
        create: (status: number, body: ReturnType<typeof createBody>, code?: string) => same(status, () => p.create(body), () => local.create(body), code),
        once: (status: number, key: string, question = 1, given = shown(), code?: string) => same(
            status, () => p.answer(key, { question, d: 'once', auth: given }), () => local.answer(key, { question, d: 'once', auth: given }), code,
        ),
        deny: (status: number, key: string, question = 1, code?: string) => same(
            status, () => p.answer(key, { question, d: 'deny' }), () => local.answer(key, { question, d: 'deny' }), code,
        ),
        claim: (status: number, key: string, id: string, code?: string) => same(status, () => p.claim(key, { claim: id }), () => local.claim(key, id), code),
        proceed: (status: number, key: string, id: string, code?: string) => same(status, () => p.proceed(key, { claim: id }), () => local.proceed(key, id), code),
        again: (status: number, key: string, id: string, pause: PauseEntry, code?: string) => same(
            status, () => p.again(key, { claim: id, hours: 24, pause }), () => local.again(key, id, 24, pause), code,
        ),
        finish: (status: number, key: string, claim: string | null, line: string, code?: string) => same(
            status,
            () => {
                const answer = p.finish(key, { claim, header: line })
                // The server answers a landing with its outbox append; only the status is shared with the desktop.
                return answer.status === 200 && bodyOf(answer).absent !== true ? { status: 200, body: { stored: true } } : answer
            },
            async () => {
                const check = await local.finishCheck(key, claim, line)
                return check.kind === 'answer' ? check.answer : await local.finishRemove(key)
            },
            code,
        ),
        remove: (status: number, key: string, code?: string) => same(status, () => p.remove(key), () => local.remove(key), code),
    }
}

describe('T5 the desktop rules are the server\'s', () => {
    test('create: stored, repeated, different, too large, full', async () => {
        const op = both(serverRig())
        const key = keyOf(1)

        await op.create(200, createBody(key))
        await op.create(200, createBody(key))
        await op.create(409, createBody(key, builtEntry({ itemAt: 21 })), 'schedule-pause-conflict')
        const big = builtEntry()
        await op.create(413, createBody(keyOf(2), { ...big, ask: { ...big.ask, args: JSON.stringify({ content: 'x'.repeat(128 * 1024) }) } }), 'schedule-pause-too-large')
        await op.create(400, createBody(keyOf(2), withRun(4)), 'schedule-pause-bad-request')
        for (let n = 2; n <= 8; n++) {
            await op.create(200, createBody(keyOf(n)))
        }
        await op.create(409, createBody(keyOf(9)), 'schedule-pause-full')
    })

    test('the deadline is kept within one hour and seven days, and is over at its own instant', async () => {
        const op = both(serverRig())
        await op.create(200, createBody(keyOf(1), builtEntry(), 0))
        await op.create(200, createBody(keyOf(2), builtEntry(), 10_000))
        expect(doc().items[keyOf(1)].expires).toBe(START + HOUR)
        expect(doc().items[keyOf(2)].expires).toBe(START + 7 * 24 * HOUR)

        now.value = START + HOUR - 1
        await op.once(200, keyOf(1))
        await op.create(200, createBody(keyOf(3), builtEntry(), 1))
        now.value += HOUR
        await op.once(409, keyOf(3), 1, undefined, 'pause-state')
        await op.claim(409, keyOf(1), 'c1', 'pause-state')
    })

    test('answer, a moved permission, the claim taken once, and proceed', async () => {
        const op = both(serverRig())
        const key = keyOf(1)
        await op.once(404, key, 1, undefined, 'schedule-pause-not-found')
        await op.create(200, createBody(key))

        await op.claim(409, key, 'c1', 'pause-state')
        await op.once(409, key, 2, undefined, 'pause-state')
        await op.once(409, key, 1, { epoch: 'b'.repeat(32), grants: auth.grants }, 'pause-state')
        await op.once(200, key)
        await op.once(200, key)
        await op.deny(409, key, 1, 'pause-state')

        auth.grants += 1
        await op.claim(409, key, 'c1', 'pause-state')
        await op.once(409, key, 1, undefined, 'pause-state')
        await op.once(200, key, 2)

        await op.claim(200, key, 'c1')
        await op.claim(200, key, 'c1')
        await op.claim(409, key, 'c2', 'pause-state')
        auth.grants += 1
        const voidedListing = await local.list()
        expect((bodyOf(voidedListing).items as Array<{ voided?: boolean }>)[0].voided).toBe(true)
        await op.proceed(409, key, 'c2', 'pause-state')
        await op.proceed(200, key, 'c1')
        await op.proceed(200, key, 'c1')
        await op.claim(409, key, 'c1', 'pause-state')
    })

    test('an expired claim is not repeated, and a folder that is off refuses only once', async () => {
        const op = both(serverRig())
        const key = keyOf(1)
        await op.create(200, createBody(key, builtEntry(), 1))
        auth.epoch = null
        await op.same(
            409,
            () => ({ status: 409, body: { code: 'pause-folder-off' } }),
            () => local.answer(key, { question: 1, d: 'once', auth: { epoch: 'a'.repeat(32), grants: 3 } }),
            'pause-folder-off',
        )
        auth.epoch = 'a'.repeat(32)
        await op.once(200, key)
        await op.claim(200, key, 'c1')
        now.value += HOUR
        await op.claim(409, key, 'c1', 'pause-state')
    })

    test('a Deny goes on only with what the run did; three questions and no fourth', async () => {
        const op = both(serverRig())
        const plain = keyOf(1)
        await op.create(200, createBody(plain))
        await op.deny(200, plain)
        await op.claim(409, plain, 'c1', 'pause-state')

        const key = keyOf(2)
        await op.create(200, createBody(key, withRun(1)))
        await op.again(409, key, 'c1', withRun(2), 'pause-state')
        await op.deny(200, key)
        await op.claim(200, key, 'c1')
        await op.again(409, key, 'c2', withRun(2), 'pause-state')
        await op.again(409, key, 'c1', withRun(3), 'pause-state')
        await op.again(200, key, 'c1', withRun(2))
        await op.again(200, key, 'c1', withRun(2))
        await op.once(200, key, 2)
        await op.claim(200, key, 'c2')
        await op.proceed(200, key, 'c2')
        await op.again(200, key, 'c2', withRun(3))
        await op.once(200, key, 3)
        await op.claim(200, key, 'c3')
        await op.proceed(200, key, 'c3')
        await op.again(400, key, 'c3', withRun(4), 'schedule-pause-bad-request')
    })

    test('finish: the claim, the denial and the body are matched; absent and dropped', async () => {
        const server = serverRig()
        const op = both(server)
        const key = keyOf(1)
        await op.finish(200, key, null, header(key))
        await op.create(200, createBody(key))
        await op.finish(400, key, null, header(keyOf(2)), 'schedule-pause-bad-request')
        await op.finish(409, key, 'c1', header(key), 'pause-state')
        await op.finish(409, key, null, header(key, { call: { name: 'folder_write', summary: 'x', outcome: 'denied', reason: 'user' } }), 'pause-state')
        await op.finish(409, key, null, header(key, { header: { bodyBytes: 3, needs: ['paused-call', 'paused-run'] } }), 'pause-state')
        await op.finish(200, key, null, header(key))
        expect(doc().items).toEqual({})

        const gone = keyOf(2)
        await op.create(200, createBody(gone))
        await op.remove(409, gone, 'pause-state')
        const stored = JSON.parse(readFileSync(server.entryFile(gone), 'utf8')) as Record<string, unknown>
        writeFileSync(server.entryFile(gone), JSON.stringify({ ...stored, restoreGen: 9 }))
        await clearToolPausesForRestore()
        await op.finish(409, gone, null, header(gone), 'schedule-outbox-stale')
        expect((await local.finishRemove(gone)).status).toBe(409)
        await op.remove(200, gone)
        await op.remove(200, gone)
    })

    test('cards are limited, left out of the listing and read back whole, here and on the server', async () => {
        const server = serverRig()
        const cardsOf = (text: string) => ({
            readsEpoch: 'e1',
            member: irisCardsMember([{ tool: 'iris-propose-character-edit', target: { k: 'character', id: 'C' }, args: { description: text }, fp: 'f' }]),
        })
        const big = await local.create(createBody(keyOf(1), { ...builtEntry(), cards: cardsOf('x'.repeat(PAUSE_CARDS_BYTES)) }))
        expect([big.status, bodyOf(big).code]).toEqual([413, 'schedule-pause-too-large'])
        const bigOnServer = await server.pauses.create(createBody(keyOf(1), { ...builtEntry(), cards: cardsOf('x'.repeat(PAUSE_CARDS_BYTES)) }))
        expect([bigOnServer.status, bodyOf(bigOnServer).code]).toEqual([413, 'schedule-pause-too-large'])

        const cards = cardsOf('new text')
        const body = createBody(keyOf(1), { ...builtEntry(), cards })
        expect((await local.create(body)).status).toBe(200)
        expect((await server.pauses.create(body)).status).toBe(200)

        const listed = bodyOf(await local.list()).items as Array<{ pause: Record<string, unknown> }>
        expect(listed[0].pause).not.toHaveProperty('cards')
        const full = readFullPause(await local.read(keyOf(1)))
        expect(full?.kind === 'entry' ? full.pause?.cards : null).toEqual(cards)
        expect(JSON.parse(readFileSync(server.entryFile(keyOf(1)), 'utf8')).pause.cards).toEqual(cards)
        const listedOnServer = bodyOf(await server.pauses.list()).items as Array<{ pause: Record<string, unknown> }>
        expect(listedOnServer[0].pause).not.toHaveProperty('cards')
    })

    test('a folderKey is kept here and dropped by the server, with the same answers', async () => {
        const server = serverRig()
        const op = both(server)
        const key = keyOf(1)
        const pause: PauseEntry = { ...builtEntry(), folderKey: 'f'.repeat(64) }

        await op.create(200, createBody(key, pause))
        await op.create(200, createBody(key, pause))

        expect((doc().items[key].pause as Record<string, unknown>).folderKey).toBe('f'.repeat(64))
        expect(JSON.parse(readFileSync(server.entryFile(key), 'utf8')).pause.folderKey).toBeUndefined()
        const full = readFullPause(await local.read(key))
        expect(full?.kind === 'entry' ? full.pause?.folderKey : null).toBe('f'.repeat(64))
        const question = readQuestion(await local.read(key))
        expect(question?.kind === 'entry' ? question.pause.folderKey : null).toBe('f'.repeat(64))
    })

    test('the shared readers understand the listing and the reads', async () => {
        const key = keyOf(1)
        await local.create(createBody(key, { ...builtEntry(), blob: { ...builtEntry().blob, stamp: 's' } }))

        expect(readPauseListing(await local.list())?.[0]).toMatchObject({ key, claim: null, live: { state: 'waiting', id: 'item', assistant: ASSISTANT } })
        expect(readFullPause(await local.read(key))).toMatchObject({ kind: 'entry', live: true, state: 'waiting', restoreGen: 0 })
        expect(readQuestion(await local.read(key))).toMatchObject({ kind: 'entry', auth: { epoch: auth.epoch, grants: 3 } })

        await clearToolPausesForRestore()
        expect(readQuestion(await local.read(key))).toEqual({ kind: 'gone' })
        expect(bodyOf(await local.list()).items).toEqual([{ key, class: 'dropped', restoreGen: 0, pause: { blob: { id: 'item' } } }])
    })
})

describe('T17 a file this build cannot read is never written', () => {
    const UNREADABLE = ['{"v":2,"items":{}}', '{"v":1,"items":[', '{"v":1}', '[]']

    test.each(UNREADABLE)('%s: every call is refused and the bytes stay', async (stored) => {
        plant(stored)
        const before = bytes()
        const key = keyOf(1)

        const created = await local.create(createBody(key))
        expect([created.status, bodyOf(created).code]).toEqual([409, 'pause-unreadable'])
        // A clear refusal, so the run goes on as if its policy had denied the call.
        expect(await postPause(() => local.create(createBody(key)), () => false, async () => { })).toBe('refused')
        for (const answer of [
            await local.list(), await local.read(key), await local.answer(key, { question: 1, d: 'deny' }), await local.claim(key, 'c1'),
            await local.proceed(key, 'c1'), await local.again(key, 'c1', 24, withRun(2)), await local.remove(key), await local.finishRemove(key),
        ]) {
            expect(answer.status).toBe(409)
        }
        expect((await local.finishCheck(key, null, header(key))).kind).toBe('answer')
        expect(bytes()).toEqual(before)
        expect(store.writes).toEqual([])
    })

    test('one entry that does not read is kept, never acted on, and counts toward the eight', async () => {
        const broken = keyOf(1)
        plant(JSON.stringify({ v: 1, items: { [broken]: { v: 2, note: 'from a newer build' } } }))
        const before = bytes()

        expect(bodyOf(await local.read(broken))).toEqual({ key: broken, class: 'unreadable' })
        expect((await local.answer(broken, { question: 1, d: 'deny' })).status).toBe(409)
        expect((await local.create(createBody(broken))).status).toBe(409)
        expect((await local.remove(broken)).status).toBe(409)
        expect(bytes()).toEqual(before)

        for (let n = 2; n <= 8; n++) {
            expect((await local.create(createBody(keyOf(n)))).status).toBe(200)
        }
        expect(bodyOf(await local.create(createBody(keyOf(9)))).code).toBe('schedule-pause-full')
        expect(doc().items[broken]).toEqual({ v: 2, note: 'from a newer build' })
    })

    test('unknown members of the file and of an entry are kept by a change', async () => {
        const key = keyOf(1)
        await local.create(createBody(key))
        const stored = doc()
        plant(JSON.stringify({ ...stored, later: 1, items: { [key]: { ...stored.items[key], extra: 'x' } } }))

        expect((await local.answer(key, { question: 1, d: 'deny' })).status).toBe(200)

        expect(doc()).toMatchObject({ later: 1, items: { [key]: { extra: 'x', state: 'answered' } } })
    })
})

describe('the writes', () => {
    test('a change is answered only after its write has finished', async () => {
        const key = keyOf(1)
        await local.create(createBody(key))
        const write = store.write.bind(store)
        let finish: () => void = () => undefined
        const held = new Promise<void>((resolve) => { finish = resolve })
        store.write = async (...args) => {
            await held
            return await write(...args)
        }
        let answered = false

        const pending = local.answer(key, { question: 1, d: 'deny' }).then((answer) => {
            answered = true
            return answer
        })
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(answered).toBe(false)

        finish()
        expect((await pending).status).toBe(200)
    })

    test('a failed write answers 500 and leaves the entry as it was', async () => {
        const key = keyOf(1)
        await local.create(createBody(key))
        await local.answer(key, { question: 1, d: 'once', auth: { epoch: auth.epoch as string, grants: 3 } })
        store.failWrite = () => new Error('disk')

        expect((await local.claim(key, 'c1')).status).toBe(500)

        expect(doc().items[key].state).toBe('answered')
    })

    test('the listener is told after every successful write and only then', async () => {
        const told = vi.fn()
        setToolPausesListener(told)
        await local.create(createBody(keyOf(1)))
        await local.list()
        store.failWrite = () => new Error('disk')
        await local.create(createBody(keyOf(2)))

        expect(told).toHaveBeenCalledTimes(1)
    })

    test('the permissions are not read while the file holds nothing that needs them', async () => {
        await local.list()
        await local.read(keyOf(1))
        await local.create(createBody(keyOf(1)))
        await local.list()

        expect(bindings).toBe(0)
    })

    test('permissions that cannot be read answer 503 and change nothing', async () => {
        const key = keyOf(1)
        await local.create(createBody(key))
        failBinding = true
        const before = bytes()

        expect((await local.read(key)).status).toBe(503)
        expect((await local.answer(key, { question: 1, d: 'once', auth: { epoch: 'a'.repeat(32), grants: 3 } })).status).toBe(503)
        expect(bytes()).toEqual(before)
    })

    test('the file is written durably', () => {
        expect(isDurableKey(TOOL_PAUSES_KEY)).toBe(true)
    })
})

describe('T16 a restore holds the seal', () => {
    test('a create that meets the seal ends as a restore, a finish is kept, and nothing is written', async () => {
        const key = keyOf(1)
        await local.create(createBody(key))
        const before = bytes()
        const cleared = await clearScheduleArmsForRestore()
        if (cleared.ok === false) {
            throw new Error(cleared.detail)
        }
        store.reads.length = 0

        expect(await postPause(() => local.create(createBody(keyOf(2))), () => false, async () => { })).toBe('restored')
        expect((await local.finishCheck(key, null, header(key))).kind).toBe('answer')
        const check = await local.finishCheck(key, null, header(key))
        expect(check.kind === 'answer' ? check.answer.status : null).toBe(423)
        expect((await local.finishRemove(key)).status).toBe(423)
        expect((await local.remove(key)).status).toBe(409)
        expect((await local.list()).status).toBe(409)
        expect(store.reads).toEqual([])
        expect(bytes()).toEqual(before)

        cleared.release()
        expect((await local.finishCheck(key, null, header(key))).kind).toBe('land')
    })

    test('a seal set while the permissions are read stops the write', async () => {
        const key = keyOf(1)
        await local.create(createBody(key))
        const before = bytes()
        let release: () => void = () => undefined
        const sealing = createToolPauses({
            now: () => now.value,
            binding: async () => {
                const cleared = await clearScheduleArmsForRestore()
                if (cleared.ok === true) {
                    release = cleared.release
                }
                return { epoch: auth.epoch, grants: auth.grants }
            },
        })

        const answer = await sealing.answer(key, { question: 1, d: 'once', auth: { epoch: 'a'.repeat(32), grants: 3 } })

        expect([answer.status, bodyOf(answer).code]).toEqual([409, 'schedule-outbox-stale'])
        expect(bytes()).toEqual(before)
        release()
    })
})
