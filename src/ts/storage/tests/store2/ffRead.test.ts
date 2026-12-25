// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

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
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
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

import { assembleDatabase, encodeScoped, isWrittenUnit, previousFrom } from 'src/ts/storage/store2/codec'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { firstCommitKey } from 'src/ts/storage/store2/commitKey'
import { Store2BackendFailureError } from 'src/ts/storage/store2/backend/errors'
import type { Store2Backend } from 'src/ts/storage/store2/backend/types'
import { crc32 } from 'src/ts/storage/blockFrame'
import { advancePrevious } from 'src/ts/storage/store2/fastForward/advancePrevious'
import { readPeerTree } from 'src/ts/storage/store2/fastForward/read'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { encodeUnit, keyOfRef, readUnit, UNIT_TYPE, type Manifest } from 'src/ts/storage/store2/format'
import { chars, parsedKey } from './lineFixtures'
import { ffWorld } from './ffFixtures'
import { bytesOf, encodeWith, fakeLists, seededEnv, storeOf, unitOf, type Obj } from './codecFixtures'
import { conversation, dbWith, turn } from './conversationFixtures'

/** The peer's tree read against the acknowledged encoding: only the changed fixed units and shards are fetched. */

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

async function bootTree(world: Awaited<ReturnType<typeof ffWorld>>) {
    const key = await parsedKey(world.memory)
    const read = await readTreeBytes(world.memory, key.current?.key ?? '')
    if (read.status !== 'ok') {
        throw new Error(`The tree read ${read.status}.`)
    }
    return { old: previousOfTree(read.tree), db: assembleDatabase(read.tree.manifest, read.tree.source) }
}

describe('readPeerTree', () => {
    test('R5 a peer commit reads its manifest and changed units, and advances the encoding without reading entity units', async () => {
        const world = await ffWorld()
        const { old } = await bootTree(world)
        const edited = await world.page.commitEdit((db) => { db.temperature = 31 })
        const key = edited.current?.key ?? ''
        const reads: string[] = []
        const spy: Store2Backend = { ...world.memory, readUnits: async (keys) => { reads.push(...keys); return world.memory.readUnits(keys) }, readCommit: () => world.memory.readCommit() }
        const read = await readPeerTree(spy, key, old)
        expect(read.status).toBe('ok')
        if (read.status !== 'ok') {
            return
        }
        const next = advancePrevious(old, read.tree)
        expect(next.objects?.config?.temperature).toBe(31)
        const entityKeys = [...old.units].filter(([identity]) => identity.startsWith('char:') || identity.startsWith('chat:')).map(([, unit]) => unit.key)
        expect(reads.some(readKey => entityKeys.includes(readKey))).toBe(false)
    })

    test('R5b a commit key that moved while the units were read is `moved`', async () => {
        const world = await ffWorld()
        const { old } = await bootTree(world)
        const first = await world.page.commitEdit((db) => { db.temperature = 31 })
        await world.page.commitEdit((db) => { db.temperature = 32 })
        expect((await readPeerTree(world.memory, first.current?.key ?? '', old)).status).toBe('moved')
    })

    test('R5c a failing store is a retry, a missing changed unit is a structure park', async () => {
        const world = await ffWorld()
        const { old } = await bootTree(world)
        const edited = await world.page.commitEdit((db) => { chars(db)[1].personality = 'edit' })
        const key = edited.current?.key ?? ''
        const failing: Store2Backend = { ...world.memory, readUnits: async () => { throw new Store2BackendFailureError('store down') }, readCommit: () => world.memory.readCommit() }
        expect(await readPeerTree(failing, key, old)).toMatchObject({ status: 'retry' })
        const known = new Set([...old.units.values()].map(unit => unit.key))
        const gaps: Store2Backend = {
            ...world.memory,
            readUnits: async (keys) => {
                const found = await world.memory.readUnits(keys)
                for (const unitKey of [...found.keys()]) {
                    if (unitKey !== key && !known.has(unitKey)) {
                        found.delete(unitKey)
                    }
                }
                return found
            },
            readCommit: () => world.memory.readCommit(),
        }
        expect(await readPeerTree(gaps, key, old)).toMatchObject({ status: 'park', reason: 'structure' })
    })

    test('R5d a key that is not a manifest key is a structure park', async () => {
        const world = await ffWorld()
        const { old } = await bootTree(world)
        expect(await readPeerTree(world.memory, 'not-a-manifest', old)).toMatchObject({ status: 'park', reason: 'structure' })
    })

    test('R5e a changed unit a newer build wrote parks as too-new', async () => {
        const world = await ffWorld()
        const { old } = await bootTree(world)
        const edited = await world.page.commitEdit((db) => { db.temperature = 31 })
        const key = edited.current?.key ?? ''
        const manifestBytes = (await world.memory.readUnits([key])).get(key)
        const manifest = readUnit(manifestBytes as Uint8Array, UNIT_TYPE.manifest)
        const configKey = manifest.status === 'ok' ? keyOfRef((manifest.value.body as Manifest).fixed.config) : ''
        const newer: Store2Backend = {
            ...world.memory,
            readUnits: async (keys) => {
                const found = await world.memory.readUnits(keys)
                const bytes = found.get(configKey)
                if (bytes !== undefined && bytes !== null) {
                    const out = new Uint8Array(bytes)
                    out[4] = 9
                    new DataView(out.buffer, out.byteOffset + 12, 4).setUint32(0, crc32(out.subarray(0, 12)), true)
                    found.set(configKey, out)
                }
                return found
            },
            readCommit: () => world.memory.readCommit(),
        }
        expect(configKey).not.toBe('')
        expect(await readPeerTree(newer, key, old)).toMatchObject({ status: 'park', reason: 'too-new' })
    })
})

/** A peer tree over 66 saved conversations (two pages) in which one conversation of the second page changed. */
async function conversationWorld() {
    const list = (edit: boolean): Obj[] => Array.from({ length: 66 }, (_, index) => {
        const id = `c${index}`
        const changed = edit && index === 65
        return conversation(id, [turn(`${id}1`, 'user', `ask ${id}`), turn(`${id}2`, 'assistant', changed ? 'peer edit' : `answer ${id}`)], changed ? { title: 'peer title' } : {})
    })
    const first = encodeWith(dbWith(list(false)))
    const second = await encodeScoped(
        dbWith(list(true)),
        { env: seededEnv(2), lists: fakeLists, seq: 2, createdAt: 1_700_000_000_000, previous: previousFrom(first) },
        { modules: false, characters: new Set<string>() },
    )
    const backend = createMemoryBackend()
    for (const unit of [...first.units, ...second.units].filter(isWrittenUnit)) {
        await backend.putUnit(unit.key, bytesOf(unit))
    }
    const env = seededEnv(3)
    const commit = firstCommitKey({ current: { key: second.manifestKey, at: env.now() }, staging: null, manifests: [second.manifest] }, env)
    await backend.casCommit((await backend.readCommit()).token, encodeUnit(UNIT_TYPE.commit, commit))
    const old = previousOfTree({ manifestKey: first.manifestKey, manifest: first.manifest, source: storeOf(first) })
    return { first, second, backend, old }
}

describe('readPeerTree over saved conversations', () => {
    test('R5 a changed page list reads every page and the changed records and chunks, never a unit the old encoding holds', async () => {
        const { first, second, backend, old } = await conversationWorld()
        const requested: string[] = []
        const spy: Store2Backend = { ...backend, readUnits: async (keys) => { requested.push(...keys); return backend.readUnits(keys) }, readCommit: () => backend.readCommit() }
        const read = await readPeerTree(spy, second.manifestKey, old)
        expect(read.status).toBe('ok')
        const pages = second.manifest.fixed.utilityConversations ?? []
        expect(pages).toHaveLength(2)
        expect(keyOfRef(pages[0])).toBe(keyOfRef((first.manifest.fixed.utilityConversations ?? [])[0]))
        for (const ref of pages) {
            expect(requested).toContain(keyOfRef(ref))
        }
        const recordKey = unitOf(second, 'uc:c65').key
        const chunkKey = unitOf(second, 'uct:c65:0').key
        expect(requested).toContain(recordKey)
        expect(requested).toContain(chunkKey)
        for (const identity of ['uc:c0', 'uct:c0:0', 'uc:c64', 'uct:c64:0']) {
            expect(requested, identity).not.toContain(unitOf(first, identity).key)
        }
        if (read.status === 'ok') {
            expect(read.tree.source.get(recordKey)).toBeDefined()
            expect(read.tree.source.get(chunkKey)).toBeDefined()
        }
    })

    test('R5 a unit the old encoding names as kept by its own key is not fetched', async () => {
        const { second, backend, old } = await conversationWorld()
        const recordKey = unitOf(second, 'uc:c65').key
        const holder = unitOf(second, 'uc:c65')
        const kept = { ...old, units: new Map([...old.units, [`uck:${recordKey}`, { key: recordKey, type: UNIT_TYPE.utilityConversationRecord, ref: holder.ref }]]) }
        const requested: string[] = []
        const spy: Store2Backend = { ...backend, readUnits: async (keys) => { requested.push(...keys); return backend.readUnits(keys) }, readCommit: () => backend.readCommit() }
        expect(await readPeerTree(spy, second.manifestKey, kept)).toMatchObject({ status: 'ok' })
        expect(requested).not.toContain(recordKey)
    })

    test('R5 a page list that did not change reads no conversation unit', async () => {
        const world = await ffWorld()
        const { old } = await bootTree(world)
        const edited = await world.page.commitEdit((db) => { db.temperature = 31 })
        const requested: string[] = []
        const spy: Store2Backend = { ...world.memory, readUnits: async (keys) => { requested.push(...keys); return world.memory.readUnits(keys) }, readCommit: () => world.memory.readCommit() }
        expect(await readPeerTree(spy, edited.current?.key ?? '', old)).toMatchObject({ status: 'ok' })
        expect(requested.filter(key => [...old.units.entries()].some(([identity, unit]) => unit.key === key && identity.startsWith('uc')))).toEqual([])
    })

    test('U-R2 SU2 a boot base without X\'s record: a peer change elsewhere reads, and never requests the units the page\'s placeholders name', async () => {
        const { first, second, backend } = await conversationWorld()
        const recordKey = unitOf(first, 'uc:c0').key
        const chunkKey = unitOf(first, 'uct:c0:0').key
        const boot = previousOfTree({ manifestKey: first.manifestKey, manifest: first.manifest, source: { get: key => key === recordKey ? undefined : storeOf(first).get(key) } })
        expect(boot.units.has('uc:c0')).toBe(false)
        const requested: string[] = []
        const lacking: Store2Backend = {
            ...backend,
            readUnits: async (keys) => {
                requested.push(...keys)
                const found = await backend.readUnits(keys)
                found.delete(recordKey)
                return found
            },
            readCommit: () => backend.readCommit(),
        }
        const read = await readPeerTree(lacking, second.manifestKey, boot, new Set([recordKey, chunkKey]))
        expect(read.status).toBe('ok')
        expect(requested).not.toContain(recordKey)
        expect(requested).not.toContain(chunkKey)
        expect(requested).toContain(unitOf(second, 'uc:c65').key)
        // Compatibility guard (also true before the change): a read that names nothing held asks for the record and parks on its absence.
        expect(await readPeerTree(lacking, second.manifestKey, boot)).toMatchObject({ status: 'park', reason: 'structure' })
    })

    test('R5 a changed record the store lacks is a structure park, a damaged chunk too', async () => {
        const { second, backend, old } = await conversationWorld()
        const recordKey = unitOf(second, 'uc:c65').key
        const chunkKey = unitOf(second, 'uct:c65:0').key
        const lacking: Store2Backend = {
            ...backend,
            readUnits: async (keys) => {
                const found = await backend.readUnits(keys)
                found.delete(recordKey)
                return found
            },
            readCommit: () => backend.readCommit(),
        }
        expect(await readPeerTree(lacking, second.manifestKey, old)).toMatchObject({ status: 'park', reason: 'structure' })
        const damaged: Store2Backend = {
            ...backend,
            readUnits: async (keys) => {
                const found = await backend.readUnits(keys)
                const bytes = found.get(chunkKey)
                if (bytes !== undefined && bytes !== null) {
                    const out = new Uint8Array(bytes)
                    out[out.length - 1] ^= 0xFF
                    found.set(chunkKey, out)
                }
                return found
            },
            readCommit: () => backend.readCommit(),
        }
        expect(await readPeerTree(damaged, second.manifestKey, old)).toMatchObject({ status: 'park', reason: 'structure' })
    })
})

describe('readPeerTree over workspaces', () => {
    const fileOf = (id: string, text: string): Obj => ({ id, path: `${id}.md`, text, size: new TextEncoder().encode(text).length, mtime: 5 })

    /** A booted tree with two workspaces, then a peer commit that changes one file of the first. */
    async function workspaceWorld() {
        const world = await ffWorld()
        await world.page.commitEdit((db) => {
            (db as unknown as Obj).utilityWorkspaces = [
                { id: 'w1', name: 'First', createdAt: 1, files: [fileOf('f1', 'one'), fileOf('f2', 'two')] },
                { id: 'w2', name: 'Second', createdAt: 2, files: [fileOf('f3', 'three')] },
            ]
        })
        const { old } = await bootTree(world)
        const edited = await world.page.commitEdit((db) => {
            (db as unknown as { utilityWorkspaces: { files: Obj[] }[] }).utilityWorkspaces[0].files[1] = fileOf('f2', 'peer edit')
        })
        const key = edited.current?.key ?? ''
        const peer = await readTreeBytes(world.memory, key)
        if (peer.status !== 'ok') {
            throw new Error(`The peer tree read ${peer.status}.`)
        }
        const units = previousOfTree(peer.tree).units
        const keyOf = (identity: string): string => units.get(identity)?.key ?? ''
        return { world, old, key, keyOf }
    }

    /** The store with `change` applied to the bytes of the unit under `target`. */
    function altered(world: Awaited<ReturnType<typeof ffWorld>>, target: string, change: (bytes: Uint8Array) => Uint8Array | null): Store2Backend {
        return {
            ...world.memory,
            readUnits: async (keys) => {
                const found = await world.memory.readUnits(keys)
                const bytes = found.get(target)
                if (bytes !== undefined && bytes !== null) {
                    found.set(target, change(new Uint8Array(bytes)))
                }
                return found
            },
            readCommit: () => world.memory.readCommit(),
        }
    }

    test('W-R2 the changed record and the changed file are fetched and no unchanged one', async () => {
        const { world, old, key, keyOf } = await workspaceWorld()
        const requested: string[] = []
        const spy: Store2Backend = { ...world.memory, readUnits: async (keys) => { requested.push(...keys); return world.memory.readUnits(keys) }, readCommit: () => world.memory.readCommit() }
        const read = await readPeerTree(spy, key, old)
        expect(read.status).toBe('ok')
        expect(requested).toContain(keyOf('ws:w1'))
        expect(requested).toContain(keyOf('wsf:w1:f2'))
        for (const identity of ['ws:w2', 'wsf:w1:f1', 'wsf:w2:f3']) {
            expect(requested, identity).not.toContain(keyOf(identity))
        }
        if (read.status === 'ok') {
            expect(read.tree.source.get(keyOf('ws:w1'))).toBeDefined()
            expect(read.tree.source.get(keyOf('wsf:w1:f2'))).toBeDefined()
        }
    })

    test('W-R2 a changed file that is missing or damaged, and a record a newer build wrote, each park', async () => {
        const { world, old, key, keyOf } = await workspaceWorld()
        expect(await readPeerTree(altered(world, keyOf('wsf:w1:f2'), () => null), key, old)).toMatchObject({ status: 'park', reason: 'structure' })
        const damaged = altered(world, keyOf('wsf:w1:f2'), (bytes) => { bytes[bytes.length - 1] ^= 0xff; return bytes })
        expect(await readPeerTree(damaged, key, old)).toMatchObject({ status: 'park', reason: 'structure' })
        const newer = altered(world, keyOf('ws:w1'), (bytes) => {
            bytes[4] = 9
            new DataView(bytes.buffer, bytes.byteOffset + 12, 4).setUint32(0, crc32(bytes.subarray(0, 12)), true)
            return bytes
        })
        expect(await readPeerTree(newer, key, old)).toMatchObject({ status: 'park', reason: 'too-new' })
    })
})
