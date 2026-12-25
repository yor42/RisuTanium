// @vitest-environment node
/**
 * The list of what each sync differs in (#410 S5, S5-DIFF): `syncRun` over the real modules and the recording fake, with
 * real store2 trees and real roots. Synthetic data only. "Guard" has no pre-fix base.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ShardEntry } from 'src/ts/storage/store2/format'
import { decodeFrame, encodeUnit } from 'src/ts/storage/store2/format'
import { encodeFrame } from 'src/ts/storage/store2/format/frame'
import { bucketOids, buildBuckets } from '../buckets'
import { clearLandedPageForTests } from '../pullCommit'
import { id32ToText } from '../objectIds'
import type { RootBody } from '../snapshotRoot'
import { diffsOf } from '../syncDiff'
import type { SyncAsk, SyncDiff } from '../syncAsk'
import {
    askOfResult, didOf, editPreset, editShards, forgeRoot, rootOf, runWorld, shardEntriesOf, syncedWorld, useAnswer, type RunWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

type Listed = Extract<SyncDiff, { unlisted: false }>

function listed(asked: SyncAsk, snapId: string): Listed {
    const diff = asked.diff?.[snapId]
    if (diff === undefined || diff.unlisted === true) {
        throw new Error(`Expected a list for ${snapId}, got ${JSON.stringify(diff)}`)
    }
    return diff
}

const renamed = (entry: ShardEntry, name: string): ShardEntry => ({ ...entry, name })

/** A copy of `entry` under another chaId. */
const clone = (entry: ShardEntry, chaId: string): ShardEntry => ({ ...structuredClone(entry), chaId, name: chaId })

const changesOf = (diff: Listed): Record<string, string> => Object.fromEntries(diff.characters.map(c => [c.chaId, c.change]))

interface ThreeWay {
    readonly world: RunWorld
    readonly t: string
    readonly ids: readonly string[]
}

/** A base both share; B changes one chat of the first character and adds one; A renames the second and adds one. */
async function threeWay(): Promise<ThreeWay> {
    const world = await syncedWorld()
    const ids = (await shardEntriesOf(world.a.backend)).map(entry => entry.chaId)
    const t = await world.pushOnB(async b => {
        await editShards(b.backend, (entries, addCore) => [
            { ...entries[0], chats: [{ ...entries[0].chats[0], core: addCore('their rename') }, ...entries[0].chats.slice(1)] },
            entries[1],
            clone(entries[1], 'cha-b-only'),
        ])
    })
    await editShards(world.a.backend, (entries, addCore) => [
        { ...entries[0], chats: [...entries[0].chats, { ...entries[0].chats[0], cid: 'chat-mine', core: addCore('my new chat') }] },
        renamed(entries[1], 'my name'),
        clone(entries[1], 'cha-a-only'),
    ])
    return { world, t, ids }
}

describe('S5-DIFF: three ways with a base, two without (guard)', () => {
    test('with the base readable each character and chat says which side changed it', async () => {
        const { world, t, ids } = await threeWay()
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('diverged')
        const diff = listed(asked, t)
        expect(changesOf(diff)).toEqual({ [ids[0]]: 'both', [ids[1]]: 'here', 'cha-a-only': 'onlyHere', 'cha-b-only': 'onlyThere' })
        expect(diff.total).toBe(4)
        expect(diff.characters.find(c => c.chaId === ids[1])?.name).toBe('my name')
        const first = diff.characters.find(c => c.chaId === ids[0])
        expect(first?.chats.map(chat => [chat.cid, chat.change])).toEqual([
            [(await shardEntriesOf(world.a.backend))[0].chats[0].cid, 'there'], ['chat-mine', 'onlyHere'],
        ])
        expect(first?.chats.find(chat => chat.cid === 'chat-mine')?.name).toBe('my new chat')
        expect(first?.totalChats).toBe(2)
        expect(diff.other).toEqual([])
    })

    test('a chat only the other sync has is named from the folder, and a part outside the characters by name', async () => {
        const world = await syncedWorld()
        const t = await world.pushOnB(async b => {
            await editShards(b.backend, (entries, addCore) => [
                { ...entries[0], chats: [...entries[0].chats, { ...entries[0].chats[0], cid: 'chat-theirs', core: addCore('their chat') }] },
                ...entries.slice(1),
            ])
        })
        await editPreset(world.a.backend, 'mine')
        const diff = listed(askOfResult(await world.sync()), t)
        expect(diff.characters).toHaveLength(1)
        expect(diff.characters[0].change).toBe('there')
        expect(diff.characters[0].chats).toEqual([{ cid: 'chat-theirs', change: 'onlyThere', name: 'their chat' }])
        expect(diff.other).toEqual(['presets'])
    })

    test('without a base the sides differ, with no direction', async () => {
        const world = await runWorld()
        await editShards(world.a.backend, entries => [renamed(entries[0], 'mine'), ...entries.slice(1), clone(entries[0], 'cha-a-only')])
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('join')
        const diff = listed(asked, world.snapId)
        expect(diff.characters.every(c => ['differs', 'onlyHere', 'onlyThere'].includes(c.change))).toBe(true)
        expect(diff.characters.find(c => c.chaId === 'cha-a-only')?.change).toBe('onlyHere')
        expect(diff.characters.filter(c => c.change === 'differs').length).toBeGreaterThan(0)
        expect(diff.other).toContain('assets')
    })

    test('every sync that may be used has a list of its own', async () => {
        const { world, t } = await threeWay()
        const other = forgeRoot(world, rootOf(world.b, t), 'u'.repeat(25) + 's', { lineage: [world.snapId] })
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('competing')
        expect(Object.keys(asked.diff ?? {}).sort()).toEqual([t, other].sort())
    })

    test('the first 500 characters and the first 50 chats of each are named, and the totals count all', async () => {
        const world = await syncedWorld()
        const t = await world.advanceB('one')
        await editShards(world.a.backend, (entries, addCore) => [
            {
                ...entries[0],
                chats: [...entries[0].chats, ...Array.from({ length: 51 }, (_, i) => ({ ...entries[0].chats[0], cid: `many-${i}`, core: addCore(`chat ${i}`) }))],
            },
            ...entries.slice(1),
            ...Array.from({ length: 501 }, (_, i) => clone(entries[1], `cha-many-${i}`)),
        ])
        const diff = listed(askOfResult(await world.sync()), t)
        expect(diff.characters).toHaveLength(500)
        expect(diff.total).toBe(502)
        const first = diff.characters.find(c => c.chats.length > 0)
        expect(first?.chats).toHaveLength(50)
        expect(first?.totalChats).toBe(51)
    })

    test('a sync whose tree cannot be read has no list, and the question is asked all the same', async () => {
        const { world, t } = await threeWay()
        const root = rootOf(world.b, t)
        const manifest = world.native.objects.get(root.manifest.oid)
        const read = decodeFrame(manifest?.plain as Uint8Array)
        if (read.status !== 'ok') {
            throw new Error('The manifest does not decode.')
        }
        const shard = (JSON.parse(new TextDecoder().decode(read.payload)) as { shards: [string][] }).shards[0][0]
        world.native.objects.delete(shard)
        const asked = askOfResult(await world.sync())
        expect(asked.diff).toEqual({ [t]: { unlisted: true } })
        expect(asked.options.use.map(tip => tip.snapId)).toEqual([t])
    })

    test('a base that cannot be read leaves a list without directions', async () => {
        const { world, t } = await threeWay()
        world.native.objects.delete(rootOf(world.b, world.snapId).manifest.oid)
        const diff = listed(askOfResult(await world.sync()), t)
        expect(diff.characters.length).toBeGreaterThan(0)
        expect(diff.characters.every(c => ['differs', 'onlyHere', 'onlyThere'].includes(c.change))).toBe(true)
    })

    test('the list is shown only: the fingerprint carries none of it, and an answer to the listed ask acts', async () => {
        const { world, t } = await threeWay()
        const asked = askOfResult(await world.sync())
        expect(listed(asked, t).total).toBe(4)
        expect(JSON.stringify(asked.fingerprint)).not.toContain('cha-b-only')
        expect(didOf(await world.sync(useAnswer(asked, t))).action).toBe('pulled')
    })

    test('no list for the questions that name items', async () => {
        const world = await syncedWorld()
        await world.advanceB('one')
        await editPreset(world.a.backend, 'mine')
        const asked = askOfResult(await world.sync())
        for (const kind of ['mixed', 'worn'] as const) {
            await expect(diffsOf({} as never, {} as never, [], null, { ...asked, case: kind })).resolves.toBeNull()
        }
    })
})

// ---------------------------------------------------------------- syncs that differ in one thing each

let planted = 0

/** Puts an object into the folder under an oid of its own and answers that oid. */
function plant(world: RunWorld, kind: number, plain: Uint8Array): string {
    const id = new Uint8Array(32)
    id.set([0xee, ++planted & 0xff, planted >> 8])
    const oid = id32ToText(id)
    world.native.objects.set(oid, { kind, plain })
    return oid
}

/** The object `oid` of the folder with its body as `change` leaves it, planted anew. */
function rewritten<T>(world: RunWorld, oid: string, change: (body: T) => void): string {
    const held = world.native.objects.get(oid)
    const frame = held === undefined ? null : decodeFrame(held.plain)
    if (held === undefined || frame === null || frame.status !== 'ok') {
        throw new Error(`The object ${oid} does not decode.`)
    }
    const body = JSON.parse(new TextDecoder().decode(frame.payload)) as T
    change(body)
    return plant(world, held.kind, encodeUnit(frame.type, body as object))
}

/** A sound frame of the type of `plain` whose payload is not JSON. */
function notJson(plain: Uint8Array): Uint8Array {
    const frame = decodeFrame(plain)
    if (frame.status !== 'ok') {
        throw new Error('The object does not decode.')
    }
    return encodeFrame(frame.type, new TextEncoder().encode('{ not json'))
}

type Fixed = Record<string, unknown>
interface ManifestBody { shards: [string, number, number][], fixed: Fixed }

interface Variant {
    readonly fixed?: (fixed: Fixed) => void
    /** Runs on the entry of the first character. */
    readonly entry?: (entry: ShardEntry) => void
    readonly root?: (root: RootBody) => void
}

/** A sync on top of B's first root, which is this PC's base and holds what this PC holds, differing as `variant` says. */
function sync(world: RunWorld, like: RootBody, snapId: string, variant: Variant, first: string): string {
    const manifestOid = rewritten<ManifestBody>(world, like.manifest.oid, manifest => {
        variant.fixed?.(manifest.fixed)
        const change = variant.entry
        if (change !== undefined) {
            manifest.shards = manifest.shards.map(([oid, ...rest]) => [rewritten<{ entries: ShardEntry[] }>(world, oid, shard => {
                const found = shard.entries.find(entry => entry.chaId === first)
                if (found !== undefined) {
                    change(found)
                }
            }), ...rest])
        }
    })
    return forgeRoot(world, like, snapId, { lineage: [world.snapId] }, root => {
        root.manifest = { ...root.manifest, oid: manifestOid }
        variant.root?.(root)
    })
}

const marker = (text: string): never => [text, 1, 1] as never

async function variants(table: Readonly<Record<string, Variant>>): Promise<{ world: RunWorld, diffs: Record<string, Listed>, first: ShardEntry }> {
    const world = await syncedWorld()
    const like = rootOf(world.b, world.snapId)
    const manifest = JSON.parse(new TextDecoder().decode((decodeFrame(world.native.objects.get(like.manifest.oid)!.plain) as { payload: Uint8Array }).payload)) as ManifestBody
    const entries = manifest.shards.flatMap(([oid]) => (JSON.parse(new TextDecoder().decode((decodeFrame(world.native.objects.get(oid)!.plain) as { payload: Uint8Array }).payload)) as { entries: ShardEntry[] }).entries)
    const first = entries[0]
    const ids = Object.keys(table).map((name, index) => [name, sync(world, like, `${'v'.repeat(24)}${(index + 32).toString(32)}`.slice(-26).padStart(26, 'v'), table[name], first.chaId)] as const)
    const asked = askOfResult(await world.sync())
    expect(Object.keys(asked.diff ?? {}).length).toBeGreaterThanOrEqual(ids.length)
    return { world, diffs: Object.fromEntries(ids.map(([name, snapId]) => [name, listed(asked, snapId)])), first }
}

const FIXED_PARTS: Readonly<Record<string, readonly string[]>> = {
    settings: ['config', 'configAl', 'statics', 'order', 'loadouts', 'il', 'chatDrafts'],
    modules: ['moduleIndex', 'moduleBuckets'],
    presets: ['presets', 'taskPresets'],
    plugins: ['plugins'],
    pluginData: ['pluginStorage'],
    workspaces: ['workspaces'],
    conversations: ['utilityConversations'],
}

describe('S5-DIFF: every part, field and side is compared (guard)', () => {
    test('each member of the manifest outside the characters is listed under its part', async () => {
        const members = Object.entries(FIXED_PARTS).flatMap(([part, names]) => names.map(member => [member, part] as const))
        const { diffs } = await variants({
            same: {},
            ...Object.fromEntries(members.map(([member]) => [member, { fixed: (fixed: Fixed) => { fixed[member] = [`changed ${member}`] } }])),
        })
        expect(diffs.same).toEqual({ unlisted: false, characters: [], total: 0, other: [] })
        expect(Object.fromEntries(members.map(([member]) => [member, diffs[member].other])))
            .toEqual(Object.fromEntries(members.map(([member, part]) => [member, [part]])))
    })

    test('each field of a character and of a chat makes the character listed', async () => {
        const table: Record<string, Variant> = {
            name: { entry: e => { e.name = 'another name' } },
            core: { entry: e => { e.core = marker('core') } },
            lore: { entry: e => { e.lore = marker('lore') } },
            scripts: { entry: e => { e.scripts = marker('scripts') } },
            chatCore: { entry: e => { e.chats[0].core = marker('chat core') } },
            chatChunks: { entry: e => { e.chats[0].chunks = [...e.chats[0].chunks, marker('chunk')] } },
            chatAlt: { entry: e => { e.chats[0].alt = [marker('alt')] } },
        }
        const { diffs, first } = await variants(table)
        const cid = first.chats[0].cid
        for (const name of Object.keys(table)) {
            const chats = name.startsWith('chat') ? [[cid, 'there']] : []
            expect([name, diffs[name].characters.map(c => [c.chaId, c.change, c.chats.map(chat => [chat.cid, chat.change])])])
                .toEqual([name, [[first.chaId, 'there', chats]]])
        }
    })

    test('assets, inlays and side ids are listed, whichever side has them', async () => {
        const world = await syncedWorld()
        const like = rootOf(world.b, world.snapId)
        const ids = Object.keys(like.side)
        expect(ids.length).toBeGreaterThan(0)
        const extra = 'zz-only-in-the-sync'
        const forged = (snapId: string, change: (root: RootBody) => void): string =>
            forgeRoot(world, like, snapId, { lineage: [world.snapId] }, change)
        const t = {
            assets: forged('v'.repeat(25) + 'a', root => { root.assets = [...root.assets].reverse() }),
            inlays: forged('v'.repeat(25) + 'b', root => { root.inlays = [...root.inlays].reverse() }),
            changed: forged('v'.repeat(25) + 'c', root => { root.side = { ...root.side, [ids[0]]: root.assets[0] } }),
            onlyHere: forged('v'.repeat(25) + 'd', root => { delete root.side[ids[0]] }),
            onlyThere: forged('v'.repeat(25) + 'g', root => { root.side = { ...root.side, [extra]: root.assets[0] } }),
        }
        const asked = askOfResult(await world.sync())
        expect(listed(asked, t.assets).other).toEqual(['assets'])
        expect(listed(asked, t.inlays).other).toEqual(['inlays'])
        expect(listed(asked, t.changed).other).toEqual([ids[0]])
        expect(listed(asked, t.onlyHere).other).toEqual([ids[0]])
        expect(listed(asked, t.onlyThere).other).toEqual([extra])
    })
})

describe('S5-DIFF: the shard entry is compared whole, apart from the view state (guard)', () => {
    type Entry = ShardEntry & { laterField?: number }

    const withFirst = (change: (entry: Entry) => void) => (entries: ShardEntry[]): ShardEntry[] => {
        const next = structuredClone(entries)
        change(next[0])
        return next
    }

    /** The changes of the listed characters when `change` is made on this PC or on the other after the base. */
    async function changedSince(side: 'here' | 'there', change: (entry: Entry) => void): Promise<Record<string, string>> {
        const world = await syncedWorld()
        let t: string
        if (side === 'there') {
            t = await world.pushOnB(async b => { await editShards(b.backend, withFirst(change)) })
            await editPreset(world.a.backend, 'mine')
        } else {
            t = await world.advanceB('one')
            await editShards(world.a.backend, withFirst(change))
        }
        return changesOf(listed(askOfResult(await world.sync()), t))
    }

    const firstId = async (): Promise<string> => (await shardEntriesOf((await syncedWorld()).a.backend))[0].chaId

    test.each(['here', 'there'] as const)('a character trashed %s is listed', async side => {
        const id = await firstId()
        expect(await changedSince(side, e => { e.trashTime = 5000 })).toEqual({ [id]: side })
    })

    test.each(['here', 'there'] as const)('a character taken out of the trash %s is listed', async side => {
        const world = await syncedWorld()
        await editShards(world.a.backend, withFirst(e => { e.trashTime = 5000 }))
        didOf(await world.sync())
        const id = (await shardEntriesOf(world.a.backend))[0].chaId
        const base = world.native.record?.base?.snapId as string
        const like = rootOf(world.b, base)
        const restore = (e: Entry): void => { delete e.trashTime }
        const manifestOid = rewritten<ManifestBody>(world, like.manifest.oid, manifest => {
            if (side === 'here') {
                manifest.fixed.presets = ['changed']
                return
            }
            manifest.shards = manifest.shards.map(([oid, ...rest]) => [rewritten<{ entries: ShardEntry[] }>(world, oid, shard => {
                shard.entries.filter(entry => entry.chaId === id).forEach(restore)
            }), ...rest])
        })
        const t = forgeRoot(world, like, 'v'.repeat(25) + 'r', { lineage: [base] }, root => {
            root.manifest = { ...root.manifest, oid: manifestOid }
        })
        await (side === 'here' ? editShards(world.a.backend, withFirst(restore)) : editPreset(world.a.backend, 'mine'))
        expect(changesOf(listed(askOfResult(await world.sync()), t))).toEqual({ [id]: side })
    })

    test('a changed selected greeting is listed', async () => {
        const id = await firstId()
        expect(await changedSince('here', e => { e.firstMsgIndex = e.firstMsgIndex + 1 })).toEqual({ [id]: 'here' })
    })

    test('an entry field this build does not know is compared', async () => {
        const id = await firstId()
        expect(await changedSince('there', e => { e.laterField = 1 })).toEqual({ [id]: 'there' })
    })

    test('the selected chat and the time of the last interaction alone are not listed', async () => {
        for (const side of ['here', 'there'] as const) {
            expect(await changedSince(side, e => {
                e.chatPage = e.chatPage + 1
                e.lastInteraction = (e.lastInteraction ?? 0) + 1000
            })).toEqual({})
        }
    })
})

describe('S5-DIFF: chat names are read in batches over all characters (guard)', () => {
    test('many characters on each side do not mean one request each', async () => {
        const world = await syncedWorld()
        const many = (label: string) => (entries: ShardEntry[], addCore: (name: string) => ShardEntry['core']): ShardEntry[] => [
            ...entries,
            ...Array.from({ length: 100 }, (_, i) => ({
                ...clone(entries[0], `cha-${label}-${i}`),
                chats: [{ ...entries[0].chats[0], cid: `chat-${label}-${i}`, core: addCore(`${label} chat ${i}`) }],
            })),
        ]
        const t = await world.pushOnB(async b => { await editShards(b.backend, many('theirs')) })
        await editShards(world.a.backend, many('mine'))
        world.native.oidCounts.length = 0
        const reads = vi.spyOn(world.a.backend, 'readUnits')
        const diff = listed(askOfResult(await world.sync()), t)
        const names = diff.characters.flatMap(c => c.chats.map(chat => [chat.cid, chat.name]))
        expect(names).toHaveLength(200)
        expect(names.filter(([cid, name]) => name !== cid.replace(/^chat-(mine|theirs)-/, '$1 chat '))).toEqual([])
        expect(world.native.oidCounts.filter(c => c.command === 'readObjects').length).toBeLessThan(30)
        expect(reads.mock.calls.length).toBeLessThan(60)
    })
})

describe('S5-DIFF: names, reads and failures (guard)', () => {
    test('a chat both sides have is named as this PC has it', async () => {
        const world = await syncedWorld()
        const t = await world.pushOnB(async b => {
            await editShards(b.backend, (entries, addCore) => [
                { ...entries[0], chats: [{ ...entries[0].chats[0], core: addCore('their rename') }, ...entries[0].chats.slice(1)] },
                ...entries.slice(1),
            ])
        })
        await editShards(world.a.backend, (entries, addCore) => [
            { ...entries[0], chats: [{ ...entries[0].chats[0], core: addCore('my rename') }, ...entries[0].chats.slice(1)] },
            ...entries.slice(1),
        ])
        const diff = listed(askOfResult(await world.sync()), t)
        expect(diff.characters[0].chats.map(chat => [chat.change, chat.name])).toEqual([['both', 'my rename']])
    })

    test('a chat core that is not readable leaves that chat unnamed and the list whole', async () => {
        const world = await syncedWorld()
        const like = rootOf(world.b, world.snapId)
        const good = world.native.objects.get(like.manifest.oid)!
        const frame = decodeFrame(good.plain)
        if (frame.status !== 'ok') {
            throw new Error('The manifest does not decode.')
        }
        const core = plant(world, good.kind, notJson(good.plain))
        const manifest = JSON.parse(new TextDecoder().decode(frame.payload)) as ManifestBody
        const first = manifest.shards.flatMap(([oid]) => (JSON.parse(new TextDecoder().decode((decodeFrame(world.native.objects.get(oid)!.plain) as { payload: Uint8Array }).payload)) as { entries: ShardEntry[] }).entries)[0]
        const t = sync(world, like, 'v'.repeat(25) + 'e', { entry: e => { e.chats.push({ ...e.chats[0], cid: 'chat-bad', core: [core, 1, 1] as never }) } }, first.chaId)
        await editPreset(world.a.backend, 'mine')
        const diff = listed(askOfResult(await world.sync()), t)
        expect(diff.characters[0].chats).toEqual([{ cid: 'chat-bad', change: 'onlyThere', name: '' }])
    })

    async function oneTip(change: (world: RunWorld, like: RootBody) => RootBody): Promise<{ world: RunWorld, t: string }> {
        const world = await syncedWorld()
        const like = rootOf(world.b, world.snapId)
        const t = forgeRoot(world, change(world, like), 'v'.repeat(25) + 'f', { lineage: [world.snapId] })
        await editPreset(world.a.backend, 'mine')
        return { world, t }
    }

    const withManifest = (world: RunWorld, like: RootBody, change: (body: ManifestBody) => void): RootBody =>
        ({ ...like, manifest: { ...like.manifest, oid: rewritten<ManifestBody>(world, like.manifest.oid, change) } })

    test('a manifest that is not JSON leaves the sync without a list and the question asked', async () => {
        const { world, t } = await oneTip((world, like) => {
            const good = world.native.objects.get(like.manifest.oid)!
            return { ...like, manifest: { ...like.manifest, oid: plant(world, good.kind, notJson(good.plain)) } }
        })
        await expect(world.sync()).resolves.toMatchObject({ kind: 'ask', ask: { diff: { [t]: { unlisted: true } } } })
    })

    test('a tree that reads but cannot be compared leaves the sync without a list and the question asked', async () => {
        const { world, t } = await oneTip((world, like) => withManifest(world, like, body => { delete body.fixed.plugins }))
        await expect(world.sync()).resolves.toMatchObject({ kind: 'ask', ask: { diff: { [t]: { unlisted: true } } } })
    })

    test('a tree of this PC that cannot be read leaves every sync without a list', async () => {
        const manifest = id32ToText(new Uint8Array(32).fill(7))
        const run = { deps: { backend: { readUnits: async () => { throw new Error('the store is gone') } } } }
        const build = { portable: { manifestOid: new Uint8Array(32).fill(7), sources: new Map([[manifest, { kind: 'leaf', tail: 'ab/cd' }]]) } }
        const asked = { case: 'join', target: null, options: { use: [{ snapId: 's' }] } }
        await expect(diffsOf(run as never, build as never, [], null, asked as never)).resolves.toEqual({ s: { unlisted: true } })
    })

    async function withReads(change: (reads: Awaited<ReturnType<RunWorld['native']['readObjects']>>, call: number) => Awaited<ReturnType<RunWorld['native']['readObjects']>>) {
        const { world, t } = await oneTip((world, like) => withManifest(world, like, body => { body.fixed.plugins = ['changed'] }))
        const read = world.native.readObjects.bind(world.native)
        let calls = 0
        vi.spyOn(world.native, 'readObjects').mockImplementation(async (token, oids) => change(await read(token, oids), ++calls))
        const asked = askOfResult(await world.sync())
        return { diff: asked.diff?.[t], calls }
    }

    test('an object answered under another oid is not used', async () => {
        const { diff } = await withReads(reads => reads.map(read => ({ ...read, oid: new Uint8Array(32).fill(9) })))
        expect(diff).toEqual({ unlisted: true })
    })

    test('a read that stays deferred ends the list instead of looping', async () => {
        const { world, t } = await oneTip((world, like) => withManifest(world, like, body => { body.fixed.plugins = ['changed'] }))
        const tip = rootOf(world.b, t).manifest.oid
        const read = world.native.readObjects.bind(world.native)
        let calls = 0
        vi.spyOn(world.native, 'readObjects').mockImplementation(async (token, oids) => {
            if (oids.length !== 1 || id32ToText(oids[0]) !== tip) {
                return await read(token, oids)
            }
            if (++calls > 20) {
                throw new Error('asked without end')
            }
            return oids.map(oid => ({ status: 'deferred' as const, oid }))
        })
        const asked = askOfResult(await world.sync())
        expect(asked.diff?.[t]).toEqual({ unlisted: true })
        expect(calls).toBe(1)
    })
})

/** `diffsOf` alone over a tree of two shards, for the parts of the read loop and of this PC's side that a whole run cannot steer. */
describe('S5-DIFF: the reads and this PC\'s side on their own (guard)', () => {
    const oidOfByte = (byte: number): string => id32ToText(new Uint8Array(32).fill(byte))
    const unit = (body: object): Uint8Array => encodeFrame(1 as never, new TextEncoder().encode(JSON.stringify(body)))
    const entry = (chaId: string, name: string) => ({ chaId, name, core: ['c'], lore: null, scripts: null, chats: [] })
    const manifest = (second: number) => ({ shards: [[oidOfByte(2)], [oidOfByte(second)]], fixed: {
        config: 0, configAl: 0, statics: 0, order: 0, loadouts: 0, il: 0, moduleIndex: 0, presets: [], plugins: [], pluginStorage: 0,
    } })
    const objects = new Map<string, Uint8Array>([
        [oidOfByte(1), unit(manifest(3))],
        [oidOfByte(2), unit({ entries: [entry('one', 'one')] })],
        [oidOfByte(3), unit({ entries: [entry('two', 'two')] })],
        [oidOfByte(4), unit(manifest(5))],
        [oidOfByte(5), unit({ entries: [entry('two', 'renamed')] })],
    ])

    async function diffOfTip(options: { defer?: string, sides?: unknown[], tipSides?: Record<string, string> } = {}) {
        let deferred = false
        const run = {
            kId: new Uint8Array(32), token: 1, deps: { backend: { readUnits: async () => new Map() } },
            native: {
                readObjects: async (_token: number, ids: Uint8Array[]) => ids.map(id => {
                    if (!deferred && id32ToText(id) === options.defer) {
                        deferred = true
                        return { status: 'deferred', oid: id }
                    }
                    return { status: 'ok', oid: id, kind: 1, plain: objects.get(id32ToText(id)) }
                }),
            },
        }
        const build = {
            assets: [], inlays: [], sides: options.sides ?? [],
            portable: {
                manifestOid: new Uint8Array(32).fill(1),
                sources: new Map([1, 2, 3].map(byte => [oidOfByte(byte), { kind: 'parent', frame: objects.get(oidOfByte(byte)) }])),
            },
        }
        const body = { manifest: { oid: oidOfByte(4) }, assets: [], inlays: [], side: options.tipSides ?? {} }
        body.assets = bucketOids(buildBuckets(run.kId, 'assets', [])).map(id32ToText) as never
        body.inlays = bucketOids(buildBuckets(run.kId, 'inlays', [])).map(id32ToText) as never
        const asked = { case: 'join', target: null, options: { use: [{ snapId: 's' }] } }
        const diffs = await diffsOf(run as never, build as never, [{ snapId: 's', body: body as never }], null, asked as never)
        return { diff: diffs?.s, deferred }
    }

    const whole = { unlisted: false, total: 1, other: [], characters: [{ chaId: 'two', change: 'differs' }] }

    test('a read deferred in a request of several is asked again, not taken for unreadable', async () => {
        const { diff, deferred } = await diffOfTip({ defer: oidOfByte(2) })
        expect(deferred).toBe(true)
        expect(diff).toMatchObject(whole)
    })

    test('a store of this PC that cannot be read is not compared when the sync lacks it, and is listed when the sync has it', async () => {
        const sides = [{ id: 'vectors', oid: new Uint8Array(32), unreadable: true }]
        expect((await diffOfTip({ sides })).diff).toMatchObject({ ...whole, other: [] })
        expect((await diffOfTip({ sides, tipSides: { vectors: oidOfByte(9) } })).diff).toMatchObject({ ...whole, other: ['vectors'] })
    })
})
