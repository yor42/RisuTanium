// @vitest-environment node
/**
 * `syncRun` on a PC that only opened characters: it pushes nothing, asks nothing, and a sync above its base is pulled over it.
 * Real store2 profiles, real commits and real roots over the recording fake. Synthetic data only. "Guard" marks a row that
 * holds with and without the judge.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { encodeFrame, encodeUnit, decodeFrame, keyOfTail, UNIT_TYPE, type ShardEntry } from 'src/ts/storage/store2/format'
import { shardOfU } from 'src/ts/storage/store2/codec/shard'
import { crc32 } from 'src/ts/storage/blockFrame'
import { IRIS_STORE } from '../../rtb/sideStoreConfig'
import { clearLandedPageForTests } from '../pullCommit'
import { readFolder } from '../syncDiff'
import type { PullDeps } from '../syncPull'
import {
    askOfResult, cutSync, CUT_AT, didOf, editEntries, editPreset, forgeRoot, LITERAL_BYTES, LITERAL_KEY, rootOf, shardEntriesOf,
    stopOfResult, syncedWorld, targetWorld, useAnswer, type RunWorld,
} from './syncNativeFake'
import { MORE_SCENES } from './syncScenes'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))
// Outside syncDiff.ts only the judge imports `readFolder`, so its calls count the judge's folder reads.
vi.mock('../syncDiff', async importOriginal => {
    const actual = await importOriginal<typeof import('../syncDiff')>()
    return { ...actual, readFolder: vi.fn(actual.readFolder) }
})

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
    vi.mocked(readFolder).mockClear()
})

const forged = (letter: string): string => letter.repeat(25) + 's'
const HERE = 1_800_000_000_000
const THERE = 1_900_000_000_000

/** What opening a character writes: when it was last used and which chat is open. */
async function open(backend: RunWorld['a']['backend'], at = HERE, how: 'save' | 'restore' = 'save'): Promise<void> {
    await editEntries(backend, entries => {
        entries[0].lastInteraction = at
        entries[0].chatPage = at === THERE ? 2 : 1
    }, how)
}

const rename = async (backend: RunWorld['a']['backend'], name: string): Promise<void> => {
    await editEntries(backend, entries => { entries[0].name = name })
}

const viewOf = async (backend: RunWorld['a']['backend']): Promise<[string, number | undefined, number][]> =>
    (await shardEntriesOf(backend)).map(entry => [entry.chaId, entry.lastInteraction, entry.chatPage])

const rootIds = (world: RunWorld): string[] => [...world.native.roots.keys()]

describe('A1: opened, and this PC\'s own sync is the newest', () => {
    test('unchanged, nothing published and nothing reported gone', async () => {
        const world = await syncedWorld()
        await open(world.a.backend)
        const before = rootIds(world)

        const did = didOf(await world.sync())

        expect(did.action).toBe('unchanged')
        expect(did.repair?.gone ?? 0).toBe(0)
        expect(rootIds(world)).toEqual(before)
        expect(readFolder).toHaveBeenCalled()
    })
})

describe('A2: opened here, another PC uploaded a real edit', () => {
    test.each(['above', 'superseded', 'unlinked'] as const)('a tip %s the base is pulled without a question', async kind => {
        const world = await syncedWorld()
        const target = await world.advanceB('one')
        let tip = target
        if (kind !== 'above') {
            tip = forgeRoot(world, rootOf(world.b, target), forged('v'), {
                lineage: [], supersedes: kind === 'superseded' ? [world.snapId] : [],
            })
            world.native.roots.delete(target)
            if (kind === 'unlinked') {
                world.native.roots.delete(world.snapId)
            }
        }
        await open(world.a.backend)

        const did = didOf(await world.sync())

        expect(did.action).toBe('pulled')
        expect(did.notice?.kind ?? null).toBe(kind === 'above' ? null : kind)
        expect(world.native.record?.base?.snapId).toBe(tip)
        expect(await viewOf(world.a.backend)).toEqual(await viewOf(world.b.backend))
    })
})

describe('A5: two PCs that differ only in what they opened', () => {
    test('no question, and the other PC\'s values arrive', async () => {
        const world = await syncedWorld()
        await world.pushOnB(async b => { await open(b.backend, THERE) })
        await open(world.a.backend)

        expect(didOf(await world.sync()).action).toBe('pulled')

        const theirs = await viewOf(world.b.backend)
        expect(theirs[0]).toEqual([theirs[0][0], THERE, 2])
        expect(await viewOf(world.a.backend)).toEqual(theirs)
    })
})

describe('a restore whose data differs only by openings warns about nothing', () => {
    test.each(['with the table', 'with the table file lost'] as const)('%s: unchanged', async how => {
        const world = await syncedWorld()
        await open(world.a.backend, HERE, 'restore')
        if (how === 'with the table file lost') {
            world.native.tables.clear()
        }

        expect(didOf(await world.sync()).action).toBe('unchanged')
    })
})

describe('A3, A4: opened and edited', () => {
    test('another PC uploaded: asks diverged, with this PC changed (guard)', async () => {
        const world = await syncedWorld()
        await world.advanceB('one')
        await open(world.a.backend)
        await rename(world.a.backend, 'renamed')

        const asked = askOfResult(await world.sync())

        expect(asked.case).toBe('diverged')
        expect(asked.dirty).toBe(true)
    })

    test('own sync newest: pushed (guard)', async () => {
        const world = await syncedWorld()
        await open(world.a.backend)
        await rename(world.a.backend, 'renamed')

        expect(didOf(await world.sync()).action).toBe('pushed')
    })
})

describe('A7 of the pull: a pull cut at pending, then an opening', () => {
    test('the pull is dropped and the sync pulled again without a question', async () => {
        const { world, target } = await targetWorld()
        await cutSync(world, CUT_AT.pending)
        await open(world.a.backend)

        const did = didOf(await world.sync())

        expect(did.action).toBe('pulled')
        expect(world.native.record?.base?.snapId).toBe(target)
    })
})

describe('the asks of an opened PC do not call it changed', () => {
    test('competing', async () => {
        const { world, like } = await targetWorld()
        forgeRoot(world, like, forged('v'), { lineage: [world.snapId] })
        await open(world.a.backend)

        const asked = askOfResult(await world.sync())

        expect(asked.case).toBe('competing')
        expect(asked.dirty).toBe(false)
    })

    test('restored-pull', async () => {
        const { world } = await targetWorld()
        await cutSync(world, CUT_AT.pending)
        await open(world.a.backend, HERE, 'restore')

        const asked = askOfResult(await world.sync())

        expect(asked.case).toBe('restored-pull')
        expect(asked.dirty).toBe(false)
    })
})

describe('a plain push left pending, then an opening', () => {
    /** A push of a real edit that stops before its root arrives, and the edit undone. */
    async function pushPending(world: RunWorld): Promise<void> {
        const name = (await shardEntriesOf(world.a.backend))[0].name
        await rename(world.a.backend, 'renamed')
        await cutSync(world, 'before:pushPublishRoot')
        expect(world.native.record?.pending).toMatchObject({ kind: 'push', choice: null })
        await rename(world.a.backend, name)
        await open(world.a.backend)
    }

    test('a tip above: pulled', async () => {
        const world = await syncedWorld()
        await pushPending(world)
        const target = await world.advanceB('one')

        expect(didOf(await world.sync()).action).toBe('pulled')
        expect(world.native.record?.base?.snapId).toBe(target)
    })

    test('the own tip: published (guard)', async () => {
        const world = await syncedWorld()
        await pushPending(world)

        expect(didOf(await world.sync()).action).toBe('pushed')
    })
})

type Damage = 'missing' | 'damaged' | 'a newer frame' | 'a newer body' | 'no JSON' | 'no object' | 'another unit type'

/** Makes the base's manifest, or its shard of the first character, unusable in the folder. */
async function spoil(world: RunWorld, which: 'manifest' | 'shard', how: Damage): Promise<void> {
    const { native } = world
    const manifestOid = native.record?.base?.manifestOid as string
    const bodyAt = (oid: string): Record<string, unknown> => {
        const decoded = decodeFrame(native.objects.get(oid)?.plain as Uint8Array)
        if (decoded.status !== 'ok') {
            throw new Error(`The base object ${oid} does not decode.`)
        }
        return JSON.parse(new TextDecoder().decode(decoded.payload)) as Record<string, unknown>
    }
    const shards = bodyAt(manifestOid).shards as [string][]
    const [first] = await shardEntriesOf(world.a.backend)
    const oid = which === 'manifest' ? manifestOid : shards[shardOfU(first.u, shards.length)][0]
    const held = native.objects.get(oid)
    if (held === undefined) {
        throw new Error(`The folder holds no ${which}.`)
    }
    const type = which === 'manifest' ? UNIT_TYPE.manifest : UNIT_TYPE.shard
    const put = (plain: Uint8Array): void => { native.objects.set(oid, { ...held, plain }) }
    const text = new TextEncoder()
    switch (how) {
        case 'missing':
            native.objects.delete(oid)
            break
        case 'damaged':
            native.damaged.add(oid)
            break
        case 'a newer frame': {
            const plain = held.plain.slice()
            plain[4] = 2
            new DataView(plain.buffer).setUint32(12, crc32(plain.subarray(0, 12)), true)
            put(plain)
            break
        }
        case 'a newer body':
            put(encodeUnit(type, { ...bodyAt(oid), ...(which === 'manifest' ? { fmt: 2 } : { v: 2 }) } as never))
            break
        case 'no JSON':
            put(encodeFrame(type, text.encode('not json')))
            break
        case 'no object':
            put(encodeFrame(type, text.encode('[]')))
            break
        case 'another unit type':
            put(encodeFrame(UNIT_TYPE.chatCore, encodePayload(bodyAt(oid))))
            break
    }
}

const encodePayload = (body: object): Uint8Array => new TextEncoder().encode(JSON.stringify(body))

describe('A8: a base object the judge cannot use counts as a change (guard)', () => {
    const DAMAGE: readonly Damage[] = ['missing', 'damaged', 'a newer frame', 'a newer body', 'no JSON', 'no object', 'another unit type']
    const ROWS = DAMAGE.flatMap(how => (['manifest', 'shard'] as const).map(which => [which, how] as const))

    test.each(ROWS)('the base %s %s: pushed', async (which, how) => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const world = await syncedWorld()
        await open(world.a.backend)
        await spoil(world, which, how)

        expect(didOf(await world.sync()).action).toBe('pushed')
    })
})

describe('A9: an edit saved between the judgement and the pull (guard)', () => {
    test('the pull stops with saved, nothing is replaced, and the next Sync asks diverged', async () => {
        const { world } = await targetWorld()
        await open(world.a.backend)
        const before = await viewOf(world.a.backend)
        let edited = false
        const watch: PullDeps['watch'] = {
            phase: async phase => {
                if (phase === 'pull' && !edited) {
                    edited = true
                    await editPreset(world.a.backend, 'during')
                }
            },
            upload: () => {},
        }

        expect(stopOfResult(await world.sync(undefined, { watch })).code).toBe('saved')

        expect(await viewOf(world.a.backend)).toEqual(before)
        expect(askOfResult(await world.sync()).case).toBe('diverged')
    })
})

describe('an opening between an ask and its answer (guard)', () => {
    test('"Use" asks again and pulls nothing', async () => {
        const { world, like, target } = await targetWorld()
        forgeRoot(world, like, forged('v'), { lineage: [world.snapId] })
        const first = askOfResult(await world.sync())
        await open(world.a.backend)
        const before = await viewOf(world.a.backend)

        const again = askOfResult(await world.sync(useAnswer(first, target)))

        expect(again.case).toBe('competing')
        expect(world.native.record?.pending ?? null).toBeNull()
        expect(await viewOf(world.a.backend)).toEqual(before)
    })
})

describe('opened beside a changed held store (guard)', () => {
    test('asks about the store', async () => {
        const { world } = await MORE_SCENES['held-store'].make()
        await open(world.a.backend)

        const asked = askOfResult(await world.sync())

        expect(asked.case).toBe('held-store')
        expect(asked.dirty).toBe(true)
    })
})

describe('the judge reads the folder only for a difference it can judge (guard)', () => {
    test('an equal state does not read the base', async () => {
        const world = await syncedWorld()
        vi.mocked(readFolder).mockClear()

        expect(didOf(await world.sync()).action).toBe('unchanged')

        expect(readFolder).not.toHaveBeenCalled()
    })

    test.each(['an asset', 'a side store'] as const)('%s changed beside an opening: pushed, the base not read', async what => {
        const world = await syncedWorld()
        await open(world.a.backend)
        if (what === 'an asset') {
            world.native.assets.set(LITERAL_KEY, Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1))
        } else {
            world.a.sides.forage(IRIS_STORE).data.set('plugin', { v: 'written by a plugin' })
        }
        vi.mocked(readFolder).mockClear()

        expect(didOf(await world.sync()).action).toBe('pushed')

        expect(readFolder).not.toHaveBeenCalled()
    })
})

describe('E1: showing a chat clears its new-reply mark', () => {
    /** Writes the last chunk of the first character's first chat with `st`. */
    async function setTail(backend: RunWorld['a']['backend'], st: Record<string, unknown> | undefined): Promise<void> {
        const ref = (await shardEntriesOf(backend))[0].chats[0].chunks.at(-1) as ShardEntry['chats'][number]['chunks'][number]
        const key = keyOfTail(ref[0])
        const decoded = decodeFrame((await backend.readUnits([key])).get(key) as Uint8Array)
        if (decoded.status !== 'ok') {
            throw new Error('The chunk does not decode.')
        }
        const { v, msgs } = JSON.parse(new TextDecoder().decode(decoded.payload)) as { v: 1, msgs: unknown[] }
        await editEntries(backend, (entries, add) => {
            const chunks = entries[0].chats[0].chunks
            const next = add(UNIT_TYPE.chatChunk, { v, msgs, ...(st === undefined ? {} : { st }) })
            chunks[chunks.length - 1] = [next[0], next[1], next[2], ref[3]]
        })
    }

    test('a mark cleared after a Sync: unchanged', async () => {
        const world = await syncedWorld()
        await setTail(world.a.backend, { unseenReply: 'reply' })
        expect(didOf(await world.sync()).action).toBe('pushed')
        await setTail(world.a.backend, undefined)
        const before = rootIds(world)

        const did = didOf(await world.sync())

        expect(did.action).toBe('unchanged')
        expect(rootIds(world)).toEqual(before)
    })
})
