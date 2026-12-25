// @vitest-environment node
/**
 * The answers of a Sync (#410 S5): each question of the run is answered and the answer acts, or comes back when the facts
 * changed. `syncRun` runs over the real modules and the recording fake, with a real store2 profile and real roots. Synthetic
 * data only. "Guard" has no pre-fix base and is falsified by the scratch mutant named beside it.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { buildBuckets, type BucketItem } from '../buckets'
import { encodeInlayPlain } from '../inlayPlain'
import { id32ToText, oidOf } from '../objectIds'
import type { RootBody } from '../snapshotRoot'
import { clearLandedPageForTests } from '../pullCommit'
import type { SyncAsk, SyncCase } from '../syncAsk'
import {
    askOfResult, bytesOfText, CrashError, didOf, editPreset, folderSnapshot, forgeRoot, killedSync, LITERAL_KEY,
    manifestBodyOf, mineAnswer, restoreManifest, rootOf, runWorld, snapIdOf, syncedWorld, tipsInFolder, useAnswer,
    type PullWorldSpec, type RunWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

/** The id of the `n`th root this PC publishes. */
const mineId = (n: number): string => snapIdOf(100 + n)

const forgedId = (letter: string): string => letter.repeat(25) + 's'

// ---------------------------------------------------------------- the situations that ask

interface Scene {
    readonly world: RunWorld
    /** A root body of B's first push, for planting further roots. */
    readonly like: RootBody
}

async function scene(spec: PullWorldSpec = {}, synced = true): Promise<Scene> {
    const world = synced ? await syncedWorld(spec) : await runWorld(spec)
    return { world, like: rootOf(world.b, world.snapId) }
}

const restore = (world: RunWorld, note = 'restored'): Promise<void> => editPreset(world.a.backend, note, 'restore')

async function divergedScene(): Promise<Scene & { t: string }> {
    const held = await scene()
    const t = await held.world.advanceB('one')
    await editPreset(held.world.a.backend, 'mine')
    return { ...held, t }
}

/** A Mine answer to `diverged` killed before its root: the record keeps the choice. */
async function keptChoiceScene(): Promise<Scene & { t: string }> {
    const held = await divergedScene()
    const asked = askOfResult(await held.world.sync())
    await killedSync(held.world, 'before:pushPublishRoot', mineAnswer(asked))
    return held
}

const SCENES: Readonly<Record<string, { readonly case: SyncCase, readonly make: () => Promise<Scene> }>> = {
    'join': { case: 'join', make: () => scene({}, false) },
    'diverged': { case: 'diverged', make: divergedScene },
    'superseded': {
        case: 'superseded',
        make: async () => {
            const held = await scene()
            forgeRoot(held.world, held.like, forgedId('e'), { supersedes: [held.world.snapId] })
            await editPreset(held.world.a.backend, 'mine')
            return held
        },
    },
    'unlinked': {
        case: 'unlinked',
        make: async () => {
            const held = await scene()
            held.world.native.roots.delete(held.world.snapId)
            forgeRoot(held.world, held.like, forgedId('g'))
            await editPreset(held.world.a.backend, 'mine')
            return held
        },
    },
    'rollback': {
        case: 'rollback',
        make: async () => {
            const held = await scene()
            const t = await held.world.advanceB('one')
            didOf(await held.world.sync())
            clearLandedPageForTests()
            held.world.native.roots.delete(t)
            return held
        },
    },
    'own-unreadable': {
        case: 'own-unreadable',
        make: async () => {
            const held = await scene()
            const root = held.world.native.roots.get(held.world.snapId)
            held.world.native.roots.set(held.world.snapId, { snapId: held.world.snapId, plain: root?.plain ?? null, state: 'damaged' })
            return held
        },
    },
    'rolled-back': {
        case: 'rolled-back',
        make: async () => {
            const held = await scene()
            await held.world.advanceB('one')
            forgeRoot(held.world, held.like, forgedId('h'), { lineage: [held.world.snapId] })
            didOf(await held.world.sync(mineAnswer(askOfResult(await held.world.sync()))))
            held.world.native.roots.delete(mineId(1))
            return held
        },
    },
    'competing': {
        case: 'competing',
        make: async () => {
            const held = await scene()
            await held.world.advanceB('one')
            forgeRoot(held.world, held.like, forgedId('h'), { lineage: [held.world.snapId] })
            return held
        },
    },
    'broken-sync': {
        case: 'broken-sync',
        make: async () => {
            const held = await scene()
            const t = await held.world.advanceB('one')
            held.world.native.objects.delete(rootOf(held.world.b, t).manifest.oid)
            return held
        },
    },
    'publish over an empty folder': {
        case: 'publish',
        make: async () => {
            const held = await scene({}, false)
            const asked = askOfResult(await held.world.sync())
            await killedSync(held.world, 'before:pushPublishRoot', mineAnswer(asked))
            await restore(held.world)
            held.world.native.roots.clear()
            return held
        },
    },
    'publish with a change over the base': {
        case: 'publish',
        make: async () => {
            const held = await scene()
            await restore(held.world)
            return held
        },
    },
    'publish over a plain push still pending': {
        case: 'publish',
        make: async () => {
            const held = await scene()
            const before = await manifestBodyOf(held.world)
            await editPreset(held.world.a.backend, 'mine')
            await killedSync(held.world, 'before:pushPublishRoot')
            await restoreManifest(held.world, before)
            return held
        },
    },
}

const NAMES = Object.keys(SCENES)

/** The situation, with its first question. */
async function asking(name: string): Promise<Scene & { asked: SyncAsk }> {
    const held = await SCENES[name].make()
    const asked = askOfResult(await held.world.sync())
    expect(asked.case).toBe(SCENES[name].case)
    return { ...held, asked }
}

// ---------------------------------------------------------------- the target of a broken pull

function plantOwn(world: RunWorld, kind: number, plain: Uint8Array): Uint8Array {
    const oid = oidOf(world.b.kId, kind, plain)
    world.native.plantObject(oid, kind, plain)
    return oid
}

function plantBuckets(world: RunWorld, root: RootBody, set: 'assets' | 'inlays', items: BucketItem[]): void {
    const buckets = buildBuckets(world.b.kId, set, items)
    for (const bucket of buckets) {
        world.native.plantObject(bucket.oid, 6, bucket.body)
    }
    root[set] = buckets.map(bucket => id32ToText(bucket.oid))
}

/** A new inlay of a root, and the oid of its object. */
function newInlay(world: RunWorld, root: RootBody): string {
    const plain = encodeInlayPlain({ id: 'new.png', repr: 'blob', mime: 'image/png', fields: {} }, bytesOfText('a new inlay'))
    const oid = plantOwn(world, 4, plain)
    plantBuckets(world, root, 'inlays', [{ key: 'new.png', oid, size: plain.length }])
    return id32ToText(oid)
}

// ---------------------------------------------------------------- S5-ANSWER

describe('S5-ANSWER (a) and (b): an ask that carries `interrupted` is answered by the next run (guard; mutant MS57)', () => {
    /** (a): a pull of a join left pending, then another sync arrives, so the recovery drops it. */
    async function droppedPull(): Promise<{ world: RunWorld, asked: SyncAsk }> {
        const world = await runWorld()
        world.native.crashAt('after:pullBegin')
        await expect(world.pull()).rejects.toBeInstanceOf(CrashError)
        world.native.restart()
        clearLandedPageForTests()
        forgeRoot(world, rootOf(world.b, world.snapId), forgedId('e'))
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('join')
        expect(asked.interrupted).toBe(true)
        return { world, asked }
    }

    /** (b): a join answered with Mine and killed, then a sync outside it arrives, so the choice is dropped. */
    async function droppedChoice(): Promise<{ world: RunWorld, asked: SyncAsk }> {
        const world = await runWorld()
        const first = askOfResult(await world.sync())
        await killedSync(world, 'before:pushPublishRoot', mineAnswer(first))
        await world.advanceB('one')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('join')
        expect(asked.interrupted).toBe(true)
        return { world, asked }
    }

    const MAKERS = [['after a dropped pull', droppedPull], ['after a dropped choice', droppedChoice]] as const

    test.each(MAKERS)('%s: Mine acts in that run', async (_name, make) => {
        const { world, asked } = await make()
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(tipsInFolder(world)).toHaveLength(1)
    })

})

describe('S5-ANSWER (c): a broken pull is answered in the run that gets the answer (guard; mutants MS57, MS64)', () => {
    /** A tip on top of this PC's base with one new inlay that no location opens: it fails behind the begin. */
    async function brokenBehindBegin(): Promise<{ world: RunWorld, t: string }> {
        const world = await syncedWorld()
        let inlayOid = ''
        const t = forgeRoot(world, rootOf(world.b, world.snapId), forgedId('e'), { lineage: [world.snapId] }, root => {
            inlayOid = newInlay(world, root)
        })
        world.native.damaged.add(inlayOid)
        return { world, t }
    }

    test('before the begin: no begin, Mine acts', async () => {
        const world = await syncedWorld()
        const t = await world.advanceB('one')
        world.native.objects.delete(rootOf(world.b, t).manifest.oid)
        const begin = vi.spyOn(world.native, 'pullBegin')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('broken-sync')
        expect(begin).not.toHaveBeenCalled()
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
    })

    test('behind the begin: the pending pull is dropped, Mine acts', async () => {
        const { world, t } = await brokenBehindBegin()
        const begin = vi.spyOn(world.native, 'pullBegin')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('broken-sync')
        expect(begin).toHaveBeenCalledTimes(1)
        expect(world.native.record?.pending).toBeNull()
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(tipsInFolder(world)).toEqual([mineId(1)])
        expect(rootOf(world.a, mineId(1)).supersedes).toContain(t)
    })

    /** This PC names an asset it lacks (B left it out as changed); the tip holds it, and an inlay after it fails. */
    async function brokenAfterAWrite(): Promise<{ world: RunWorld, t: string, inlayOid: string }> {
        const world = await syncedWorld({ targetDrift: LITERAL_KEY })
        expect(world.native.assets.has(LITERAL_KEY)).toBe(false)
        let inlayOid = ''
        const t = forgeRoot(world, rootOf(world.b, world.snapId), forgedId('e'), { lineage: [world.snapId] }, root => {
            const bytes = bytesOfText('the literal asset at last')
            plantBuckets(world, root, 'assets', [{ key: LITERAL_KEY, oid: plantOwn(world, 3, bytes), size: bytes.length }])
            root.omitted = { counts: [], list: null }
            inlayOid = newInlay(world, root)
        })
        world.native.damaged.add(inlayOid)
        return { world, t, inlayOid }
    }

    test('behind the begin after an asset a chat names was written: the first run already asks diverged, and Mine acts', async () => {
        const { world, t } = await brokenAfterAWrite()
        const asked = askOfResult(await world.sync())
        expect(world.native.assets.has(LITERAL_KEY)).toBe(true)
        expect(asked.case).toBe('diverged')
        expect(asked.broken?.snapId).toBe(t)
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(rootOf(world.a, mineId(1)).supersedes).toContain(t)
    })

    test('the same, the tip made whole before the answer: Use takes it in that run', async () => {
        const { world, t, inlayOid } = await brokenAfterAWrite()
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('diverged')
        world.native.damaged.delete(inlayOid)
        world.native.bad.delete(inlayOid)
        expect(didOf(await world.sync(useAnswer(asked, t))).action).toBe('pulled')
        expect(world.native.record?.base?.snapId).toBe(t)
    })
})

describe('S5-ANSWER (d): a rollback asked on an unchanged PC acts after an edit (guard; mutant MS57)', () => {
    test('one edit between the ask and Mine', async () => {
        const { world, asked } = await asking('rollback')
        expect(asked.dirty).toBe(false)
        await editPreset(world.a.backend, 'typed meanwhile')
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })
})

describe('S5-ANSWER (e): an ask over a kept choice that warns of a restore (guard)', () => {
    async function restored(): Promise<{ world: RunWorld, t: string, asked: SyncAsk }> {
        const { world, t } = await keptChoiceScene()
        await restore(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('diverged')
        expect(asked.warnings.restored).toBe('yes')
        return { world, t, asked }
    }

    test('Mine acts', async () => {
        const { world, asked } = await restored()
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(tipsInFolder(world)).toHaveLength(1)
        expect(world.native.record?.pending).toBeNull()
    })

    test('Use acts', async () => {
        const { world, t, asked } = await restored()
        expect(didOf(await world.sync(useAnswer(asked, t))).action).toBe('pulled')
        expect(world.native.record?.base?.snapId).toBe(t)
        expect(world.native.record?.pending).toBeNull()
    })
})

describe('S5-ANSWER (h) and (i): Mine acts on each ask of the sweep (guard)', () => {
    test.each(['publish over an empty folder', 'publish with a change over the base', 'publish over a plain push still pending',
        'own-unreadable', 'rolled-back', 'competing'])('%s', async name => {
        const { world, asked } = await asking(name)
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(tipsInFolder(world)).toHaveLength(1)
        expect(world.native.record?.pending).toBeNull()
        clearLandedPageForTests()
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })
})

describe('S5-ANSWER (i): Use acts on the rolled-back and competing asks (guard)', () => {
    test.each(['rolled-back', 'competing'])('%s', async name => {
        const { world, asked } = await asking(name)
        const picked = asked.options.use[0].snapId
        expect(didOf(await world.sync(useAnswer(asked, picked))).action).toBe('pulled')
        expect(tipsInFolder(world)).toHaveLength(1)
        expect(world.native.record?.pending).toBeNull()
        clearLandedPageForTests()
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })
})

describe('S5-ANSWER: an answer is acted on once (guard)', () => {
    test('a Use whose pull breaks returns the question, although the sync is whole again by then', async () => {
        const world = await syncedWorld()
        let inlayOid = ''
        const t = forgeRoot(world, rootOf(world.b, world.snapId), forgedId('e'), { lineage: [world.snapId] }, root => {
            inlayOid = newInlay(world, root)
        })
        await editPreset(world.a.backend, 'mine')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('diverged')
        world.native.damaged.add(inlayOid)
        const real = world.native.pullDrop.bind(world.native)
        vi.spyOn(world.native, 'pullDrop').mockImplementation(async token => {
            await real(token)
            world.native.damaged.delete(inlayOid)
            world.native.bad.delete(inlayOid)
        })
        const begin = vi.spyOn(world.native, 'pullBegin')
        const again = askOfResult(await world.sync(useAnswer(asked, t)))
        expect(again.case).toBe('diverged')
        expect(again.broken?.snapId).toBe(t)
        expect(begin).toHaveBeenCalledTimes(1)
    })
})

describe('S5-ANSWER: an answered pull records its decision (guard)', () => {
    test('Use on diverged: the begin carries the theirs choice over that sync', async () => {
        const { world, t } = await divergedScene()
        const asked = askOfResult(await world.sync())
        const begin = vi.spyOn(world.native, 'pullBegin')
        expect(didOf(await world.sync(useAnswer(asked, t))).action).toBe('pulled')
        expect(begin.mock.calls[0][1].choice).toEqual({
            kind: 'theirs', kept: t, snapId: null, supersedes: [], tipsAtChoice: [t], noted: [],
        })
    })
})

describe('S5-MAP: when the tables ask nothing after a broken pull, the run stops moved (guard)', () => {
    test('the broken sync leaves the folder while its pull is dropped', async () => {
        const world = await syncedWorld()
        const like = rootOf(world.b, world.snapId)
        let inlayOid = ''
        const t = forgeRoot(world, like, forgedId('e'), { lineage: [world.snapId] }, root => { inlayOid = newInlay(world, root) })
        world.native.damaged.add(inlayOid)
        const real = world.native.pullDrop.bind(world.native)
        vi.spyOn(world.native, 'pullDrop').mockImplementation(async token => {
            await real(token)
            world.native.roots.delete(t)
        })
        const result = await world.sync()
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'moved' } })
    })
})

describe('S5-MAP: Use on join or competing pulls the chosen sync (guard)', () => {
    test.each(['join', 'competing'])('%s: the pull begins and the base ends on a sync of the folder', async name => {
        const { world, asked } = await asking(name)
        const begin = vi.spyOn(world.native, 'pullBegin')
        const picked = asked.tips[0].snapId
        const result = await world.sync(useAnswer(asked, picked))
        expect(didOf(result).action).toBe('pulled')
        expect(begin).toHaveBeenCalledTimes(1)
        expect(begin.mock.calls[0][1]).toMatchObject({ snapId: picked })
    })
})

// ---------------------------------------------------------------- S5-STALE

/** The answer finds changed facts: the new question comes back and nothing is written. */
async function expectAsksAgain(world: RunWorld, asked: SyncAsk, answer: Parameters<RunWorld['sync']>[0]): Promise<SyncAsk> {
    const before = folderSnapshot(world)
    const again = askOfResult(await world.sync(answer))
    expect(folderSnapshot(world)).toEqual(before)
    expect(again.fingerprint).not.toEqual(asked.fingerprint)
    return again
}

describe('S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22)', () => {
    test.each(NAMES)('%s: a new tip', async name => {
        const { world, like, asked } = await asking(name)
        forgeRoot(world, like, forgedId('j'))
        const again = await expectAsksAgain(world, asked, mineAnswer(asked))
        expect(again.tips.map(tip => tip.snapId)).toContain(forgedId('j'))
    })

    test.each(NAMES)('%s: a restore', async name => {
        const { world, asked } = await asking(name)
        await restore(world, 'restored again')
        const again = await expectAsksAgain(world, asked, mineAnswer(asked))
        expect(again.fingerprint.key).not.toBe(asked.fingerprint.key)
    })

    test.each(['join', 'diverged'])('%s: another device publishes', async name => {
        const { world, asked } = await asking(name)
        const newer = await world.advanceB('two')
        const again = await expectAsksAgain(world, asked, mineAnswer(asked))
        expect(again.tips.map(tip => tip.snapId)).toContain(newer)
    })

    test.each(NAMES.filter(name => name !== 'broken-sync'))('%s: Mine takes a later edit', async name => {
        const { world, asked } = await asking(name)
        await editPreset(world.a.backend, 'typed meanwhile')
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
    })

    test('broken-sync: an edit turns it into diverged', async () => {
        const { world, asked } = await asking('broken-sync')
        await editPreset(world.a.backend, 'typed meanwhile')
        const again = await expectAsksAgain(world, asked, mineAnswer(asked))
        expect(again.case).toBe('diverged')
    })

    test.each(['join', 'diverged', 'superseded', 'unlinked'])('%s: Use refuses a later edit', async name => {
        const { world, asked } = await asking(name)
        await editPreset(world.a.backend, 'typed meanwhile')
        const again = await expectAsksAgain(world, asked, useAnswer(asked, asked.tips[0].snapId))
        expect(again.case).toBe(asked.case)
        expect(again.fingerprint.key).toBe(asked.fingerprint.key)
    })
})

describe('S5-STALE: a broken tip that became whole is pulled by the run that got Mine (guard; mutant MS23)', () => {
    test('the answer is void', async () => {
        const world = await syncedWorld()
        const t = await world.advanceB('one')
        const oid = rootOf(world.b, t).manifest.oid
        const held = world.native.objects.get(oid)
        if (held === undefined) {
            throw new Error('The manifest is not in the folder.')
        }
        world.native.objects.delete(oid)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('broken-sync')
        world.native.objects.set(oid, held)
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pulled')
        expect(world.native.record?.base?.snapId).toBe(t)
        expect(world.native.roots.has(mineId(1))).toBe(false)
    })
})
