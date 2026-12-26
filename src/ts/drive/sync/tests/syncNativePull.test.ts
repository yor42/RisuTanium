// @vitest-environment node
/**
 * The page's side of the pull commands (#410 S4a-1): the wire encoders and decoders, the batching of the oid lists and the
 * probe, and the checks that turn a reply that is out of place into `internal`. Rust's side of every body and reply is
 * pinned by `syncVectors.test.ts` (S4a-VEC) and the Rust tests; here `invoke` is a recording stand-in, which proves the
 * page's own code and nothing about the native commands. Synthetic data only.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))

import { sha256 } from '@noble/hashes/sha2.js'
import { id32ToText, oidOf } from '../objectIds'
import { FakeSyncNative } from './syncNativeFake'
import {
    decodeFlush, decodeLocates, decodeStageRead, encodeProbeKeys, encodePullBegin, encodePullCommitting, encodePullReplacing, encodeSnapOids, encodeStageRead, KEY_CAP, PROBE_BODY_CAP, PROBE_MAX_KEYS, probeKeyViolation,
    PULL_OID_BATCH, SyncNativeError, tauriSyncSessionNative, type PullBeginBody,
} from '../syncNative'

interface Call {
    readonly name: string
    readonly body: unknown
    readonly headers: Record<string, string>
}

const calls: Call[] = []
let answer: (call: Call) => unknown = () => {
    throw new Error('No answer is set for this call')
}

beforeEach(() => {
    calls.length = 0
    invoke.mockReset()
    invoke.mockImplementation(async (name: string, body?: unknown, options?: { headers?: Record<string, string> }) => {
        const call: Call = { name, body, headers: options?.headers ?? {} }
        calls.push(call)
        return answer(call)
    })
})

const SNAP = 't'.repeat(26)
const TOKEN = 7

function oid(n: number): Uint8Array {
    const out = new Uint8Array(32)
    new DataView(out.buffer).setUint32(0, n, true)
    return out
}

const oids = (count: number): Uint8Array[] => Array.from({ length: count }, (_, i) => oid(i + 1))

function join(parts: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

const u64 = (value: number): Uint8Array => {
    const out = new Uint8Array(8)
    new DataView(out.buffer).setBigUint64(0, BigInt(value), true)
    return out
}

/** The oids a request body carries, after `skip` leading bytes. */
function oidsOf(body: unknown, skip = 0): Uint8Array[] {
    const bytes = body as Uint8Array
    const out: Uint8Array[] = []
    for (let at = skip; at < bytes.length; at += 32) {
        out.push(bytes.slice(at, at + 32))
    }
    return out
}

/** `status u8 | oid[32] | kind u8 | plainLen u64le | len u64le` per oid (N7). */
const locateReply = (list: readonly Uint8Array[], status = 0): Uint8Array =>
    join(list.map(item => join([Uint8Array.of(status), item, Uint8Array.of(3), u64(100), u64(140)])))

/** `status u8 | oid[32]` per oid (N8 `stage_objects`). */
const stagedReply = (list: readonly Uint8Array[], status = 0): Uint8Array => join(list.map(item => join([Uint8Array.of(status), item])))

/** `status u8 | oid[32] | kind u8 | plainLen u64le | plaintext` per oid (N8 `leaf_head`). */
const headReply = (list: readonly Uint8Array[], head = Uint8Array.of(1, 2, 3)): Uint8Array =>
    join(list.map(item => join([Uint8Array.of(0), item, Uint8Array.of(3), u64(head.length), head])))

const rejected = async (run: () => Promise<unknown>): Promise<string> => {
    try {
        await run()
    } catch (error) {
        return error instanceof SyncNativeError ? error.code : `not a SyncNativeError: ${String(error)}`
    }
    return 'resolved'
}

describe('S4a-REPLY (wrapper half): the limits the page and Rust both hold', () => {
    test('the batch and the probe caps are the plan constants', () => {
        expect(PULL_OID_BATCH).toBe(512)
        expect(KEY_CAP).toBe(4096)
        expect(PROBE_BODY_CAP).toBe(4 * 1024 * 1024)
        expect(PROBE_MAX_KEYS).toBe(65_536)
        expect(PULL_OID_BATCH).toBeLessThanOrEqual(PROBE_MAX_KEYS)
    })
})

describe('N14 wire encoders (guard; MA86)', () => {
    test('a stage request is the snapId text, then the oids back to back', () => {
        const body = encodeSnapOids(SNAP, [oid(1), oid(2)])
        expect(body).toHaveLength(26 + 64)
        expect(new TextDecoder().decode(body.subarray(0, 26))).toBe(SNAP)
        expect(Array.from(body.subarray(26, 58))).toEqual(Array.from(oid(1)))
        expect(Array.from(body.subarray(58))).toEqual(Array.from(oid(2)))
    })

    test('a snapId that is not 26 id characters is refused before anything is sent', () => {
        expect(() => encodeSnapOids('short', [])).toThrow(RangeError)
        expect(() => encodeSnapOids('T'.repeat(26), [])).toThrow(RangeError)
    })

    test('a stage_read request is the snapId, the oid and the chunk index little endian', () => {
        const body = encodeStageRead(SNAP, oid(9), 0x01020304)
        expect(body).toHaveLength(26 + 32 + 4)
        expect(Array.from(body.subarray(58))).toEqual([4, 3, 2, 1])
        expect(() => encodeStageRead(SNAP, oid(9), -1)).toThrow(RangeError)
        expect(() => encodeStageRead(SNAP, oid(9), 2 ** 32)).toThrow(RangeError)
    })

    test('the pull_begin body is the JSON of exactly the fields Rust takes, and the entry the same for add_replacing', () => {
        const begin: PullBeginBody = {
            snapId: SNAP,
            target: { state: 'st-t', manifestOid: 'm-t' },
            pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 4, sides: { a: 'x' }, omitted: [{ kind: 'asset', ref: 'assets/a.png', oid: null }] },
        }
        expect(JSON.parse(new TextDecoder().decode(encodePullBegin({ ...begin, extra: 1 } as PullBeginBody)))).toEqual(begin)
        const entry = { ref: 'assets/a.png', kind: 'asset', preOid: null, targetOid: 'tgt' } as const
        expect(JSON.parse(new TextDecoder().decode(encodePullReplacing({ ...entry, extra: 1 } as typeof entry)))).toEqual(entry)
    })

    test('a probe body is a u32le byte length and the UTF-8 bytes per key, in request order', () => {
        const body = encodeProbeKeys(['assets/a', 'assets/é'])
        expect(Array.from(body.subarray(0, 4))).toEqual([8, 0, 0, 0])
        expect(new TextDecoder().decode(body.subarray(4, 12))).toBe('assets/a')
        expect(Array.from(body.subarray(12, 16))).toEqual([9, 0, 0, 0])
        expect(body).toHaveLength(4 + 8 + 4 + 9)
    })
})

describe('S4a-REPLY (wrapper half): locate, leafHead and stageObjects split at 512 and join in request order (N15; guard; MA100)', () => {
    test('1,025 oids go out as requests of 512, 512 and 1, each with the session token, and the replies join in order', async () => {
        answer = call => locateReply(oidsOf(call.body))
        const list = oids(1025)
        const got = await tauriSyncSessionNative.locate(TOKEN, list)
        expect(calls.map(call => (call.body as Uint8Array).length / 32)).toEqual([512, 512, 1])
        expect(calls.every(call => call.name === 'sync_folder_locate' && call.headers['x-risu-token'] === String(TOKEN))).toBe(true)
        expect(got.map(item => Array.from(item.oid))).toEqual(list.map(item => Array.from(item)))
        expect(got[0]).toEqual({ status: 'ok', oid: list[0], kind: 3, plainLen: 100, len: 140 })
    })

    test('leafHead and stageObjects split the same way and keep the snapId in every stage request', async () => {
        answer = call => call.name === 'sync_folder_leaf_head' ? headReply(oidsOf(call.body)) : stagedReply(oidsOf(call.body, 26))
        const list = oids(1025)
        const heads = await tauriSyncSessionNative.leafHead(TOKEN, list)
        expect(calls.map(call => (call.body as Uint8Array).length / 32)).toEqual([512, 512, 1])
        expect(heads).toHaveLength(1025)
        expect(heads[1024]).toMatchObject({ status: 'ok', plain: Uint8Array.of(1, 2, 3) })
        calls.length = 0
        const staged = await tauriSyncSessionNative.stageObjects(TOKEN, SNAP, list)
        expect(calls.map(call => ((call.body as Uint8Array).length - 26) / 32)).toEqual([512, 512, 1])
        expect(calls.every(call => new TextDecoder().decode((call.body as Uint8Array).subarray(0, 26)) === SNAP)).toBe(true)
        expect(staged.map(item => item.status)).toEqual(Array.from({ length: 1025 }, () => 'staged'))
    })

    test('an empty list sends nothing', async () => {
        expect(await tauriSyncSessionNative.locate(TOKEN, [])).toEqual([])
        expect(await tauriSyncSessionNative.stageObjects(TOKEN, SNAP, [])).toEqual([])
        expect(calls).toHaveLength(0)
    })
})

describe('S4a-REPLY (wrapper half): a reply that is out of place is internal (guard; MA21)', () => {
    test('a batch whose reply swaps two oids, repeats one or answers another length', async () => {
        const list = oids(4)
        answer = () => locateReply([list[1], list[0], list[2], list[3]])
        expect(await rejected(() => tauriSyncSessionNative.locate(TOKEN, list))).toBe('internal')
        answer = () => locateReply([list[0], list[1], list[2]])
        expect(await rejected(() => tauriSyncSessionNative.locate(TOKEN, list))).toBe('internal')
        answer = () => locateReply([...list, oid(99)])
        expect(await rejected(() => tauriSyncSessionNative.locate(TOKEN, list))).toBe('internal')
        answer = () => join([locateReply(list), Uint8Array.of(0)])
        expect(await rejected(() => tauriSyncSessionNative.locate(TOKEN, list))).toBe('internal')
    })

    test('a batch out of place in the second request is found as well', async () => {
        const list = oids(513)
        let seen = 0
        answer = call => {
            seen++
            const asked = oidsOf(call.body)
            return stagedReply(seen === 2 ? [oid(777)] : asked)
        }
        expect(await rejected(() => tauriSyncSessionNative.stageObjects(TOKEN, SNAP, list))).toBe('internal')
    })

    test('a status byte outside the listed ones is internal for locate, leafHead and stageObjects', async () => {
        const list = oids(2)
        answer = () => locateReply(list, 3)
        expect(await rejected(() => tauriSyncSessionNative.locate(TOKEN, list))).toBe('internal')
        answer = () => stagedReply(list, 3)
        expect(await rejected(() => tauriSyncSessionNative.stageObjects(TOKEN, SNAP, list))).toBe('internal')
        // leaf_head never answers deferred or tooLarge: those are read_objects' statuses.
        answer = () => join(list.map(item => join([Uint8Array.of(3), item, Uint8Array.of(0), u64(0)])))
        expect(await rejected(() => tauriSyncSessionNative.leafHead(TOKEN, list))).toBe('internal')
    })

    test('a reply cut inside an entry is internal, not a RangeError the pull would treat as a crash', async () => {
        const list = oids(2)
        answer = () => locateReply(list).subarray(0, 60)
        expect(await rejected(() => tauriSyncSessionNative.locate(TOKEN, list))).toBe('internal')
        answer = () => headReply(list).subarray(0, 50)
        expect(await rejected(() => tauriSyncSessionNative.leafHead(TOKEN, list))).toBe('internal')
    })

    test('the located statuses and the staged and head replies decode to the fields the pull reads', async () => {
        const list = oids(3)
        answer = () => join([locateReply([list[0]], 0), locateReply([list[1]], 1), locateReply([list[2]], 2)])
        const got = await tauriSyncSessionNative.locate(TOKEN, list)
        expect(got.map(item => item.status)).toEqual(['ok', 'missing', 'bad-only'])
        expect(got[1]).toEqual({ status: 'missing', oid: list[1] })
        answer = () => join([stagedReply([list[0]], 0), stagedReply([list[1]], 1), stagedReply([list[2]], 2)])
        expect((await tauriSyncSessionNative.stageObjects(TOKEN, SNAP, list)).map(item => item.status)).toEqual(['staged', 'missing', 'damaged'])
    })

    test('a native code passes through as a SyncNativeError and anything else is not swallowed', async () => {
        answer = () => {
            throw 'io'
        }
        expect(await rejected(() => tauriSyncSessionNative.locate(TOKEN, oids(1)))).toBe('io')
        answer = () => {
            throw new Error('boom')
        }
        expect(await rejected(() => tauriSyncSessionNative.locate(TOKEN, oids(1)))).toContain('not a SyncNativeError')
    })
})

describe('S4a-REPLY (wrapper half): stage_read checks its chunk against the object it reads (guard; MA21)', () => {
    test('an ok chunk, a missing and a damaged answer', async () => {
        answer = () => Uint8Array.of(0, 5, 6, 7)
        expect(await tauriSyncSessionNative.stageRead(TOKEN, SNAP, oid(1), 0, 10)).toEqual({ status: 'ok', plain: Uint8Array.of(5, 6, 7) })
        expect(calls[0].name).toBe('sync_folder_stage_read')
        expect(calls[0].body).toEqual(encodeStageRead(SNAP, oid(1), 0))
        answer = () => Uint8Array.of(1)
        expect(await tauriSyncSessionNative.stageRead(TOKEN, SNAP, oid(1), 0, 10)).toEqual({ status: 'missing' })
        answer = () => Uint8Array.of(2)
        expect(await tauriSyncSessionNative.stageRead(TOKEN, SNAP, oid(1), 0, 10)).toEqual({ status: 'damaged' })
    })

    test('an ok chunk that is empty, runs past the object, or whose status is unknown is internal', async () => {
        answer = () => Uint8Array.of(0)
        expect(await rejected(() => tauriSyncSessionNative.stageRead(TOKEN, SNAP, oid(1), 0, 10))).toBe('internal')
        answer = () => Uint8Array.of(0, 1, 2, 3, 4)
        expect(await rejected(() => tauriSyncSessionNative.stageRead(TOKEN, SNAP, oid(1), 0, 3))).toBe('internal')
        answer = () => Uint8Array.of(9, 1)
        expect(await rejected(() => tauriSyncSessionNative.stageRead(TOKEN, SNAP, oid(1), 0, 10))).toBe('internal')
        answer = () => new Uint8Array(0)
        expect(await rejected(() => tauriSyncSessionNative.stageRead(TOKEN, SNAP, oid(1), 0, 10))).toBe('internal')
    })

    test('stageLen asks stage_read for the length chunk and decodes the length, missing and damaged', async () => {
        answer = () => Uint8Array.of(0, 44, 1, 0, 0, 0, 0, 0, 0)
        expect(await tauriSyncSessionNative.stageLen(TOKEN, SNAP, oid(1))).toEqual({ status: 'ok', plainLen: 300 })
        expect(calls[0].name).toBe('sync_folder_stage_read')
        expect(calls[0].body).toEqual(encodeStageRead(SNAP, oid(1), 0xffffffff))
        answer = () => Uint8Array.of(1)
        expect(await tauriSyncSessionNative.stageLen(TOKEN, SNAP, oid(1))).toEqual({ status: 'missing' })
        answer = () => Uint8Array.of(2)
        expect(await tauriSyncSessionNative.stageLen(TOKEN, SNAP, oid(1))).toEqual({ status: 'damaged' })
        answer = () => Uint8Array.of(0, 1)
        expect(await rejected(() => tauriSyncSessionNative.stageLen(TOKEN, SNAP, oid(1)))).toBe('internal')
    })

    test('T3: a missing or damaged status carries nothing after it, and no other status is an answer (guard; mutant MA21-g)', () => {
        const codeOf = (bytes: Uint8Array): string => {
            try {
                decodeStageRead(bytes, 10)
            } catch (error) {
                return error instanceof SyncNativeError ? error.code : `not a SyncNativeError: ${String(error)}`
            }
            return 'resolved'
        }
        expect(codeOf(Uint8Array.of(1, 0xff))).toBe('internal')
        expect(codeOf(Uint8Array.of(2, 0))).toBe('internal')
        expect(codeOf(Uint8Array.of(1))).toBe('resolved')
        expect(codeOf(Uint8Array.of(2))).toBe('resolved')
    })

    test('T4: a located length of 2^53 is internal for the plain length and for the stored length; 2^53-1 reads (guard; mutant MA21-i)', () => {
        const entry = (plainLen: number, len: number): Uint8Array => join([Uint8Array.of(0), oid(1), Uint8Array.of(3), u64(plainLen), u64(len)])
        const codeOf = (bytes: Uint8Array): string => {
            try {
                decodeLocates(bytes, [oid(1)])
            } catch (error) {
                return error instanceof SyncNativeError ? error.code : `not a SyncNativeError: ${String(error)}`
            }
            return 'resolved'
        }
        expect(codeOf(entry(2 ** 53, 1))).toBe('internal')
        expect(codeOf(entry(1, 2 ** 53))).toBe('internal')
        expect(decodeLocates(entry(2 ** 53 - 1, 2 ** 53 - 1), [oid(1)])[0]).toMatchObject({ status: 'ok', plainLen: 2 ** 53 - 1, len: 2 ** 53 - 1 })
    })
})

describe('S4a-REPLY (wrapper half): pull_begin, pull_add_replacing, pull_drop and pull_free', () => {
    const begin: PullBeginBody = { snapId: SNAP, target: { state: 'a', manifestOid: 'b' }, pre: { state: 'c', manifestOid: 'd', baseSeq: 1, sides: {}, omitted: [] } }

    test('pull_begin sends its body with the token and returns the packs count; any other reply is internal', async () => {
        answer = () => ({ packs: 2 })
        expect(await tauriSyncSessionNative.pullBegin(TOKEN, begin)).toEqual({ packs: 2 })
        expect(calls[0]).toMatchObject({ name: 'sync_folder_pull_begin', headers: { 'x-risu-token': String(TOKEN) } })
        expect(JSON.parse(new TextDecoder().decode(calls[0].body as Uint8Array))).toEqual(begin)
        for (const bad of [{ packs: -1 }, { packs: 1.5 }, { packs: '2' }, {}, null]) {
            answer = () => bad
            expect(await rejected(() => tauriSyncSessionNative.pullBegin(TOKEN, begin)), JSON.stringify(bad)).toBe('internal')
        }
    })

    test('pull_add_replacing and pull_drop carry their codes', async () => {
        answer = () => undefined
        await tauriSyncSessionNative.pullAddReplacing(TOKEN, { ref: 'r', kind: 'side', preOid: 'p', targetOid: 't' })
        expect(calls[0]).toMatchObject({ name: 'sync_folder_pull_add_replacing', headers: { 'x-risu-token': String(TOKEN) } })
        await tauriSyncSessionNative.pullDrop(TOKEN)
        expect(calls[1]).toMatchObject({ name: 'sync_folder_pull_drop', body: { token: TOKEN } })
        answer = () => {
            throw 'order'
        }
        expect(await rejected(() => tauriSyncSessionNative.pullDrop(TOKEN))).toBe('order')
        answer = () => {
            throw 'pull-pending'
        }
        expect(await rejected(() => tauriSyncSessionNative.pullBegin(TOKEN, begin))).toBe('pull-pending')
    })

    test('pull_free keeps a safe non-negative integer and turns anything else into null (guard; MA21)', async () => {
        answer = () => ({ appData: 4096, stage: Number.MAX_SAFE_INTEGER })
        expect(await tauriSyncSessionNative.pullFree(TOKEN)).toStrictEqual({ appDir: 4096, stage: Number.MAX_SAFE_INTEGER, folder: null })
        for (const odd of [-1, 1.5, Number.NaN, 2 ** 53, '7', null, undefined, {}]) {
            answer = () => ({ appData: odd, stage: odd })
            expect(await tauriSyncSessionNative.pullFree(TOKEN), String(odd)).toStrictEqual({ appDir: null, stage: null, folder: null })
        }
        answer = () => ({ appData: 0, stage: null })
        expect(await tauriSyncSessionNative.pullFree(TOKEN)).toStrictEqual({ appDir: 0, stage: null, folder: null })
    })
})

describe('S4a-REPLY (wrapper half): pullProbeKeys splits at 65,536 keys and at the body cap (N11; guard; MA21)', () => {
    /** One byte per key: 0 absent, 1 file, 2 folder, 3 cannot-hold, by the last character of the key. */
    const probeAnswer = (call: Call): Uint8Array => {
        const bytes = call.body as Uint8Array
        const out: number[] = []
        for (let at = 0; at < bytes.length;) {
            const len = new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true)
            out.push(bytes[at + 4 + len - 1] === 0x70 ? 2 : bytes[at + 4 + len - 1] === 0x66 ? 1 : bytes[at + 4 + len - 1] === 0x63 ? 3 : 0)
            at += 4 + len
        }
        return Uint8Array.from(out)
    }

    test('answers come back per key in request order: absent, file, folder, cannot-hold', async () => {
        answer = probeAnswer
        expect(await tauriSyncSessionNative.pullProbeKeys(TOKEN, ['assets/n', 'assets/f', 'assets/p', 'assets/c'])).toEqual(['absent', 'file', 'folder', 'cannot-hold'])
        expect(calls[0]).toMatchObject({ name: 'sync_folder_pull_probe_keys', headers: { 'x-risu-token': String(TOKEN) } })
    })

    test('65,537 keys go out as 65,536 and 1', async () => {
        answer = probeAnswer
        const keys = Array.from({ length: PROBE_MAX_KEYS + 1 }, (_, i) => `assets/${i}`)
        const got = await tauriSyncSessionNative.pullProbeKeys(TOKEN, keys)
        expect(got).toHaveLength(PROBE_MAX_KEYS + 1)
        expect(calls).toHaveLength(2)
        const counts = calls.map(call => probeAnswer(call).length)
        expect(counts).toEqual([PROBE_MAX_KEYS, 1])
    })

    test('keys of about 4,000 bytes go out in bodies of at most the body cap, and no key is dropped or sent twice', async () => {
        answer = probeAnswer
        const keys = Array.from({ length: 1100 }, (_, i) => `assets/${String(i).padStart(4, '0')}${'x'.repeat(3990)}`)
        const got = await tauriSyncSessionNative.pullProbeKeys(TOKEN, keys)
        expect(got).toHaveLength(1100)
        expect(calls.length).toBeGreaterThanOrEqual(2)
        for (const call of calls) {
            expect((call.body as Uint8Array).length).toBeLessThanOrEqual(PROBE_BODY_CAP)
        }
        expect(calls.reduce((total, call) => total + probeAnswer(call).length, 0)).toBe(1100)
    })

    test('a key over the key cap is refused before it is sent, as a bad request is', async () => {
        answer = probeAnswer
        expect(await rejected(() => tauriSyncSessionNative.pullProbeKeys(TOKEN, ['assets/' + 'a'.repeat(KEY_CAP)]))).toBe('internal')
        expect(calls).toHaveLength(0)
    })

    test('a reply of another length, or a byte above 3, is internal; a native bad-request is internal; io and session-gone pass through', async () => {
        answer = () => Uint8Array.of(0)
        expect(await rejected(() => tauriSyncSessionNative.pullProbeKeys(TOKEN, ['assets/a', 'assets/b']))).toBe('internal')
        answer = () => Uint8Array.of(0, 0, 0)
        expect(await rejected(() => tauriSyncSessionNative.pullProbeKeys(TOKEN, ['assets/a', 'assets/b']))).toBe('internal')
        answer = () => Uint8Array.of(0, 4)
        expect(await rejected(() => tauriSyncSessionNative.pullProbeKeys(TOKEN, ['assets/a', 'assets/b']))).toBe('internal')
        for (const [thrown, code] of [['bad-request', 'internal'], ['io', 'io'], ['session-gone', 'session-gone']] as const) {
            answer = () => {
                throw thrown
            }
            expect(await rejected(() => tauriSyncSessionNative.pullProbeKeys(TOKEN, ['assets/a'])), thrown).toBe(code)
        }
    })
})

describe('probeKeyViolation: step 1.6a rule 1 (guard; MA82)', () => {
    const joinKey = (last: number): string => 'assets/' + [...Array.from({ length: 16 }, () => 'a'.repeat(240)), 'a'.repeat(last)].join('/')

    test('a key under assets/ that the store creates is admitted on both platforms', () => {
        for (const platform of ['posix', 'windows'] as const) {
            expect(probeKeyViolation('assets/photo.png', platform)).toBeNull()
            expect(probeKeyViolation('assets/sub/dir/name', platform)).toBeNull()
        }
    })

    test('a key outside assets/, or one the create rule refuses, is named', () => {
        for (const platform of ['posix', 'windows'] as const) {
            expect(probeKeyViolation('docs/x.png', platform)).not.toBeNull()
            expect(probeKeyViolation('assets/a:b.png', platform)).not.toBeNull()
            expect(probeKeyViolation('assets/', platform)).not.toBeNull()
        }
    })

    test('the byte bound is exactly KEY_CAP: 4,096 bytes admitted, 4,097 refused', () => {
        expect(new TextEncoder().encode(joinKey(233))).toHaveLength(KEY_CAP)
        expect(new TextEncoder().encode(joinKey(234))).toHaveLength(KEY_CAP + 1)
        expect(probeKeyViolation(joinKey(233), 'posix')).toBeNull()
        expect(probeKeyViolation(joinKey(234), 'posix')).not.toBeNull()
    })

    test('T5: the bound counts UTF-8 bytes, not characters: a multibyte key of 4,096 bytes is admitted and one of 4,097 is refused (guard; mutant MA82-c)', () => {
        const multi = (last: string): string => 'assets/' + [...Array.from({ length: 16 }, () => 'é'.repeat(120)), last].join('/')
        const fits = multi('é'.repeat(116) + 'a')
        const over = multi('é'.repeat(117))
        expect(new TextEncoder().encode(fits)).toHaveLength(KEY_CAP)
        expect(new TextEncoder().encode(over)).toHaveLength(KEY_CAP + 1)
        expect(over.length).toBeLessThan(KEY_CAP)
        for (const platform of ['posix', 'windows'] as const) {
            expect(probeKeyViolation(fits, platform)).toBeNull()
            expect(probeKeyViolation(over, platform)).not.toBeNull()
        }
    })
})

describe('the fake mirrors of N7, N8 and N12 (guard; the native halves are Rust\'s and S4a-VEC binds them)', () => {
    async function opened(): Promise<{ fake: FakeSyncNative, token: number }> {
        const fake = new FakeSyncNative('f'.repeat(26))
        const { token } = await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), 'f'.repeat(26))
        await fake.view(token)
        return { fake, token }
    }

    test('locate answers missing for an absent object, bad-only for an oid in the bad set and good for a damaged one (Rust opens no envelope)', async () => {
        const { fake, token } = await opened()
        for (const n of [1, 2, 3]) {
            fake.plantObject(oid(n), 3, Uint8Array.of(n, n, n))
        }
        fake.bad.add(id32ToText(oid(2)))
        fake.damaged.add(id32ToText(oid(3)))
        const got = await fake.locate(token, [oid(1), oid(2), oid(3), oid(9)])
        expect(got.map(item => item.status)).toEqual(['ok', 'bad-only', 'ok', 'missing'])
        expect(got[0]).toMatchObject({ kind: 3, plainLen: 3, len: 16 + 3 + 16 })
    })

    test('locate answers the envelope length as Rust does: the salt, the plaintext and one tag per chunk, at least one', async () => {
        const { fake, token } = await opened()
        fake.plantObject(oid(1), 3, new Uint8Array(0))
        fake.plantObject(oid(2), 3, new Uint8Array(fake.stageChunk))
        fake.plantObject(oid(3), 3, new Uint8Array(fake.stageChunk + 1))
        const got = await fake.locate(token, [oid(1), oid(2), oid(3)])
        expect(got.map(item => (item.status === 'ok' ? item.len : -1))).toEqual([16 + 16, 16 + fake.stageChunk + 16, 16 + fake.stageChunk + 1 + 32])
    })

    test('leafHead gives the first 16 bytes, missing for an absent object and damaged for a damaged one; each request is counted', async () => {
        const { fake, token } = await opened()
        fake.plantObject(oid(1), 3, Uint8Array.from({ length: 40 }, (_, i) => i))
        fake.plantObject(oid(2), 3, Uint8Array.of(1, 2))
        fake.plantObject(oid(3), 3, Uint8Array.of(1))
        fake.damaged.add(id32ToText(oid(3)))
        const got = await fake.leafHead(token, [oid(1), oid(2), oid(3), oid(9)])
        expect(got.map(item => item.status)).toEqual(['ok', 'ok', 'damaged', 'missing'])
        expect(got[0].status === 'ok' ? got[0].plain : null).toEqual(Uint8Array.from({ length: 16 }, (_, i) => i))
        expect(got[1].status === 'ok' ? got[1].plain : null).toEqual(Uint8Array.of(1, 2))
        expect(fake.oidCounts).toEqual([{ command: 'leafHead', oids: 4 }])
    })

    test('stageObjects fills a stage directory and stageRead reads it chunk by chunk; a removed entry is missing, a marked chunk or one past the end damaged', async () => {
        const { fake, token } = await opened()
        fake.stageChunk = 4
        fake.plantObject(oid(1), 3, Uint8Array.from({ length: 10 }, (_, i) => i))
        fake.plantObject(oid(2), 3, Uint8Array.of(5))
        fake.damaged.add(id32ToText(oid(2)))
        const staged = await fake.stageObjects(token, SNAP, [oid(1), oid(2), oid(9)])
        expect(staged.map(item => item.status)).toEqual(['staged', 'damaged', 'missing'])
        expect([...fake.stageDirs.keys()]).toEqual([SNAP])
        const read = async (chunk: number) => await fake.stageRead(token, SNAP, oid(1), chunk, 10)
        expect(await read(0)).toEqual({ status: 'ok', plain: Uint8Array.of(0, 1, 2, 3) })
        expect(await read(2)).toEqual({ status: 'ok', plain: Uint8Array.of(8, 9) })
        expect(await read(3)).toEqual({ status: 'damaged' })
        fake.stageDamaged.add(`${SNAP}:${id32ToText(oid(1))}:1`)
        expect(await read(1)).toEqual({ status: 'damaged' })
        expect(await fake.stageRead(token, SNAP, oid(5), 0, 10)).toEqual({ status: 'missing' })
        fake.stageDirs.get(SNAP)?.clear()
        expect(await read(0)).toEqual({ status: 'missing' })
    })

    test('failAt makes one command answer a code its seam line lists, and refuses a code no line lists', async () => {
        const { fake, token } = await opened()
        expect(() => fake.failAt('pullDrop', 'needs-choice')).toThrow()
        fake.failAt('stageRead', 'io')
        expect(await rejected(() => fake.stageRead(token, SNAP, oid(1), 0, 1))).toBe('io')
        fake.failAt('pullProbeKeys', 'session-gone')
        expect(await rejected(() => fake.pullProbeKeys(token, ['assets/a']))).toBe('session-gone')
    })

    test('pullProbeKeys answers from the folder model: folder, file, cannot-hold for a key the host cannot name or under a file, else absent', async () => {
        const { fake, token } = await opened()
        fake.folders.write('assets/p/q.png')
        fake.folders.remove('assets/p/q.png')
        fake.folders.write('assets/f.png')
        fake.folders.cannotHold('assets/long.png')
        expect(await fake.pullProbeKeys(token, ['assets/p', 'assets/f.png', 'assets/n.png', 'assets/f.png/x.png', 'assets/long.png'])).toEqual(['folder', 'file', 'absent', 'cannot-hold', 'cannot-hold'])
    })
})

describe('S4b-1 (wrapper half): the commit commands send what Rust takes and pass its codes on (guard; no native behaviour proven)', () => {
    const committing = { baseState: 'st-new', lineage: ['c'.repeat(26)], omittedList: 'om-2' }
    const json = (call: Call): unknown => JSON.parse(new TextDecoder().decode(call.body as Uint8Array))
    const token = { 'x-risu-token': String(TOKEN) }

    test('pull_committing sends exactly baseState, lineage and omittedList as a JSON body with the token', async () => {
        answer = () => undefined
        await tauriSyncSessionNative.pullCommitting(TOKEN, committing)
        await tauriSyncSessionNative.pullCommitting(TOKEN, { ...committing, omittedList: null })
        expect(calls[0]).toMatchObject({ name: 'sync_folder_pull_committing', headers: token })
        expect(json(calls[0])).toEqual(committing)
        expect(json(calls[1])).toEqual({ ...committing, omittedList: null })
        expect(encodePullCommitting({ ...committing, extra: 1 } as typeof committing)).toEqual(encodePullCommitting(committing))
    })

    test('pull_uncommit and choice_drop carry the token alone, like pull_drop', async () => {
        answer = () => undefined
        await tauriSyncSessionNative.pullUncommit(TOKEN)
        await tauriSyncSessionNative.choiceDrop(TOKEN)
        expect(calls.map(call => ({ name: call.name, body: call.body }))).toEqual([
            { name: 'sync_folder_pull_uncommit', body: { token: TOKEN } },
            { name: 'sync_folder_choice_drop', body: { token: TOKEN } },
        ])
    })

    test('pull_landed, held_side and push_begin send a JSON body with the token; a member that is not given is not written', async () => {
        answer = call => (call.name === 'sync_folder_push_begin' ? { carried: 0 } : undefined)
        const over = { kind: 'pull', snapId: SNAP, phase: 'landed' } as const
        const held = { 'side.iris': { target: 'h-1', at: null } }
        await tauriSyncSessionNative.pullLanded(TOKEN)
        await tauriSyncSessionNative.pullLanded(TOKEN, 'm-1')
        await tauriSyncSessionNative.heldSide(TOKEN, 'side.iris', { target: 'h-1', at: 'unreadable' })
        await tauriSyncSessionNative.heldSide(TOKEN, 'side.iris', null)
        await tauriSyncSessionNative.pushBegin(TOKEN, SNAP)
        await tauriSyncSessionNative.pushBegin(TOKEN, SNAP, { kind: 'mine' }, over, held, 'p-1')
        await tauriSyncSessionNative.pushBegin(TOKEN, SNAP, { kind: 'mine' }, 'damaged')
        expect(calls.map(call => call.name)).toEqual([
            'sync_folder_pull_landed', 'sync_folder_pull_landed', 'sync_folder_held_side', 'sync_folder_held_side',
            'sync_folder_push_begin', 'sync_folder_push_begin', 'sync_folder_push_begin',
        ])
        for (const call of calls) {
            expect(call.headers).toEqual(token)
        }
        expect(calls.map(json)).toEqual([
            {}, { mark: 'm-1' }, { id: 'side.iris', entry: { target: 'h-1', at: 'unreadable' } }, { id: 'side.iris', entry: null },
            { snapId: SNAP }, { snapId: SNAP, choice: { kind: 'mine' }, over, held, mark: 'p-1' }, { snapId: SNAP, choice: { kind: 'mine' }, over: 'damaged' },
        ])
    })

    test('pull_begin adds choice, over and held only when given, and pull_committing supersedes only when given', () => {
        const bytes = (body: PullBeginBody): Record<string, unknown> => JSON.parse(new TextDecoder().decode(encodePullBegin(body))) as Record<string, unknown>
        const plain: PullBeginBody = { snapId: SNAP, target: { state: 'st-t', manifestOid: 'm-t' }, pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 1, sides: {}, omitted: [] } }
        expect(Object.keys(bytes(plain))).toEqual(['snapId', 'target', 'pre'])
        const over = { kind: 'push', snapId: SNAP } as const
        const held = { 'side.iris': { target: 'h-1', at: 'o-1' } }
        expect(bytes({ ...plain, choice: { kind: 'take' }, over, held })).toMatchObject({ choice: { kind: 'take' }, over, held })
        expect(JSON.parse(new TextDecoder().decode(encodePullCommitting({ ...committing, supersedes: [SNAP] })))).toEqual({ ...committing, supersedes: [SNAP] })
    })

    test('a view reply carries markerCopies and each firstSeen through', async () => {
        answer = () => ({
            roots: [{ snapId: SNAP, state: 'damaged', row: 'x', size: 3, plain: null, sightings: 2, firstSeen: 7 }],
            damagedIndexes: [{ pack: 'p', row: 'y', sightings: 1, firstSeen: 5 }], newerIndexes: [], shortIndexes: [],
            completePacks: 0, objects: 0, blocked: 0, newer: false, markerCopies: 2,
        })
        const reply = await tauriSyncSessionNative.view(TOKEN)
        expect(reply.markerCopies).toBe(2)
        expect(reply.roots[0].firstSeen).toBe(7)
        expect(reply.damagedIndexes[0].firstSeen).toBe(5)
    })

    test('pull_side_started sends the side id, pull_item_failed the kind and ref, pull_advance the table bytes untouched', async () => {
        answer = () => undefined
        const table = Uint8Array.of(9, 8, 7)
        await tauriSyncSessionNative.pullSideStarted(TOKEN, 'side.iris')
        await tauriSyncSessionNative.pullItemFailed(TOKEN, { kind: 'inlay', ref: 'i1.png' })
        await tauriSyncSessionNative.pullAdvance(TOKEN, table)
        expect(calls.map(call => call.name)).toEqual(['sync_folder_pull_side_started', 'sync_folder_pull_item_failed', 'sync_folder_pull_advance'])
        for (const call of calls) {
            expect(call.headers).toEqual(token)
        }
        expect(json(calls[0])).toEqual({ id: 'side.iris' })
        expect(json(calls[1])).toEqual({ kind: 'inlay', ref: 'i1.png' })
        expect(calls[2].body).toEqual(table)
    })

    test('every wire code Rust lists for these commands passes through as a SyncNativeError of that code', async () => {
        const runs: readonly (readonly [string, () => Promise<unknown>])[] = [
            ['pullCommitting', () => tauriSyncSessionNative.pullCommitting(TOKEN, committing)],
            ['pullUncommit', () => tauriSyncSessionNative.pullUncommit(TOKEN)],
            ['pullLanded', () => tauriSyncSessionNative.pullLanded(TOKEN)],
            ['pullSideStarted', () => tauriSyncSessionNative.pullSideStarted(TOKEN, 'side.iris')],
            ['pullItemFailed', () => tauriSyncSessionNative.pullItemFailed(TOKEN, { kind: 'asset', ref: 'a' })],
            ['pullAdvance', () => tauriSyncSessionNative.pullAdvance(TOKEN, Uint8Array.of(1))],
        ]
        for (const [name, run] of runs) {
            for (const code of ['order', 'internal', 'bad-request', 'io', 'newer', 'base-damaged', 'session-gone', 'busy']) {
                answer = () => {
                    throw code
                }
                expect(await rejected(run), `${name} ${code}`).toBe(code)
            }
        }
    })
})

describe('S4b-1: the fake mirrors of N16-N21 follow Rust\'s rules (guard; each branch is a mutant of the fake, and the shared vectors bind them)', () => {
    const PULL: PullBeginBody = { snapId: SNAP, target: { state: 'st-t', manifestOid: 'm-t' }, pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 1, sides: {}, omitted: [] } }
    const COMMIT = { baseState: 'st-new', lineage: ['c'.repeat(26)], omittedList: 'om-2' }
    const ENTRY = { ref: 'assets/a.png', kind: 'asset', preOid: null, targetOid: 'tgt' } as const
    const hexOf = (bytes: Uint8Array): string => Array.from(sha256(bytes), byte => byte.toString(16).padStart(2, '0')).join('')

    async function pulling(): Promise<{ fake: FakeSyncNative, token: number }> {
        const fake = new FakeSyncNative('f'.repeat(26))
        const { token } = await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), 'f'.repeat(26))
        await fake.view(token)
        fake.setBase('a'.repeat(26), 'st-a', Uint8Array.of(1), 1)
        await fake.pullBegin(token, PULL)
        await fake.pullAddReplacing(token, ENTRY)
        return { fake, token }
    }
    async function landed(): Promise<{ fake: FakeSyncNative, token: number }> {
        const world = await pulling()
        await world.fake.pullCommitting(world.token, COMMIT)
        await world.fake.pullLanded(world.token)
        return world
    }
    const snapshot = (fake: FakeSyncNative): string => JSON.stringify(fake.record)

    test('N16: once, on a pull pending that neither commits nor landed; the three members are written, a null omittedList writes none', async () => {
        const { fake, token } = await pulling()
        await fake.pullCommitting(token, { ...COMMIT, omittedList: null })
        expect(fake.record?.pending).toMatchObject({ committing: true, baseState: 'st-new', lineage: COMMIT.lineage })
        expect(fake.record?.pending?.omittedList).toBeUndefined()
        expect(await rejected(() => fake.pullCommitting(token, COMMIT))).toBe('order')
        await fake.pullUncommit(token)
        await fake.pullCommitting(token, COMMIT)
        expect(fake.record?.pending?.omittedList).toBe('om-2')
        const empty = new FakeSyncNative('f'.repeat(26))
        const open = await empty.sessionOpen(new Uint8Array(32), new Uint8Array(32), 'f'.repeat(26))
        await empty.view(open.token)
        expect(await rejected(() => empty.pullCommitting(open.token, COMMIT))).toBe('order')
        await empty.pushBegin(open.token, 'p'.repeat(26))
        expect(await rejected(() => empty.pullCommitting(open.token, COMMIT))).toBe('order')
        const hand = await pulling()
        hand.fake.record!.pending!.landed = true
        expect(await rejected(() => hand.fake.pullCommitting(hand.token, COMMIT))).toBe('order')
    })

    test('N16: a body Rust refuses is bad-request and writes nothing, before the record is looked at', async () => {
        const { fake, token } = await pulling()
        const before = snapshot(fake)
        for (const bad of [
            { ...COMMIT, baseState: '' }, { ...COMMIT, baseState: 'a b' }, { ...COMMIT, baseState: 'a'.repeat(129) },
            { ...COMMIT, lineage: ['x'] }, { ...COMMIT, lineage: Array.from({ length: 257 }, () => 'c'.repeat(26)) },
            { ...COMMIT, omittedList: '' }, { ...COMMIT, omittedList: 'a b' },
        ]) {
            expect(await rejected(() => fake.pullCommitting(token, bad)), JSON.stringify(bad).slice(0, 50)).toBe('bad-request')
        }
        expect(snapshot(fake)).toBe(before)
        fake.recordDamaged = true
        expect(await rejected(() => fake.pullCommitting(token, { ...COMMIT, baseState: '' }))).toBe('bad-request')
        expect(await rejected(() => fake.pullCommitting(token, COMMIT))).toBe('base-damaged')
    })

    test('N17: undoes a commit that is not landed and clears all three members; anything else is order', async () => {
        const { fake, token } = await pulling()
        expect(await rejected(() => fake.pullUncommit(token))).toBe('order')
        await fake.pullCommitting(token, COMMIT)
        await fake.pullUncommit(token)
        const pending = fake.record?.pending
        expect(pending).toMatchObject({ committing: false, baseState: null })
        expect(pending?.lineage).toBeUndefined()
        expect(pending?.omittedList).toBeUndefined()
        const done = await landed()
        expect(await rejected(() => done.fake.pullUncommit(done.token))).toBe('order')
    })

    test('N18: lands a committing pull, an already landed one answers ok and changes nothing, a pull not committing is order', async () => {
        const { fake, token } = await pulling()
        expect(await rejected(() => fake.pullLanded(token))).toBe('order')
        await fake.pullCommitting(token, COMMIT)
        await fake.pullLanded(token)
        expect(fake.record?.pending?.landed).toBe(true)
        const before = snapshot(fake)
        await fake.pullLanded(token)
        expect(snapshot(fake)).toBe(before)
    })

    test('N19: names the side once landed; not landed is order, an empty or over-long id is bad-request', async () => {
        const { fake, token } = await pulling()
        expect(await rejected(() => fake.pullSideStarted(token, 'side.iris'))).toBe('order')
        const done = await landed()
        for (const bad of ['', 'x'.repeat(1025)]) {
            expect(await rejected(() => done.fake.pullSideStarted(done.token, bad)), bad.length.toString()).toBe('bad-request')
        }
        await done.fake.pullSideStarted(done.token, 'side.iris')
        expect(done.fake.record?.pending?.sideStarted).toBe('side.iris')
        await done.fake.pullSideStarted(done.token, 'side.search')
        expect(done.fake.record?.pending?.sideStarted).toBe('side.search')
    })

    test('N20: counts one failure on the entry of (kind, ref), saturating; no entry is internal and makes none; not landed is order', async () => {
        const { fake, token } = await pulling()
        expect(await rejected(() => fake.pullItemFailed(token, { kind: 'asset', ref: ENTRY.ref }))).toBe('order')
        const done = await landed()
        const before = snapshot(done.fake)
        expect(await rejected(() => done.fake.pullItemFailed(done.token, { kind: 'asset', ref: 'assets/none.png' }))).toBe('internal')
        expect(await rejected(() => done.fake.pullItemFailed(done.token, { kind: 'inlay', ref: ENTRY.ref }))).toBe('internal')
        expect(snapshot(done.fake)).toBe(before)
        await done.fake.pullItemFailed(done.token, { kind: 'asset', ref: ENTRY.ref })
        await done.fake.pullItemFailed(done.token, { kind: 'asset', ref: ENTRY.ref })
        expect(done.fake.record?.pending?.replacing).toEqual([{ ...ENTRY, failed: 2 }])
        await done.fake.pullAddReplacing(done.token, { ...ENTRY, kind: 'inlay' })
        await done.fake.pullItemFailed(done.token, { kind: 'inlay', ref: ENTRY.ref })
        expect(done.fake.record?.pending?.replacing?.map(item => [item.kind, item.failed])).toEqual([['asset', 2], ['inlay', 1]])
        const entry = done.fake.record!.pending!.replacing![0]
        entry.failed = 4294967295
        await done.fake.pullItemFailed(done.token, { kind: 'asset', ref: ENTRY.ref })
        expect(entry.failed).toBe(4294967295)
    })

    test('N20: a retried add of a counted entry is not a conflict and leaves the count', async () => {
        const done = await landed()
        await done.fake.pullItemFailed(done.token, { kind: 'asset', ref: ENTRY.ref })
        await done.fake.pullAddReplacing(done.token, ENTRY)
        expect(done.fake.record?.pending?.replacing?.[0].failed).toBe(1)
        expect(await rejected(() => done.fake.pullAddReplacing(done.token, { ...ENTRY, targetOid: 'other' }))).toBe('internal')
    })

    test('N21: the landed pull becomes the base with the pending\'s state and lineage and the target\'s manifest, a new table generation named by its SHA-256, the old one and the stage gone', async () => {
        const { fake, token } = await landed()
        const table = new TextEncoder().encode('table-v2')
        await fake.pullAdvance(token, table)
        expect(fake.record?.base).toEqual({
            snapId: SNAP, state: 'st-new', manifestOid: 'm-t', lineage: COMMIT.lineage, tableGen: 2, tableCheck: hexOf(table),
        })
        expect(fake.record?.pending).toBeNull()
        expect([...fake.tables.keys()]).toEqual([2])
        expect(fake.tables.get(2)).toEqual(table)
        expect(fake.stageDirs.size).toBe(0)
        const read = await fake.baseRead(token)
        expect(read).toMatchObject({ status: 'ok', summary: { table: 'ok' }, table })
    })

    test('N21: not landed, a verify-failed snapId, an empty table and a landed pull with no baseState or lineage write nothing', async () => {
        const { fake, token } = await pulling()
        fake.stageDirs.set(SNAP, new Map())
        expect(await rejected(() => fake.pullAdvance(token, Uint8Array.of(1)))).toBe('order')
        await fake.pullCommitting(token, COMMIT)
        expect(await rejected(() => fake.pullAdvance(token, Uint8Array.of(1)))).toBe('order')
        await fake.pullLanded(token)
        expect(await rejected(() => fake.pullAdvance(token, new Uint8Array(0)))).toBe('bad-request')
        fake.record!.verifyFailed.push(SNAP)
        expect(await rejected(() => fake.pullAdvance(token, Uint8Array.of(1)))).toBe('order')
        fake.record!.verifyFailed.length = 0
        const pending = fake.record!.pending!
        pending.baseState = null
        expect(await rejected(() => fake.pullAdvance(token, Uint8Array.of(1)))).toBe('internal')
        pending.baseState = 'st-new'
        delete pending.lineage
        expect(await rejected(() => fake.pullAdvance(token, Uint8Array.of(1)))).toBe('internal')
        expect([...fake.tables.keys()]).toEqual([1])
        expect(fake.stageDirs.has(SNAP)).toBe(true)
        expect(fake.record?.base?.tableGen).toBe(1)
    })

    test('every new command stops on a newer or unreadable record and a newer view before anything is written, and needs the session token', async () => {
        const { fake, token } = await landed()
        const runs: readonly (() => Promise<unknown>)[] = [
            () => fake.pullCommitting(token, COMMIT), () => fake.pullUncommit(token), () => fake.pullLanded(token),
            () => fake.pullSideStarted(token, 'side.iris'), () => fake.pullItemFailed(token, { kind: 'asset', ref: ENTRY.ref }), () => fake.pullAdvance(token, Uint8Array.of(1)),
        ]
        const before = snapshot(fake)
        fake.newerIndex = true
        await fake.view(token)
        for (const run of runs) {
            expect(await rejected(run)).toBe('newer')
        }
        fake.newerIndex = false
        await fake.view(token)
        fake.recordDamaged = true
        for (const run of runs) {
            expect(await rejected(run)).toBe('base-damaged')
        }
        fake.recordDamaged = false
        fake.recordNewer = true
        for (const run of runs) {
            expect(await rejected(run)).toBe('newer')
        }
        fake.recordNewer = false
        expect(snapshot(fake)).toBe(before)
        expect(await rejected(() => fake.pullLanded(token + 1))).toBe('session-gone')
        expect(await rejected(() => fake.pullAdvance(token + 1, Uint8Array.of(1)))).toBe('session-gone')
    })

    test('failAt accepts io for each new command and refuses a code its line does not list', async () => {
        const { fake, token } = await pulling()
        for (const name of ['pullCommitting', 'pullUncommit', 'pullLanded', 'pullSideStarted', 'pullItemFailed', 'pullAdvance']) {
            expect(() => fake.failAt(name, 'needs-choice'), name).toThrow()
        }
        fake.failAt('pullCommitting', 'io')
        expect(await rejected(() => fake.pullCommitting(token, COMMIT))).toBe('io')
    })
})

describe('S4b-FLUSHBATCH (wrapper half): pullFlush splits under both request caps and takes only a whole, well-formed reply (N24; MB59d-f)', () => {
    /** One byte per key, by its last character: `a` absent (1), `x` failed (2), anything else flushed (0). */
    const flushAnswer = (call: Call): Uint8Array => {
        const bytes = call.body as Uint8Array
        const out: number[] = []
        for (let at = 0; at < bytes.length;) {
            const len = new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true)
            const last = bytes[at + 4 + len - 1]
            out.push(last === 0x61 ? 1 : last === 0x78 ? 2 : 0)
            at += 4 + len
        }
        return Uint8Array.from(out)
    }
    const entriesIn = (call: Call): number => flushAnswer(call).length

    test('each reply byte is one status: 0 flushed, 1 absent, 2 failed, in request order, to the command and the token', async () => {
        answer = flushAnswer
        expect(await tauriSyncSessionNative.pullFlush(TOKEN, ['assets/f', 'assets/a', 'assets/x', 'derived/chromemory-vectors/'])).toEqual(['flushed', 'absent', 'failed', 'flushed'])
        expect(calls).toHaveLength(1)
        expect(calls[0]).toMatchObject({ name: 'sync_folder_pull_flush', headers: { 'x-risu-token': String(TOKEN) } })
        expect(Array.from(calls[0].body as Uint8Array)).toEqual(Array.from(encodeProbeKeys(['assets/f', 'assets/a', 'assets/x', 'derived/chromemory-vectors/'])))
        expect(await tauriSyncSessionNative.pullFlush(TOKEN, [])).toEqual([])
    })

    test('decodeFlush maps byte 0, 1 and 2 to flushed, absent and failed and nothing else, whatever the length', () => {
        expect(decodeFlush(Uint8Array.of(0, 1, 2), 3)).toEqual(['flushed', 'absent', 'failed'])
        for (const bad of [3, 4, 255]) {
            expect(() => decodeFlush(Uint8Array.of(0, bad), 2), String(bad)).toThrow(SyncNativeError)
        }
    })

    test('70,000 short keys go out as 65,536 and 4,464, every entry answered once', async () => {
        answer = flushAnswer
        const keys = Array.from({ length: 70_000 }, (_, i) => `assets/${i}`)
        const got = await tauriSyncSessionNative.pullFlush(TOKEN, keys)
        expect(got).toHaveLength(70_000)
        expect(calls.map(entriesIn)).toEqual([PROBE_MAX_KEYS, 4464])
    })

    test('a body of about 5 MiB goes out in bodies of at most the body cap, no key dropped or sent twice', async () => {
        answer = flushAnswer
        const keys = Array.from({ length: 1320 }, (_, i) => `assets/${String(i).padStart(4, '0')}${'x'.repeat(3990)}`.replace(/x$/, i % 3 === 0 ? 'a' : 'f'))
        const got = await tauriSyncSessionNative.pullFlush(TOKEN, keys)
        expect(calls.reduce((total, call) => total + (call.body as Uint8Array).length, 0)).toBeGreaterThan(5 * 1024 * 1024)
        expect(calls.length).toBeGreaterThanOrEqual(2)
        for (const call of calls) {
            expect((call.body as Uint8Array).length).toBeLessThanOrEqual(PROBE_BODY_CAP)
        }
        expect(got).toEqual(keys.map((_, i) => (i % 3 === 0 ? 'absent' : 'flushed')))
    })

    test('a batch reply one byte short or one byte long is internal and no entry is reported flushed (the length arm)', async () => {
        for (const change of [-1, 1]) {
            answer = call => {
                const full = flushAnswer(call)
                return change < 0 ? full.subarray(0, full.length - 1) : join([full, Uint8Array.of(0)])
            }
            expect(await rejected(() => tauriSyncSessionNative.pullFlush(TOKEN, ['assets/a', 'assets/b'])), `change ${change}`).toBe('internal')
        }
        // The second batch of a split request is short: nothing of the first batch is returned as an answer.
        let at = 0
        answer = call => {
            const full = flushAnswer(call)
            return at++ === 1 ? full.subarray(0, full.length - 1) : full
        }
        const keys = Array.from({ length: PROBE_MAX_KEYS + 2 }, (_, i) => `assets/${i}`)
        expect(await rejected(() => tauriSyncSessionNative.pullFlush(TOKEN, keys))).toBe('internal')
    })

    test('a status byte above 2 is internal; a native bad-request is internal; io, order and session-gone pass through', async () => {
        answer = () => Uint8Array.of(0, 3)
        expect(await rejected(() => tauriSyncSessionNative.pullFlush(TOKEN, ['assets/a', 'assets/b']))).toBe('internal')
        for (const [thrown, code] of [['bad-request', 'internal'], ['io', 'io'], ['order', 'order'], ['session-gone', 'session-gone']] as const) {
            answer = () => {
                throw thrown
            }
            expect(await rejected(() => tauriSyncSessionNative.pullFlush(TOKEN, ['assets/a'])), thrown).toBe(code)
        }
    })

    test('a key over the key cap is refused before anything is sent, as a bad request is', async () => {
        answer = flushAnswer
        expect(await rejected(() => tauriSyncSessionNative.pullFlush(TOKEN, ['assets/f', 'assets/' + 'a'.repeat(KEY_CAP)]))).toBe('internal')
        expect(calls).toHaveLength(0)
    })
})

describe('S4b-D (fake half): the flush the fake models and the record member it keeps (N24, N5, N21)', () => {
    const PULL: PullBeginBody = {
        snapId: 't'.repeat(26), target: { state: 'st-t', manifestOid: 'm-t' }, pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 1, sides: {}, omitted: [] },
    }
    async function pulling(): Promise<{ fake: FakeSyncNative, token: number }> {
        const fake = new FakeSyncNative('f'.repeat(26))
        const { token } = await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), 'f'.repeat(26))
        await fake.view(token)
        await fake.pullBegin(token, PULL)
        return { fake, token }
    }

    test('without a pull pending pullFlush is order, and a push pending is order too', async () => {
        const fake = new FakeSyncNative('f'.repeat(26))
        const { token } = await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), 'f'.repeat(26))
        await fake.view(token)
        expect(await rejected(() => fake.pullFlush(token, ['assets/a']))).toBe('order')
        await fake.pushBegin(token, 'p'.repeat(26))
        expect(await rejected(() => fake.pullFlush(token, ['assets/a']))).toBe('order')
    })

    test('a key outside the four prefixes, another tree and a backslash are bad-request and nothing is synced', async () => {
        const { fake, token } = await pulling()
        fake.folders.write('assets/a.png')
        for (const bad of ['docs/x.png', 'derived/other/', 'derived/chromemory-vectors', 'assets/a\\b.png', 'assets/../x', `assets/${'a'.repeat(KEY_CAP)}`]) {
            expect(await rejected(() => fake.pullFlush(token, ['assets/a.png', bad])), bad).toBe('bad-request')
        }
        expect(fake.flushLog).toEqual([])
    })

    test('a file is flushed with every directory above it, a missing key is absent and syncs nothing, a folder at the key is failed', async () => {
        const { fake, token } = await pulling()
        fake.folders.write('assets/p/q/a.png')
        fake.folders.write('assets/p/dir/x.png')
        expect(await fake.pullFlush(token, ['assets/p/q/a.png', 'assets/none.png', 'assets/p/dir'])).toEqual(['flushed', 'absent', 'failed'])
        expect(fake.flushLog).toEqual(['f:assets/p/q/a.png', 'd:assets/p/q', 'd:assets/p', 'd:assets', 'd:'])
    })

    test('a failing step fails its entry and every later entry under the same directory, and the first step is the last tried', async () => {
        const { fake, token } = await pulling()
        fake.folders.write('assets/p/a.png')
        fake.folders.write('assets/p/b.png')
        fake.folders.write('inlays/m-1')
        fake.failSyncs.add('d:assets/p')
        expect(await fake.pullFlush(token, ['assets/p/a.png', 'inlays/m-1', 'assets/p/b.png'])).toEqual(['failed', 'flushed', 'failed'])
        expect(fake.flushLog).toEqual(['f:assets/p/a.png', 'd:assets/p', 'f:inlays/m-1', 'd:inlays', 'd:', 'f:assets/p/b.png'])
    })

    test('a file whose own sync fails is failed and syncs no folder; a failing folder sync names the entry failed', async () => {
        const { fake, token } = await pulling()
        fake.folders.write('assets/a.png')
        fake.folders.write('inlays/m-1')
        fake.failSyncs.add('f:assets/a.png')
        expect(await fake.pullFlush(token, ['assets/a.png', 'inlays/m-1'])).toEqual(['failed', 'flushed'])
        expect(fake.flushLog).toEqual(['f:assets/a.png', 'f:inlays/m-1', 'd:inlays', 'd:'])
    })

    test('the vector tree: files, inner folders deepest first, the tree, derived and the root; an absent tree syncs derived then the root', async () => {
        const { fake, token } = await pulling()
        fake.folders.write('derived/chromemory-vectors/a/f1.bin')
        fake.folders.write('derived/chromemory-vectors/top.bin')
        expect(await fake.pullFlush(token, ['derived/chromemory-vectors/'])).toEqual(['flushed'])
        expect(fake.flushLog).toEqual([
            'f:derived/chromemory-vectors/a/f1.bin', 'f:derived/chromemory-vectors/top.bin', 'd:derived/chromemory-vectors/a', 'd:derived/chromemory-vectors', 'd:derived', 'd:',
        ])
        const bare = await pulling()
        bare.fake.folders.write('derived/other.bin')
        expect(await bare.fake.pullFlush(bare.token, ['derived/chromemory-vectors/'])).toEqual(['flushed'])
        expect(bare.fake.flushLog).toEqual(['d:derived', 'd:'])
    })

    test('the power-loss model keeps only what was flushed with every directory above it, and a rewrite or a re-created key takes the flush back', async () => {
        const { fake, token } = await pulling()
        fake.folders.write('assets/a.png')
        fake.folders.write('assets/b.png')
        expect(fake.folders.lost().sort()).toEqual(['assets/a.png', 'assets/b.png'])
        await fake.pullFlush(token, ['assets/a.png'])
        expect(fake.folders.lost()).toEqual(['assets/b.png'])
        fake.folders.write('assets/c.png')
        expect(fake.folders.lost()).toEqual(['assets/b.png', 'assets/c.png'])
        await fake.pullFlush(token, ['assets/c.png'])
        expect(fake.folders.lost()).toEqual(['assets/b.png'])
        fake.folders.write('assets/a.png')
        expect(fake.folders.lost()).toEqual(['assets/a.png', 'assets/b.png'])
        fake.folders.remove('assets/c.png')
        fake.folders.write('assets/c.png')
        expect(fake.folders.lost()).toEqual(['assets/a.png', 'assets/b.png', 'assets/c.png'])
    })

    test('failAt lists io and bad-request for pullFlush and refuses another code', async () => {
        const { fake, token } = await pulling()
        expect(() => fake.failAt('pullFlush', 'needs-choice')).toThrow()
        fake.failAt('pullFlush', 'io')
        expect(await rejected(() => fake.pullFlush(token, ['assets/a']))).toBe('io')
    })

    test('pullDrop sets flushOwed in the record and pullAdvance clears it; the member is absent for a record that never owed', async () => {
        const { fake, token } = await pulling()
        expect(fake.record?.flushOwed).toBeUndefined()
        await fake.pullDrop(token)
        expect(fake.record?.flushOwed).toBe(true)
        await fake.pullBegin(token, PULL)
        expect(fake.record?.flushOwed).toBe(true)
        await fake.pullAddReplacing(token, { ref: 'assets/a.png', kind: 'asset', preOid: null, targetOid: 'tgt' })
        const body = { baseState: 'st-new', lineage: [], omittedList: null }
        await fake.pullCommitting(token, body)
        await fake.pullUncommit(token)
        expect(fake.record?.flushOwed, 'after N17').toBe(true)
        await fake.pullCommitting(token, body)
        await fake.pullLanded(token)
        await fake.pullSideStarted(token, 'side.iris')
        expect(fake.record?.flushOwed, 'after N19').toBe(true)
        await fake.pullItemFailed(token, { kind: 'asset', ref: 'assets/a.png' })
        expect(fake.record?.flushOwed, 'after N20').toBe(true)
        await fake.pullAdvance(token, Uint8Array.of(1))
        expect(fake.record?.flushOwed).toBeUndefined()
    })
})

describe('S5 (fake half): the fake answers as Rust where a later row rests on it (guard; rust.s5 binds the shared refusals)', () => {
    const FOLDER = 'f'.repeat(26)
    const snap = (c: string): string => c.repeat(26)
    const PULL: PullBeginBody = {
        snapId: snap('t'), target: { state: 'st-t', manifestOid: 'm-t' }, pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 1, sides: {}, omitted: [] },
    }
    async function session(fake: FakeSyncNative): Promise<number> {
        const { token } = await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
        return token
    }
    async function viewed(): Promise<{ fake: FakeSyncNative, token: number }> {
        const fake = new FakeSyncNative(FOLDER)
        const token = await session(fake)
        await fake.view(token)
        return { fake, token }
    }

    test('a session without a run view begins no push and no repair: order, and no record is made', async () => {
        const viewless = async (): Promise<{ fake: FakeSyncNative, token: number }> => {
            const fake = new FakeSyncNative('f'.repeat(26))
            const { token } = await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), 'f'.repeat(26))
            return { fake, token }
        }
        const push = await viewless()
        expect(await rejected(() => push.fake.pushBegin(push.token, 'p'.repeat(26)))).toBe('order')
        expect(await rejected(() => push.fake.pushBegin(push.token, 'p'.repeat(26), { kind: 'keep' }))).toBe('order')
        expect(push.fake.record).toBeNull()
        await push.fake.view(push.token)
        await push.fake.pushBegin(push.token, 'p'.repeat(26))
        expect(push.fake.record?.pending).toMatchObject({ kind: 'push', snapId: 'p'.repeat(26) })
        const repair = await viewless()
        expect(await rejected(() => repair.fake.repairBegin(repair.token))).toBe('order')
        expect(repair.fake.record).toBeNull()
        await repair.fake.view(repair.token)
        await repair.fake.repairBegin(repair.token)
    })

    const plain = Uint8Array.of(1, 2, 3)
    const oid = oidOf(new Uint8Array(32), 1, plain)
    /** A push pending `s` with a choice whose pack holds the object. */
    async function packed(): Promise<{ fake: FakeSyncNative, token: number }> {
        const world = await viewed()
        await world.fake.pushBegin(world.token, snap('s'), { kind: 'keep' })
        await world.fake.putObjects(world.token, [{ kind: 1, oid, plain }])
        await world.fake.pushPrepare(world.token, Uint8Array.of(1), 'st')
        await world.fake.view(world.token)
        expect(await world.fake.need(world.token, [{ oid, inR: false }])).toEqual([false])
        return world
    }

    test('a begin over a damaged record names no pack, so no object of one counts as present', async () => {
        const { fake } = await packed()
        fake.restart()
        fake.recordDamaged = true
        const token = await session(fake)
        await fake.view(token)
        await fake.pushBegin(token, snap('n'), { kind: 'keep' }, 'damaged')
        expect(fake.record?.pending?.packs).toEqual([])
        expect(await fake.need(token, [{ oid, inR: false }])).toEqual([true])
    })

    test('an advance that leaves the choice\'s push without packs forgets their objects', async () => {
        const { fake, token } = await packed()
        await fake.pullBegin(token, { ...PULL, choice: { kind: 'keep', snapId: snap('k') }, over: { kind: 'push', snapId: snap('s') } })
        await fake.pullCommitting(token, { baseState: 'st', lineage: [], omittedList: null })
        await fake.pullLanded(token)
        await fake.pullAdvance(token, Uint8Array.of(1))
        expect(fake.record?.pending).toMatchObject({ kind: 'push', snapId: snap('k'), packs: [] })
        expect(await fake.need(token, [{ oid, inR: false }])).toEqual([true])
    })

    test('repairBegin stops at a newer view and at a damaged record, and begins no repair', async () => {
        const { fake, token } = await viewed()
        fake.newerIndex = true
        await fake.view(token)
        expect(await rejected(() => fake.repairBegin(token))).toBe('newer')
        fake.newerIndex = false
        await fake.view(token)
        fake.recordDamaged = true
        expect(await rejected(() => fake.repairBegin(token))).toBe('base-damaged')
        expect(await rejected(() => fake.repairEnd(token, new Uint8Array(0)))).toBe('order')
        expect(fake.record).toBeNull()
    })

    test('an intact root whose body is a later version makes the view newer for a pull as for a push', async () => {
        const { fake, token } = await viewed()
        fake.plantRoot(snap('r'), new TextEncoder().encode('{"rts":2}'))
        expect((await fake.view(token)).newer).toBe(true)
        expect(await rejected(() => fake.pullBegin(token, PULL))).toBe('newer')
        expect(await rejected(() => fake.pushBegin(token, snap('n')))).toBe('newer')
        expect(fake.record).toBeNull()
    })

    test('a begin of a snapId outside the id alphabet is bad-request', async () => {
        const { fake, token } = await viewed()
        expect(await rejected(() => fake.pushBegin(token, snap('x')))).toBe('bad-request')
        expect(await rejected(() => fake.pullBegin(token, { ...PULL, snapId: snap('x') }))).toBe('bad-request')
        expect(fake.record).toBeNull()
    })

    test('an over without a choice is bad-request before the view is looked for', async () => {
        const fake = new FakeSyncNative(FOLDER)
        const token = await session(fake)
        const over = { kind: 'pull', snapId: snap('t'), phase: 'pending' } as const
        expect(await rejected(() => fake.pushBegin(token, snap('n'), undefined, over))).toBe('bad-request')
        expect(await rejected(() => fake.pushBegin(token, snap('n'), { kind: 'keep' }, over))).toBe('order')
    })

    test('the begins judge the roots and indexes of the last view, not the folder as it is now', async () => {
        const { fake, token } = await viewed()
        fake.plantRoot(snap('r'), new TextEncoder().encode('{"rts":2}'))
        fake.newerIndex = true
        await fake.pushBegin(token, snap('n'))
        fake.record = null
        await fake.view(token)
        expect(await rejected(() => fake.pushBegin(token, snap('n')))).toBe('newer')
        expect(await rejected(() => fake.pullBegin(token, PULL))).toBe('newer')
    })

    test('sightings over a damaged record start again in every run', async () => {
        const fake = new FakeSyncNative(FOLDER)
        fake.plantRoot(snap('d'), null, 'damaged')
        fake.recordDamaged = true
        const first = await session(fake)
        expect((await fake.view(first)).roots[0]).toMatchObject({ sightings: 1, firstSeen: 1 })
        expect((await fake.view(first)).roots[0]).toMatchObject({ sightings: 1, firstSeen: 1 })
        await fake.sessionClose(first)
        fake.viewNow = 9
        expect((await fake.view(await session(fake))).roots[0]).toMatchObject({ sightings: 1, firstSeen: 9 })
    })

    // ---- state the fake keeps between commands: each case is one command's effect on a later one

    const rootBody = (snapId: string, lineage: string[] = []): Uint8Array => new TextEncoder().encode(JSON.stringify({
        rts: 1, snapId, folderId: FOLDER, lineage, supersedes: [], manifest: { oid: 'm' },
    }))
    const leaf = (byte: number, kind = 1): { kind: number, oid: Uint8Array, plain: Uint8Array } => {
        const bytes = Uint8Array.of(byte)
        return { kind, oid: oidOf(new Uint8Array(32), kind, bytes), plain: bytes }
    }
    /** A push of `a` that published its root; the run view was taken before the root was there. */
    async function published(): Promise<{ fake: FakeSyncNative, token: number }> {
        const world = await viewed()
        await world.fake.pushBegin(world.token, snap('a'))
        await world.fake.pushPrepare(world.token, Uint8Array.of(1), 'st')
        await world.fake.pushPublishRoot(world.token, rootBody(snap('a')))
        return world
    }
    const advanced = async (): Promise<{ fake: FakeSyncNative, token: number }> => {
        const world = await published()
        await world.fake.pushVerify(world.token, [])
        await world.fake.pushAdvance(world.token)
        return world
    }
    /** An object the run view locates, whatever its planted damage. */
    async function planted(item = leaf(7)): Promise<{ fake: FakeSyncNative, token: number, oid: Uint8Array }> {
        const world = await viewed()
        world.fake.plantObject(item.oid, item.kind, item.plain)
        return { ...world, oid: item.oid }
    }

    test('a verify keeps the view it took: the next begin finds the published root to be the single tip', async () => {
        const { fake, token } = await advanced()
        expect(await rejected(() => fake.pushBegin(token, snap('b')))).toBe('resolved')
        expect(fake.record?.pending?.snapId).toBe(snap('b'))
    })

    test('after a verify a pull without over finds the root of the push pending: order', async () => {
        const { fake, token } = await published()
        await fake.pushVerify(token, [])
        expect(await rejected(() => fake.pullBegin(token, PULL))).toBe('order')
    })

    test('a failing verify keeps its view too: a newer index and a damaged root that arrived before it are seen', async () => {
        const { fake, token } = await published()
        fake.newerIndex = true
        fake.viewNow = 5
        fake.plantRoot(snap('d'), null, 'damaged')
        fake.failVerify.add(snap('a'))
        expect(await rejected(() => fake.pushVerify(token, []))).toBe('verify-failed')
        expect(await rejected(() => fake.pushBegin(token, snap('b')))).toBe('newer')
        fake.viewNow = 9
        expect((await fake.view(token)).roots.find(root => root.state === 'damaged')).toMatchObject({ firstSeen: 5 })
    })

    test('a verify reads the root again: a body that is no root of this snapId fails it', async () => {
        const { fake, token } = await published()
        fake.plantRoot(snap('a'), rootBody(snap('b')))
        expect(await rejected(() => fake.pushVerify(token, []))).toBe('verify-failed')
    })

    test('the advance takes the links of the root the verify read', async () => {
        const { fake, token } = await published()
        fake.plantRoot(snap('a'), rootBody(snap('a'), [snap('c')]))
        await fake.pushVerify(token, [])
        await fake.pushAdvance(token)
        expect(fake.record?.base?.lineage).toEqual([snap('c')])
    })

    test('a verify fails a closure oid whose location is bad', async () => {
        const { fake, token } = await published()
        const item = leaf(7)
        fake.plantObject(item.oid, item.kind, item.plain)
        fake.bad.add(id32ToText(item.oid))
        expect(await rejected(() => fake.pushVerify(token, [item.oid]))).toBe('verify-failed')
    })

    test('a verify opens only the pending packs: a damaged object outside them that no read found passes', async () => {
        const { fake, token } = await published()
        const item = leaf(7)
        fake.plantObject(item.oid, item.kind, item.plain)
        fake.damaged.add(id32ToText(item.oid))
        expect(await rejected(() => fake.pushVerify(token, [item.oid]))).toBe('resolved')
    })

    test('the push machine keeps its snapId when a pull takes the pending: the root still publishes', async () => {
        const { fake, token } = await viewed()
        await fake.pushBegin(token, snap('a'), { kind: 'keep' })
        await fake.pushPrepare(token, Uint8Array.of(1), 'st')
        await fake.pullBegin(token, { ...PULL, choice: { kind: 'keep' }, over: { kind: 'push', snapId: snap('a') } })
        expect(await rejected(() => fake.pushPublishRoot(token, rootBody(snap('a'))))).toBe('resolved')
        expect(fake.roots.has(snap('a'))).toBe(true)
    })

    test('a verify after a pull took the pending checks the pushed root, and the advance is order', async () => {
        const { fake, token } = await published()
        await fake.pullBegin(token, { ...PULL, choice: { kind: 'keep' }, over: { kind: 'push', snapId: snap('a') } })
        expect(await rejected(() => fake.pushVerify(token, []))).toBe('resolved')
        expect(await rejected(() => fake.pushAdvance(token))).toBe('order')
        expect(fake.record?.base).toBeNull()
    })

    test('a dropped pull leaves no pack, so a later push counts none of their objects', async () => {
        const { fake, token } = await packed()
        await fake.pullBegin(token, { ...PULL, choice: { kind: 'keep' }, over: { kind: 'push', snapId: snap('s') } })
        await fake.pullDrop(token)
        await fake.sessionClose(token)
        const next = await session(fake)
        await fake.view(next)
        await fake.pushBegin(next, snap('n'))
        expect(await fake.need(next, [{ oid, inR: false }])).toEqual([true])
    })

    test('the packs a pull pending carries do not count as present', async () => {
        const { fake, token } = await packed()
        await fake.pullBegin(token, { ...PULL, choice: { kind: 'keep' }, over: { kind: 'push', snapId: snap('s') } })
        expect(await fake.need(token, [{ oid, inR: false }])).toEqual([true])
    })

    test('need uploads an oid of a pending pack whose location is bad', async () => {
        const { fake, token } = await packed()
        fake.bad.add(id32ToText(oid))
        expect(await fake.need(token, [{ oid, inR: false }])).toEqual([true])
    })

    test('need opens no envelope: a damaged object in R that no read found counts as present', async () => {
        const { fake, token, oid: held } = await planted()
        fake.damaged.add(id32ToText(held))
        expect(await fake.need(token, [{ oid: held, inR: true }])).toEqual([false])
    })

    test('a session without a run view dedupes, stages and reads nothing: each command is order', async () => {
        const fake = new FakeSyncNative(FOLDER)
        const token = await session(fake)
        for (const run of [
            () => fake.need(token, [{ oid, inR: true }]), () => fake.stageObjects(token, snap('t'), [oid]),
            () => fake.readObjects(token, [oid]), () => fake.locate(token, [oid]), () => fake.leafHead(token, [oid]),
        ]) {
            expect(await rejected(run)).toBe('order')
        }
    })

    test('an object a pack published after the view is missing to the reads until the next view', async () => {
        const { fake, token } = await viewed()
        await fake.pushBegin(token, snap('s'))
        await fake.putObjects(token, [{ kind: 1, oid, plain }])
        await fake.pushPrepare(token, Uint8Array.of(1), 'st')
        expect(await fake.need(token, [{ oid, inR: false }])).toEqual([true])
        expect((await fake.locate(token, [oid]))[0].status).toBe('missing')
        await fake.view(token)
        expect(await fake.need(token, [{ oid, inR: false }])).toEqual([false])
    })

    test('a read that cannot open an object keeps its location bad', async () => {
        for (const read of ['readObjects', 'leafHead', 'stageObjects'] as const) {
            const { fake, token, oid: held } = await planted()
            fake.damaged.add(id32ToText(held))
            await (read === 'stageObjects' ? fake.stageObjects(token, snap('t'), [held]) : fake[read](token, [held]))
            expect((await fake.locate(token, [held]))[0].status, read).toBe('bad-only')
        }
    })

    test('a pack that brings a bad oid again makes it good', async () => {
        const { fake, token } = await planted(leaf(1))
        const item = leaf(1)
        fake.bad.add(id32ToText(item.oid))
        await fake.pushBegin(token, snap('s'))
        await fake.putObjects(token, [item])
        await fake.pushPrepare(token, Uint8Array.of(1), 'st')
        // The native answers from the last view, so the new location counts from the next one on.
        await fake.view(token)
        expect((await fake.locate(token, [item.oid]))[0].status).toBe('ok')
    })

    test('stageObjects makes the stage directory before it looks at an object', async () => {
        const { fake, token } = await viewed()
        await fake.stageObjects(token, snap('t'), [oid])
        expect([...fake.stageDirs.keys()]).toEqual([snap('t')])
    })

    test('a new session holds no streamed object of the last one', async () => {
        const { fake, token } = await viewed()
        await fake.pushBegin(token, snap('s'))
        await fake.objOpen(token, 1, oid, plain.length)
        await fake.sessionClose(token)
        const next = await session(fake)
        expect(await rejected(() => fake.objWrite(next, plain))).toBe('order')
    })

    test('a repair starts over at the first pack class', async () => {
        const { fake, token } = await viewed()
        const tree = leaf(2, 2)
        await fake.pushBegin(token, snap('a'))
        await fake.putObjects(token, [tree])
        await fake.pushPrepare(token, Uint8Array.of(1), 'st')
        await fake.pushPublishRoot(token, rootBody(snap('a')))
        await fake.pushVerify(token, [tree.oid])
        await fake.pushAdvance(token)
        await fake.repairBegin(token)
        expect(await rejected(() => fake.putObjects(token, [leaf(3)]))).toBe('resolved')
    })

    test('a streamed object that is open holds off the other puts, the prepare and the end of a repair', async () => {
        const { fake, token } = await viewed()
        await fake.pushBegin(token, snap('s'))
        await fake.objOpen(token, 1, oid, plain.length)
        expect(await rejected(() => fake.putObjects(token, [leaf(3)]))).toBe('order')
        expect(await rejected(() => fake.putAssets(token, []))).toBe('order')
        expect(await rejected(() => fake.pushPrepare(token, Uint8Array.of(1), 'st'))).toBe('order')
        const repair = await viewed()
        await repair.fake.repairBegin(repair.token)
        await repair.fake.objOpen(repair.token, 1, oid, plain.length)
        expect(await rejected(() => repair.fake.repairEnd(repair.token, new Uint8Array(0)))).toBe('order')
    })

    test('the pack classes go one way: a leaf after a tree object is order', async () => {
        const { fake, token } = await viewed()
        await fake.pushBegin(token, snap('s'))
        await fake.putObjects(token, [leaf(2, 2)])
        expect(await rejected(() => fake.putObjects(token, [leaf(3)]))).toBe('order')
    })

    test('a prepare may be asked again until the root is published', async () => {
        const { fake, token } = await viewed()
        await fake.pushBegin(token, snap('s'))
        await fake.pushPrepare(token, Uint8Array.of(1), 'st')
        expect(await rejected(() => fake.pushPrepare(token, Uint8Array.of(2), null))).toBe('resolved')
        expect(fake.record?.pending?.tableGen).toBe(2)
    })

    test('recover is order while a push is under way', async () => {
        const { fake, token } = await viewed()
        await fake.pushBegin(token, snap('s'))
        expect(await rejected(() => fake.recover(token))).toBe('order')
    })

    test('after a verify of this session recover is order on a pass and verify-failed on a failure', async () => {
        const passed = await published()
        await passed.fake.pushVerify(passed.token, [])
        expect(await rejected(() => passed.fake.recover(passed.token))).toBe('order')
        const failed = await published()
        failed.fake.failVerify.add(snap('a'))
        expect(await rejected(() => failed.fake.pushVerify(failed.token, []))).toBe('verify-failed')
        expect(await failed.fake.recover(failed.token)).toMatchObject({ action: 'verify-failed', snapId: snap('a') })
    })

    test('recover removes the table files the record does not name', async () => {
        const { fake, token } = await advanced()
        fake.tables.set(9, Uint8Array.of(9))
        fake.restart()
        const next = await session(fake)
        await fake.view(next)
        expect(await fake.recover(next)).toMatchObject({ tablesRemoved: 1 })
        expect([...fake.tables.keys()]).toEqual([fake.record?.base?.tableGen])
    })

    test('the packs of a repair are named by no push pending', async () => {
        const { fake, token } = await viewed()
        await fake.pushBegin(token, snap('s'))
        await fake.sessionClose(token)
        const next = await session(fake)
        await fake.view(next)
        await fake.repairBegin(next)
        await fake.putObjects(next, [{ kind: 1, oid, plain }])
        await fake.repairEnd(next, new Uint8Array(0))
        expect(fake.record?.pending?.packs).toEqual([])
        await fake.view(next)
        expect(await fake.need(next, [{ oid, inR: false }])).toEqual([true])
    })

    test('the end of a repair looks at the record only for a table, and a table needs a base', async () => {
        const { fake, token } = await viewed()
        await fake.repairBegin(token)
        expect(await rejected(() => fake.repairEnd(token, Uint8Array.of(1)))).toBe('order')
        fake.record = null
        fake.recordDamaged = true
        expect(await rejected(() => fake.repairEnd(token, new Uint8Array(0)))).toBe('resolved')
        expect(fake.record).toBeNull()
    })

    test('a pack that closes after a pull took the pending fails the push', async () => {
        const { fake, token } = await viewed()
        await fake.pushBegin(token, snap('s'), { kind: 'keep' })
        await fake.putObjects(token, [{ kind: 1, oid, plain }])
        await fake.pullBegin(token, { ...PULL, choice: { kind: 'keep' }, over: { kind: 'push', snapId: snap('s') } })
        expect(await rejected(() => fake.putObjects(token, [leaf(2, 2)]))).toBe('order')
        expect(await rejected(() => fake.putObjects(token, [leaf(2, 2)]))).toBe('order')
    })

    test('a close of a token that is not the open session is session-gone', async () => {
        const { fake, token } = await viewed()
        expect(await rejected(() => fake.sessionClose(token + 1))).toBe('session-gone')
        await fake.sessionClose(token)
        expect(await rejected(() => fake.sessionClose(token))).toBe('session-gone')
    })

    test('a view that notes a damaged file makes the record, so a held side can be set', async () => {
        const fake = new FakeSyncNative(FOLDER)
        fake.plantRoot(snap('d'), null, 'damaged')
        const token = await session(fake)
        await fake.view(token)
        expect(await rejected(() => fake.heldSide(token, 'side.iris', { target: 'h-1', at: null }))).toBe('resolved')
        expect(fake.record?.heldSides).toEqual({ 'side.iris': { target: 'h-1', at: null } })
    })

    test('a sighting is kept by a record write or a close that writes, not by a discard or a newer view', async () => {
        const fake = new FakeSyncNative(FOLDER)
        fake.plantRoot(snap('d'), null, 'damaged')
        const sightings = async (token: number): Promise<number | null> => (await fake.view(token)).roots[0].sightings
        const first = await session(fake)
        expect(await sightings(first)).toBe(1)
        await fake.sessionClose(first, true)
        fake.newerIndex = true
        const newer = await session(fake)
        expect(await sightings(newer), 'after a discard').toBe(1)
        await fake.sessionClose(newer)
        fake.newerIndex = false
        const third = await session(fake)
        expect(await sightings(third), 'after a newer view').toBe(1)
        await fake.heldSide(third, 'side.iris', { target: 'h-1', at: null })
        await fake.sessionClose(third, true)
        expect(await sightings(await session(fake)), 'after a record write').toBe(2)
    })

    // ---- what reaches the folder's and the device's state, and when

    test('a bad oid that a pack brings again reads good from the next view on, not at once', async () => {
        const { fake, token, oid: held } = await planted(leaf(1))
        fake.damaged.add(id32ToText(held))
        await fake.readObjects(token, [held])
        await fake.pushBegin(token, snap('s'))
        await fake.putObjects(token, [leaf(1)])
        await fake.pushPrepare(token, Uint8Array.of(1), 'st')
        expect((await fake.locate(token, [held]))[0].status).toBe('bad-only')
        expect((await fake.readObjects(token, [held]))[0].status).toBe('damaged')
        await fake.view(token)
        expect((await fake.locate(token, [held]))[0].status).toBe('ok')
        expect((await fake.readObjects(token, [held]))[0].status).toBe('ok')
    })

    /** A viewed session over a folder with one damaged root, so the view makes a record. */
    async function overDamagedRoot(): Promise<{ fake: FakeSyncNative, token: number }> {
        const fake = new FakeSyncNative(FOLDER)
        fake.plantRoot(snap('d'), null, 'damaged')
        const token = await session(fake)
        await fake.view(token)
        return { fake, token }
    }

    test('a record that only a view made goes with a discarding close, and stays with a plain one or after a write', async () => {
        const discarded = await overDamagedRoot()
        expect(discarded.fake.record).not.toBeNull()
        await discarded.fake.sessionClose(discarded.token, true)
        expect(discarded.fake.record).toBeNull()
        const kept = await overDamagedRoot()
        await kept.fake.sessionClose(kept.token)
        const later = await session(kept.fake)
        await kept.fake.view(later)
        await kept.fake.sessionClose(later, true)
        expect(kept.fake.record).not.toBeNull()
        const written = await overDamagedRoot()
        await written.fake.pushBegin(written.token, snap('s'), { kind: 'keep' })
        await written.fake.sessionClose(written.token, true)
        expect(written.fake.record?.pending?.snapId).toBe(snap('s'))
    })

    test('removing a held side that is not there writes nothing', async () => {
        const discarded = await overDamagedRoot()
        await discarded.fake.heldSide(discarded.token, 'memory', null)
        await discarded.fake.sessionClose(discarded.token, true)
        expect(discarded.fake.record).toBeNull()
    })

    test('a crash loses a record that only a view made, and keeps one that was written', async () => {
        const lost = await overDamagedRoot()
        lost.fake.restart()
        expect(lost.fake.record).toBeNull()
        const written = await overDamagedRoot()
        await written.fake.pushBegin(written.token, snap('s'), { kind: 'keep' })
        written.fake.restart()
        expect(written.fake.record?.pending?.snapId).toBe(snap('s'))
    })

    test('a verify opens every envelope of the pending packs, also outside the closure', async () => {
        const { fake, token } = await viewed()
        await fake.pushBegin(token, snap('a'))
        await fake.putObjects(token, [{ kind: 1, oid, plain }])
        await fake.pushPrepare(token, Uint8Array.of(1), 'st')
        await fake.pushPublishRoot(token, rootBody(snap('a')))
        fake.damaged.add(id32ToText(oid))
        expect(await rejected(() => fake.pushVerify(token, []))).toBe('verify-failed')
        expect((await fake.locate(token, [oid]))[0].status).toBe('bad-only')
    })

    test('a read that finds damage makes a record', async () => {
        for (const read of ['readObjects', 'leafHead', 'stageObjects'] as const) {
            const { fake, token, oid: held } = await planted()
            expect(fake.record).toBeNull()
            fake.damaged.add(id32ToText(held))
            await (read === 'stageObjects' ? fake.stageObjects(token, snap('t'), [held]) : fake[read](token, [held]))
            expect(fake.record, read).not.toBeNull()
        }
    })

    /**
     * When the damaged root was first seen, as a later run reads it after `command` ran over an unsaved view in a session
     * that closed with discard: 5 when the command wrote the record, 9 when it wrote nothing.
     */
    async function firstSeenAfter(
        before: (fake: FakeSyncNative, token: number) => Promise<void>, command: (fake: FakeSyncNative, token: number) => Promise<void>,
    ): Promise<number | null | undefined> {
        const fake = new FakeSyncNative(FOLDER)
        const first = await session(fake)
        await fake.view(first)
        await before(fake, first)
        await fake.sessionClose(first)
        fake.plantRoot(snap('d'), null, 'damaged')
        fake.viewNow = 5
        const second = await session(fake)
        await fake.view(second)
        await command(fake, second)
        await fake.sessionClose(second, true)
        fake.viewNow = 9
        const third = await session(fake)
        return (await fake.view(third)).roots.find(root => root.snapId === snap('d'))?.firstSeen
    }
    const entry = { kind: 'asset', ref: 'assets/a.png', preOid: null, targetOid: 'o' } as const
    const commit = { baseState: 'st', lineage: [], omittedList: null }

    test('the end of a repair with nothing to write writes no record', async () => {
        expect(await firstSeenAfter(async () => {}, async (fake, token) => {
            await fake.repairBegin(token)
            await fake.repairEnd(token, new Uint8Array(0))
        })).toBe(9)
    })

    test('a repeated pullAddReplacing writes no record', async () => {
        const added = async (fake: FakeSyncNative, token: number): Promise<void> => {
            await fake.pullBegin(token, PULL)
            await fake.pullAddReplacing(token, entry)
        }
        expect(await firstSeenAfter(added, (fake, token) => fake.pullAddReplacing(token, entry))).toBe(9)
        expect(await firstSeenAfter(added, (fake, token) => fake.pullAddReplacing(token, { ...entry, ref: 'assets/b.png' }))).toBe(5)
    })

    test('a second pullLanded writes no record', async () => {
        const committing = async (fake: FakeSyncNative, token: number): Promise<void> => {
            await fake.pullBegin(token, PULL)
            await fake.pullCommitting(token, commit)
        }
        const landed = async (fake: FakeSyncNative, token: number): Promise<void> => {
            await committing(fake, token)
            await fake.pullLanded(token)
        }
        expect(await firstSeenAfter(landed, (fake, token) => fake.pullLanded(token))).toBe(9)
        expect(await firstSeenAfter(committing, (fake, token) => fake.pullLanded(token))).toBe(5)
    })
})
