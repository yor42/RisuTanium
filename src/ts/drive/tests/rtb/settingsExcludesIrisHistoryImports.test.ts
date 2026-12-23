/**
 * A settings-only `.rtb` never carries the record of removed Iris history imports: it belongs with the conversations it marks,
 * and a settings restore leaves the conversations alone. The exclusion list names the key (the reproducer; it fails without
 * the exclusion), the allowlist does not (a guard that passes before and after), and the records built over a database that
 * holds the map carry neither the key nor its marker text (a guard). The plugin API's key allowlist is the real
 * `allowedDbKeys` of `plugins.svelte`, loaded in a fresh module graph with its imports mocked.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { EXCLUDED_FIELDS, SETTINGS_FIELDS } from 'src/ts/drive/rtb/settingsFields'
import { buildSettingsRecords } from 'src/ts/drive/rtb/settingsPayload'
import type { Database } from 'src/ts/storage/database.svelte'
import { realisticDb, sourceOf } from './settingsTestKit'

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

const KEY = 'irisHistoryImports'
const MARKER = 'dialogue:removed-marker-bucket'

describe('a settings-only .rtb and the removed Iris history imports', () => {
    test('T6a reproducer M13: the exclusion list names the key, the allowlist does not', () => {
        expect(EXCLUDED_FIELDS).toContain(KEY)
        expect((SETTINGS_FIELDS as readonly string[]).includes(KEY)).toBe(false)
    })

    test('T6b guard: records built over a database that holds the map carry neither key nor marker text, and the key is not read', () => {
        const db = realisticDb()
        Object.assign(db, { [KEY]: { [MARKER]: { at: 3 } } })
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        expect(records.map((record) => record.key)).not.toContain(KEY)
        expect(reads).not.toContain(KEY)
        expect(JSON.stringify(records)).not.toContain(MARKER)
    })

    test('T6b guard: the real allowedDbKeys does not name the key', async () => {
        vi.resetModules()
        vi.doMock('localforage', () => ({
            default: {
                createInstance: () => ({
                    getItem: vi.fn(async () => null),
                    setItem: vi.fn(async () => {}),
                    removeItem: vi.fn(async () => {}),
                }),
            },
        }))
        vi.doMock('@tauri-apps/plugin-fs', () => ({
            writeFile: vi.fn(),
            exists: vi.fn(async () => false),
            mkdir: vi.fn(),
            readFile: vi.fn(),
            BaseDirectory: { AppData: 0 },
        }))
        vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
        vi.doMock('src/ts/storage/database.svelte', () => ({
            getCurrentCharacter: vi.fn(),
            getDatabase: vi.fn(() => ({})),
            setDatabase: vi.fn(),
            setDatabaseLite: vi.fn(),
            presetTemplate: { name: 'test-preset' },
        }))
        vi.doMock('src/ts/alert', () => ({
            alertConfirm: vi.fn(async () => true),
            alertError: vi.fn(),
            alertPluginConfirm: vi.fn(async () => true),
        }))
        vi.doMock('src/ts/util', () => ({ selectSingleFile: vi.fn(), sleep: vi.fn(async () => {}) }))
        vi.doMock('src/ts/globalApi.svelte', () => ({
            fetchNative: vi.fn(),
            globalFetch: vi.fn(),
            readImage: vi.fn(),
            saveAsset: vi.fn(),
            toGetter: vi.fn((obj: unknown) => obj),
            forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
        }))
        vi.doMock('src/ts/stores.svelte', () => ({
            DBState: { db: {} },
            hotReloading: writable(false),
            selectedCharID: writable(-1),
        }))
        vi.doMock('src/ts/plugins/pluginSafeClass', () => ({
            SafeDocument: class {},
            SafeIdbFactory: class {},
            SafeLocalStorage: class {},
        }))
        vi.doMock('src/ts/plugins/apiV3/v3.svelte', () => ({ loadV3Plugins: vi.fn(async () => {}) }))
        vi.doMock('src/ts/plugins/apiV3/transpiler', () => ({ pluginCodeTranspiler: vi.fn((code: string) => code) }))

        const { allowedDbKeys } = await import('src/ts/plugins/plugins.svelte')
        expect(allowedDbKeys.length).toBeGreaterThan(10)
        expect(allowedDbKeys).not.toContain(KEY)
    })
})
