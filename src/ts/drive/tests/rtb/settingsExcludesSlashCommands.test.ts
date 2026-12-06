/**
 * A settings-only `.rtb` never carries the custom slash commands. The allowlist does not name the key (a behaviour guard,
 * which passes before and after), the exclusion list names it (the reproducer; it fails without the exclusion), and the
 * records built over a database that holds commands hold neither the key nor the expansion text. The plugin API's key
 * allowlist is the real `allowedDbKeys` of `plugins.svelte`, loaded with every other module it imports mocked (the mock
 * set of `taskPresetsHidden.svelte.test.ts`) in a fresh module graph, so the mocks above do not touch it.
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

const MARKER = 'hi-marker'

describe('a settings-only .rtb and the custom slash commands', () => {
    test('T5.12 guard: the allowlist does not name the field', () => {
        expect((SETTINGS_FIELDS as readonly string[]).includes('slashCommands')).toBe(false)
    })

    test('T5.12 reproducer: the exclusion list names the field, so the field classification keeps it out of every allowlist', () => {
        expect(EXCLUDED_FIELDS).toContain('slashCommands')
    })

    test('T5.12 guard: the records built over a database with commands carry no key or expansion text, and the key is never read', () => {
        const db = realisticDb()
        Object.assign(db, { slashCommands: [{ v: 1, id: 'c-1', name: 'greet', expansion: `/send ${MARKER}` }] })
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        expect(records.map((record) => record.key)).not.toContain('slashCommands')
        expect(JSON.stringify(records)).not.toContain(MARKER)
        expect(reads).not.toContain('slashCommands')
    })
})

describe('the plugin API and the custom slash commands', () => {
    test('T5.20 guard: the real allowedDbKeys does not name the field', async () => {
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
        expect(allowedDbKeys).not.toContain('slashCommands')
    })
})
