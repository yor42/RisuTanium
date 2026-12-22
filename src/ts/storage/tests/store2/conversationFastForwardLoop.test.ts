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
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import type { Store2Backend } from 'src/ts/storage/store2/backend/types'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import {
    deleteConversation, getSavedConversation, isConversationTombstoned, resetConversationWriter, settleAssistantTurn, untombstoneConversation,
} from 'src/ts/process/utility/conversations/conversationStore'
import {
    conversationBusyHere, conversationUnwindingHere, deleteSavedConversation, forgetConversationDeletedElsewhere, newUtilityConversation, openUtilityConversation, reloadOpenConversation, utilityConversation,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { abortConversationRuns, startUtilityRun } from 'src/ts/process/utility/utilityRuns.svelte'
import { setFastForwardHostForTest } from 'src/ts/storage/store2/fastForward'
import { conv, editTurn, ffSetup, ffTeardown, listOf, mergeWorld, peerCommits, remove, retitle, scheduledImporter, signal, sleepMs, turnsOf } from './ffFixtures'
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
        conversationUnwindingHere,
        forgetConversationDeletedElsewhere,
        reloadOpenConversation,
        isConversationTombstoned,
        untombstoneConversation,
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

describe('F1 a run the deletion aborted is still unwinding when the peer copy would lift the tombstone', () => {
    const lateStop = { id: 'late-stopped', role: 'assistant', content: 'partial reply of the aborted run', at: 1, state: 'stopped' } as const

    test('F1 Flow 2: the take waits, the tombstone stands and the late settle is refused; after the run ends the take applies', async () => {
        const w = await world()
        const run = startUtilityRun('A')
        expect(run).not.toBeNull()
        expect(abortConversationRuns('A')).toBe(1)
        expect(deleteConversation('A')).toBe(true)
        expect(conversationBusyHere('A')).toBe(false)
        expect(conversationUnwindingHere('A')).toBe(true)

        const outcome = await peerCommits(w, (db) => {
            retitle(listOf(db), 'A', 'theirs')
            editTurn(listOf(db), 'A', 'peer edit of A')
        })

        expect(outcome.kind).toBe('deferred')
        expect(isConversationTombstoned('A')).toBe(true)
        expect(settleAssistantTurn('A', { ...lateStop }, 1_000_000).ok).toBe(false)
        expect(getSavedConversation('A')).toBeUndefined()
        run?.end()
        await until(() => isConversationTombstoned('A') === false, 'the take once the run ended', 8000)
        expect(turnsOf(listOf(w.b.db)[0])[1].content).toBe('peer edit of A')
        expect(getSavedConversation('A')?.turns.some(turn => turn.id === 'late-stopped')).toBe(false)
        expect(w.world.crashed).toEqual([])
    })

    test('F1 Flow 1b: a peer copy of an id this page tombstoned waits for the unwinding run, then is taken', async () => {
        const w = await world()
        forgetConversationDeletedElsewhere('C')
        expect(isConversationTombstoned('C')).toBe(true)
        const run = startUtilityRun('C')
        expect(run).not.toBeNull()
        expect(abortConversationRuns('C')).toBe(1)
        expect(conversationBusyHere('C')).toBe(false)

        const outcome = await peerCommits(w, (db) => { listOf(db).push(conv('C')) })

        expect(outcome.kind).toBe('deferred')
        expect(isConversationTombstoned('C')).toBe(true)
        run?.end()
        await until(() => isConversationTombstoned('C') === false, 'the take once the run ended', 8000)
        expect(listOf(w.b.db).map(item => item.id)).toContain('C')
        expect(w.world.crashed).toEqual([])
    })
})

describe('D-R6 U-R8 the page seam and the real run over a page that holds a placeholder', () => {
    async function deletedHereEditedByPeer(): Promise<void> {
        const w = await world()
        expect(await openUtilityConversation('A', async () => true)).toBe('opened')
        expect(await deleteSavedConversation('A', async () => true)).toBe(true)
        expect(utilityConversation.conversationId).not.toBe('A')
        expect(isConversationTombstoned('A')).toBe(true)
        expect(getSavedConversation('A')).toBeUndefined()

        const outcome = await peerCommits(w, (db) => {
            retitle(listOf(db), 'A', 'theirs')
            editTurn(listOf(db), 'A', 'peer edit of A')
        })

        expect(outcome).toEqual({ kind: 'applied' })
        expect(isConversationTombstoned('A')).toBe(false)
        expect(getSavedConversation('A')).toBeDefined()
        expect(turnsOf(listOf(w.b.db)[0])[1].content).toBe('peer edit of A')
        expect(utilityConversation.conversationId).not.toBe('A')
        expect(w.world.crashed).toEqual([])
    }

    test('D-R6 SD2 this page deleted A and the peer edited it: A is taken, the tombstone is lifted, the saved copy reads and no view is reopened', async () => {
        await deletedHereEditedByPeer()
    })

    test('D-R6 SD2 the same through the real host the page builds (the restored member reaches the store)', async () => {
        setFastForwardHostForTest(null)
        await deletedHereEditedByPeer()
    })

    test('U-R8 SU2 a page booted with X as a placeholder takes a peer edit of Y and never asks the store for X\'s units', async () => {
        const memory = createMemoryBackend()
        const hidden = new Set<string>()
        const requested: string[] = []
        const store: Store2Backend = {
            ...memory,
            readUnits: async (keys) => {
                requested.push(...keys)
                const found = await memory.readUnits(keys)
                for (const key of hidden) {
                    found.delete(key)
                }
                return found
            },
            readCommit: () => memory.readCommit(),
        }
        let recordKey = ''
        const w = await mergeWorld({
            backend: store,
            before: async (page) => {
                await page.commitEdit((db) => { listOf(db).push(conv('X'), conv('Y')) })
                const read = await readTreeBytes(memory, (await parsedKey(memory)).current?.key ?? '')
                if (read.status !== 'ok') {
                    throw new Error(`The tree read ${read.status}.`)
                }
                recordKey = previousOfTree(read.tree).units.get('uc:X')?.key ?? ''
                // From here on the store no longer yields X's record: the page boots with X as a damaged placeholder.
                hidden.add(recordKey)
            },
        })
        ;(DBState as unknown as { db: unknown }).db = w.b.db
        expect(recordKey).not.toBe('')
        const placeholder = listOf(w.b.db)[0]
        expect(placeholder.id).toBe('X')
        expect(placeholder.storedEntry).toBeDefined()

        // The peer commits while X is readable for it; the page's own reads then lack X's record again.
        const runs = w.run.mock.calls.length
        hidden.delete(recordKey)
        await w.page.commitEdit((db) => { editTurn(listOf(db), 'Y', 'peer edit of Y') })
        hidden.add(recordKey)
        requested.length = 0
        signal(w.world)
        await until(() => w.run.mock.calls.length > runs, 'the fast-forward run', 8000)

        expect(await w.run.mock.results[runs].value).toEqual({ kind: 'applied' })
        expect(listOf(w.b.db)[0]).toBe(placeholder)
        expect(turnsOf(listOf(w.b.db)[1])[1].content).toBe('peer edit of Y')
        expect(requested).not.toContain(recordKey)
        expect(w.world.crashed).toEqual([])
    })
})