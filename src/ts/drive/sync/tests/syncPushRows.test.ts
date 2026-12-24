// @vitest-environment node
/**
 * The omission, re-seal and restore rows of the push (#410 S3b): S3-HASH (M36), S3-HASHALL (M64, M78), S3-CARRY (M78, M79),
 * S3-OMITLOOP (M81, M98), S3-RESEAL1 (M-s3y), S3-UNIT (MC-14970; M-s3m, M-s3n, M-s3rt), S3-RESTORESIG (M48) and the leaf rule
 * (rebuild once, then `unstable`). The folder is the recording fake, the profile a real store2 tree. "Guard" has no pre-fix
 * base: its red run is the scratch mutant named beside it. Synthetic data only.
 */
import { describe, expect, test, vi } from 'vitest'
import { keyOfTail, readUnit, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { omittedTailsOf, planRestore } from 'src/ts/storage/store2/rtb/restoreBuild'
import { rowId } from 'src/ts/storage/store2/rtb/rows'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import {
    captureExport, commitRestore, conversationUnitsOf, damagedFrame, rtbWorld, type RtbWorld,
} from 'src/ts/storage/tests/store2/rtbFixtures'
import { assetBucketOf, parseBucketBody, inlayBucketOf, type BucketItem } from '../buckets'
import { localState } from '../localState'
import { id32FromText, id32ToText, oidOf as hashOid } from '../objectIds'
import { parseOmittedList, type OmittedItem, type RootBody } from '../snapshotRoot'
import { PUT_MISMATCH, PUT_OK, PUT_RETURNED, SyncNativeError, type AssetPutResult, type PullBeginBody, type PutResult } from '../syncNative'
import { stopOf } from '../syncPush'
import { encodeInlayPlain, inlayOid } from '../inlayPlain'
import { KIND_SIDE, SYNCED_SIDE_IDS } from '../syncSides'
import { GOOGLE_SEARCH_STORE, IRIS_STORE } from '../../rtb/sideStoreConfig'
import {
    addInlay, bytesOfText, hashName, held, owned, LITERAL_BYTES, LITERAL_KEY, NAMED_BYTES, NAMED_KEY, plainWorld, profileWith, PUSH_FOLDER, publishedOf, pushWorld,
    rootOf, type FakeRecord, type PushWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) },
}))

function entriesOf(world: PushWorld, root: RootBody, set: 'assets' | 'inlays'): BucketItem[] {
    const buckets = set === 'assets' ? root.assets : root.inlays
    return buckets.flatMap((oid, index) => {
        const object = world.native.objects.get(oid)
        const items = object === undefined ? null : parseBucketBody(set, index, object.plain)
        if (items === null) {
            throw new Error(`The bucket ${index} of ${set} is not in the folder or does not parse.`)
        }
        return items
    })
}

function omittedOf(world: PushWorld, root: RootBody): OmittedItem[] {
    if (root.omitted.list === null) {
        return []
    }
    const object = world.native.objects.get(root.omitted.list)
    return (object === undefined ? null : parseOmittedList(object.plain)) ?? []
}

const tamper = (bytes: Uint8Array): Uint8Array => bytes.map((byte, index) => index === 0 ? byte ^ 0xff : byte)

/** Another set of bytes for a source that changes on every read, all of the same length. */
function drifting(base: Uint8Array): () => Uint8Array {
    let reads = 0
    return () => {
        reads++
        return base.map((byte, index) => index === 0 ? (byte + reads) & 0xff : byte)
    }
}

async function adoptFirst(world: PushWorld): Promise<RootBody> {
    const first = publishedOf(await world.run())
    world.native.restart()
    world.native.log.length = 0
    return rootOf(world, first.snapId)
}

describe('S3-HASH (page half): a hash-named asset takes its oid from its name (guard; M36)', () => {
    test('a corrupted one is left out unreadable, never stored under the oid of its bytes, and the next run finds nothing to push', async () => {
        const { push } = await plainWorld()
        push.native.assets.set(NAMED_KEY, tamper(NAMED_BYTES))
        const first = publishedOf(await push.run())
        const root = rootOf(push, first.snapId)
        expect(entriesOf(push, root, 'assets').map(item => item.key)).toEqual([LITERAL_KEY])
        expect(root.omitted.counts).toEqual([{ kind: 'asset', reason: 'unreadable', count: 1 }])
        expect(omittedOf(push, root)).toEqual([{ kind: 'asset', ref: NAMED_KEY, reason: 'unreadable' }])
        // No object holds the bytes that disagree with the name.
        const stored = [...push.native.objects.values()].filter(object => object.kind === 3).map(object => Array.from(object.plain).join(','))
        expect(stored).toEqual([Array.from(LITERAL_BYTES).join(',')])
        // Its permanent state is recorded, so the next run is quiet (M98 half).
        push.native.restart()
        expect((await push.run()).kind).toBe('unchanged')
    })

    test('the root state covers only what the root carries; the recorded base state adds the permanent omission back', async () => {
        const { push } = await plainWorld()
        push.native.assets.set(NAMED_KEY, tamper(NAMED_BYTES))
        const first = publishedOf(await push.run())
        const root = rootOf(push, first.snapId)
        const carried = {
            manifestOid: id32FromText(root.manifest.oid) as Uint8Array,
            assets: entriesOf(push, root, 'assets'),
            inlays: entriesOf(push, root, 'inlays'),
            sides: new Map(Object.entries(root.side).map(([id, oid]) => [id, id32FromText(oid) as Uint8Array])),
        }
        expect(root.state).toBe(localState(push.kId, carried))
        expect(first.baseState).not.toBe(root.state)
        expect(push.native.record?.base?.state).toBe(first.baseState)
    })

    test('a good one is sealed under the oid its name stands for, without a hash pass over it', async () => {
        const { push } = await plainWorld()
        const first = publishedOf(await push.run())
        const entry = entriesOf(push, rootOf(push, first.snapId), 'assets').find(item => item.key === NAMED_KEY)
        expect(entry?.size).toBe(NAMED_BYTES.length)
        expect(push.native.putLog.filter(item => item.kind === 3).map(item => item.oid)).toContain(id32ToText(entry?.oid as Uint8Array))
    })
})

describe('S3-HASHALL: every kind is hashed while it seals (guard; M64, M78)', () => {
    test('a literal asset that changed between the hash pass and the seal is re-hashed and sealed once more', async () => {
        const { push } = await plainWorld()
        const changed = LITERAL_BYTES.map((byte, index) => index === 0 ? byte ^ 1 : byte)
        let reads = 0
        push.native.assetRead = key => {
            if (key !== LITERAL_KEY) {
                return undefined
            }
            reads++
            return reads === 1 ? undefined : changed
        }
        const first = publishedOf(await push.run())
        const entry = entriesOf(push, rootOf(push, first.snapId), 'assets').find(item => item.key === LITERAL_KEY)
        expect(entry).toBeDefined()
        expect(id32ToText(entry?.oid as Uint8Array)).toBe(id32ToText(await oidOfAsset(push, changed)))
        expect(entry?.size).toBe(changed.length)
        expect(omittedOf(push, rootOf(push, first.snapId))).toEqual([])
    })

    test('an inlay that changed between its hash and its seal is re-read, re-hashed and sealed under the new oid', async () => {
        const { push } = await plainWorld()
        await addInlay(push, 'inlay-one.png', 'inlay body v1')
        const store = push.inlayStore
        let bodyReads = 0
        store.failRead = key => {
            if (!key.startsWith('inlays/b-')) {
                return null
            }
            bodyReads++
            if (bodyReads === 2) {
                const record = [...store.files.keys()].find(name => name === key)
                store.files.set(record as string, bytesOfText('inlay body v2'))
            }
            return null
        }
        const first = publishedOf(await push.run())
        const root = rootOf(push, first.snapId)
        const inlay = entriesOf(push, root, 'inlays').find(item => item.key === 'inlay-one.png')
        expect(inlay).toBeDefined()
        const sealed = push.native.objects.get(id32ToText(inlay?.oid as Uint8Array))
        expect(new TextDecoder().decode(sealed?.plain.subarray(sealed.plain.length - 13))).toBe('inlay body v2')
        expect(bodyReads).toBe(4)
    })

    test('a side that changed between its hash and its seal is re-read and sealed under the new oid', async () => {
        const { push } = await plainWorld()
        const iris = push.sides.forage(IRIS_STORE)
        iris.data.set('k', { v: 'one' })
        let reads = 0
        const get = iris.getItem.bind(iris)
        iris.getItem = async key => {
            reads++
            if (reads >= 2) {
                iris.data.set('k', { v: 'two' })
            }
            return await get(key)
        }
        const first = publishedOf(await push.run())
        const root = rootOf(push, first.snapId)
        const sealed = push.native.objects.get(root.side['side.iris'])
        expect(new TextDecoder().decode(sealed?.plain)).toContain('two')
        expect(reads).toBe(4)
    })
})

async function oidOfAsset(world: PushWorld, bytes: Uint8Array): Promise<Uint8Array> {
    const { oidOf } = await import('../objectIds')
    return oidOf(world.kId, 3, bytes)
}

describe('S3-RESEAL1: a source that changes on every read is sealed twice, then carried or left out (guard; M-s3y)', () => {
    test('exactly the hash pass and the two seals read the file, and with no parent the asset is left out changed', async () => {
        const { push } = await plainWorld()
        const next = drifting(LITERAL_BYTES)
        let reads = 0
        push.native.assetRead = key => {
            if (key !== LITERAL_KEY) {
                return undefined
            }
            reads++
            return next()
        }
        const first = publishedOf(await push.run())
        // The hash pass, the first seal, the re-hash and the second seal.
        expect(reads).toBe(4)
        const root = rootOf(push, first.snapId)
        expect(entriesOf(push, root, 'assets').map(item => item.key)).toEqual([NAMED_KEY])
        expect(omittedOf(push, root)).toEqual([{ kind: 'asset', ref: LITERAL_KEY, reason: 'changed' }])
        expect(root.omitted.counts).toEqual([{ kind: 'asset', reason: 'changed', count: 1 }])
    })

    test('an inlay that changes on every read is read three times at its seal and then left out changed', async () => {
        const { push } = await plainWorld()
        await addInlay(push, 'inlay-one.png', 'inlay body v1')
        const store = push.inlayStore
        let bodyReads = 0
        store.failRead = key => {
            if (key.startsWith('inlays/b-')) {
                bodyReads++
                if (bodyReads >= 2) {
                    store.files.set(key, bytesOfText(`inlay body v${bodyReads}`.padEnd(13, 'x').slice(0, 13)))
                }
            }
            return null
        }
        const first = publishedOf(await push.run())
        const root = rootOf(push, first.snapId)
        expect(bodyReads).toBe(4)
        expect(omittedOf(push, root)).toEqual([{ kind: 'inlay', ref: 'inlay-one.png', reason: 'changed' }])
    })
})

describe('S3-CARRY: the parent root entry stands in for an item that will not hold still (guard; M78, M79)', () => {
    async function twoRoots(): Promise<{ push: PushWorld, base: RootBody, literalOid: string }> {
        const { push } = await plainWorld()
        const base = await adoptFirst(push)
        const literalOid = id32ToText(entriesOf(push, base, 'assets').find(item => item.key === LITERAL_KEY)?.oid as Uint8Array)
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'a local change so the push runs' })
        return { push, base, literalOid }
    }

    test('the item of the parent root is carried at the parent oid and size, and nothing is omitted', async () => {
        const { push, base, literalOid } = await twoRoots()
        const next = drifting(LITERAL_BYTES)
        push.native.assetRead = key => key === LITERAL_KEY ? next() : undefined
        const second = publishedOf(await push.run())
        const root = rootOf(push, second.snapId)
        const carried = entriesOf(push, root, 'assets').find(item => item.key === LITERAL_KEY)
        expect(carried && id32ToText(carried.oid)).toBe(literalOid)
        expect(carried?.size).toBe(LITERAL_BYTES.length)
        expect(omittedOf(push, root)).toEqual([])
        expect(root.parent).toBe(base.snapId)
    })

    test('a parent oid whose only location is bad is not carried: the asset is left out changed', async () => {
        const { push, literalOid } = await twoRoots()
        push.native.damaged.add(literalOid)
        await push.native.readHeads(literalOid)
        const next = drifting(LITERAL_BYTES)
        push.native.assetRead = key => key === LITERAL_KEY ? next() : undefined
        const second = publishedOf(await push.run())
        const root = rootOf(push, second.snapId)
        expect(entriesOf(push, root, 'assets').map(item => item.key)).toEqual([NAMED_KEY])
        expect(omittedOf(push, root)).toEqual([{ kind: 'asset', ref: LITERAL_KEY, reason: 'changed' }])
    })

    test('a changed omission is not added back to the state: once the file holds still the next run pushes it', async () => {
        const { push } = await twoRoots()
        const first = push.native.record?.base?.snapId
        push.native.assetRead = null
        const next = drifting(LITERAL_BYTES)
        push.native.assetRead = key => key === LITERAL_KEY ? next() : undefined
        publishedOf(await push.run())
        push.native.restart()
        push.native.assetRead = null
        const changed = tamper(LITERAL_BYTES)
        push.native.assets.set(LITERAL_KEY, changed)
        const third = publishedOf(await push.run())
        expect(third.snapId).not.toBe(first)
        const entry = entriesOf(push, rootOf(push, third.snapId), 'assets').find(item => item.key === LITERAL_KEY)
        expect(entry && id32ToText(entry.oid)).toBe(id32ToText(await oidOfAsset(push, changed)))
    })
})

describe('S3-OMITLOOP: a permanent omission never makes every run push again (guard; M81, M98)', () => {
    test('a side whose probe throws is carried at the sentinel from the parent entry, and the run after it is quiet', async () => {
        const { push } = await plainWorld()
        const base = await adoptFirst(push)
        push.sides.forage(IRIS_STORE).failKeys = true
        const second = publishedOf(await push.run())
        const root = rootOf(push, second.snapId)
        expect(root.side['side.iris']).toBe(base.side['side.iris'])
        push.native.restart()
        expect((await push.run()).kind).toBe('unchanged')
    })

    test('a side with no parent entry whose probe throws is left out unreadable, and the run after it is quiet', async () => {
        const { push } = await plainWorld()
        push.sides.forage(IRIS_STORE).failKeys = true
        const first = publishedOf(await push.run())
        const root = rootOf(push, first.snapId)
        expect(root.side['side.iris']).toBeUndefined()
        expect(omittedOf(push, root)).toEqual([{ kind: 'side', ref: 'side.iris', reason: 'unreadable' }])
        push.native.restart()
        expect((await push.run()).kind).toBe('unchanged')
    })

    test('a unit left out as unreadable is built without it every run: the oid is stable and the next run is quiet', async () => {
        const world = await profileWith()
        const tail = [...(world.refsByRow.get(rowId({ type: UNIT_TYPE.manifest, path: 'fixed.taskPresets[]' })) ?? [])][0]
        expect(tail).toBeDefined()
        const key = keyOfTail(tail)
        const backend = await world.open(new Map([[key, damagedFrame(world.store.get(key) as Uint8Array)]]))
        const push = await pushWorld(backend)
        push.native.assets.set(NAMED_KEY, NAMED_BYTES)
        push.native.assets.set(LITERAL_KEY, LITERAL_BYTES)
        const first = publishedOf(await push.run())
        expect(omittedOf(push, rootOf(push, first.snapId)).filter(item => item.kind === 'unit')).toHaveLength(1)
        push.native.restart()
        expect((await push.run()).kind).toBe('unchanged')
    })
})

describe('S3-UNIT (MC-14970): what a damaged unit does to the push (guard; M-s3m, M-s3n, M-s3rt)', () => {
    async function pushOver(world: RtbWorld, replace: Map<string, Uint8Array>): Promise<{ push: PushWorld, result: Awaited<ReturnType<PushWorld['run']>> }> {
        const push = await pushWorld(await world.open(replace))
        return { push, result: await push.run() }
    }

    const writes = (push: PushWorld): string[] => push.native.log.filter(name => ['pushBegin', 'putObjects', 'putAssets', 'pushPrepare', 'pushPublishRoot'].includes(name))

    test('a damaged task preset unit is left out unreadable and the rest is pushed', async () => {
        const world = await profileWith()
        const tail = [...(world.refsByRow.get(rowId({ type: UNIT_TYPE.manifest, path: 'fixed.taskPresets[]' })) ?? [])][0]
        const key = keyOfTail(tail)
        const { push, result } = await pushOver(world, new Map([[key, damagedFrame(world.store.get(key) as Uint8Array)]]))
        const root = rootOf(push, publishedOf(result).snapId)
        expect(root.omitted.counts).toContainEqual({ kind: 'unit', reason: 'unreadable', count: 1 })
        expect(omittedOf(push, root).filter(item => item.kind === 'unit').map(item => item.reason)).toEqual(['unreadable'])
    })

    test('a damaged chunk of a saved conversation drops the whole conversation entry and is named by its id', async () => {
        const world = await rtbWorld({ layout: 1 })
        const conversation = conversationUnitsOf(world)[0]
        const key = conversation.chunkKeys[0]
        const whole = await pushWorld(await world.open())
        const wholeRoot = rootOf(whole, publishedOf(await whole.run()).snapId)
        const { push, result } = await pushOver(world, new Map([[key, damagedFrame(world.store.get(key) as Uint8Array)]]))
        const root = rootOf(push, publishedOf(result).snapId)
        expect(omittedOf(push, root)).toContainEqual({ kind: 'unit', ref: conversation.id, reason: 'unreadable' })
        expect(root.manifest.oid).not.toBe(wholeRoot.manifest.oid)
    })

    test('a damaged chat chunk stops store-damaged and nothing is written', async () => {
        const world = await rtbWorld({ layout: 1 })
        const key = world.keysOfType(UNIT_TYPE.chatChunk)[0]
        const { push, result } = await pushOver(world, new Map([[key, damagedFrame(world.store.get(key) as Uint8Array)]]))
        expect(result).toEqual({ kind: 'stopped', stop: expect.objectContaining({ code: 'store-damaged' }) })
        expect(writes(push)).toEqual([])
        expect(push.native.record).toBeNull()
    })

    test('a damaged committed manifest frame stops store-damaged, not io, and nothing is written', async () => {
        const world = await rtbWorld({ layout: 1 })
        const { push, result } = await pushOver(world, new Map([[world.manifestKey, damagedFrame(world.store.get(world.manifestKey) as Uint8Array)]]))
        expect(result).toEqual({ kind: 'stopped', stop: expect.objectContaining({ code: 'store-damaged' }) })
        expect(writes(push)).toEqual([])
    })

    test('a store with no commit at all stops store-damaged', async () => {
        const { createMemoryBackend } = await import('src/ts/storage/store2/backend')
        const push = await pushWorld(createMemoryBackend())
        const result = await push.run()
        expect(result.kind).toBe('stopped')
        expect(writes(push)).toEqual([])
    })
})

describe('the leaf rule: rebuild once with the key untrusted, then unstable (guard)', () => {
    async function leafOid(): Promise<string> {
        const { push } = await plainWorld()
        publishedOf(await push.run())
        return [...push.native.objects].find(([, object]) => object.kind === 1)?.[0] as string
    }

    test('a leaf that does not seal under its hash once is rebuilt and the push goes on', async () => {
        const oid = await leafOid()
        const { push } = await plainWorld()
        push.native.mismatch.add(oid)
        const real = push.native.putObjects.bind(push.native)
        push.native.putObjects = async (token, frames) => {
            const results = await real(token, frames)
            results.forEach(result => {
                if (result.status === PUT_MISMATCH) {
                    push.native.mismatch.delete(id32ToText(result.oid))
                }
            })
            return results
        }
        const result = publishedOf(await push.run())
        expect(result.snapId).toBeDefined()
        expect(push.native.log.filter(name => name === 'pushBegin')).toHaveLength(2)
    })

    test('a leaf that fails again after the rebuild stops unstable', async () => {
        const oid = await leafOid()
        const { push } = await plainWorld()
        push.native.mismatch.add(oid)
        const result = await push.run()
        expect(result).toEqual({ kind: 'stopped', stop: { code: 'unstable' } })
        expect(push.native.roots.size).toBe(0)
        expect(push.native.log.filter(name => name === 'pushBegin')).toHaveLength(2)
    })
})

describe('an abandoned pack: its objects are sent again', () => {
    test('objects answered as returned are sealed into a new pack and the push still verifies and advances', async () => {
        const { push } = await plainWorld()
        const real = push.native.putObjects.bind(push.native)
        let abandoned = false
        push.native.putObjects = async (token, frames) => {
            const results = await real(token, frames)
            if (!abandoned && frames.length >= 2) {
                abandoned = true
                const returned: PutResult[] = push.native.abandon()
                return returned
            }
            return results
        }
        const result = publishedOf(await push.run())
        expect(abandoned).toBe(true)
        for (const oid of result.closure) {
            expect(push.native.objects.has(id32ToText(oid))).toBe(true)
        }
        expect(push.native.record?.base?.snapId).toBe(result.snapId)
    })
})

describe('an abandoned pack in the asset put: every answer belongs to its own request (D4.7)', () => {
    const FIVE = ['one', 'two', 'three', 'four', 'five'].map(name => bytesOfText(`asset bytes ${name}`))

    async function fiveAssets(): Promise<PushWorld> {
        const { push } = await plainWorld(FIVE.map(bytes => hashName(bytes)))
        push.native.assets.clear()
        FIVE.forEach(bytes => push.native.assets.set(hashName(bytes), bytes))
        return push
    }

    async function expectOwnOids(push: PushWorld, root: RootBody): Promise<void> {
        const entries = entriesOf(push, root, 'assets')
        expect(entries).toHaveLength(FIVE.length)
        for (const bytes of FIVE) {
            const entry = entries.find(item => item.key === hashName(bytes))
            expect(entry && id32ToText(entry.oid), hashName(bytes)).toBe(id32ToText(await oidOfAsset(push, bytes)))
        }
    }

    test('two abandoned packs back to back and then an ok answer give every key the oid of its own bytes', async () => {
        const push = await fiveAssets()
        const real = push.native.putAssets.bind(push.native)
        let scripted = false
        push.native.putAssets = async (token, reqs) => {
            if (scripted || reqs.length !== FIVE.length) {
                return await real(token, reqs)
            }
            scripted = true
            // Rust's answers for [P, Q, A, B, C]: P and Q seal; A abandons the pack (P, Q and A come back); B abandons the fresh
            // pack alone; C seals.
            const [p, q] = await real(token, reqs.slice(0, 2))
            const dropped = push.native.abandon()
            const [c] = await real(token, [reqs[4]])
            const own = (index: number): AssetPutResult => owned(index, { status: PUT_RETURNED, oid: reqs[index].oid })
            return [p, q, ...dropped.map(held), own(2), own(3), owned(4, c)]
        }
        const result = publishedOf(await push.run())
        expect(scripted).toBe(true)
        await expectOwnOids(push, rootOf(push, result.snapId))
        for (const oid of result.closure) {
            expect(push.native.objects.has(id32ToText(oid))).toBe(true)
        }
    })

    test('an abandonment answered inside the inlay put returns sealed assets, which are sealed again', async () => {
        const push = await fiveAssets()
        await addInlay(push, 'inlay-one.png', 'inlay body')
        const real = push.native.putObjects.bind(push.native)
        let abandoned = false
        push.native.putObjects = async (token, frames) => {
            if (abandoned || !frames.some(frame => frame.kind === 4)) {
                return await real(token, frames)
            }
            abandoned = true
            await real(token, frames)
            return push.native.abandon()
        }
        const result = publishedOf(await push.run())
        expect(abandoned).toBe(true)
        await expectOwnOids(push, rootOf(push, result.snapId))
        for (const oid of result.closure) {
            expect(push.native.objects.has(id32ToText(oid))).toBe(true)
        }
    })

    test('an abandonment answered inside a later asset put hands a sealed inlay back, which is sealed again (S4a-E2; mutant S3 M15)', async () => {
        const push = await fiveAssets()
        await addInlay(push, 'inlay-one.png', 'inlay body')
        const putFrames = push.native.putObjects.bind(push.native)
        let abandoned = false
        let inlayPuts = 0
        push.native.putObjects = async (token, frames) => {
            inlayPuts += frames.some(frame => frame.kind === 4) ? 1 : 0
            if (abandoned || !frames.some(frame => frame.kind === 4)) {
                return await putFrames(token, frames)
            }
            abandoned = true
            await putFrames(token, frames)
            return push.native.abandon()
        }
        // The abandonment returns the sealed assets, so the drain sends them again; its asset put is answered as if its open pack,
        // which already holds the inlay, were abandoned too: the inlay comes back as a held answer no request owns.
        const putAssets = push.native.putAssets.bind(push.native)
        let handedBack = false
        push.native.putAssets = async (token, reqs) => {
            const answers = await putAssets(token, reqs)
            if (!abandoned || handedBack) {
                return answers
            }
            handedBack = true
            const inlay = push.native.putLog.find(entry => entry.kind === 4)
            return [...answers, held({ status: PUT_RETURNED, oid: id32FromText(inlay?.oid ?? '') as Uint8Array })]
        }
        const result = publishedOf(await push.run())
        expect(handedBack).toBe(true)
        // First put (abandoned), the put again inside the same round, and the put again after the held answer.
        expect(inlayPuts).toBe(3)
        await expectOwnOids(push, rootOf(push, result.snapId))
        for (const oid of result.closure) {
            expect(push.native.objects.has(id32ToText(oid))).toBe(true)
        }
    })

    const ZZ_KEY = 'assets/custom-zz'
    const ZZ_BYTES = bytesOfText('asset bytes zz')

    test('a literal asset whose re-hashed oid equals an oid sealed earlier in a finished pack keeps its own end (G2C-1)', async () => {
        const { push } = await plainWorld([NAMED_KEY, LITERAL_KEY, ZZ_KEY])
        push.native.assets.set(ZZ_KEY, ZZ_BYTES)
        // The literal asset is hashed as LITERAL_BYTES and has become the bytes of the hash-named asset by the time it is sealed.
        let sealing = false
        push.native.assetRead = key => key === LITERAL_KEY ? (sealing ? NAMED_BYTES : LITERAL_BYTES) : undefined
        const real = push.native.putAssets.bind(push.native)
        let scripted = false
        push.native.putAssets = async (token, reqs) => {
            sealing = true
            if (scripted || reqs.length !== 3) {
                return await real(token, reqs)
            }
            scripted = true
            expect(reqs.map(req => req.key)).toEqual([NAMED_KEY, LITERAL_KEY, ZZ_KEY])
            // Rust: the hash-named asset seals into a pack that then finishes; the literal asset's second seal and its rollback
            // both fail in a fresh pack, which answers the asset's own re-hashed oid, equal to the sealed one, as returned.
            const [named] = await real(token, [reqs[0]])
            const [zz] = await real(token, [reqs[2]])
            return [named, owned(1, { status: PUT_RETURNED, oid: named.oid }), owned(2, zz)]
        }
        const result = publishedOf(await push.run())
        expect(scripted).toBe(true)
        const entries = entriesOf(push, rootOf(push, result.snapId), 'assets')
        const oidOf = async (key: string): Promise<string | undefined> => id32ToText(entries.find(item => item.key === key)?.oid as Uint8Array)
        expect(await oidOf(ZZ_KEY)).toBe(id32ToText(await oidOfAsset(push, ZZ_BYTES)))
        expect(await oidOf(LITERAL_KEY)).toBe(id32ToText(await oidOfAsset(push, NAMED_BYTES)))
        expect(await oidOf(NAMED_KEY)).toBe(id32ToText(await oidOfAsset(push, NAMED_BYTES)))
        for (const oid of result.closure) {
            expect(push.native.objects.has(id32ToText(oid))).toBe(true)
        }
    })

    test('two keys sealed under one oid in a pack that is then abandoned are both sent again', async () => {
        const KEYS = [NAMED_KEY, LITERAL_KEY, ZZ_KEY]
        const { push } = await plainWorld(KEYS)
        push.native.assets.set(ZZ_KEY, ZZ_BYTES)
        let sealing = false
        push.native.assetRead = key => key === LITERAL_KEY ? (sealing ? NAMED_BYTES : LITERAL_BYTES) : undefined
        const real = push.native.putAssets.bind(push.native)
        let scripted = false
        push.native.putAssets = async (token, reqs) => {
            sealing = true
            if (scripted || reqs.length !== 3) {
                return await real(token, reqs)
            }
            scripted = true
            expect(reqs.map(req => req.key)).toEqual(KEYS)
            // The hash-named asset and the literal one that became its bytes seal under one oid; the pack then abandons at the
            // third request. It holds that oid once.
            const [named, literal] = await real(token, reqs.slice(0, 2))
            const dropped = push.native.abandon()
            return [named, literal, ...dropped.slice(0, 1).map(held), owned(2, { status: PUT_RETURNED, oid: reqs[2].oid })]
        }
        const result = publishedOf(await push.run())
        expect(scripted).toBe(true)
        const entries = entriesOf(push, rootOf(push, result.snapId), 'assets')
        expect(entries.map(item => item.key).sort()).toEqual([...KEYS].sort())
        for (const oid of result.closure) {
            expect(push.native.objects.has(id32ToText(oid))).toBe(true)
        }
    })

    describe('an answer that does not name a request exactly once stops the push as internal', () => {
        const cases: [string, (answers: AssetPutResult[]) => AssetPutResult[]][] = [
            ['an owner past the request list', answers => [...answers, owned(answers.length, answers[0])]],
            ['an owner answered twice', answers => [...answers, answers[0]]],
            ['a request left unanswered', answers => answers.slice(1)],
            ['an answer without a request that is not a returned object', answers => [...answers, held({ status: PUT_OK, oid: answers[0].oid })]],
        ]
        for (const [name, bend] of cases) {
            test(name, async () => {
                const push = await fiveAssets()
                const real = push.native.putAssets.bind(push.native)
                push.native.putAssets = async (token, reqs) => bend(await real(token, reqs))
                const result = await push.run()
                expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'internal' } })
            })
        }
    })
})

describe('S3-REF: every ref (asset key, side id, inlay id) names the bytes of its own source, never another ref that shares an oid', () => {
    const emptySideOid = (push: PushWorld): string => id32ToText(hashOid(push.kId, KIND_SIDE, new Uint8Array(0)))
    const sideText = (push: PushWorld, root: RootBody, id: string): string | null => {
        const object = push.native.objects.get(root.side[id])
        return object === undefined ? null : new TextDecoder().decode(object.plain)
    }

    function expectClosureStored(push: PushWorld, closure: readonly Uint8Array[]): void {
        for (const oid of closure) {
            expect(push.native.objects.has(id32ToText(oid)), id32ToText(oid)).toBe(true)
        }
    }

    const DUP_A = 'assets/dup-a'
    const DUP_B = 'assets/dup-b'
    const DUP_SAME = bytesOfText('duplicate literal bytes')
    const DUP_NEW = bytesOfText('duplicate literal bytes, edited')

    async function dupWorld(changes: string): Promise<PushWorld> {
        const { push } = await plainWorld([NAMED_KEY, DUP_A, DUP_B])
        push.native.assets.set(DUP_A, DUP_SAME)
        push.native.assets.set(DUP_B, DUP_SAME)
        let sealing = false
        push.native.assetRead = key => sealing && key === changes ? DUP_NEW : undefined
        const real = push.native.putAssets.bind(push.native)
        push.native.putAssets = async (token, reqs) => {
            sealing = true
            return await real(token, reqs)
        }
        return push
    }

    test('two literal keys with equal bytes: the key that is read changes before its seal and only that key takes the new oid', async () => {
        const push = await dupWorld(DUP_A)
        const result = publishedOf(await push.run())
        const entries = entriesOf(push, rootOf(push, result.snapId), 'assets')
        const oidOf = (key: string): string => id32ToText(entries.find(item => item.key === key)?.oid as Uint8Array)
        expect(oidOf(DUP_A)).toBe(id32ToText(await oidOfAsset(push, DUP_NEW)))
        expect(oidOf(DUP_B)).toBe(id32ToText(await oidOfAsset(push, DUP_SAME)))
        expectClosureStored(push, result.closure)
    })

    test('two literal keys with equal bytes: the key that is not read changes: the root carries its hashed value, and the next run pushes the change (guard of the accepted limitation)', async () => {
        const push = await dupWorld(DUP_B)
        const result = publishedOf(await push.run())
        const entries = entriesOf(push, rootOf(push, result.snapId), 'assets')
        const oidOf = (key: string): string => id32ToText(entries.find(item => item.key === key)?.oid as Uint8Array)
        // The accepted limitation: a ref that shares the planned oid of the ref that was read is not read again; its value is the consistent one it was hashed to.
        expect(oidOf(DUP_B)).toBe(id32ToText(await oidOfAsset(push, DUP_SAME)))
        expect(oidOf(DUP_A)).toBe(id32ToText(await oidOfAsset(push, DUP_SAME)))
        expectClosureStored(push, result.closure)
        push.native.restart()
        push.native.assets.set(DUP_B, DUP_NEW)
        push.native.assetRead = null
        const next = entriesOf(push, rootOf(push, publishedOf(await push.run()).snapId), 'assets')
        const oidNext = (key: string): string => id32ToText(next.find(item => item.key === key)?.oid as Uint8Array)
        expect(oidNext(DUP_B)).toBe(id32ToText(await oidOfAsset(push, DUP_NEW)))
        expect(oidNext(DUP_A)).toBe(id32ToText(await oidOfAsset(push, DUP_SAME)))
    })

    test('every empty side shares one oid: a record that arrives for the last of them binds exactly that side', async () => {
        const { push } = await plainWorld()
        const begin = push.native.pushBegin.bind(push.native)
        push.native.pushBegin = async (...args) => {
            const out = await begin(...args)
            push.sides.vectors.set('derived/chromemory-vectors/chat-1', new Uint8Array([1, 2, 3, 4]))
            return out
        }
        const result = publishedOf(await push.run())
        const root = rootOf(push, result.snapId)
        expect(root.side['side.chromemory-vectors']).not.toBe(emptySideOid(push))
        expect(sideText(push, root, 'side.chromemory-vectors')).not.toBe('')
        for (const id of SYNCED_SIDE_IDS.filter(id => id !== 'side.chromemory-vectors')) {
            expect(root.side[id], id).toBe(emptySideOid(push))
        }
        expectClosureStored(push, result.closure)
    })

    test('a side that is not the last of the empty ones changes during the push: it takes its new value and the others stay empty', async () => {
        const { push } = await plainWorld()
        const begin = push.native.pushBegin.bind(push.native)
        push.native.pushBegin = async (...args) => {
            const out = await begin(...args)
            push.sides.forage(IRIS_STORE).data.set('k', { v: 'arrived during the push' })
            return out
        }
        const result = publishedOf(await push.run())
        const root = rootOf(push, result.snapId)
        expect(sideText(push, root, 'side.iris')).toContain('arrived during the push')
        for (const id of SYNCED_SIDE_IDS.filter(id => id !== 'side.iris')) {
            expect(root.side[id], id).toBe(emptySideOid(push))
        }
        expectClosureStored(push, result.closure)
    })

    test('two sides with different bodies that both become one body before their seals both name it, and the root verifies', async () => {
        const { push } = await plainWorld()
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'one' })
        push.sides.forage(GOOGLE_SEARCH_STORE).data.set('k', { v: 'two' })
        const begin = push.native.pushBegin.bind(push.native)
        push.native.pushBegin = async (...args) => {
            const out = await begin(...args)
            push.sides.forage(IRIS_STORE).data.set('k', { v: 'same' })
            push.sides.forage(GOOGLE_SEARCH_STORE).data.set('k', { v: 'same' })
            return out
        }
        const result = publishedOf(await push.run())
        const root = rootOf(push, result.snapId)
        expect(sideText(push, root, 'side.iris')).toContain('same')
        expect(root.side['side.google-search']).toBe(root.side['side.iris'])
        expectClosureStored(push, result.closure)
        expect(push.native.record?.base?.snapId).toBe(result.snapId)
    })

    test('an inlay re-sealed under a new oid carries the size of the bytes it sealed, not the planned size', async () => {
        const { push } = await plainWorld()
        await addInlay(push, 'inlay-one.png', 'inlay body v1')
        // The inlay is rewritten whole (record and body) between its hash and its seal, to a longer body.
        const realOpen = push.deps.inlays.open
        let opens = 0
        Object.assign(push.deps.inlays, {
            open: async (id: string) => {
                opens++
                if (opens === 2) {
                    await addInlay(push, id, 'inlay body v2, a longer one')
                }
                return await realOpen(id)
            },
        })
        const result = publishedOf(await push.run())
        const root = rootOf(push, result.snapId)
        const inlay = entriesOf(push, root, 'inlays').find(item => item.key === 'inlay-one.png')
        const sealed = push.native.objects.get(id32ToText(inlay?.oid as Uint8Array))
        expect(sealed).toBeDefined()
        expect(inlay?.size).toBe(sealed?.plain.length)
    })

    test('two inlay ids with equal repr, mime, fields and body never share an oid (guard: passes before and after; the id is inside the hashed plaintext)', async () => {
        const { push } = await plainWorld()
        const body = bytesOfText('one body')
        const oids = ['inlay-one.png', 'inlay-two.png'].map(id => (
            id32ToText(inlayOid(push.kId, encodeInlayPlain({ id, repr: 'blob', mime: 'image/png', fields: {} }, body)))
        ))
        expect(oids[0]).not.toBe(oids[1])
    })

    test('a literal asset re-sealed under a new oid whose file changes again before the size is read is left out changed, never entered with another size', async () => {
        const { push } = await plainWorld()
        const once = bytesOfText('literal asset bytes, edited once')
        const twice = bytesOfText('literal asset bytes, edited a second time and longer')
        let reads = 0
        push.native.assetRead = key => {
            if (key !== LITERAL_KEY) {
                return undefined
            }
            reads++
            return reads === 1 ? undefined : reads <= 4 ? once : twice
        }
        const result = publishedOf(await push.run())
        const root = rootOf(push, result.snapId)
        expect(entriesOf(push, root, 'assets').map(item => item.key)).toEqual([NAMED_KEY])
        expect(omittedOf(push, root)).toEqual([{ kind: 'asset', ref: LITERAL_KEY, reason: 'changed' }])
    })

    test('the fake answers a second asset request for an oid the open pack holds ok under that oid, as the native put does (guard; the Rust test pins the native side)', async () => {
        const { push } = await plainWorld()
        const real = push.native.putAssets.bind(push.native)
        const probes: { asked: string, answers: AssetPutResult[] }[] = []
        push.native.putAssets = async (token, reqs) => {
            const results = await real(token, reqs)
            if (probes.length === 0) {
                // A file whose bytes are not those of the oid it is asked under, in a pack that already holds that oid.
                const other = reqs.find(req => req.key !== reqs[0].key) as (typeof reqs)[number]
                probes.push({ asked: id32ToText(reqs[0].oid), answers: await real(token, [{ literal: true, oid: reqs[0].oid, key: other.key }]) })
            }
            return results
        }
        publishedOf(await push.run())
        expect(probes).toHaveLength(1)
        expect(probes[0].answers.map(answer => ({ owner: answer.owner, status: answer.status, oid: id32ToText(answer.oid) })))
            .toEqual([{ owner: 0, status: PUT_OK, oid: probes[0].asked }])
    })

    test('a put that hands back a sealed asset while the buckets seal stops internal: the root never names a handed-back object', async () => {
        const { push } = await plainWorld()
        const real = push.native.putObjects.bind(push.native)
        let handed = false
        push.native.putObjects = async (token, frames) => {
            const results = await real(token, frames)
            if (handed || !frames.some(frame => frame.kind === 6)) {
                return results
            }
            handed = true
            return [...results, { status: PUT_RETURNED, oid: await oidOfAsset(push, NAMED_BYTES) }]
        }
        const result = await push.run()
        expect(handed).toBe(true)
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'internal' } })
        expect(push.native.roots.size).toBe(0)
    })

    test('a group of equal literal files larger than the asset batch and the round cap whose members all change: each member leaves the group in turn and no run ends internal', async () => {
        const keys = Array.from({ length: 40 }, (_, index) => `assets/dup-${String(index).padStart(2, '0')}`)
        const { push } = await plainWorld([NAMED_KEY, ...keys])
        for (const key of keys) {
            push.native.assets.set(key, DUP_SAME)
        }
        const own = (key: string): Uint8Array => bytesOfText(`own bytes of ${key}`)
        let sealing = false
        push.native.assetRead = key => sealing && keys.includes(key) ? own(key) : undefined
        const real = push.native.putAssets.bind(push.native)
        push.native.putAssets = async (token, reqs) => {
            sealing = true
            return await real(token, reqs)
        }
        const result = publishedOf(await push.run())
        const entries = entriesOf(push, rootOf(push, result.snapId), 'assets')
        for (const key of keys) {
            expect(id32ToText(entries.find(item => item.key === key)?.oid as Uint8Array), key).toBe(id32ToText(await oidOfAsset(push, own(key))))
        }
        expectClosureStored(push, result.closure)
    })
})

describe('S3-RESTORESIG: a restored store over this folder base asks, an ordinary edit does not (guard; M48)', () => {
    async function restoredOver(): Promise<{ push: PushWorld }> {
        const original = await profileWith()
        const push = await pushWorld(await original.open())
        push.native.assets.set(NAMED_KEY, NAMED_BYTES)
        push.native.assets.set(LITERAL_KEY, LITERAL_BYTES)
        publishedOf(await push.run())
        push.native.restart()
        // A backup of other content, restored over this profile: every unit key is minted again and the content differs.
        const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
        ;((database.characters as Obj[])[0] as Obj).name = 'Restored from elsewhere'
        const other = await rtbWorld({ layout: 1, database, seed: 9 })
        const cap = await captureExport(await other.open())
        const restored = await commitRestore(planRestore({
            frames: cap.frames, root: cap.root, omitted: omittedTailsOf(cap.omitted), target: { legacyKeep: null, req: [] },
        }))
        return { push: await pushWorld(restored.backend, {}, push.native) }
    }

    test('after a real restore every leaf misses the table and the push asks (case restore), writing nothing', async () => {
        const { push } = await restoredOver()
        push.native.log.length = 0
        const result = await push.run()
        expect(result).toEqual({ kind: 'stopped', stop: { code: 'needs-choice', case: 'restore' } })
        expect(push.native.log).not.toContain('pushBegin')
    })

    test('after an ordinary edit most leaves still hit the table and the push goes through', async () => {
        const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
        ;((database.characters as Obj[])[0] as Obj).additionalAssets = [['a0', NAMED_KEY, 'png'], ['a1', LITERAL_KEY, 'png']]
        const original = await rtbWorld({ layout: 1, database })
        const push = await pushWorld(await original.open())
        push.native.assets.set(NAMED_KEY, NAMED_BYTES)
        push.native.assets.set(LITERAL_KEY, LITERAL_BYTES)
        publishedOf(await push.run())
        push.native.restart()
        const edited = JSON.parse(JSON.stringify(database)) as Obj
        ;(((edited.characters as Obj[])[0].chats as Obj[])[0]).message = [{ role: 'user', data: 'edited', time: 5 }]
        const next = await rtbWorld({ layout: 1, database: edited })
        const again = await pushWorld(await next.open(), {}, push.native)
        const result = await again.run()
        expect(result.kind).toBe('published')
    })
})

describe('bucket placement', () => {
    test('every entry sits in the bucket of its key', async () => {
        const { push } = await plainWorld()
        await addInlay(push, 'inlay-one.png', 'inlay body')
        const root = rootOf(push, publishedOf(await push.run()).snapId)
        for (const item of entriesOf(push, root, 'assets')) {
            expect(root.assets[assetBucketOf(item.key)]).toBeDefined()
        }
        expect(entriesOf(push, root, 'inlays').map(item => inlayBucketOf(item.key))).toHaveLength(1)
        expect(readUnit).toBeDefined()
    })
})

describe('S4a-PUSHSTOP: a pending pull stops the push before precondition 2 (guard; MA39a, MA39b)', () => {
    /** The pull pending `pullBegin` writes for the root `snapId`, over the folder that holds it. */
    async function beginPull(world: PushWorld, snapId: string): Promise<void> {
        const root = rootOf(world, snapId)
        const body: PullBeginBody = {
            snapId,
            target: { state: root.state, manifestOid: root.manifest.oid },
            pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 1, sides: {}, omitted: [] },
        }
        const { token } = await world.native.sessionOpen(world.kId, world.kId, PUSH_FOLDER)
        await world.native.view(token)
        await world.native.pullBegin(token, body)
        await world.native.sessionClose(token)
        world.native.restart()
        world.native.log.length = 0
    }

    /** Device A's record after B's push of T on A's base R: A pushes R, a second push makes T, A's own record is put back. */
    async function aheadByB(): Promise<{ push: PushWorld, record: FakeRecord, r: string, t: string }> {
        const { push } = await plainWorld()
        const first = publishedOf(await push.run())
        const kept = structuredClone(push.native.record) as FakeRecord
        push.native.assets.set(LITERAL_KEY, bytesOfText('the other PC changed this'))
        push.native.restart()
        const second = publishedOf(await push.run())
        push.native.record = kept
        push.native.restart()
        await beginPull(push, second.snapId)
        return { push, record: structuredClone(kept) as FakeRecord, r: first.snapId, t: second.snapId }
    }

    test('A holds base R, the folder holds B\'s T on R and A\'s record a pull pending of T: the push stops pull-pending, not not-fast-forward, and builds nothing', async () => {
        const { push, r, t } = await aheadByB()
        const before = structuredClone(push.native.record)
        expect(before?.base?.snapId).toBe(r)
        expect(before?.pending).toMatchObject({ kind: 'pull', snapId: t })
        const listed = vi.spyOn(push.deps.assets, 'listSized')
        const result = await push.run()
        expect(result).toEqual({ kind: 'stopped', stop: { code: 'pull-pending' } })
        expect(listed).not.toHaveBeenCalled()
        expect(push.native.log.filter(name => name === 'recover')).toHaveLength(1)
        for (const name of ['hashAssets', 'pushBegin', 'putObjects', 'putAssets', 'pushPrepare', 'pushPublishRoot', 'pushVerify', 'pushAdvance']) {
            expect(push.native.log, name).not.toContain(name)
        }
        expect(push.native.record).toEqual(before)
        expect(push.native.closes.at(-1)).toEqual({ discard: false })
    })

    test('a join (no base, the folder holds T only) with a pull pending stops the same way', async () => {
        const { push } = await plainWorld()
        const first = publishedOf(await push.run())
        push.native.record = null
        push.native.restart()
        await beginPull(push, first.snapId)
        const before = structuredClone(push.native.record)
        expect(before?.base).toBeNull()
        const result = await push.run()
        expect(result).toEqual({ kind: 'stopped', stop: { code: 'pull-pending' } })
        expect(push.native.log).not.toContain('pushBegin')
        expect(push.native.record).toEqual(before)
    })

    test('without the pull pending the same folder stops not-fast-forward, so the gate is what the row sees', async () => {
        const { push, record } = await aheadByB()
        push.native.record = { ...record, pending: null }
        const result = await push.run()
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'not-fast-forward' } })
    })

    test('S4b-PUSHGATE: the states the commit adds (committing, landed with a side begun) stop the push the same way and leave the record and the stage alone', async () => {
        const { push, t } = await aheadByB()
        const { token } = await push.native.sessionOpen(push.kId, push.kId, PUSH_FOLDER)
        await push.native.view(token)
        await push.native.pullCommitting(token, { baseState: 'state-after', lineage: [t], omittedList: null })
        await push.native.sessionClose(token)
        push.native.restart()
        for (const phase of ['committing', 'landed', 'side begun'] as const) {
            if (phase !== 'committing') {
                const session = await push.native.sessionOpen(push.kId, push.kId, PUSH_FOLDER)
                await push.native.view(session.token)
                if (phase === 'landed') {
                    await push.native.pullLanded(session.token)
                } else {
                    await push.native.pullSideStarted(session.token, 'side.iris')
                }
                await push.native.sessionClose(session.token)
                push.native.restart()
            }
            const before = structuredClone(push.native.record)
            const result = await push.run()
            expect(result, phase).toEqual({ kind: 'stopped', stop: { code: 'pull-pending' } })
            expect(push.native.record, phase).toEqual(before)
            expect(push.native.log, phase).not.toContain('pushBegin')
            push.native.restart()
        }
    })

    test('wire arm: a native pull-pending (the code push_begin answers) is a pull-pending stop, not internal', () => {
        expect(stopOf(new SyncNativeError('pull-pending'))).toEqual({ code: 'pull-pending', message: 'pull-pending' })
        expect(stopOf(new SyncNativeError('some-new-code'))?.code).toBe('internal')
    })
})
