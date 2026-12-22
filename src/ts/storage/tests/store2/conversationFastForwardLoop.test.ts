// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertNormal: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    markIdentitySeen: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => ({
        read: async () => ({ bytes: null, version: null }),
        has: async () => false,
    })),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import { DBState } from 'src/ts/stores.svelte'
import { conversationHostOf } from 'src/ts/storage/store2/fastForward/conversationHost'
import { isConversationTombstoned, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import {
    conversationBusyHere, forgetConversationDeletedElsewhere, newUtilityConversation, openUtilityConversation, reloadOpenConversation, utilityConversation,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { startUtilityRun } from 'src/ts/process/utility/utilityRuns.svelte'
import { setFastForwardHostForTest } from 'src/ts/storage/store2/fastForward'
import { conv, editTurn, ffSetup, ffTeardown, listOf, mergeWorld, peerCommits, remove, scheduledImporter, signal, sleepMs, turnsOf } from './ffFixtures'
import { parsedKey, until } from './lineFixtures'

/**
 * The real save loop over a booted page whose conversation seam is the page's own (#2571 S3): the host members the loop
 * calls are the engine's `conversationBusyHere`, `isConversationTombstoned`, `reloadOpenConversation` and
 * `forgetConversationDeletedElsewhere`, not spies. A take reloads the open view and ends the loop with no commit; a
 * peer deletion clears the view and tombstones the id; a live run in the conversation parks the change.
 */

let hostHandle: ReturnType<typeof ffSetup>

beforeEach(async () => {
    hostHandle = ffSetup()
    resetConversationWriter()
    const seam = await conversationHostOf(async () => ({
        conversationBusyHere,
        forgetConversationDeletedElsewhere,
        reloadOpenConversation,
        isConversationTombstoned,
    }))
    // The test host builds `conversations` from its own spy state; the page's own seam replaces it.
    Object.defineProperty(hostHandle.host.host, 'conversations', { get: () => seam, configurable: true })
})

afterEach(async () => {
    await newUtilityConversation(async () => true)
    resetConversationWriter()
    ffTeardown()
})

async function world(): Promise<Awaited<ReturnType<typeof mergeWorld>>> {
    const w = await mergeWorld({
        before: async (page) => {
            await page.commitEdit((db) => { listOf(db).push(conv('A'), conv('B')) })
        },
    })
    ;(DBState as unknown as { db: unknown }).db = w.b.db
    return w
}

describe('the real save loop with the page\'s own conversation seam', () => {
    test('L1 a peer edit of the open idle conversation: taken, the view shows it, and no commit follows', async () => {
        const w = await world()
        expect(await openUtilityConversation('A', async () => true)).toBe('opened')

        const outcome = await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'peer edit of A') })

        expect(outcome.kind).toBe('applied')
        expect(utilityConversation.conversationId).toBe('A')
        expect(utilityConversation.turns[1].content).toBe('peer edit of A')
        expect(turnsOf(listOf(w.b.db)[0])[1].content).toBe('peer edit of A')
        const key = (await parsedKey(w.memory)).current?.key
        await sleepMs(300)
        expect((await parsedKey(w.memory)).current?.key).toBe(key)
        expect(w.world.state.saved).toBe(0)
        expect(w.world.crashed).toEqual([])
    })

    test('L2 a peer deletion of the open conversation: taken, the view is cleared, the id is tombstoned, nothing re-creates it', async () => {
        const w = await world()
        expect(await openUtilityConversation('B', async () => true)).toBe('opened')

        const outcome = await peerCommits(w, (db) => { remove(listOf(db), 'B') })

        expect(outcome.kind).toBe('applied')
        expect(listOf(w.b.db).map(item => item.id)).toEqual(['A'])
        expect(isConversationTombstoned('B')).toBe(true)
        expect(utilityConversation.conversationId).not.toBe('B')
        expect(utilityConversation.turns).toEqual([])
        await sleepMs(150)
        expect(w.world.state.saved).toBe(0)
        expect(w.world.crashed).toEqual([])
    })

    test('L3 a live run in the conversation defers a peer change to it, nothing is taken or tombstoned meanwhile, and the change is taken once the run ends', async () => {
        const w = await world()
        await openUtilityConversation('A', async () => true)
        const run = startUtilityRun('A')
        expect(run).not.toBeNull()

        const deferred = await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'peer edit of A') })

        expect(deferred.kind).toBe('deferred')
        expect(turnsOf(listOf(w.b.db)[0])[1].content).not.toBe('peer edit of A')
        expect(isConversationTombstoned('A')).toBe(false)
        run?.end()
        await until(() => turnsOf(listOf(w.b.db)[0])[1].content === 'peer edit of A', 'the take once the run ended', 8000)
        expect(utilityConversation.turns[1].content).toBe('peer edit of A')
        expect(isConversationTombstoned('A')).toBe(false)
        expect(w.world.crashed).toEqual([])
    })

    test('C-R5 a wait that lasts past the line threshold sets the waiting line, which the take clears', async () => {
        const w = await world()
        await openUtilityConversation('A', async () => true)
        const run = startUtilityRun('A')

        const deferred = await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'peer edit of A') })

        expect(deferred.kind).toBe('deferred')
        expect(w.world.peerWaitingLog).not.toContain(true)
        const real = Date.now.bind(Date)
        vi.spyOn(Date, 'now').mockImplementation(() => real() + 31_000)
        await until(() => w.world.peerWaitingLog.includes(true), 'the waiting line', 8000)
        run?.end()
        await until(() => turnsOf(listOf(w.b.db)[0])[1].content === 'peer edit of A', 'the take once the run ended', 8000)
        await until(() => !w.world.peerWaiting, 'the line cleared', 8000)
    })
})

describe('B-L1 D1 two pages import the same scheduled pair', () => {
    test('B-L1 the second committer takes the first one\'s copy: both idle, equal conversation, and no commit follows', async () => {
        const importScheduled = await scheduledImporter()
        const w = await world()
        importScheduled(w.b.db, 'A', { key: 'k1', now: 100, usageTokens: 5 })

        const outcome = await peerCommits(w, (db) => { importScheduled(db, 'A', { key: 'k1', now: 200, usageTokens: 5 }) })

        expect(outcome).toEqual({ kind: 'applied' })
        const mine = turnsOf(listOf(w.b.db)[0])
        expect(mine[mine.length - 1].at).toBe(200)
        const key = (await parsedKey(w.memory)).current?.key
        await sleepMs(300)
        expect((await parsedKey(w.memory)).current?.key).toBe(key)
        expect(w.world.state.saved).toBe(0)
        expect(w.world.crashed).toEqual([])
    })

    test('D1 diagnostic: a converge under a marked pass ends as a saved pass that wrote nothing, so a commit callback fires with no commit', async () => {
        const importScheduled = await scheduledImporter()
        const w = await world()
        importScheduled(w.b.db, 'A', { key: 'k1', now: 100 })
        await w.page.commitEdit((db) => { importScheduled(db, 'A', { key: 'k1', now: 200 }) })
        const key = (await parsedKey(w.memory)).current?.key

        w.world.state.dirty = true
        w.world.state.due = true
        signal(w.world)
        await until(() => w.world.state.saved >= 1, 'the marked pass to end saved', 8000)

        expect((await parsedKey(w.memory)).current?.key).toBe(key)
        const mine = turnsOf(listOf(w.b.db)[0])
        expect(mine[mine.length - 1].at).toBe(200)
        expect(w.world.crashed).toEqual([])
    })
})

describe('the real host built by the page loads the conversation seam', () => {
    test('L4 a peer edit of the open conversation is taken and the view shows it; with a run live in it the change waits, then is taken', async () => {
        setFastForwardHostForTest(null)
        const w = await world()
        await openUtilityConversation('A', async () => true)

        const taken = await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'peer edit of A') })

        expect(taken).toEqual({ kind: 'applied' })
        expect(utilityConversation.turns[1].content).toBe('peer edit of A')
        const run = startUtilityRun('A')

        const otherTaken = await peerCommits(w, (db) => { editTurn(listOf(db), 'B', 'peer edit of B') })

        expect(otherTaken.kind).toBe('applied')
        const blocked = await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'second peer edit of A') })
        expect(blocked.kind).toBe('deferred')
        expect(utilityConversation.turns[1].content).toBe('peer edit of A')
        run?.end()
        await until(() => utilityConversation.turns[1].content === 'second peer edit of A', 'the take once the run ended', 8000)
    })
})
