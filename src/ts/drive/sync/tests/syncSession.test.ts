// @vitest-environment node
/**
 * The page half of the key session (#410 S3b): S3-KEYS (the folder key is zero after the open, K_enc right after it, K_id
 * after the work, on success and on a throw, and `session_close` runs either way) and S3-SESSION (the page never overlaps
 * session calls). The folder is the recording fake in `syncNativeFake.ts`; the unlock runs the real slot code with a cheap KDF.
 * Synthetic data only.
 */
import { sha256 } from '@noble/hashes/sha2.js'
import { describe, expect, test } from 'vitest'
import { selectAead, type AeadBackend } from '../../rtb/sealed/aead'
import type { Kdf } from '../../rtb/sealed/kdf'
import { buildSlotWith, deriveKey } from '../syncKeys'
import { SyncNativeError } from '../syncNative'
import { serialNative, withSyncSession } from '../syncSession'
import { CrashError, FakeSyncNative } from './syncNativeFake'

const FOLDER = 'f'.repeat(26)
const COST = { m: 8, t: 1 }
const PW = new TextEncoder().encode('correct horse')
const FK = Uint8Array.from({ length: 32 }, (_, i) => 0x90 + i)

const kdf: Kdf = async (password, salt) => sha256(Uint8Array.from([...password, ...salt]))

/** An aead that keeps the folder key the unlock returned, so a test can look at the array afterwards. */
function spyAead(): { aead: AeadBackend, keys: Uint8Array[] } {
    const real = selectAead()
    const keys: Uint8Array[] = []
    const aead: AeadBackend = {
        name: real.name,
        importKey: raw => real.importKey(raw),
        seal: (key, nonce, plain, aad) => real.seal(key, nonce, plain, aad),
        open: async (key, nonce, sealed, aad) => {
            const out = await real.open(key, nonce, sealed, aad)
            if (out !== null) {
                keys.push(out)
            }
            return out
        },
    }
    return { aead, keys }
}

async function world(): Promise<FakeSyncNative> {
    const native = new FakeSyncNative(FOLDER)
    const slot = await buildSlotWith({ fk: FK, folderId: FOLDER, slotId: 's'.repeat(26), replaces: null, created: 10n, password: PW, kdf, cost: COST })
    native.slotFiles.set('s'.repeat(26), slot)
    return native
}

const zero = (bytes: Uint8Array): boolean => bytes.length > 0 && bytes.every(byte => byte === 0)

describe('S3-KEYS (page half)', () => {
    test('on success the folder key is zero before the work, K_enc right after the open and K_id after the work', async () => {
        const native = await world()
        const spy = spyAead()
        let idInside: Uint8Array | null = null
        let seenInside = false
        const outcome = await withSyncSession(native, native, PW, async session => {
            idInside = session.kId
            seenInside = zero(spy.keys[0]) && zero(native.keyRefs[0].kEnc) && !zero(session.kId)
            return 'done'
        }, { kdf, aead: spy.aead })
        expect(outcome).toEqual({ kind: 'ok', value: 'done' })
        expect(seenInside).toBe(true)
        expect(zero(idInside as unknown as Uint8Array)).toBe(true)
        // What Rust was handed was the real keys.
        expect(Array.from(native.keyCopies[0].kId)).toEqual(Array.from(deriveKey(FK, FOLDER, 'id')))
        expect(Array.from(native.keyCopies[0].kEnc)).toEqual(Array.from(deriveKey(FK, FOLDER, 'enc')))
        expect(native.log.filter(entry => entry === 'sessionClose')).toHaveLength(1)
        expect(native.running).toBe(false)
    })

    test('a throw in the work wipes every key, calls session_close and releases the run', async () => {
        const native = await world()
        const spy = spyAead()
        let idInside: Uint8Array | null = null
        await expect(withSyncSession(native, native, PW, async session => {
            idInside = session.kId
            throw new Error('work-boom')
        }, { kdf, aead: spy.aead })).rejects.toThrow('work-boom')
        expect(zero(spy.keys[0])).toBe(true)
        expect(zero(native.keyRefs[0].kEnc)).toBe(true)
        expect(zero(idInside as unknown as Uint8Array)).toBe(true)
        expect(native.log).toContain('sessionClose')
        expect(native.running).toBe(false)
    })

    test('the close asks Rust to drop the dirty base record only when the work marked a page-decided stop', async () => {
        const plain = await world()
        await withSyncSession(plain, plain, PW, async () => 'done', { kdf })
        expect(plain.closes).toEqual([{ discard: false }])
        const marked = await world()
        await expect(withSyncSession(marked, marked, PW, async session => {
            session.discardOnClose()
            throw new Error('work-boom')
        }, { kdf })).rejects.toThrow('work-boom')
        expect(marked.closes).toEqual([{ discard: true }])
    })

    test('a crash at the open itself leaves no key on the page and no session to close', async () => {
        const native = await world()
        native.crashAt('before:sessionOpen')
        const spy = spyAead()
        await expect(withSyncSession(native, native, PW, async () => 'never', { kdf, aead: spy.aead })).rejects.toBeInstanceOf(CrashError)
        expect(zero(spy.keys[0])).toBe(true)
        expect(native.keyRefs).toHaveLength(0)
        expect(native.log).not.toContain('sessionClose')
    })

    test('a refused open (folder-changed) wipes the keys it was handed and issues no token', async () => {
        const native = await world()
        let handed: Uint8Array | null = null
        native.sessionOpen = async (_kId, kEnc) => {
            handed = kEnc
            throw new SyncNativeError('folder-changed')
        }
        const spy = spyAead()
        await expect(withSyncSession(native, native, PW, async () => 'never', { kdf, aead: spy.aead })).rejects.toMatchObject({ code: 'folder-changed' })
        expect(zero(handed as unknown as Uint8Array)).toBe(true)
        expect(zero(spy.keys[0])).toBe(true)
        expect(native.log).not.toContain('sessionClose')
    })

    test('a failing session_close does not hide the work result', async () => {
        const native = await world()
        native.crashAt('before:sessionClose')
        const outcome = await withSyncSession(native, native, PW, async () => 7, { kdf })
        expect(outcome).toEqual({ kind: 'ok', value: 7 })
    })

    test('a folder that does not unlock never opens a session', async () => {
        const native = await world()
        const outcome = await withSyncSession(native, native, new TextEncoder().encode('wrong'), async () => 'never', { kdf })
        expect(outcome.kind).toBe('unlock')
        expect(native.log).not.toContain('sessionOpen')
    })
})

describe('S3-SESSION (page half)', () => {
    test('the fake sees overlap when calls are issued together', async () => {
        const native = await world()
        await native.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
        await Promise.all([native.view(1), native.baseRead(1)])
        expect(native.overlapped).toBe(true)
    })

    test('calls made through a session never overlap, even when issued together, and run in order', async () => {
        const native = await world()
        await withSyncSession(native, native, PW, async session => {
            await Promise.all([
                session.native.view(session.token),
                session.native.baseRead(session.token),
                session.native.recover(session.token),
                session.native.readObjects(session.token, []),
            ])
        }, { kdf })
        expect(native.overlapped).toBe(false)
        expect(native.log.slice(native.log.indexOf('view'), native.log.indexOf('view') + 4)).toEqual(['view', 'baseRead', 'recover', 'readObjects'])
    })

    test('the pull commands are serialized with the rest: a wrapper exists for each and a call through it reaches the native', async () => {
        const native = await world()
        await native.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
        await native.view(native.sessionToken())
        const serial = serialNative(native)
        for (const name of [
            'locate', 'leafHead', 'stageObjects', 'stageRead', 'pullBegin', 'pullAddReplacing', 'pullDrop', 'pullFree', 'pullProbeKeys',
            'pullCommitting', 'pullUncommit', 'pullLanded', 'pullSideStarted', 'pullItemFailed', 'pullAdvance',
        ] as const) {
            expect(typeof serial[name], name).toBe('function')
        }
        await expect(serial.locate(1, [])).resolves.toEqual([])
        expect(native.log).toContain('locate')
    })

    test('S4b-1: the six commit commands run through the session one at a time, in call order, and each reaches the native', async () => {
        const native = await world()
        await native.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
        await native.view(1)
        await native.pullBegin(1, { snapId: 't'.repeat(26), target: { state: 'st-t', manifestOid: 'm-t' }, pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 1, sides: {}, omitted: [] } })
        await native.pullAddReplacing(1, { ref: 'assets/a.png', kind: 'asset', preOid: null, targetOid: 'tgt' })
        native.log.length = 0
        const serial = serialNative(native)
        await Promise.all([
            serial.pullCommitting(1, { baseState: 'st-new', lineage: ['c'.repeat(26)], omittedList: null }),
            serial.pullUncommit(1),
            serial.pullCommitting(1, { baseState: 'st-new', lineage: ['c'.repeat(26)], omittedList: null }),
            serial.pullLanded(1),
            serial.pullSideStarted(1, 'side.iris'),
            serial.pullItemFailed(1, { kind: 'asset', ref: 'assets/a.png' }),
            serial.pullAdvance(1, Uint8Array.of(1, 2, 3)),
        ])
        expect(native.overlapped).toBe(false)
        expect(native.log).toEqual(['pullCommitting', 'pullUncommit', 'pullCommitting', 'pullLanded', 'pullSideStarted', 'pullItemFailed', 'pullAdvance'])
    })

    test('S4b-D: pullFlush has a session wrapper, runs in call order with the commit commands and reaches the native', async () => {
        const native = await world()
        await native.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
        await native.view(1)
        await native.pullBegin(1, { snapId: 't'.repeat(26), target: { state: 'st-t', manifestOid: 'm-t' }, pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 1, sides: {}, omitted: [] } })
        native.log.length = 0
        const serial = serialNative(native)
        expect(typeof serial.pullFlush).toBe('function')
        const [flushed] = await Promise.all([serial.pullFlush(1, ['assets/none.png']), serial.pullCommitting(1, { baseState: 'st-new', lineage: [], omittedList: null })])
        expect(flushed).toEqual(['absent'])
        expect(native.overlapped).toBe(false)
        expect(native.log).toEqual(['pullFlush', 'pullCommitting'])
    })

    test('a call after a failed one still runs', async () => {
        const native = await world()
        await native.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
        const serial = serialNative(native)
        const failed = serial.view(99)
        const fine = serial.view(1)
        await expect(failed).rejects.toMatchObject({ code: 'session-gone' })
        await expect(fine).resolves.toBeDefined()
    })
})
