// @vitest-environment happy-dom

/**
 * The two slots "update a card from its file" leaves in the library, through the upstream-compatible `.bin` encoding
 * (both compression modes): the updated card and its Trash snapshot read back unchanged, so the snapshot travels as an
 * ordinary trashed character.
 *
 * What runs for real: the reader, this build's writers, the normaliser, `cardUpdate.ts` and the `.bin` encoder and decoder.
 * What is replaced: the database module, stores, asset storage (content-derived keys) and alerts.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

//#region module mocks

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: { characters: [], statics: { imports: 0 } } },
    SettingsMenuIndex: writable(0), ShowRealmFrameStore: writable(false), selectedCharID: writable(-1), settingsOpen: writable(false),
    OpenRealmStore: writable(false), CharEmotion: writable({}),
}) as unknown as typeof import('src/ts/stores.svelte'))
const h = vi.hoisted(() => ({
    uuid: 0,
    /** the answer of the low-level-access prompt */
    confirm: true,
    /** the workers the plan names: owner chaIds with running work */
    work: new Set<string>(),
    restoreOpen: false,
    setCalls: 0,
    saveFail: null as string | null,
    marks: [] as string[],
    bootWrites: 0,
    bootAt: [] as number[],
    lenProbe: (() => 0) as () => number,
    module: { lorebook: undefined as unknown[] | undefined, trigger: [] as unknown[], regex: [] as unknown[] },
    exported: [] as Uint8Array[],
}))

vi.mock('uuid', () => ({ v4: () => `uuid-${++h.uuid}` }))
vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: false }) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/upstreamAgreement'), () => ({ askUpstreamAgreement: vi.fn(async () => true), isUpstreamAccepted: vi.fn(() => true), publishUpstreamAccepted: vi.fn() }) as unknown as typeof import('src/ts/upstreamAgreement'))
vi.mock(import('src/ts/alert'), () => ({
    alertCardExport: vi.fn(), alertConfirm: vi.fn(async () => h.confirm), alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertMd: vi.fn(), alertNormal: vi.fn(),
    alertClear: vi.fn(), alertAddCharacter: vi.fn(), alertSelect: vi.fn(), alertStore: writable({ type: 'none', msg: '' }), alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    return {
        defaultSdDataFunc: vi.fn(() => ({})), setDatabase: vi.fn(), importPreset: vi.fn(), setCurrentCharacter: vi.fn(), getCurrentCharacter: vi.fn(),
        getDatabase: vi.fn(() => DBState.db), setDatabaseLite: vi.fn(), appVer: 'test', getCharacterByIndex: vi.fn((i: number) => DBState.db.characters[i]), getCurrentChat: vi.fn(), saveImage: vi.fn(),
        setCharacterByIndex: vi.fn((i: number, c: unknown) => { h.setCalls++; DBState.db.characters[i] = c as never }),
    } as unknown as typeof import('src/ts/storage/database.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const { AppendableBuffer } = await import('src/ts/byteBuffer')
    const { createHash } = await import('node:crypto')
    return {
        AppendableBuffer, BlankWriter: class { async init() {} async write() {} async end() {} },
        LocalWriter: class { async init() { return true } async write(data: Uint8Array) { h.exported.push(data) } async close() {} abort() {} },
        VirtualWriter: class {}, checkCharOrder: vi.fn(), downloadFile: vi.fn(), changeChatTo: vi.fn(),
        getFileSrc: vi.fn(), pickedAssetLimitBytes: vi.fn(), requiresFullEncoderReload: vi.fn(),
        forageStorage: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) }, loadAsset: vi.fn(async () => new Uint8Array()), openURL: vi.fn(), readImage: vi.fn(async (d: unknown) => d),
        //The key follows the bytes, as the real save does, so two reads of one file agree.
        saveAsset: vi.fn(async (data: Uint8Array) => {
            if (h.saveFail !== null) { throw new Error(h.saveFail) }
            return createHash('sha1').update(data).digest('hex')
        }),
    } as unknown as typeof import('src/ts/globalApi.svelte')
})
vi.mock(import('src/ts/media'), () => ({ compressImage: vi.fn(async (d: unknown) => d), getImageType: vi.fn(() => 'png') }) as unknown as typeof import('src/ts/media'))
vi.mock(import('src/ts/parser/parser.svelte'), () => ({ hasher: vi.fn((s: string) => s), risuChatParser: vi.fn(), parseMarkdownSafe: vi.fn(), sanitizeMarkdownSafe: vi.fn() }) as unknown as typeof import('src/ts/parser/parser.svelte'))
vi.mock(import('src/ts/process/files/inlays'), () => ({ reencodeImage: vi.fn(async (d: unknown) => d) }) as unknown as typeof import('src/ts/process/files/inlays'))
vi.mock(import('src/ts/process/modules'), () => ({ exportModuleLegacy: vi.fn(), readModule: vi.fn(async () => h.module), getModuleLorebooks: vi.fn(() => []) }) as unknown as typeof import('src/ts/process/modules'))
vi.mock('@tauri-apps/plugin-fs', async (importOriginal) => ({ ...(await importOriginal<typeof import('@tauri-apps/plugin-fs')>()), readFile: vi.fn(async () => new Uint8Array()) }))
vi.mock('@tauri-apps/plugin-deep-link', () => ({ onOpenUrl: vi.fn(async () => vi.fn()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({})) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: {} }))
vi.mock(import('src/ts/parser/chatVar.svelte'), () => ({ getChatVar: vi.fn(), setChatVar: vi.fn() }) as unknown as typeof import('src/ts/parser/chatVar.svelte'))
vi.mock(import('src/ts/tokenizer'), () => ({ tokenize: vi.fn() }) as unknown as typeof import('src/ts/tokenizer'))
vi.mock(import('src/ts/process/memory/busyActions'), () => ({ beginBusy: vi.fn(), withBusy: vi.fn(async (_k: unknown, run: () => unknown) => run()), busyKinds: vi.fn(() => []) }) as unknown as typeof import('src/ts/process/memory/busyActions'))
vi.mock(import('src/ts/process/chatOrigin'), async (importOriginal) => ({ ...(await importOriginal()), hasWorkIn: vi.fn((t: { chaId: string }) => h.work.has(t.chaId)) }))
vi.mock(import('src/ts/drive/restoreInProgress'), async (importOriginal) => ({ ...(await importOriginal()), restoreInProgress: vi.fn(() => h.restoreOpen) }))
vi.mock(import('src/ts/storage/characterSaveMarks'), async (importOriginal) => ({ ...(await importOriginal()), markCharacterForSave: vi.fn((id: unknown) => { h.marks.push(String(id)) }) }))
vi.mock(import('src/ts/bootWindow'), async (importOriginal) => ({ ...(await importOriginal()), markBootWrite: vi.fn(() => { h.bootWrites++; h.bootAt.push(h.lenProbe()) }) }))

//#endregion

import crc32 from 'crc/crc32'
import { createBaseV3, exportCharacterCard, importCharacterFile } from 'src/ts/characterCards'
import { characterFormatUpdate } from 'src/ts/characters'
import { DBState } from 'src/ts/stores.svelte'
import { safeStructuredClone } from 'src/ts/polyfill'
import { fflateZipArchive } from 'src/ts/process/tests/zipFixtures'
import { sameJsonValue, toPlainJson } from 'src/ts/storage/store2/codec/normalize'
import type { character, Database } from 'src/ts/storage/database.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import {
    applyCardUpdate, installedShape, offeredSections, projectUpdate, resolveLiveTarget, restorePrevious, sameStored, shapeIncoming, summarizeUpdate,
    type CardCarriage, type CardUpdateClone, type CardUpdateDeps, type CardUpdateSectionId,
} from 'src/ts/cardUpdate'

// ---------------------------------------------------------------------------------------------
// Producers: cards are authored the way a card maker writes them, read by the real reader, and exported by the real writers
// ---------------------------------------------------------------------------------------------

const enc = new TextEncoder()
const bytesOf = (value: unknown): Uint8Array => enc.encode(JSON.stringify(value))
const clone = safeStructuredClone as CardUpdateClone
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const deps = (): CardUpdateDeps => ({ clone, now: () => 5_000, newId: () => `new-${++h.uuid}` })

// A PNG card: the card chunk between a header and image data, as an exporter writes the card of a portrait. Two seeds give two portraits.
const U8 = Uint8Array
const SIG = new U8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
function concat(parts: Uint8Array[]): Uint8Array {
    const out = new U8(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) {
        out.set(p, at)
        at += p.length
    }
    return out
}
function chunk(type: string, body: Uint8Array): Uint8Array {
    const t = enc.encode(type)
    const len = new U8(4)
    new DataView(len.buffer).setUint32(0, body.length)
    const crc = new U8(4)
    new DataView(crc.buffer).setUint32(0, crc32(Buffer.from(concat([t, body]))))
    return concat([len, t, body, crc])
}
const textChunk = (key: string, value: string) => chunk('tEXt', concat([enc.encode(key), new U8([0]), enc.encode(value)]))
const pngOf = (card: unknown, key: 'chara' | 'ccv3' = 'chara', seed = 7): Uint8Array => concat([
    SIG, chunk('IHDR', new U8(13).fill(1)), chunk('IDAT', new U8(40).fill(seed)),
    textChunk(key, Buffer.from(JSON.stringify(card), 'utf-8').toString('base64')), chunk('IEND', new U8(0)),
])
type Json = Record<string, unknown>

const ENTRY = (content: string, extensions: Json = {}): Json => ({
    keys: ['k'], content, extensions, enabled: true, insertion_order: 100, constant: false, name: 'e0', comment: 'e0', case_sensitive: false, use_regex: false,
})

const BOOK = (entries: Json[]): Json => ({ scan_depth: 5, token_budget: 100, recursive_scanning: true, extensions: {}, entries })

const RISU_EXT = (withGen: boolean): Json => ({
    viewScreen: 'none', customScripts: [], triggerscript: [], sdData: [['a', 'b']], bias: [], utilityBot: false, additionalText: 'at', largePortrait: false,
    ...(withGen ? { newGenData: { prompt: 'p', negative: '', instructions: 'i', emotionInstructions: 'e' } } : {}),
})

/** The fields of a card maker's data block. No `character_version` and no `backgroundHTML`, as most cards in the wild. */
const DATA = (over: Json = {}): Json => ({
    name: 'Ann', description: 'desc', personality: 'per', scenario: 'sce', first_mes: 'first', mes_example: 'ex', creator_notes: 'cn', system_prompt: 'sp',
    post_history_instructions: 'phi', alternate_greetings: ['g1', 'g2'], tags: ['t'], creator: 'me',
    character_book: BOOK([ENTRY('hello <user>', { risu_activationPercent: 30 })]),
    ...over,
})

const riskV2 = (withGen = false, over: Json = {}): Json => ({ spec: 'chara_card_v2', spec_version: '2.0', data: DATA({ extensions: { risuai: RISU_EXT(withGen), custom_ext: { a: 1 } }, ...over }) })
const plainV2 = (over: Json = {}): Json => ({ spec: 'chara_card_v2', spec_version: '2.0', data: DATA({ extensions: { custom_ext: { a: 1 } }, ...over }) })
const riskV3 = (withGen = false, over: Json = {}): Json => ({
    spec: 'chara_card_v3', spec_version: '3.0',
    data: DATA({ nickname: 'Annie', group_only_greetings: ['gg'], source: ['src'], creation_date: 11, modification_date: 22, extensions: { risuai: RISU_EXT(withGen), custom_ext: { a: 1 } }, assets: [], ...over }),
})
/** An old (Tavern v1) card with the Pygmalion-free fields and the v2 wrapper's post-history text. */
const oldCard = (over: Json = {}): Json => ({ spec_version: '2.0', data: { name: 'Ann', description: 'desc', personality: 'per', scenario: 'sce', first_mes: 'first', mes_example: 'ex', system_prompt: 'sp', post_history_instructions: 'phi', ...over } })

type Read = { character: character, carriage: CardCarriage }

async function readAs(name: string, data: Uint8Array): Promise<Read> {
    const outcome = await importCharacterFile({ name, data, returnCharacter: true })
    if (outcome.kind !== 'imported' || !outcome.character || !outcome.carriage) {
        throw new Error('the file was not read as a character: ' + JSON.stringify(outcome))
    }
    return { character: outcome.character, carriage: outcome.carriage }
}
const readJson = (card: unknown) => readAs('card.json', bytesOf(card))

/** The JSON the v2 writer produces for a character, as bytes. */
let exporting: Promise<unknown> = Promise.resolve()
async function exportV2(char: character): Promise<Uint8Array> {
    //The writer records into one shared buffer, so two exports never overlap.
    const run = exporting.then(async () => {
        h.exported.length = 0
        const copy = safeStructuredClone(char)
        copy.image ??= 'portrait'
        expect(await exportCharacterCard(copy, 'json', { spec: 'v2' })).toBe(true)
        return new Uint8Array(Buffer.concat(h.exported))
    })
    exporting = run.catch(() => undefined)
    return run
}
const exportV3 = (char: character): Uint8Array => bytesOf(createBaseV3(safeStructuredClone(char)))

/** An export-built card of the given kind: a card maker's card, read, then written back by this build's writer. */
async function exportBuilt(kind: 'v2' | 'v3', source: Json): Promise<Uint8Array> {
    const { character } = await readJson(source)
    return kind === 'v2' ? await exportV2(character) : exportV3(character)
}

/** Installs a card the way an import does: read, then pushed as a slot. */
async function install(data: Uint8Array, name = 'card.json'): Promise<{ slot: character, carriage: CardCarriage }> {
    const { character, carriage } = await readAs(name, data)
    DBState.db.characters.push(character)
    return { slot: DBState.db.characters[DBState.db.characters.length - 1] as character, carriage }
}

/** Every offered section of the carriage: what a sheet ticks by default. */
function allSections(carriage: CardCarriage, incoming: JsonObject): CardUpdateSectionId[] {
    return offeredSections(carriage, incoming).filter((o) => o.offered).map((o) => o.id)
}

function shapeOrThrow(c: character): JsonObject {
    const shape = shapeIncoming(c)
    if (shape === 'unreadable') {
        throw new Error('unreadable incoming')
    }
    return shape
}

function resetWorld(): void {
    h.work.clear()
    h.restoreOpen = false
    h.setCalls = 0
    h.saveFail = null
    h.marks.length = 0
    h.bootWrites = 0
    h.bootAt.length = 0
    h.confirm = true
    h.module = { lorebook: undefined, trigger: [], regex: [] }
    DBState.db = { characters: [], statics: { imports: 0 } } as unknown as Database
    h.lenProbe = () => DBState.db.characters.length
}

/** Nothing was pushed, marked or booted: the state a refusal must leave. */
function expectUntouched(before: number): void {
    expect(DBState.db.characters).toHaveLength(before)
    expect(h.marks).toEqual([])
    expect(h.bootWrites).toBe(0)
}

/** The effective entries of `projectUpdate` over every offered section. */
function effectiveOf(target: character, incoming: JsonObject, carriage: CardCarriage, sections = allSections(carriage, incoming)) {
    return projectUpdate(target, incoming, carriage, sections, clone).entries.filter((e) => e.effective)
}

import { dbWithCharacters, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'

import { decodeRisuSave, encodeRisuSaveLegacy } from 'src/ts/storage/risuSave'

beforeEach(resetWorld)

// The save codec packs strings through the platform Buffer's utf8Write; the app's browser Buffer polyfill lacks it.
type Utf8Writer = { utf8Write?: (value: string, offset?: number, length?: number) => number, write: (value: string, offset: number, length: number, encoding: string) => number }
const bufferProto = Buffer.prototype as unknown as Utf8Writer
const hadUtf8Write = bufferProto.utf8Write !== undefined
beforeAll(() => {
    if (!hadUtf8Write) {
        bufferProto.utf8Write = function (this: Utf8Writer, value, offset = 0, length = Infinity) { return this.write(value, offset, length, 'utf8') }
    }
})
afterAll(() => {
    if (!hadUtf8Write) {
        delete bufferProto.utf8Write
    }
})

const riskV2B = (): Json => riskV2(false, {
    name: 'Ann B', description: 'descB', alternate_greetings: ['g1'], tags: ['t', 'u'],
    character_book: BOOK([ENTRY('hello B')]),
    extensions: { risuai: { ...RISU_EXT(false), additionalText: 'atB' }, custom_ext2: { b: 2 } },
})

/** The two slots an update leaves in the library: the updated card and its Trash snapshot, as the store sees them (plain JSON). */
async function updatedSlots(): Promise<{ slots: Obj[], target: Obj, snapshot: Obj }> {
    resetWorld()
    const { slot } = await install(await exportBuilt('v2', riskV2()))
    const read = await readJson(riskV2B())
    const incoming = shapeOrThrow(read.character)
    const out = applyCardUpdate(slot, slot.chaId, incoming, read.carriage, allSections(read.carriage, incoming), deps())
    expect(out.ok).toBe(true)
    const slots = plain(DBState.db.characters) as unknown as Obj[]
    return { slots, target: slots[0], snapshot: slots[1] }
}

describe('the slots of an update in a .bin', () => {
    // T15b. Compatibility guard: the .bin of a library holding an update's two slots reads back to the same slots, in both
    // encodings by this build's decode. The .bin carries no new key or type, so an upstream reader sees an ordinary character
    // and an ordinary trashed character (reasoning from the shape, not executed here).
    for (const mode of ['noCompression', 'compression'] as const) {
        test(`the updated card and its Trash snapshot read back unchanged from a ${mode} .bin`, async () => {
            const { slots, target } = await updatedSlots()
            const db = dbWithCharacters(slots, { characterOrder: [target.chaId] })
            const decoded = await decodeRisuSave(encodeRisuSaveLegacy(db, mode))
            expect(plain(decoded.characters)).toEqual(slots)
        })
    }
})