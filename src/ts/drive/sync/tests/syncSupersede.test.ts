// @vitest-environment node
/**
 * "Use" over several competing syncs and the superseding root S (#410 S5): S is published in the run whose pull landed, from
 * the recorded state and with no flush, and a later run finishes it or drops its choice. The real modules run over the
 * recording fake with real store2 profiles, real commits and real roots. Synthetic data only. "Guard" has no pre-fix base.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { committerOf, createClock } from 'src/ts/storage/tests/store2/commitFixtures'
import { assetOidFromName } from '../buckets'
import { id32ToText } from '../objectIds'
import { clearLandedPageForTests } from '../pullCommit'
import { buildPortable } from '../portable'
import { encodeRoot } from '../snapshotRoot'
import { decodeSyncTable } from '../syncTable'
import {
    askOfResult, cutSync, didOf, editPreset, forgeRoot, LITERAL_KEY, mineAnswer, NAMED_KEY, profileWith, rootOf, sideFakes,
    syncedWorld, targetWorld, tipsInFolder, useAnswer,
    type RunWorld, type TargetWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const forged = (letter: string): string => letter.repeat(25) + 's'

const pendingOf = (world: RunWorld) => world.native.record?.pending ?? null

const baseOf = (world: RunWorld): string => world.native.record?.base?.snapId as string

const restore = (world: RunWorld): Promise<void> => editPreset(world.a.backend, 'restored', 'restore')

interface Competing extends TargetWorld {
    readonly v: string
    /** The answer that pulls the target over the competitor. */
    readonly use: ReturnType<typeof useAnswer>
}

/** The target and one competing sync, asked about. */
async function competing(): Promise<Competing> {
    const held = await targetWorld()
    const v = forgeRoot(held.world, held.like, forged('v'), { lineage: [held.world.snapId] })
    const asked = askOfResult(await held.world.sync())
    expect(asked.case).toBe('competing')
    return { ...held, v, use: useAnswer(asked, held.target) }
}

/** Sync until nothing is left to do, without answering anything; every result must be a completed run. */
async function settle(world: RunWorld): Promise<void> {
    for (let runs = 0; runs < 4; runs++) {
        clearLandedPageForTests()
        const did = didOf(await world.sync())
        if (did.action === 'unchanged' && pendingOf(world) === null) {
            return
        }
    }
    throw new Error('The folder did not settle.')
}

describe('S5-THEIRS2: a Theirs over two tips ends on one (guard; mutants MS28, MS79)', () => {
    test('the landing run pulls, publishes S on top of the target and leaves one tip', async () => {
        const { world, v, target, use } = await competing()
        world.native.log.length = 0
        const done = didOf(await world.sync(use))
        expect(done).toMatchObject({ action: 'pulled', superseding: 'published' })
        // S goes up only over a pull that landed and advanced the base.
        expect(world.native.log.indexOf('pushBegin')).toBeGreaterThan(world.native.log.indexOf('pullAdvance'))
        const s = baseOf(world)
        expect(tipsInFolder(world)).toEqual([s])
        expect(rootOf(world.b, s)).toMatchObject({ parent: target, manifest: rootOf(world.b, target).manifest })
        expect(rootOf(world.b, s).supersedes).toContain(v)
        expect(pendingOf(world)).toBeNull()
        await settle(world)
    })

    test('an edit saved after the base advanced is not part of S', async () => {
        const { world, target, use } = await competing()
        const advance = world.native.pullAdvance.bind(world.native)
        vi.spyOn(world.native, 'pullAdvance').mockImplementation(async (...args) => {
            const answer = await advance(...args)
            await editPreset(world.a.backend, 'saved after the advance')
            return answer
        })

        expect(didOf(await world.sync(use))).toMatchObject({ superseding: 'published' })

        const s = baseOf(world)
        expect(rootOf(world.b, s).manifest).toEqual(rootOf(world.b, target).manifest)
        clearLandedPageForTests()
        expect(didOf(await world.sync()).action).toBe('pushed')
    })

    test.each([
        'after:pullCommitting', 'after:pullLanded', 'after:pullAdvance', 'after:pushBegin', 'after:pushPublishRoot',
        'after:pushVerify', 'after:pushAdvance',
    ])('cut %s: it finishes without a question and one tip stays', async point => {
        const { world, use } = await competing()
        await cutSync(world, point, use)
        await settle(world)
        expect(tipsInFolder(world)).toEqual([baseOf(world)])
    })

    test('a tip outside the choice, met by a later run: S is dropped and the tables ask, without `interrupted`', async () => {
        const { world, like, use } = await competing()
        await cutSync(world, 'after:pullAdvance', use)
        expect(pendingOf(world)).toMatchObject({ kind: 'push' })
        forgeRoot(world, like, forged('j'), { lineage: [world.snapId] })
        world.native.log.length = 0
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('competing')
        expect(asked.interrupted).toBe(false)
        expect(world.native.log).toContain('choiceDrop')
        expect(pendingOf(world)?.choice ?? null).toBeNull()
    })

    test('a competition settled elsewhere before the landing: the landing run publishes no S', async () => {
        const { world, like, v, target, use } = await competing()
        world.native.log.length = 0
        const done = didOf(await world.sync(use, {
            commitDurable: async () => {
                world.native.roots.delete(v)
                forgeRoot(world, like, forged('j'), { lineage: [target, world.snapId] })
                return true
            },
        }))
        expect(done.superseding).toBe('pending')
        expect(world.native.log).not.toContain('pushBegin')
    })

    test.each(['after:pushBegin', 'after:pushPublishRoot'])(
        'a ref the target names as left out and this PC holds, cut %s: the next Sync pushes nothing', async point => {
        const held = await targetWorld()
        const { world, like } = held
        const mine = world.native.assets.get(LITERAL_KEY) as Uint8Array
        world.native.assetRead = key => {
            if (key === LITERAL_KEY) {
                world.native.assets.delete(key)
            }
            return undefined
        }
        const t = await world.advanceB('two')
        world.native.assetRead = null
        world.native.assets.set(LITERAL_KEY, mine)
        expect(rootOf(world.b, t).omitted.counts).not.toEqual([])
        forgeRoot(world, like, forged('v'), { lineage: [world.snapId] })
        const asked = askOfResult(await world.sync())
        await cutSync(world, point, useAnswer(asked, t))
        await settle(world)
        world.native.log.length = 0
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(world.native.log).not.toContain('pushBegin')
    })

    test('S is published while the landed page holds its lock: nothing is flushed under it, then the finish', async () => {
        const { world, use } = await competing()
        const { events } = world.platform
        events.length = 0
        const done = didOf(await world.sync(use, {
            flush: async () => {
                if (events.includes('acquire') && !events.includes('finish')) {
                    throw new Error('A flush under the landed hold waits for ever.')
                }
                await world.deps.flush()
            },
        }))
        expect(done.superseding).toBe('published')
        expect(events).toEqual(['acquire', 'finish', 'release:true'])
    })
})

const finishes = (world: RunWorld): number => world.platform.events.filter(event => event === 'finish').length

const PUSH_STEPS = ['pushBegin', 'pushPrepare', 'pushPublishRoot', 'pushVerify', 'pushAdvance']

/** A pull of the sync `use` picks lands, with S failing at `step`. */
async function failedInLanding(world: RunWorld, step: string, use: ReturnType<typeof useAnswer>): Promise<void> {
    world.native.failAt(step, 'busy')
    world.platform.events.length = 0
    const done = didOf(await world.sync(use))
    expect(done).toMatchObject({ action: 'pulled', superseding: 'pending' })
    expect(finishes(world)).toBe(1)
    expect(pendingOf(world)).toMatchObject({ kind: 'push' })
    world.native.healAt(step)
    clearLandedPageForTests()
}

/** The one sync that was being pulled is gone, and another is used over it: S over a single tip. */
async function goneLoser(): Promise<Competing & { bringBack: () => void }> {
    const held = await targetWorld()
    const { world, like, target } = held
    await cutSync(world, 'before:pullCommitting')
    await restore(world)
    const v = forgeRoot(world, like, forged('v'), { lineage: [world.snapId] })
    const root = world.native.roots.get(target)
    world.native.roots.delete(target)
    const asked = askOfResult(await world.sync())
    return {
        ...held, v, use: useAnswer(asked, v),
        bringBack: () => { world.native.roots.set(target, root as NonNullable<typeof root>) },
    }
}

describe('S5-S-FAIL: a failed S waits for a later run (guard; mutants MS29, MS65)', () => {
    test.each(PUSH_STEPS)('a failure at %s in the landing run: the finish still runs, and the next run publishes S', async step => {
        const { world, use } = await competing()
        await failedInLanding(world, step, use)
        const done = didOf(await world.sync())
        // Once S's root is in the folder, the pending push is verified and adopted before the tables, as any push is.
        expect(done).toMatchObject(
            step === 'pushVerify' || step === 'pushAdvance'
                ? { action: 'unchanged', superseding: null }
                : { action: 'resolved', superseding: 'published' },
        )
        expect(pendingOf(world)).toBeNull()
        expect(tipsInFolder(world)).toEqual([baseOf(world)])
    })

    const LATER = ['pushBegin', 'pushPublishRoot', 'pushVerify']

    test.each(LATER)('two tips, then %s fails in a later run: that run ends pending, the next finishes', async step => {
        const { world, use } = await competing()
        await failedInLanding(world, 'pushPublishRoot', use)
        world.native.failAt(step, 'busy')
        world.native.log.length = 0
        expect(didOf(await world.sync())).toMatchObject({ action: 'unchanged', superseding: 'pending' })
        expect(world.native.log).not.toContain('choiceDrop')
        expect(pendingOf(world)).toMatchObject({ kind: 'push', choice: { kind: 'theirs' } })
        world.native.healAt(step)
        didOf(await world.sync())
        expect(pendingOf(world)).toBeNull()
        expect(tipsInFolder(world)).toEqual([baseOf(world)])
    })

    test.each(LATER)('one tip over a gone target, then %s fails in a later run: no question, and the old target does not compete', async step => {
        const { world, use, bringBack } = await goneLoser()
        await failedInLanding(world, 'pushPublishRoot', use)
        world.native.failAt(step, 'busy')
        world.native.log.length = 0
        expect(didOf(await world.sync())).toMatchObject({ action: 'unchanged', superseding: 'pending' })
        expect(world.native.log).not.toContain('choiceDrop')
        world.native.healAt(step)
        didOf(await world.sync())
        expect(pendingOf(world)).toBeNull()
        bringBack()
        expect(tipsInFolder(world)).toEqual([baseOf(world)])
    })

    test.each(LATER)('with a local edit, then %s fails in a later run: nothing is pushed until S is published', async step => {
        const { world, use } = await goneLoser()
        await failedInLanding(world, 'pushPublishRoot', use)
        await editPreset(world.a.backend, 'edited after the landing')
        const pushed = vi.spyOn(world.native, 'pushAdvance')
        world.native.failAt(step, 'busy')
        expect(didOf(await world.sync())).toMatchObject({ action: 'unchanged', superseding: 'pending' })
        expect(pushed).not.toHaveBeenCalled()
        world.native.healAt(step)
        expect(didOf(await world.sync()).action).toBe('pushed')
    })
})

/** The folder loses an object of the target that this PC already held, so the pull lands and S fails its verify. */
async function lostObject(): Promise<Competing & { s: string }> {
    const held = await competing()
    const { world } = held
    world.native.objects.delete(id32ToText(assetOidFromName(world.b.kId, NAMED_KEY) as Uint8Array))
    const done = didOf(await world.sync(held.use))
    expect(done).toMatchObject({ action: 'pulled', superseding: 'pending' })
    const s = (pendingOf(world) as { snapId: string }).snapId
    clearLandedPageForTests()
    return { ...held, s }
}

describe('S5-S-REPAIR: a later run puts back what S is verified over (guard; mutant MS67)', () => {
    test('the object is put back, S2 names the failed S and nothing is asked', async () => {
        const { world, s } = await lostObject()
        const done = didOf(await world.sync())
        expect(done.superseding).toBe('published')
        const s2 = baseOf(world)
        expect(s2).not.toBe(s)
        expect(rootOf(world.b, s2).supersedes).toContain(s)
        expect(tipsInFolder(world)).toEqual([s2])
    })

    test('removed on this PC too: the choice is dropped, the sync is asked about without `interrupted`, and mine publishes', async () => {
        const { world } = await lostObject()
        world.native.assets.delete(NAMED_KEY)
        world.native.log.length = 0
        const asked = askOfResult(await world.sync())
        expect(world.native.log).toContain('choiceDrop')
        expect(asked.case).toBe('competing')
        expect(asked.interrupted).toBe(false)
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
    })

    test('a repair that stops trusting a leaf: the sync and this PC are read again before anything is dropped or asked', async () => {
        const { world, s } = await lostObject()
        const closureOf = (snapId: string): string[] => world.native.verifiedClosures.find(held => held.snapId === snapId)?.closure ?? []
        const shared = new Set(closureOf(world.snapId))
        const leaf = closureOf(s).find(oid => shared.has(oid) && world.native.objects.get(oid)?.kind === 1) as string
        expect(leaf).toBeDefined()
        world.native.objects.delete(leaf)
        world.native.mismatch.add(leaf)
        world.native.log.length = 0

        askOfResult(await world.sync())

        const repaired = world.native.log.indexOf('repairEnd')
        const dropped = world.native.log.indexOf('choiceDrop')
        expect(repaired).toBeGreaterThanOrEqual(0)
        expect(dropped).toBeGreaterThan(repaired)
        expect(world.native.log.slice(repaired, dropped)).toEqual(expect.arrayContaining(['baseRead', 'view']))
    })
})

describe('S5-S-TABLE: S of a later run over a missing base table (guard; mutant MS31)', () => {
    test('the table of S knows the store\'s leaves, and a later restore is named', async () => {
        const { world, use } = await competing()
        await failedInLanding(world, 'pushPublishRoot', use)
        world.native.tables.clear()
        const prepared = vi.spyOn(world.native, 'pushPrepare')
        expect(didOf(await world.sync()).superseding).toBe('published')
        const written = decodeSyncTable(prepared.mock.calls[0][1])
        const stored = await buildPortable({ backend: world.a.backend, kId: world.a.kId, table: null })
        expect(written.status === 'ok' && written.table).toEqual(stored.table)
        await restore(world)
        expect(askOfResult(await world.sync()).warnings.restored).toBe('yes')
    })
})

describe('S5-BASE-LOSER: the own base is superseded when another sync is used (guard; mutant MS30)', () => {
    test('the base root comes back and does not compete', async () => {
        const held = await targetWorld()
        const { world, like, target } = held
        didOf(await world.sync())
        clearLandedPageForTests()
        const h = forgeRoot(world, like, forged('h'), { lineage: [world.snapId] })
        forgeRoot(world, like, forged('j'), { lineage: [world.snapId] })
        const root = world.native.roots.get(target)
        world.native.roots.delete(target)
        const asked = askOfResult(await world.sync())
        expect(didOf(await world.sync(useAnswer(asked, h))).superseding).toBe('published')
        world.native.roots.set(target, root as NonNullable<typeof root>)
        expect(tipsInFolder(world)).toEqual([baseOf(world)])
    })
})

describe('C14: Use over a damaged record that breaks asks again with the broken sync (guard)', () => {
    test('the next question names it', async () => {
        const held = await targetWorld()
        const { world, target } = held
        world.native.recordDamaged = true
        const asked = askOfResult(await world.sync())
        expect(asked.warnings.recordDamaged).toBe(true)
        const manifest = rootOf(world.b, target).manifest.oid
        world.native.objects.delete(manifest)
        const again = askOfResult(await world.sync(useAnswer(asked, target)))
        expect(again.broken?.snapId).toBe(target)
    })
})

describe('S5-JOIN2: a join over three tips ends on one (guard)', () => {
    test('"use" of one leaves one tip, and a PC that was in step takes it without a question', async () => {
        const world = await syncedWorld()
        const like = rootOf(world.b, world.snapId)
        const inStep = structuredClone(world.native.record)
        const tables = new Map(world.native.tables)
        const tips = ['e', 'f', 'g'].map(letter => forgeRoot(world, like, forged(letter), { lineage: [world.snapId] }))
        // A second PC with an empty store and no record joins the folder.
        world.native.record = null
        world.native.tables.clear()
        world.native.stageDirs.clear()
        clearLandedPageForTests()
        const profile = await profileWith(['assets/peer-only.png'], 23)
        const backend = await profile.open()
        const peer = { backend, sideBackends: sideFakes().backends, committer: committerOf(backend, createClock(), 9) }
        const asked = askOfResult(await world.sync(undefined, peer))
        expect(asked.case).toBe('join')
        expect(asked.tips.map(tip => tip.snapId).sort()).toEqual([...tips].sort())

        expect(didOf(await world.sync(useAnswer(asked, tips[1]), peer))).toMatchObject({ action: 'pulled', superseding: 'published' })

        expect(tipsInFolder(world)).toHaveLength(1)
        // The first PC, with the record it had before the others wrote.
        world.native.record = inStep
        world.native.tables.clear()
        for (const [generation, table] of tables) {
            world.native.tables.set(generation, table)
        }
        world.native.stageDirs.clear()
        clearLandedPageForTests()
        expect(didOf(await world.sync()).action).toBe('pulled')
        expect(tipsInFolder(world)).toHaveLength(1)
    })
})

describe('S5-THEIRS2: S inherits what the used sync had superseded (guard)', () => {
    test('the id the used sync superseded is superseded by S too', async () => {
        const held = await targetWorld()
        const { world, target } = held
        const old = forged('q')
        const u = forgeRoot(world, rootOf(world.b, target), forged('u'), { lineage: [target, world.snapId], supersedes: [old] })
        const v = forgeRoot(world, held.like, forged('v'), { lineage: [world.snapId] })
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('competing')

        expect(didOf(await world.sync(useAnswer(asked, u)))).toMatchObject({ action: 'pulled', superseding: 'published' })

        expect(rootOf(world.b, baseOf(world)).supersedes).toEqual(expect.arrayContaining([v, old]))
    })
})

describe('S6-RULES-TS: S carries the delete-rules number of the sync it goes on top of (guard; mutant: the number lowered or dropped)', () => {
    test.each<readonly [string, unknown, unknown]>([
        ['missing', undefined, 1],
        ['lower', 0, 1],
        ['higher', 2, 2],
        ['malformed', 'x', 'x'],
    ])('a %s number', async (_name, rules, expected) => {
        const held = await targetWorld()
        const made = rootOf(held.world.b, held.target)
        const max: Record<string, unknown> = { ...made.max }
        if (rules === undefined) {
            delete max.deleteRules
        } else {
            max.deleteRules = rules
        }
        held.world.native.plantRoot(held.target, encodeRoot({ ...made, max: max as unknown as typeof made.max }))
        forgeRoot(held.world, held.like, forged('v'), { lineage: [held.world.snapId] })
        const asked = askOfResult(await held.world.sync())

        expect(didOf(await held.world.sync(useAnswer(asked, held.target)))).toMatchObject({ superseding: 'published' })

        const published = rootOf(held.world.b, baseOf(held.world)).max as unknown as Record<string, unknown>
        expect(published.deleteRules).toBe(expected)
    })
})
