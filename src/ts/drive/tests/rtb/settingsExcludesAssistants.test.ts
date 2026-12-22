/**
 * A settings-only `.rtb` never carries the Hybrid assistants or the default's id. The allowlist does not name either key (a
 * behaviour guard, which passes before and after), the exclusion list names both (the reproducer; it fails without the
 * exclusion), and the records built over a database that holds assistants hold neither key nor name. The plugin API's key
 * allowlist is the real `allowedDbKeys` of `plugins.svelte`, loaded with every other module it imports mocked in a fresh
 * module graph, so the mocks above do not touch it.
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

const MARKER = 'assistant-marker'
const KEYS = ['utilityAssistants', 'defaultUtilityAssistantId', 'sideChatAssistantId'] as const

describe('a settings-only .rtb and the Hybrid assistants', () => {
    test('T6 guard: the allowlist names neither key', () => {
        for (const key of KEYS) {
            expect((SETTINGS_FIELDS as readonly string[]).includes(key)).toBe(false)
        }
    })

    test('T6 reproducer: the exclusion list names both keys', () => {
        for (const key of KEYS) {
            expect(EXCLUDED_FIELDS).toContain(key)
        }
    })

    test('T6 guard: the records built over a database with assistants carry no key or name, and neither key is read', () => {
        const db = realisticDb()
        Object.assign(db, { utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', name: MARKER }], defaultUtilityAssistantId: 'a-1', sideChatAssistantId: 'a-1' })
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        for (const key of KEYS) {
            expect(records.map((record) => record.key)).not.toContain(key)
            expect(reads).not.toContain(key)
        }
        expect(JSON.stringify(records)).not.toContain(MARKER)
    })
})

describe('the plugin API and the Hybrid assistants', () => {
    test('T6 guard: the real allowedDbKeys names neither key', async () => {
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
        for (const key of KEYS) {
            expect(allowedDbKeys).not.toContain(key)
        }
    })
})
