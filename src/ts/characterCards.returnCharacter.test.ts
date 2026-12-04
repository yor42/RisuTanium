// @vitest-environment happy-dom

/**
 * `returnCharacter` of `importCharacterFile` on every card route (JSON, PNG spec and tavern, YAML, charx, byaf): the
 * character comes back with its carriage and no slot is added; refusals, failures and declines keep their outcomes.
 *
 * What runs for real: the reader, the PNG scanner, the zip importer, this build's v2 and v3 writers. What is replaced:
 * the database module, stores, asset storage (a content-derived key), alerts, and the module reader of an embedded
 * module. Cards are authored as a card maker writes them; the export-built rows pass through this build's writers.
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

import { createHash } from 'node:crypto'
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

beforeEach(resetWorld)

const sha1 = (data: Uint8Array) => createHash('sha1').update(data).digest('hex')
const count = () => DBState.db.characters.length
const imports = () => (DBState.db as unknown as { statics: { imports: number } }).statics.imports

async function run(name: string, data: Uint8Array, returnCharacter = true) {
    return await importCharacterFile({ name, data, returnCharacter })
}

/** What an ordinary import of the same bytes puts in the library, for comparison with the character handed back. */
async function ordinary(name: string, data: Uint8Array): Promise<Json> {
    const before = count()
    const outcome = await run(name, data, false)
    expect(outcome.kind).toBe('imported')
    const slot = DBState.db.characters[before]
    const { chaId: _c, chats: _h, ...rest } = plain(slot) as unknown as Json
    DBState.db.characters.splice(before, 1)
    return rest
}
const sansIdentity = (c: character): Json => {
    const { chaId: _c, chats: _h, ...rest } = plain(c) as unknown as Json
    return rest
}

function expectHandedBack(outcome: Awaited<ReturnType<typeof run>>, carriage: Partial<CardCarriage>): character {
    expect(outcome.kind).toBe('imported')
    if (outcome.kind !== 'imported') {
        throw new Error('not imported')
    }
    expect(outcome.index).toBeNull()
    expect(outcome.character).toBeDefined()
    expect(outcome.carriage).toMatchObject(carriage)
    expect(count()).toBe(0)
    return outcome.character as character
}

describe('returnCharacter hands the character back on every card route, without a slot', () => {
    // T1. A8. Regression reproducer: against the pre-change reader a JSON v2 or v3 card with `returnCharacter` pushes a
    // slot and returns no character (`index` set, `character` undefined).
    test('a JSON v2 card (export-built) returns the character and its carriage', async () => {
        const bytes = await exportBuilt('v2', riskV2())
        const character = expectHandedBack(await run('card.json', bytes), { format: 'v2', risuExt: true, v3Assets: false, module: false, genData: false })
        expect(sansIdentity(character)).toEqual(await ordinary('card.json', bytes))
    })
    test('a JSON v3 card (export-built) returns the character and its carriage', async () => {
        const bytes = await exportBuilt('v3', riskV3(true))
        const character = expectHandedBack(await run('card.json', bytes), { format: 'v3', risuExt: true, module: false, genData: true })
        expect(sansIdentity(character)).toEqual(await ordinary('card.json', bytes))
    })
    test('a JSON v2 card without a risuai extension carries risuExt false', async () => {
        const card = plainV2()
        expectHandedBack(await run('card.json', bytesOf(card)), { format: 'v2', risuExt: false, genData: false })
    })

    // T2. A8. Regression reproducer: against the pre-change reader these routes push a slot (PNG spec and tavern,
    // YAML and a bare JSON old card), so `index` is a number and `character` is undefined.
    test('a PNG spec card returns the character with its saved portrait', async () => {
        const data = pngOf(riskV2(false, { extensions: { risuai: RISU_EXT(false) } }), 'chara', 9)
        const character = expectHandedBack(await run('card.png', data), { format: 'v2', risuExt: true })
        expect(character.image).toMatch(/^[0-9a-f]{40}$/)
    })
    test('a PNG ccv3 card returns a v3 carriage', async () => {
        const character = expectHandedBack(await run('card.png', pngOf(riskV3(), 'ccv3', 9)), { format: 'v3', risuExt: true })
        expect(character.name).toBe('Ann')
    })
    test('a PNG tavern card returns an old carriage and the saved portrait', async () => {
        const character = expectHandedBack(await run('card.png', pngOf({ name: 'Tav', description: 'd', first_mes: 'hi' }, 'chara', 9)), { format: 'old', risuExt: false, genData: false, module: false })
        expect(character.name).toBe('Tav')
        expect(character.image).toMatch(/^[0-9a-f]{40}$/)
    })
    test('a YAML card returns an old carriage', async () => {
        const character = expectHandedBack(await run('card.yaml', enc.encode('name: Yam\ncontext: ctx\ngreeting: hi\n')), { format: 'old' })
        expect(character.name).toBe('Yam')
        expect(character.firstMessage).toBe('hi')
    })
    test('a bare JSON old card returns an old carriage with its post-history text still in the character', async () => {
        const character = expectHandedBack(await run('card.json', bytesOf(oldCard())), { format: 'old' })
        expect(character.name).toBe('Ann')
        expect(character.postHistoryInstructions).toBe('phi')
    })

    test('a refused file hands back nothing and adds nothing', async () => {
        const outcome = await run('card.json', enc.encode('not json'))
        expect(outcome.kind).toBe('refused')
        expect(count()).toBe(0)
    })
})

describe('charx and byaf', () => {
    const asset = new Uint8Array(300).map((_, i) => (i * 7 + 3) & 0xff)
    const charxCard = (risuai: boolean) => bytesOf({
        spec: 'chara_card_v3', spec_version: '3.0',
        data: DATA({ nickname: 'n', group_only_greetings: [], extensions: risuai ? { risuai: RISU_EXT(false) } : {}, assets: [{ type: 'x-risu-asset', uri: 'embeded://assets/a.bin', name: 'a', ext: 'bin' }] }),
    })
    const charx = (risuai: boolean, module: boolean) => fflateZipArchive([['card.json', charxCard(risuai), 6], ...(module ? [['module.risum', enc.encode('module'), 6] as [string, Uint8Array, 6]] : []), ['assets/a.bin', asset, 6]])
    const MODULE = () => ({
        lorebook: [{ key: 'm', comment: 'm', content: 'module <user>', mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false }],
        trigger: [{ comment: 't', type: 'start', conditions: [], effect: [], lowLevel: false }],
        regex: [{ comment: 'r', in: 'a', out: 'b', type: 'editdisplay' }],
    })

    // T3. Guards the existing charx character return (passes there before) and reproduces the missing carriage (fails on the pre-change reader).
    test('a charx returns the character, its saved asset and the carriage', async () => {
        const character = expectHandedBack(await run('card.charx', charx(true, false)), { format: 'v3', risuExt: true, v3Assets: true, module: false })
        expect(character.additionalAssets.map((a) => a[1])).toEqual([sha1(asset)])
    })
    test('a failing asset save is a failed outcome and adds nothing', async () => {
        h.saveFail = 'disk full'
        const outcome = await run('card.charx', charx(true, false))
        expect(outcome.kind).toBe('failed')
        expect(count()).toBe(0)
    })

    // T2c. A9d. Regression reproducer against the mutant base M40 (carriage read after the charx merge, which gives the
    // card a risuai extension): a charx with an embedded module and no risuai extension carries risuExt false.
    test('a charx with a module and no risuai extension carries risuExt false, module true, and the module content', async () => {
        h.module = MODULE() as unknown as typeof h.module
        const character = expectHandedBack(await run('card.charx', charx(false, true)), { format: 'v3', risuExt: false, module: true, genData: false })
        expect(character.customscript).toEqual(h.module.regex)
        expect(character.triggerscript).toEqual(h.module.trigger)
        expect(character.globalLore.map((l) => l.comment)).toEqual(['m'])
    })
    test('a charx with a module and a risuai extension carries risuExt true', async () => {
        h.module = MODULE() as unknown as typeof h.module
        expectHandedBack(await run('card.charx', charx(true, true)), { format: 'v3', risuExt: true, module: true })
    })

    test('a byaf archive returns a v3 carriage without a risuai extension', async () => {
        const dir = 'characters/c1/'
        const archive = fflateZipArchive([
            ['manifest.json', bytesOf({ schemaVersion: 1, createdAt: '2025-06-12T19:03:56.873Z', author: { name: 'Ann Author' }, characters: [dir + 'character.json'], scenarios: ['scenarios/s1.json'] }), 0],
            [dir + 'images/avatar.png', new Uint8Array(200).map((_, i) => (i * 3) & 0xff), 0],
            [dir + 'character.json', bytesOf({ schemaVersion: 1, id: 'c1', name: 'Annie', displayName: 'Ann', isNSFW: false, persona: 'Persona', createdAt: '2025-06-12T19:03:56.873Z', updatedAt: '2025-06-13T19:03:56.873Z', loreItems: [], images: [{ path: 'images/avatar.png', label: 'avatar' }] }), 0],
            ['scenarios/s1.json', bytesOf({ schemaVersion: 1, title: 't', narrative: 'n', formattingInstructions: '', exampleMessages: [], firstMessages: [{ characterID: 'c1', text: 'Hello' }] }), 0],
        ])
        const character = expectHandedBack(await run('card.byaf', archive), { format: 'v3', risuExt: false, v3Assets: true, module: false, genData: false })
        expect(character.name).toBe('Ann')
    })
})

describe('what stays as it was', () => {
    // T4. Compatibility guard before and after: the low-level-access prompt is kept and a decline ends the read.
    test('a declined low-level-access prompt is a declined outcome with and without returnCharacter', async () => {
        h.confirm = false
        const card = riskV2(false, { extensions: { risuai: { ...RISU_EXT(false), lowLevelAccess: true } } })
        for (const returnCharacter of [true, false]) {
            expect(await run('card.json', bytesOf(card), returnCharacter)).toEqual({ kind: 'declined' })
            expect(count()).toBe(0)
        }
    })

    // T27. A8 counter. Compatibility guard before and after: the import statistics count a returned card as an ordinary
    // import (PNG counts, JSON does not, as for an ordinary import).
    test('the import counter moves as an ordinary import moves it', async () => {
        const png = pngOf(riskV2(), 'chara', 9)
        const json = bytesOf(riskV2())
        const delta = async (name: string, data: Uint8Array, returnCharacter: boolean) => {
            const before = imports()
            await run(name, data, returnCharacter)
            DBState.db.characters.length = 0
            return imports() - before
        }
        expect(await delta('card.png', png, true)).toBe(await delta('card.png', png, false))
        expect(await delta('card.png', png, true)).toBe(1)
        expect(await delta('card.json', json, true)).toBe(await delta('card.json', json, false))
    })
})
