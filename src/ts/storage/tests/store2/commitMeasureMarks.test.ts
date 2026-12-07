// @vitest-environment node
/**
 * The measurement marks inside a streamed commit: with the measurement flag and the localStorage switch on, the commit
 * records marks into the import phase ring; with the switch off it records none. The marks are observers only: the
 * commit still commits either way.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const flag = vi.hoisted(() => ({ measure: true }))
vi.mock('src/ts/process/memory/measureFlag', () => ({
    get MEASURE() {
        return flag.measure
    },
}))

import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { IMPORT_REPLACES_BASE, type StreamedCommitRequest } from 'src/ts/storage/store2/commit'
import { buildTree, committerOf, createClock, seedStore, testEnv, treeUnitCount } from './commitFixtures'

const EXTRA = 6
const ring = () => (globalThis as { __risuImportPhases?: { snapshot(): { phase: string }[], reset(): void } }).__risuImportPhases

function request(): StreamedCommitRequest {
    return {
        newUnits: treeUnitCount(EXTRA),
        label: 'import',
        force: true,
        carry: IMPORT_REPLACES_BASE,
        async build(context) {
            const built = buildTree(EXTRA, context, 'streamed')
            for (const unit of built.units.slice(0, 4)) {
                await context.put(unit)
            }
            return { units: built.units.slice(4), manifest: built.manifest }
        },
    }
}

async function run(): Promise<string> {
    const backend = createMemoryBackend()
    const clock = createClock()
    await seedStore(backend, testEnv(clock, 1))
    const committer = committerOf(backend, clock, 100)
    const read = await committer.readCommit()
    const result = await committer.commitStreamed!(read, request())
    return result.status
}

describe('streamed commit measurement marks', () => {
    beforeEach(() => {
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'risu-measure-import' ? 'on' : null })
        ring()?.reset()
    })
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    test('a measured commit records the open, build, tail and final write marks in order', async () => {
        expect(await run()).toBe('committed')
        const phases = ring()!.snapshot().map(record => record.phase)
        const order = ['streamed open marker start', 'streamed marker opened', 'streamed build done, ', 'tail units start', 'tail units done', 'final write start', 'final write end, written']
        let at = -1
        for (const part of order) {
            const found = phases.findIndex((phase, index) => index > at && phase.includes(part))
            expect(found, part).toBeGreaterThan(at)
            at = found
        }
        expect(phases.find(phase => phase.includes('build done'))).toMatch(/4 puts/)
    })

    test('a measured commit adds a put split note after the build and after the tail, native part n/a here', async () => {
        expect(await run()).toBe('committed')
        const phases = ring()!.snapshot().map(record => record.phase)
        const split = phases.map((phase, index) => ({ phase, index })).filter(entry => entry.phase.includes('commit: put split'))
        expect(split).toHaveLength(2)
        expect(split[0].index).toBe(phases.findIndex(phase => phase.includes('streamed build done')) + 1)
        expect(split[1].index).toBe(phases.findIndex(phase => phase.includes('tail units done')) + 1)
        expect(split[0].phase).toMatch(/^commit: put split, \d+ puts, .*native n\/a$/)
        expect(split[1].phase).toMatch(/^commit: put split \(cumulative\), .*native n\/a$/)
    })

    test('with the switch off the commit records nothing and still commits', async () => {
        vi.stubGlobal('localStorage', { getItem: () => null })
        expect(await run()).toBe('committed')
        expect(ring()?.snapshot() ?? []).toEqual([])
    })

    test('with the flag off the commit adds no put split note even with the switch on', async () => {
        flag.measure = false
        try {
            expect(await run()).toBe('committed')
            expect((ring()?.snapshot() ?? []).filter(record => record.phase.includes('put split'))).toEqual([])
        } finally {
            flag.measure = true
        }
    })
})
