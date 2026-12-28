// @vitest-environment node
/**
 * The page half of the sync folder's slots (#410): S2-UNLOCK, S2-WRONG, S2-SLOTCAP (the
 * 8-candidate cap), S2-SLOT (rewrap, crash and order), S2-WIPE and S2-CAPS for slots. The
 * folder is a fake that classifies slots with `classifySlot` and prunes by the same rule as
 * `slots.rs`; slot bytes are built by `buildSlotWith`. The folder rules themselves are tested
 * in Rust (`tests_slots.rs`). Synthetic data only.
 */
import { sha256 } from '@noble/hashes/sha2.js'
import { describe, expect, test } from 'vitest'
import { selectAead, type AeadBackend } from '../../rtb/sealed/aead'
import { deriveKek, type Kdf, type KdfParams } from '../../rtb/sealed/kdf'
import { toBase64, type InitBeginReply, type InitCommitState, type PruneReply, type SlotsListReply, type SyncNative } from '../syncNative'
import {
    MAX_UNLOCK_SLOTS,
    SLOT_LEN,
    buildSlotWith,
    classifySlot,
    initFolder,
    mayDelete,
    openSlot,
    randomId26,
    rewrap,
    unlock,
    type ParsedSlot,
    type Rng,
} from '../syncKeys'

const FOLDER = 'f'.repeat(26)
const OTHER = 'g'.repeat(26)
const COST = { m: 8, t: 1 }
const PW = new TextEncoder().encode('correct horse')
const NEW_PW = new TextEncoder().encode('battery staple')
const BAD_PW = new TextEncoder().encode('nope')
const FK = Uint8Array.from({ length: 32 }, (_, i) => 0x90 + i)
const id = (c: string): string => c.repeat(26)

function concat(...parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

function seededRng(seed: string): Rng {
    let counter = 0
    return n => {
        const out = new Uint8Array(n)
        let at = 0
        while (at < n) {
            const block = sha256(concat(new TextEncoder().encode(`${seed}:${counter++}`)))
            out.set(block.subarray(0, Math.min(32, n - at)), at)
            at += 32
        }
        return out
    }
}

/** A cheap deterministic KDF that records every call's salt, in order. */
function fakeKdf(): { kdf: Kdf, salts: string[], keks: Uint8Array[] } {
    const salts: string[] = []
    const keks: Uint8Array[] = []
    const kdf: Kdf = async (password: Uint8Array, salt: Uint8Array, _params: KdfParams) => {
        salts.push(Array.from(salt).join(','))
        const kek = sha256(concat(password, salt))
        keks.push(kek)
        return kek
    }
    return { kdf, salts, keks }
}

interface MadeSlot {
    readonly id: string
    readonly bytes: Uint8Array
}

async function made(slotId: string, replaces: string | null, created: number, password = PW, folderId = FOLDER, seed = slotId): Promise<MadeSlot> {
    const { kdf } = fakeKdf()
    const bytes = await buildSlotWith({ fk: FK, folderId, slotId, replaces, created: BigInt(created), password, kdf, cost: COST, rng: seededRng(seed) })
    return { id: slotId, bytes }
}

/** A folder that answers the slot commands from memory and logs them. */
class FakeFolder implements SyncNative {
    readonly files = new Map<string, Uint8Array>()
    readonly log: string[] = []
    marker: 'absent' | 'ok' | 'newer' | 'damaged' = 'ok'
    publishFails = false
    readbackAltersBytes = false
    commitState: InitCommitState = 'created'
    initState: InitBeginReply = { state: 'fresh', folderId: FOLDER, slotId: id('s') }
    /** A phone's folder: `slots_list` then says that the old key files stay. */
    keepsOld = false

    add(slot: MadeSlot): this {
        this.files.set(slot.id, slot.bytes)
        return this
    }

    async slotsList(): Promise<SlotsListReply> {
        this.log.push('list')
        if (this.files.size > 256) {
            // The reply Rust sends: nothing is read, so no slots and no flags.
            return { marker: this.marker, copies: false, folderId: FOLDER, created: null, slots: [], newerPresent: false, damagedPresent: false, tooMany: true }
        }
        const slots = []
        let newerPresent = false
        let damagedPresent = false
        for (const [slotId, bytes] of this.files) {
            const got = classifySlot(slotId, bytes, bytes.length, FOLDER)
            if (got.class === 'candidate') {
                slots.push({ slotId, created: Number(got.slot.created), replaces: got.slot.replaces, bytes: toBase64(this.readbackAltersBytes && this.log.filter(l => l === 'list').length > 1 ? bytes.map(b => b ^ 1) : bytes), order: got.slot })
            } else if (got.class === 'newer') {
                newerPresent = true
            } else if (got.class === 'damaged') {
                damagedPresent = true
            }
        }
        slots.sort((a, b) => (a.order.created === b.order.created ? (a.slotId < b.slotId ? 1 : -1) : a.order.created < b.order.created ? 1 : -1))
        return {
            marker: this.marker,
            copies: false,
            folderId: this.marker === 'ok' ? FOLDER : null,
            created: null,
            slots: slots.map(({ order: _order, ...entry }) => entry),
            newerPresent,
            damagedPresent,
            tooMany: this.files.size > 256,
            ...(this.keepsOld ? { keepsOldSlots: true } : {}),
        }
    }

    async initBegin(): Promise<InitBeginReply> {
        this.log.push('initBegin')
        return this.initState
    }

    async initCommit(slot: Uint8Array, _folderId: string, slotId: string): Promise<{ state: InitCommitState }> {
        this.log.push('initCommit')
        if (this.commitState === 'created') {
            this.files.set(slotId, slot)
        }
        return { state: this.commitState }
    }

    async slotPublish(slot: Uint8Array): Promise<{ flushed: boolean }> {
        this.log.push('publish')
        if (this.publishFails) {
            throw new Error('newer-slot')
        }
        const got = classifySlot(Array.from(slot.subarray(66, 92), c => String.fromCharCode(c)).join(''), slot, slot.length, FOLDER)
        if (got.class !== 'candidate') {
            throw new Error('slot-invalid')
        }
        this.files.set(got.slot.slotId, slot)
        return { flushed: true }
    }

    async slotsPrune(keep: string): Promise<PruneReply> {
        this.log.push(`prune:${keep}`)
        const parsed: ParsedSlot[] = []
        for (const [slotId, bytes] of this.files) {
            const got = classifySlot(slotId, bytes, bytes.length, FOLDER)
            if (got.class === 'candidate') {
                parsed.push(got.slot)
            }
        }
        const keeper = parsed.find(s => s.slotId === keep)
        if (keeper === undefined) {
            throw new Error('keep-not-candidate')
        }
        const deleted: string[] = []
        for (const victim of parsed) {
            if (victim.slotId !== keep && mayDelete(keeper, victim)) {
                this.files.delete(victim.slotId)
                deleted.push(victim.slotId)
            }
        }
        return { deleted, sizeChanged: [] }
    }

    calls(prefix: string): string[] {
        return this.log.filter(l => l.startsWith(prefix))
    }
}

// ---------------------------------------------------------------- S2-UNLOCK

describe('S2-UNLOCK', () => {
    test('a candidate that opens gives ok with the folder key and the slot', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        const { kdf } = fakeKdf()
        const result = await unlock(folder, PW, { kdf })
        expect(result.kind).toBe('ok')
        if (result.kind === 'ok') {
            expect(Array.from(result.fk)).toEqual(Array.from(FK))
            expect(result).toMatchObject({ slotId: id('a'), folderId: FOLDER, newerPresent: false, extraSlots: false, prune: 'skipped' })
        }
    })

    test('(a) only a 300-byte v2 slot: newer, no KDF run', async () => {
        const v2 = (await made(id('n'), null, 1)).bytes.slice()
        v2[8] = 2
        const folder = new FakeFolder()
        folder.files.set(id('n'), concat(v2, new Uint8Array(80)))
        const { kdf, salts } = fakeKdf()
        expect(await unlock(folder, PW, { kdf })).toEqual({ kind: 'newer' })
        expect(salts).toHaveLength(0)
    })

    test('(b) a v2 slot beside a v1 slot the password does not open: newer', async () => {
        const v2 = (await made(id('n'), null, 1)).bytes.slice()
        v2[8] = 2
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        folder.files.set(id('n'), v2)
        const { kdf } = fakeKdf()
        expect(await unlock(folder, BAD_PW, { kdf })).toEqual({ kind: 'newer' })
    })

    test('(c) a v1 that opens beside a v2: ok with newerPresent, and no prune', async () => {
        const v2 = (await made(id('n'), null, 1)).bytes.slice()
        v2[8] = 2
        const folder = new FakeFolder().add(await made(id('a'), null, 10)).add(await made(id('b'), id('a'), 20))
        folder.files.set(id('n'), v2)
        const { kdf } = fakeKdf()
        const result = await unlock(folder, PW, { kdf })
        expect(result).toMatchObject({ kind: 'ok', newerPresent: true, prune: 'skipped' })
        expect(folder.calls('prune')).toEqual([])
    })

    test('(d) no slots, or foreign ones only: slotsArriving', async () => {
        const { kdf } = fakeKdf()
        expect(await unlock(new FakeFolder(), PW, { kdf })).toEqual({ kind: 'slotsArriving' })
        const foreign = new FakeFolder().add(await made(id('a'), null, 10, PW, OTHER))
        expect(await unlock(foreign, PW, { kdf })).toEqual({ kind: 'slotsArriving' })
    })

    test('(e) only damaged slots: slotsDamaged and no KDF run', async () => {
        const folder = new FakeFolder()
        folder.files.set(id('a'), new Uint8Array(219))
        const { kdf, salts } = fakeKdf()
        expect(await unlock(folder, PW, { kdf })).toEqual({ kind: 'slotsDamaged' })
        expect(salts).toHaveLength(0)
    })

    test('(f) a commitment that does not match is slotsDamaged, not a wrong password', async () => {
        const slot = await made(id('a'), null, 10)
        const tampered = slot.bytes.slice()
        tampered[190] ^= 1
        const folder = new FakeFolder()
        folder.files.set(id('a'), tampered)
        const { kdf } = fakeKdf()
        expect(await unlock(folder, PW, { kdf })).toEqual({ kind: 'slotsDamaged' })
    })

    test('(g) a wrong password is wrong with no damaged slot', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        const { kdf } = fakeKdf()
        expect(await unlock(folder, BAD_PW, { kdf })).toEqual({ kind: 'wrong', damagedPresent: false, extraSlots: false })
    })

    test('(h) a wrong password beside a damaged slot says so', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        folder.files.set(id('d'), new Uint8Array(219))
        const { kdf } = fakeKdf()
        expect(await unlock(folder, BAD_PW, { kdf })).toEqual({ kind: 'wrong', damagedPresent: true, extraSlots: false })
    })

    test('a marker that is not ok never reaches the KDF', async () => {
        const { kdf, salts } = fakeKdf()
        for (const state of ['absent', 'newer', 'damaged'] as const) {
            const folder = new FakeFolder()
            folder.marker = state
            expect(await unlock(folder, PW, { kdf })).toEqual({ kind: 'marker', state, copies: false })
        }
        expect(salts).toHaveLength(0)
    })

    test('the real Argon2id and AES-GCM open a slot built with the same code', async () => {
        const bytes = await buildSlotWith({ fk: FK, folderId: FOLDER, slotId: id('a'), replaces: null, created: 5n, password: PW, cost: COST })
        expect(bytes).toHaveLength(SLOT_LEN)
        const got = classifySlot(id('a'), bytes, bytes.length, FOLDER)
        expect(got.class).toBe('candidate')
        if (got.class === 'candidate') {
            const ok = await openSlot(got.slot, PW, deriveKek, selectAead())
            expect(ok.kind).toBe('ok')
            const wrong = await openSlot(got.slot, BAD_PW, deriveKek, selectAead())
            expect(wrong.kind).toBe('gcmFail')
        }
    })
})

// ---------------------------------------------------------------- S2-WRONG, S2-SLOTCAP

describe('S2-WRONG and S2-SLOTCAP', () => {
    test('a wrong password reads the folder and writes nothing', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10)).add(await made(id('b'), id('a'), 20))
        const { kdf } = fakeKdf()
        const result = await unlock(folder, BAD_PW, { kdf })
        expect(result.kind).toBe('wrong')
        expect(folder.log).toEqual(['list'])
    })

    test('nine slots and a wrong password: eight KDF runs, newest first', async () => {
        const folder = new FakeFolder()
        const order: string[] = []
        for (let i = 0; i < 9; i++) {
            const slot = await made(String.fromCharCode(97 + i).repeat(26), null, 10 + i)
            folder.add(slot)
            order.unshift(Array.from(slot.bytes.subarray(24, 40)).join(','))
        }
        const { kdf, salts } = fakeKdf()
        const result = await unlock(folder, BAD_PW, { kdf })
        expect(result).toEqual({ kind: 'wrong', damagedPresent: false, extraSlots: true })
        expect(salts).toHaveLength(MAX_UNLOCK_SLOTS)
        expect(salts).toEqual(order.slice(0, MAX_UNLOCK_SLOTS))
    })

    test('the right password only on the oldest of nine is wrong with extraSlots', async () => {
        const folder = new FakeFolder()
        folder.add(await made(id('a'), null, 1, PW))
        for (let i = 1; i < 9; i++) {
            folder.add(await made(String.fromCharCode(97 + i).repeat(26), null, 10 + i, BAD_PW))
        }
        const { kdf } = fakeKdf()
        expect(await unlock(folder, PW, { kdf })).toEqual({ kind: 'wrong', damagedPresent: false, extraSlots: true })
    })

    test('foreign slots never reach the KDF', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        for (let i = 0; i < 5; i++) {
            folder.add(await made(String.fromCharCode(98 + i).repeat(26), null, 20 + i, PW, OTHER))
        }
        const { kdf, salts } = fakeKdf()
        await unlock(folder, BAD_PW, { kdf })
        expect(salts).toHaveLength(1)
    })

    test('more than 256 listed slots is slotsDamaged', async () => {
        const folder = new FakeFolder()
        for (let i = 0; i < 257; i++) {
            folder.files.set(randomId26(seededRng(`s${i}`)), new Uint8Array(1))
        }
        const { kdf, salts } = fakeKdf()
        expect(await unlock(folder, PW, { kdf })).toEqual({ kind: 'slotsDamaged' })
        expect(salts).toHaveLength(0)
    })
})

// ---------------------------------------------------------------- S2-SLOT

describe('S2-SLOT rewrap, crash and order', () => {
    test('a rewrap verifies, publishes, reads back, and only then prunes', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        const { kdf } = fakeKdf()
        const result = await rewrap(folder, PW, NEW_PW, { kdf, cost: COST, now: () => 1000, rng: seededRng('rw') })
        expect(result).toMatchObject({ kind: 'ok', created: 1000n, prune: 'done' })
        expect(folder.log).toEqual(['list', 'publish', 'list', `prune:${result.kind === 'ok' ? result.slotId : ''}`])
        expect([...folder.files.keys()]).toEqual([result.kind === 'ok' ? result.slotId : ''])
        // The new password opens it, the old one does not.
        expect((await unlock(folder, NEW_PW, { kdf })).kind).toBe('ok')
        expect((await unlock(folder, PW, { kdf })).kind).toBe('wrong')
    })

    test('a publish failure prunes nothing', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        folder.publishFails = true
        const { kdf } = fakeKdf()
        expect(await rewrap(folder, PW, NEW_PW, { kdf, cost: COST, now: () => 1000 })).toEqual({ kind: 'failed', stage: 'publish' })
        expect(folder.calls('prune')).toEqual([])
        expect([...folder.files.keys()]).toEqual([id('a')])
    })

    test('a readback that differs prunes nothing', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        folder.readbackAltersBytes = true
        const { kdf } = fakeKdf()
        const result = await rewrap(folder, PW, NEW_PW, { kdf, cost: COST, now: () => 1000 })
        expect(result).toEqual({ kind: 'failed', stage: 'readback' })
        expect(folder.calls('prune')).toEqual([])
    })

    test('a slot that does not verify is never published', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        let calls = 0
        const { kdf: inner } = fakeKdf()
        // The build and the verify derive different keys for the new password.
        const kdf: Kdf = async (password, salt, params) => {
            const out = await inner(password, salt, params)
            if (password === NEW_PW && ++calls === 2) {
                out[0] ^= 1
            }
            return out
        }
        expect(await rewrap(folder, PW, NEW_PW, { kdf, cost: COST, now: () => 1000 })).toEqual({ kind: 'failed', stage: 'verify' })
        expect(folder.calls('publish')).toEqual([])
        expect(folder.calls('prune')).toEqual([])
    })

    test('a newer slot beside the opened one stops the rewrap before anything is built', async () => {
        const v2 = (await made(id('n'), null, 1)).bytes.slice()
        v2[8] = 2
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        folder.files.set(id('n'), v2)
        const { kdf, salts } = fakeKdf()
        expect(await rewrap(folder, PW, NEW_PW, { kdf, cost: COST, now: () => 1000 })).toEqual({ kind: 'newer' })
        expect(salts).toHaveLength(1)
        expect(folder.calls('publish')).toEqual([])
        expect(folder.calls('prune')).toEqual([])
    })

    test('a clock behind the opened slot still gives created = opened.created + 1', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 5000))
        const { kdf } = fakeKdf()
        const result = await rewrap(folder, PW, NEW_PW, { kdf, cost: COST, now: () => 10 })
        expect(result).toMatchObject({ kind: 'ok', created: 5001n })
        const slotId = result.kind === 'ok' ? result.slotId : ''
        const stored = folder.files.get(slotId)
        expect(stored).toBeDefined()
        const got = classifySlot(slotId, stored ?? new Uint8Array(), SLOT_LEN, FOLDER)
        expect(got.class === 'candidate' && got.slot.created).toBe(5001n)
    })

    test('an opened slot at the largest created stops with a static code', async () => {
        const { kdf } = fakeKdf()
        const max = await buildSlotWith({ fk: FK, folderId: FOLDER, slotId: id('a'), replaces: null, created: (1n << 64n) - 1n, password: PW, kdf, cost: COST, rng: seededRng('max') })
        const folder = new FakeFolder()
        folder.files.set(id('a'), max)
        expect(await rewrap(folder, PW, NEW_PW, { kdf, cost: COST, now: () => 10 })).toEqual({ kind: 'failed', stage: 'created-overflow' })
    })

    test('after a crash before prune, the new password prunes and the old one does not', async () => {
        const build = async (): Promise<FakeFolder> => new FakeFolder().add(await made(id('a'), null, 10, PW)).add(await made(id('b'), id('a'), 20, NEW_PW))
        const { kdf } = fakeKdf()
        const newPw = await build()
        const result = await unlock(newPw, NEW_PW, { kdf })
        expect(result).toMatchObject({ kind: 'ok', slotId: id('b'), prune: 'done' })
        expect(newPw.calls('prune')).toEqual([`prune:${id('b')}`])
        expect([...newPw.files.keys()]).toEqual([id('b')]);
        const oldPw = await build()
        expect(await unlock(oldPw, PW, { kdf })).toMatchObject({ kind: 'ok', slotId: id('a'), prune: 'skipped' })
        expect(oldPw.calls('prune')).toEqual([])
    })

    test('a slot beside a later unrelated one has nothing to delete and makes no call', async () => {
        const folder = new FakeFolder().add(await made(id('b'), null, 20, PW)).add(await made(id('c'), null, 30, NEW_PW))
        const { kdf } = fakeKdf()
        expect(await unlock(folder, PW, { kdf })).toMatchObject({ kind: 'ok', slotId: id('b'), prune: 'skipped' })
        expect(folder.calls('prune')).toEqual([])
    })

    test('a failed prune after an open is reported, not thrown', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10)).add(await made(id('b'), null, 20))
        folder.slotsPrune = async () => {
            throw new Error('io')
        }
        const { kdf } = fakeKdf()
        expect(await unlock(folder, PW, { kdf })).toMatchObject({ kind: 'ok', slotId: id('b'), prune: 'failed' })
    })
})

describe('a folder that keeps the old key files (a phone)', () => {
    const CHANGED = 1_000_000
    const THIRD_PW = new TextEncoder().encode('third password')
    const MINUTE = 60_000

    /** A phone folder with one key file, changed once at `CHANGED`. */
    async function changed(): Promise<{ folder: FakeFolder, kdf: Kdf, slotId: string }> {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        folder.keepsOld = true
        const { kdf } = fakeKdf()
        const result = await rewrap(folder, PW, NEW_PW, { kdf, cost: COST, now: () => CHANGED, rng: seededRng('ch') })
        if (result.kind !== 'ok') {
            throw new Error(result.kind)
        }
        return { folder, kdf, slotId: result.slotId }
    }

    test('T27 a change keeps both key files, asks for no delete and says that the old one is kept', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        folder.keepsOld = true
        const { kdf } = fakeKdf()
        const result = await rewrap(folder, PW, NEW_PW, { kdf, cost: COST, now: () => CHANGED, rng: seededRng('t27') })
        expect(folder.calls('prune')).toEqual([])
        expect(folder.files.size).toBe(2)
        expect(result).toMatchObject({ kind: 'ok', prune: 'kept' })
    })

    /** A phone folder as a change at `CHANGED` leaves it: the old key file and the one that replaces it. */
    async function afterChange(): Promise<{ folder: FakeFolder, kdf: Kdf, slotId: string }> {
        const folder = new FakeFolder().add(await made(id('a'), null, 10, PW)).add(await made(id('b'), id('a'), CHANGED, NEW_PW))
        folder.keepsOld = true
        return { folder, kdf: fakeKdf().kdf, slotId: id('b') }
    }

    test('T28 an opening with the new password keeps the old file for two minutes and then deletes it', async () => {
        const { folder, kdf, slotId } = await afterChange()
        for (const at of [CHANGED, CHANGED + 2 * MINUTE - 1000]) {
            expect(await unlock(folder, NEW_PW, { kdf, now: () => at })).toMatchObject({ kind: 'ok', slotId, prune: 'skipped' })
        }
        expect(folder.calls('prune')).toEqual([])
        expect(folder.files.size).toBe(2)
        expect(await unlock(folder, NEW_PW, { kdf, now: () => CHANGED + 2 * MINUTE })).toMatchObject({ kind: 'ok', prune: 'done' })
        expect([...folder.files.keys()]).toEqual([slotId])
    })

    test('T28 a key file dated in the future is not held back', async () => {
        const { folder, kdf, slotId } = await afterChange()
        expect(await unlock(folder, NEW_PW, { kdf, now: () => CHANGED - 1 })).toMatchObject({ kind: 'ok', prune: 'done' })
        expect([...folder.files.keys()]).toEqual([slotId])
    })

    test('T29 two changes within two minutes leave three files, and one later opening leaves the newest', async () => {
        const { folder, kdf } = await changed()
        const second = await rewrap(folder, NEW_PW, THIRD_PW, { kdf, cost: COST, now: () => CHANGED + MINUTE, rng: seededRng('t29') })
        expect(second).toMatchObject({ kind: 'ok', prune: 'kept' })
        expect(folder.files.size).toBe(3)
        for (const password of [PW, NEW_PW, THIRD_PW]) {
            expect((await unlock(folder, password, { kdf, now: () => CHANGED + MINUTE })).kind).toBe('ok')
        }
        expect(folder.calls('prune')).toEqual([])
        await unlock(folder, THIRD_PW, { kdf, now: () => CHANGED + 3 * MINUTE })
        expect([...folder.files.keys()]).toEqual([second.kind === 'ok' ? second.slotId : ''])
    })

    test('T29 a second change after three minutes deletes the first file and keeps the other two', async () => {
        const { folder, kdf, slotId } = await changed()
        const second = await rewrap(folder, NEW_PW, THIRD_PW, { kdf, cost: COST, now: () => CHANGED + 3 * MINUTE, rng: seededRng('t29b') })
        expect(second).toMatchObject({ kind: 'ok', prune: 'kept' })
        expect([...folder.files.keys()].sort()).toEqual([slotId, second.kind === 'ok' ? second.slotId : ''].sort())
    })

    test('T30 a PC deletes the old file at once, the phone then asks for nothing, and the old password deletes nothing', async () => {
        const { folder, kdf, slotId } = await changed()
        await unlock(folder, PW, { kdf, now: () => CHANGED + 10 * MINUTE })
        expect(folder.calls('prune')).toEqual([])
        expect(folder.files.size).toBe(2)
        folder.keepsOld = false
        expect(await unlock(folder, NEW_PW, { kdf, now: () => CHANGED })).toMatchObject({ kind: 'ok', prune: 'done' })
        expect([...folder.files.keys()]).toEqual([slotId])
        folder.keepsOld = true
        const before = folder.calls('prune').length
        expect(await unlock(folder, NEW_PW, { kdf, now: () => CHANGED + 10 * MINUTE })).toMatchObject({ kind: 'ok', prune: 'skipped' })
        expect(folder.calls('prune').length).toBe(before)
    })
})

describe('init', () => {
    test('a fresh folder: the slot verifies and is committed', async () => {
        const folder = new FakeFolder()
        const { kdf } = fakeKdf()
        const result = await initFolder(folder, PW, { kdf, cost: COST, now: () => 77, rng: seededRng('init') })
        expect(result).toMatchObject({ kind: 'created', folderId: FOLDER, slotId: id('s') })
        expect(folder.log).toEqual(['initBegin', 'initCommit'])
        expect((await unlock(folder, PW, { kdf })).kind).toBe('ok')
    })

    test('a folder that is not fresh is never committed to', async () => {
        for (const state of ['leftoverData', 'markerOk', 'markerNewer', 'markerDamaged'] as const) {
            const folder = new FakeFolder()
            folder.initState = { state, folderId: null, slotId: null }
            const { kdf, salts } = fakeKdf()
            expect(await initFolder(folder, PW, { kdf, cost: COST })).toEqual({ kind: 'begin', state })
            expect(folder.log).toEqual(['initBegin'])
            expect(salts).toHaveLength(0)
        }
    })

    test('losing the marker race gives joinExisting and no key', async () => {
        const folder = new FakeFolder()
        folder.commitState = 'joinExisting'
        const { kdf } = fakeKdf()
        expect(await initFolder(folder, PW, { kdf, cost: COST })).toEqual({ kind: 'commit', state: 'joinExisting' })
    })
})

// ---------------------------------------------------------------- S2-WIPE, S2-CAPS

describe('S2-WIPE', () => {
    test('the KEK is zero after every unlock result', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        for (const password of [PW, BAD_PW]) {
            const { kdf, keks } = fakeKdf()
            await unlock(folder, password, { kdf })
            expect(keks).toHaveLength(1)
            expect(keks[0].every(b => b === 0)).toBe(true)
        }
    })

    test('the KEK is zero when the unwrap throws', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        const { kdf, keks } = fakeKdf()
        const real = selectAead()
        const aead: AeadBackend = { ...real, open: async () => { throw new Error('boom') } }
        await expect(unlock(folder, PW, { kdf, aead })).rejects.toThrow('boom')
        expect(keks[0].every(b => b === 0)).toBe(true)
    })

    test('a throwing KDF leaves nothing held and rejects', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10))
        const kdf: Kdf = async () => { throw new Error('alloc') }
        await expect(unlock(folder, PW, { kdf })).rejects.toThrow('alloc')
    })

    test('a refused folder key is wiped on a commitment mismatch', async () => {
        const slot = await made(id('a'), null, 10)
        const tampered = slot.bytes.slice()
        tampered[190] ^= 1
        const got = classifySlot(id('a'), tampered, SLOT_LEN, FOLDER)
        expect(got.class).toBe('candidate')
        if (got.class === 'candidate') {
            const { kdf } = fakeKdf()
            expect(await openSlot(got.slot, PW, kdf, selectAead())).toEqual({ kind: 'commitFail' })
        }
    })
})

describe('S2-CAPS (slots)', () => {
    test('the slot table classifies as slots.rs does', async () => {
        const good = (await made(id('a'), null, 5)).bytes
        const cls = (bytes: Uint8Array, name = id('a')): string => classifySlot(name, bytes, bytes.length, FOLDER).class
        const mut = (f: (b: Uint8Array) => void): Uint8Array => {
            const b = good.slice()
            f(b)
            return b
        }
        expect(cls(good)).toBe('candidate')
        expect(cls(mut(b => { b[0] ^= 1 }))).toBe('damaged')
        expect(cls(mut(b => { b[8] = 0 }))).toBe('damaged')
        expect(cls(mut(b => { b[8] = 2 }))).toBe('newer')
        expect(cls(concat(mut(b => { b[8] = 2 }), new Uint8Array(80)))).toBe('newer')
        expect(cls(good.slice(0, 219))).toBe('damaged')
        expect(cls(concat(good, new Uint8Array(1)))).toBe('damaged')
        expect(cls(mut(b => { b[10] = 2 }))).toBe('newer')
        expect(cls(mut(b => { b[10] = 0 }))).toBe('damaged')
        expect(cls(mut(b => { b[11] = 1 }))).toBe('newer')
        expect(cls(mut(b => { b[15] = 1 }))).toBe('newer')
        expect(cls(mut(b => { b[119] = 1 }))).toBe('newer')
        expect(cls(mut(b => { b[12] = 9 }))).toBe('newer')
        expect(cls(mut(b => { b[12] = 0 }))).toBe('damaged')
        expect(cls(mut(b => { b[20] = 0 }))).toBe('damaged')
        expect(cls(mut(b => { b[16] = 7 }))).toBe('damaged')
        expect(cls(mut(b => { b[19] = 0x10 }))).toBe('newer')
        expect(cls(mut(b => { b[66] = 0x62 }))).toBe('damaged')
        expect(cls(mut(b => { b[92] = 0x5a }))).toBe('damaged')
        expect(cls(mut(b => { b[40] = 0x67 }))).toBe('foreign')
        expect(cls(good, id('b'))).toBe('damaged')
    })

    test('the 1 GiB for 4 passes boundary is accepted and one more pass is newer', async () => {
        const good = (await made(id('a'), null, 5)).bytes
        const edge = good.slice()
        const view = new DataView(edge.buffer)
        view.setUint32(16, 1_048_576, true)
        view.setUint32(20, 4, true)
        expect(classifySlot(id('a'), edge, edge.length, FOLDER).class).toBe('candidate')
        view.setUint32(20, 5, true)
        expect(classifySlot(id('a'), edge, edge.length, FOLDER).class).toBe('newer')
    })

    test('the order is (created, slotId) and replaces overrides it downward only', async () => {
        const parse = async (slotId: string, replaces: string | null, created: number): Promise<ParsedSlot> => {
            const bytes = (await made(slotId, replaces, created)).bytes
            const got = classifySlot(slotId, bytes, bytes.length, FOLDER)
            if (got.class !== 'candidate') {
                throw new Error('a candidate')
            }
            return got.slot
        }
        const a = await parse(id('a'), null, 10)
        const b = await parse(id('b'), null, 10)
        expect(mayDelete(b, a)).toBe(true)
        expect(mayDelete(a, b)).toBe(false)
        const skew = await parse(id('c'), id('a'), 1)
        expect(mayDelete(skew, a)).toBe(true)
    })
})

// ---------------------------------------------------------------- S3-T2, S3-R2, S3-FKWIPE

describe('S3-T2 and S3-R2 (guards)', () => {
    test('S3-T2: a v2 slot beside a v1 slot whose commitment fails is newer, not slotsDamaged', async () => {
        const tampered = (await made(id('a'), null, 10)).bytes.slice()
        tampered[190] ^= 1
        const v2 = (await made(id('n'), null, 1)).bytes.slice()
        v2[8] = 2
        const folder = new FakeFolder()
        folder.files.set(id('a'), tampered)
        folder.files.set(id('n'), v2)
        const { kdf } = fakeKdf()
        expect(await unlock(folder, PW, { kdf })).toEqual({ kind: 'newer' })
    })

    test('S3-R2: keep=A over {A created 10, B created 5 replaces A} is named, so nothing is pruned', async () => {
        const folder = new FakeFolder().add(await made(id('a'), null, 10)).add(await made(id('b'), id('a'), 5))
        const { kdf } = fakeKdf()
        expect(await unlock(folder, PW, { kdf })).toMatchObject({ kind: 'ok', slotId: id('a'), prune: 'skipped' })
        expect(folder.calls('prune')).toEqual([])
        expect([...folder.files.keys()].sort()).toEqual([id('a'), id('b')])
    })
})

describe('S3-FKWIPE', () => {
    /** The folder key the injected rng hands out first, kept so the test can look at it afterwards. */
    function keyProbe(): { rng: Rng, key: () => Uint8Array } {
        const inner = seededRng('fkwipe')
        let first: Uint8Array | null = null
        return {
            rng: n => {
                const out = inner(n)
                first ??= out
                return out
            },
            key: () => first ?? new Uint8Array(0),
        }
    }

    test('an aead that throws while the slot is verified leaves the folder key zero and rejects', async () => {
        const real = selectAead()
        const aead: AeadBackend = {
            name: real.name,
            importKey: raw => real.importKey(raw),
            seal: (key, nonce, plain, aad) => real.seal(key, nonce, plain, aad),
            open: async () => {
                throw new Error('aead-boom')
            },
        }
        const probe = keyProbe()
        const { kdf } = fakeKdf()
        await expect(initFolder(new FakeFolder(), PW, { kdf, aead, cost: COST, rng: probe.rng })).rejects.toThrow('aead-boom')
        expect(probe.key()).toHaveLength(32)
        expect(probe.key().every(byte => byte === 0)).toBe(true)
    })

    test('an initCommit that rejects leaves the folder key zero and rejects', async () => {
        const folder = new FakeFolder()
        folder.initCommit = async () => {
            throw new Error('commit-boom')
        }
        const probe = keyProbe()
        const { kdf } = fakeKdf()
        await expect(initFolder(folder, PW, { kdf, cost: COST, rng: probe.rng })).rejects.toThrow('commit-boom')
        expect(probe.key().every(byte => byte === 0)).toBe(true)
    })

    test('a created folder still hands the live key to the caller', async () => {
        const probe = keyProbe()
        const { kdf } = fakeKdf()
        const result = await initFolder(new FakeFolder(), PW, { kdf, cost: COST, rng: probe.rng })
        expect(result.kind).toBe('created')
        expect(probe.key().some(byte => byte !== 0)).toBe(true)
    })
})
