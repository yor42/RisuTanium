// @vitest-environment node
/**
 * The durability rule of the pull (#410 S4b, DR): every file and folder entry the pull wrote is flushed before the record write
 * that can lead to the base advance. The fake keeps a power-loss model of this PC's file system: data a sync did not reach and
 * entries of a folder that was not synced since are what a power cut takes (`lost`), and removals not synced come back
 * (`revived`). The rows read it at the call of N16 and of N21 and compare with what the pull wrote. Synthetic data only.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { VECTORS_KEY_PREFIX } from '../../rtb/sideStoreConfig'
import { clearLandedPageForTests } from '../pullCommit'
import {
    CrashError, LITERAL_BYTES, LITERAL_KEY, NAMED_BYTES, NAMED_KEY, PULL_INLAY_ID, addInlay, bytesOfText, pullWorld, type PullWorld, type PullWorldSpec,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => { clearLandedPageForTests() })

const OTHER_LITERAL = Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1)
const vec = (name: string): string => `${VECTORS_KEY_PREFIX}${name}`

/** What a power cut would take or bring back at the start of each record write the base advance depends on. */
interface Cuts {
    atCommitting: { lost: string[], revived: string[] } | null
    atAdvance: { lost: string[], revived: string[] } | null
}

/** Settles the file system (everything before the pull is durable) and records the power-loss state at N16 and N21. */
function watch(world: PullWorld): Cuts {
    const cuts: Cuts = { atCommitting: null, atAdvance: null }
    world.native.folders.settle()
    const previous = world.native.onCall
    world.native.onCall = name => {
        previous?.(name)
        const now = { lost: world.native.folders.lost(), revived: world.native.folders.revived() }
        if (name === 'pullCommitting') {
            cuts.atCommitting = now
        } else if (name === 'pullAdvance') {
            cuts.atAdvance = now
        }
    }
    return cuts
}

const NOTHING = { lost: [], revived: [] }

/** A target with a vector chat folder this PC lacks and this PC holds one the target lacks: one folder created, one removed. */
const vectorSpec: Partial<PullWorldSpec> = {
    targetSides: sides => { sides.vectors.set(vec('new/rec'), bytesOfText('new vector record')) },
    localVectors: [[vec('old/rec'), bytesOfText('old vector record')]],
}

describe('S4b-FLUSHORDER: nothing the pull wrote can be lost to a power cut once its record write names it', () => {
    test('a join pull: the additive assets and the inlay (meta and body) are durable at N16 and at N21', async () => {
        const world = await pullWorld()
        const cuts = watch(world)
        expect((await world.pull()).kind).toBe('pulled')
        expect(cuts.atCommitting).toEqual(NOTHING)
        expect(cuts.atAdvance).toEqual(NOTHING)
        expect(world.native.folders.lost()).toEqual([])
    })

    test('a fast-forward with a replacing asset and a rewritten inlay (its old body removed): durable at N21, removals included', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]], localInlay: 'local body', targetInlay: 'target body' })
        const cuts = watch(world)
        expect((await world.pull()).kind).toBe('pulled')
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(cuts.atCommitting).toEqual(NOTHING)
        expect(cuts.atAdvance).toEqual(NOTHING)
        expect(world.native.folders.events.some(event => event.startsWith('remove:inlays/'))).toBe(true)
    })

    test('a vector restore that creates one chat folder and removes another: every file and folder entry is durable at N21', async () => {
        const world = await pullWorld({ ...vectorSpec, targetInlay: null })
        const cuts = watch(world)
        expect((await world.pull()).kind).toBe('pulled')
        expect([...world.vectors.keys()]).toEqual([vec('new/rec')])
        expect(world.native.folders.events).toEqual(expect.arrayContaining([`write:${vec('new/rec')}`, `remove:${vec('old/rec')}`, `rmdir:${VECTORS_KEY_PREFIX}old`]))
        expect(cuts.atAdvance).toEqual(NOTHING)
        expect(world.native.folders.hasFolder(`${VECTORS_KEY_PREFIX}old`)).toBe(false)
    })

    test('a vector tree that did not exist before the pull is flushed with the folders above it (derived and the root)', async () => {
        const world = await pullWorld({ targetInlay: null, targetSides: vectorSpec.targetSides, localVectors: [] })
        const cuts = watch(world)
        expect(world.native.folders.hasFolder('derived')).toBe(false)
        const result = await world.pull()
        expect(result.kind === 'stopped' ? result.stop : result.kind).toBe('pulled')
        expect(world.native.folders.hasFolder('derived')).toBe(true)
        expect(cuts.atAdvance).toEqual(NOTHING)
    })

    test('r4 after a kill between a replacing write and W2: the item an earlier run wrote is flushed by this run before N21', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]], targetInlay: null })
        world.native.folders.settle()
        world.native.onCall = name => {
            if (name === 'pullFlush' && world.native.log.includes('pullLanded')) {
                throw new CrashError('before the second flush')
            }
        }
        await world.pull()
        world.native.restart()
        clearLandedPageForTests()
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(world.native.folders.lost()).toContain(LITERAL_KEY)
        world.native.onCall = null
        const cuts = watch(world)
        expect((await world.recover()).kind).toBe('pulled')
        expect(cuts.atAdvance).toEqual(NOTHING)
    })
})

describe('S4b-WRITESET: a writer outside the write set is seen', () => {
    test('every file the pull wrote is covered; a planted second writer of each replacing asset is not', async () => {
        const clean = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]], targetInlay: null })
        const cleanCuts = watch(clean)
        await clean.pull()
        clearLandedPageForTests()
        expect(cleanCuts.atAdvance).toEqual(NOTHING)

        const planted = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]], targetInlay: null })
        const cuts = watch(planted)
        planted.hooks.onOpen = key => {
            if (key === LITERAL_KEY) {
                planted.native.folders.write(`${key}.copy`)
            }
        }
        await planted.pull()
        expect(cuts.atAdvance?.lost).toEqual([`${LITERAL_KEY}.copy`])
    })

    test('a pull writes only keys under the four prefixes N24 takes', async () => {
        const world = await pullWorld({ ...vectorSpec, local: [[LITERAL_KEY, OTHER_LITERAL]], localInlay: 'local body', targetInlay: 'target body' })
        world.native.folders.settle()
        world.native.folders.events.length = 0
        await world.pull()
        const keys = world.native.folders.events.filter(event => !event.startsWith('mkdir:') && !event.startsWith('rmdir:')).map(event => event.slice(event.indexOf(':') + 1))
        expect(keys.length).toBeGreaterThan(0)
        for (const key of keys) {
            expect(['assets/', 'inlays/m-', 'inlays/b-', VECTORS_KEY_PREFIX].some(prefix => key.startsWith(prefix))).toBe(true)
        }
    })
})

describe('S4b-FLUSHOWED: a dropped run\'s writes are flushed by the next run (K35)', () => {
    test('run 1 writes the additive files and is killed before W1; the resume finds them equal and its W1 flushes them', async () => {
        const world = await pullWorld({ targetInlay: null })
        world.native.folders.settle()
        world.native.crashAt('before:pullFlush')
        await world.pull()
        world.native.restart()
        clearLandedPageForTests()
        expect(world.native.folders.lost()).toContain(NAMED_KEY)
        world.native.log.length = 0
        const cuts = watch(world)
        world.native.flushLog.length = 0
        expect((await world.recover()).kind).toBe('pulled')
        expect(world.native.flushLog).toContain(`f:${NAMED_KEY}`)
        expect(cuts.atCommitting).toEqual(NOTHING)
        expect(world.native.record?.flushOwed).toBeUndefined()
    })

    test('a run that follows no drop does not flush what it finds equal', async () => {
        const world = await pullWorld({ local: [[NAMED_KEY, NAMED_BYTES], [LITERAL_KEY, LITERAL_BYTES]], targetInlay: null })
        world.native.folders.settle()
        expect((await world.pull()).kind).toBe('pulled')
        expect(world.native.flushLog.filter(step => step === `f:${NAMED_KEY}` || step === `f:${LITERAL_KEY}`)).toEqual([])
    })

    test('the owed flag is read at W1, after the drop: a second resume lists the equal items too', async () => {
        const world = await pullWorld({ targetInlay: null })
        world.native.folders.settle()
        world.native.crashAt('before:pullFlush')
        await world.pull()
        world.native.restart()
        clearLandedPageForTests()
        world.native.crashAt('before:pullCommitting')
        await world.recover().catch(() => undefined)
        world.native.restart()
        clearLandedPageForTests()
        expect(world.native.record?.flushOwed).toBe(true)
        world.native.flushLog.length = 0
        const cuts = watch(world)
        expect((await world.recover()).kind).toBe('pulled')
        expect(world.native.flushLog).toContain(`f:${NAMED_KEY}`)
        expect(cuts.atCommitting).toEqual(NOTHING)
    })
})

describe('S4b-FLUSHFAIL in recovery: a flush that fails stops before the record write', () => {
    test('W1 of a resume that cannot flush an additive file stops `flush-failed`, no N16, the pending pull stays', async () => {
        const world = await pullWorld({ targetInlay: null })
        world.native.crashAt('before:pullCommitting')
        await world.pull()
        world.native.restart()
        clearLandedPageForTests()
        world.native.failSyncs.add(`f:${NAMED_KEY}`)
        world.native.log.length = 0
        const result = await world.recover()
        expect(result.kind === 'stopped' && result.stop.code).toBe('flush-failed')
        expect(world.native.log).not.toContain('pullCommitting')
        expect(world.native.record?.pending).not.toBeNull()
    })
})

describe('an inlay written by the app between the decision and the flush', () => {
    test('the inlay helper is the one the pull world uses', async () => {
        const world = await pullWorld({ targetInlay: null })
        await addInlay(world.a, PULL_INLAY_ID, 'edited')
        expect((await world.a.inlayStore.list('inlays/')).length).toBeGreaterThan(0)
    })
})
