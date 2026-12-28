// @vitest-environment node
/**
 * The question about left-out items that a phone's upload asks when the sync it replaces may hold them. The handlers are
 * stand-ins injected as dependencies; the push, the portable build and the stores are the real ones. Synthetic data only.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { keyOfTail, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { rowId } from 'src/ts/storage/store2/rtb/rows'
import { conversationUnitsOf, damagedFrame, rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { IRIS_STORE } from '../../rtb/sideStoreConfig'
import { assetBucketOf } from '../buckets'
import { id32ToText, oidOf } from '../objectIds'
import { KIND_LEAF } from '../portable'
import { clearLandedPageForTests } from '../pullCommit'
import {
    editConfig, editManifest, fakePhone, firstPresetKey, runPhone, syncPhone, connectionOf, type FakePhone,
} from './phoneWorld'
import {
    addInlay, askOfResult, editPreset, folderSnapshot, LITERAL_BYTES, LITERAL_KEY, mineAnswer, NAMED_BYTES, NAMED_KEY,
    profileWith, publishedOf, pushWorld, PULL_INLAY_ID, rootOf, runWorld, syncedWorld, type PushWorld, type RunWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => { clearLandedPageForTests() })

async function phoneSynced(): Promise<{ world: RunWorld, phone: FakePhone }> {
    return { world: await syncedWorld(), phone: fakePhone() }
}

/** The listing names `key` although its file cannot be read. */
function listUnreadable(push: PushWorld, key: string): void {
    const listing = push.deps.assets.listSized.bind(push.deps.assets)
    push.deps.assets.listSized = async () => [...(await listing()).filter(item => item.key !== key), { key, size: 3 }]
    push.native.assets.delete(key)
}

/** The first task preset of the phone gets a new unit whose file cannot be read. */
async function damageNewPreset(backend: RunWorld['a']['backend']): Promise<string> {
    await editPreset(backend, 'edited on the phone')
    const key = await firstPresetKey(backend)
    backend.poke(key, damagedFrame((await backend.readUnits([key])).get(key) as Uint8Array))
    return key
}

async function changeSide(world: PushWorld): Promise<void> {
    world.sides.forage(IRIS_STORE).data.set('k', { v: 'changed on the phone' })
}

const itemsAsked = (phone: FakePhone): Array<{ kind: string, ref: string }> => (
    phone.left.flat().map(({ kind, ref }) => ({ kind, ref }))
)

describe('a phone asks before a sync leaves out what the last one may hold', () => {
    test('an edited preset that cannot be read: cancel keeps the pending push and its packs, continue publishes, then nothing', async () => {
        const { world, phone } = await phoneSynced()
        const key = await damageNewPreset(world.a.backend)
        await changeSide(world.a)
        world.native.packObjects = 1
        phone.answers.left = 'cancel'
        const roots = world.native.roots.size
        world.native.log.length = 0
        expect(await syncPhone(world, phone)).toBe('stop:canceled')
        expect(itemsAsked(phone)).toEqual([{ kind: 'unit', ref: expect.stringContaining(key.slice('store2/'.length)) }])
        expect(world.native.roots.size).toBe(roots)
        expect(world.native.log).not.toContain('pushPublishRoot')
        expect(world.native.record?.pending?.kind).toBe('push')
        expect(world.native.pendingOids.size).toBeGreaterThan(0)

        phone.answers.left = 'continue'
        expect(await syncPhone(world, phone)).toBe('done:pushed')
        phone.left.length = 0
        expect(await syncPhone(world, phone)).toBe('done:unchanged')
        expect(phone.left).toEqual([])
    })

    const unitsOfRtb = {
        'an alternative reply': (store: RtbWorld) => ({ key: store.keysOfType(UNIT_TYPE.chatAlt)[0], ref: undefined as string | undefined }),
        'a saved conversation': (store: RtbWorld) => {
            const conversation = conversationUnitsOf(store)[0]
            return { key: conversation.chunkKeys[0], ref: conversation.id }
        },
    }

    test.each(Object.keys(unitsOfRtb) as Array<keyof typeof unitsOfRtb>)('%s that must be sealed again and is damaged asks', async name => {
        const store = await rtbWorld({ layout: 1 })
        const phone = fakePhone()
        const push = await pushWorld(await store.open(), { phone: phone.phone })
        publishedOf(await push.run())
        push.native.restart()
        const { key, ref } = unitsOfRtb[name](store)
        const bytes = store.store.get(key) as Uint8Array
        expect(push.native.objects.delete(id32ToText(oidOf(push.kId, KIND_LEAF, bytes)))).toBe(true)
        push.backend.poke(key, damagedFrame(bytes))
        await changeSide(push)
        push.native.log.length = 0
        publishedOf(await push.run())
        expect(push.native.log.filter(command => command === 'pushBegin')).toHaveLength(2)
        expect(itemsAsked(phone)).toEqual([{ kind: 'unit', ref: ref ?? expect.stringContaining(key.slice('store2/'.length)) }])
    })

    const mutables: Record<string, { item: (world: RunWorld) => { kind: string, ref: string }, lose: (world: RunWorld) => Promise<void> }> = {
        'a hash-named asset': {
            item: () => ({ kind: 'asset', ref: NAMED_KEY }),
            lose: async world => {
                expect(world.native.objects.delete(assetEntry(world, NAMED_KEY))).toBe(true)
                world.native.assets.set(NAMED_KEY, NAMED_BYTES.map(byte => byte ^ 0xff))
                await editPreset(world.a.backend, 'another change')
            },
        },
        'a literal asset that cannot be read': {
            item: () => ({ kind: 'asset', ref: LITERAL_KEY }),
            lose: async world => { listUnreadable(world.a, LITERAL_KEY) },
        },
        'a literal asset that is in the bucket but not in the folder': {
            item: () => ({ kind: 'asset', ref: LITERAL_KEY }),
            lose: async world => {
                expect(world.native.objects.delete(assetEntry(world, LITERAL_KEY))).toBe(true)
                listUnreadable(world.a, LITERAL_KEY)
            },
        },
        'a literal asset whose bucket cannot be read': {
            item: () => ({ kind: 'asset', ref: LITERAL_KEY }),
            lose: async world => {
                world.native.damaged.add(world.root.assets[assetBucketOf(LITERAL_KEY)])
                listUnreadable(world.a, LITERAL_KEY)
            },
        },
        'an inlay': {
            item: () => ({ kind: 'inlay', ref: PULL_INLAY_ID }),
            lose: async world => {
                world.a.inlayStore.failRead = key => key.startsWith('inlays/b-') ? new Error('unreadable') : null
            },
        },
        'device data': {
            item: () => ({ kind: 'side', ref: 'side.iris' }),
            lose: async world => {
                expect(world.native.objects.delete(world.root.side['side.iris'])).toBe(true)
                world.a.sides.forage(IRIS_STORE).failKeys = true
            },
        },
    }

    /** The oid text the base root's bucket gives `key`. */
    function assetEntry(world: RunWorld, key: string): string {
        const rows = JSON.parse(new TextDecoder().decode(world.native.objects.get(world.root.assets[assetBucketOf(key)])!.plain)) as Array<[string, string, number]>
        const found = rows.find(row => row[0] === key)
        if (found === undefined) {
            throw new Error(`The base lists no ${key}.`)
        }
        return found[1]
    }

    test.each(Object.keys(mutables))('%s asks', async name => {
        const { world, phone } = await phoneSynced()
        await mutables[name].lose(world)
        expect(await syncPhone(world, phone)).toBe('done:pushed')
        expect(itemsAsked(phone)).toEqual([mutables[name].item(world)])
    })

    test('what was deleted asks nothing', async () => {
        const { world, phone } = await phoneSynced()
        await editManifest(world.a.backend, body => ({ ...body, fixed: { ...body.fixed, taskPresets: (body.fixed.taskPresets ?? []).slice(1) } }))
        world.native.assets.delete(LITERAL_KEY)
        expect(await syncPhone(world, phone)).toBe('done:pushed')
        expect(phone.left).toEqual([])
    })

    test('a deleted saved conversation asks nothing', async () => {
        const store = await rtbWorld({ layout: 1 })
        const phone = fakePhone()
        const push = await pushWorld(await store.open(), { phone: phone.phone })
        publishedOf(await push.run())
        push.native.restart()
        await editManifest(push.backend, body => ({ ...body, fixed: { ...body.fixed, utilityConversations: [] } }))
        publishedOf(await push.run())
        expect(phone.left).toEqual([])
    })

    test('a new asset the last sync lacks, and device data it lacks, ask nothing', async () => {
        const store = await profileWith()
        const phone = fakePhone()
        const push = await pushWorld(await store.open(), { phone: phone.phone })
        push.native.assets.set(NAMED_KEY, NAMED_BYTES)
        push.sides.forage(IRIS_STORE).failKeys = true
        publishedOf(await push.run())
        push.native.restart()
        listUnreadable(push, LITERAL_KEY)
        await editPreset(push.backend, 'another change')
        const second = publishedOf(await push.run())
        expect(rootOf(push, second.snapId).omitted.counts.map(count => count.kind)).toEqual(['asset', 'side'])
        expect(phone.left).toEqual([])
    })

    test('an item the last sync already lists as left out asks nothing, and an empty folder asks nothing', async () => {
        const store = await profileWith()
        const tail = [...(store.refsByRow.get(rowId({ type: UNIT_TYPE.manifest, path: 'fixed.taskPresets[]' })) ?? [])][0]
        const key = keyOfTail(tail)
        const phone = fakePhone()
        const push = await pushWorld(await store.open(new Map([[key, damagedFrame(store.store.get(key) as Uint8Array)]])), { phone: phone.phone })
        push.native.assets.set(NAMED_KEY, NAMED_BYTES)
        push.native.assets.set(LITERAL_KEY, LITERAL_BYTES)
        const first = publishedOf(await push.run())
        expect(rootOf(push, first.snapId).omitted.counts).toEqual([{ kind: 'unit', reason: 'unreadable', count: 1 }])
        push.native.restart()
        await changeSide(push)
        publishedOf(await push.run())
        expect(phone.left).toEqual([])
    })

    test('a second unit that goes bad asks although the last sync already lists another one', async () => {
        const store = await rtbWorld({ layout: 1 })
        const phone = fakePhone()
        const push = await pushWorld(await store.open(), { phone: phone.phone })
        const damage = (key: string): void => push.backend.poke(key, damagedFrame(store.store.get(key) as Uint8Array))
        damage(store.keysOfType(UNIT_TYPE.chatAlt)[0])
        const first = publishedOf(await push.run())
        expect(rootOf(push, first.snapId).omitted.counts).toEqual([{ kind: 'unit', reason: 'unreadable', count: 1 }])
        push.native.restart()
        const conversation = conversationUnitsOf(store)[0]
        const bytes = store.store.get(conversation.chunkKeys[0]) as Uint8Array
        expect(push.native.objects.delete(id32ToText(oidOf(push.kId, KIND_LEAF, bytes)))).toBe(true)
        damage(conversation.chunkKeys[0])
        await changeSide(push)
        publishedOf(await push.run())
        expect(itemsAsked(phone)).toEqual([{ kind: 'unit', ref: conversation.id }])
    })

    test('a choice publish asks about an item only the last sync of this phone holds', async () => {
        const { world, phone } = await phoneSynced()
        await world.pushOnB(async b => {
            b.native.assets.delete(LITERAL_KEY)
            await editPreset(b.backend, 'from the PC')
        })
        listUnreadable(world.a, LITERAL_KEY)
        await editPreset(world.a.backend, 'from the phone')
        const ask = askOfResult(await runPhone(world, phone))
        expect(ask.case).toBe('diverged')
        expect(await syncPhone(world, phone, mineAnswer(ask))).toBe('done:pushed')
        expect(itemsAsked(phone)).toEqual([{ kind: 'asset', ref: LITERAL_KEY }])
    })

    test('a last sync that is gone from the folder counts as not known and asks', async () => {
        const { world, phone } = await phoneSynced()
        world.a.inlayStore.failRead = key => key.startsWith('inlays/b-') ? new Error('unreadable') : null
        await editPreset(world.a.backend, 'from the phone')
        expect(world.native.roots.delete(world.native.record?.base?.snapId as string)).toBe(true)
        const ask = askOfResult(await runPhone(world, phone))
        expect(phone.left).toEqual([])
        expect(await syncPhone(world, phone, mineAnswer(ask))).toBe('done:pushed')
        expect(itemsAsked(phone)).toEqual([{ kind: 'inlay', ref: PULL_INLAY_ID }])
    })

    test('a choice publish asks about an item only another tip holds', async () => {
        const world = await runWorld({ targetInlay: null })
        expect((await world.pull()).kind).toBe('pulled')
        clearLandedPageForTests()
        const phone = fakePhone()
        await world.pushOnB(async b => {
            await addInlay(b, PULL_INLAY_ID, 'from the PC')
            await editPreset(b.backend, 'from the PC')
        })
        await addInlay(world.a, PULL_INLAY_ID, 'on the phone')
        world.a.inlayStore.failRead = key => key.startsWith('inlays/b-') ? new Error('unreadable') : null
        await editPreset(world.a.backend, 'from the phone')
        const ask = askOfResult(await runPhone(world, phone))
        expect(ask.case).toBe('diverged')
        expect(phone.left).toEqual([])
        expect(await syncPhone(world, phone, mineAnswer(ask))).toBe('done:pushed')
        expect(itemsAsked(phone)).toEqual([{ kind: 'inlay', ref: PULL_INLAY_ID }])
    })

    test('without the phone dependencies dead keys and left-out items publish as on a PC (guard)', async () => {
        const world = await syncedWorld()
        await editConfig(world.a.backend, f => {
            f.connections = [connectionOf('conn-1', '', { keyWrapped: 'ENVELOPE-dead' })]
        })
        await damageNewPreset(world.a.backend)
        const result = await world.sync()
        clearLandedPageForTests()
        expect(result).toMatchObject({ kind: 'done', did: { action: 'pushed' } })
        const plains = [...world.native.objects.values()].map(held => new TextDecoder().decode(held.plain ?? new Uint8Array(0)))
        expect(plains.some(text => text.includes('ENVELOPE-dead'))).toBe(true)
        const before = folderSnapshot(world)
        expect(await world.sync()).toMatchObject({ kind: 'done', did: { action: 'unchanged' } })
        expect(folderSnapshot(world)).toEqual(before)
    })
})
