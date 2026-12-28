// @vitest-environment node
/**
 * The page's side of the sync folder's bytes on a phone: every byte body goes to `invoke` as `{ bodyBase64 }` there, and no
 * call carries more than `WRITE_CHUNK_BYTES` of object bytes, a larger object going through `obj_open`, `obj_write` and
 * `obj_close`. A PC sends what it always sent. The operating system and `invoke` are mocked; no native code runs. Synthetic
 * data only.
 */
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { WRITE_CHUNK_BYTES } from 'src/ts/storage/tauriByteTransport'
import { id32ToText } from '../objectIds'
import {
    fromBase64, PUT_MISMATCH, PUT_OK, PUT_RETURNED, PUT_TOO_LARGE, tauriSyncSessionNative,
    type ObjFrame, type PullBeginBody, type PutResult,
} from '../syncNative'
import type { PushResult } from '../syncPush'
import { plainWorld, publishedOf, type FakeSyncNative, type PushWorld } from './syncNativeFake'

const host = vi.hoisted(() => ({ os: 'windows' }))
const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => host.os }))
const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) },
}))

beforeEach(() => {
    host.os = 'windows'
    invoke.mockReset()
})

/** The bytes of a byte body as either platform sends it. */
function bytesOf(body: unknown): Uint8Array {
    return body instanceof Uint8Array ? body : fromBase64((body as { bodyBase64: string }).bodyBase64)
}

const oidOfByte = (n: number): Uint8Array => Uint8Array.from({ length: 32 }, (_, i) => (n + i) & 0xff)

/** Bytes that differ from place to place, so a piece that is moved or lost changes the whole. */
function plainOfLength(length: number, seed: number): Uint8Array {
    const out = new Uint8Array(length)
    for (let i = 0; i < length; i++) {
        out[i] = (i * 31 + (i >>> 8) + seed) & 0xff
    }
    return out
}

const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** The bytes of `sync_folder_obj_open`: kind, oid and plain length. */
const openBody = (kind: number, oid: Uint8Array, plainLen: number): number[] => {
    const len = new Uint8Array(8)
    new DataView(len.buffer).setBigUint64(0, BigInt(plainLen), true)
    return [kind, ...oid, ...len]
}

// ---------------------------------------------------------------- the body of each call

const OID = Uint8Array.from({ length: 32 }, (_, i) => i)
const SNAP = 'a'.repeat(26)
const PULL: PullBeginBody = {
    snapId: SNAP,
    target: { state: 's', manifestOid: 'm' },
    pre: { state: 'p', manifestOid: 'q', baseSeq: 1, sides: {}, omitted: [] },
}
const CALLS: readonly (readonly [string, () => Promise<unknown>])[] = [
    ['session_open', () => tauriSyncSessionNative.sessionOpen(oidOfByte(1), oidOfByte(2), 'f'.repeat(26))],
    ['read_objects', () => tauriSyncSessionNative.readObjects(7, [OID])],
    ['need', () => tauriSyncSessionNative.need(7, [{ oid: OID, inR: true }])],
    ['push_begin', () => tauriSyncSessionNative.pushBegin(7, SNAP)],
    ['put_objects', () => tauriSyncSessionNative.putObjects(7, [{ kind: 1, oid: OID, plain: plainOfLength(10, 3) }])],
    ['obj_open', () => tauriSyncSessionNative.objOpen(7, 1, OID, 3)],
    ['obj_write', () => tauriSyncSessionNative.objWrite(7, plainOfLength(1000, 4))],
    ['hash_assets', () => tauriSyncSessionNative.hashAssets(7, [{ literal: true, oid: OID, key: 'assets/a' }])],
    ['put_assets', () => tauriSyncSessionNative.putAssets(7, [{ literal: false, oid: OID, key: 'assets/b' }])],
    ['push_prepare', () => tauriSyncSessionNative.pushPrepare(7, plainOfLength(70, 5), 'state')],
    ['push_publish_root', () => tauriSyncSessionNative.pushPublishRoot(7, plainOfLength(5, 6))],
    ['push_verify', () => tauriSyncSessionNative.pushVerify(7, [OID])],
    ['repair_end', () => tauriSyncSessionNative.repairEnd(7, plainOfLength(7, 7))],
    ['locate', () => tauriSyncSessionNative.locate(7, [OID])],
    ['leaf_head', () => tauriSyncSessionNative.leafHead(7, [OID])],
    ['stage_objects', () => tauriSyncSessionNative.stageObjects(7, SNAP, [OID])],
    ['stage_read', () => tauriSyncSessionNative.stageRead(7, SNAP, OID, 0, 10)],
    ['stage_read', () => tauriSyncSessionNative.stageLen(7, SNAP, OID)],
    ['pull_begin', () => tauriSyncSessionNative.pullBegin(7, PULL)],
    ['pull_add_replacing', () => tauriSyncSessionNative.pullAddReplacing(7, { ref: 'r', kind: 'side', preOid: null, targetOid: 't' })],
    ['pull_probe_keys', () => tauriSyncSessionNative.pullProbeKeys(7, ['assets/a'])],
    ['pull_committing', () => tauriSyncSessionNative.pullCommitting(7, { baseState: 'b', lineage: [], omittedList: null })],
    ['pull_landed', () => tauriSyncSessionNative.pullLanded(7, 'm')],
    ['held_side', () => tauriSyncSessionNative.heldSide(7, 'x', null)],
    ['pull_side_started', () => tauriSyncSessionNative.pullSideStarted(7, 'x')],
    ['pull_item_failed', () => tauriSyncSessionNative.pullItemFailed(7, { kind: 'side', ref: 'x' })],
    ['pull_advance', () => tauriSyncSessionNative.pullAdvance(7, plainOfLength(9, 8))],
    ['pull_flush', () => tauriSyncSessionNative.pullFlush(7, ['assets/a'])],
]

interface Sent {
    readonly command: unknown
    readonly body: unknown
    readonly options: unknown
}

/** What `invoke` got for one page call on `os`. The answer is not read, so a decoder that refuses it is beside the point. */
async function sentBy(os: string, run: () => Promise<unknown>): Promise<Sent> {
    host.os = os
    invoke.mockReset()
    let sent: Sent | null = null
    invoke.mockImplementation(async (command: unknown, body: unknown, options: unknown) => {
        // The session's key body is wiped after the call, so it is copied now.
        sent = { command, body: body instanceof Uint8Array ? body.slice() : structuredClone(body), options: structuredClone(options) }
        return new ArrayBuffer(0)
    })
    await run().catch(() => undefined)
    if (sent === null) {
        throw new Error('nothing was sent')
    }
    return sent
}

describe('the body of each byte command on a phone', () => {
    test('covers the 27 byte commands', () => {
        expect(new Set(CALLS.map(([name]) => name)).size).toBe(27)
    })

    test.each(CALLS)('%s hands `invoke` exactly `{ bodyBase64 }` of the bytes a PC sends, with the same headers', async (name, run) => {
        const pc = await sentBy('windows', run)
        const phone = await sentBy('android', run)
        expect(pc.command).toBe(`sync_folder_${name}`)
        expect(phone.command).toBe(pc.command)
        expect(pc.body).toBeInstanceOf(Uint8Array)
        expect(phone.body).not.toBeInstanceOf(Uint8Array)
        expect(Object.keys(phone.body as object)).toEqual(['bodyBase64'])
        expect(digest(bytesOf(phone.body))).toBe(digest(pc.body as Uint8Array))
        expect(phone.options).toEqual(pc.options)
    })

    test('the text of `obj_open` that the Rust rows also decode', async () => {
        const phone = await sentBy('android', () => tauriSyncSessionNative.objOpen(7, 1, OID, 3))
        expect(phone.body).toEqual({ bodyBase64: 'AQABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4fAwAAAAAAAAA=' })
    })
})

// ---------------------------------------------------------------- the bridge

interface Obj {
    readonly kind: number
    readonly oid: Uint8Array
    readonly plain: Uint8Array
}

interface Call {
    readonly command: string
    /** The object bytes of the call. */
    readonly objectBytes: number
    readonly objects: readonly Obj[]
}

/** The parts of a command's answer a test sets instead of the backing: null lets the call go on. */
interface Script {
    open?: (oid: Uint8Array) => PutResult[] | null
    /** `index` counts the pieces of the open object from 0. `'io'` fails the call. */
    write?: (oid: Uint8Array, index: number) => PutResult[] | 'io' | null
    close?: (oid: Uint8Array) => PutResult[] | null
}

interface Backing {
    put(token: number, objects: readonly Obj[]): Promise<PutResult[]>
    stream(token: number, object: Obj, pieces: readonly Uint8Array[]): Promise<PutResult[]>
}

/** Answers each object as stored. */
const okBacking: Backing = {
    put: async (_token, objects) => objects.map(object => ({ status: PUT_OK, oid: object.oid })),
    stream: async (_token, object) => [{ status: PUT_OK, oid: object.oid }],
}

/** `status u8 | oid[32]` per answer, as Rust writes it. */
function encodeAnswer(results: readonly PutResult[]): ArrayBuffer {
    const out = new Uint8Array(results.length * 33)
    results.forEach((result, i) => {
        out[i * 33] = result.status
        out.set(result.oid, i * 33 + 1)
    })
    return out.buffer
}

function framesOf(bytes: Uint8Array): Obj[] {
    const out: Obj[] = []
    let at = 0
    while (at < bytes.length) {
        const length = Number(new DataView(bytes.buffer, bytes.byteOffset + at + 33, 8).getBigUint64(0, true))
        out.push({ kind: bytes[at], oid: bytes.slice(at + 1, at + 33), plain: bytes.slice(at + 41, at + 41 + length) })
        at += 41 + length
    }
    return out
}

/**
 * The bridge of `invoke` for the four object commands, over `backing`. It holds the open object itself and hands the backing
 * the pieces only at the close, and it answers `order` as Rust does to a call that comes while an object is open or without one.
 */
function serveBridge(backing: Backing, script: Script = {}): Call[] {
    const calls: Call[] = []
    let open: { token: number, kind: number, oid: Uint8Array, length: number, pieces: Uint8Array[] } | null = null
    const order = (): never => {
        throw 'order'
    }
    invoke.mockImplementation(async (command: string, body: unknown, options?: { headers: Record<string, string> }) => {
        const token = command === 'sync_folder_obj_close'
            ? (body as { token: number }).token
            : Number(options?.headers['x-risu-token'])
        if (command === 'sync_folder_put_objects') {
            if (open !== null) {
                order()
            }
            const objects = framesOf(bytesOf(body))
            calls.push({ command, objectBytes: objects.reduce((sum, object) => sum + object.plain.length, 0), objects })
            return encodeAnswer(await backing.put(token, objects))
        }
        if (command === 'sync_folder_obj_open') {
            if (open !== null) {
                order()
            }
            const bytes = bytesOf(body)
            const oid = bytes.slice(1, 33)
            const length = Number(new DataView(bytes.buffer, bytes.byteOffset + 33, 8).getBigUint64(0, true))
            calls.push({ command, objectBytes: 0, objects: [{ kind: bytes[0], oid, plain: new Uint8Array(0) }] })
            const answer = script.open?.(oid) ?? null
            if (answer !== null) {
                return encodeAnswer(answer)
            }
            open = { token, kind: bytes[0], oid, length, pieces: [] }
            return encodeAnswer([])
        }
        if (command === 'sync_folder_obj_write') {
            const object = open ?? order()
            const piece = bytesOf(body).slice()
            calls.push({ command, objectBytes: piece.length, objects: [] })
            const answer = script.write?.(object.oid, object.pieces.length) ?? null
            if (answer === 'io') {
                open = null
                throw 'io'
            }
            if (answer !== null) {
                open = null
                return encodeAnswer(answer)
            }
            object.pieces.push(piece)
            return encodeAnswer([])
        }
        if (command === 'sync_folder_obj_close') {
            const object = open ?? order()
            open = null
            calls.push({ command, objectBytes: 0, objects: [] })
            const answer = script.close?.(object.oid) ?? null
            if (answer !== null) {
                return encodeAnswer(answer)
            }
            const plain = new Uint8Array(object.pieces.reduce((sum, piece) => sum + piece.length, 0))
            if (plain.length !== object.length) {
                return encodeAnswer([{ status: PUT_MISMATCH, oid: object.oid }])
            }
            let at = 0
            for (const piece of object.pieces) {
                plain.set(piece, at)
                at += piece.length
            }
            return encodeAnswer(await backing.stream(object.token, { kind: object.kind, oid: object.oid, plain }, object.pieces))
        }
        throw new Error(`the bridge does not serve ${command}`)
    })
    return calls
}

/** The fake folder behind the bridge: the fake's own `putObjects` is replaced by the page's real one. */
function bridged(fake: FakeSyncNative, script: Script = {}, around?: (put: Backing['put']) => Backing['put']): Call[] {
    const own = fake.putObjects.bind(fake)
    fake.putObjects = tauriSyncSessionNative.putObjects
    const put: Backing['put'] = (token, objects) => own(token, objects as ObjFrame[])
    return serveBridge({
        put: around === undefined ? put : around(put),
        stream: async (token, object) => {
            await fake.objOpen(token, object.kind, object.oid, object.plain.length)
            await fake.objWrite(token, object.plain)
            return await fake.objClose(token)
        },
    }, script)
}

/** A profile whose attachment the chat names is `length` bytes. */
async function worldWithAttachment(length: number): Promise<PushWorld> {
    const { push } = await plainWorld()
    const { writeAppInlay } = await import('src/ts/process/files/inlayStore')
    const data = new Blob([plainOfLength(length, 11) as unknown as Uint8Array<ArrayBuffer>], { type: 'video/mp4' })
    await writeAppInlay(push.inlayStore, 'inlay-one.png', { data })
    return push
}

const ATTACHMENT = 20 * 1024 * 1024

/** The folder's objects as oid, kind and hash of the bytes. */
const objectsOf = (push: PushWorld): string[] => [...push.native.objects]
    .map(([oid, object]) => `${oid} ${object.kind} ${digest(object.plain)}`)
    .sort()

/** The oid of the attachment: the one object above the limit. */
const largeOidOf = (push: PushWorld): string => {
    const large = [...push.native.objects].filter(([, object]) => object.plain.length > WRITE_CHUNK_BYTES)
    expect(large).toHaveLength(1)
    return large[0][0]
}

describe('a whole upload with an attachment above the limit', () => {
    test('a phone sends no call above the limit and stores what a PC stores', async () => {
        const pc = await worldWithAttachment(ATTACHMENT)
        const pcCalls = bridged(pc.native)
        publishedOf(await pc.run())

        host.os = 'android'
        const phone = await worldWithAttachment(ATTACHMENT)
        const calls = bridged(phone.native)
        publishedOf(await phone.run())

        expect(Math.max(...calls.map(call => call.objectBytes))).toBeLessThanOrEqual(WRITE_CHUNK_BYTES)
        expect(objectsOf(phone)).toEqual(objectsOf(pc))
        expect(calls.filter(call => call.command === 'sync_folder_obj_write').length).toBe(3)

        // The PC's frames go in one call, and no piece command is sent.
        expect(pcCalls.filter(call => call.command !== 'sync_folder_put_objects')).toEqual([])
        expect(Math.max(...pcCalls.map(call => call.objectBytes))).toBeGreaterThanOrEqual(ATTACHMENT)
    })
})

// ---------------------------------------------------------------- the pieces

const frame = (kind: number, n: number, length: number): ObjFrame => ({ kind, oid: oidOfByte(n), plain: plainOfLength(length, n) })

/** One line per call: the command and, for objects or pieces, their lengths. */
const shapeOf = (calls: readonly Call[]): string[] => calls.map(call => {
    const name = call.command.replace('sync_folder_', '')
    if (name === 'put_objects') {
        return `put ${call.objects.map(object => object.plain.length).join()}`
    }
    return name === 'obj_write' ? `write ${call.objectBytes}` : name.replace('obj_', '')
})

async function putOnPhone(frames: readonly ObjFrame[]): Promise<{ calls: string[], results: PutResult[], sent: Obj[] }> {
    host.os = 'android'
    const sent: Obj[] = []
    const calls = serveBridge({
        put: async (token, objects) => {
            sent.push(...objects)
            return await okBacking.put(token, objects)
        },
        stream: async (token, object, pieces) => {
            sent.push(object)
            return await okBacking.stream(token, object, pieces)
        },
    })
    const results = await tauriSyncSessionNative.putObjects(7, frames)
    return { calls: shapeOf(calls), results, sent }
}

/** Every given object was sent once, in order, with its own bytes, and answered in order. */
function expectWhole(frames: readonly ObjFrame[], got: { results: PutResult[], sent: Obj[] }): void {
    expect(got.sent.map(object => [object.kind, id32ToText(object.oid), digest(object.plain)]))
        .toEqual(frames.map(item => [item.kind, id32ToText(item.oid), digest(item.plain)]))
    expect(got.results.map(result => [result.status, id32ToText(result.oid)]))
        .toEqual(frames.map(item => [PUT_OK, id32ToText(item.oid)]))
}

const L = WRITE_CHUNK_BYTES

describe('the order and the calls on a phone', () => {
    test('small objects before, between and after two large ones', async () => {
        const frames = [frame(1, 1, 10), frame(1, 2, L + 5), frame(5, 3, 20), frame(1, 4, L + 7), frame(1, 5, 30)]
        const got = await putOnPhone(frames)
        expect(got.calls).toEqual([
            'put 10',
            'open', `write ${L}`, 'write 5', 'close',
            'put 20',
            'open', `write ${L}`, 'write 7', 'close',
            'put 30',
        ])
        expectWhole(frames, got)
    })

    test('an object of exactly the limit is one call', async () => {
        const frames = [frame(1, 1, L)]
        const got = await putOnPhone(frames)
        expect(got.calls).toEqual([`put ${L}`])
        expectWhole(frames, got)
    })

    test('an object of the limit plus one byte goes in two pieces', async () => {
        const frames = [frame(1, 1, L + 1)]
        const got = await putOnPhone(frames)
        expect(got.calls).toEqual(['open', `write ${L}`, 'write 1', 'close'])
        expectWhole(frames, got)
    })

    test('small objects that pass the limit together go in two calls', async () => {
        const each = L / 2 - 100
        const frames = [frame(1, 1, each), frame(1, 2, each), frame(1, 3, 201)]
        const got = await putOnPhone(frames)
        expect(got.calls).toEqual([`put ${each},${each}`, 'put 201'])
        expectWhole(frames, got)
    })

    test('a leaf and a held store above the limit', async () => {
        const frames = [frame(1, 1, L + 1), frame(5, 2, L + 2)]
        const got = await putOnPhone(frames)
        expect(got.calls).toEqual(['open', `write ${L}`, 'write 1', 'close', 'open', `write ${L}`, 'write 2', 'close'])
        expectWhole(frames, got)
    })
})

// ---------------------------------------------------------------- the pieces

const answered = (status: number) => (oid: Uint8Array): PutResult[] => [{ status, oid }]

describe('an answer to a large object ends it', () => {
    const frames = [frame(1, 1, 2 * L + 1), frame(1, 2, 10)]
    const after = 'put 10'

    test.each([
        ['already there', PUT_OK],
        ['too large', PUT_TOO_LARGE],
    ])('at the open (%s): no piece and no close follow', async (_name, status) => {
        host.os = 'android'
        const calls = serveBridge(okBacking, { open: answered(status) })
        const results = await tauriSyncSessionNative.putObjects(7, frames)
        expect(shapeOf(calls)).toEqual(['open', after])
        expect(results.map(result => [result.status, id32ToText(result.oid)]))
            .toEqual([[status, id32ToText(frames[0].oid)], [PUT_OK, id32ToText(frames[1].oid)]])
    })

    test('at a piece (handed back): no further piece and no close follow, and every object of the answer is kept', async () => {
        host.os = 'android'
        const other = oidOfByte(9)
        const calls = serveBridge(okBacking, {
            write: (oid, index) => index === 0 ? [{ status: PUT_RETURNED, oid: other }, { status: PUT_RETURNED, oid }] : null,
        })
        const results = await tauriSyncSessionNative.putObjects(7, frames)
        expect(shapeOf(calls)).toEqual(['open', `write ${L}`, after])
        expect(results.map(result => [result.status, id32ToText(result.oid)])).toEqual([
            [PUT_RETURNED, id32ToText(other)],
            [PUT_RETURNED, id32ToText(frames[0].oid)],
            [PUT_OK, id32ToText(frames[1].oid)],
        ])
    })

    test('at the close (mismatch): it is the object\'s result', async () => {
        host.os = 'android'
        const calls = serveBridge(okBacking, { close: answered(PUT_MISMATCH) })
        const results = await tauriSyncSessionNative.putObjects(7, frames)
        expect(shapeOf(calls)).toEqual(['open', `write ${L}`, `write ${L}`, 'write 1', 'close', after])
        expect(results.map(result => result.status)).toEqual([PUT_MISMATCH, PUT_OK])
    })

    test('a pack given up in the middle of the attachment: all its objects go again and the upload finishes', async () => {
        const pc = await worldWithAttachment(ATTACHMENT)
        bridged(pc.native)
        publishedOf(await pc.run())

        host.os = 'android'
        const phone = await worldWithAttachment(ATTACHMENT)
        const handed: PutResult[] = []
        const calls = bridged(phone.native, {
            write: (oid, index) => {
                if (handed.length > 0 || index !== 1) {
                    return null
                }
                handed.push(...phone.native.abandon(), { status: PUT_RETURNED, oid })
                return handed
            },
        })
        publishedOf(await phone.run())
        expect(handed.length).toBeGreaterThan(1)
        expect(calls.filter(call => call.command === 'sync_folder_obj_open')).toHaveLength(2)
        expect(objectsOf(phone)).toEqual(objectsOf(pc))
    })

    test('too large ends the upload as on a PC', async () => {
        const first = await worldWithAttachment(ATTACHMENT)
        bridged(first.native)
        publishedOf(await first.run())
        const large = largeOidOf(first)
        const refused = (oid: Uint8Array): boolean => id32ToText(oid) === large

        const pc = await worldWithAttachment(ATTACHMENT)
        bridged(pc.native, {}, put => async (token, objects) => {
            const rest = objects.filter(object => !refused(object.oid))
            const stored = await put(token, rest)
            return [...stored, ...objects.filter(object => refused(object.oid)).map(object => ({ status: PUT_TOO_LARGE, oid: object.oid }))]
        })
        const onPc = publishedOf(await pc.run())

        host.os = 'android'
        const phone = await worldWithAttachment(ATTACHMENT)
        const calls = bridged(phone.native, { open: oid => refused(oid) ? [{ status: PUT_TOO_LARGE, oid }] : null })
        const onPhone = publishedOf(await phone.run())

        expect(calls.filter(call => call.command === 'sync_folder_obj_write')).toEqual([])
        expect(onPhone.root.omitted).toEqual(onPc.root.omitted)
        expect(onPhone.root.omitted.counts).toContainEqual({ kind: 'inlay', reason: 'too-large', count: 1 })
        expect(objectsOf(phone)).toEqual(objectsOf(pc))
    })
})

describe('a piece that fails', () => {
    test('the Sync stops with `io` and the next one finishes', async () => {
        host.os = 'android'
        const phone = await worldWithAttachment(ATTACHMENT)
        let failing = true
        bridged(phone.native, {
            write: (_oid, index) => {
                if (!failing || index !== 1) {
                    return null
                }
                failing = false
                return 'io'
            },
        })
        const stopped: PushResult = await phone.run()
        expect(stopped).toMatchObject({ kind: 'stopped', stop: { code: 'io' } })
        phone.native.restart()
        publishedOf(await phone.run())
        const large = largeOidOf(phone)
        expect(phone.native.objects.has(large)).toBe(true)
    })
})
