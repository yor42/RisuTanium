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

import { id32ToText } from '../objectIds'
import { FakeSyncNative } from './syncNativeFake'
import {
    decodeLocates, decodeStageRead, encodeProbeKeys, encodePullBegin, encodePullReplacing, encodeSnapOids, encodeStageRead, KEY_CAP, PROBE_BODY_CAP, PROBE_MAX_KEYS, probeKeyViolation,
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
        expect(await tauriSyncSessionNative.pullFree(TOKEN)).toEqual({ appDir: 4096, stage: Number.MAX_SAFE_INTEGER })
        for (const odd of [-1, 1.5, Number.NaN, 2 ** 53, '7', null, undefined, {}]) {
            answer = () => ({ appData: odd, stage: odd })
            expect(await tauriSyncSessionNative.pullFree(TOKEN), String(odd)).toEqual({ appDir: null, stage: null })
        }
        answer = () => ({ appData: 0, stage: null })
        expect(await tauriSyncSessionNative.pullFree(TOKEN)).toEqual({ appDir: 0, stage: null })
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
        return { fake, token: (await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), 'f'.repeat(26))).token }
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
