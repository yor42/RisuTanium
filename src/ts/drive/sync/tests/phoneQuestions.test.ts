// @vitest-environment node
/**
 * The question about lost keys that a phone's upload asks before it writes anything. The unlock step and both handlers are
 * stand-ins injected as dependencies, so these run over the real push, portable build and stores. Made-up keys only.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { decodeFrame, type Manifest } from 'src/ts/storage/store2/format'
import { damagedFrame } from 'src/ts/storage/tests/store2/rtbFixtures'
import { id32ToText, oidOf } from '../objectIds'
import { KIND_LEAF } from '../portable'
import { clearLandedPageForTests } from '../pullCommit'
import {
    configOf, connectionOf, CONN_KEY, editConfig, fakePhone, firstPresetKey, killKey, phoneWithKeys, pullOnB, runPhone,
    summaryOf, syncPhone, wrapAll, type FakePhone,
} from './phoneWorld'
import {
    askOfResult, cutSync, editPreset, folderSnapshot, mineAnswer, syncedWorld, useAnswer, type RunWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => { clearLandedPageForTests() })

const NAME_1 = 'Name of conn-1'
const NAME_2 = 'Name of conn-2'
const ASKED_1 = `keys:${NAME_1}`

async function phoneSynced(): Promise<{ world: RunWorld, phone: FakePhone }> {
    const world = await syncedWorld()
    const phone = fakePhone()
    await phoneWithKeys(world, phone)
    return { world, phone }
}

async function uploadAnyway(world: RunWorld, phone: FakePhone): Promise<string> {
    await killKey(world.a.backend, phone, 'conn-1')
    const result = await runPhone(world, phone)
    if (result.kind !== 'done' || result.did.action !== 'pushed') {
        throw new Error(`The upload ended ${summaryOf(result)}.`)
    }
    return world.native.record?.base?.snapId as string
}

const begins = (world: RunWorld): number => world.native.log.filter(name => name === 'pushBegin').length

/** A Sync by the phone that finds another PC's upload and its own change: the state the question about both sides is in. */
async function divergedFromDeadKey(world: RunWorld, phone: FakePhone): Promise<string> {
    await editPreset(world.a.backend, 'from the phone')
    expect(await syncPhone(world, phone)).toBe('done:pushed')
    const uploaded = world.native.record?.base?.snapId as string
    const target = await world.pushOnB(async b => {
        await pullOnB(world, uploaded)
        await editPreset(b.backend, 'from the PC')
    })
    await killKey(world.a.backend, phone, 'conn-1')
    return target
}

/** The oid the base root gives its settings object. */
function baseConfigOid(world: RunWorld, snapId: string): string {
    const root = JSON.parse(new TextDecoder().decode(world.native.roots.get(snapId)!.plain!)) as { manifest: { oid: string } }
    const frame = decodeFrame(world.native.objects.get(root.manifest.oid)!.plain)
    if (frame.status !== 'ok') {
        throw new Error('The base manifest does not parse.')
    }
    return (JSON.parse(new TextDecoder().decode(frame.payload)) as Manifest).fixed.config[0]
}

describe('a phone asks before an upload empties keys', () => {
    test('cancel names the connection, writes nothing and begins no push', async () => {
        const { world, phone } = await phoneSynced()
        await killKey(world.a.backend, phone, 'conn-1')
        phone.answers.keys = 'cancel'
        const before = folderSnapshot(world)
        world.native.log.length = 0
        expect(await syncPhone(world, phone)).toBe('declined')
        expect(phone.calls).toEqual([ASKED_1])
        expect(folderSnapshot(world)).toEqual(before)
        expect(begins(world)).toBe(0)
    })

    test('cancel of a choice to publish leaves no choice recorded and the next Sync asks again', async () => {
        const { world, phone } = await phoneSynced()
        const target = await world.advanceB('from the PC')
        await killKey(world.a.backend, phone, 'conn-1')
        const ask = askOfResult(await runPhone(world, phone))
        expect(ask.case).toBe('diverged')
        phone.answers.keys = 'cancel'
        world.native.log.length = 0
        expect(await syncPhone(world, phone, mineAnswer(ask))).toBe('declined')
        expect(phone.calls).toEqual([ASKED_1])
        expect(begins(world)).toBe(0)
        expect(world.native.record?.pending ?? null).toBeNull()
        expect(await syncPhone(world, phone)).toBe('ask:diverged')
        expect(target).not.toBe(world.native.record?.base?.snapId)
    })

    test('cancel of a choice that was recorded before takes it back', async () => {
        const { world, phone } = await phoneSynced()
        await world.advanceB('from the PC')
        await killKey(world.a.backend, phone, 'conn-1')
        const ask = askOfResult(await runPhone(world, phone))
        await cutSync(world, 'before:pushPublishRoot', mineAnswer(ask), { phone: phone.phone })
        expect((world.native.record?.pending as { choice?: unknown } | null)?.choice).not.toBeNull()
        phone.answers.keys = 'cancel'
        expect(await syncPhone(world, phone)).toBe('declined')
        expect((world.native.record?.pending as { choice?: unknown } | null)?.choice ?? null).toBeNull()
    })

    test('upload anyway sends an empty key and the later Syncs do not ask again', async () => {
        const { world, phone } = await phoneSynced()
        await uploadAnyway(world, phone)
        expect(phone.calls).toEqual([ASKED_1])
        const plains = [...world.native.objects.values()].map(held => new TextDecoder().decode(held.plain ?? new Uint8Array(0)))
        const settings = plains.filter(text => text.includes('"name":"Name of conn-1"'))
        expect(settings.some(text => text.includes('"key":""'))).toBe(true)
        expect(await syncPhone(world, phone)).toBe('done:unchanged')
        await editPreset(world.a.backend, 'a later edit')
        expect(await syncPhone(world, phone)).toBe('done:pushed')
        expect(phone.calls).toEqual([ASKED_1])
    })

    test('a choice publish asks although the base already holds the key empty', async () => {
        const { world, phone } = await phoneSynced()
        const uploaded = await uploadAnyway(world, phone)
        await world.pushOnB(async b => {
            await pullOnB(world, uploaded)
            await editPreset(b.backend, 'from the PC')
        })
        await editPreset(world.a.backend, 'from the phone')
        const ask = askOfResult(await runPhone(world, phone))
        expect(ask.case).toBe('diverged')
        phone.calls.length = 0
        expect(await syncPhone(world, phone, mineAnswer(ask))).toBe('done:pushed')
        expect(phone.calls).toEqual([ASKED_1])
    })

    test('an unreadable base asks again about a key it may already hold empty', async () => {
        const { world, phone } = await phoneSynced()
        const uploaded = await uploadAnyway(world, phone)
        world.native.damaged.add(baseConfigOid(world, uploaded))
        await editPreset(world.a.backend, 'a later edit')
        phone.calls.length = 0
        expect(await syncPhone(world, phone)).toBe('done:pushed')
        expect(phone.calls).toEqual([ASKED_1])
    })

    test('a second dead key is named alone', async () => {
        const world = await syncedWorld()
        const phone = fakePhone()
        await world.pushOnB(async b => {
            await editConfig(b.backend, f => { f.connections = [connectionOf('conn-1', CONN_KEY), connectionOf('conn-2', 'made-up-key-two')] })
        })
        expect(await syncPhone(world, phone)).toBe('done:pulled')
        await wrapAll(world.a.backend, phone)
        await uploadAnyway(world, phone)
        await killKey(world.a.backend, phone, 'conn-2')
        phone.calls.length = 0
        expect(await syncPhone(world, phone)).toBe('done:pushed')
        expect(phone.calls).toEqual([`keys:${NAME_2}`])
    })

    test('a dead key of a connection the last sync does not have is named', async () => {
        const { world, phone } = await phoneSynced()
        await editConfig(world.a.backend, f => { f.connections!.push(connectionOf('conn-7', '', { keyWrapped: 'ENVELOPE-dead' })) })
        expect(await syncPhone(world, phone)).toBe('done:pushed')
        expect(phone.calls).toEqual(['keys:Name of conn-7'])
    })

    test('it is asked once although a leaf that does not seal rebuilds the tree', async () => {
        const { world, phone } = await phoneSynced()
        await editPreset(world.a.backend, 'uploaded once, so that the table holds it')
        expect(await syncPhone(world, phone)).toBe('done:pushed')
        const key = await firstPresetKey(world.a.backend)
        const bytes = (await world.a.backend.readUnits([key])).get(key) as Uint8Array
        // The folder loses the leaf and the store's copy goes bad behind the Ref the table vouches for.
        expect(world.native.objects.delete(id32ToText(oidOf(world.a.kId, KIND_LEAF, bytes)))).toBe(true)
        world.a.backend.poke(key, damagedFrame(bytes))
        await killKey(world.a.backend, phone, 'conn-1')
        world.native.log.length = 0
        expect(await syncPhone(world, phone)).toBe('done:pushed')
        expect(begins(world)).toBe(2)
        expect(phone.calls.filter(call => call.startsWith('keys:'))).toEqual([ASKED_1])
    })

    test('a key that dies after the last sync, with a moved folder, brings the both-sides question: the folder data lands with no further question', async () => {
        const { world, phone } = await phoneSynced()
        const target = await divergedFromDeadKey(world, phone)
        const ask = askOfResult(await runPhone(world, phone))
        expect(ask.case).toBe('diverged')
        expect(phone.calls).toEqual([])
        expect(await syncPhone(world, phone, useAnswer(ask, target))).toBe('done:pulled')
        expect(phone.calls).toEqual([])
        const carrier = (await configOf(world.a.backend)).f.connections![0]
        expect(carrier.key).toBe(CONN_KEY)
        expect(carrier.keyWrapped).toBeUndefined()
    })

    test('and the phone data brings the question, whose cancel leaves the folder as it was', async () => {
        const { world, phone } = await phoneSynced()
        await divergedFromDeadKey(world, phone)
        const ask = askOfResult(await runPhone(world, phone))
        phone.answers.keys = 'cancel'
        const before = folderSnapshot(world)
        expect(await syncPhone(world, phone, mineAnswer(ask))).toBe('declined')
        expect(phone.calls).toEqual([ASKED_1])
        expect(folderSnapshot(world)).toEqual(before)
    })

    test('a sync that already holds the key empty is followed by a PC upload with no question (guard)', async () => {
        const { world, phone } = await phoneSynced()
        const uploaded = await uploadAnyway(world, phone)
        await world.pushOnB(async b => {
            await pullOnB(world, uploaded)
            await editPreset(b.backend, 'from the PC')
        })
        const before = [...phone.calls]
        expect(await syncPhone(world, phone)).toBe('done:pulled')
        expect(phone.calls).toEqual(before)
    })
})
