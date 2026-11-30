// @vitest-environment happy-dom
//
// FX-S: provenance of the crafted scripts-form fixtures. Each list and flag card the scripts form tests rely on goes through
// the real card decoder (`importCharacterProcess`, a JSON card file, the public seam the importer itself calls) and must come
// out as written: a list deep-equal, a flag raw, a non-array list kept as it is. A test built on a fixture the decoder would
// have changed would not describe a state the app can reach. `virtualscript` is the exception: the decoder writes the empty
// string, so the CharacterJS cells build it synthetically, and the last cell pins that.
//
// Compatibility guard on the decoder: it passes before and after the form exists. The mock scaffold is the one of
// `triggerOps.cardFixture.test.ts`.
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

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
    BlankWriter: class {},
    LocalWriter: class {},
    VirtualWriter: class {},
    checkCharOrder: vi.fn(),
    downloadFile: vi.fn(async () => {}),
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

import { importCharacterProcess } from 'src/ts/characterCards'
import { EVENT, HEADER, LUA_ROW, NON_OBJECT_X, NO_EFFECT, V1, cardWith } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { SC5_LISTS, SC5_STRING_INDENT, sc5ListOf } from '../../ts/studio/edit/tests/triggerSheetFixtures.test-helpers'
import { triggerExportText } from './StudioScriptsForm.svelte'

function jsonFile(name: string, obj: unknown): { name: string; data: Uint8Array } {
    return { name, data: new TextEncoder().encode(JSON.stringify(obj)) }
}

type Imported = { triggerscript: unknown; lowLevelAccess: unknown; virtualscript: unknown }

async function decode(card: Record<string, unknown>): Promise<Imported> {
    await importCharacterProcess(jsonFile('scripts.json', card))
    const characters = testDb.db.characters as Imported[]
    expect(characters).toHaveLength(1)
    return characters[0]
}

/** The card with extra keys beside `triggerscript` in `extensions.risuai`. */
function cardWithExtras(triggerscript: unknown, extras: Record<string, unknown>): Record<string, unknown> {
    const card = cardWith(triggerscript) as { data: { extensions: { risuai: Record<string, unknown> } } }
    Object.assign(card.data.extensions.risuai, extras)
    return card
}

beforeEach(() => {
    testDb.db = { characters: [] as unknown[] } as unknown as Record<string, unknown>
})

const NO_CONDITIONS = (): unknown[] => {
    const { conditions: _conditions, ...header } = HEADER()
    return [header, EVENT('E1')]
}
const LEGACY_EXTRAS = (): unknown[] => [{ ...LUA_ROW(), effect: [{ type: 'triggercode', code: 'legacy()' }, { type: 'setvar', var: 'a', value: 'b', operator: '=' }] }, V1('extra')]
const V2_TWO_EVENTS = (): unknown[] => [HEADER(), EVENT('E1'), EVENT('E2')]

describe('FX-S: the crafted lists come out of the card decoder as written', () => {
    test.each([
        ['NON_OBJECT_X', NON_OBJECT_X],
        ['NO_EFFECT', NO_EFFECT],
        ['a triggercode list with extras', LEGACY_EXTRAS],
        ['a V2 list whose row 0 lacks conditions', NO_CONDITIONS],
        ['a V2 list with two events', V2_TWO_EVENTS],
    ])('%s', async (_name, make) => {
        const list = make()
        const char = await decode(cardWith(list))
        expect(char.triggerscript).toEqual(list)
        expect(JSON.stringify(char.triggerscript)).toBe(JSON.stringify(list))
    })

    test('a non-array triggerscript is kept raw', async () => {
        const char = await decode(cardWith('x'))
        expect(char.triggerscript).toBe('x')
    })

    test('the import file of an export is the exact text of the rows after the header', async () => {
        const list = V2_TWO_EVENTS()
        const char = await decode(cardWith(list))
        expect(triggerExportText(char.triggerscript as unknown[])).toBe(JSON.stringify(list.slice(1), null, 2))
    })
})

describe('FX-S: the Low Level Access flag stays as the card wrote it', () => {
    test.each([[1], ['true'], ['false'], [true]])('%j', async (flag) => {
        const char = await decode(cardWithExtras([], { lowLevelAccess: flag }))
        expect(char.lowLevelAccess).toBe(flag)
    })

    test.each([[false], [0]])('%j is stored as written, and an absent flag as false', async (flag) => {
        const char = await decode(cardWithExtras([], { lowLevelAccess: flag }))
        expect(char.lowLevelAccess).toBe(flag === 0 ? 0 : false)
        testDb.db = { characters: [] as unknown[] } as unknown as Record<string, unknown>
        const absent = await decode(cardWith([]))
        expect(absent.lowLevelAccess).toBe(false)
    })
})

describe('FX-S: CharacterJS', () => {
    test('the decoder writes the empty string whatever the card holds, so the CharacterJS cells build it synthetically', async () => {
        const char = await decode(cardWithExtras([], { virtualscript: 'x' }))
        expect(char.virtualscript).toBe('')
    })
})

describe('FX-S5: the effect-sheet lists come out of the card decoder as written', () => {
    test.each(Object.entries(SC5_LISTS))('%s', async (_name, make) => {
        const list = make()
        const char = await decode(cardWith(list))
        expect(char.triggerscript).toEqual(list)
        expect(JSON.stringify(char.triggerscript)).toBe(JSON.stringify(list))
    })

    test.each(Object.entries(SC5_STRING_INDENT))('the string-indent list %s', async (_name, make) => {
        // The list is an event's effect list, so it is decoded as the effect of one event.
        const whole = sc5ListOf(make())
        const char = await decode(cardWith(whole))
        expect(char.triggerscript).toEqual(whole)
        expect(JSON.stringify(char.triggerscript)).toBe(JSON.stringify(whole))
    })
})
