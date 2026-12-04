// @vitest-environment happy-dom

/**
 * The projection of "update a card from its file": which sections and fields a card carries, what counts as changed,
 * the summary a sheet shows, and the portrait pairing, on a plain-object library.
 *
 * What runs for real: the reader, this build's v2 and v3 writers, the open-time normaliser and `cardUpdate.ts`. What is
 * replaced: the database module, stores, asset storage (content-derived keys), alerts and the recorders around the apply.
 * Producer fixtures: cards are authored as a card maker writes them and exported by this build's writers; no equality
 * fixture is a clone of the target.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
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
        saveAsset: vi.fn(async (data: Uint8Array) => createHash('sha1').update(data).digest('hex')),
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

beforeEach(resetWorld)

type StoredLike = { had: boolean, value: unknown }
const snap = (c: character): Json => plain(c) as unknown as Json

/** The card maker's second edition: every section differs from `riskV2()` and a list shrinks. */
const riskV2B = (over: Json = {}): Json => riskV2(false, {
    name: 'Ann B', description: 'descB', alternate_greetings: ['g1'], tags: ['t', 'u'],
    character_book: BOOK([ENTRY('hello B')]),
    extensions: { risuai: { ...RISU_EXT(false), additionalText: 'atB' }, custom_ext2: { b: 2 } },
    ...over,
})

type World = { slot: character, chaId: string, incoming: JsonObject, carriage: CardCarriage, sections: CardUpdateSectionId[] }

async function world(target: () => Promise<Uint8Array>, incoming: () => Promise<Uint8Array>, incomingName = 'card.json', targetName = incomingName): Promise<World> {
    resetWorld()
    const { slot } = await install(await target(), targetName)
    const read = await readAs(incomingName, await incoming())
    const shape = shapeOrThrow(read.character)
    return { slot, chaId: slot.chaId, incoming: shape, carriage: read.carriage, sections: allSections(read.carriage, shape) }
}
const exportedV2 = (source: Json) => () => exportBuilt('v2', source)

const paths = (entries: { path: string[] }[]) => entries.map((e) => e.path.join('.'))
const topLevel = (entries: { path: string[] }[]) => [...new Set(entries.map((e) => e.path[0]))]

describe('which sections a card offers', () => {
    const offers = (c: CardCarriage, shape: JsonObject = {}) => Object.fromEntries(offeredSections(c, shape).map((o) => [o.id, o.offered ? 'yes' : o.reason]))

    test('a Risu v2 card offers every section it can fill; an old card only the old fields, with a reason for the rest', async () => {
        const v2 = await readAs('card.json', await exportBuilt('v2', riskV2()))
        expect(v2.carriage).toEqual({ format: 'v2', risuExt: true, v3Assets: false, module: false, genData: false })
        expect(offers(v2.carriage, shapeOrThrow(v2.character))).toMatchObject({ name: 'yes', lore: 'yes', regex: 'yes', triggers: 'yes', advanced: 'yes', look: 'yes' })
        const old = await readAs('card.json', bytesOf(oldCard()))
        expect(old.carriage).toEqual({ format: 'old', risuExt: false, v3Assets: false, module: false, genData: false })
        expect(offers(old.carriage, shapeOrThrow(old.character))).toEqual({
            name: 'yes', core: 'yes', prompts: 'yes', greetings: 'yes', examples: 'yes', creator: 'yes', lore: 'yes',
            regex: 'format', triggers: 'format', look: 'format', advanced: 'format',
        })
    })
})

describe('the carried-field lists', () => {
    // T13. A9. Regression reproducer against the mutant bases M17 (an old card offers every section) and M63
    // (postHistoryInstructions carried for an old card): the carried list, not only the effective entries.
    test('an old card carries only the old fields and never postHistoryInstructions', async () => {
        const w = await world(exportedV2(riskV2()), async () => bytesOf(oldCard()))
        const entries = projectUpdate(w.slot, w.incoming, w.carriage, CARD_SECTION_IDS, clone).entries
        expect(topLevel(entries).sort()).toEqual(['creator', 'creatorNotes', 'desc', 'exampleMessage', 'firstMessage', 'globalLore', 'loreExt', 'loreSettings', 'name', 'personality', 'scenario', 'systemPrompt', 'tags'])
        expect(paths(entries)).not.toContain('postHistoryInstructions')
        expect(paths(entries)).not.toContain('replaceGlobalNote')
        expect(w.carriage.format).toBe('old')
    })

    test('a v2 card also carries replaceGlobalNote, additionalData and characterVersion; a v3 card nickname and dates', async () => {
        const v2 = await world(exportedV2(riskV2()), exportedV2(riskV2B()))
        const v2Fields = topLevel(projectUpdate(v2.slot, v2.incoming, v2.carriage, CARD_SECTION_IDS, clone).entries)
        expect(v2Fields).toEqual(expect.arrayContaining(['replaceGlobalNote', 'additionalData', 'characterVersion', 'alternateGreetings']))
        expect(v2Fields).not.toContain('nickname')
        const v3 = await world(exportedV2(riskV2()), async () => exportBuilt('v3', riskV3()))
        const v3Fields = topLevel(projectUpdate(v3.slot, v3.incoming, v3.carriage, CARD_SECTION_IDS, clone).entries)
        expect(v3Fields).toEqual(expect.arrayContaining(['nickname', 'group_only_greetings', 'creation_date', 'modification_date', 'source']))
    })

    // T13c. A9c. Regression reproducer against the mutant base M39 (an R field offered without risuai).
    test('an export-built v2 card without its risuai extension offers no RisuAI-only field', async () => {
        const w = await world(exportedV2(riskV2()), async () => withoutRisuaiBytes(await exportBuilt('v2', riskV2B())))
        expect(w.carriage.risuExt).toBe(false)
        const offered = offeredSections(w.carriage, w.incoming)
        for (const id of ['regex', 'triggers', 'advanced', 'look'] as const) {
            const offer = offered.find((o) => o.id === id)
            expect(offer?.offered, id).toBe(false)
            expect(offer?.reason, id).toBe('noRisuSettings')
        }
        const fields = topLevel(projectUpdate(w.slot, w.incoming, w.carriage, CARD_SECTION_IDS, clone).entries)
        for (const f of ['customscript', 'triggerscript', 'lowLevelAccess', 'viewScreen', 'sdData', 'bias', 'lorePlus', 'license', 'extentions']) {
            expect(fields, f).not.toContain(f)
        }
    })
})

const CARD_SECTION_IDS: CardUpdateSectionId[] = ['name', 'core', 'prompts', 'greetings', 'examples', 'creator', 'lore', 'regex', 'triggers', 'look', 'advanced']
const withoutRisuaiBytes = (bytes: Uint8Array): Uint8Array => {
    const card = JSON.parse(Buffer.from(bytes).toString('utf-8'))
    delete card.data.extensions.risuai
    return bytesOf(card)
}

describe('the look section and the portrait', () => {
    const png = (seed: number, extensions: Json = {}) => pngOf(riskV2(false, { extensions: { risuai: RISU_EXT(false), ...extensions } }), 'chara', seed)

    // T13b. A9b. Regression reproducer against the mutant bases M37 (image written without its pngExif entry) and M38 (an image copied though not carried).
    test('a card file with no image keeps the live portrait and its pngExif', async () => {
        const w = await world(exportedV2(riskV2()), exportedV2(riskV2B()))
        w.slot.image = 'classic-portrait-key'
        w.slot.extentions = { ...(w.slot.extentions as Json), pngExif: 'classic-exif' }
        const entries = projectUpdate(w.slot, w.incoming, w.carriage, CARD_SECTION_IDS, clone).entries
        expect(paths(entries)).not.toContain('image')
        expect(paths(entries)).not.toContain('extentions.pngExif')
        const result = applyCardUpdate(w.slot, w.chaId, w.incoming, w.carriage, ['advanced', 'look'], deps())
        expect(result.ok).toBe(true)
        expect(w.slot.image).toBe('classic-portrait-key')
        expect((w.slot.extentions as Json).pngExif).toBe('classic-exif')
    })

    // T13d. A17. Regression reproducer against the mutant base M57 (a pngExif entry without an effective image).
    test('the same PNG on a portrait picked in the classic picker leaves the portrait and its pngExif', async () => {
        const w = await world(async () => png(9), async () => png(9), 'card.png')
        w.slot.extentions = { ...(w.slot.extentions as Json), pngExif: 'classic-exif' }
        const image = w.slot.image
        expect(image).toBeTruthy()
        const incoming = { ...w.incoming, name: 'Other name' }
        const entries = projectUpdate(w.slot, incoming, w.carriage, CARD_SECTION_IDS, clone).entries
        expect(paths(entries.filter((e) => e.effective))).toEqual(['name'])
        expect(paths(entries)).toContain('image')
        expect(paths(entries)).not.toContain('extentions.pngExif')
        expect(applyCardUpdate(w.slot, w.chaId, incoming, w.carriage, CARD_SECTION_IDS, deps()).ok).toBe(true)
        expect(w.slot.image).toBe(image)
        expect((w.slot.extentions as Json).pngExif).toBe('classic-exif')
    })

    test('a different portrait is effective and brings the pngExif entry; imageNew shows only then', async () => {
        const w = await world(async () => png(9), async () => png(5, { pngExif: 'card-exif' }), 'card.png')
        const entries = projectUpdate(w.slot, w.incoming, w.carriage, ['look'], clone).entries
        expect(paths(entries.filter((e) => e.effective))).toEqual(expect.arrayContaining(['image', 'extentions.pngExif']))
        expect(summarizeUpdate(w.slot, w.incoming, w.carriage, clone).imageNew).toBe(true)
        const jsonOnly = await world(exportedV2(riskV2()), exportedV2(riskV2B()))
        expect(summarizeUpdate(jsonOnly.slot, jsonOnly.incoming, jsonOnly.carriage, clone).imageNew).toBe(false)
    })
})

describe('summarizeUpdate and "changed"', () => {
    // T14b. A6b, greetings 5 to 0, name. Regression reproducer against the mutant bases M26 (identical card summarised as
    // changed), M27 (an emptied list not counted), M52 (raw incoming extentions compared) and M54 (key-order-sensitive equality).
    test('the same card file is no change, even with a key only the live card has or reordered object keys', async () => {
        const w = await world(exportedV2(riskV2()), exportedV2(riskV2()))
        ;(w.slot.extentions as Json).risutanium_asset_folders = ['f']
        w.slot.loreExt = { risu_a: true, risu_b: true }
        const incoming: JsonObject = { ...w.incoming, loreExt: { risu_b: true, risu_a: true } }
        const summary = summarizeUpdate(w.slot, incoming, w.carriage, clone)
        expect(summary.anyChange).toBe(false)
        expect(summary.sections.every((s) => !s.changed)).toBe(true)
        expect(summary.nameMismatch).toBe(false)
    })

    test('an emptied list is counted as will-remove, per section', async () => {
        const w = await world(exportedV2(riskV2(false, { alternate_greetings: ['a', 'b', 'c', 'd', 'e'] })), exportedV2(riskV2(false, { alternate_greetings: [] })))
        const summary = summarizeUpdate(w.slot, w.incoming, w.carriage, clone)
        const greetings = summary.sections.find((s) => s.id === 'greetings')
        expect(greetings).toMatchObject({ changed: true, removeCount: 5 })
        expect(summary.greetingsChanged).toBe(true)
        expect(summary.anyChange).toBe(true)
        expect(summary.sections.find((s) => s.id === 'name')?.changed).toBe(false)
    })

    test('a different name warns; the versions read "no version" for a missing or undefined one', async () => {
        const w = await world(exportedV2(riskV2()), async () => bytesOf(riskV2(false, { name: 'Ann B', character_version: '2.0' })))
        const summary = summarizeUpdate(w.slot, w.incoming, w.carriage, clone)
        expect(summary.nameMismatch).toBe(true)
        expect(summary.versionOld).toBe('')
        expect(summary.versionNew).toBe('2.0')
        const old = await world(exportedV2(riskV2()), async () => bytesOf(oldCard()))
        expect(summarizeUpdate(old.slot, old.incoming, old.carriage, clone).versionNew).toBeNull()
    })

    test('a section the card cannot fill is listed as not offered and never changed', async () => {
        const w = await world(exportedV2(riskV2()), async () => bytesOf(oldCard({ name: 'Ann B' })))
        const summary = summarizeUpdate(w.slot, w.incoming, w.carriage, clone)
        const regex = summary.sections.find((s) => s.id === 'regex')
        expect(regex).toMatchObject({ offered: false, changed: false, reason: 'format' })
        expect(summary.nameMismatch).toBe(true)
    })
})

describe('plain-object library', () => {
    // T14g. A10. Regression reproducer against the mutant base M42 (the apply assigns the kept `after` value, which on a
    // plain object is the very object the user then edits).
    test('a lore entry pushed after the update is an edit: Restore refuses', async () => {
        const w = await world(exportedV2(riskV2()), exportedV2(riskV2B()))
        const out = applyCardUpdate(w.slot, w.chaId, w.incoming, w.carriage, w.sections, deps())
        expect(out.ok).toBe(true)
        if (!out.ok) {
            return
        }
        w.slot.globalLore.push({ ...w.slot.globalLore[0], key: 'mine', comment: 'mine' })
        expect(restorePrevious(out.result, { clone })).toEqual({ ok: false, reason: 'editedSince' })
    })

    test('an untouched update is restored on a plain-object library too', async () => {
        const w = await world(exportedV2(riskV2()), exportedV2(riskV2B()))
        const before = snap(w.slot)
        const out = applyCardUpdate(w.slot, w.chaId, w.incoming, w.carriage, w.sections, deps())
        expect(out.ok).toBe(true)
        if (!out.ok) {
            return
        }
        expect(restorePrevious(out.result, { clone })).toEqual({ ok: true })
        expect(snap(w.slot)).toEqual(before)
    })

    test('resolveLiveTarget finds a card by identity and refuses another object with the same chaId', async () => {
        const w = await world(exportedV2(riskV2()), exportedV2(riskV2()))
        expect(resolveLiveTarget(w.slot, w.chaId)).toMatchObject({ ok: true, index: 0 })
        const twin = { ...w.slot } as character
        expect(resolveLiveTarget(twin, w.chaId)).toEqual({ ok: false, reason: 'gone' })
        expect(resolveLiveTarget(w.slot, 'other')).toEqual({ ok: false, reason: 'gone' })
    })
})
