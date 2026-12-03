// Compatibility guards over the Android asset pipeline's size constants: they pin the relations the restore path relies on
// (batch frames fit the command's body cap, the budget never binds, the held bytes stay bounded). Only the first test is red
// on the old 1 MiB chunk; the others are red on the named mutation of the constant, and say so.
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { ANDROID_ASSET_BATCH_LIMITS, androidAssetPeakBytes } from 'src/ts/drive/backuplocal'
import { WRITE_CHUNK_BYTES } from 'src/ts/storage/tauriByteTransport'
import { B64_BATCH_BODY_MAX_BYTES, writeAssetBatchB64 } from 'src/ts/storage/tauriAssetBatch'
import { ASSET_BATCH_MAX_ENTRIES } from 'src/ts/drive/assetBatchPipeline'

const invokeMock = vi.hoisted(() => vi.fn<(command: string, args?: unknown) => Promise<unknown>>())
vi.mock('@tauri-apps/api/core', () => ({ invoke: (command: string, args?: unknown) => invokeMock(command, args) }))

// The module graph of the restore path runs effects of the page stores at import; the limits need none of them.
vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
    alertStore: writable({ type: 'none', msg: '' }),
    MobileGUI: writable(false),
    botMakerMode: writable(false),
    loadedStore: writable(false),
    LoadingStatusState: { text: '' },
    ReloadGUIPointer: writable(0),
    bodyIntercepterStore: writable(null),
    savingStoppedReason: writable(null),
}) as unknown as typeof import('src/ts/stores.svelte'))

const MIB = 1024 * 1024
const KIB = 1024

describe('the Android asset pipeline limits', () => {
    // Fails with 1 MiB: the chunk is the command's own cap of 8 MiB (`MAX_CHUNK_BYTES`).
    test('the write chunk is the command cap of 8 MiB and the batch body cap is the same', () => {
        expect(WRITE_CHUNK_BYTES).toBe(8 * MIB)
        expect(B64_BATCH_BODY_MAX_BYTES).toBe(8 * MIB)
    })

    // Guard: four flights were the count before the 8 MiB chunk too; red when the count moves.
    test('four batch calls overlap', () => {
        expect(ANDROID_ASSET_BATCH_LIMITS.maxFlights).toBe(4)
    })

    // Red when batchBytes is the whole chunk (no frame reserve), as before the 8 MiB chunk.
    test('a batch carries one chunk less a 256 KiB frame reserve', () => {
        expect(ANDROID_ASSET_BATCH_LIMITS.batchBytes + 256 * KIB).toBe(WRITE_CHUNK_BYTES)
    })

    // Red when the budget is a fixed 8 MiB (the old value): it is then below five 7.75 MiB batches.
    test('the budget holds the calls in flight and the batch being assembled, so it never binds', () => {
        const { budgetBytes, maxFlights, batchBytes } = ANDROID_ASSET_BATCH_LIMITS
        expect(budgetBytes).toBeGreaterThanOrEqual((maxFlights + 1) * batchBytes)
    })

    // Red when the budget (or flights, or slice) grows until the counted copies pass 256 MiB (240 before the encode look-ahead of #1248, which adds one encoding per stream and the encode transient).
    test('everything held at once, with every copy counted, stays within 256 MiB', () => {
        expect(androidAssetPeakBytes(ANDROID_ASSET_BATCH_LIMITS)).toBeLessThanOrEqual(256 * MIB)
    })
})

describe('writeAssetBatchB64 and the 8 MiB body cap of put_assets_batch_b64', () => {
    const KEY_BYTES = 200

    function entriesOf(count: number, dataBytes: number): { key: string, data: Uint8Array }[] {
        return Array.from({ length: count }, (_, index) => ({
            key: `assets/${String(index).padStart(KEY_BYTES - 7, 'k')}`,
            data: new Uint8Array(dataBytes).fill(index % 251),
        }))
    }

    // Fails when the check is removed or measures the data alone: the frames of these entries are above the cap by their
    // 8 bytes and key each, while the data alone is below it.
    test('frames above the body cap are refused before the command is called', async () => {
        invokeMock.mockReset()
        const dataBytes = Math.floor(B64_BATCH_BODY_MAX_BYTES / 4) - 100
        const entries = entriesOf(4, dataBytes)

        await expect(writeAssetBatchB64(entries, B64_BATCH_BODY_MAX_BYTES)).rejects.toBeInstanceOf(RangeError)
        expect(invokeMock).not.toHaveBeenCalled()
    })

    // Fails when batchBytes is set to a whole chunk: the 256 entries' frames then exceed the cap by about 52 KiB.
    test('exactly batchBytes of entries as 256 entries with 200-byte keys is accepted and sent in one call', async () => {
        invokeMock.mockReset()
        invokeMock.mockResolvedValueOnce(Array.from({ length: ASSET_BATCH_MAX_ENTRIES }, () => ({ k: 'ok' })))
        const { batchBytes } = ANDROID_ASSET_BATCH_LIMITS
        expect(ASSET_BATCH_MAX_ENTRIES).toBe(256)
        const each = Math.floor(batchBytes / ASSET_BATCH_MAX_ENTRIES)
        const entries = entriesOf(ASSET_BATCH_MAX_ENTRIES, each)
        entries[0] = { key: entries[0].key, data: new Uint8Array(each + (batchBytes - each * ASSET_BATCH_MAX_ENTRIES)) }
        expect(entries.reduce((sum, entry) => sum + entry.data.length, 0)).toBe(batchBytes)
        expect(new TextEncoder().encode(entries[0].key).length).toBe(KEY_BYTES)

        const results = await writeAssetBatchB64(entries, batchBytes)

        expect(results).toHaveLength(ASSET_BATCH_MAX_ENTRIES)
        expect(invokeMock).toHaveBeenCalledTimes(1)
        expect(invokeMock.mock.calls[0][0]).toBe('put_assets_batch_b64')
        const body = (invokeMock.mock.calls[0][1] as { body: string }).body
        expect(Math.floor(body.length / 4) * 3).toBeLessThanOrEqual(B64_BATCH_BODY_MAX_BYTES)
    })
})