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
/** The byte store a row puts behind the app store; unset, the app store is empty. */
const appStore = vi.hoisted(() => ({ bytes: null as unknown }))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => appStore.bytes ?? ({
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
import { abortAllUtilityRuns, abortConversationRuns, liveUtilityConversationIds, startUtilityRun } from 'src/ts/process/utility/utilityRuns.svelte'
import { copyForgetMarks } from 'src/ts/process/utility/assistants/memoryStore'
import { beginRunServerClients, createRunServerClient, endRunServerClients, getRunServerClient, readServerStamp, serverChangedInRun } from 'src/ts/process/mcp/runServerClients'
import type { LibraryTransport } from 'src/ts/process/mcp/libraryTransport'
import { newToolLoop } from 'src/ts/process/request/toolLoop'
import { commitWorkspaceChange, deleteWorkspace } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { approveScript, lookupScriptApproval, removeWorkspaceScriptApprovals, resetScriptApprovalsForTests, SCRIPT_APPROVALS_KEY } from 'src/ts/process/mcp/scriptApprovals'
import { scriptHash } from 'src/ts/process/utility/workspace/scriptRecords'
import { getWorkspacePolicyView } from 'src/ts/process/utility/workspace/workspacePolicy'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ConflictChoice } from 'src/ts/storage/store2/fastForward'
import { setFastForwardHostForTest } from 'src/ts/storage/store2/fastForward'
import { conv, editTurn, ffSetup, ffTeardown, find, listOf, mergeWorld, peerCommits, remove, resolver, retitle, scheduledImporter, signal, sleepMs, turnsOf } from './ffFixtures'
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
        copyForgetMarks,
        replyRunningHere: () => liveUtilityConversationIds().length > 0 || utilityConversation.preparing,
    }))
    // The test host builds `conversations` from its own spy state; the page's own seam replaces it.
    Object.defineProperty(hostHandle.host.host, 'conversations', { get: () => seam, configurable: true })
})

afterEach(async () => {
    // A run a failed row left behind would hold the workspace questions of the rows after it.
    abortAllUtilityRuns()
    await newUtilityConversation(async () => true)
    resetConversationWriter()
    ffTeardown()
    appStore.bytes = null
    resetScriptApprovalsForTests()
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

const content = (db: Database, id: string): unknown => turnsOf(find(listOf(db), id))[1].content

const suppressed = (conversationId: string, rawHash: string): Record<string, unknown> => ({ v: 1, assistantId: 'as-1', conversationId, rawHash, at: 1 })
const leftOut = (conversationId: string, rawHash: string): Record<string, unknown> => ({ v: 1, conversationId, rawHash, at: 1 })

describe('C a conversation both pages changed is asked about in the loop', () => {
    test.each(['mine', 'theirs', 'both'] as const)('C-L1 keep %s: nothing is committed while the dialog is open, the store then holds the result and the view stays on A', async (choice: ConflictChoice) => {
        const w = await world()
        const held = resolver(w, () => choice, { held: true })
        editTurn(listOf(w.b.db), 'A', 'mine')
        expect(await openUtilityConversation('A', async () => true)).toBe('opened')

        const outcome = await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'theirs') })

        expect(outcome.kind).toBe('conflict')
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        const key = (await parsedKey(w.memory)).current?.key
        await sleepMs(200)
        expect((await parsedKey(w.memory)).current?.key).toBe(key)
        expect(content(w.b.db, 'A')).toBe('mine')

        held.release()
        const expected = choice === 'mine' ? 'mine' : 'theirs'
        await until(() => content(w.b.db, 'A') === expected && listOf(w.b.db).length === (choice === 'both' ? 3 : 2), 'the answer applied', 8000)
        if (choice !== 'theirs') {
            await until(async () => (await parsedKey(w.memory)).current?.key !== key, 'the commit of the answer', 8000)
        }
        await until(async () => {
            const stored = (await w.page.freeze()).db
            return content(stored, 'A') === expected && listOf(stored).length === listOf(w.b.db).length
        }, 'the store holding the result', 8000)
        const stored = listOf((await w.page.freeze()).db)
        if (choice === 'both') {
            expect(stored.map(item => (item.record as Record<string, unknown>).title)).toEqual(['A (Copy)', 'A', 'B'])
            expect(turnsOf(stored[0])[1].content).toBe('mine')
        }
        expect(utilityConversation.conversationId).toBe('A')
        expect(utilityConversation.turns[1].content).toBe(expected)
        expect(held.calls).toHaveLength(1)
        expect(w.world.crashed).toEqual([])
    })

    test('C-L5 a peer binds an assistant to the open unchanged conversation: the view follows', async () => {
        const w = await world()
        expect(await openUtilityConversation('A', async () => true)).toBe('opened')
        expect(utilityConversation.assistantId).toBeNull()

        const outcome = await peerCommits(w, (db) => { (find(listOf(db), 'A').record as Record<string, unknown>).assistantId = 'as-peer' })

        expect(outcome.kind).toBe('applied')
        expect(utilityConversation.assistantId).toBe('as-peer')
    })

    async function markedWorld(): Promise<Awaited<ReturnType<typeof mergeWorld>>> {
        const w = await mergeWorld({
            before: async (page) => {
                await page.commitEdit((db) => {
                    listOf(db).push(conv('A'), conv('B'))
                    db.utilityMemory = { v: 1, suppressed: [suppressed('A', 'h1')], chatLeftOut: [leftOut('A', 'h2')] } as never
                })
            },
        })
        ;(DBState as unknown as { db: unknown }).db = w.b.db
        return w
    }

    test.each([
        ['the page seam', false],
        ['the real host', true],
    ])('C-M2 through %s, keep both commits the copy and its forget marks together', async (_name, real) => {
        if (real) {
            setFastForwardHostForTest(null)
        }
        const w = await markedWorld()
        resolver(w)
        editTurn(listOf(w.b.db), 'A', 'mine')
        const saves = w.world.state.saved

        await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'theirs') })
        await until(() => w.world.state.saved > saves, 'the commit of the answer', 8000)

        const stored = (await w.page.freeze()).db
        const copy = String(listOf(stored)[0].id)
        expect(listOf(stored)).toHaveLength(3)
        expect(stored.utilityMemory).toEqual({
            v: 1, suppressed: [suppressed('A', 'h1'), suppressed(copy, 'h1')], chatLeftOut: [leftOut('A', 'h2'), leftOut(copy, 'h2')],
        })
    })

    test('C-M2 the peer also changed the memory: the copy gets the marks of both', async () => {
        const w = await markedWorld()
        resolver(w)
        editTurn(listOf(w.b.db), 'A', 'mine')
        const saves = w.world.state.saved

        await peerCommits(w, (db) => {
            editTurn(listOf(db), 'A', 'theirs')
            db.utilityMemory = { v: 1, suppressed: [suppressed('A', 'h1'), suppressed('A', 'h3')], chatLeftOut: [leftOut('A', 'h2')] } as never
        })
        await until(() => w.world.state.saved > saves, 'the commit of the answer', 8000)

        const stored = (await w.page.freeze()).db
        const copy = String(listOf(stored)[0].id)
        expect((stored.utilityMemory as unknown as { suppressed: unknown[] }).suppressed).toEqual([
            suppressed('A', 'h1'), suppressed('A', 'h3'), suppressed(copy, 'h1'), suppressed(copy, 'h3'),
        ])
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

describe('a workspace change the peer made, in the real loop', () => {
    const HASH = 'a'.repeat(64)
    const wsFile = (id: string, path: string, text: string) => ({ id, path, text, size: new TextEncoder().encode(text).length, mtime: 5 })
    const workspaceOf = (db: Database) => (db as unknown as { utilityWorkspaces: { files: Array<{ text: string }>, config: Record<string, unknown> }[] }).utilityWorkspaces[0]

    async function workspaceWorld(): Promise<Awaited<ReturnType<typeof mergeWorld>>> {
        const w = await mergeWorld({
            before: async (page) => {
                await page.commitEdit((db) => {
                    listOf(db).push(conv('A'), conv('B'))
                    ;(db as unknown as Record<string, unknown>).utilityWorkspaces = [{
                        id: 'w1', name: 'First', createdAt: 1, config: { v: 1, enabledMcp: [{ id: 'srv', hash: HASH, at: 1 }] },
                        files: [wsFile('f1', 'AGENTS.md', 'rules'), wsFile('f2', 'notes.md', 'note')],
                    }]
                })
            },
        })
        ;(DBState as unknown as { db: unknown }).db = w.b.db
        return w
    }

    test('R: W-R12 a server the peer turned off is closed for a run here, and the deny rule it added is read', async () => {
        setFastForwardHostForTest(null)
        const w = await workspaceWorld()
        const state = newToolLoop(null)
        const closed = new AbortController()
        const transport: LibraryTransport = {
            send: async () => ({ status: 200, body: '' }) as unknown as Awaited<ReturnType<LibraryTransport['send']>>,
            closedSignal: closed.signal,
            get closed() { return closed.signal.aborted },
            lastFailure: () => null,
            close: () => closed.abort(),
        }
        beginRunServerClients(state, 'w1')
        await createRunServerClient(state, {
            url: 'wsmcp:srv', entryId: 'srv', stamp: readServerStamp('srv', 'w1'), build: () => ({ transport, client: {} as never }),
            connect: async () => 'connected', budget: new AbortController().signal,
        })
        expect(getRunServerClient(state, 'wsmcp:srv')).not.toBeNull()

        const outcome = await peerCommits(w, (db) => { workspaceOf(db).config = { v: 1, enabledMcp: [], denyTools: ['fetch_page'] } })

        expect(outcome.kind).toBe('applied')
        expect(transport.closed).toBe(true)
        expect(serverChangedInRun(state, 'srv')).toBe(true)
        expect(getWorkspacePolicyView('w1').denyTools).toContain('fetch_page')
        endRunServerClients(state)
    })

    test('R: W-R13 with a reply live, the peer edits another file: applied without a wait, and the reply\'s later write lands on the peer\'s list', async () => {
        const w = await workspaceWorld()
        const run = startUtilityRun('A')

        const outcome = await peerCommits(w, (db) => { workspaceOf(db).files[1].text = 'peer edit' })

        expect(outcome.kind).toBe('applied')
        expect(commitWorkspaceChange('w1', [{ kind: 'write', path: 'AGENTS.md', text: 'reply write' }]).ok).toBe(true)
        w.world.mark(String((w.b.db.characters[0] as unknown as { chaId: string }).chaId))
        await until(async () => workspaceOf((await w.page.freeze()).db).files[0].text === 'reply write', 'the commit of the reply\'s write', 8000)
        expect(workspaceOf((await w.page.freeze()).db).files[1].text).toBe('peer edit')
        run?.end()
    })

    test.each(['mine', 'theirs', 'both'] as const)('R: W-R15 keep %s: the workspace and the conversation are untouched until Apply, then the workspace is taken', async (choice: ConflictChoice) => {
        const w = await workspaceWorld()
        const held = resolver(w, () => choice, { held: true })
        editTurn(listOf(w.b.db), 'A', 'mine')

        const outcome = await peerCommits(w, (db) => {
            editTurn(listOf(db), 'A', 'theirs')
            workspaceOf(db).files[1].text = 'peer file'
        })

        expect(outcome.kind).toBe('conflict')
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        await sleepMs(200)
        expect(workspaceOf(w.b.db).files[1].text).toBe('note')
        expect(content(w.b.db, 'A')).toBe('mine')

        held.release()
        const expected = choice === 'mine' ? 'mine' : 'theirs'
        await until(() => workspaceOf(w.b.db).files[1].text === 'peer file' && content(w.b.db, 'A') === expected
            && listOf(w.b.db).length === (choice === 'both' ? 3 : 2), 'the answer applied', 8000)
        expect(held.calls).toHaveLength(1)
        expect(w.world.crashed).toEqual([])
    })

    test.each([['another file', 'log.md'], ['the row\'s file', 'notes.md']] as const)(
        'R: WL4 a row open while the person writes %s: the write is kept, and only the row\'s own file asks again', async (_name, path) => {
            const w = await workspaceWorld()
            const held = resolver(w, () => 'mine', { held: true })
            expect(commitWorkspaceChange('w1', [{ kind: 'write', path: 'notes.md', text: 'reply note' }]).ok).toBe(true)

            const outcome = await peerCommits(w, (db) => { workspaceOf(db).files[1].text = 'peer note' })

            expect(outcome.kind).toBe('conflict')
            await until(() => held.calls.length === 1, 'the dialog', 8000)
            expect(commitWorkspaceChange('w1', [{ kind: 'write', path, text: 'reply later' }]).ok).toBe(true)
            w.world.mark(String((w.b.db.characters[0] as unknown as { chaId: string }).chaId))
            held.release()

            const fileAt = (db: Database, name: string): string | undefined => (workspaceOf(db).files as unknown as Array<{ path: string, text: string }>).find(file => file.path === name)?.text
            const expected = path === 'notes.md' ? 'reply later' : 'reply note'
            await until(async () => {
                const saved = (await w.page.freeze()).db
                return fileAt(saved, 'notes.md') === expected && (path === 'notes.md' || fileAt(saved, path) === 'reply later')
            }, 'the commit', 8000)
            expect(held.calls).toHaveLength(path === 'notes.md' ? 2 : 1)
            expect(w.world.crashed).toEqual([])
        })

    test('R: WL4 with a reply live, a silent merge applies without a wait, and the reply\'s later write is saved with both changes', async () => {
        const w = await workspaceWorld()
        const run = startUtilityRun('A')
        expect(commitWorkspaceChange('w1', [{ kind: 'write', path: 'AGENTS.md', text: 'reply rules' }]).ok).toBe(true)

        const outcome = await peerCommits(w, (db) => { workspaceOf(db).files[1].text = 'peer note' })

        expect(outcome.kind).toBe('applied')
        expect(commitWorkspaceChange('w1', [{ kind: 'write', path: 'log.md', text: 'reply log' }]).ok).toBe(true)
        w.world.mark(String((w.b.db.characters[0] as unknown as { chaId: string }).chaId))
        const texts = async (): Promise<string> => JSON.stringify(workspaceOf((await w.page.freeze()).db).files.map(file => file.text))
        await until(async () => await texts() === JSON.stringify(['reply rules', 'peer note', 'reply log']), 'the commit', 8000)
        expect(w.world.crashed).toEqual([])
        run?.end()
    })

    const SCRIPT_ID = 'abcdefgh'
    const scriptOf = (source: string) => ({ id: SCRIPT_ID, name: 'run', description: 'd', input: { type: 'object' as const, properties: {} }, source, at: 1 })
    const scriptIn = (db: Database) => (workspaceOf(db).config as unknown as { scripts: Array<ReturnType<typeof scriptOf>> }).scripts[0]

    /** A workspace holding script `S`, over a byte store that holds the approvals file. */
    async function scriptWorld(): Promise<{ w: Awaited<ReturnType<typeof mergeWorld>>, store: ReturnType<typeof createMemoryByteStore> }> {
        setFastForwardHostForTest(null)
        const w = await mergeWorld({
            before: async (page) => {
                await page.commitEdit((db) => {
                    listOf(db).push(conv('A'), conv('B'))
                    ;(db as unknown as Record<string, unknown>).utilityWorkspaces = [{
                        id: 'w1', name: 'First', createdAt: 1, config: { v: 1, scripts: [scriptOf('base')] }, files: [wsFile('f1', 'notes.md', 'note')],
                    }]
                })
            },
        })
        ;(DBState as unknown as { db: unknown }).db = w.b.db
        const store = createMemoryByteStore()
        appStore.bytes = store
        return { w, store }
    }

    test.each(['mine', 'theirs', 'both'] as const)('R: WL8 keep %s: no approval is written, and the script runs approved only when the result holds the approved version', async (choice) => {
        const { w, store } = await scriptWorld()
        const approved = await scriptHash(scriptOf('theirs'))
        expect((await approveScript('w1', SCRIPT_ID, approved, 1)).ok).toBe(true)
        const before = Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)
        const held = resolver(w, () => choice, { held: true })
        ;(workspaceOf(w.b.db).config as Record<string, unknown>).scripts = [scriptOf('mine')]

        const outcome = await peerCommits(w, (db) => { workspaceOf(db).config = { v: 1, scripts: [scriptOf('theirs')] } })

        expect(outcome.kind).toBe('conflict')
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        held.release()
        const source = choice === 'theirs' ? 'theirs' : 'mine'
        await until(() => w.run.mock.calls.length > 1, 'the run over the answer', 8000)
        expect(await w.run.mock.results[1].value).toMatchObject({ kind: 'applied' })
        expect(scriptIn(w.b.db).source).toBe(source)
        await removeWorkspaceScriptApprovals('zz')
        expect(Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)).toEqual(before)
        expect(await lookupScriptApproval('w1', SCRIPT_ID, await scriptHash(scriptIn(w.b.db)))).toBe(choice === 'theirs')
    })

    test('R: WL8 the page\'s own host asks before a changed text under a deny rule moves to a name the rule does not cover', async () => {
        const { w } = await scriptWorld()
        const held = resolver(w, () => 'both', { held: true })
        const pathAndText = () => (workspaceOf(w.b.db).files as unknown as Array<{ path: string, text: string }>).map(file => [file.path, file.text])
        ;(workspaceOf(w.b.db).files[0] as unknown as { path: string }).path = 'open/notes.md'

        const outcome = await peerCommits(w, (db) => {
            workspaceOf(db).config = { v: 1, scripts: [scriptOf('base')], denyPaths: ['notes.md'] }
            workspaceOf(db).files[0].text = 'new secret'
        })

        expect(outcome.kind).toBe('conflict')
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        expect(held.calls[0]).toMatchObject([{ keepBoth: 'restore-point' }])
        held.release()
        await until(() => w.run.mock.calls.length > 1, 'the run over the answer', 8000)
        expect(await w.run.mock.results[1].value).toMatchObject({ kind: 'applied' })
        expect(pathAndText()).toEqual([['open/notes.md', 'note']])
    })

    test('R: WL8 a workspace that returns after its deletion here has no approval', async () => {
        const { w } = await scriptWorld()
        const approved = await scriptHash(scriptOf('base'))
        expect((await approveScript('w1', SCRIPT_ID, approved, 1)).ok).toBe(true)
        expect(await lookupScriptApproval('w1', SCRIPT_ID, approved)).toBe(true)
        deleteWorkspace('w1')
        await removeWorkspaceScriptApprovals('zz')

        const outcome = await peerCommits(w, (db) => { (workspaceOf(db).files[0] as unknown as { text: string }).text = 'peer note' })

        expect(outcome.kind).toBe('applied')
        expect(scriptIn(w.b.db).source).toBe('base')
        expect(await lookupScriptApproval('w1', SCRIPT_ID, approved)).toBe(false)
    })
})
