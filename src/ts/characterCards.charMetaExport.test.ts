/**
 * A card export (`exportCharacterCard`: PNG, JSON, CharX) of a character whose entry sits in `risutaniumCharMeta` carries
 * neither the memo text nor the library thumbnail path: the field belongs to the profile and rides in the `.bin` and the
 * full `.rtb`, never in a card another person receives (MC-9967).
 *
 * Every test here is a COMPATIBILITY GUARD: it passes before the field exists and must pass after. The mocks are those of
 * `characterCards.exportBytes.test.ts`; the exports and the importers used to read them back run for real.
 */
import crc32 from 'crc/crc32'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

//#region module mocks

const h = vi.hoisted(() => {
    process.env.TZ = 'Asia/Seoul'
    return {
        chunks: [] as Uint8Array[],
        downloads: [] as Array<{ name: string, data: Uint8Array }>,
        errors: [] as string[],
        assets: new Map<string, Uint8Array>(),
        saved: new Map<string, Uint8Array>(),
        db: { imageCompression: false, risutaniumCharMeta: undefined as unknown },
    }
})

vi.mock('uuid', () => ({
    v4: () => 'uuid-1',
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: true,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/upstreamAgreement'), () => ({
    askUpstreamAgreement: vi.fn(async () => true),
    isUpstreamAccepted: vi.fn(() => true),
    publishUpstreamAccepted: vi.fn(),
}) as unknown as typeof import('src/ts/upstreamAgreement'))

vi.mock(import('src/ts/alert'), () => {
    const text = (msg: string | Error) => msg instanceof Error ? msg.message : String(msg)
    return {
        alertCardExport: vi.fn(),
        alertClear: vi.fn(),
        alertConfirm: vi.fn(async () => true),
        alertError: vi.fn((msg: string | Error) => { h.errors.push(text(msg)) }),
        alertInput: vi.fn(async () => ''),
        alertMd: vi.fn(),
        alertModuleSelect: vi.fn(),
        alertNormal: vi.fn(),
        alertNormalWait: vi.fn(async () => { }),
        alertStore: { set: vi.fn(), subscribe: vi.fn(), update: vi.fn() },
        alertWait: vi.fn(),
    } as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    defaultSdDataFunc: vi.fn(() => ({})),
    setDatabase: vi.fn(),
    importPreset: vi.fn(),
    setCurrentCharacter: vi.fn(),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    getDatabase: vi.fn(() => ({ statics: { imports: 0 }, characters: [], goCharacterOnImport: false })),
    setDatabaseLite: vi.fn(),
    appVer: 'test',
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/util'), () => {
    class Semaphore {
        private available: number
        private waiting: Array<() => void> = []
        constructor(max: number) { this.available = max }
        async acquire() {
            if (this.available > 0) {
                this.available -= 1
                return
            }
            await new Promise<void>(resolve => this.waiting.push(resolve))
        }
        release() {
            const next = this.waiting.shift()
            if (next) {
                next()
                return
            }
            this.available += 1
        }
    }
    return {
        Semaphore,
        asBuffer: (a: unknown) => a,
        checkNullish: (v: unknown) => v === null || v === undefined,
        checkPersonaBinded: vi.fn(),
        decryptBuffer: vi.fn(async (d: unknown) => d),
        isKnownUri: (uri: string) => uri.startsWith('http://') || uri.startsWith('https://') || uri.startsWith('ccdefault:') || uri.startsWith('embeded://'),
        selectFileByDom: vi.fn(async () => null),
        selectSingleFile: vi.fn(),
        sleep: vi.fn(async () => { }),
    } as unknown as typeof import('src/ts/util')
})

vi.mock(import('src/ts/characters'), () => ({
    changeChar: vi.fn(async () => { }),
    characterFormatUpdate: vi.fn((c: unknown) => c),
    createBlankChar: vi.fn(() => ({
        name: '',
        firstMessage: '',
        desc: '',
        emotionImages: [],
        bias: [],
        viewScreen: 'none',
        globalLore: [],
        utilityBot: false,
        customscript: [],
        exampleMessage: '',
        creatorNotes: '',
        systemPrompt: '',
        alternateGreetings: [],
        tags: [],
    })),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const { AppendableBuffer } = await import('src/ts/byteBuffer')
    class LocalWriter {
        async init() { return true }
        async write(data: Uint8Array) { h.chunks.push(data.slice()) }
        async close() { }
        useCancel() { }
        abort() { }
    }
    return {
        AppendableBuffer,
        AssetSourceChangedError: class extends Error { },
        BlankWriter: class {
            async init() { }
            async write() { }
            async end() { }
        },
        LocalWriter,
        VirtualWriter: class { },
        checkCharOrder: vi.fn(),
        downloadFile: vi.fn(async (name: string, data: Uint8Array) => { h.downloads.push({ name, data: data.slice() }) }),
        forageStorage: {},
        loadAsset: vi.fn(async (key: string) => h.assets.get(key)),
        openURL: vi.fn(),
        pieceStoreOrNull: vi.fn(async () => null),
        readImage: vi.fn(async (key: string) => h.assets.get(key)),
        saveAsset: vi.fn(async (data: Uint8Array) => {
            const id = 'saved-' + h.saved.size
            h.saved.set(id, data.slice())
            return id
        }),
        saveAssetFromPieces: vi.fn(async () => { throw new Error('pieces are not used by a small card') }),
    } as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/media/compressImage/lossyCompression'), () => ({
    doLossyCompression: vi.fn(async (data: Uint8Array) => Buffer.from(data.map(b => b ^ 0x5a))),
}))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { get db() { return h.db } },
    HideIconStore: { set: vi.fn() },
    ReloadGUIPointer: { set: vi.fn() },
    SettingsMenuIndex: { set: vi.fn() },
    ShowRealmFrameStore: { set: vi.fn() },
    alertStore: { set: vi.fn(), subscribe: vi.fn(), update: vi.fn() },
    moduleBackgroundEmbedding: { set: vi.fn() },
    selectedCharID: { set: vi.fn() },
    settingsOpen: { set: vi.fn() },
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/process/files/inlays'), () => ({
    reencodeImage: vi.fn(async (d: unknown) => d),
}) as unknown as typeof import('src/ts/process/files/inlays'))

vi.mock(import('src/ts/process/lorebook.svelte'), () => ({
    convertExternalLorebook: vi.fn(),
}) as unknown as typeof import('src/ts/process/lorebook.svelte'))

vi.mock(import('src/ts/rpack/rpack_js'), () => ({
    encodeRPack: vi.fn(async (data: Uint8Array) => Uint8Array.from(data, b => (b * 7 + 3) & 0xff)),
    decodeRPack: vi.fn(async (data: Uint8Array) => Uint8Array.from(data, b => ((b - 3 + 256) * 183) & 0xff)),
}) as unknown as typeof import('src/ts/rpack/rpack_js'))

//#endregion

import { exportCharacterCard } from 'src/ts/characterCards'
import { CharXImporter, charxEncode } from 'src/ts/process/processzip'
import { PngChunk } from 'src/ts/pngChunk'
import type { character } from 'src/ts/storage/database.svelte'

//#region fixtures

const MEMO = 'CHARMETAMEMOTEXT remember the second act'
const THUMB = 'assets/metathumb0123456789.jpg'
const CHA_ID = 'cha-main'

function pngChunk(type: string, body: Uint8Array): Uint8Array {
    const typeBytes = new TextEncoder().encode(type)
    const out = new Uint8Array(12 + body.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, body.length)
    out.set(typeBytes, 4)
    out.set(body, 8)
    view.setUint32(8 + body.length, crc32(Buffer.concat([typeBytes, body])))
    return out
}

function syntheticPng(seed: number): Uint8Array {
    const ihdr = new Uint8Array(13)
    new DataView(ihdr.buffer).setUint32(0, seed)
    ihdr.set([0, 0, 0, 1, 8, 2, 0, 0, 0], 4)
    return Buffer.concat([
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', ihdr),
        pngChunk('IEND', new Uint8Array()),
    ])
}

function card(): character {
    return {
        chaId: CHA_ID,
        name: 'Synthetic Card',
        image: 'key-portrait',
        globalLore: [],
        desc: 'a description',
        firstMessage: 'hello',
        creatorNotes: 'notes',
        ccAssets: [],
        additionalAssets: [],
        emotionImages: [],
    } as unknown as character
}

/** Runs one export and returns what was written: the writer's chunks in order, or the one downloaded file. */
async function written(run: () => Promise<unknown>): Promise<Buffer> {
    h.chunks.length = 0
    h.downloads.length = 0
    h.errors.length = 0
    await run()
    expect(h.errors).toEqual([])
    if (h.downloads.length > 0) {
        return Buffer.from(h.downloads[0].data)
    }
    expect(h.chunks.length).toBeGreaterThan(0)
    return Buffer.concat(h.chunks)
}

beforeEach(() => {
    h.saved.clear()
    h.assets.clear()
    h.assets.set('key-portrait', syntheticPng(1))
    h.db.imageCompression = false
    h.db.risutaniumCharMeta = { v: 1, entries: [{ chaId: CHA_ID, memo: MEMO, thumb: THUMB }] }
    vi.spyOn(charxEncode, 'jpeg').mockImplementation(async () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0x4a, 0x50, 0xff, 0xd9]))
})

afterEach(() => {
    vi.restoreAllMocks()
})

//#endregion

describe('G4 guard: a card export carries no memo text and no library thumbnail path', () => {
    test('JSON v2 and v3', async () => {
        for (const spec of ['v2', 'v3'] as const) {
            const text = (await written(() => exportCharacterCard(card(), 'json', { spec }))).toString('utf-8')
            expect(text).toContain('Synthetic Card')
            expect(text).not.toContain('CHARMETAMEMOTEXT')
            expect(text).not.toContain('metathumb0123456789')
            expect(text).not.toContain('risutaniumCharMeta')
        }
    })

    test('PNG v2 and v3: the card chunk holds neither', async () => {
        for (const [spec, key] of [['v2', 'chara'], ['v3', 'ccv3']] as const) {
            const bytes = await written(() => exportCharacterCard(card(), 'png', { spec }))
            const chunks = PngChunk.read(bytes, [key])
            const text = Buffer.from(chunks[key], 'base64').toString('utf-8')
            expect(text).toContain('Synthetic Card')
            expect(text).not.toContain('CHARMETAMEMOTEXT')
            expect(text).not.toContain('metathumb0123456789')
            expect(text).not.toContain('risutaniumCharMeta')
        }
    })

    test('CharX: the card inside holds neither', async () => {
        const bytes = await written(() => exportCharacterCard(card(), 'charx', { spec: 'v3' }))
        const importer = new CharXImporter()
        await importer.parse(bytes)
        await importer.done()
        const text = importer.cardData as string
        expect(text).toContain('Synthetic Card')
        expect(text).not.toContain('CHARMETAMEMOTEXT')
        expect(text).not.toContain('metathumb0123456789')
        expect(text).not.toContain('risutaniumCharMeta')
    })
})
