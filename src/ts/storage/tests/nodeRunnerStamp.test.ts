// @vitest-environment node
/**
 * T3-25, a compatibility guard (it passes before and after this stage; it checks the premise the runner's record stamp rests on):
 * the baseline stamp a page boots with is the replacement stamp of the commit key that names the manifest it opens, so two pages
 * that open the same key hold the same stamp, and a restore through either one stamps the key anew. The commit keys come from the
 * real server process through the production committer. The boot's own derivation is internal to `bootDispatch.ts`; this test
 * applies the same two production functions it applies (`replacedStamp`, then `recordBootBaseline`).
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { bootBaselineStamp, recordBootBaseline, resetBootBaselineForTests } from 'src/ts/storage/store2/baselineStamp'
import { replacedStamp } from 'src/ts/storage/store2/commitKey'
import {
    COMMIT_BACKENDS, committerOf, createClock, parsedCommit, seedStore, testEnv, treeRequest, type OpenedBackend,
} from './store2/commitFixtures'

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 })

const node = COMMIT_BACKENDS.find((fixture) => fixture.name === 'node')!
const opened: OpenedBackend[] = []

afterEach(async () => {
    resetBootBaselineForTests()
    await Promise.all(opened.splice(0).map((entry) => entry.close()))
})

async function stampOfPage(backend: OpenedBackend['backend']): Promise<ReturnType<typeof bootBaselineStamp>> {
    // One page boot: read the commit key, take the stamp of the key that names the manifest it opens.
    const key = await parsedCommit(backend)
    recordBootBaseline({ stamp: replacedStamp(key) })
    return bootBaselineStamp()
}

describe('T3-25: the boot baseline stamp on one Node server', () => {
    test('two pages report equal stamps, and a restore through one changes what a fresh boot reports', async () => {
        const entry = await node.open()
        opened.push(entry)
        const clock = createClock()
        const m0 = await seedStore(entry.backend, testEnv(clock, 1))
        const a = committerOf(entry.backend, clock, 100)
        const first = await stampOfPage(entry.backend)
        const second = await stampOfPage(entry.backend)
        expect(first).toEqual(second)
        expect(first.known).toBe(true)

        // Two ordinary commits so the first manifest is retained, then restore it through page a.
        for (const tag of ['one', 'two']) {
            clock.advance(60_000)
            const result = await a.commit(await a.readCommit(), treeRequest(1, { tag }))
            expect(result.status).toBe('committed')
        }
        // An ordinary save does not stamp: the stamp stays the same through this browser's own saves.
        expect(await stampOfPage(entry.backend)).toEqual(first)
        clock.advance(60_000)
        expect((await a.restore(await a.readCommit(), m0)).status).toBe('committed')
        const afterRestore = await stampOfPage(entry.backend)
        expect(afterRestore.known).toBe(true)
        expect(afterRestore).not.toEqual(first)
        expect((afterRestore as { stamp: string | null }).stamp).not.toBeNull()
    })
})
