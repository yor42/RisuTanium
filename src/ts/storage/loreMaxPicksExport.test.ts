// @vitest-environment happy-dom

/**
 * `loreMaxPicks` is a fork-only stored character field: a V2 and a V3 card export of a character that holds it carries
 * `lorePlus` but no cap key or string anywhere (MC-8103), and the save codec keeps the cap in the stored character.
 *
 * Every test is a guard: it passes before and after the field exists, because the exporters list the fields they write
 * and the codec stores a character whole. Mock scaffold copied from `characterCards.loreKeysExport.test.ts`.
 */

import { writable } from 'svelte/store'
import { describe, test, expect, vi, beforeEach } from 'vitest'

const exported = vi.hoisted(() => ({ chunks: [] as Uint8Array[] }))

//#region module mocks -- copied from characterCards.loreKeysExport.test.ts

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/alert'), () => ({
    alertCardExport: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

const testDb = vi.hoisted(() => ({ db: { characters: [] as unknown[] } as unknown as Record<string, unknown> }))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    defaultSdDataFunc: vi.fn(() => ({})),
    setDatabase: vi.fn(),
    importPreset: vi.fn(),
    setCurrentCharacter: vi.fn(),
    getCurrentCharacter: vi.fn(),
    getDatabase: vi.fn(() => testDb.db),
    setDatabaseLite: vi.fn(),
    appVer: 'test',
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/util'), () => ({
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    decryptBuffer: vi.fn(async (d: unknown) => d),
    isKnownUri: vi.fn(() => false),
    selectFileByDom: vi.fn(async () => null),
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/characters'), () => ({
    changeChar: vi.fn(async () => {}),
    characterFormatUpdate: vi.fn((c: unknown) => c),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    AppendableBuffer: class {},
    BlankWriter: class { async init() {} async write() {} async end() {} },
    LocalWriter: class {
        async init() { return true }
        async write(data: Uint8Array) { exported.chunks.push(data) }
        async close() {}
        abort() {}
    },
    VirtualWriter: class {},
    checkCharOrder: vi.fn(),
    forageStorage: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    loadAsset: vi.fn(async () => new Uint8Array()),
    openURL: vi.fn(),
    readImage: vi.fn(async (d: unknown) => d),
    saveAsset: vi.fn(async () => ''),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/media'), () => ({
    compressImage: vi.fn(async (d: unknown) => d),
    getImageType: vi.fn(() => 'png'),
}) as unknown as typeof import('src/ts/media'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: testDb,
    SettingsMenuIndex: writable(0),
    ShowRealmFrameStore: writable(false),
    selectedCharID: writable(-1),
    settingsOpen: writable(false),
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/process/files/inlays'), () => ({
    reencodeImage: vi.fn(async (d: unknown) => d),
}) as unknown as typeof import('src/ts/process/files/inlays'))

vi.mock(import('src/ts/pngChunk'), () => ({
    PngChunk: class {},
}) as unknown as typeof import('src/ts/pngChunk'))

vi.mock(import('src/ts/process/processzip'), () => ({
    CharXImporter: class {},
    CharXWriter: class {},
}) as unknown as typeof import('src/ts/process/processzip'))

vi.mock(import('src/ts/process/modules'), () => ({
    exportModuleLegacy: vi.fn(),
    readModule: vi.fn(),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock('@tauri-apps/plugin-fs', () => ({
    readFile: vi.fn(async () => new Uint8Array()),
}))

vi.mock('@tauri-apps/plugin-deep-link', () => ({
    onOpenUrl: vi.fn(async () => vi.fn()),
}))

//#endregion

import { createBaseV3, exportCharacterCard, importCharacterProcess } from 'src/ts/characterCards'
import type { character } from 'src/ts/storage/database.svelte'

function cardWith(spec: 'chara_card_v2' | 'chara_card_v3') {
    return {
        spec,
        spec_version: spec === 'chara_card_v3' ? '3.0' : '2.0',
        data: {
            name: 'Picks Character',
            first_mes: 'Hello',
            description: 'A card',
            personality: '',
            scenario: '',
            mes_example: '',
            creator_notes: '',
            system_prompt: '',
            post_history_instructions: '',
            alternate_greetings: [],
            character_version: '',
            creator: '',
            tags: [],
            group_only_greetings: [],
            character_book: { extensions: {}, entries: [] },
            extensions: { risuai: {} },
        },
    }
}

async function importedWithPicks(): Promise<character> {
    testDb.db = { characters: [] as unknown[] } as unknown as Record<string, unknown>
    await importCharacterProcess({ name: 'card.json', data: new TextEncoder().encode(JSON.stringify(cardWith('chara_card_v3'))) })
    const char = (testDb.db.characters as character[])[0]
    char.lorePlus = true
    char.loreMaxPicks = 5
    char.image = 'portrait'
    return char
}

beforeEach(() => {
    testDb.db = { characters: [] as unknown[] } as unknown as Record<string, unknown>
    exported.chunks.length = 0
})

describe('loreMaxPicks in card exports', () => {
    test('guard: a V3 export holds lorePlus and no loreMaxPicks key or string', async () => {
        const char = await importedWithPicks()
        const text = JSON.stringify(createBaseV3(char))
        expect(createBaseV3(char).data.extensions.risuai.lorePlus).toBe(true)
        expect(text).not.toContain('loreMaxPicks')
    })

    test('guard: a V2 json export holds lorePlus and no loreMaxPicks key or string', async () => {
        const char = await importedWithPicks()
        expect(await exportCharacterCard(char, 'json', { spec: 'v2' })).toBe(true)
        const text = Buffer.concat(exported.chunks).toString('utf-8')
        expect(JSON.parse(text).data.extensions.risuai.lorePlus).toBe(true)
        expect(text).not.toContain('loreMaxPicks')
    })
})
