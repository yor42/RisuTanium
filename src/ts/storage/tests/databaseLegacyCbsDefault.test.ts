/**
 * `useLegacyCBS` is an upstream key read with a default: a database that predates it (an upstream `.bin`, an older
 * fork save) reads as off, so RapidCBS renders; a stored value is kept. The real `prepareDatabase` runs; only the
 * modules whose import graph would start effects are replaced by plain stand-ins.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { prepareDatabase, type StoredDatabase } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

describe('useLegacyCBS default', () => {
    // Regression reproducer: the pre-fix base leaves the key undefined.
    test('reproducer: a database without the key reads false', () => {
        const data = {} as StoredDatabase
        prepareDatabase(data)
        expect(data.useLegacyCBS).toBe(false)
    })

    test('a stored true is kept', () => {
        const data = { useLegacyCBS: true } as StoredDatabase
        prepareDatabase(data)
        expect(data.useLegacyCBS).toBe(true)
    })
})
