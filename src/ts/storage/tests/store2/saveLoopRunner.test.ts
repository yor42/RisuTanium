// @vitest-environment node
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
}) as unknown as typeof import('src/ts/alert'))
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

import { chaIdOf, chars, parsedKey, until } from './lineFixtures'
import { CURRENT_TREE_LOCK_WAIT_MS, withCurrentTree } from 'src/ts/storage/store2/saveLoop'
import { bootB, ffSetup, ffTeardown, ffWorld, runLoopWorld, signal, sleepMs, takenBy, type PageB } from './ffFixtures'

/**
 * The runner page's no-commit pass over the real save loop: with `noCommit` the loop still reads, judges, fast-forwards and
 * parks, but returns before it plans, so it never commits, never reports a save and leaves nothing marked. The same loop
 * with the flag off commits, which is the control every row below leans on. Memory backend; says nothing about a Node server.
 */

beforeEach(() => {
    ffSetup()
})

afterEach(() => {
    ffTeardown()
})

async function runnerPage(noCommit: boolean) {
    const world = await ffWorld()
    const b = await bootB(world.memory)
    if (noCommit) {
        b.context.noCommit = true
    }
    const loop = runLoopWorld(b.context, b.db)
    return { ...world, b, loop }
}

function markEdit(loop: ReturnType<typeof runLoopWorld>, b: PageB, index: number, text: string): void {
    chars(b.db)[index].personality = text
    loop.mark(chaIdOf(b.db, index))
}

describe('the no-commit pass', () => {
    test('control: the same page with the flag off commits its edit and reports the save', async () => {
        const { memory, b, loop } = await runnerPage(false)
        const before = (await parsedKey(memory)).current?.key
        markEdit(loop, b, 0, 'own edit')
        await until(() => loop.state.saved >= 1, 'the own commit', 4000)
        expect((await parsedKey(memory)).current?.key).not.toBe(before)
    })

    test('N-2 an own edit writes nothing, reports no save, retries nothing, and leaves the page clean', async () => {
        const { memory, b, loop } = await runnerPage(true)
        const before = (await parsedKey(memory)).current?.key
        const readCommit = vi.spyOn(b.context.session.committer!, 'readCommit')
        markEdit(loop, b, 0, 'own edit')
        await until(() => readCommit.mock.calls.length >= 1 && !loop.state.dirty && !loop.state.due, 'the withheld pass', 4000)
        await sleepMs(300)
        expect(loop.state.saved).toBe(0)
        expect(loop.state.dirty).toBe(false)
        expect(loop.failures).toEqual([])
        expect((await parsedKey(memory)).current?.key).toBe(before)
        expect(b.context.encoder.manifestKey).toBe(before)
        // A bounded count: the pass ran for the one mark and did not spin.
        expect(readCommit.mock.calls.length).toBeLessThan(10)
        expect(loop.crashed).toEqual([])
    })

    test('N-2 a descending peer commit is still fast-forwarded, with nothing written', async () => {
        const { memory, page, b, loop } = await runnerPage(true)
        await page.commitEdit((db) => { chars(db)[3].personality = 'peer edit' })
        signal(loop)
        await takenBy(b, memory)
        expect(b.peer.asked).toEqual([])
        expect(loop.state.saved).toBe(0)
        expect(loop.crashed).toEqual([])
    })

    test('N-2 a peer commit to a record this page also edited still parks', async () => {
        const { page, b, loop } = await runnerPage(true)
        markEdit(loop, b, 3, 'own edit to the same record')
        await page.commitEdit((db) => { chars(db)[3].personality = 'peer edit' })
        signal(loop)
        await until(() => b.peer.asked.length >= 1, 'the question', 4000)
        expect(b.peer.asked[0]).toMatchObject({ reason: 'peer-commit' })
        expect(loop.state.saved).toBe(0)
        expect(loop.crashed).toEqual([])
    })
})

describe('withCurrentTree', () => {
    test('a tree at the store\'s current commit is current, and judge runs inside the write lock without touching the loop', async () => {
        const { memory, b, loop } = await runnerPage(true)
        const before = (await parsedKey(memory)).current?.key
        let lockedInJudge = false
        const answer = await withCurrentTree(() => {
            lockedInJudge = loop.locked
            return 'judged'
        })
        expect(answer).toEqual({ current: true, value: 'judged' })
        expect(lockedInJudge).toBe(true)
        expect(b.context.encoder.manifestKey).toBe(before)
        expect(loop.state.saved).toBe(0)
        expect(loop.state.peerHeard).toBe(false)
        expect(loop.crashed).toEqual([])
    })

    test('a peer commit the page has not read, with no peer signal, is not current; after the fast-forward it is', async () => {
        const { memory, page, b, loop } = await runnerPage(true)
        await page.commitEdit((db) => { chars(db)[3].personality = 'peer edit' })
        const judge = vi.fn(() => 'x')
        expect(await withCurrentTree(judge)).toEqual({ current: false })
        expect(judge).not.toHaveBeenCalled()
        signal(loop)
        await takenBy(b, memory)
        expect(await withCurrentTree(judge)).toEqual({ current: true, value: 'x' })
    })

    test('a tree with a pending attempt is not current', async () => {
        const { b, loop } = await runnerPage(true)
        const encoder = b.context.encoder
        Object.defineProperty(encoder, 'pendingKey', { get: () => 'pending', configurable: true })
        const judge = vi.fn(() => 'x')
        expect(await withCurrentTree(judge)).toEqual({ current: false })
        expect(judge).not.toHaveBeenCalled()
        expect(loop.crashed).toEqual([])
    })

    test('a parked page is not current', async () => {
        const { page, b, loop } = await runnerPage(true)
        markEdit(loop, b, 3, 'own edit to the same record')
        await page.commitEdit((db) => { chars(db)[3].personality = 'peer edit' })
        signal(loop)
        await until(() => b.peer.asked.length >= 1, 'the question', 4000)
        const judge = vi.fn(() => 'x')
        expect(await withCurrentTree(judge)).toEqual({ current: false })
        expect(judge).not.toHaveBeenCalled()
    })

    test('a failed commit-key read is not current', async () => {
        const { b, loop } = await runnerPage(true)
        vi.spyOn(b.context.session.committer!, 'readCommit').mockRejectedValue(new Error('read failed'))
        vi.spyOn(console, 'error').mockImplementation(() => { })
        const judge = vi.fn(() => 'x')
        expect(await withCurrentTree(judge)).toEqual({ current: false })
        expect(judge).not.toHaveBeenCalled()
        expect(loop.crashed).toEqual([])
    })

    test('a lock never taken answers not current after the bound, and the abandoned task later neither judges nor settles current', async () => {
        const { b, loop } = await runnerPage(true)
        const committer = b.context.session.committer!
        const original = committer.readCommit.bind(committer)
        let releaseHold: () => void = () => { }
        const hold = new Promise<void>((resolve) => { releaseHold = resolve })
        // The loop's own peer-check read holds the write lock until the test lets it go.
        vi.spyOn(committer, 'readCommit').mockImplementationOnce(async () => {
            await hold
            return original()
        })
        signal(loop)
        await until(() => loop.locked, 'the held lock', 4000)
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
            const judge = vi.fn(() => 'x')
            const pending = withCurrentTree(judge)
            await vi.advanceTimersByTimeAsync(CURRENT_TREE_LOCK_WAIT_MS - 1)
            let settled = false
            void pending.then(() => { settled = true })
            await Promise.resolve()
            expect(settled).toBe(false)
            await vi.advanceTimersByTimeAsync(1)
            expect(await pending).toEqual({ current: false })
            vi.useRealTimers()
            releaseHold()
            await sleepMs(100)
            expect(judge).not.toHaveBeenCalled()
        } finally {
            vi.useRealTimers()
            releaseHold()
        }
    })

    test('with no loop on the page it answers not current and never runs judge', async () => {
        vi.resetModules()
        const fresh = await import('src/ts/storage/store2/saveLoop')
        const judge = vi.fn(() => 1)
        expect(await fresh.withCurrentTree(judge)).toEqual({ current: false })
        expect(judge).not.toHaveBeenCalled()
    })
})