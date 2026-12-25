// @vitest-environment node
/**
 * The second question of a Publish from a PC with nothing in it (#410 S5, S5-EMPTY; MC-16036): `syncRun` over the real
 * modules and the recording fake, with real store2 trees and real roots. Synthetic data only. "Guard" has no pre-fix base.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ShardEntry } from 'src/ts/storage/store2/format'
import { decodeFrame } from 'src/ts/storage/store2/format'
import { encodeFrame } from 'src/ts/storage/store2/format/frame'
import { clearLandedPageForTests } from '../pullCommit'
import type { RootBody } from '../snapshotRoot'
import type { SyncAnswer, SyncAsk } from '../syncAsk'
import { holdsNothing } from '../syncDiff'
import { id32ToText } from '../objectIds'
import {
    askOfResult, cutSync, didOf, editShards, folderSnapshot, forgeRoot, killedSync, mineAnswer, rootOf, runWorld,
    shardEntriesOf, snapIdOf, syncedWorld, useAnswer, type RunWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const mineId = (n: number): string => snapIdOf(100 + n)

const confirm = (ask: SyncAsk): SyncAnswer => ({ act: 'mine', confirmedEmpty: true, fingerprint: ask.fingerprint })

/** What the first sync of the folder holds, counted from B's own store. */
async function heldByB(world: RunWorld): Promise<{ characters: number, chats: number }> {
    const entries = await shardEntriesOf(world.b.backend)
    return { characters: entries.length, chats: entries.reduce((sum, entry) => sum + entry.chats.length, 0) }
}

async function emptyJoin(): Promise<RunWorld> {
    const world = await runWorld()
    await editShards(world.a.backend, () => [])
    return world
}

describe('S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41)', () => {
    test('join: the second question carries the counts and the first question\'s fingerprint, and nothing is written', async () => {
        const world = await emptyJoin()
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('join')
        const held = await heldByB(world)
        expect(held.characters).toBeGreaterThan(0)
        expect(held.chats).toBeGreaterThan(0)
        const before = folderSnapshot(world)
        const second = askOfResult(await world.sync(mineAnswer(asked)))
        expect(second.case).toBe('empty-publish')
        expect(second.counts).toEqual([{ snapId: world.snapId, ...held }])
        expect(second.fingerprint).toEqual(asked.fingerprint)
        expect(second.tips.map(tip => tip.snapId)).toEqual([world.snapId])
        expect(folderSnapshot(world)).toEqual(before)
        expect(didOf(await world.sync(confirm(second))).action).toBe('pushed')
        expect(world.native.record?.base?.snapId).toBe(mineId(1))
    })

    test('an answer without the confirmation is asked again', async () => {
        const world = await emptyJoin()
        const second = askOfResult(await world.sync(mineAnswer(askOfResult(await world.sync()))))
        expect(askOfResult(await world.sync(mineAnswer(second))).case).toBe('empty-publish')
    })

    test('a sync that arrives after the counts were shown is asked about again', async () => {
        const world = await emptyJoin()
        const second = askOfResult(await world.sync(mineAnswer(askOfResult(await world.sync()))))
        const other = forgeRoot(world, rootOf(world.b, world.snapId), 'u'.repeat(25) + 's')
        const next = askOfResult(await world.sync(confirm(second)))
        expect(next.case).toBe('join')
        expect(next.tips.map(tip => tip.snapId).sort()).toEqual([world.snapId, other].sort())
        expect(world.native.record?.base ?? null).toBeNull()
    })

    test('a damaged record asks in the same two steps', async () => {
        const world = await emptyJoin()
        world.native.recordDamaged = true
        const asked = askOfResult(await world.sync())
        expect(asked.warnings.recordDamaged).toBe(true)
        const second = askOfResult(await world.sync(mineAnswer(asked)))
        expect(second.case).toBe('empty-publish')
        expect(didOf(await world.sync(confirm(second))).action).toBe('pushed')
    })

    test('one character without chats is not empty: no second question', async () => {
        const world = await runWorld()
        await editShards(world.a.backend, entries => [{ ...entries[0], chats: [] }])
        const asked = askOfResult(await world.sync())
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
    })

    test('a folder whose syncs are all damaged is still not an empty folder: the second question has no counts to give', async () => {
        const world = await emptyJoin()
        for (const root of world.native.roots.values()) {
            root.state = 'damaged'
        }
        const asked = askOfResult(await world.sync())
        expect(asked.tips).toEqual([])
        const second = askOfResult(await world.sync(mineAnswer(asked)))
        expect(second.case).toBe('empty-publish')
        expect(second.counts).toEqual([])
    })

    test('a PC whose tree throws while it is read is taken for empty', async () => {
        const manifestOid = new Uint8Array(32).fill(7)
        const run = { deps: { backend: { readUnits: async () => { throw new Error('the store is gone') } } } }
        const build = { portable: { manifestOid, sources: new Map([[id32ToText(manifestOid), { kind: 'leaf', tail: 'ab/cd' }]]) } }
        await expect(holdsNothing(run as never, build as never)).resolves.toBe(true)
    })

    test('a confirmation on a PC that is not empty is ignored', async () => {
        const world = await runWorld()
        const asked = askOfResult(await world.sync())
        expect(didOf(await world.sync(confirm(asked))).action).toBe('pushed')
    })

    test('an empty folder has nothing to count: the Publish question is not asked a second time', async () => {
        const world = await emptyJoin()
        const second = askOfResult(await world.sync(mineAnswer(askOfResult(await world.sync()))))
        await killedSync(world, 'before:pushPublishRoot', confirm(second))
        await editShards(world.a.backend, () => [], 'restore')
        world.native.roots.clear()
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('publish')
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
    })

    test('an empty backup restored during an interrupted join, then restored-pull and Keep mine, asks the second time', async () => {
        const world = await runWorld()
        await cutSync(world, 'before:pullCommitting', useAnswer(askOfResult(await world.sync()), world.snapId))
        await editShards(world.a.backend, () => [], 'restore')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('restored-pull')
        expect(Object.keys(asked.diff ?? {})).toEqual([world.snapId])
        const second = askOfResult(await world.sync(mineAnswer(asked)))
        expect(second.case).toBe('empty-publish')
        expect(second.counts).toEqual([{ snapId: world.snapId, ...await heldByB(world) }])
        expect(second.fingerprint).toEqual(asked.fingerprint)
        expect(second.target).toEqual(asked.target)
        expect(second.own).toBe(asked.own)
        expect(second.stores).toEqual(asked.stores)
        expect(didOf(await world.sync(confirm(second))).action).toBe('pushed')
        expect(world.native.record?.pending ?? null).toBeNull()
    })

    test('the same over neutral: a PC emptied after its commit is asked twice', async () => {
        const world = await runWorld()
        await cutSync(world, 'before:pullLanded', useAnswer(askOfResult(await world.sync()), world.snapId))
        await editShards(world.a.backend, () => [])
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('neutral')
        const second = askOfResult(await world.sync(mineAnswer(asked)))
        expect(second.case).toBe('empty-publish')
        expect(second.fingerprint).toEqual(asked.fingerprint)
        expect(second.target).toEqual(asked.target)
        expect(Object.keys(asked.diff ?? {})).toEqual([world.snapId])
        expect(didOf(await world.sync(confirm(second))).action).toBe('pushed')
    })
})

/** The Playground character as the store holds it, made from a real entry: its chats come with it. */
const playground = (like: ShardEntry): ShardEntry => ({ ...structuredClone(like), chaId: '§playground', name: 'playground' })

describe('S5-EMPTY: the hidden system characters are no characters of the user (guard)', () => {
    test('join: a PC whose only entry is the Playground character is asked twice, and the list still names it', async () => {
        const world = await runWorld()
        await editShards(world.a.backend, entries => [playground(entries[0])])
        const asked = askOfResult(await world.sync())
        const diff = asked.diff?.[world.snapId]
        expect(diff !== undefined && diff.unlisted === false ? diff.characters.map(c => c.chaId) : diff).toContain('§playground')
        const before = folderSnapshot(world)
        await expect(world.sync(mineAnswer(asked))).resolves.toMatchObject({ kind: 'ask', ask: { case: 'empty-publish' } })
        expect(folderSnapshot(world)).toEqual(before)
    })

    test('a recovery question: a PC left with the Playground character alone is asked twice', async () => {
        const world = await runWorld()
        await cutSync(world, 'before:pullCommitting', useAnswer(askOfResult(await world.sync()), world.snapId))
        await editShards(world.a.backend, entries => [playground(entries[0])], 'restore')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('restored-pull')
        await expect(world.sync(mineAnswer(asked))).resolves.toMatchObject({ kind: 'ask', ask: { case: 'empty-publish' } })
    })

    test('the counts leave the Playground character and its chats out', async () => {
        const world = await runWorld()
        const t = await world.pushOnB(async b => {
            await editShards(b.backend, entries => [...entries, playground(entries[0])])
        })
        const held = (await shardEntriesOf(world.b.backend)).filter(entry => entry.chaId !== '§playground')
        await editShards(world.a.backend, () => [])
        const second = askOfResult(await world.sync(mineAnswer(askOfResult(await world.sync()))))
        expect(second.counts).toEqual([{
            snapId: t, characters: held.length, chats: held.reduce((sum, entry) => sum + entry.chats.length, 0),
        }])
    })
})

const manifestShard = (world: RunWorld, root: RootBody): string => {
    const read = decodeFrame(world.native.objects.get(root.manifest.oid)!.plain)
    if (read.status !== 'ok') {
        throw new Error('The manifest does not decode.')
    }
    return (JSON.parse(new TextDecoder().decode(read.payload)) as { shards: [string][] }).shards[0][0]
}

describe('S5-EMPTY: the counts are of the current tips (guard)', () => {
    test('two tips are counted, each with its chats, and a sync one of them replaced is not', async () => {
        const world = await runWorld()
        const two = await world.pushOnB(async b => {
            await editShards(b.backend, (entries, addCore) => [
                { ...entries[0], chats: [...entries[0].chats, { ...entries[0].chats[0], cid: 'second', core: addCore('second') }] },
                ...entries.slice(1),
            ])
        })
        const beside = forgeRoot(world, rootOf(world.b, world.snapId), 'u'.repeat(25) + 's')
        await editShards(world.a.backend, () => [])
        const second = askOfResult(await world.sync(mineAnswer(askOfResult(await world.sync()))))
        expect(second.case).toBe('empty-publish')
        const held = await heldByB(world)
        const counts = Object.fromEntries(second.counts!.map(count => [count.snapId, [count.characters, count.chats]]))
        expect(counts).toEqual({
            [two]: [held.characters, held.chats],
            [beside]: [held.characters, held.chats - 1],
        })
        expect(held.chats).toBeGreaterThan(held.characters)
    })

    test('a sync whose tree cannot be read is counted as unknown, and the question is asked', async () => {
        const world = await emptyJoin()
        world.native.objects.delete(manifestShard(world, rootOf(world.b, world.snapId)))
        const asked = askOfResult(await world.sync())
        await expect(world.sync(mineAnswer(asked))).resolves.toMatchObject({
            kind: 'ask', ask: { case: 'empty-publish', counts: [{ snapId: world.snapId, characters: null, chats: null }] },
        })
    })

    test('a sync whose manifest is not JSON is counted as unknown, and the question is asked', async () => {
        const world = await emptyJoin()
        const oid = rootOf(world.b, world.snapId).manifest.oid
        const held = world.native.objects.get(oid)!
        const frame = decodeFrame(held.plain)
        if (frame.status !== 'ok') {
            throw new Error('The manifest does not decode.')
        }
        world.native.objects.set(oid, { ...held, plain: encodeFrame(frame.type, new TextEncoder().encode('{ not json')) })
        const asked = askOfResult(await world.sync())
        await expect(world.sync(mineAnswer(asked))).resolves.toMatchObject({
            kind: 'ask', ask: { case: 'empty-publish', counts: [{ snapId: world.snapId, characters: null, chats: null }] },
        })
    })

    test('a PC with a base is not asked a second time, though it holds no character', async () => {
        const world = await syncedWorld()
        await world.advanceB('one')
        await editShards(world.a.backend, () => [])
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('diverged')
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
    })
})
