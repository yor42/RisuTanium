// @vitest-environment happy-dom

/**
 * Card import (`characterCards.ts`) and the change log: every character the one funnel `addImportedCharacter` pushes gets
 * exactly one `import` row on its own `chaId`, whichever route read the card, and a batch gets one row per character.
 *
 * The real `characterCards.ts`, `pngChunk.ts`, `characterMetaLog.ts` and the T2 writer run on synthetic cards over a plain
 * database object (the mocks of `characterCards.importIndex.test.ts`). A pass here says nothing about the real stores.
 * All rows are new-rule tests with no pre-fix base; each is accepted by the named mutant it fails.
 */

import crc32 from 'crc/crc32'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import * as fflate from 'fflate'

//#region module mocks

const h = vi.hoisted(() => ({
    db: null as unknown as Record<string, unknown> & { characters: Array<Record<string, unknown>>, risutaniumCharMeta?: { entries: Array<{ chaId: string, log?: unknown[] }> } },
    picked: null as File[] | null,
    uuid: 0,
}))

vi.mock('uuid', () => ({
    v4: () => `uuid-${++h.uuid}`,
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/upstreamAgreement'), () => ({
    askUpstreamAgreement: vi.fn(async () => true),
    isUpstreamAccepted: vi.fn(() => true),
    publishUpstreamAccepted: vi.fn(),
}) as unknown as typeof import('src/ts/upstreamAgreement'))

vi.mock(import('src/ts/alert'), () => ({
    alertCardExport: vi.fn(),
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertMd: vi.fn(),
    alertModuleSelect: vi.fn(),
    alertNormal: vi.fn(),
    alertStore: { set: vi.fn(), subscribe: vi.fn(), update: vi.fn() },
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    defaultSdDataFunc: vi.fn(() => ({})),
    setDatabase: vi.fn(),
    importPreset: vi.fn(),
    setCurrentCharacter: vi.fn(),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    getDatabase: vi.fn(() => h.db),
    setDatabaseLite: vi.fn(),
    appVer: 'test',
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/util'), () => {
    class Semaphore {
        private available: number
        private readonly max: number
        private waiting: Array<() => void> = []
        constructor(max: number) { this.available = max; this.max = max }
        async acquire(): Promise<void> {
            if (this.available > 0) { this.available -= 1; return }
            await new Promise<void>((resolve) => this.waiting.push(resolve))
        }
        release(): void {
            const next = this.waiting.shift()
            if (next) { next(); return }
            if (this.available < this.max) this.available += 1
        }
    }
    return {
        asBuffer: (a: unknown) => a,
        Semaphore,
        checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
        checkPersonaBinded: vi.fn(),
        decryptBuffer: vi.fn(async (d: unknown) => d),
        isKnownUri: vi.fn(() => false),
        selectFileByDom: vi.fn(async () => h.picked),
        selectSingleFile: vi.fn(async () => null),
        sleep: vi.fn(async () => {}),
    } as unknown as typeof import('src/ts/util')
})

vi.mock(import('src/ts/characters'), () => ({
    changeChar: vi.fn(async () => {}),
    characterFormatUpdate: vi.fn((c: unknown) => c),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const { AppendableBuffer } = await import('src/ts/byteBuffer')
    return {
        AppendableBuffer,
        BlankWriter: class {},
        LocalWriter: class {},
        VirtualWriter: class {},
        checkCharOrder: vi.fn(),
        downloadFile: vi.fn(async () => {}),
        forageStorage: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
        loadAsset: vi.fn(async () => new Uint8Array()),
        openURL: vi.fn(),
        readImage: vi.fn(async (d: unknown) => d),
        saveAsset: vi.fn((data: Uint8Array) => Promise.resolve(`asset-${data[0]}-${data.length}`)),
    } as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/media'), () => ({
    compressImage: vi.fn(async (d: unknown) => d),
    getImageType: vi.fn(() => 'png'),
}) as unknown as typeof import('src/ts/media'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { get db() { return h.db } },
    HideIconStore: { set: vi.fn() },
    moduleBackgroundEmbedding: { set: vi.fn() },
    ReloadGUIPointer: { set: vi.fn() },
    SettingsMenuIndex: { set: vi.fn() },
    ShowRealmFrameStore: { set: vi.fn() },
    alertStore: { set: vi.fn(), subscribe: vi.fn(), update: vi.fn() },
    selectedCharID: { set: vi.fn() },
    settingsOpen: { set: vi.fn() },
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/process/files/inlays'), () => ({
    reencodeImage: vi.fn(async (d: unknown) => d),
}) as unknown as typeof import('src/ts/process/files/inlays'))

vi.mock(import('src/ts/rpack/rpack_js'), () => ({
    decodeRPack: vi.fn(async (d: Uint8Array) => d),
    encodeRPack: vi.fn(async (d: Uint8Array) => d),
}) as unknown as typeof import('src/ts/rpack/rpack_js'))

vi.mock(import('src/ts/process/lorebook.svelte'), () => ({
    convertExternalLorebook: vi.fn(),
}) as unknown as typeof import('src/ts/process/lorebook.svelte'))

vi.mock(import('src/ts/interchangeability'), () => ({
    convertCharacterToModule: vi.fn(),
    convertModuleToCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/interchangeability'))

vi.mock('@tauri-apps/plugin-fs', () => ({
    readFile: vi.fn(async () => new Uint8Array()),
}))

vi.mock('@tauri-apps/plugin-deep-link', () => ({
    onOpenUrl: vi.fn(async () => vi.fn()),
}))

//#endregion

import { importCharacter, importCharacterProcess } from 'src/ts/characterCards'
import { resetTaskHostForTests } from 'src/ts/alertTask.svelte'
import { answerImportCard } from 'src/ts/process/tests/answerImportCard'

//#region synthetic cards (no real images, no user data)

const U8 = Uint8Array
const enc = new TextEncoder()

const v2Card = (name: string) => ({
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: { name, description: 'd', personality: '', scenario: '', first_mes: 'hi', mes_example: '', creator_notes: '', system_prompt: '', post_history_instructions: '', alternate_greetings: [], tags: [], creator: '', character_version: '1', extensions: { risuai: {} } },
})

const v3Json = (name: string) => JSON.stringify({
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: { name, description: 'd', first_mes: 'hi', character_version: '1', extensions: { risuai: {} }, assets: [] },
})

const tavernCard = (name: string) => ({ name, description: 'd', first_mes: 'hi' })

const jsonBytes = (card: unknown) => enc.encode(JSON.stringify(card))

function charx(name: string): File {
    const files: fflate.Zippable = { 'card.json': [enc.encode(v3Json(name)), { level: 0 }] }
    return new File([new U8(fflate.zipSync(files))], `${name}.charx`, { type: 'application/zip' })
}

function pngChunk(type: string, body: Uint8Array): Uint8Array {
    const t = enc.encode(type)
    const out = new U8(12 + body.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, body.length)
    out.set(t, 4)
    out.set(body, 8)
    view.setUint32(8 + body.length, crc32(Buffer.from(out.subarray(4, 8 + body.length))))
    return out
}

function pngOf(card: unknown, fileName: string): File {
    const parts = [
        new U8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', new U8(13).fill(1)),
        pngChunk('tEXt', new U8([...enc.encode('chara'), 0, ...enc.encode(Buffer.from(JSON.stringify(card)).toString('base64'))])),
        pngChunk('IDAT', new U8(20).fill(2)),
        pngChunk('IEND', new U8(0)),
    ]
    const out = new U8(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) { out.set(p, at); at += p.length }
    return new File([out], fileName, { type: 'image/png' })
}

const jsonFile = (card: unknown, fileName: string) => new File([jsonBytes(card)], fileName, { type: 'application/json' })

//#endregion

const chaIdOf = (index: number): string => h.db.characters[index].chaId as string
const logOf = (chaId: string): unknown[] => h.db.risutaniumCharMeta?.entries.find((entry) => entry.chaId === chaId)?.log ?? []
const rowCount = (): number => (h.db.risutaniumCharMeta?.entries ?? []).reduce((sum, entry) => sum + (entry.log?.length ?? 0), 0)

beforeEach(() => {
    h.picked = null
    h.uuid = 0
    h.db = { statics: { imports: 0 }, characters: [], modules: [], goCharacterOnImport: false, archiveCharacters: true, formatversion: 5, plugins: [], risutaniumCharMeta: { v: 1, entries: [] } } as typeof h.db
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    resetTaskHostForTests()
    vi.restoreAllMocks()
})

describe('the import funnel', () => {
    test.each([
        ['a v2 png card', () => ({ name: 'a.png', data: pngOf(v2Card('Image'), 'a.png') })],
        ['a tavern png card', () => ({ name: 'a.png', data: pngOf(tavernCard('TavPng'), 'a.png') })],
        ['a v2 json card', () => ({ name: 'a.json', data: jsonBytes(v2Card('Two')) })],
        ['a tavern json card', () => ({ name: 'a.json', data: jsonBytes(tavernCard('Tav')) })],
        ['a v3 charx', () => ({ name: 'a.charx', data: charx('Live') })],
    ])('T3-N1d: %s writes one import row on the new character and none elsewhere', async (_kind, file) => {
        h.db.characters.push({ chaId: 'existing', name: 'Existing' })

        const returned = await importCharacterProcess(file())

        expect(returned).toBe(1)
        expect(h.db.characters).toHaveLength(2)
        expect(logOf(chaIdOf(1))).toEqual([[expect.any(Number), 'import']])
        expect(logOf('existing')).toEqual([])
        expect(rowCount()).toBe(1)
    })

    test('T3-N4: a picked batch of three files writes exactly one import row to each of its three characters', async () => {
        h.picked = [jsonFile(tavernCard('One'), 'one.json'), charx('Two'), pngOf(v2Card('Three'), 'three.png')]

        await answerImportCard(() => importCharacter())

        expect(h.db.characters.map((c) => c.name)).toEqual(['One', 'Two', 'Three'])
        for (let index = 0; index < 3; index++) {
            expect(logOf(chaIdOf(index)), `character ${index}`).toEqual([[expect.any(Number), 'import']])
        }
        expect(new Set(h.db.characters.map((c) => c.chaId)).size).toBe(3)
        expect(rowCount()).toBe(3)
    })
})
