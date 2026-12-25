// @vitest-environment node
/**
 * The end of the push and what a crash leaves (#410 S3b, D4.9 to D4.13), driven over the recording fake of the native
 * commands with named crash points: the verify and the advance of the base, the recovery of a pending push, the verify-failed
 * roots, the own-tip repair and the key session after a throw. Rows: S3-CRASH (a to d; M33, M34, M81), S3-VFKEEP (M-s3o,
 * M-s3v1), S3-VFNULL (M-s3v2), S3-VFNOADOPT (M-s3v4), S3-VERIFYALL (M69, M-s3p), S3-OWNTIP (M28), S3-MAXV (M-s3x),
 * S3-CARRY (M78, M79), S3-TABLEKEEP, S3-OWNTEMP, S3-KEYS and the precondition-1-before-recovery case of S3-PRECOND.
 * "Guard" has no pre-fix base: its red run is the scratch mutant named beside it. Synthetic data only.
 */
import { describe, expect, test, vi } from 'vitest'
import { IRIS_STORE } from '../../rtb/sideStoreConfig'
import { id32FromText, id32ToText } from '../objectIds'
import type { PushResult } from '../syncPush'
import { decodeSyncTable } from '../syncTable'
import { bytesOfText, CrashError, LITERAL_BYTES, LITERAL_KEY, plainWorld, publishedOf, rootOf, snapIdOf, type PushWorld } from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) },
}))

function edit(push: PushWorld, value: string): void {
    push.sides.forage(IRIS_STORE).data.set('k', { v: value })
}

function callsOf(push: PushWorld, name: string): number {
    return push.native.log.filter(entry => entry === name).length
}

function unchangedOf(result: PushResult): Extract<PushResult, { kind: 'unchanged' }> {
    if (result.kind !== 'unchanged') {
        throw new Error(`Expected an unchanged run, got ${result.kind}${result.kind === 'stopped' ? ` ${JSON.stringify(result.stop)}` : ''}`)
    }
    return result
}

/** One adopted push; the fake is restarted and its log cleared, as the next run would find it. */
async function adopt(push: PushWorld): Promise<string> {
    const first = publishedOf(await push.run())
    push.native.restart()
    push.native.log.length = 0
    return first.snapId
}

describe('S3-CRASH: a push killed after its root is adopted by the next run (guard; M33, M34, M81)', () => {
    test('(a) killed after the root and before the base: the next run re-verifies, adopts, and finds nothing to push', async () => {
        const { push } = await plainWorld()
        push.native.crashAt('after:pushPublishRoot')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        expect(push.native.roots.has(snapIdOf(1))).toBe(true)
        expect(push.native.record?.base).toBeNull()
        expect(push.native.record?.pending?.snapId).toBe(snapIdOf(1))
        push.native.restart()
        push.native.log.length = 0
        const again = unchangedOf(await push.run())
        expect(again.kind).toBe('unchanged')
        expect(push.native.record?.base?.snapId).toBe(snapIdOf(1))
        expect(push.native.record?.pending).toBeNull()
        expect(callsOf(push, 'pushVerify')).toBe(1)
        expect(callsOf(push, 'pushAdvance')).toBe(1)
        expect(callsOf(push, 'pushBegin')).toBe(0)
        expect(push.native.roots.size).toBe(1)
    })

    test('(b) killed before the verify, then an edit: the root is adopted whatever the local state, then an ordinary fast-forward push', async () => {
        const { push } = await plainWorld()
        push.native.crashAt('before:pushVerify')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        const recorded = push.native.record?.pending?.baseState
        expect(recorded).toBeTruthy()
        push.native.restart()
        edit(push, 'an edit after the crash')
        const second = publishedOf(await push.run())
        expect(push.native.verifiedClosures.map(call => call.snapId)).toEqual([snapIdOf(1), snapIdOf(2)])
        const root = rootOf(push, second.snapId)
        expect(root.parent).toBe(snapIdOf(1))
        expect(root.lineage).toEqual([snapIdOf(1)])
        expect(push.native.record?.base?.snapId).toBe(snapIdOf(2))
        expect(push.native.record?.base?.state).not.toBe(recorded)
    })

    test('(c) a root that failed verify is never adopted by the next run, which supersedes it', async () => {
        const { push } = await plainWorld()
        push.native.failVerify.add(snapIdOf(1))
        expect(await push.run()).toEqual({ kind: 'stopped', stop: { code: 'verify-failed' } })
        expect(push.native.record?.base).toBeNull()
        expect(push.native.record?.pending?.snapId).toBe(snapIdOf(1))
        expect(push.native.record?.verifyFailed).toEqual([snapIdOf(1)])
        push.native.restart()
        push.native.failVerify.clear()
        const second = publishedOf(await push.run())
        expect(push.native.verifiedClosures.map(call => call.snapId)).toEqual([snapIdOf(1), snapIdOf(2)])
        expect(rootOf(push, second.snapId).supersedes).toContain(snapIdOf(1))
        expect(push.native.record?.base?.snapId).toBe(snapIdOf(2))
        expect(push.native.record?.verifyFailed).toEqual([])
    })

    test('(d) killed after the root with a permanent omission: adopted with pending.baseState, and the next run does not push', async () => {
        const { push } = await plainWorld()
        const { NAMED_BYTES, NAMED_KEY } = await import('./syncNativeFake')
        push.native.assets.set(NAMED_KEY, NAMED_BYTES.map((byte, index) => index === 0 ? byte ^ 0xff : byte))
        push.native.crashAt('before:pushVerify')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        const recorded = push.native.record?.pending?.baseState
        push.native.restart()
        const again = unchangedOf(await push.run())
        expect(push.native.record?.base?.state).toBe(recorded)
        expect(again.kind).toBe('unchanged')
        expect(push.native.roots.size).toBe(1)
    })
})

describe('S3-CRASH (recovery verify): the pending root is verified over its whole closure, reused oids included', () => {
    test('a reused oid that lost its only good location after the crash fails the recovery verify, the root is not adopted and the next root supersedes it', async () => {
        const { push } = await plainWorld()
        const first = publishedOf(await push.run())
        push.native.restart()
        push.native.putLog.length = 0
        edit(push, 'a second root, killed right after its root')
        push.native.crashAt('after:pushPublishRoot')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        const sent = new Set(push.native.putLog.map(entry => entry.oid))
        const reused = first.closure.map(id32ToText).find(oid => !sent.has(oid) && push.native.objects.get(oid)?.kind === 1)
        expect(reused).toBeDefined()
        push.native.damaged.add(reused as string)
        push.native.restart()
        await push.native.readHeads(reused as string)
        push.native.log.length = 0
        push.native.verifiedClosures.length = 0
        const third = publishedOf(await push.run())
        const [recovery] = push.native.verifiedClosures
        expect(recovery.snapId).toBe(snapIdOf(2))
        expect(recovery.closure).toContain(reused)
        expect(third.snapId).toBe(snapIdOf(3))
        expect(rootOf(push, third.snapId).supersedes).toContain(snapIdOf(2))
        expect(rootOf(push, third.snapId).parent).toBe(first.snapId)
        expect(push.native.record?.base?.snapId).toBe(third.snapId)
    })
})

describe('S3-VFKEEP: a failed root stays recorded until a root supersedes it (guard; M-s3o, M-s3v1)', () => {
    test('push_begin of the next push keeps it, precondition 2 passes, and the new root has the old base as parent and supersedes it', async () => {
        const { push } = await plainWorld()
        const b0 = await adopt(push)
        edit(push, 'one')
        push.native.failVerify.add(snapIdOf(2))
        expect(await push.run()).toEqual({ kind: 'stopped', stop: { code: 'verify-failed' } })
        expect(push.native.record?.verifyFailed).toEqual([snapIdOf(2)])
        expect(push.native.record?.base?.snapId).toBe(b0)
        push.native.restart()
        push.native.failVerify.clear()
        edit(push, 'two')
        push.native.crashAt('before:pushPublishRoot')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        expect(push.native.record?.verifyFailed).toEqual([snapIdOf(2)])
        push.native.restart()
        const next = publishedOf(await push.run())
        const root = rootOf(push, next.snapId)
        expect(root.parent).toBe(b0)
        expect(root.supersedes).toContain(snapIdOf(2))
        expect(push.native.record?.verifyFailed).toEqual([])
        expect(push.native.record?.base?.snapId).toBe(next.snapId)
        // The base root's supersedes travels on to the next root.
        push.native.restart()
        edit(push, 'three')
        const after = publishedOf(await push.run())
        expect(rootOf(push, after.snapId).supersedes).toContain(snapIdOf(2))
    })
})

describe('S3-VFNULL: with no base, a failed first root is superseded with parent null (guard; M-s3v2)', () => {
    for (const how of ['ok', 'damaged'] as const) {
        test(`the failed root reads ${how}: the next push publishes with no parent and supersedes it`, async () => {
            const { push } = await plainWorld()
            push.native.failVerify.add(snapIdOf(1))
            expect(await push.run()).toEqual({ kind: 'stopped', stop: { code: 'verify-failed' } })
            push.native.restart()
            push.native.failVerify.clear()
            if (how === 'damaged') {
                push.native.plantRoot(snapIdOf(1), null, 'damaged')
            }
            const second = publishedOf(await push.run())
            const root = rootOf(push, second.snapId)
            expect(root.parent).toBeNull()
            expect(root.lineage).toEqual([])
            expect(root.supersedes).toContain(snapIdOf(1))
            expect(push.native.record?.base?.snapId).toBe(second.snapId)
            expect(push.native.record?.verifyFailed).toEqual([])
        })
    }
})

describe('S3-VFNOADOPT: a pending root in verifyFailed is treated as absent (guard; M-s3v4)', () => {
    test('even when a re-verify would now pass, recovery issues no verify and no advance for it', async () => {
        const { push } = await plainWorld()
        push.native.failVerify.add(snapIdOf(1))
        expect(await push.run()).toEqual({ kind: 'stopped', stop: { code: 'verify-failed' } })
        push.native.restart()
        push.native.failVerify.clear()
        push.native.log.length = 0
        push.native.verifiedClosures.length = 0
        const second = publishedOf(await push.run())
        expect(push.native.verifiedClosures.map(call => call.snapId)).toEqual([second.snapId])
        expect(callsOf(push, 'pushAdvance')).toBe(1)
        expect(push.native.record?.base?.snapId).toBe(second.snapId)
        expect(second.snapId).not.toBe(snapIdOf(1))
    })
})

describe('S3-VERIFYALL (page half): the verify covers the whole closure, reused oids included (guard; M69, M-s3p)', () => {
    test('a second push verifies the oids it did not upload, and a reused oid damaged by then fails the verify', async () => {
        const { push } = await plainWorld()
        const first = publishedOf(await push.run())
        push.native.restart()
        push.native.putLog.length = 0
        edit(push, 'a side-only change')
        const second = publishedOf(await push.run())
        const sent = new Set(push.native.putLog.map(entry => entry.oid))
        const reused = first.closure.map(id32ToText).filter(oid => !sent.has(oid) && push.native.objects.get(oid)?.kind === 1)
        expect(reused.length).toBeGreaterThan(0)
        const given = push.native.verifiedClosures[push.native.verifiedClosures.length - 1]
        expect(given.snapId).toBe(second.snapId)
        for (const oid of reused) {
            expect(given.closure, oid).toContain(oid)
        }

        push.native.restart()
        edit(push, 'another change')
        const verify = push.native.pushVerify.bind(push.native)
        push.native.pushVerify = async (token, closure) => {
            push.native.damaged.add(reused[0])
            await push.native.leafHead(token, [id32FromText(reused[0]) as Uint8Array])
            await verify(token, closure)
        }
        push.native.log.length = 0
        expect(await push.run()).toEqual({ kind: 'stopped', stop: { code: 'verify-failed' } })
        expect(push.native.record?.base?.snapId).toBe(second.snapId)
        expect(push.native.record?.pending).not.toBeNull()
        expect(callsOf(push, 'pushAdvance')).toBe(0)
    })
})

describe('S3-OWNTIP: the closure of this PC base root is checked every run (guard; M28)', () => {
    async function adopted(): Promise<{ push: PushWorld, closure: string[] }> {
        const { push } = await plainWorld()
        const first = publishedOf(await push.run())
        push.native.restart()
        push.native.log.length = 0
        return { push, closure: first.closure.map(id32ToText) }
    }

    const kindOf = (push: PushWorld, oid: string): number | undefined => push.native.objects.get(oid)?.kind

    test('a missing leaf and a damaged side the local state still holds are sealed again and reported repaired', async () => {
        const { push, closure } = await adopted()
        const leaf = closure.find(oid => kindOf(push, oid) === 1) as string
        const side = closure.find(oid => kindOf(push, oid) === 5) as string
        push.native.objects.delete(leaf)
        push.native.damaged.add(side)
        await push.native.readHeads(side)
        const again = unchangedOf(await push.run())
        expect(again.repair).toEqual({ repaired: 2, gone: 0, rotted: [] })
        expect(push.native.objects.has(leaf)).toBe(true)
        expect(push.native.damaged.has(side)).toBe(false)
        expect(callsOf(push, 'repairBegin')).toBe(1)
        expect(callsOf(push, 'repairEnd')).toBe(1)
        expect(callsOf(push, 'pushBegin')).toBe(0)
        expect(push.native.roots.size).toBe(1)
    })

    test('a missing literal asset whose file changed before the repair seal is sealed under another oid and still counts gone', async () => {
        const { push, closure } = await adopted()
        const missing = closure.find(oid => {
            const plain = push.native.objects.get(oid)
            return plain?.kind === 3 && new TextDecoder().decode(plain.plain) === new TextDecoder().decode(LITERAL_BYTES)
        }) as string
        expect(missing).toBeDefined()
        push.native.objects.delete(missing)
        let reads = 0
        push.native.assetRead = key => {
            if (key !== LITERAL_KEY) {
                return undefined
            }
            reads++
            return reads === 1 ? undefined : bytesOfText('literal asset bytes, edited since')
        }
        const again = unchangedOf(await push.run())
        expect(again.repair).toEqual({ repaired: 0, gone: 1, rotted: [] })
        expect(push.native.objects.has(missing)).toBe(false)
    })

    test('a missing tree object (a bucket) is rebuilt from the build and sealed again', async () => {
        const { push, closure } = await adopted()
        const bucket = closure.find(oid => kindOf(push, oid) === 6) as string
        push.native.objects.delete(bucket)
        const again = unchangedOf(await push.run())
        expect(again.repair).toEqual({ repaired: 1, gone: 0, rotted: [] })
        expect(push.native.objects.get(bucket)?.kind).toBe(6)
    })

    test('an oid the local state no longer holds is counted gone and nothing is written', async () => {
        const { push } = await adopted()
        const base = rootOf(push, snapIdOf(1))
        const lost = id32ToText(new Uint8Array(32).fill(7))
        const other = { ...base, snapId: 'b'.repeat(26), parent: base.snapId, lineage: [base.snapId, ...base.lineage], side: { ...base.side, 'side.iris': lost } }
        push.native.plantRoot(other.snapId, new TextEncoder().encode(JSON.stringify(other)))
        const record = push.native.ensureRecord()
        if (record.base !== null) {
            record.base.snapId = other.snapId
            record.base.lineage = other.lineage
        }
        const again = unchangedOf(await push.run())
        expect(again.repair).toEqual({ repaired: 0, gone: 1, rotted: [] })
        expect(callsOf(push, 'repairBegin')).toBe(0)
    })

    test('a trusted local leaf that no longer seals under its hash counts gone, leaves the table, and is read by the next build', async () => {
        const { push, closure } = await adopted()
        const leaf = closure.find(oid => kindOf(push, oid) === 1) as string
        push.native.objects.delete(leaf)
        push.native.mismatch.add(leaf)
        const gen = push.native.record?.base?.tableGen as number
        const again = unchangedOf(await push.run())
        const tail = again.build.portable.sources.get(leaf)
        expect(tail?.kind).toBe('leaf')
        const rotted = tail?.kind === 'leaf' ? tail.tail : ''
        expect(again.repair).toEqual({ repaired: 0, gone: 1, rotted: [rotted] })
        const next = push.native.record?.base?.tableGen as number
        expect(next).not.toBe(gen)
        const table = decodeSyncTable(push.native.tables.get(next) as Uint8Array)
        expect(table.status === 'ok' && table.table.has(rotted)).toBe(false)
        push.native.restart()
        push.native.mismatch.clear()
        const third = unchangedOf(await push.run())
        expect(third.build.hits).toBe(third.build.eligible - 1)
        expect(third.repair).toEqual({ repaired: 1, gone: 0, rotted: [] })
    })
})

describe('S3-TABLEKEEP (page half): the table a record names exists, and a stop writes nothing (guard)', () => {
    test('a crash after the root: the adopted base names the pending table and the old one is gone', async () => {
        const { push } = await plainWorld()
        await adopt(push)
        const oldGen = push.native.record?.base?.tableGen as number
        edit(push, 'next')
        push.native.crashAt('after:pushPublishRoot')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        const pending = push.native.record?.pending
        expect(push.native.tables.has(oldGen)).toBe(true)
        push.native.restart()
        unchangedOf(await push.run())
        expect(push.native.record?.base?.tableGen).toBe(pending?.tableGen)
        expect(push.native.tables.has(pending?.tableGen as number)).toBe(true)
        expect(push.native.tables.has(oldGen)).toBe(false)
    })

    test('at every crash point of the commit a table the record names is on disk', async () => {
        for (const point of ['before:pushPrepare', 'after:pushPrepare', 'before:pushPublishRoot']) {
            const { push } = await plainWorld()
            push.native.crashAt(point)
            await expect(push.run()).rejects.toBeInstanceOf(CrashError)
            const pending = push.native.record?.pending
            if (pending?.tableGen !== null && pending?.tableGen !== undefined) {
                expect(push.native.tables.has(pending.tableGen), point).toBe(true)
            }
        }
    })
})

describe('S3-OWNTEMP and S3-PRECOND (page half): recovery runs every run, and never over a stop of precondition 1 (guard)', () => {
    test('recovery is asked once in an ordinary run, also with no record and no pending push', async () => {
        const { push } = await plainWorld()
        publishedOf(await push.run())
        expect(callsOf(push, 'recover')).toBe(1)
        push.native.restart()
        push.native.log.length = 0
        unchangedOf(await push.run())
        expect(callsOf(push, 'recover')).toBe(1)
    })

    test('a newer root over a pending push with its root present: no recovery, no verify, no advance, the record is byte-identical', async () => {
        const { push } = await plainWorld()
        push.native.crashAt('after:pushPublishRoot')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        push.native.restart()
        push.native.plantRoot('c'.repeat(26), null, 'newer')
        push.native.log.length = 0
        const before = JSON.stringify(push.native.record)
        const tables = [...push.native.tables.keys()]
        expect(await push.run()).toEqual({ kind: 'stopped', stop: expect.objectContaining({ code: 'newer' }) })
        expect(JSON.stringify(push.native.record)).toBe(before)
        expect([...push.native.tables.keys()]).toEqual(tables)
        for (const name of ['recover', 'pushVerify', 'pushAdvance', 'pushBegin']) {
            expect(callsOf(push, name), name).toBe(0)
        }
    })

    test('an unparsable base record stops base-damaged before recovery', async () => {
        const { push } = await plainWorld()
        push.native.recordDamaged = true
        expect(await push.run()).toEqual({ kind: 'stopped', stop: { code: 'base-damaged' } })
        expect(callsOf(push, 'recover')).toBe(0)
    })
})

describe('S3-KEYS (page half): the keys are zero and the run is released after a throw (guard; MC-698 best effort)', () => {
    test('a crash after the verify leaves every key array zero, the session closed, and the run released', async () => {
        const { push } = await plainWorld()
        push.native.crashAt('after:pushVerify')
        await expect(push.run()).rejects.toBeInstanceOf(CrashError)
        expect(push.native.keyRefs.length).toBe(1)
        for (const refs of push.native.keyRefs) {
            expect(refs.kId.every(byte => byte === 0)).toBe(true)
            expect(refs.kEnc.every(byte => byte === 0)).toBe(true)
        }
        expect(push.native.log).toContain('sessionClose')
        expect(push.native.running).toBe(false)
    })
})

describe('S3-MAXV: max comes from every leaf, table hits included (guard; M-s3x)', () => {
    test('a push whose leaves are all table hits records the same max as the push that read them', async () => {
        const { push } = await plainWorld()
        const first = publishedOf(await push.run())
        push.native.restart()
        edit(push, 'a side-only change')
        const second = publishedOf(await push.run())
        const max = rootOf(push, first.snapId).max
        expect(max.unitTypes.length).toBeGreaterThan(2)
        expect(rootOf(push, second.snapId).max).toEqual(max)
        expect(second.build.hits).toBe(second.build.eligible)
    })
})

describe('S3-CARRY (full): a carried side is pushed at the next Sync with no dialog (guard; M78, M79)', () => {
    test('a side that changes on every read carries the parent entry, the next run pushes it, the one after is quiet', async () => {
        const { push } = await plainWorld()
        const iris = push.sides.forage(IRIS_STORE)
        iris.data.set('k', { v: 'V0' })
        const first = publishedOf(await push.run())
        push.native.restart()
        iris.data.set('k', { v: 'V1' })
        const read = iris.getItem.bind(iris)
        let reads = 0
        iris.getItem = async key => {
            reads++
            // The first read (the build's hash) sees the value that stays; every later read sees another one.
            return key === 'k' ? { v: reads === 1 ? 'V1' : `drift ${reads}` } : await read(key)
        }
        const second = publishedOf(await push.run())
        const carried = rootOf(push, second.snapId)
        expect(carried.side['side.iris']).toBe(rootOf(push, first.snapId).side['side.iris'])
        expect(carried.omitted.list).toBeNull()
        push.native.restart()
        iris.getItem = read
        const third = publishedOf(await push.run())
        expect(rootOf(push, third.snapId).side['side.iris']).not.toBe(carried.side['side.iris'])
        push.native.restart()
        expect((await push.run()).kind).toBe('unchanged')
    })
})
