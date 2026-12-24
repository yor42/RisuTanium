// @vitest-environment jsdom

/**
 * T4-35 the server-held runs of the followed conversation: a read of that conversation's run items on follow, on each state
 * revision the viewer relays and when the page becomes visible, showing the ids whose newest entry is claimed. Nothing is read
 * with the gate closed, a hidden page or a conversation without run items; an answer that returns after the follow changed is
 * dropped; a refused read empties the view.
 * MOCKED: the run-state read, the run-item lister and the database. The mutants "shows another conversation's ids" and "reads
 * with the gate closed" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ read: vi.fn(), ids: vi.fn() }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../runCommands', () => ({ readRunState: mocks.read }))
vi.mock('../scheduleList', () => ({ runIdsOfConversation: mocks.ids }))

import { resetNodeRunnerGateForTests, setNodeRunnerGateForTests } from '../nodeRunnerGate'
import { followNodeHeldRuns, nodeHeldRuns, resetNodeHeldRunsForTests } from '../nodeHeldRuns.svelte'
import { noteNodeStateRevision } from '../nodeStateRevision'

type Views = Map<string, { entry: { state: string } | 'opaque' | null }>
const IDS: Record<string, string[]> = { c1: ['r1'], c2: ['r2'], empty: [] }
const answer = (claimed: string[], all: string[] = ['r1', 'r2']): { ok: true, views: Views } => ({
    ok: true,
    views: new Map(all.map((id) => [id, { entry: { state: claimed.includes(id) ? 'claimed' : 'done' } }])),
})
let visible = true
const settle = async (): Promise<void> => {
    for (let round = 0; round < 4; round++) {
        await Promise.resolve()
    }
}

beforeEach(() => {
    mocks.read.mockReset()
    mocks.ids.mockReset()
    mocks.ids.mockImplementation((_db: unknown, conversationId: string) => IDS[conversationId] ?? [])
    mocks.read.mockResolvedValue(answer(['r1', 'r2']))
    visible = true
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (visible ? 'visible' : 'hidden') })
    resetNodeHeldRunsForTests()
    setNodeRunnerGateForTests(true)
})

afterEach(() => {
    resetNodeHeldRunsForTests()
    resetNodeRunnerGateForTests()
})

describe('T4-35 nodeHeldRuns', () => {
    test('a followed conversation shows only its own claimed runs, and a revision with the run settled empties the view', async () => {
        followNodeHeldRuns('c1')
        await settle()
        expect(mocks.read).toHaveBeenCalledTimes(1)
        expect(mocks.read.mock.calls[0][0]).toEqual([{ id: 'r1', armHash: null }])
        expect(nodeHeldRuns.shownIds).toEqual(['r1'])

        mocks.read.mockResolvedValue(answer([]))
        noteNodeStateRevision()
        await settle()
        expect(nodeHeldRuns.shownIds).toEqual([])
    })

    test('a page that becomes visible again reads once more', async () => {
        followNodeHeldRuns('c1')
        await settle()
        mocks.read.mockClear()
        document.dispatchEvent(new Event('visibilitychange'))
        await settle()
        expect(mocks.read).toHaveBeenCalledTimes(1)
        visible = false
        document.dispatchEvent(new Event('visibilitychange'))
        await settle()
        expect(mocks.read).toHaveBeenCalledTimes(1)
    })

    test('nothing is read with the gate closed, on a hidden page or for a conversation with no run items', async () => {
        setNodeRunnerGateForTests(false)
        followNodeHeldRuns('c1')
        await settle()
        expect(mocks.read).not.toHaveBeenCalled()
        expect(nodeHeldRuns.shownIds).toEqual([])

        setNodeRunnerGateForTests(true)
        visible = false
        followNodeHeldRuns('c1')
        await settle()
        expect(mocks.read).not.toHaveBeenCalled()

        visible = true
        followNodeHeldRuns('empty')
        await settle()
        expect(mocks.read).not.toHaveBeenCalled()
    })

    test('an answer that returns after the followed conversation changed is dropped', async () => {
        let late: (value: unknown) => void = () => { }
        mocks.read.mockReturnValueOnce(new Promise((resolve) => { late = resolve }))
        followNodeHeldRuns('c1')
        await settle()
        followNodeHeldRuns('c2')
        await settle()
        expect(nodeHeldRuns.shownIds).toEqual(['r2'])
        late(answer(['r1']))
        await settle()
        expect(nodeHeldRuns.shownIds).toEqual(['r2'])
    })

    test('a refused or failed read empties the view', async () => {
        followNodeHeldRuns('c1')
        await settle()
        expect(nodeHeldRuns.shownIds).toEqual(['r1'])
        mocks.read.mockResolvedValue({ ok: false, reason: 'failed' })
        noteNodeStateRevision()
        await settle()
        expect(nodeHeldRuns.shownIds).toEqual([])

        mocks.read.mockResolvedValue(answer(['r1']))
        noteNodeStateRevision()
        await settle()
        expect(nodeHeldRuns.shownIds).toEqual(['r1'])
        vi.spyOn(console, 'error').mockImplementation(() => { })
        mocks.read.mockRejectedValue(new Error('down'))
        noteNodeStateRevision()
        await settle()
        expect(nodeHeldRuns.shownIds).toEqual([])
    })

    test('following nothing ends the reads and empties the view', async () => {
        followNodeHeldRuns('c1')
        await settle()
        followNodeHeldRuns(null)
        expect(nodeHeldRuns.shownIds).toEqual([])
        mocks.read.mockClear()
        noteNodeStateRevision()
        await settle()
        expect(mocks.read).not.toHaveBeenCalled()
    })
})
