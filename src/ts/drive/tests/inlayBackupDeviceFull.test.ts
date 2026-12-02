/**
 * The `.bin` inlay restore (`InlayRestoreCollector.finish`) when the store refuses an inlay's write: a disk-full failure of
 * the device's own storage is skipped as `deviceFull`, every other refusal stays `notStored`.
 *
 * Labels: reproducer (red before the change: the reason was always `notStored`), guard (passes before and after).
 * The store is an in-memory fake with an injected failure; the native matcher is exercised through a mocked OS family, so
 * this says nothing about a real device's error text.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { injectAppStore } from 'src/ts/storage/store/appStore'
import { InlayRestoreCollector } from 'src/ts/drive/inlayBackupImport'
import { inlayEntryName, inlayIdHash } from 'src/ts/drive/inlayBackupCodec'
import { readAppInlayBody } from 'src/ts/process/files/inlayStore'
import { inlayMetaKey } from 'src/ts/process/files/inlayKeys'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const os = vi.hoisted(() => ({ family: 'android' as string }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => os.family }))

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(), removeItem: vi.fn(), keys: vi.fn(async () => []) }) },
}))

vi.mock(import('src/ts/globalApi.svelte'), () => {
    const stub: Record<string, unknown> = { forageStorage: {} }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/stores.svelte'), () => {
    const stub: Record<string, unknown> = { DBState: { db: {} }, selIdState: { selId: -1 } }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/stores.svelte')
})

let store: MemoryByteStore

beforeEach(() => {
    os.family = 'android'
    store = createMemoryByteStore()
    injectAppStore(store, 'tauri')
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

const ID = 'full-inlay'
const OTHER = 'fine-inlay'
const BODY = new Uint8Array([1, 2, 3, 4, 5, 6])

/** The part-0 data of a one-part inlay, as the exporter lays it: length prefix, JSON header, body. */
async function onePart(id: string): Promise<{ hash: string, name: string, data: Uint8Array }> {
    const hash = await inlayIdHash(id)
    const header = new TextEncoder().encode(JSON.stringify({
        v: 1, id, repr: 'blob', mime: 'image/x', fields: { name: id, ext: 'bin', type: 'image' }, len: BODY.length, parts: 1,
    }))
    const data = new Uint8Array(4 + header.length + BODY.length)
    new DataView(data.buffer).setUint32(0, header.length, true)
    data.set(header, 4)
    data.set(BODY, 4 + header.length)
    return { hash, name: inlayEntryName(hash, 0), data }
}

/** Restores `ids` through one collector and returns the finish result; the write of `ID` fails with `fault`. */
async function restoreWith(fault: unknown, ids: string[] = [ID, OTHER]) {
    const collector = new InlayRestoreCollector(1024)
    for (const id of ids) {
        const part = await onePart(id)
        expect(await collector.add(part.name, part.hash, 0, new Blob([part.data as unknown as Uint8Array<ArrayBuffer>]))).toBe('ok')
    }
    const refusedKey = inlayMetaKey(ID)
    store.failWrite = (key) => key === refusedKey ? fault as Error : null
    return await collector.finish(store)
}

describe('an inlay the store refuses while the .bin is restored', () => {
    test.each([
        ['android', 'No space left on device (os error 28)'],
        ['windows', 'There is not enough space on the disk. (os error 112)'],
        ['linux', 'No space left on device (os error 28)'],
    ])('reproducer: on %s a disk-full failure is skipped as deviceFull and the next inlay is still written', async (family, message) => {
        os.family = family
        const result = await restoreWith(new Error(message))
        expect(result).toEqual({ written: 1, skipped: [{ label: ID, reason: 'deviceFull' }], changed: false })
        expect(await readAppInlayBody(store, OTHER)).not.toBeNull()
        expect(await readAppInlayBody(store, ID)).toBeNull()
    })

    test('reproducer: a disk-full failure that wraps its cause one level down is deviceFull too', async () => {
        const result = await restoreWith(new Error('write failed', { cause: new Error('No space left on device (os error 28)') }))
        expect(result.skipped).toEqual([{ label: ID, reason: 'deviceFull' }])
    })

    test.each([
        ['android', 'Input/output error (os error 5)'],
        ['linux', 'Too many open files (os error 39)'],
        ['android', 'Too many open files (os error 39)'],
        ['windows', 'No space left on device (os error 28)'],
        ['freebsd', 'No space left on device (os error 28)'],
        ['android', 'refused'],
    ])('guard: on %s "%s" stays notStored', async (family, message) => {
        os.family = family
        const result = await restoreWith(new Error(message))
        expect(result).toEqual({ written: 1, skipped: [{ label: ID, reason: 'notStored' }], changed: false })
    })

    test('guard: a browser quota error stays notStored', async () => {
        const result = await restoreWith(new DOMException('full', 'QuotaExceededError'))
        expect(result.skipped).toEqual([{ label: ID, reason: 'notStored' }])
    })

    test('guard: an inlay that is stored is not skipped at all', async () => {
        const collector = new InlayRestoreCollector(1024)
        const part = await onePart(OTHER)
        await collector.add(part.name, part.hash, 0, new Blob([part.data as unknown as Uint8Array<ArrayBuffer>]))
        expect(await collector.finish(store)).toEqual({ written: 1, skipped: [], changed: false })
    })
})
