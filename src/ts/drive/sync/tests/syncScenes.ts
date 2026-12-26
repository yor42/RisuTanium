/**
 * The situations a Sync asks about, shared by the tests of the answers (`syncRunAnswers.test.ts` and the page's
 * `answers.test.ts`). Each is built with the real modules over the recording fake and is only synthetic data. A test file that
 * imports this one mocks the page modules itself, as the two above do.
 */
import { IRIS_STORE } from '../../rtb/sideStoreConfig'
import type { RootBody } from '../snapshotRoot'
import { clearLandedPageForTests } from '../pullCommit'
import type { SyncAsk, SyncCase } from '../syncAsk'
import {
    askOfResult, cutSync, CUT_AT, didOf, editPreset, editShards, forgeRoot, killedSync, LITERAL_BYTES, LITERAL_KEY,
    manifestBodyOf, mineAnswer, restoreManifest, rootOf, runWorld, shardEntriesOf, snapIdOf, stopOfResult, syncedWorld,
    targetWorld, useAnswer,
    type PullWorldSpec, type RunWorld, type SideFakes, type TargetWorld,
} from './syncNativeFake'

/** The id of the `n`th root this PC publishes. */
export const mineId = (n: number): string => snapIdOf(100 + n)

export const forgedId = (letter: string): string => letter.repeat(25) + 's'

// ---------------------------------------------------------------- the situations that ask

export interface Scene {
    readonly world: RunWorld
    /** A root body of B's first push, for planting further roots. */
    readonly like: RootBody
}

export async function scene(spec: PullWorldSpec = {}, synced = true): Promise<Scene> {
    const world = synced ? await syncedWorld(spec) : await runWorld(spec)
    return { world, like: rootOf(world.b, world.snapId) }
}

export const restore = (world: RunWorld, note = 'restored'): Promise<void> => editPreset(world.a.backend, note, 'restore')

export async function divergedScene(): Promise<Scene & { t: string }> {
    const held = await scene()
    const t = await held.world.advanceB('one')
    await editPreset(held.world.a.backend, 'mine')
    return { ...held, t }
}

/** A Mine answer to `diverged` killed before its root: the record keeps the choice. */
export async function keptChoiceScene(): Promise<Scene & { t: string }> {
    const held = await divergedScene()
    const asked = askOfResult(await held.world.sync())
    await killedSync(held.world, 'before:pushPublishRoot', mineAnswer(asked))
    return held
}

export const SCENES: Readonly<Record<string, { readonly case: SyncCase, readonly make: () => Promise<Scene> }>> = {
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

// ---------------------------------------------------------------- whose sync is whose

/** This PC is `Desktop`, B is `Laptop`; a third PC, `Office`, is a planted root. */
const LABELS = { a: 'Desktop', b: 'Laptop' } as const

/** The character that only the sync this PC last had holds. */
export const KEPT_CHARACTER = 'cha-kept'

/** The note of the first task preset that this PC edited after its last sync. */
export const LATER_NOTE = 'later'

async function addKeptCharacter(backend: RunWorld['a']['backend']): Promise<void> {
    await editShards(backend, entries => [...entries, { ...structuredClone(entries[0]), chaId: KEPT_CHARACTER, name: KEPT_CHARACTER }])
}

export async function hasKeptCharacter(world: RunWorld): Promise<boolean> {
    return (await shardEntriesOf(world.a.backend)).some(entry => entry.chaId === KEPT_CHARACTER)
}

const plantOffice = (held: Scene, supersedes: string[] = []): string => forgeRoot(
    held.world, held.like, forgedId('o'), { supersedes }, root => { root.device = { ...root.device, label: 'Office' } },
)

const laterEdit = (world: RunWorld): Promise<void> => editPreset(world.a.backend, LATER_NOTE)

/** This PC has pulled a sync of Laptop that holds `KEPT_CHARACTER`, so that sync is its base. */
async function pulledBase(): Promise<Scene & { base: string }> {
    const held = await scene({ labels: LABELS })
    const base = await held.world.pushOnB(async b => { await addKeptCharacter(b.backend) })
    didOf(await held.world.sync())
    clearLandedPageForTests()
    return { ...held, base }
}

/** This PC has added `KEPT_CHARACTER` and published it, so its own sync is its base. */
async function madeHereBase(): Promise<Scene & { base: string }> {
    const held = await scene({ labels: LABELS })
    await addKeptCharacter(held.world.a.backend)
    didOf(await held.world.sync())
    return { ...held, base: mineId(1) }
}

export interface LossScene extends Scene {
    /** The sync this PC last had. */
    readonly base: string
}

/** The base is a current sync beside one of Office that shares no link with it, and this PC has edited since. */
export async function baseAsTip(origin: 'pulled' | 'made here'): Promise<LossScene> {
    const held = await (origin === 'pulled' ? pulledBase() : madeHereBase())
    plantOffice(held)
    await laterEdit(held.world)
    return held
}

/** Another sync replaced the base, and this PC has edited since. */
export async function baseReplaced(): Promise<LossScene> {
    const held = await pulledBase()
    plantOffice(held, [held.base])
    await laterEdit(held.world)
    return held
}

/** A sync on top of the base, and this PC has edited since. */
export async function baseDiverged(): Promise<LossScene> {
    const held = await pulledBase()
    await held.world.advanceB('one')
    await laterEdit(held.world)
    return held
}

/** A sync on top of the base that no longer holds `KEPT_CHARACTER`, and this PC has edited since. */
export async function baseDivergedRemoved(): Promise<LossScene> {
    const held = await pulledBase()
    await held.world.pushOnB(async b => {
        await editShards(b.backend, entries => entries.filter(entry => entry.chaId !== KEPT_CHARACTER))
    })
    await laterEdit(held.world)
    return held
}

/** As `baseDivergedRemoved`, with a third PC: Office removed `KEPT_CHARACTER`, and Laptop has synced on top of that since. */
export async function baseDivergedThirdRemoved(): Promise<LossScene> {
    const held = await pulledBase()
    const removal = await held.world.pushOnB(async b => {
        await editShards(b.backend, entries => entries.filter(entry => entry.chaId !== KEPT_CHARACTER))
    })
    await held.world.advanceB('one')
    const theirs = rootOf(held.world.b, removal)
    forgeRoot(held.world, theirs, removal, { lineage: theirs.lineage, supersedes: theirs.supersedes }, root => {
        root.device = { ...root.device, label: 'Office' }
    })
    await laterEdit(held.world)
    return held
}

/** The base is gone from the folder, the sync of Office shares no link with it, and this PC has edited since. */
export async function baseUnlinked(): Promise<LossScene> {
    const held = await pulledBase()
    held.world.native.roots.delete(held.base)
    held.world.native.roots.delete(held.world.snapId)
    plantOffice(held)
    await laterEdit(held.world)
    return held
}

/** The folder is back to the two syncs the base had replaced: the Laptop one with the character, and Office's without it. */
export async function baseRolledBack(): Promise<LossScene> {
    const held = await pulledBase()
    forgeRoot(held.world, held.like, forgedId('o'), { lineage: [held.world.snapId] }, root => {
        root.device = { ...root.device, label: 'Office' }
    })
    didOf(await held.world.sync(mineAnswer(askOfResult(await held.world.sync()))))
    held.world.native.roots.delete(mineId(1))
    await laterEdit(held.world)
    return { ...held, base: mineId(1) }
}

// ---------------------------------------------------------------- the situations of the other cases

async function damageRoot(world: RunWorld, snapId: string): Promise<void> {
    const root = world.native.roots.get(snapId)
    world.native.roots.set(snapId, { snapId, plain: root?.plain ?? null, state: 'damaged' })
}

/** A further sync of B whose literal asset is another value, so a landed pull of it has a file to replace. */
async function literalTarget(): Promise<TargetWorld> {
    const held = await targetWorld()
    const { world } = held
    const mine = world.native.assets.get(LITERAL_KEY)
    const target = await world.pushOnB(async b => {
        world.native.assets.set(LITERAL_KEY, new TextEncoder().encode('a third value of the literal asset'))
        await editPreset(b.backend, 'literal')
    }).finally(() => {
        if (mine !== undefined) {
            world.native.assets.set(LITERAL_KEY, mine)
        }
    })
    return { ...held, target }
}

/** An unfinished pull of the target, with what makes it ask `kind`. `gone`: the interrupted sync has left the folder. */
async function unfinished(kind: 'restored-pull' | 'neutral' | 'mixed' | 'worn', gone = false): Promise<Scene & { target: string }> {
    const held = await literalTarget()
    const { world, like, target } = held
    await cutSync(world, kind === 'neutral' ? CUT_AT.committing : kind === 'mixed' || kind === 'worn' ? CUT_AT.landed : CUT_AT.pending)
    if (gone) {
        world.native.roots.delete(target)
    }
    if (kind === 'neutral') {
        await editPreset(world.a.backend, 'edited')
    } else if (kind === 'mixed') {
        world.native.assets.set(LITERAL_KEY, Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1))
    } else if (kind === 'restored-pull') {
        await restore(world)
    } else {
        world.hooks.failKey = key => key === LITERAL_KEY
        stopOfResult(await world.sync())
    }
    return { world, like, target }
}

/** A sync on top of the target, so the interrupted one is no longer current. */
async function mixedOverOlder(): Promise<Scene> {
    const held = await unfinished('mixed')
    forgeRoot(held.world, held.like, forgedId('v'), { lineage: [held.target, held.world.snapId] })
    return held
}

const IRIS = 'side.iris'
const irisOf = (sides: SideFakes) => sides.forage(IRIS_STORE)

/** This PC's pull of a sync that changes a side store fails at its second record, so the store is half written. */
async function halfWritten(): Promise<Scene & { fail(key: string | null): void, whole: string }> {
    const held = await scene({ targetInlay: null })
    const { world } = held
    const target = await world.pushOnB(async b => {
        irisOf(b.sides).data.set('a', { v: 'the first record' })
        irisOf(b.sides).data.set('b', { v: 'the second record' })
        await editPreset(b.backend, 'one')
    })
    const whole = rootOf(world.b, target).side[IRIS]
    const iris = irisOf(world.a.sides)
    const write = iris.setItem.bind(iris)
    let failing: string | null = 'b'
    iris.setItem = async (key: string, value: unknown) => {
        if (key === failing) {
            throw new Error('the store cannot write')
        }
        await write(key, value)
    }
    stopOfResult(await world.sync())
    clearLandedPageForTests()
    return { ...held, whole, fail: key => { failing = key } }
}

/** "Keep mine" over the half-written pull, then a write by a plugin: the store has changed since. */
async function storeChanged(gone = false): Promise<Scene & { mine: string }> {
    const held = await halfWritten()
    const { world, whole } = held
    stopOfResult(await world.sync())
    didOf(await world.sync(mineAnswer(askOfResult(await world.sync()))))
    const mine = world.native.record?.base?.snapId ?? ''
    if (gone) {
        world.native.objects.delete(whole)
        for (const dir of world.native.stageDirs.values()) {
            dir.delete(whole)
        }
    }
    held.fail(null)
    irisOf(world.a.sides).data.set('plugin', { v: 'written by a plugin' })
    return { ...held, mine }
}

async function divergedWithStore(): Promise<Scene> {
    const held = await storeChanged()
    forgeRoot(held.world, rootOf(held.world.b, held.mine), forgedId('u'), { lineage: [held.mine] })
    return held
}

/** A PC with no character of its own joins: the second question follows the first one's "Keep mine". */
async function emptyJoin(): Promise<Scene & { asked: SyncAsk }> {
    const held = await scene({}, false)
    await editShards(held.world.a.backend, () => [])
    const first = askOfResult(await held.world.sync())
    const asked = askOfResult(await held.world.sync(mineAnswer(first)))
    return { ...held, asked }
}

/**
 * An interrupted first pull leaves a store half written; a plugin writes it, and the PC is then emptied. "Keep mine" with the
 * store decided leads to the second confirmation.
 */
export async function emptyJoinWithStore(): Promise<Scene & { asked: SyncAsk, first: SyncAsk }> {
    const held = await scene({
        targetInlay: null,
        targetSides: sides => {
            irisOf(sides).data.set('a', { v: 'the first record' })
            irisOf(sides).data.set('b', { v: 'the second record' })
        },
    }, false)
    const { world } = held
    const iris = irisOf(world.a.sides)
    const write = iris.setItem.bind(iris)
    let failing = true
    iris.setItem = async (key: string, value: unknown) => {
        if (failing && key === 'b') {
            throw new Error('the store cannot write')
        }
        await write(key, value)
    }
    const joined = askOfResult(await world.sync())
    stopOfResult(await world.sync(useAnswer(joined, world.snapId)))
    clearLandedPageForTests()
    failing = false
    iris.data.set('plugin', { v: 'written by a plugin' })
    await editShards(world.a.backend, () => [], 'restore')
    const first = askOfResult(await world.sync())
    const stores = Object.fromEntries(first.stores.map(store => [store.id, 'mine' as const]))
    const asked = askOfResult(await world.sync({ act: 'mine', stores, fingerprint: first.fingerprint }))
    return { ...held, asked, first }
}

/** The scenes beyond those of `SCENES`. `asked` is set where the question under test is not the first one of the world. */
export const MORE_SCENES: Readonly<Record<string, {
    readonly case: SyncCase, readonly make: () => Promise<Scene & { asked?: SyncAsk }>
}>> = {
    'join whose only sync is damaged': {
        case: 'join',
        make: async () => {
            const held = await scene({}, false)
            await damageRoot(held.world, held.world.snapId)
            return held
        },
    },
    'competing with the base as a tip, pulled': { case: 'competing', make: () => baseAsTip('pulled') },
    'competing with the base as a tip, made here': { case: 'competing', make: () => baseAsTip('made here') },
    'the base replaced': { case: 'superseded', make: baseReplaced },
    'competing with a single tip': {
        case: 'competing',
        make: async () => {
            const held = await scene()
            await damageRoot(held.world, held.world.snapId)
            plantOffice(held)
            return held
        },
    },
    'diverged beside a half-written store': { case: 'diverged', make: divergedWithStore },
    'restored-pull that can finish': { case: 'restored-pull', make: () => unfinished('restored-pull') },
    'restored-pull whose sync is gone': { case: 'restored-pull', make: () => unfinished('restored-pull', true) },
    'neutral that can finish': { case: 'neutral', make: () => unfinished('neutral') },
    'neutral whose sync is gone': { case: 'neutral', make: () => unfinished('neutral', true) },
    'mixed': { case: 'mixed', make: () => unfinished('mixed') },
    'mixed over a sync that is no longer current': { case: 'mixed', make: mixedOverOlder },
    'worn': { case: 'worn', make: () => unfinished('worn') },
    'empty-publish': { case: 'empty-publish', make: emptyJoin },
    'empty-publish beside a half-written store': { case: 'empty-publish', make: emptyJoinWithStore },
    'held-store': { case: 'held-store', make: () => storeChanged() },
    'held-store whose whole copy is gone': { case: 'held-store', make: () => storeChanged(true) },
}
