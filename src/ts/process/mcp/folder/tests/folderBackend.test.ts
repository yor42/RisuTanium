// @vitest-environment happy-dom
/**
 * The page side of the folder commands over the same `window.__TAURI_INTERNALS__.invoke` wire the other Tauri
 * suites use. The wire fake does not model `folder_*`, so each test wraps its injected invoke: `folder_*` goes to a
 * local fake that answers with the native shapes (a raw reply as an ArrayBuffer, an error as a rejected code
 * string), everything else to the original. It proves argument names and reply decoding, not the native side.
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { installTauriWire, type TauriWire } from '../../../../storage/tests/tauriWireFake'
import { createFolderBackend, type FolderBackend } from '../folderBackend'

type Invoke = (cmd: string, args?: unknown, options?: unknown) => Promise<unknown>
type Internals = { invoke: Invoke }

let wire: TauriWire
let recorded: { cmd: string, args: unknown }[]
let reply: (cmd: string) => unknown
let backend: FolderBackend

beforeEach(() => {
    wire = installTauriWire({ os: 'windows' })
    recorded = []
    reply = () => ({})
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__
    const original = internals.invoke
    internals.invoke = async (cmd, args, options) => {
        if (!cmd.startsWith('folder_')) {
            return await original(cmd, args, options)
        }
        recorded.push({ cmd, args })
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
        ['hash', () => backend.hash('/r', 'a.txt'), 'folder_hash', { root: '/r', rel: 'a.txt' }, { hash: 'x', size: 1 }],
    ] as const)('%s sends exactly its command and argument object', async (_name, run, cmd, args, answer) => {
        reply = () => answer
        const result = await run()
        expect(result.ok).toBe(true)
        expect(recorded).toEqual([{ cmd, args }])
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
        reply = () => ({ hash: 'abc', size: 7 })
        expect(await backend.hash('/r', 'a')).toEqual({ ok: true, hash: 'abc', size: 7 })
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
