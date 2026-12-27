// @vitest-environment node
/**
 * The judge of `openedOnly.ts` over plain bodies taken from a real portable tree: what may differ between a base and this PC
 * without the PC counting as changed. Synthetic data only.
 */
import { beforeAll, describe, expect, test, vi } from 'vitest'
import {
    decodeFrame, keyOfTail, KNOWN_FIELDS, readUnit, UNIT_TYPE, type ChatEntry, type Manifest, type ShardEntry, type UnitType,
} from 'src/ts/storage/store2/format'
import { canonicalJson } from 'src/ts/storage/store2/format/canonicalJson'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import { id32ToText } from '../objectIds'
import { sameButOpened, type Read } from '../openedOnly'
import { buildPortable } from '../portable'
import { profileWith } from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

type Json = Record<string, unknown>

/** One side of a judgement: the portable manifest, its shards by position and the last chunk of each chat by place. */
interface Tree {
    manifest: Json
    shards: Json[]
    /** `shard/entry/chat` to the body of that chat's last chunk. */
    tails: Map<string, Json>
}

interface Packed {
    readonly oid: string
    readonly store: Map<string, Json>
}

let fixture: Tree
/** The members of the store's own manifest, which the portable one is made from. */
let storedMembers: string[]
/** The shard and the place in it of an entry that exists, with its first chat. */
let at: number

beforeAll(async () => {
    const profile = await profileWith()
    const backend = await profile.open()
    const commit = classifyCommitRead(await backend.readCommit())
    if (commit.status !== 'parsed' || commit.value.current === null) {
        throw new Error('The commit key names no current manifest.')
    }
    const stored = readUnit((await backend.readUnits([commit.value.current.key])).get(commit.value.current.key) as Uint8Array, UNIT_TYPE.manifest)
    if (stored.status !== 'ok') {
        throw new Error('The stored manifest does not parse.')
    }
    storedMembers = Object.keys(stored.value.body)
    const portable = await buildPortable({ backend, kId: new Uint8Array(32).fill(7), table: null })
    const bodyOf = async (oid: string): Promise<Json> => {
        const source = portable.sources.get(oid)
        if (source === undefined) {
            throw new Error(`No object ${oid}.`)
        }
        const frame = source.kind === 'parent' ? source.frame : (await backend.readUnits([keyOfTail(source.tail)])).get(keyOfTail(source.tail))
        const decoded = decodeFrame(frame as Uint8Array)
        if (decoded.status !== 'ok') {
            throw new Error(`The object ${oid} does not decode.`)
        }
        return JSON.parse(new TextDecoder().decode(decoded.payload)) as Json
    }
    const manifest = await bodyOf(id32ToText(portable.manifestOid))
    const shards: Json[] = []
    const tails = new Map<string, Json>()
    for (const ref of manifest.shards as [string][]) {
        const shard = await bodyOf(ref[0])
        for (const [e, entry] of (shard.entries as ShardEntry[]).entries()) {
            for (const [c, chat] of entry.chats.entries()) {
                tails.set(`${shards.length}/${e}/${c}`, await bodyOf(chat.chunks[chat.chunks.length - 1][0]))
            }
        }
        shards.push(shard)
    }
    fixture = { manifest, shards, tails }
    at = shards.findIndex(shard => (shard.entries as unknown[]).length > 0)
})

/** The objects of a tree under content names, so equal content has equal Refs on both sides. */
function pack(tree: Tree): Packed {
    const { manifest, shards, tails } = structuredClone(tree)
    const store = new Map<string, Json>()
    for (const [place, body] of tails) {
        const [s, e, c] = place.split('/').map(Number)
        const entries = shards[s]?.entries
        const chats = Array.isArray(entries) ? (entries[e] as Json | undefined)?.chats : undefined
        const chunks = Array.isArray(chats) ? (chats[c] as Json | undefined)?.chunks : undefined
        if (Array.isArray(chunks) && Array.isArray(chunks.at(-1))) {
            const oid = `chunk ${canonicalJson(body)}`
            store.set(oid, body)
            chunks[chunks.length - 1] = [oid, 1, 1, ...(chunks.at(-1) as unknown[]).slice(3)]
        }
    }
    if (Array.isArray(manifest.shards)) {
        manifest.shards = manifest.shards.map((ref: unknown, i: number) => {
            const oid = `shard ${canonicalJson(shards[i])}`
            store.set(oid, shards[i])
            return [oid, 1, 1, ...(ref as unknown[]).slice(3)]
        })
    }
    const oid = `manifest ${canonicalJson(manifest)}`
    store.set(oid, manifest)
    return { oid, store }
}

const readerOf = (packed: Packed): Read => async oids => oids.map(oid => packed.store.get(oid) ?? null)

interface Change {
    /** Applied to the fixture to make the base. */
    readonly base?: (tree: Tree) => void
    /** Applied to a copy of the base to make this PC's tree. */
    readonly here?: (tree: Tree) => void
    /** Applied to the packed base: a lost object. */
    readonly lose?: (base: Packed, type: UnitType) => void
}

async function judged(change: Change): Promise<boolean> {
    const base = structuredClone(fixture)
    change.base?.(base)
    const here = structuredClone(base)
    change.here?.(here)
    const packedBase = pack(base)
    const packedHere = pack(here)
    change.lose?.(packedBase, UNIT_TYPE.manifest)
    return await sameButOpened({ base: packedBase.oid, here: packedHere.oid }, { base: readerOf(packedBase), here: readerOf(packedHere) })
}

const entryOf = (tree: Tree): Json => (tree.shards[at].entries as Json[])[0]
const chatOf = (tree: Tree): Json => (entryOf(tree).chats as Json[])[0]
const tailOf = (tree: Tree): Json => tree.tails.get(`${at}/0/0`) as Json

// ---------------------------------------------------------------- the members

type Treatment = 'counts' | 'view' | 'not-portable'

const MANIFEST = {
    fmt: 'counts', req: 'not-portable', seq: 'not-portable', createdAt: 'not-portable', shardCount: 'counts', shards: 'counts',
    fixed: 'counts',
} satisfies Record<keyof Manifest, Treatment>

const FIXED = {
    config: 'counts', configAl: 'counts', il: 'counts', statics: 'counts', order: 'counts', loadouts: 'counts',
    moduleIndex: 'counts', moduleBuckets: 'counts', presets: 'counts', taskPresets: 'counts', plugins: 'counts',
    pluginStorage: 'counts', workspaces: 'counts', utilityConversations: 'counts', chatDrafts: 'counts',
    legacyKeep: 'not-portable',
} satisfies Record<keyof Manifest['fixed'], Treatment>

const ENTRY = {
    u: 'counts', type: 'counts', name: 'counts', image: 'counts', chaId: 'counts', lastInteraction: 'view', trashTime: 'counts',
    characters: 'counts', creatorNotes: 'counts', chatPage: 'view', firstMsgIndex: 'counts', tags: 'counts', creator: 'counts',
    core: 'counts', lore: 'counts', scripts: 'counts', al: 'counts', il: 'counts', dsp: 'counts', chats: 'counts',
} satisfies Record<keyof ShardEntry, Treatment>

const CHAT = { cid: 'counts', core: 'counts', chunks: 'counts', alt: 'counts' } satisfies Record<keyof ChatEntry, Treatment>

const SHARD: Record<string, Treatment> = { v: 'counts', entries: 'counts' }

const LEVELS: readonly (readonly [string, Readonly<Record<string, Treatment>>, readonly string[], (tree: Tree) => Json])[] = [
    ['manifest', MANIFEST, KNOWN_FIELDS.manifest, tree => tree.manifest],
    ['manifest.fixed', FIXED, KNOWN_FIELDS.manifestFixed, tree => tree.manifest.fixed as Json],
    ['shard', SHARD, KNOWN_FIELDS.shard, tree => tree.shards[at]],
    ['entry', ENTRY, KNOWN_FIELDS.shardEntry, entryOf],
    ['chat entry', CHAT, KNOWN_FIELDS.chatEntry, chatOf],
]

const MEMBERS = LEVELS.flatMap(([level, table, , held]) => Object.entries(table)
    .filter(([, treatment]) => treatment !== 'not-portable')
    .map(([member, treatment]) => [level, member, treatment, held] as const))

describe('every member of the format has a decided treatment', () => {
    test('the unchanged tree is only opened', async () => {
        expect(await judged({})).toBe(true)
    })

    test.each(LEVELS.map(([level, table, known]) => [level, table, known] as const))('%s: the table names every known member', (_level, table, known) => {
        expect(Object.keys(table).sort()).toEqual([...known].sort())
    })

    test('the portable manifest leaves out what the table calls not portable', () => {
        expect(storedMembers).toEqual(expect.arrayContaining(['seq', 'createdAt', 'req']))
        for (const member of ['seq', 'createdAt', 'req']) {
            expect(fixture.manifest).not.toHaveProperty(member)
        }
        expect(fixture.manifest.fixed).not.toHaveProperty('legacyKeep')
    })

    test.each(MEMBERS)('%s.%s (%s): changed, added and removed', async (_level, member, treatment, held) => {
        const view = treatment === 'view'
        const [before, after] = view ? [1, 2] : ['value-a', 'value-b']
        const set = (value: unknown) => (tree: Tree) => { held(tree)[member] = value }
        const keep = (tree: Tree) => { held(tree)[member] = view ? before : held(tree)[member] ?? before }
        const drop = (tree: Tree) => { delete held(tree)[member] }

        expect(await judged({ base: keep, here: set(after) }), 'changed').toBe(view)
        expect(await judged({ base: drop, here: set(after) }), 'added').toBe(view && member === 'lastInteraction')
        expect(await judged({ base: keep, here: drop }), 'removed').toBe(view && member === 'lastInteraction')
    })
})

describe('a member this build does not know counts', () => {
    const PLACES: readonly (readonly [string, (tree: Tree) => Json])[] = [
        ...LEVELS.map(([level, , , held]) => [level, held] as const),
        ['chunk', tailOf],
        ['chunk st', tree => (tailOf(tree).st ??= {}) as Json],
    ]

    test.each(PLACES)('%s: added and changed', async (_place, held) => {
        const set = (value: number) => (tree: Tree) => { held(tree).zz = value }
        // A chunk is only compared where the chat's chunks differ, which its cleared mark makes them.
        const mark = (tree: Tree) => { tailOf(tree).st = { ...tailOf(tree).st as Json, unseenReply: 'reply' } }
        const clear = (tree: Tree) => { delete (tailOf(tree).st as Json).unseenReply }
        expect(await judged({ base: mark, here: tree => { clear(tree); set(1)(tree) } })).toBe(false)
        expect(await judged({ base: tree => { mark(tree); set(1)(tree) }, here: tree => { clear(tree); set(2)(tree) } })).toBe(false)
    })
})

describe('the view members, the entries and the shards', () => {
    test.each([
        ['lastInteraction', 'x'], ['lastInteraction', null], ['lastInteraction', true],
        ['chatPage', -1], ['chatPage', 1.5], ['chatPage', null], ['chatPage', '1'],
    ] as const)('%s as %j counts on either side', async (member, value) => {
        const set = (held: unknown) => (tree: Tree) => { entryOf(tree)[member] = held }
        expect(await judged({ base: set(1), here: set(value) })).toBe(false)
        expect(await judged({ base: set(value), here: set(1) })).toBe(false)
    })

    const second = (tree: Tree): Json => ({ ...structuredClone(entryOf(tree)), u: 'another-u', chaId: 'another-id' })
    const two = (tree: Tree) => { tree.shards[at].entries = [entryOf(tree), second(tree)] }

    test('two entries that stay as they are pass', async () => {
        expect(await judged({ base: two, here: tree => { entryOf(tree).lastInteraction = 5 } })).toBe(true)
    })

    test.each([
        ['added', (entries: Json[]) => [...entries, { ...structuredClone(entries[0]), u: 'third-u' }]],
        ['removed', (entries: Json[]) => entries.slice(0, 1)],
        ['swapped', (entries: Json[]) => [entries[1], entries[0]]],
    ] as const)('an entry %s counts', async (_how, change) => {
        expect(await judged({ base: two, here: tree => { tree.shards[at].entries = change(tree.shards[at].entries as Json[]) } })).toBe(false)
    })

    test.each([
        ['more', (tree: Tree) => {
            tree.manifest.shards = [...tree.manifest.shards as unknown[], ['x', 1, 1]]
            tree.shards.push({ v: 1, entries: [] })
        }],
        ['fewer', (tree: Tree) => {
            tree.manifest.shards = (tree.manifest.shards as unknown[]).slice(0, -1)
            tree.shards.pop()
        }],
    ] as const)('%s shards count', async (_how, here) => {
        expect(await judged({ here })).toBe(false)
    })

    test.each(['fmt 2', 'manifest lost', 'shard lost', 'shard v 2', 'chunk lost', 'chunk v 2'] as const)('%s: false', async how => {
        const opened = (tree: Tree) => { entryOf(tree).lastInteraction = 5 }
        const mark = (tree: Tree) => { tailOf(tree).st = { unseenReply: 'reply' } }
        const clear = (tree: Tree) => { delete tailOf(tree).st }
        const lose = (prefix: string) => (base: Packed) => {
            for (const oid of [...base.store.keys()].filter(oid => oid.startsWith(prefix))) {
                base.store.delete(oid)
            }
        }
        const change: Record<typeof how, Change> = {
            'fmt 2': { base: tree => { tree.manifest.fmt = 2 }, here: opened },
            'manifest lost': { here: opened, lose: lose('manifest ') },
            'shard lost': { here: opened, lose: lose('shard ') },
            'shard v 2': { base: tree => { tree.shards[at].v = 2 }, here: opened },
            'chunk lost': { base: mark, here: clear, lose: lose('chunk ') },
            'chunk v 2': { base: tree => { mark(tree); tailOf(tree).v = 2 }, here: clear },
        }
        expect(await judged(change[how])).toBe(false)
    })
})

describe('the new-reply mark that showing a chat clears', () => {
    const st = (value: unknown) => (tree: Tree) => {
        if (value === undefined) {
            delete tailOf(tree).st
        } else {
            tailOf(tree).st = value
        }
    }
    const message = (tree: Tree) => { (tailOf(tree).msgs as Json[])[0].data = 'edited' }
    const both = (...changes: ((tree: Tree) => void)[]) => (tree: Tree) => changes.forEach(change => change(tree))

    test.each([
        ['a reply mark cleared', { unseenReply: 'reply', lastDate: 5 }, { lastDate: 5 }],
        ['an error mark cleared', { unseenReply: 'error', lastDate: 5 }, { lastDate: 5 }],
        ['a mark that was all of st, st gone', { unseenReply: 'reply' }, undefined],
        ['a mark that was all of st, st empty', { unseenReply: 'error' }, {}],
    ] as const)('%s passes', async (_how, base, here) => {
        expect(await judged({ base: st(base), here: st(here) })).toBe(true)
    })

    test.each([
        ['a mark set', { lastDate: 5 }, { lastDate: 5, unseenReply: 'reply' }],
        ['a mark set on a chunk without st', undefined, { unseenReply: 'reply' }],
        ['a mark changed', { unseenReply: 'reply' }, { unseenReply: 'error' }],
        ['an unknown mark cleared', { unseenReply: 'later' }, {}],
        ['another st member changed too', { unseenReply: 'reply', lastDate: 5 }, { lastDate: 6 }],
        ['another st member alone', { lastDate: 5 }, { lastDate: 6 }],
        ['st that is no object', { unseenReply: 'reply' }, 'none'],
    ] as const)('%s counts', async (_how, base, here) => {
        expect(await judged({ base: st(base), here: st(here) })).toBe(false)
    })

    const marked = st({ unseenReply: 'reply' })
    const cleared = st(undefined)

    test('a message changed with the mark counts', async () => {
        expect(await judged({ base: marked, here: both(cleared, message) })).toBe(false)
    })

    test('an earlier chunk changed with the mark counts', async () => {
        const earlier = (name: string) => (tree: Tree) => {
            chatOf(tree).chunks = [[name, 1, 1, 1], ...(chatOf(tree).chunks as unknown[]).slice(-1)]
        }
        expect(await judged({ base: both(earlier('first'), marked), here: cleared })).toBe(true)
        expect(await judged({ base: both(earlier('first'), marked), here: both(earlier('other'), cleared) })).toBe(false)
    })

    test('another message count counts', async () => {
        const count = (tree: Tree) => {
            const chunks = chatOf(tree).chunks as unknown[][]
            chunks[chunks.length - 1][3] = 99
        }
        expect(await judged({ base: marked, here: both(cleared, count) })).toBe(false)
    })

    test('another number of chunks counts', async () => {
        const more = (tree: Tree) => { chatOf(tree).chunks = [['first', 1, 1, 1], ...chatOf(tree).chunks as unknown[]] }
        expect(await judged({ base: marked, here: both(cleared, more) })).toBe(false)
    })
})
