// @vitest-environment happy-dom
/**
 * The page side of the folder commands over the same `window.__TAURI_INTERNALS__.invoke` wire the other Tauri
 * suites use. The wire fake does not model `folder_*`, so each test wraps its injected invoke: `folder_*` goes to a
 * local fake that answers with the native shapes (a raw reply as an ArrayBuffer, an error as a rejected code
 * string), everything else to the original. It proves argument names and reply decoding, not the native side.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { installTauriWire, type TauriWire } from '../../../../storage/tests/tauriWireFake'
import { createFolderBackend, FOLDER_CODES, NATIVE_FOLDER_CODES, NODE_FOLDER_CODES, FOLDER_WRITE_ARGS_HEADER, mintWriteTemp, mintWriteToken, type FolderAddress, type FolderBackend } from '../folderBackend'
import { FOLDER_RIGHTS } from '../folderRights'

type Invoke = (cmd: string, args?: unknown, options?: unknown) => Promise<unknown>
type Internals = { invoke: Invoke }

let wire: TauriWire
let recorded: { cmd: string, args: unknown }[]
let options: unknown[]
let reply: (cmd: string) => unknown
let backend: FolderBackend

beforeEach(() => {
    wire = installTauriWire({ os: 'windows' })
    recorded = []
    options = []
    reply = () => ({})
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__
    const original = internals.invoke
    internals.invoke = async (cmd, args, invokeOptions) => {
        if (!cmd.startsWith('folder_')) {
            return await original(cmd, args, invokeOptions)
        }
        recorded.push({ cmd, args })
        options.push(invokeOptions)
        const answer = reply(cmd)
        if (answer instanceof RejectWith) {
            throw answer.value
        }
        return answer
    }
    backend = createFolderBackend()
})

afterEach(() => {
    wire.uninstall()
})

class RejectWith {
    constructor(readonly value: unknown) {}
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function fromHex(hex: string): Uint8Array {
    const out = new Uint8Array(hex.length / 2)
    for (let i = 0; i < out.length; i++) {
        out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    }
    return out
}

function frameOf(headerText: string, section: Uint8Array = new Uint8Array(0), declared?: number): Uint8Array {
    const header = new TextEncoder().encode(headerText)
    const out = new Uint8Array(4 + header.length + section.length)
    new DataView(out.buffer).setUint32(0, declared ?? header.length, true)
    out.set(header, 4)
    out.set(section, 4 + header.length)
    return out
}

const SHA_HELLO = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
const entry = (rel: string, offset: number, len: number, sha = SHA_HELLO) => ({ rel, size: len, sha256: sha, offset, len })
const header = (files: unknown[], truncated = false) => JSON.stringify({ v: 1, files, truncated })
const HELLO = new TextEncoder().encode('hello')

describe('argument names', () => {
    test.each([
        ['pick', () => backend.pick(), 'folder_pick', {}, { canon: '/p', label: 'p', kept: true }],
        ['retain', () => backend.retain(['/a']), 'folder_retain', { keep: ['/a'] }, { roots: 1, kept: true }],
        ['forget', () => backend.forget('/a'), 'folder_forget', { canon: '/a' }, { roots: 0, kept: true }],
        ['forgetAll', () => backend.forgetAll(), 'folder_forget_all', {}, {}],
        ['checkRoot', () => backend.checkRoot('/r'), 'folder_check_root', { root: '/r' }, { ok: true }],
        ['list', () => backend.list('/r', 'd', 50), 'folder_list', { root: '/r', dir: 'd', cap: 50 }, { entries: [], truncated: false }],
        [
            'walk', () => backend.walk('/r', 'd', { maxFiles: 1, maxBytes: 2, ms: 3 }), 'folder_walk',
            { root: '/r', prefix: 'd', caps: { maxFiles: 1, maxBytes: 2, ms: 3 } }, { files: [], truncated: false },
        ],
        ['hash', () => backend.hash('/r', 'a.txt'), 'folder_hash', { root: '/r', rel: 'a.txt' }, { hash: 'x', size: 1, mode: null }],
    ] as const)('%s sends exactly its command and argument object', async (_name, run, cmd, args, answer) => {
        reply = () => answer
        const result = await run()
        expect(result.ok).toBe(true)
        expect(recorded).toEqual([{ cmd, args }])
    })

    test('T-S2h pick sends replacing only when it is given, so the desktop wire is unchanged', async () => {
        const canon = `saf:${'0a'.repeat(16)}`
        reply = () => ({ canon, label: 'p', kept: true })
        await backend.pick(canon)
        await backend.pick()
        expect(recorded).toEqual([
            { cmd: 'folder_pick', args: { replacing: canon } },
            { cmd: 'folder_pick', args: {} },
        ])
        expect(Object.keys(recorded[1].args as object)).toEqual([])
    })

    test('readMany sends root, rels and options', async () => {
        reply = () => toBuffer(frameOf(header([entry('a.txt', 0, 5)]), HELLO))
        await backend.readMany('/r', ['a.txt'], { perFile: 10, total: 20 })
        expect(recorded).toEqual([{ cmd: 'folder_read_many', args: { root: '/r', rels: ['a.txt'], options: { perFile: 10, total: 20 } } }])
    })

    test('a call that is not a folder command still reaches the original wire', async () => {
        const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__
        await expect(internals.invoke('plugin:path|join', { paths: ['a', 'b'] })).resolves.toBe('a\\b')
        expect(recorded).toEqual([])
    })
})

describe('reply mapping', () => {
    test('pick maps a pick and a cancel', async () => {
        reply = () => ({ canon: 'C:\\p', label: 'p', kept: false })
        expect(await backend.pick()).toEqual({ ok: true, cancelled: false, canon: 'C:\\p', label: 'p', kept: false })
        reply = () => ({ cancelled: true })
        expect(await backend.pick()).toEqual({ ok: true, cancelled: true })
    })

    test('retain, forget, hash and list carry their fields', async () => {
        reply = () => ({ roots: 2, kept: false })
        expect(await backend.retain([])).toEqual({ ok: true, roots: 2, kept: false })
        expect(await backend.forget('x')).toEqual({ ok: true, roots: 2, kept: false })
        reply = () => ({ hash: 'abc', size: 7, mode: 0o644 })
        expect(await backend.hash('/r', 'a')).toEqual({ ok: true, hash: 'abc', size: 7, mode: 0o644 })
        reply = () => ({ hash: 'abc', size: 7, mode: null })
        expect(await backend.hash('/r', 'a')).toEqual({ ok: true, hash: 'abc', size: 7, mode: null })
        reply = () => ({ entries: [{ name: 'a', kind: 'file', size: 3, large: true }, { name: 'd', kind: 'dir', size: 0, link: true }], truncated: true })
        expect(await backend.list('/r', '', 10)).toEqual({
            ok: true,
            entries: [{ name: 'a', kind: 'file', size: 3, large: true }, { name: 'd', kind: 'dir', size: 0, link: true }],
            truncated: true,
        })
    })

    test('checkRoot answers ok only for an explicit ok reply (F-BE)', async () => {
        for (const malformed of [null, {}, { ok: false }, { ok: 'true' }, [], 'ok']) {
            reply = () => malformed
            expect(await backend.checkRoot('/r'), JSON.stringify(malformed)).toEqual({ ok: false, code: 'io' })
        }
        reply = () => ({ ok: true })
        expect(await backend.checkRoot('/r')).toEqual({ ok: true })
    })
    test('a malformed hash reply is io (WB3)', async () => {
        for (const malformed of [{ hash: 'a', size: 1 }, { hash: 'a', size: 1, mode: '644' }, { hash: 'a', size: 1, mode: -1 }, { hash: 1, size: 1, mode: null }, { hash: 'a', size: 1.5, mode: null }]) {
            reply = () => malformed
            expect(await backend.hash('/r', 'a'), JSON.stringify(malformed)).toEqual({ ok: false, code: 'io' })
        }
    })

    test('a malformed reply is io', async () => {
        reply = () => ({ roots: 'x' })
        expect(await backend.retain([])).toEqual({ ok: false, code: 'io' })
        reply = () => 5
        expect(await backend.list('/r', '', 1)).toEqual({ ok: false, code: 'io' })
    })

    test('a known code string maps to that code on every command', async () => {
        reply = () => new RejectWith('not-consented')
        expect(await backend.checkRoot('/r')).toEqual({ ok: false, code: 'not-consented' })
        expect(await backend.walk('/r', '', { maxFiles: 1, maxBytes: 1, ms: 1 })).toEqual({ ok: false, code: 'not-consented' })
        expect(await backend.readMany('/r', ['a'], { perFile: 1, total: 1 })).toEqual({ ok: false, code: 'not-consented' })
        reply = () => new RejectWith('folder-unsupported')
        expect(await backend.pick()).toEqual({ ok: false, code: 'folder-unsupported' })
    })

    test('an unknown rejection (string, object, Error) maps to io', async () => {
        for (const value of ['nonsense', { code: 'floor' }, new Error('floor'), undefined, 7]) {
            reply = () => new RejectWith(value)
            expect(await backend.hash('/r', 'a')).toEqual({ ok: false, code: 'io' })
        }
    })
})

describe('read_many frame', () => {
    test('golden frame', () => {
        // Twin of the Rust test `folder_golden_frame_encoder_bytes` in folder_fs/tests.rs: the same bytes.
        const golden = fromHex([
            'b90000007b2276223a312c2266696c6573223a5b7b2272656c223a22612e747874222c2273697a65223a352c22736861323536223a22',
            '32636632346462613566623061333065323665383362326163356239653239653162313631653563316661373432356537333034',
            '333336323933386239383234222c226f6666736574223a302c226c656e223a357d2c7b2272656c223a222e656e76222c22636f6465',
            '223a22666c6f6f72227d5d2c227472756e6361746564223a66616c73657d68656c6c6f',
        ].join(''))
        reply = () => toBuffer(golden)
        return backend.readMany('/proj', ['a.txt', '.env'], { perFile: 10, total: 10 }).then((result) => {
            expect(result.ok).toBe(true)
            if (!result.ok) {
                return
            }
            expect(result.truncated).toBe(false)
            expect(result.files).toHaveLength(2)
            const first = result.files[0]
            expect(first.ok).toBe(true)
            if (first.ok) {
                expect(first.rel).toBe('a.txt')
                expect(new TextDecoder().decode(first.bytes)).toBe('hello')
                expect(first.sha256).toBe(SHA_HELLO)
                expect(first.size).toBe(5)
            }
            expect(result.files[1]).toEqual({ rel: '.env', ok: false, code: 'floor' })
        })
    })

    test('a Uint8Array reply decodes like an ArrayBuffer, also at a nonzero offset', async () => {
        const frame = frameOf(header([entry('a.txt', 0, 5)]), HELLO)
        const padded = new Uint8Array(frame.length + 3)
        padded.set(frame, 3)
        reply = () => padded.subarray(3)
        const result = await backend.readMany('/r', ['a.txt'], { perFile: 10, total: 10 })
        expect(result.ok && result.files[0].ok && new TextDecoder().decode(result.files[0].bytes)).toBe('hello')
    })

    test('entries read back at their offsets and the truncated flag is carried', async () => {
        const section = new TextEncoder().encode('helloworld!')
        reply = () => toBuffer(frameOf(header([entry('a', 0, 5), { rel: 'b', code: 'too-large' }, entry('c', 5, 6)], true), section))
        const result = await backend.readMany('/r', ['a', 'b', 'c'], { perFile: 10, total: 10 })
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.truncated).toBe(true)
            expect(result.files.map((f) => f.ok === true ? new TextDecoder().decode(f.bytes) : f.ok === false ? f.code : '')).toEqual(['hello', 'too-large', 'world!'])
        }
    })

    test('an unknown per-entry code is that entry io', async () => {
        reply = () => toBuffer(frameOf(header([{ rel: 'a', code: 'weird' }])))
        const result = await backend.readMany('/r', ['a'], { perFile: 1, total: 1 })
        expect(result).toEqual({ ok: true, truncated: false, files: [{ rel: 'a', ok: false, code: 'io' }] })
    })

    test('a rel that differs from the requested one at that index is that entry changed', async () => {
        reply = () => toBuffer(frameOf(header([entry('a.txt', 0, 5), entry('other.txt', 0, 5)]), HELLO))
        const result = await backend.readMany('/r', ['a.txt', 'b.txt'], { perFile: 10, total: 10 })
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.files[0].ok).toBe(true)
            expect(result.files[1]).toEqual({ rel: 'b.txt', ok: false, code: 'changed' })
        }
    })

    test('a rel mismatch on a failed entry is also changed', async () => {
        reply = () => toBuffer(frameOf(header([{ rel: 'x', code: 'floor' }])))
        const result = await backend.readMany('/r', ['a'], { perFile: 10, total: 10 })
        expect(result).toEqual({ ok: true, truncated: false, files: [{ rel: 'a', ok: false, code: 'changed' }] })
    })

    const okEntry = entry('a', 0, 5)
    test.each([
        ['a reply that is not bytes', () => ({ files: [] })],
        ['fewer than four bytes', () => toBuffer(new Uint8Array(3))],
        ['a header length past the buffer', () => toBuffer(frameOf(header([okEntry]), HELLO, 9999))],
        ['a header that is not JSON', () => toBuffer(frameOf('not json', HELLO))],
        ['a header that is not UTF-8', () => {
            const bad = frameOf('xx')
            bad[4] = 0xff
            return toBuffer(bad)
        }],
        ['a header that is not an object', () => toBuffer(frameOf('[1]', HELLO))],
        ['a version other than 1', () => toBuffer(frameOf(JSON.stringify({ v: 2, files: [okEntry], truncated: false }), HELLO))],
        ['a missing truncated flag', () => toBuffer(frameOf(JSON.stringify({ v: 1, files: [okEntry] }), HELLO))],
        ['fewer entries than requested', () => toBuffer(frameOf(header([]), HELLO))],
        ['more entries than requested', () => toBuffer(frameOf(header([okEntry, entry('b', 0, 5)]), HELLO))],
        ['an entry that runs past the byte section', () => toBuffer(frameOf(header([entry('a', 1, 5)]), HELLO))],
        ['a negative offset', () => toBuffer(frameOf(header([entry('a', -1, 5)]), HELLO))],
        ['a sha256 that is not 64 lower-case hex', () => toBuffer(frameOf(header([entry('a', 0, 5, 'ABC')]), HELLO))],
        ['an upper-case sha256', () => toBuffer(frameOf(header([entry('a', 0, 5, SHA_HELLO.toUpperCase())]), HELLO))],
        ['a size that differs from len', () => toBuffer(frameOf(header([{ ...okEntry, size: 4 }]), HELLO))],
        ['a len that is not a count', () => toBuffer(frameOf(header([{ ...okEntry, len: 'x' }]), HELLO))],
        ['an entry without rel', () => toBuffer(frameOf(header([{ size: 5, sha256: SHA_HELLO, offset: 0, len: 5 }]), HELLO))],
    ] as const)('%s fails the whole call with io', async (_name, make) => {
        reply = make
        expect(await backend.readMany('/r', ['a'], { perFile: 10, total: 10 })).toEqual({ ok: false, code: 'io' })
    })
})

describe('write-side commands', () => {
    const TOKEN = /^[0-9a-f]{16}$/
    const TMP = /^\.rt-[0-9a-f]{16}\.tmp$/
    const HASH = 'a'.repeat(64)
    const headerOf = (opts: unknown): unknown => {
        // The header must survive a structured-clone-like JSON round trip: it is a plain object.
        const carried = JSON.parse(JSON.stringify(opts)) as { headers: Record<string, string> }
        return JSON.parse(decodeURIComponent(carried.headers[FOLDER_WRITE_ARGS_HEADER]))
    }

    test('WB1 write sends the raw bytes and the exact header JSON with size and tmp', async () => {
        reply = () => ({ flushed: true })
        const bytes = new Uint8Array([104, 105, 0, 255])
        expect(await backend.write('/r', 'd/é.txt', bytes, HASH, '.rt-0123456789abcdef.tmp')).toEqual({ ok: true, flushed: true })
        expect(recorded).toHaveLength(1)
        expect(recorded[0].cmd).toBe('folder_write')
        expect(recorded[0].args).toBe(bytes)
        expect(Object.keys((options[0] as { headers: object }).headers)).toEqual(['x-risu-folder-args'])
        expect(headerOf(options[0])).toEqual({ root: '/r', rel: 'd/é.txt', expectPreHash: HASH, tmp: '.rt-0123456789abcdef.tmp', size: 4 })
        await backend.write('/r', 'n.txt', new Uint8Array(0), 'absent', '.rt-0123456789abcdef.tmp', 0o600)
        expect(headerOf(options[1])).toEqual({ root: '/r', rel: 'n.txt', expectPreHash: 'absent', tmp: '.rt-0123456789abcdef.tmp', size: 0, mode: 0o600 })
    })

    /** The suite's own recorder over an Android wire instead of the Windows one. */
    function useAndroidWire(): void {
        wire.uninstall()
        wire = installTauriWire({ os: 'android' })
        const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__
        const original = internals.invoke
        internals.invoke = async (cmd, args, invokeOptions) => {
            if (!cmd.startsWith('folder_')) {
                return await original(cmd, args, invokeOptions)
            }
            recorded.push({ cmd, args })
            options.push(invokeOptions)
            return reply(cmd)
        }
    }

    /** A seeded byte stream, so the body is not a pattern the encoder could pass by accident. */
    function seededBytes(length: number): Uint8Array {
        const out = new Uint8Array(length)
        let state = 0x2545f491
        for (let i = 0; i < length; i++) {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0
            out[i] = state >>> 24
        }
        return out
    }

    test('P14 an Android write sends { bodyBase64 } (standard, padded) and no Uint8Array argument', async () => {
        useAndroidWire()
        reply = () => ({ flushed: true })
        for (const length of [0, 1, 2, 3, 1024 * 1024 + 1]) {
            recorded.length = 0
            options.length = 0
            const bytes = seededBytes(length)
            expect(await backend.write('saf:r', 'a.txt', bytes, 'absent', '.rt-0123456789abcdef.tmp')).toEqual({ ok: true, flushed: true })
            expect(recorded).toHaveLength(1)
            expect(recorded[0].args instanceof Uint8Array).toBe(false)
            const args = recorded[0].args as { bodyBase64: string }
            expect(Object.keys(args as object)).toEqual(['bodyBase64'])
            expect(typeof args.bodyBase64).toBe('string')
            expect(args.bodyBase64 === Buffer.from(bytes).toString('base64')).toBe(true)
            expect(Buffer.from(args.bodyBase64, 'base64').equals(Buffer.from(bytes))).toBe(true)
            expect(headerOf(options[0])).toEqual({ root: 'saf:r', rel: 'a.txt', expectPreHash: 'absent', tmp: '.rt-0123456789abcdef.tmp', size: length })
        }
    })

    test('P14 a 5 MiB Android write body is sent the same way', async () => {
        useAndroidWire()
        reply = () => ({ flushed: true })
        const bytes = seededBytes(5 * 1024 * 1024)
        await backend.write('saf:r', 'big.bin', bytes, HASH, '.rt-0123456789abcdef.tmp')
        expect(recorded[0].args instanceof Uint8Array).toBe(false)
        const args = recorded[0].args as { bodyBase64: string }
        expect(Object.keys(args)).toEqual(['bodyBase64'])
        expect(args.bodyBase64 === Buffer.from(bytes).toString('base64')).toBe(true)
        expect(headerOf(options[0])).toMatchObject({ size: 5 * 1024 * 1024 })
    })

    test('P2 parseFlushed reads verified: absent is true, false is kept, any other type is unknown', async () => {
        reply = () => ({ flushed: true })
        expect(await backend.write('/r', 'a', new Uint8Array(1), 'absent', '.rt-0123456789abcdef.tmp')).toEqual({ ok: true, flushed: true })
        reply = () => ({ flushed: true, verified: false })
        expect(await backend.write('/r', 'a', new Uint8Array(1), 'absent', '.rt-0123456789abcdef.tmp')).toEqual({ ok: true, flushed: true, verified: false })
        reply = () => ({ flushed: true, verified: 'x' })
        expect(await backend.write('/r', 'a', new Uint8Array(1), 'absent', '.rt-0123456789abcdef.tmp')).toEqual({ ok: false, unknown: true })
        reply = () => ({ flushed: false })
        expect(await backend.move('/r', 'a', 'b', HASH, '0123456789abcdef')).toEqual({ ok: true, flushed: false })
    })

    test('P13 writesOutstanding is true only for a numeric count above zero, and fails safe', async () => {
        reply = () => ({ outstanding: 0 })
        expect(await backend.writesOutstanding()).toBe(false)
        reply = () => ({ outstanding: 2 })
        expect(await backend.writesOutstanding()).toBe(true)
        reply = () => ({})
        expect(await backend.writesOutstanding()).toBe(true)
        reply = () => ({ outstanding: '0' })
        expect(await backend.writesOutstanding()).toBe(true)
        reply = () => new RejectWith('io')
        expect(await backend.writesOutstanding()).toBe(true)
        expect(recorded.every((call) => call.cmd === 'folder_writes_outstanding')).toBe(true)
    })

    test('WB1 move, delete and removeTemp send their token and decode their replies', async () => {
        reply = () => ({ flushed: false })
        expect(await backend.move('/r', 'a', 'b', HASH, '0123456789abcdef')).toEqual({ ok: true, flushed: false })
        expect(await backend.delete('/r', 'a', HASH, 'fedcba9876543210')).toEqual({ ok: true, flushed: false })
        reply = () => ({ removed: true, flushed: true })
        expect(await backend.removeTemp('/r', 'd', '.rt-0123456789abcdef.tmp', '1111111111111111')).toEqual({ ok: true, removed: true, flushed: true })
        expect(recorded).toEqual([
            { cmd: 'folder_move', args: { root: '/r', from: 'a', to: 'b', expectPreHash: HASH, token: '0123456789abcdef' } },
            { cmd: 'folder_delete', args: { root: '/r', rel: 'a', expectPreHash: HASH, token: 'fedcba9876543210' } },
            { cmd: 'folder_remove_temp', args: { root: '/r', dir: 'd', tmp: '.rt-0123456789abcdef.tmp', token: '1111111111111111' } },
        ])
    })

    test('WB1 a code rejection is that definite code on every write method', async () => {
        reply = () => new RejectWith('changed')
        const bytes = new Uint8Array(1)
        expect(await backend.write('/r', 'a', bytes, 'absent', '.rt-0123456789abcdef.tmp')).toEqual({ ok: false, code: 'changed' })
        expect(await backend.move('/r', 'a', 'b', HASH, '0123456789abcdef')).toEqual({ ok: false, code: 'changed' })
        expect(await backend.delete('/r', 'a', HASH, '0123456789abcdef')).toEqual({ ok: false, code: 'changed' })
        expect(await backend.removeTemp('/r', '', '.rt-0123456789abcdef.tmp', '0123456789abcdef')).toEqual({ ok: false, code: 'changed' })
    })

    test('WB1 minted tokens and temp names match the native grammar and differ per call', () => {
        const tokens = new Set(Array.from({ length: 50 }, () => mintWriteToken()))
        expect(tokens.size).toBe(50)
        for (const token of tokens) {
            expect(token).toMatch(TOKEN)
        }
        const first = mintWriteTemp()
        expect(first).toMatch(TMP)
        expect(mintWriteTemp()).not.toBe(first)
    })

    test('WB2 a rejection that is not a native code is unknown, and the code io stays io', async () => {
        const bytes = new Uint8Array(1)
        const runs: (() => Promise<unknown>)[] = [
            () => backend.write('/r', 'a', bytes, 'absent', '.rt-0123456789abcdef.tmp'),
            () => backend.move('/r', 'a', 'b', HASH, '0123456789abcdef'),
            () => backend.delete('/r', 'a', HASH, '0123456789abcdef'),
            () => backend.removeTemp('/r', '', '.rt-0123456789abcdef.tmp', '0123456789abcdef'),
        ]
        for (const run of runs) {
            for (const value of ['outcome-unknown', new Error('x'), 7, undefined, { code: 'floor' }, 'nonsense']) {
                reply = () => new RejectWith(value)
                expect(await run(), String(value)).toEqual({ ok: false, unknown: true })
            }
            reply = () => new RejectWith('io')
            expect(await run()).toEqual({ ok: false, code: 'io' })
        }
    })

    test('WB3 a write success reply without its boolean fields is unknown', async () => {
        const bytes = new Uint8Array(1)
        for (const malformed of [null, {}, { flushed: 'true' }, { flushed: 1 }, [], 'ok', { removed: true }]) {
            reply = () => malformed
            const expected = { ok: false, unknown: true }
            expect(await backend.write('/r', 'a', bytes, 'absent', '.rt-0123456789abcdef.tmp'), JSON.stringify(malformed)).toEqual(expected)
            expect(await backend.move('/r', 'a', 'b', HASH, '0123456789abcdef')).toEqual(expected)
            expect(await backend.delete('/r', 'a', HASH, '0123456789abcdef')).toEqual(expected)
        }
        for (const malformed of [null, {}, { removed: true }, { flushed: true }, { removed: 1, flushed: true }, { removed: true, flushed: 'x' }]) {
            reply = () => malformed
            expect(await backend.removeTemp('/r', '', '.rt-0123456789abcdef.tmp', '0123456789abcdef'), JSON.stringify(malformed)).toEqual({ ok: false, unknown: true })
        }
    })
})

describe('unaddressable names', () => {
    const NFD = 'e\u0301.txt'
    const NFC = '\u00e9.txt'

    test('list flags a name that is not NFC and leaves an NFC name unflagged', async () => {
        reply = () => ({ entries: [{ name: NFD, kind: 'file', size: 1 }, { name: NFC, kind: 'file', size: 1 }], truncated: false })
        const result = await backend.list('/r', '', 10)
        expect(result.ok && result.entries).toEqual([
            { name: NFD, kind: 'file', size: 1, unaddressable: true },
            { name: NFC, kind: 'file', size: 1 },
        ])
    })

    test('list keeps a flag the native side set', async () => {
        reply = () => ({ entries: [{ name: 'a', kind: 'file', size: 1, unaddressable: true }], truncated: false })
        const result = await backend.list('/r', '', 10)
        expect(result.ok && result.entries[0].unaddressable).toBe(true)
    })

    test('walk checks each segment of rel', async () => {
        reply = () => ({
            files: [
                { rel: `dir/${NFD}`, size: 1 },
                { rel: `e\u0301dir/a.txt`, size: 1 },
                { rel: `dir/${NFC}`, size: 1 },
                { rel: 'plain/a.txt', size: 1 },
            ],
            truncated: false,
        })
        const result = await backend.walk('/r', '', { maxFiles: 10, maxBytes: 10, ms: 10 })
        expect(result.ok && result.files.map((f) => !!f.unaddressable)).toEqual([true, true, false, false])
    })
})

describe('the native code twin', () => {
    test('folder_codes_match_the_native_set', () => {
        // The native side is read as text: the page cannot call it from a unit test, and CI runs vitest and cargo apart.
        const source = readFileSync(resolve(process.cwd(), 'src-tauri', 'src', 'folder_fs', 'mod.rs'), 'utf8')
        const arms = [...source.matchAll(/Code::\w+ => "([a-z-]+)",/g)].map((match) => match[1])
        expect(arms.length).toBeGreaterThan(0)
        expect([...NATIVE_FOLDER_CODES]).toEqual(arms)
    })

    test('the Node codes follow the native ones and are not among them', () => {
        expect([...NODE_FOLDER_CODES]).toEqual(['workspace-full'])
        expect([...FOLDER_CODES]).toEqual([...NATIVE_FOLDER_CODES, ...NODE_FOLDER_CODES])
        expect(NATIVE_FOLDER_CODES as readonly string[]).not.toContain('workspace-full')
    })

    test('R1 folder_rights_match_the_native_names', () => {
        const source = readFileSync(resolve(process.cwd(), 'src-tauri', 'src', 'folder_fs', 'grants.rs'), 'utf8')
        const arms = [...source.matchAll(/Right::\w+ => "([a-z]+)",/g)].map((match) => match[1])
        expect(arms.length).toBeGreaterThan(0)
        expect([...FOLDER_RIGHTS]).toEqual(arms)
    })

    test('a rejection naming a granted-folder code is that code, not io', async () => {
        for (const code of ['bad-handle', 'grant-expired', 'no-right', 'once-used', 'claim-gone', 'overlap', 'run-limit']) {
            reply = () => new RejectWith(code)
            expect(await backend.checkRoot('/r')).toEqual({ ok: false, code })
        }
    })
})

describe('folder addresses', () => {
    const HASH = 'a'.repeat(64)
    const TMP = '.rt-0123456789abcdef.tmp'
    const TOKEN = '0123456789abcdef'
    const HANDLE = 'b'.repeat(32)
    const carriedHeader = (opts: unknown): Record<string, unknown> => {
        const carried = JSON.parse(JSON.stringify(opts)) as { headers: Record<string, string> }
        return JSON.parse(decodeURIComponent(carried.headers[FOLDER_WRITE_ARGS_HEADER])) as Record<string, unknown>
    }
    const calls = (at: string | FolderAddress): [string, () => Promise<unknown>][] => [
        ['folder_check_root', () => backend.checkRoot(at)],
        ['folder_list', () => backend.list(at, 'd', 5)],
        ['folder_walk', () => backend.walk(at, '', { maxFiles: 1, maxBytes: 1, ms: 1 })],
        ['folder_read_many', () => backend.readMany(at, ['a'], { perFile: 1, total: 1 })],
        ['folder_hash', () => backend.hash(at, 'a')],
        ['folder_write', () => backend.write(at, 'a', new Uint8Array(1), 'absent', TMP)],
        ['folder_move', () => backend.move(at, 'a', 'b', HASH, TOKEN)],
        ['folder_delete', () => backend.delete(at, 'a', HASH, TOKEN)],
        ['folder_remove_temp', () => backend.removeTemp(at, '', TMP, TOKEN)],
    ]

    test('B1 handle_address_sends_handle_only', async () => {
        for (const [cmd, run] of calls({ handle: HANDLE })) {
            recorded.length = 0
            options.length = 0
            reply = () => ({})
            await run()
            expect(recorded, cmd).toHaveLength(1)
            expect(recorded[0].cmd).toBe(cmd)
            const args = cmd === 'folder_write' ? carriedHeader(options[0]) : recorded[0].args as Record<string, unknown>
            expect(args.handle, cmd).toBe(HANDLE)
            expect('root' in args, cmd).toBe(false)
        }
    })

    test('B2 handle_address_rides_in_the_write_header', async () => {
        reply = () => ({ flushed: true })
        await backend.write({ handle: HANDLE }, 'd/a.txt', new Uint8Array(4), HASH, TMP)
        expect(carriedHeader(options[0])).toEqual({ handle: HANDLE, rel: 'd/a.txt', expectPreHash: HASH, tmp: TMP, size: 4 })
        expect(Object.keys(carriedHeader(options[0]))[0]).toBe('handle')
    })

    test('E6 write_sends_auto_true_in_the_header_only_when_asked', async () => {
        reply = () => ({ flushed: true })
        await backend.write({ handle: HANDLE }, 'd/a.txt', new Uint8Array(4), 'absent', TMP, undefined, true)
        expect(carriedHeader(options[0])).toEqual({ handle: HANDLE, rel: 'd/a.txt', expectPreHash: 'absent', tmp: TMP, size: 4, auto: true })
        await backend.write({ handle: HANDLE }, 'd/a.txt', new Uint8Array(4), 'absent', TMP)
        expect('auto' in (carriedHeader(options[1]) as Record<string, unknown>)).toBe(false)
    })

    test('B3 root_object_and_string_send_the_same_args', async () => {
        for (const [cmd, run] of calls('/r')) {
            reply = () => ({})
            recorded.length = 0
            options.length = 0
            await run()
            const asString = cmd === 'folder_write' ? options[0] : recorded[0].args
            const asObject = calls({ root: '/r' }).find(([name]) => name === cmd)
            recorded.length = 0
            options.length = 0
            await asObject?.[1]()
            const second = cmd === 'folder_write' ? options[0] : recorded[0].args
            expect(second, cmd).toEqual(asString)
            const args = cmd === 'folder_write' ? carriedHeader(second) : second as Record<string, unknown>
            expect(args.root, cmd).toBe('/r')
            expect('handle' in args, cmd).toBe(false)
        }
    })

    test('B4 an_address_with_both_or_neither_key_is_invalid_without_a_call', async () => {
        const bad = [{ root: '/r', handle: HANDLE }, {}, { root: 1 }, { handle: 1 }, { root: '/r', handle: 1 }, null, 7] as unknown as FolderAddress[]
        for (const at of bad) {
            for (const [cmd, run] of calls(at)) {
                recorded.length = 0
                reply = () => ({})
                expect(await run(), cmd + JSON.stringify(at)).toEqual({ ok: false, code: 'invalid' })
                expect(recorded, cmd + JSON.stringify(at)).toEqual([])
            }
        }
    })
})
