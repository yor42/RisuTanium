// @vitest-environment node
/**
 * The portable build of the store2 tree for the sync folder (#410 S3a): the opt-in `trust` hook of the `.rtb` export walk,
 * the portable parents and manifest, the omission and stop rules of MC-14970, the table shortcut and `max`. The store is
 * written by the real producer (`rtbWorld`: `encodeDatabase` with the real list derivation) and the failures are real
 * flipped, removed or newer frames of it.
 *
 * Labels: "guard" tests new behaviour with no pre-fix base (its red run is the scratch mutant named beside it); "compat"
 * passes before and after.
 */
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { Store2BackendFailureError, createMemoryBackend, type MemoryBackend, type Store2Backend } from 'src/ts/storage/store2/backend'
import { decodeFrame, keyOfTail, newManifestKey, refsOfWith, UNIT_TYPE, type UnitType } from 'src/ts/storage/store2/format'
import { exportClosure, ExportClosureError, type ExportUnit, type TrustedChild } from 'src/ts/storage/store2/rtb/exportClosure'
import { WALK_PARENT_TYPES, WALK_TABLE } from 'src/ts/storage/store2/rtb/rows'
import {
    conversationUnitsOf, damagedFrame, moveCurrent, newerTypeFrame, reachedTails, rtbWorld, type RtbWorld,
} from 'src/ts/storage/tests/store2/rtbFixtures'
import { id32ToText, oidOf } from '../objectIds'
import { buildPortable, KIND_LEAF, KIND_PARENT, PortableError, portableCodeOf, type PortableResult } from '../portable'
import type { SyncTable, TableEntry } from '../syncTable'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const K_ID = new Uint8Array(32).map((_, i) => i + 1)
const OTHER_K_ID = new Uint8Array(32).map((_, i) => 200 - i)
const TASK_ROW = '2:fixed.taskPresets[]'
const ALT_ROW = '3:entries[].chats[].alt[]'

let world: RtbWorld

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
})

const textOf = (oid: Uint8Array): string => id32ToText(oid)
const frameOfTail = (tail: string): Uint8Array => world.store.get(keyOfTail(tail)) as Uint8Array

async function build(backend: Store2Backend, table: SyncTable | null = null, kId = K_ID): Promise<PortableResult> {
    return await buildPortable({ backend, kId, table })
}

async function stop(promise: Promise<unknown>): Promise<PortableError> {
    try {
        await promise
    } catch (error) {
        expect(error).toBeInstanceOf(PortableError)
        return error as PortableError
    }
    throw new Error('The build did not stop.')
}

function bodyOf(result: PortableResult, oid: Uint8Array): Record<string, unknown> {
    const source = result.sources.get(textOf(oid))
    if (source === undefined || source.kind !== 'parent') {
        throw new Error('No portable parent under that oid.')
    }
    const frame = decodeFrame(source.frame)
    if (frame.status !== 'ok') {
        throw new Error('The portable parent does not decode.')
    }
    return JSON.parse(new TextDecoder().decode(frame.payload)) as Record<string, unknown>
}

function parentTypeOf(result: PortableResult, oid: Uint8Array): UnitType {
    const source = result.sources.get(textOf(oid))
    if (source === undefined || source.kind !== 'parent') {
        throw new Error('No portable parent under that oid.')
    }
    return source.frame[5] as UnitType
}

describe('the trust hook of the export walk (guard; the absent-hook path is compat)', () => {
    async function walk(extra: { trust?: (child: TrustedChild) => boolean, onTrusted?: (child: TrustedChild) => void } = {}): Promise<ExportUnit[]> {
        const units: ExportUnit[] = []
        await exportClosure(await world.open(), { onUnits: async batch => { units.push(...batch) }, ...extra })
        return units
    }

    test('compat: without trust every reached unit is emitted, exactly as before', async () => {
        const units = await walk()
        expect(units.map(unit => unit.tail).sort()).toEqual([...reachedTails(world)].sort())
    })

    test('trust is asked once for each fresh leaf that is not a derived list, never for a parent or a list', async () => {
        const asked: TrustedChild[] = []
        await walk({ trust: child => { asked.push(child); return false } })
        const types = new Set(asked.map(child => child.type))
        for (const type of WALK_PARENT_TYPES) {
            expect(types.has(type), `parent type ${type}`).toBe(false)
        }
        expect(types.has(UNIT_TYPE.assetList)).toBe(false)
        expect(types.has(UNIT_TYPE.inlayList)).toBe(false)
        expect(new Set(asked.map(child => child.tail)).size).toBe(asked.length)
        for (const child of asked) {
            const frame = frameOfTail(child.tail)
            expect([child.bytes, child.type]).toEqual([frame.length, frame[5]])
        }
    })

    test('a trusted child is not emitted and is reported with the Ref that named it; the rest is unchanged', async () => {
        const all = await walk()
        const trusted: TrustedChild[] = []
        const target = all.find(unit => unit.type === UNIT_TYPE.preset) as ExportUnit
        const units = await walk({ trust: child => child.tail === target.tail, onTrusted: child => { trusted.push(child) } })
        expect(trusted.map(child => child.tail)).toEqual([target.tail])
        expect(units.map(unit => unit.tail).sort()).toEqual(all.map(unit => unit.tail).filter(tail => tail !== target.tail).sort())
    })

    test('a trusted leaf that is damaged in the store is not judged', async () => {
        const target = world.keysOfType(UNIT_TYPE.preset)[0]
        const backend = await world.open(new Map([[target, damagedFrame(world.store.get(target) as Uint8Array)]]))
        const failed = exportClosure(backend, { onUnits: async () => {} })
        await expect(failed).rejects.toBeInstanceOf(ExportClosureError)
        await expect(exportClosure(backend, { onUnits: async () => {}, trust: child => child.tail === target.slice('store2/'.length) })).resolves.toBeDefined()
    })
})

describe('the portable tree (guard)', () => {
    let first: PortableResult

    beforeAll(async () => {
        first = await build(await world.open())
    })

    test('every source hashes to the oid it is filed under, by its own kind', () => {
        for (const [text, source] of first.sources) {
            const oid = source.kind === 'parent'
                ? oidOf(K_ID, KIND_PARENT, source.frame)
                : oidOf(K_ID, KIND_LEAF, frameOfTail(source.tail))
            expect(textOf(oid)).toBe(text)
        }
        expect(first.sources.has(textOf(first.manifestOid))).toBe(true)
    })

    test('the manifest drops seq, createdAt, req and fixed.legacyKeep and keeps the rest', () => {
        const manifest = bodyOf(first, first.manifestOid)
        for (const field of ['seq', 'createdAt', 'req']) {
            expect(manifest, field).not.toHaveProperty(field)
        }
        expect(manifest.fixed).not.toHaveProperty('legacyKeep')
        expect(manifest).toHaveProperty('shards')
        expect(manifest).toHaveProperty('shardCount')
        expect(manifest).toHaveProperty('fmt')
        const stored = JSON.parse(new TextDecoder().decode((decodeFrame(world.store.get(world.manifestKey) as Uint8Array) as { payload: Uint8Array }).payload)) as { req: string[] }
        expect(first.req).toEqual(stored.req)
    })

    test('every walked Ref of every parent names an oid of the tree with that frame length and checksum', () => {
        let checked = 0
        for (const source of first.sources.values()) {
            if (source.kind !== 'parent') {
                continue
            }
            const type = source.frame[5] as UnitType
            const frame = decodeFrame(source.frame)
            if (frame.status !== 'ok') {
                throw new Error('A portable parent does not decode.')
            }
            const body = JSON.parse(new TextDecoder().decode(frame.payload)) as object
            for (const target of refsOfWith(WALK_TABLE, type, body)) {
                const child = first.sources.get(target.tail)
                expect(child, target.tail).toBeDefined()
                const bytes = child?.kind === 'parent' ? child.frame : frameOfTail((child as { tail: string }).tail)
                expect(target.bytes).toBe(bytes.length)
                expect(target.crc).toBe(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(bytes.length - 4, true))
                checked++
            }
        }
        expect(checked).toBeGreaterThan(20)
    })

    test('the table lists every leaf the walk saw with its Ref length, checksum and fmt; eligible counts the leaves that are not lists', async () => {
        // Two tails with equal frames share an oid, so the sources hold one entry for them.
        const leafOids = [...first.sources].filter(([, source]) => source.kind === 'leaf').map(([text]) => text).sort()
        expect([...new Set([...first.table.values()].map(entry => textOf(entry.oid)))].sort()).toEqual(leafOids)
        for (const [tail, entry] of first.table) {
            const frame = frameOfTail(tail)
            expect([entry.bytes, entry.fmt]).toEqual([frame.length, frame[4]])
            expect(textOf(entry.oid)).toBe(textOf(oidOf(K_ID, KIND_LEAF, frame)))
        }
        const lists = new Set<UnitType>([UNIT_TYPE.assetList, UNIT_TYPE.inlayList])
        const expected = [...reachedTails(world)].filter(tail => {
            const type = frameOfTail(tail)[5] as UnitType
            return type !== UNIT_TYPE.manifest && !WALK_PARENT_TYPES.has(type) && !lists.has(type)
        })
        expect(first.eligible).toBe(expected.length)
        expect(first.hits).toBe(0)
    })

    test('the build is deterministic, and another K_id gives other oids throughout', async () => {
        const again = await build(await world.open())
        expect(textOf(again.manifestOid)).toBe(textOf(first.manifestOid))
        expect([...again.sources.keys()]).toEqual([...first.sources.keys()])
        const other = await build(await world.open(), null, OTHER_K_ID)
        expect(textOf(other.manifestOid)).not.toBe(textOf(first.manifestOid))
        expect([...other.sources.keys()].filter(text => first.sources.has(text))).toEqual([])
    })

    test('the portable manifest is a manifest-type frame and the types of the tree are ascending in max', () => {
        expect(parentTypeOf(first, first.manifestOid)).toBe(UNIT_TYPE.manifest)
        expect(first.max.unitTypes).toEqual([...first.max.unitTypes].sort((a, b) => a - b))
        expect(first.max.unitTypes).toContain(UNIT_TYPE.manifest)
        expect(first.max.frameFmt).toBeGreaterThanOrEqual(1)
        expect(first.max.codec).toBe(0)
    })
})

describe('S3-MAXV: max covers a table hit (guard; M-s3x)', () => {
    test('the only leaf of a type is a table hit: its type still counts', async () => {
        const full = await build(await world.open())
        const counts = new Map<number, number>()
        for (const tail of full.table.keys()) {
            const type = frameOfTail(tail)[5]
            counts.set(type, (counts.get(type) ?? 0) + 1)
        }
        const lists = new Set<number>([UNIT_TYPE.assetList, UNIT_TYPE.inlayList])
        const sole = [...counts].filter(([type, count]) => count === 1 && !lists.has(type)).map(([type]) => type)
        expect(sole.length).toBeGreaterThan(0)
        const hit = await build(await world.open(), full.table)
        expect(hit.hits).toBe(hit.eligible)
        expect(hit.max).toEqual(full.max)
        for (const type of sole) {
            expect(hit.max.unitTypes).toContain(type)
        }
    })

    test('the fmt of a hit comes from the table', async () => {
        const full = await build(await world.open())
        const raised = new Map<string, TableEntry>([...full.table].map(([tail, entry]) => [tail, { ...entry, fmt: 9 }]))
        const hit = await build(await world.open(), raised)
        expect(hit.max.frameFmt).toBe(9)
    })
})

describe('S3-UNIT: MC-14970 omissions and stops (guard; M-s3m, M-s3n, M-s3rt)', () => {
    const damage = (key: string): ReadonlyMap<string, Uint8Array | null> => new Map([[key, damagedFrame(world.store.get(key) as Uint8Array)]])

    test('a damaged task preset is omitted as unreadable at its row and leaves the manifest without its Ref', async () => {
        const key = world.keysOfType(UNIT_TYPE.taskPreset)[0]
        const tail = key.slice('store2/'.length)
        const clean = await build(await world.open())
        const result = await build(await world.open(damage(key)))
        expect(result.omitted).toEqual([{ kind: 'unit', ref: `${TASK_ROW}/${tail}`, reason: 'unreadable' }])
        expect(result.table.has(tail)).toBe(false)
        expect(textOf(result.manifestOid)).not.toBe(textOf(clean.manifestOid))
        const refs = (bodyOf(result, result.manifestOid).fixed as { taskPresets?: unknown[] }).taskPresets ?? []
        const cleanRefs = (bodyOf(clean, clean.manifestOid).fixed as { taskPresets?: unknown[] }).taskPresets ?? []
        expect(refs).toHaveLength(cleanRefs.length - 1)
    })

    test('a damaged chat alternatives unit is omitted at its row and the shard loses the Ref', async () => {
        const key = world.keysOfType(UNIT_TYPE.chatAlt)[0]
        const tail = key.slice('store2/'.length)
        const result = await build(await world.open(damage(key)))
        expect(result.omitted).toEqual([{ kind: 'unit', ref: `${ALT_ROW}/${tail}`, reason: 'unreadable' }])
    })

    test('an absent task preset is omitted too (the unit cannot heal in place)', async () => {
        const key = world.keysOfType(UNIT_TYPE.taskPreset)[0]
        const result = await build(await world.open(new Map([[key, null]])))
        expect(result.omitted.map(item => item.ref)).toEqual([`${TASK_ROW}/${key.slice('store2/'.length)}`])
    })

    test('a damaged conversation chunk omits the conversation by id and removes its entry; its healthy units are hashed but not uploaded', async () => {
        const [conversation] = conversationUnitsOf(world)
        const clean = await build(await world.open())
        const result = await build(await world.open(damage(conversation.chunkKeys[0])))
        expect(result.omitted).toEqual([{ kind: 'unit', ref: conversation.id, reason: 'unreadable' }])
        const recordTail = conversation.recordKey.slice('store2/'.length)
        expect(result.table.has(recordTail)).toBe(true)
        const recordOid = textOf(clean.table.get(recordTail)?.oid as Uint8Array)
        expect(clean.sources.has(recordOid)).toBe(true)
        expect(result.sources.has(recordOid)).toBe(false)
        expect(result.table.has(conversation.chunkKeys[0].slice('store2/'.length))).toBe(false)
        expect(textOf(result.manifestOid)).not.toBe(textOf(clean.manifestOid))
    })

    test('a damaged chat chunk stops with store-damaged and names the closure failure', async () => {
        const key = keyOfTail(world.refsByRow.get('3:entries[].chats[].chunks[]')?.[0] as string)
        const error = await stop(build(await world.open(damage(key))))
        expect(error.code).toBe('store-damaged')
        expect(error.closure?.kind).toBe('damaged')
        expect(error.closure?.key).toBe(key)
    })

    test('a damaged committed manifest frame (export kind root) stops with store-damaged, not io', async () => {
        const error = await stop(build(await world.open(damage(world.manifestKey))))
        expect(error.closure?.kind).toBe('root')
        expect(error.code).toBe('store-damaged')
    })

    test('a store that was never committed also arrives as root and stops with store-damaged', async () => {
        const error = await stop(build(createMemoryBackend()))
        expect(error.closure?.kind).toBe('root')
        expect(error.code).toBe('store-damaged')
    })

    test('a missing unit outside the omittable rows stops with store-damaged', async () => {
        const key = world.keysOfType(UNIT_TYPE.preset)[0]
        const error = await stop(build(await world.open(new Map([[key, null]]))))
        expect([error.closure?.kind, error.code]).toEqual(['missing', 'store-damaged'])
    })

    test('a unit of a newer format stops with newer, even at an omittable row', async () => {
        for (const key of [world.keysOfType(UNIT_TYPE.taskPreset)[0], world.keysOfType(UNIT_TYPE.preset)[0]]) {
            const error = await stop(build(await world.open(new Map([[key, newerTypeFrame(world.store.get(key) as Uint8Array)]]))))
            expect(error.code, key).toBe('newer')
        }
    })

    test('a backend failure stops with io', async () => {
        const inner: MemoryBackend = await world.open()
        const failing: Store2Backend = {
            ...inner,
            readUnits: async keys => {
                if (keys.includes(world.keysOfType(UNIT_TYPE.preset)[0])) {
                    throw new Store2BackendFailureError('the disk failed')
                }
                return inner.readUnits(keys)
            },
        }
        const error = await stop(build(failing))
        expect(error.code).toBe('io')
    })

    test('a current that moved during the walk stops with moved, not store-damaged', async () => {
        const key = world.keysOfType(UNIT_TYPE.characterCore)[0]
        const inner = await world.open(damage(key))
        const shardKeys = new Set(world.keysOfType(UNIT_TYPE.shard))
        let moved = false
        const racing: Store2Backend = {
            ...inner,
            readUnits: async keys => {
                if (!moved && keys.some(candidate => shardKeys.has(candidate))) {
                    moved = true
                    await moveCurrent(inner, newManifestKey(world.env), world.env)
                }
                return inner.readUnits(keys)
            },
        }
        const error = await stop(build(racing))
        expect(error.code).toBe('moved')
    })

    test('the mapping of every export failure kind', () => {
        expect(portableCodeOf('root')).toBe('store-damaged')
        expect(portableCodeOf('missing')).toBe('store-damaged')
        expect(portableCodeOf('damaged')).toBe('store-damaged')
        expect(portableCodeOf('conflict')).toBe('store-damaged')
        expect(portableCodeOf('too-new')).toBe('newer')
        expect(portableCodeOf('moved')).toBe('moved')
        expect(portableCodeOf('unreadable')).toBe('io')
    })

    test('an omission leaves the oids of the other units alone: a second run over the same damage is the same tree', async () => {
        const key = world.keysOfType(UNIT_TYPE.taskPreset)[0]
        const one = await build(await world.open(damage(key)))
        const two = await build(await world.open(damage(key)))
        expect(textOf(two.manifestOid)).toBe(textOf(one.manifestOid))
    })
})
