// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    markIdentitySeen: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => ({
        read: async () => ({ bytes: null, version: null }),
        has: async () => false,
    })),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import type { Database } from 'src/ts/storage/database.svelte'
import {
    assembleDatabase, CodecAssembleError, encodeScoped, isWrittenUnit, previousFrom, unitMapSource,
    type EncodedTree,
} from 'src/ts/storage/store2/codec'
import { advancePrevious } from 'src/ts/storage/store2/fastForward/advancePrevious'
import { prepareFastForward } from 'src/ts/storage/store2/fastForward/prepare'
import { defaultKeyEnv } from 'src/ts/storage/store2/format'
import { markLiveKeys } from 'src/ts/storage/store2/gc/mark'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { previousOfTree, type StoredTree } from 'src/ts/storage/store2/previousOfTree'
import { createClock, seedTree, testEnv } from '../store2SaveKit'
import { encodeWith, fakeLists, seededEnv, storeOf, type Obj } from './codecFixtures'
import { conversationHostState, testHost } from './ffFixtures'
import { conversation, dbWith, turn } from './conversationFixtures'

/**
 * Saved Utility conversations under the collection mark and the fast-forward (#1266 S1, T9, T10). The mark keeps a
 * conversation's record and chunks through the page only, and drops them once the commit names a tree without the
 * conversation; a peer change to the page's Ref list is taken by `advancePrevious` and by the prepare when the host has
 * the conversation seam, and parks the prepare when it has none.
 */

const NOW = 1_700_000_000_000
const list = (ids: string[]): Obj[] => ids.map(id => conversation(id, [turn(`${id}1`, 'user', `ask ${id}`), turn(`${id}2`, 'assistant', `answer ${id}`)]))

const keysOf = (tree: EncodedTree, prefix: string): string[] => tree.units.filter(unit => unit.identity.startsWith(prefix)).map(unit => unit.key)

async function liveOf(database: Database, seed = 77) {
    const memory = createMemoryBackend()
    const seeded = await seedTree(memory, database, testEnv(createClock(), seed), fakeLists)
    const result = await markLiveKeys(memory, await memory.readCommit())
    if (result.status !== 'marked') {
        throw new Error(`The mark was refused: ${result.reason}`)
    }
    return { live: result.live, tree: seeded.tree }
}

describe('T9 the collection mark', () => {
    test('R: every record and chunk is live, reached only through the page', async () => {
        const { live, tree } = await liveOf(dbWith(list(['A', 'B'])))
        const own = keysOf(tree, 'uc:').concat(keysOf(tree, 'uct:'), keysOf(tree, 'ucp:'))
        expect(own.length).toBeGreaterThanOrEqual(5)
        for (const key of own) {
            expect(live.has(key), key).toBe(true)
        }
    })

    test('R: a tree without a conversation does not mark that conversation\'s units', async () => {
        const full = await liveOf(dbWith(list(['A', 'B'])))
        const without = await liveOf(dbWith(list(['A'])), 78)
        const gone = full.tree.units.filter(unit => /^uct?:B/.test(unit.identity)).map(unit => unit.key)
        expect(gone.length).toBeGreaterThanOrEqual(2)
        for (const key of gone) {
            expect(without.live.has(key), key).toBe(false)
        }
        for (const key of keysOf(without.tree, 'uc:')) {
            expect(without.live.has(key)).toBe(true)
        }
    })

    test('R: deleting the last conversation leaves a manifest with no conversation page', async () => {
        const full = await liveOf(dbWith(list(['A'])))
        const none = await liveOf(dbWith([]))
        expect(full.tree.manifest.fixed.utilityConversations).toHaveLength(1)
        expect(none.tree.manifest.fixed.utilityConversations).toBeUndefined()
        expect(keysOf(none.tree, 'uc')).toEqual([])
    })
})

function changedOnly(tree: EncodedTree): StoredTree {
    return { manifestKey: tree.manifestKey, manifest: tree.manifest, source: unitMapSource(tree.units.filter(isWrittenUnit)) }
}

function fullOf(tree: EncodedTree, ...trees: EncodedTree[]): StoredTree {
    return { manifestKey: tree.manifestKey, manifest: tree.manifest, source: storeOf(...trees, tree) }
}

function nextTree(previous: EncodedTree, db: Database, seq: number): Promise<EncodedTree> {
    return encodeScoped(
        db,
        { env: seededEnv(seq), lists: fakeLists, seq, createdAt: NOW, previous: previousFrom(previous) },
        { modules: false, characters: new Set<string>() },
    )
}

const firstOf = async (db: Database): Promise<EncodedTree> => encodeWith(db)

function withTurns(ids: string[], edit: (conversations: Obj[]) => void): Database {
    const conversations = list(ids)
    edit(conversations)
    return dbWith(conversations)
}

describe('T10 the fast-forward over a changed conversation list', () => {
    test('R8: advancePrevious takes a peer change to a conversation, an added one and a removed one as the whole tree reads', async () => {
        const first = await firstOf(dbWith(list(['A', 'B'])))
        const changed = withTurns(['A', 'B'], conversations => { (conversations[0].turns as Obj[])[1].content = 'peer edit' })
        const added = dbWith(list(['A', 'B', 'C']))
        const removed = dbWith(list(['A']))
        for (const [label, db] of [['changed', changed], ['added', added], ['removed', removed]] as const) {
            const second = await nextTree(first, db, 2)
            const whole = previousOfTree(fullOf(second, first))
            const advanced = advancePrevious(previousOfTree(fullOf(first)), fullOf(second, first))
            const owned = (identity: string): boolean => /^uc[pt]?:/.test(identity)
            const identitiesOf = (encoding: typeof advanced): string[] => [...encoding.units.keys()].filter(owned).sort()
            expect(identitiesOf(advanced), label).toEqual(identitiesOf(whole))
            for (const identity of identitiesOf(whole)) {
                expect(advanced.units.get(identity), `${label} ${identity}`).toEqual(whole.units.get(identity))
            }
        }
    })

    test('G: advancePrevious refuses a changed page that the read did not bring', async () => {
        const first = await firstOf(dbWith(list(['A', 'B'])))
        const second = await nextTree(first, withTurns(['A', 'B'], conversations => { (conversations[0].turns as Obj[])[1].content = 'peer edit' }), 2)
        const lacking: StoredTree = { manifestKey: second.manifestKey, manifest: second.manifest, source: unitMapSource(second.units.filter(unit => isWrittenUnit(unit) && !unit.identity.startsWith('ucp:'))) }
        expect(() => advancePrevious(previousOfTree(fullOf(first)), lacking)).toThrow(CodecAssembleError)
    })

    test('G: a peer change elsewhere carries every conversation unit over', async () => {
        const first = await firstOf(dbWith(list(['A', 'B'])))
        const db = dbWith(list(['A', 'B']))
        ;((db as unknown as Obj).botPresets as Obj[])[0].temperature = 999
        const second = await nextTree(first, db, 2)
        const advanced = advancePrevious(previousOfTree(fullOf(first)), changedOnly(second))
        const before = previousOfTree(fullOf(first))
        const owned = [...before.units.keys()].filter(identity => /^uc/.test(identity))
        expect(owned.length).toBeGreaterThanOrEqual(5)
        for (const identity of owned) {
            expect(advanced.units.get(identity), identity).toEqual(before.units.get(identity))
        }
    })

    test('R9: the prepare takes a changed page when the host has the conversation seam, parks it as `conversations` without one, and does not park a change elsewhere', async () => {
        const first = await firstOf(dbWith(list(['A', 'B'])))
        const changed = await nextTree(first, withTurns(['A', 'B'], conversations => { (conversations[1].turns as Obj[])[0].content = 'peer' }), 2)
        const run = (target: EncodedTree, seam: boolean) => {
            const db = assembleDatabase(first.manifest, unitMapSource(first.units))
            const { host, state } = testHost()
            if (seam) {
                state.conversations = conversationHostState()
            }
            const old = previousOfTree(fullOf(first))
            const peer = fullOf(target, first)
            return prepareFastForward({
                db, old, target: peer, next: advancePrevious(old, peer),
                host, replyOwners: new Set(), env: defaultKeyEnv, lists: fakeLists,
            })
        }
        expect(run(changed, false)).toEqual({ kind: 'park', reason: 'conversations' })
        expect(run(changed, true).kind).toBe('ready')
        const elsewhere = dbWith(list(['A', 'B']))
        ;((elsewhere as unknown as Obj).botPresets as Obj[])[0].temperature = 999
        const other = run(await nextTree(first, elsewhere, 3), false)
        expect(other.kind === 'park' ? other.reason : other.kind).not.toBe('conversations')
    })
})
