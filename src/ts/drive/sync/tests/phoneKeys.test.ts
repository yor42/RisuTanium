// @vitest-environment node
/**
 * What a phone's upload holds of its settings: the keys unlocked, never an envelope. The unlock step is a stand-in
 * injected as a dependency, so these run over the real push, portable build and stores. Made-up keys only.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { decodeFrame, keyOfTail, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { rtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { id32ToText } from '../objectIds'
import { buildPortable, type FolderKeys } from '../portable'
import { clearLandedPageForTests } from '../pullCommit'
import { restoreSignal } from '../syncTable'
import {
    connectionOf, CONN_KEY, configOf, editConfig, fakePhone, MCP_KEY, phoneWithKeys, serverWith, syncPhone, wrapAll,
} from './phoneWorld'
import {
    folderSnapshot, NAMED_BYTES, NAMED_KEY, profileWith, publishedOf, pushWorld, syncedWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => { clearLandedPageForTests() })

const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

async function phonePush(phone = fakePhone()) {
    const profile = await profileWith([NAMED_KEY])
    const world = await pushWorld(await profile.open(), { phone: phone.phone })
    world.native.assets.set(NAMED_KEY, NAMED_BYTES)
    await editConfig(world.backend, f => {
        f.connections = [connectionOf('conn-1', CONN_KEY)]
        f.utilityMcpServers = [serverWith(MCP_KEY)]
    })
    await wrapAll(world.backend, phone)
    return { world, phone }
}

describe('a phone upload', () => {
    test('holds the keys unlocked, no envelope, and counts the bytes it sealed', async () => {
        const { world } = await phonePush()
        const published = publishedOf(await world.run())
        const plains = [...world.native.objects.values()].flatMap(held => (held.plain === null ? [] : [textOf(held.plain)]))
        expect(plains.filter(text => text.includes('ENVELOPE-'))).toEqual([])
        const config = plains.filter(text => text.includes(CONN_KEY))
        expect(config).toHaveLength(1)
        expect(config[0]).toContain(MCP_KEY)

        const lengths = published.closure.map(oid => world.native.objects.get(id32ToText(oid))?.plain?.length ?? 0)
        expect(published.root.counts.bytes).toBe(lengths.reduce((sum, length) => sum + length, 0))
        // The control: the stored unit holds envelopes, so its length differs from the unlocked frame's.
        const stored = (await configOf(world.backend)).stored
        const sealed = [...world.native.objects.values()].find(held => held.plain !== null && textOf(held.plain).includes(CONN_KEY))
        expect(sealed!.plain!.length).not.toBe(stored[1])
    })

    test('wrapping the same key again changes nothing', async () => {
        const world = await syncedWorld()
        const phone = fakePhone()
        await phoneWithKeys(world, phone)
        expect(await syncPhone(world, phone)).toBe('done:unchanged')
        await editConfig(world.a.backend, f => {
            const carrier = f.connections![0]
            phone.vault.set('ENVELOPE-again', CONN_KEY)
            carrier.keyWrapped = 'ENVELOPE-again'
        })
        const before = folderSnapshot(world)
        expect(await syncPhone(world, phone)).toBe('done:unchanged')
        expect(folderSnapshot(world)).toEqual(before)
    })

    test('a vault that gives no answer stops the push and writes nothing', async () => {
        const { world, phone } = await phonePush()
        phone.locked = true
        const result = await world.run()
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'keys-locked' } })
        expect(world.native.objects.size).toBe(0)
        expect(world.native.roots.size).toBe(0)
    })

    test('a vault that gives no answer stops a Sync and leaves the folder and the record', async () => {
        const world = await syncedWorld()
        const phone = fakePhone()
        await phoneWithKeys(world, phone)
        phone.locked = true
        const before = folderSnapshot(world)
        expect(await syncPhone(world, phone)).toBe('stop:keys-locked')
        expect(folderSnapshot(world)).toEqual(before)
    })
})

describe('the settings leaf in the portable build', () => {
    const K_ID = new Uint8Array(32).map((_, i) => i + 1)
    const unchanged: FolderKeys = { unlock: async () => ({ kind: 'unchanged' }) }
    const unlocked: FolderKeys = {
        unlock: async body => ({ kind: 'unlocked', body: { ...body, f: { ...(body.f as object), extra: 'x' } }, lost: [{ id: 'conn-9', name: 'Nine' }] }),
    }

    test('stays out of the table, `eligible` and `hits`, and an older table that holds it raises no restore stop', async () => {
        const world = await rtbWorld({ layout: 1 })
        const tail = world.keysOfType(UNIT_TYPE.configRoot)[0].slice('store2/'.length)
        const backend = await world.open()
        const plain = await buildPortable({ backend, kId: K_ID, table: null })
        expect(plain.table.has(tail)).toBe(true)
        expect(plain.lost).toEqual([])
        const older = await buildPortable({ backend, kId: K_ID, table: plain.table })
        const next = await buildPortable({ backend, kId: K_ID, table: plain.table, keys: unchanged })

        expect(next.table.has(tail)).toBe(false)
        expect(next.eligible).toBe(older.eligible - 1)
        expect(next.hits).toBe(older.hits - 1)
        expect(restoreSignal({ table: plain.table, eligible: next.eligible, hits: next.hits })).toBe(false)
        expect(id32ToText(next.manifestOid)).toBe(id32ToText(older.manifestOid))
        const sources = [...next.sources.values()].filter(source => source.kind === 'leaf' && source.tail === tail)
        expect(sources).toHaveLength(1)
    })

    test('an unlocked settings unit has its own frame, and keeps the stored Ref of the unit it came from', async () => {
        const world = await rtbWorld({ layout: 1 })
        const key = world.keysOfType(UNIT_TYPE.configRoot)[0]
        const tail = key.slice('store2/'.length)
        const stored = world.store.get(keyOfTail(tail)) as Uint8Array
        const result = await buildPortable({ backend: await world.open(), kId: K_ID, table: null, keys: unlocked })
        expect(result.lost).toEqual([{ id: 'conn-9', name: 'Nine' }])
        const source = [...result.sources.values()].find(found => found.kind === 'unlocked')
        expect(source).toMatchObject({ kind: 'unlocked', tail, bytes: stored.length })
        if (source?.kind !== 'unlocked') {
            throw new Error('No unlocked source.')
        }
        expect(source.frame.length).not.toBe(stored.length)
        const decoded = decodeFrame(source.frame)
        if (decoded.status !== 'ok') {
            throw new Error('The unlocked frame does not decode.')
        }
        expect(decoded.type).toBe(UNIT_TYPE.configRoot)
        expect(JSON.parse(textOf(decoded.payload)).f.extra).toBe('x')
        expect(result.table.has(tail)).toBe(false)
    })
})
