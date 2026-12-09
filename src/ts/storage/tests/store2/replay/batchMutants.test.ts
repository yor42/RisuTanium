// @vitest-environment node
/**
 * Each clause of I-B1 (`judgeRestart`, `judgeAfterCollection`) and the model's boot sweep reports a fault it is given: a
 * state built from a real producer run, damaged in exactly the way the clause judges. These are the repository's own guards
 * of the checker's clauses; a clause neutered in a scratch copy fails the test that damages that clause's subject. The
 * crash matrix (`batchReplay.test.ts`) shows the clauses stay silent on sound states; these show they can speak.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/storage/tauriStore2Batch', () => ({ store2PutBatchAvailable: () => true }))

import { createTauriBackend } from 'src/ts/storage/store2/backend'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import { parseStore2Key } from 'src/ts/storage/store2/format'
import { COMMIT_KEY } from 'src/ts/storage/store2/format/keys'
import { committerOf, parsedCommit } from '../commitFixtures'
import { recoverPage, runPage, type Rig } from './batchRun'
import { judgeAfterCollection, judgeRestart } from './checker'
import { rawOfTauriSemantic } from './tauriSemanticStore'

/** The marker a crashed attempt left, cleared as a foreign owner without a collection pass. */
async function clearOnly(rig: Rig): Promise<string> {
    const committer = committerOf(await createTauriBackend(rig.fake.store), rig.clock, 900)
    const read = await committer.readCommit()
    const parsed = classifyCommitRead(read)
    const marker = parsed.status === 'parsed' ? parsed.value.staging : null
    expect(marker).not.toBeNull()
    const cleared = await committer.abandonClear(read, (marker as NonNullable<typeof marker>).owner, (marker as NonNullable<typeof marker>).prefix)
    expect(cleared.status).toBe('cleared')
    return (marker as NonNullable<typeof marker>).prefix
}

function unitsUnder(keys: Iterable<string>, prefix: string): string[] {
    return [...keys].filter((key) => key.startsWith(prefix) && parseStore2Key(key)?.shape !== 'staged-manifest' && key !== COMMIT_KEY).sort()
}

describe('each I-B1 clause reports the fault it judges', () => {
    test('judgeRestart, committed manifests: a unit of the committed tree is gone', async () => {
        const run = await runPage('bulk', 'step2', { kind: 'none' })
        const before = [...rawOfTauriSemantic(run.rig.fake)().keys()]
        expect(before.length).toBeGreaterThan(60)
        const committed = await parsedCommit(await createTauriBackend(run.rig.fake.store))
        const manifest = committed.current?.key as string
        const victim = before.filter((key) => key.startsWith('store2/') && key !== manifest && key !== COMMIT_KEY && parseStore2Key(key)?.shape === 'unit').sort().at(-1) as string
        expect(victim).toBeDefined()
        run.rig.fake.restart(true)
        expect(judgeRestart(rawOfTauriSemantic(run.rig.fake)())).toEqual([])
        run.rig.fake.remove(victim)
        const found = judgeRestart(rawOfTauriSemantic(run.rig.fake)())
        expect(found.some((violation) => violation.property === 'I-B1' && violation.detail.includes('the committed manifest'))).toBe(true)
    })

    test('judgeRestart, recovery candidates: a unit of a candidate staged manifest is gone', async () => {
        const run = await runPage('bulk', 'perFile', { kind: 'before-commit' })
        expect(run.fired).toBe(true)
        run.rig.fake.restart(true)
        const prefix = await clearOnly(run.rig)
        const state = rawOfTauriSemantic(run.rig.fake)
        // The prefix is standing no longer, so its staged manifest is offered, and it is whole.
        expect(judgeRestart(state())).toEqual([])
        const victim = unitsUnder(state().keys(), prefix)[0]
        expect(victim).toBeDefined()
        run.rig.fake.remove(victim)
        const found = judgeRestart(state())
        expect(found.some((violation) => violation.property === 'I-B1' && violation.detail.includes('the recovery candidate'))).toBe(true)
        // The committed state itself is untouched by that damage.
        expect(found.every((violation) => !violation.detail.includes('the committed manifest'))).toBe(true)
    })

    test('judgeAfterCollection, abandoned prefix: files of the cleared prefix remain until the collection pass', async () => {
        const run = await runPage('bulk', 'perFile', { kind: 'before-commit' })
        run.rig.fake.restart(true)
        const prefix = await clearOnly(run.rig)
        const state = rawOfTauriSemantic(run.rig.fake)
        const found = judgeAfterCollection(state(), run.rig.fake.batch.temps(), prefix)
        expect(found.some((violation) => violation.detail.includes('of the abandoned prefix remains'))).toBe(true)
        // A picked candidate's files are the exception.
        const kept = unitsUnder(state().keys(), prefix).concat([...state().keys()].filter((key) => key.startsWith(prefix)))
        expect(judgeAfterCollection(state(), [], prefix, kept)).toEqual([])
        // The collection pass removes them.
        const recovered = await recoverPage(run.rig)
        expect(recovered.marker).toBeNull()
        expect(judgeAfterCollection(state(), run.rig.fake.batch.temps(), prefix)).toEqual([])
    })

    test('judgeAfterCollection, temps: a temp the boot did not sweep is reported', async () => {
        for (const sweep of [false, true]) {
            const run = await runPage('bulk', 'perFile', { kind: 'boundary', at: 2 }, { sweep })
            expect(run.fired).toBe(true)
            run.rig.fake.restart(false)
            const prefix = await clearOnly(run.rig)
            const temps = run.rig.fake.batch.temps()
            const found = judgeAfterCollection(rawOfTauriSemantic(run.rig.fake)(), temps, prefix, [...rawOfTauriSemantic(run.rig.fake)().keys()].filter((key) => key.startsWith(prefix)))
            if (sweep) {
                expect(temps).toEqual([])
                expect(found).toEqual([])
            } else {
                expect(temps.length).toBeGreaterThan(0)
                expect(found.some((violation) => violation.detail.includes('the temp file'))).toBe(true)
            }
        }
    })

    test('judgeAfterCollection, committed closure: a unit of the committed tree lost in the pass is reported', async () => {
        const run = await runPage('bulk', 'step2', { kind: 'none' })
        const state = rawOfTauriSemantic(run.rig.fake)
        const committed = await parsedCommit(await createTauriBackend(run.rig.fake.store))
        const manifest = committed.current?.key as string
        const victim = [...state().keys()].filter((key) => key.startsWith('store2/') && key !== manifest && parseStore2Key(key)?.shape === 'unit').sort().at(-1) as string
        expect(judgeAfterCollection(state(), [], 'store2/none-')).toEqual([])
        run.rig.fake.remove(victim)
        const found = judgeAfterCollection(state(), [], 'store2/none-')
        expect(found.some((violation) => violation.detail.includes('lost a unit in the collection pass'))).toBe(true)
    })
})
