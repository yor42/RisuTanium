// @vitest-environment node
/**
 * The push of the sync folder through the root's publication (#410 S3b, D4.1 to D4.8), driven over the recording fake of the
 * native commands, a real store2 profile written by the real producer, real inlays in an in-memory byte store and fakes of the
 * side stores. Rows: S3-ORDER (M7, M52), S3-DEDUPE-R (M27, M66), S3-LOCAL (M10), S3-SIDE (M30), S3-PRECOND, S3-RESUME.
 * "Guard" has no pre-fix base: its red run is the scratch mutant named beside it. Synthetic data only.
 */
import { describe, expect, test, vi } from 'vitest'
import {
    GOOGLE_SEARCH_STORE, IRIS_STORE, PLUGIN_PERMISSIONS_STORE, SAFE_PLUGIN_LS_PREFIX, UI_PREFS_KEYS,
} from '../../rtb/sideStoreConfig'
import { busyKinds, isBusy } from '../../../process/memory/busyActions'
import { id32ToText } from '../objectIds'
import type { RootBody } from '../snapshotRoot'
import { SYNCED_SIDE_IDS } from '../syncSides'
import type { PushResult } from '../syncPush'
import { clearLandedPageForTests, markLandedPageForTests } from '../pullCommit'
import {
    addInlay, CrashError, plainWorld, publishedOf, rootOf, snapIdOf, type PushWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

// The inlay store takes its byte store as an argument; the page's own store selection is not part of these rows.
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) },
}))

const PUT_NAMES = ['putObjects', 'putAssets']

describe('the first push and the order it keeps (S3-ORDER: guard; M7, M52)', () => {
    test('a first push publishes a root whose closure is in the folder, then verify and advance adopt it', async () => {
        const { push } = await plainWorld()
        await addInlay(push, 'inlay-one.png', 'inlay body')
        const result = publishedOf(await push.run())
        expect(push.flushes).toBe(1)
        const root = rootOf(push, result.snapId)
        expect(root.parent).toBeNull()
        expect(root.lineage).toEqual([])
        expect(root.assets).toHaveLength(256)
        expect(root.inlays).toHaveLength(64)
        expect(Object.keys(root.side).sort()).toEqual([...SYNCED_SIDE_IDS].sort())
        for (const oid of result.closure) {
            expect(push.native.objects.has(id32ToText(oid)), id32ToText(oid)).toBe(true)
        }
        const record = push.native.record
        expect(record?.base?.snapId).toBe(result.snapId)
        expect(record?.base?.state).toBe(result.baseState)
        expect(record?.pending).toBeNull()
        expect(push.native.running).toBe(false)
    })

    test('the commands run in durability order: pending, packs by class, table, root, then the verify and advance', async () => {
        const { push } = await plainWorld()
        await addInlay(push, 'inlay-one.png', 'inlay body')
        await push.run()
        const log = push.native.log
        const at = (name: string): number => log.indexOf(name)
        const lastPut = Math.max(...PUT_NAMES.map(name => log.lastIndexOf(name)))
        const firstPut = Math.min(...PUT_NAMES.map(name => log.indexOf(name)).filter(index => index >= 0))
        expect(at('pushBegin')).toBeGreaterThan(-1)
        expect(at('pushBegin')).toBeLessThan(firstPut)
        expect(lastPut).toBeLessThan(at('pushPrepare'))
        expect(at('pushPrepare')).toBeLessThan(at('pushPublishRoot'))
        expect(at('pushPublishRoot')).toBeLessThan(at('pushVerify'))
        expect(at('pushVerify')).toBeLessThan(at('pushAdvance'))
        // Classes ascend: leaf (1), side (5), asset and inlay (3, 4), tree (2, 6, 7).
        const rank = (kind: number): number => kind === 1 ? 0 : kind === 5 ? 1 : kind === 3 || kind === 4 ? 2 : 3
        const ranks = push.native.putLog.map(entry => rank(entry.kind))
        expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
        expect(new Set(ranks)).toEqual(new Set([0, 1, 2, 3]))
    })

    test('pending is durable before the first pack, and the table and the record naming it precede the root', async () => {
        const { push } = await plainWorld()
        push.native.crashAt('before:putObjects')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        expect(push.native.record?.pending?.snapId).toBe(snapIdOf(1))
        expect(push.native.objects.size).toBe(0)

        const second = await plainWorld()
        second.push.native.crashAt('before:pushPublishRoot')
        await expect(second.push.run()).rejects.toBeInstanceOf(CrashError)
        const pending = second.push.native.record?.pending
        expect(pending?.tableGen).not.toBeNull()
        expect(pending?.tableCheck).not.toBeNull()
        expect(pending?.baseState).not.toBeNull()
        expect(second.push.native.tables.has(pending?.tableGen as number)).toBe(true)
        expect(second.push.native.roots.size).toBe(0)
    })
})

describe('the busy mark (D4.1): the sweeps wait for the whole push', () => {
    test('the sync kind is busy inside every native call, then clear after a push and after a throw', async () => {
        const { push } = await plainWorld()
        const seen: boolean[] = []
        push.native.onCall = name => {
            if (name !== 'sessionClose') {
                seen.push(busyKinds().includes('sync') && isBusy())
            }
        }
        publishedOf(await push.run())
        expect(seen.length).toBeGreaterThan(10)
        expect(seen.every(Boolean)).toBe(true)
        expect(busyKinds()).toEqual([])

        push.native.onCall = null
        push.native.restart()
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'a change so the next run writes' })
        push.native.crashAt('before:pushPrepare')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        expect(busyKinds()).toEqual([])
        expect(isBusy()).toBe(false)
    })
})

describe('S4b-LANDEDPAGE (push arm, D:373): a page that holds a landed pull stops `restart` before it waits, flushes or reads anything', () => {
    test('the push answers `restart` with no flush, no native call and no busy mark; a new page pushes again', async () => {
        const { push } = await plainWorld()
        markLandedPageForTests()
        try {
            let busySeen = false
            push.native.onCall = () => { busySeen = busySeen || isBusy() }
            expect(await push.run()).toEqual({ kind: 'stopped', stop: { code: 'restart' } })
            expect(push.flushes).toBe(0)
            expect(push.native.log).toEqual([])
            expect(busySeen).toBe(false)
            expect(busyKinds()).toEqual([])
            expect(push.native.record).toBeNull()
        } finally {
            clearLandedPageForTests()
        }
        push.native.onCall = null
        publishedOf(await push.run())
        expect(push.flushes).toBe(1)
    })
})

describe('nothing changed (A-b2)', () => {
    test('a second run over an unchanged profile finds its state equal to the base, writes no pack and no root', async () => {
        const { push } = await plainWorld()
        await addInlay(push, 'inlay-one.png', 'inlay body')
        await push.run()
        push.native.restart()
        push.native.log.length = 0
        push.native.putLog.length = 0
        const again = await push.run()
        expect(again.kind).toBe('unchanged')
        expect(push.native.log).not.toContain('pushBegin')
        expect(push.native.putLog).toEqual([])
        expect(push.native.roots.size).toBe(1)
    })
})

describe('S3-DEDUPE-R: only what the folder lacks is uploaded (guard; M27, M66)', () => {
    test('after a side-only change only the new side body and the new tree objects go up', async () => {
        const { push } = await plainWorld()
        await push.run()
        push.native.restart()
        push.native.putLog.length = 0
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'changed' })
        const result = publishedOf(await push.run())
        const kinds = push.native.putLog.map(entry => entry.kind)
        expect(kinds.filter(kind => kind === 1)).toEqual([])
        expect(kinds.filter(kind => kind === 5)).toHaveLength(1)
        expect(kinds.filter(kind => kind === 3 || kind === 4)).toEqual([])
        // Nothing but the changed side and the objects above it travel; the root is the only new name.
        expect(result.record?.base).not.toBeNull()
        expect(push.native.putLog.length).toBeLessThan(5)
    })

    test('an oid R holds whose only locations are bad is uploaded again', async () => {
        const { push } = await plainWorld()
        const first = publishedOf(await push.run())
        const leaf = [...push.native.objects].find(([, object]) => object.kind === 1)?.[0] as string
        expect(leaf).toBeDefined()
        push.native.damaged.add(leaf)
        push.native.restart()
        await push.native.readHeads(leaf)
        push.native.putLog.length = 0
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'v2' })
        const second = publishedOf(await push.run())
        expect(push.native.putLog.map(entry => entry.oid)).toContain(leaf)
        expect(second.snapId).not.toBe(first.snapId)
    })

    test('an oid that is not in R is uploaded even though the folder holds it, unless it is in this PC pending packs', async () => {
        const { push } = await plainWorld()
        push.native.crashAt('before:pushPrepare')
        push.native.packObjects = 2
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        const sealed = [...push.native.pendingOids]
        expect(sealed.length).toBeGreaterThan(0)
        push.native.restart()
        push.native.putLog.length = 0
        publishedOf(await push.run())
        const again = push.native.putLog.map(entry => entry.oid)
        for (const oid of sealed) {
            expect(again, oid).not.toContain(oid)
        }
    })
})

describe('S3-LOCAL and S3-SIDE: the seven synced stores travel, the device-local ones never do (guard; M10, M30)', () => {
    test('with every store populated the root names exactly the seven and no body holds device-local data', async () => {
        const { push } = await plainWorld()
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'synced-value' })
        push.sides.forage(GOOGLE_SEARCH_STORE).data.set('k', { v: 'synced-google' })
        push.sides.forage(PLUGIN_PERMISSIONS_STORE).data.set('perm', { v: 'SECRET-PERMISSION' })
        push.sides.storage.data.set(`${SAFE_PLUGIN_LS_PREFIX}one`, 'ls-value')
        push.sides.storage.data.set(UI_PREFS_KEYS[0], 'SECRET-UI-PREF')
        const result = publishedOf(await push.run())
        const root = rootOf(push, result.snapId)
        expect(Object.keys(root.side).sort()).toEqual([...SYNCED_SIDE_IDS].sort())
        const bodies = [...push.native.objects.values()].filter(object => object.kind === 5).map(object => new TextDecoder().decode(object.plain)).join('')
        expect(bodies).toContain('synced-value')
        expect(bodies).toContain('ls-value')
        expect(bodies).not.toContain('SECRET-PERMISSION')
        expect(bodies).not.toContain('SECRET-UI-PREF')
        expect(push.sides.opened).not.toContain(`${PLUGIN_PERMISSIONS_STORE.name}/${PLUGIN_PERMISSIONS_STORE.storeName ?? 'keyvaluepairs'}`)
        expect(push.sides.opened.length).toBeGreaterThan(0)
    })

    test('a change of one side alone changes its oid and the state, so the push runs and publishes the new body', async () => {
        const { push } = await plainWorld()
        const first = publishedOf(await push.run())
        const before = rootOf(push, first.snapId)
        push.native.restart()
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'only the side changed' })
        const second = publishedOf(await push.run())
        const after = rootOf(push, second.snapId)
        expect(after.side['side.iris']).not.toBe(before.side['side.iris'])
        expect(after.side['side.google-search']).toBe(before.side['side.google-search'])
        expect(after.state).not.toBe(before.state)
        expect(after.manifest.oid).toBe(before.manifest.oid)
        expect(after.parent).toBe(first.snapId)
        expect(after.lineage).toEqual([first.snapId])
    })
})

describe('S3-PRECOND: the stops before any write (guard; M-s3k, M-s3l)', () => {
    async function adopted(): Promise<{ push: PushWorld, first: Extract<PushResult, { kind: 'published' }> }> {
        const { push } = await plainWorld()
        const first = publishedOf(await push.run())
        push.native.restart()
        push.native.log.length = 0
        return { push, first }
    }

    const writes = (push: PushWorld): string[] => push.native.log.filter(name => !['view', 'baseRead', 'readObjects', 'sessionOpen', 'sessionClose', 'slotsList', 'recover', 'need', 'hashAssets'].includes(name))

    test('a second tip on the base stops not-fast-forward with the ahead case, and nothing is written', async () => {
        const { push, first } = await adopted()
        const base = rootOf(push, first.snapId)
        const other: RootBody = { ...base, snapId: 'b'.repeat(26), parent: first.snapId, lineage: [first.snapId, ...base.lineage] }
        push.native.plantRoot(other.snapId, new TextEncoder().encode(JSON.stringify(other)))
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'local change' })
        const recordBefore = JSON.stringify(push.native.record)
        const rootsBefore = [...push.native.roots.keys()]
        push.native.log.length = 0
        const result = await push.run()
        expect(result).toEqual({ kind: 'stopped', stop: { code: 'not-fast-forward', case: 'ahead' } })
        expect(writes(push)).toEqual([])
        expect(JSON.stringify(push.native.record)).toBe(recordBefore)
        expect([...push.native.roots.keys()]).toEqual(rootsBefore)
    })

    test('a first push beside another PC root stops with the join case', async () => {
        const { push, first } = await adopted()
        const base = rootOf(push, first.snapId)
        push.native.record = null
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'local change' })
        push.native.log.length = 0
        const result = await push.run()
        expect(result).toEqual({ kind: 'stopped', stop: { code: 'not-fast-forward', case: 'join' } })
        expect(base.snapId).toBe(first.snapId)
        expect(push.native.record).toBeNull()
    })

    test('a newer root, a newer index and a newer base record stop newer and leave the record bytes alone', async () => {
        for (const how of ['root', 'index', 'record'] as const) {
            const { push, first } = await adopted()
            push.sides.forage(IRIS_STORE).data.set('k', { v: `change ${how}` })
            const before = JSON.stringify(push.native.record)
            if (how === 'root') {
                push.native.plantRoot('c'.repeat(26), null, 'newer')
            } else if (how === 'index') {
                push.native.newerIndex = true
            } else {
                push.native.recordNewer = true
            }
            push.native.log.length = 0
            const result = await push.run()
            expect(result, how).toEqual({ kind: 'stopped', stop: expect.objectContaining({ code: 'newer' }) })
            expect(writes(push), how).toEqual([])
            if (how !== 'record') {
                expect(JSON.stringify(push.native.record), how).toBe(before)
            }
            expect(first.snapId).toBeDefined()
        }
    })

    test('an ok root whose body is rts 2, or whose max is above this build, stops newer with the record untouched and the close discarding', async () => {
        for (const how of ['rts', 'max'] as const) {
            const { push, first } = await adopted()
            const base = rootOf(push, first.snapId)
            const planted = how === 'rts'
                ? { ...base, snapId: 'c'.repeat(26), rts: 2 }
                : { ...base, snapId: 'c'.repeat(26), max: { ...base.max, frameFmt: 99 } }
            push.native.plantRoot('c'.repeat(26), new TextEncoder().encode(JSON.stringify(planted)))
            push.sides.forage(IRIS_STORE).data.set('k', { v: `change ${how}` })
            const before = JSON.stringify(push.native.record)
            push.native.log.length = 0
            push.native.closes.length = 0
            const result = await push.run()
            expect(result, how).toEqual({ kind: 'stopped', stop: expect.objectContaining({ code: 'newer' }) })
            expect(writes(push), how).toEqual([])
            expect(push.native.log, how).not.toContain('recover')
            expect(JSON.stringify(push.native.record), how).toBe(before)
            expect(push.native.closes, how).toEqual([{ discard: true }])
        }
    })

    test('a local unit newer than this build stops newer and the close discards; an ordinary stop does not', async () => {
        const { push } = await adopted()
        const { PortableError } = await import('../portable')
        push.deps.assets.listSized = async () => {
            throw new PortableError('newer', 'A local unit is newer than this build.')
        }
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'x' })
        push.native.closes.length = 0
        expect(await push.run()).toEqual({ kind: 'stopped', stop: expect.objectContaining({ code: 'newer' }) })
        expect(push.native.closes).toEqual([{ discard: true }])

        const ordinary = await adopted()
        ordinary.push.native.recordDamaged = true
        ordinary.push.native.closes.length = 0
        expect(await ordinary.push.run()).toEqual({ kind: 'stopped', stop: { code: 'base-damaged' } })
        expect(ordinary.push.native.closes).toEqual([{ discard: false }])
    })

    test('a damaged base record stops base-damaged and is kept', async () => {
        const { push } = await adopted()
        push.native.recordDamaged = true
        const result = await push.run()
        expect(result).toEqual({ kind: 'stopped', stop: { code: 'base-damaged' } })
        expect(push.native.recordDamaged).toBe(true)
        expect(writes(push)).toEqual([])
    })

    test('a pending push that carries a choice stops with the choice case', async () => {
        const { push } = await adopted()
        const record = push.native.ensureRecord()
        record.pending = { kind: 'push', snapId: 'd'.repeat(26), packs: [], choice: { kind: 'mine' }, tableGen: null, tableCheck: null, baseState: null }
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'x' })
        const result = await push.run()
        expect(result).toEqual({ kind: 'stopped', stop: { code: 'needs-choice', case: 'choice' } })
    })

    test('a table that is gone with a base asks for a choice (case table); the ask is S5', async () => {
        const { push } = await adopted()
        push.native.tables.clear()
        push.sides.forage(IRIS_STORE).data.set('k', { v: 'x' })
        const result = await push.run()
        expect(result).toEqual({ kind: 'stopped', stop: { code: 'needs-choice', case: 'table' } })
        expect(writes(push)).toEqual([])
    })
})

describe('S3-RESUME: a crashed push resumes over its own packs (guard; M-s3c2)', () => {
    test('after a crash with sealed packs the next push begins over them, does not send their objects again, and adopts', async () => {
        const { push } = await plainWorld()
        push.native.packObjects = 1
        push.native.crashAt('before:pushPrepare')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        const pending = push.native.record?.pending
        expect(pending?.packs.length).toBeGreaterThanOrEqual(2)
        const carriedBefore = pending?.packs.length as number
        push.native.restart()
        push.native.putLog.length = 0
        const begin = push.native.pushBegin.bind(push.native)
        let carried = -1
        push.native.pushBegin = async (token, snapId, choice) => {
            const answer = await begin(token, snapId, choice)
            carried = answer.carried
            return answer
        }
        const result = await push.run()
        publishedOf(result)
        expect(carried).toBe(carriedBefore)
        expect(push.native.record?.pending).toBeNull()
        expect(push.native.record?.base?.snapId).toBe(snapIdOf(2))
    })
})
