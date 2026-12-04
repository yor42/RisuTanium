/**
 * `fillFromNative` of the Android chunk writer (`src/ts/storage/tauriByteTransport.ts`) against the
 * `native_asset_fill` stand-in in `tauriChunkFake.ts`. The Rust command (source checks, hash, copy) is tested in
 * `src-tauri/src/native_asset.rs`; a pass here is not evidence about it or about the native bridge.
 */
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const chunk = (await import('src/ts/storage/tests/tauriChunkFake')).createChunkedInvoke(fs)
    const state: { os: string, override: ((command: string, args?: unknown) => Promise<unknown>) | undefined } = {
        os: 'android',
        override: undefined,
    }
    return { fs, chunk, state }
})

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => h.state.os }))
vi.mock('@tauri-apps/api/core', () => ({
    invoke: (command: string, args?: unknown) => (h.state.override ? h.state.override(command, args) : h.chunk.invoke(command, args)),
}))

import { createChunkedWriter } from 'src/ts/storage/tauriByteTransport'
import type { NativeFillRequest } from 'src/ts/storage/store/contract'

const KEY = 'assets/incoming-0123'
const URI = 'content://example.invalid/doc/1'
const FINAL = 'assets/final.png'

function patterned(length: number): Uint8Array {
    return Uint8Array.from({ length }, (_, i) => (i * 7 + 3) % 251)
}

function digestOf(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

function requestFor(bytes: Uint8Array, uri = URI): NativeFillRequest {
    return { uri, size: bytes.length, windows: [{ offset: 0, data: Buffer.from(bytes.subarray(0, 8)).toString('base64') }] }
}

function leftoverTemps(): string[] {
    return Array.from(h.fs.files.keys()).filter((key) => /risu-write-[0-9a-f]{16}\.tmp$/.test(key))
}

function fakeCalls(): string[] {
    return h.chunk.calls.map((call) => call.command)
}

beforeEach(() => {
    h.fs.reset()
    h.chunk.reset()
    h.state.os = 'android'
    h.state.override = undefined
})

describe('fillFromNative', () => {
    test('WF1 guard: chunk 0 is empty and not last, the fill follows under the same key and id, and finish sends an empty last chunk at the reported length', async () => {
        const bytes = patterned(300_000)
        h.chunk.nativeSources.set(URI, bytes)
        const writer = createChunkedWriter(KEY, { durable: false })

        const result = await writer.fillFromNative!(requestFor(bytes))

        expect(result).toEqual({ kind: 'ok', length: bytes.length, digest: digestOf(bytes), timings: { open: 1, read: 2, hash: 3, write: 4, total: 10 } })
        expect(fakeCalls()).toEqual(['write_chunk', 'native_asset_fill'])
        const [first, fill] = h.chunk.calls
        expect(first.args).toMatchObject({ key: KEY, offset: 0, data: '', last: false })
        expect(fill.args).toMatchObject({ key: KEY, id: first.args.id, uri: URI, size: bytes.length })

        await writer.finish(FINAL)

        const last = h.chunk.callsOf('write_chunk').at(-1)
        expect(last?.args).toMatchObject({ offset: bytes.length, data: '', last: true, finalKey: FINAL })
        expect(h.chunk.callsOf('write_chunk')).toHaveLength(2)
        expect(Array.from(h.fs.files.get(FINAL) ?? [])).toEqual(Array.from(bytes))
        expect(leftoverTemps()).toEqual([])
        expect(h.chunk.chunkSizes.every((size) => size === 0)).toBe(true)
    })

    test.each([
        ['mismatch', { status: 'mismatch' }],
        ['openFailed', { status: 'openFailed' }],
        ['storageFull', { status: 'storageFull', detail: 'no space' }],
        ['sourceRead', { status: 'sourceRead' }],
        ['refused', { status: 'refused', detail: 'busy' }],
    ] as const)('WF2 guard: a %s answer aborts the temp, is returned, and fails the writer', async (status, fault) => {
        const bytes = patterned(1000)
        h.chunk.nativeSources.set(URI, bytes)
        h.chunk.failNativeFills(() => fault)
        const writer = createChunkedWriter(KEY, { durable: false })

        const result = await writer.fillFromNative!(requestFor(bytes))

        expect(result).toMatchObject({ kind: 'failed', status })
        expect(h.chunk.callsOf('abort_chunked')).toHaveLength(1)
        expect(h.chunk.callsOf('abort_chunked')[0].args).toEqual({ key: KEY, id: h.chunk.calls[0].args.id })
        expect(leftoverTemps()).toEqual([])
        await expect(writer.write(new Uint8Array(3))).rejects.toThrow()
        await expect(writer.finish(FINAL)).rejects.toThrow()
        expect(h.fs.files.has(FINAL)).toBe(false)
    })

    test('WF2 guard: a rejected call is returned as invoke, a malformed answer as malformed, and each aborts the temp', async () => {
        for (const [answer, status] of [
            [() => Promise.reject('the bridge went away'), 'invoke'],
            [() => Promise.resolve(undefined), 'malformed'],
            [() => Promise.resolve({ status: 'ok', length: 3, digest: 'zz', timings: {} }), 'malformed'],
            [() => Promise.resolve({ status: 'ok', length: -1, digest: 'a'.repeat(64), timings: { open: 0, read: 0, hash: 0, write: 0, total: 0 } }), 'malformed'],
        ] as const) {
            h.fs.reset()
            h.chunk.reset()
            h.state.override = (command, args) => (command === 'native_asset_fill' ? answer() : h.chunk.invoke(command, args))
            const writer = createChunkedWriter(KEY, { durable: false })

            const result = await writer.fillFromNative!(requestFor(patterned(10)))

            expect(result).toMatchObject({ kind: 'failed', status })
            expect(h.chunk.callsOf('abort_chunked')).toHaveLength(1)
            expect(leftoverTemps()).toEqual([])
            await expect(writer.finish(FINAL)).rejects.toThrow()
        }
    })

    test('WF3 guard: a reported length that differs from the appended bytes makes finish reject and leaves no temp', async () => {
        const bytes = patterned(5000)
        h.chunk.nativeSources.set(URI, bytes)
        h.chunk.failNativeFills(() => ({ lengthDelta: 1 }))
        const writer = createChunkedWriter(KEY, { durable: false })

        const result = await writer.fillFromNative!(requestFor(bytes))

        expect(result).toMatchObject({ kind: 'ok', length: bytes.length + 1 })
        await expect(writer.finish(FINAL)).rejects.toThrow()
        expect(h.fs.files.has(FINAL)).toBe(false)
        expect(leftoverTemps()).toEqual([])
    })

    test('WF4 guard: after a write, or on the desktop kind, it throws before any command is sent', async () => {
        const bytes = patterned(100)
        h.chunk.nativeSources.set(URI, bytes)
        const written = createChunkedWriter(KEY, { durable: false })
        await written.write(new Uint8Array(10))
        h.chunk.calls.length = 0

        await expect(written.fillFromNative!(requestFor(bytes))).rejects.toThrow()

        expect(h.chunk.calls).toEqual([])

        h.state.os = 'windows'
        const desktop = createChunkedWriter('assets/other', { durable: false })
        await expect(desktop.fillFromNative!(requestFor(bytes))).rejects.toThrow()
        expect(h.chunk.calls).toEqual([])

        h.state.os = 'android'
        const filled = createChunkedWriter(KEY, { durable: false })
        await filled.fillFromNative!(requestFor(bytes))
        await expect(filled.write(new Uint8Array(1))).rejects.toThrow()
    })

    test('F4 guard: a second fill on a writer whose first fill is running is refused with no command and no abort, and the first fill completes', async () => {
        const bytes = patterned(4000)
        h.chunk.nativeSources.set(URI, bytes)
        let release: () => void = () => { }
        h.chunk.holdNativeFills(new Promise<void>((resolve) => { release = resolve }))
        const writer = createChunkedWriter(KEY, { durable: false })

        const first = writer.fillFromNative!(requestFor(bytes))
        await vi.waitFor(() => expect(fakeCalls()).toEqual(['write_chunk', 'native_asset_fill']))
        const callsBefore = h.chunk.calls.length

        await expect(writer.fillFromNative!(requestFor(bytes))).rejects.toThrow()

        expect(h.chunk.calls).toHaveLength(callsBefore)
        expect(h.chunk.callsOf('abort_chunked')).toEqual([])
        expect(leftoverTemps()).toHaveLength(1)

        release()
        expect(await first).toMatchObject({ kind: 'ok', length: bytes.length })
        await writer.finish(FINAL)
        expect(Array.from(h.fs.files.get(FINAL) ?? [])).toEqual(Array.from(bytes))
        expect(h.chunk.callsOf('abort_chunked')).toEqual([])
    })

    test('F4 guard: a second fill after the first started (finished ok, or failed) is refused with no command', async () => {
        const bytes = patterned(100)
        h.chunk.nativeSources.set(URI, bytes)
        const writer = createChunkedWriter(KEY, { durable: false })
        await writer.fillFromNative!(requestFor(bytes))
        const callsBefore = h.chunk.calls.length

        await expect(writer.fillFromNative!(requestFor(bytes))).rejects.toThrow()

        expect(h.chunk.calls).toHaveLength(callsBefore)
        expect(h.chunk.callsOf('abort_chunked')).toEqual([])
    })

    test('F4 guard: a second fill called in the same turn, while chunk 0 is in flight, is refused and the first fill completes with exactly one chunk 0', async () => {
        const bytes = patterned(4000)
        h.chunk.nativeSources.set(URI, bytes)
        const writer = createChunkedWriter(KEY, { durable: false })

        const first = writer.fillFromNative!(requestFor(bytes))
        const second = writer.fillFromNative!(requestFor(bytes))

        await expect(second).rejects.toThrow()
        expect(await first).toMatchObject({ kind: 'ok', length: bytes.length })
        expect(h.chunk.callsOf('abort_chunked')).toEqual([])
        expect(h.chunk.callsOf('write_chunk')).toHaveLength(1)
        expect(h.chunk.callsOf('write_chunk')[0].args).toMatchObject({ offset: 0, data: '', last: false })
        await writer.finish(FINAL)
        expect(Array.from(h.fs.files.get(FINAL) ?? [])).toEqual(Array.from(bytes))
    })

    test('guard: a failure of chunk 0 throws that error, sends no fill and no abort', async () => {
        h.chunk.failWrites(() => 'failed to create the temp: Permission denied (os error 13)')
        const writer = createChunkedWriter(KEY, { durable: false })

        await expect(writer.fillFromNative!(requestFor(patterned(10)))).rejects.toThrow()

        expect(fakeCalls()).toEqual(['write_chunk'])
    })
})
