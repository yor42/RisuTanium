// @vitest-environment happy-dom

/**
 * Update a card from its file on a `$state` library (the application's runtime shape): apply, Restore, refusals, the
 * snapshot and the dirty marks, through the real reader and writers, the real normaliser and a rune-backed `DBState`.
 *
 * Why a rune database: a slot read back from the array is the proxy the application holds, so identity (`ref`,
 * `snapshotRef`), in-place writes and the normaliser's `setCharacterByIndex` behave as in the running app. A plain-object
 * database hides all three.
 *
 * What is replaced: the database module, the stores (a `$state` database), asset storage (content-derived keys), alerts,
 * work registrations, the restore gate and the save-mark and boot-window recorders. Reader, writers, normaliser and
 * `cardUpdate.ts` are real. Cards are authored as a card maker writes them and exported by this build's writers.
 */

import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

//#region module mocks

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: { characters: [], statics: { imports: 0 } } as unknown as Database })
    return {
        DBState: state, SettingsMenuIndex: writable(0), ShowRealmFrameStore: writable(false), selectedCharID: writable(-1), settingsOpen: writable(false),
        OpenRealmStore: writable(false), CharEmotion: writable({}),
    } as unknown as typeof import('src/ts/stores.svelte')
})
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

/** The library as bits, bigint-safe: a write to any card or slot changes it. */
const libraryBits = (): string => JSON.stringify(DBState.db.characters, (_key, value) => typeof value === 'bigint' ? `bigint:${value}` : value)
let libraryBefore: string | undefined

/** Records the library right before an apply attempt; `expectUntouched` compares against it. */
function recordLibrary(): void {
    libraryBefore = libraryBits()
}

/** Nothing was written, pushed, marked or booted: the state a refusal must leave. */
function expectUntouched(before: number): void {
    expect(libraryBefore).toBeDefined()
    expect(libraryBits()).toBe(libraryBefore)
    expect(DBState.db.characters).toHaveLength(before)
    expect(h.marks).toEqual([])
    expect(h.bootWrites).toBe(0)
}

/** The effective entries of `projectUpdate` over every offered section. */
function effectiveOf(target: character, incoming: JsonObject, carriage: CardCarriage, sections = allSections(carriage, incoming)) {
    return projectUpdate(target, incoming, carriage, sections, clone).entries.filter((e) => e.effective)
}

beforeEach(resetWorld)
afterEach(() => { flushSync() })

type Applied = Extract<ReturnType<typeof applyCardUpdate>, { ok: true }>['result']
type StoredLike = { had: boolean, value: unknown }

/** The card maker's second edition: every section differs from `riskV2()` and a list shrinks. */
const riskV2B = (over: Json = {}): Json => riskV2(false, {
    name: 'Ann B', description: 'descB', alternate_greetings: ['g1'], tags: ['t', 'u'],
    character_book: BOOK([ENTRY('hello B')]),
    extensions: { risuai: { ...RISU_EXT(false), additionalText: 'atB', customScripts: [{ comment: 'c', in: 'a', out: 'b', type: 'editdisplay', flag: 'g' }] }, custom_ext2: { b: 2 } },
    ...over,
})

type World = { slot: character, chaId: string, incoming: JsonObject, carriage: CardCarriage, sections: CardUpdateSectionId[] }

/** A target installed from one card file and the incoming read of another. */
async function world(target: Uint8Array | Promise<Uint8Array>, incoming: Uint8Array | Promise<Uint8Array>, incomingName = 'card.json'): Promise<World> {
    resetWorld()
    const { slot } = await install(await target)
    const read = await readAs(incomingName, await incoming)
    const shape = shapeOrThrow(read.character)
    return { slot, chaId: slot.chaId, incoming: shape, carriage: read.carriage, sections: allSections(read.carriage, shape) }
}
const standard = () => world(exportBuilt('v2', riskV2()), exportBuilt('v2', riskV2B()))

function applyWith(w: World, sections: readonly CardUpdateSectionId[] = w.sections, d: CardUpdateDeps = deps()) {
    recordLibrary()
    return applyCardUpdate(w.slot, w.chaId, w.incoming, w.carriage, sections, d)
}
function applied(w: World, sections?: readonly CardUpdateSectionId[]): Applied {
    const out = applyWith(w, sections)
    if (!out.ok) {
        throw new Error('the update was refused: ' + ('reason' in out ? out.reason : ''))
    }
    return out.result
}
const restore = (r: Applied) => restorePrevious(r, { clone })

function at(root: unknown, path: readonly string[]): StoredLike {
    let node: unknown = root
    for (const key of path) {
        if (typeof node !== 'object' || node === null || !Object.hasOwn(node, key)) {
            return { had: false, value: undefined }
        }
        node = (node as Json)[key]
    }
    return { had: true, value: node }
}

/** `before` with exactly the given entries written: what the update may change and nothing else. */
function withEntries(before: Json, entries: { path: string[], after: StoredLike }[]): Json {
    const out = plain(before)
    for (const e of entries) {
        const holder = e.path.length === 1 ? out : ((out[e.path[0]] ??= {}) as Json)
        const key = e.path[e.path.length - 1]
        if (e.after.had) {
            holder[key] = plain(e.after.value)
        } else {
            delete holder[key]
        }
    }
    return out
}

const snap = (c: character): Json => plain(c) as unknown as Json

describe('applyCardUpdate: the write', () => {
    // T5. A1/I2. Regression reproducer against the mutant bases M1 (assign everything), M3 (a never-written field
    // written), M36 (`extentions` written wholesale), M45 (triggers without lowLevelAccess), M56 (stale card keys kept).
    test('every offered section writes its entries and nothing else, the sentinels stay, a stale card key goes', async () => {
        const w = await standard()
        const slot = w.slot as character & Record<string, unknown>
        slot.private = true
        slot.notes = 'N'
        slot.lowLevelAccess = true
        slot.chats[0].note = 'chat note'
        ;(slot.extentions as Json).risutanium_asset_folders = ['f']
        ;(slot.extentions as Json).moduleNoneImage = 'stale'
        const before = snap(slot)
        const projected = projectUpdate(slot, w.incoming, w.carriage, w.sections, clone).entries.filter((e) => e.effective)
        const result = applied(w)
        const after = snap(slot)
        for (const entry of projected) {
            expect(sameStored(at(after, entry.path), entry.after), entry.path.join('.')).toBe(true)
        }
        expect(after).toEqual(withEntries(before, result.entries))
        expect(after.private).toBe(true)
        expect(after.notes).toBe('N')
        expect((after.chats as Json[])[0].note).toBe('chat note')
        expect((after.extentions as Json).risutanium_asset_folders).toEqual(['f'])
        expect(after.extentions).not.toHaveProperty('moduleNoneImage')
        expect(after.extentions).not.toHaveProperty('custom_ext')
        expect(after.extentions).toHaveProperty('custom_ext2')
        expect(after.lowLevelAccess).toBe(false)
        expect(after.name).toBe('Ann B')
    })

    test('a card without a book empties the lore and leaves the lore settings absent', async () => {
        const w = await world(exportBuilt('v2', riskV2()), readJson(riskV2(false, { character_book: undefined })).then(async (r) => exportV2(r.character)))
        expect(w.slot.loreSettings).toBeDefined()
        const result = applied(w, ['lore'])
        expect(snap(w.slot).globalLore).toEqual([])
        expect(Object.hasOwn(snap(w.slot), 'loreSettings')).toBe(false)
        expect(result.entries.map((e) => e.path[0])).toContain('loreSettings')
    })

    // T6. A2. Regression reproducer against the mutant base M2 (selection ignored).
    test('a subset writes only its sections', async () => {
        const w = await standard()
        const before = snap(w.slot)
        const result = applied(w, ['name'])
        expect(snap(w.slot)).toEqual(withEntries(before, result.entries))
        expect(result.entries.map((e) => e.path.join('.'))).toEqual(['name'])
        expect(w.slot.name).toBe('Ann B')
        expect(w.slot.desc).toBe('desc')
        expect(result.sectionCount).toBe(1)
    })

    // T7. A3. Regression reproducer against the mutant bases M4 (target not marked) and M5 (no boot mark before the push).
    test('marks the target and the snapshot for save, and the boot window before the push', async () => {
        const w = await standard()
        const result = applied(w)
        expect(h.marks.sort()).toEqual([w.chaId, result.snapshotChaId].sort())
        expect(h.bootWrites).toBe(1)
        expect(h.bootAt).toEqual([1])
    })

    // T8. A4. Regression reproducer against the mutant bases M8 (no snapshot), M9 (shallow snapshot), M10 (target chaId
    // reused), M24 (not in Trash), M48 (carries chats), M55 (result keeps the raw pushed snapshot).
    test('the snapshot is the old card without chats, in Trash, sharing nothing with the card', async () => {
        const w = await standard()
        const slot = w.slot
        slot.chats.push({ id: 'cold', message: [{ role: 'char', data: 'COLDSTORAGE pointer', time: 1 }], note: '', name: 'Chat 2', localLore: [] })
        const before = snap(slot)
        let cloneCalls = 0
        const spy: CardUpdateClone = (value) => { cloneCalls++; return clone(value) }
        const out = applyWith(w, w.sections, { ...deps(), clone: spy })
        if (!out.ok) {
            throw new Error('refused: ' + ('reason' in out ? out.reason : ''))
        }
        const result = out.result
        expect(cloneCalls).toBeGreaterThan(0)
        const snapshot = DBState.db.characters[1] as character
        expect(DBState.db.characters).toHaveLength(2)
        expect(result.snapshotRef).toBe(snapshot)
        expect(snapshot.chaId).not.toBe(w.chaId)
        expect(snapshot.chaId).toBe(result.snapshotChaId)
        expect(snapshot.name).toBe('Ann')
        expect(snapshot.trashTime).toBe(5_000)
        expect(result.trashedAt).toBe(5_000)
        expect(snapshot.chats).toHaveLength(1)
        expect(snapshot.chats[0].message).toEqual([])
        expect(snapshot.chatPage).toBe(0)
        expect(snapshot.chatFolders).toEqual([])
        const { chats: _c, chaId: _i, trashTime: _t, chatPage: _p, chatFolders: _f, ...rest } = snap(snapshot)
        const { chats: _c2, chaId: _i2, chatPage: _p2, chatFolders: _f2, ...beforeRest } = before
        expect(rest).toEqual({ ...beforeRest })
        expect(snapshot.globalLore).not.toBe(slot.globalLore)
        expect(snapshot.globalLore[0]).not.toBe(slot.globalLore[0])
        snapshot.globalLore[0].content = 'changed in the snapshot'
        expect(slot.globalLore[0].content).toBe('hello B')
        expect(slot.chats).toHaveLength(2)
        expect(snap(slot).chats).toEqual(before.chats)
        expect(Object.keys(DBState.db).includes('characterOrder')).toBe(false)
    })

    // T9. A5. Regression reproducer against the mutant bases M11 (no clamp) and M12 (chat fmIndex rewritten).
    test('an index past the new greeting list is clamped on the card, never on the chats', async () => {
        const w = await world(exportBuilt('v2', riskV2(false, { alternate_greetings: ['a', 'b', 'c'] })), exportBuilt('v2', riskV2(false, { alternate_greetings: ['a'] })))
        w.slot.firstMsgIndex = 2
        w.slot.chats[0].fmIndex = 2
        const result = applied(w)
        expect(w.slot.firstMsgIndex).toBe(-1)
        expect(w.slot.chats[0].fmIndex).toBe(2)
        expect(result.entries.map((e) => e.path.join('.'))).toContain('firstMsgIndex')
        expect(w.slot.alternateGreetings).toEqual(['a'])
    })

    // T10. I1. Regression reproducer against the mutant base M13 (delete and reimport).
    test('the card keeps its object, index, chaId and its group membership', async () => {
        const w = await standard()
        const group = { type: 'group', chaId: 'g1', name: 'G', characters: [w.chaId], chats: [], chatPage: 0 } as unknown as character
        DBState.db.characters.push(group)
        const groupSlot = DBState.db.characters[1]
        applied(w)
        expect(DBState.db.characters[0]).toBe(w.slot)
        expect(DBState.db.characters.indexOf(w.slot)).toBe(0)
        expect(w.slot.chaId).toBe(w.chaId)
        expect(DBState.db.characters[1]).toBe(groupSlot)
        expect((groupSlot as unknown as { characters: string[] }).characters).toEqual([w.chaId])
    })
})

describe('applyCardUpdate: refusals write, push and mark nothing', () => {
    const refused = (out: ReturnType<typeof applyCardUpdate>, reason: string, length = 1) => {
        expect(out).toEqual({ ok: false, reason })
        expectUntouched(length)
    }

    // T11. A6. Regression reproducer against the mutant bases M7 (stub accepted) and M22 (guards at sheet time only).
    test('running work on the card is refused', async () => {
        const w = await standard()
        h.work.add(w.chaId)
        refused(applyWith(w), 'work')
    })
    test('an archived stub is refused', async () => {
        const w = await standard()
        ;(w.slot as unknown as Json).coldstorage = 'u'
        refused(applyWith(w), 'stub')
    })
    // T11b. Regression reproducer against the mutant base M25 (listing-group work not refused).
    test('running work on a group that lists the card is refused, work on the card alone does not matter here', async () => {
        const w = await standard()
        DBState.db.characters.push({ type: 'group', chaId: 'g1', name: 'G', characters: [w.chaId], chats: [], chatPage: 0 } as unknown as character)
        h.work.add('g1')
        refused(applyWith(w), 'groupWork', 2)
    })
    // T11c. Regression reproducer against the mutant base M35 (target found by chaId alone).
    test('a slot swapped for another with the same chaId, or removed, is gone', async () => {
        const w = await standard()
        const twin = { ...snap(w.slot), chaId: w.chaId } as unknown as character
        DBState.db.characters[0] = twin
        refused(applyWith(w), 'gone')
        DBState.db.characters.splice(0, 1)
        refused(applyWith(w), 'gone', 0)
    })
    // T11d, T11e, T11f, T11g. Regression reproducers against the mutants M21, M21, M67 and M68.
    test('a trashed card is refused', async () => {
        const w = await standard()
        w.slot.trashTime = 10
        refused(applyWith(w), 'trashed')
    })
    test('a group is refused', async () => {
        const w = await standard()
        const group = { type: 'group', chaId: 'g1', name: 'G', characters: [], chats: [], chatPage: 0 } as unknown as character
        DBState.db.characters.push(group)
        const slot = DBState.db.characters[1] as character
        recordLibrary()
        expect(applyCardUpdate(slot, 'g1', w.incoming, w.carriage, w.sections, deps())).toEqual({ ok: false, reason: 'group' })
        expectUntouched(2)
    })
    test('an open backup restore is refused', async () => {
        const w = await standard()
        h.restoreOpen = true
        refused(applyWith(w), 'restore')
    })
    test('an empty selection is refused before anything is pushed', async () => {
        const w = await standard()
        refused(applyWith(w, []), 'nothingSelected')
    })

    // T12. A7. Regression reproducer against the mutant bases M14 (a clone after the first write) and M64 (live shape after the push).
    test('a clone that throws before any write leaves the library as it was', async () => {
        const w = await standard()
        const before = JSON.stringify(DBState.db.characters)
        const out = applyWith(w, w.sections, { ...deps(), clone: () => { throw new Error('no clone') } })
        refused(out, 'unreadable')
        expect(JSON.stringify(DBState.db.characters)).toBe(before)
    })
    test('a clone that throws on its last call, the snapshot, still writes nothing', async () => {
        const counted = await standard()
        let calls = 0
        applyWith(counted, counted.sections, { ...deps(), clone: (v) => { calls++; return clone(v) } })
        expect(calls).toBeGreaterThan(2)
        const w = await standard()
        const before = JSON.stringify(DBState.db.characters)
        let seen = 0
        const out = applyWith(w, w.sections, { ...deps(), clone: (v) => { if (++seen === calls) { throw new Error('late clone') } return clone(v) } })
        refused(out, 'unreadable')
        expect(JSON.stringify(DBState.db.characters)).toBe(before)
    })
    test('a live value that cannot be stored as JSON is unreadable and writes nothing', async () => {
        const w = await standard()
        ;(w.slot as unknown as Json).defaultVariables = 10n
        refused(applyWith(w), 'unreadable')
    })
})

describe('applyCardUpdate: kept values of a card the sheet would offer', () => {
    // T13e. A9e. Regression reproducer against the mutant base M66 (newGenData carried without the card holding it).
    test('a Risu card without newGenData leaves the user newGenData, a card with it replaces it', async () => {
        const target = () => exportBuilt('v2', riskV2(false, { extensions: { risuai: { ...RISU_EXT(false), viewScreen: 'emotion' } } }))
        const without = await world(target(), exportBuilt('v2', riskV2(false, { extensions: { risuai: { ...RISU_EXT(false), viewScreen: 'imggen' } } })))
        without.slot.newGenData = { prompt: '', negative: '', instructions: '', emotionInstructions: 'mine' }
        const mine = snap(without.slot).newGenData
        const result = applied(without)
        expect(without.carriage.genData).toBe(false)
        expect(result.entries.map((e) => e.path[0])).toContain('viewScreen')
        expect(result.entries.map((e) => e.path[0])).not.toContain('newGenData')
        expect(snap(without.slot).newGenData).toEqual(mine)
        expect(without.slot.viewScreen).toBe('imggen')

        const withGen = await world(target(), exportBuilt('v2', riskV2(true, { extensions: { risuai: { ...RISU_EXT(true), viewScreen: 'imggen' } } })))
        withGen.slot.newGenData = { prompt: '', negative: '', instructions: '', emotionInstructions: 'mine' }
        expect(withGen.carriage.genData).toBe(true)
        const second = applied(withGen)
        expect(second.entries.map((e) => e.path[0])).toContain('newGenData')
        expect(snap(withGen.slot).newGenData).toEqual(withGen.incoming.newGenData)
    })
})

describe('restorePrevious', () => {
    // T14. A10. Regression reproducer against the mutant bases M18 (no editedSince check), M19 (target not marked),
    // M47 (a snapshot restored from Trash accepted) and M55 (raw snapshot slot kept).
    test('an untouched update is restored to the bit', async () => {
        const w = await standard()
        const before = snap(w.slot)
        const result = applied(w)
        h.marks.length = 0
        expect(restore(result)).toEqual({ ok: true })
        expect(snap(w.slot)).toEqual(before)
        expect(h.marks).toEqual([w.chaId])
        expect(DBState.db.characters[1]).toBe(result.snapshotRef)
        expect(DBState.db.characters[1].trashTime).toBe(5_000)
    })
    test('a field reassigned since is refused and nothing is written', async () => {
        const w = await standard()
        const result = applied(w)
        w.slot.name = 'edited'
        const frozen = snap(w.slot)
        h.marks.length = 0
        expect(restore(result)).toEqual({ ok: false, reason: 'editedSince' })
        expect(snap(w.slot)).toEqual(frozen)
        expect(h.marks).toEqual([])
    })
    test('a lore entry pushed since is refused', async () => {
        const w = await standard()
        const result = applied(w)
        w.slot.globalLore.push({ ...w.slot.globalLore[0], key: 'mine', comment: 'mine' })
        expect(restore(result)).toEqual({ ok: false, reason: 'editedSince' })
    })
    test('an untouched update on a card the user opened since still restores (rune slot, real normaliser)', async () => {
        const w = await standard()
        const result = applied(w)
        const index = DBState.db.characters.indexOf(w.slot)
        characterFormatUpdate(index)
        expect(restore(result)).toEqual({ ok: true })
    })
    test('a snapshot restored from Trash, or removed, ends the restore', async () => {
        const w = await standard()
        const result = applied(w)
        result.snapshotRef.trashTime = undefined
        expect(restore(result)).toEqual({ ok: false, reason: 'snapshotGone' })
        result.snapshotRef.trashTime = 5_000
        DBState.db.characters.splice(1, 1)
        expect(restore(result)).toEqual({ ok: false, reason: 'snapshotGone' })
    })

    // T14c. A10 guards. Regression reproducer against the mutant base M41 (no target resolution on Restore).
    const guards: [string, (w: World, r: Applied) => void, string][] = [
        ['swap', (w) => { DBState.db.characters[0] = { ...snap(w.slot), chaId: w.chaId } as unknown as character }, 'gone'],
        ['stub', (w) => { (w.slot as unknown as Json).coldstorage = 'u' }, 'stub'],
        ['trash', (w) => { w.slot.trashTime = 9 }, 'trashed'],
        ['work', (w) => { h.work.add(w.chaId) }, 'work'],
        ['group work', (w) => { DBState.db.characters.push({ type: 'group', chaId: 'g1', name: 'G', characters: [w.chaId], chats: [], chatPage: 0 } as unknown as character); h.work.add('g1') }, 'groupWork'],
        ['open restore', () => { h.restoreOpen = true }, 'restore'],
    ]
    for (const [label, disturb, reason] of guards) {
        test(`Restore refuses while the target is ${label}`, async () => {
            const w = await standard()
            const result = applied(w)
            h.marks.length = 0
            disturb(w, result)
            const frozen = JSON.stringify(DBState.db.characters)
            expect(restore(result)).toEqual({ ok: false, reason })
            expect(JSON.stringify(DBState.db.characters)).toBe(frozen)
            expect(h.marks).toEqual([])
        })
    }

    // T14d. A10 clamp. Regression reproducer against the mutant base M43 (clamp not a projection entry).
    test('Restore puts the clamped index back and refuses a clamp the user changed', async () => {
        const make = () => world(exportBuilt('v2', riskV2(false, { alternate_greetings: ['a', 'b', 'c'] })), exportBuilt('v2', riskV2(false, { alternate_greetings: ['a'] })))
        const w = await make()
        w.slot.firstMsgIndex = 2
        const result = applied(w)
        expect(w.slot.firstMsgIndex).toBe(-1)
        expect(restore(result)).toEqual({ ok: true })
        expect(w.slot.firstMsgIndex).toBe(2)
        expect(w.slot.alternateGreetings).toEqual(['a', 'b', 'c'])
        const again = await make()
        again.slot.firstMsgIndex = 2
        const second = applied(again)
        again.slot.firstMsgIndex = 0
        expect(restore(second)).toEqual({ ok: false, reason: 'editedSince' })
    })

    // G5. Regression reproducer against the mutant base M11 at its boundary: an index equal to the new list length is out of range too.
    test('an index equal to the new greeting count is clamped, one below it is kept', async () => {
        const make = () => world(exportBuilt('v2', riskV2(false, { alternate_greetings: ['a', 'b', 'c'] })), exportBuilt('v2', riskV2(false, { alternate_greetings: ['a', 'b'] })))
        const edge = await make()
        edge.slot.firstMsgIndex = 2
        applied(edge)
        expect(edge.slot.alternateGreetings).toEqual(['a', 'b'])
        expect(edge.slot.firstMsgIndex).toBe(-1)
        const inside = await make()
        inside.slot.firstMsgIndex = 1
        applied(inside)
        expect(inside.slot.firstMsgIndex).toBe(1)
    })

    // G7. Regression reproducer: a field that held null is put back as null, not deleted.
    test('Restore puts back a field that held null as null', async () => {
        const w = await standard()
        ;(w.slot as unknown as Json).additionalText = null
        const result = applied(w, ['advanced'])
        expect(result.entries.map((e) => e.path.join('.'))).toContain('additionalText')
        expect(w.slot.additionalText).toBe('atB')
        expect(restore(result)).toEqual({ ok: true })
        expect(Object.hasOwn(w.slot, 'additionalText')).toBe(true)
        expect((w.slot as unknown as Json).additionalText).toBeNull()
    })
})

describe('the portrait and its pngExif', () => {
    const png = (extensions: Json, seed: number) => pngOf(riskV2(false, { extensions: { risuai: RISU_EXT(false), ...extensions } }), 'chara', seed)

    async function portrait(extensions: Json, extentions: Json | undefined) {
        const w = await world(exportBuilt('v2', riskV2()), png(extensions, 9), 'card.png')
        w.slot.image = 'classic-portrait-key'
        if (extentions === undefined) {
            delete (w.slot as unknown as Json).extentions
        } else {
            w.slot.extentions = extentions
        }
        return w
    }

    // T14e. A10b. Regression reproducer against the mutant bases M49 (nested paths skipped on Restore) and M50.
    test('a new portrait takes the card pngExif with it, and Restore brings both back', async () => {
        const w = await portrait({ pngExif: 'card-exif' }, { pngExif: 'classic-exif', mine: 1 })
        const result = applied(w, ['look'])
        expect(w.slot.image).not.toBe('classic-portrait-key')
        expect((w.slot.extentions as Json).pngExif).toBe('card-exif')
        expect(restore(result)).toEqual({ ok: true })
        expect(w.slot.image).toBe('classic-portrait-key')
        expect(w.slot.extentions).toEqual({ pngExif: 'classic-exif', mine: 1 })
    })
    // T14f. A10b. Regression reproducer against the mutant bases M50 (undefined assigned for a field that was absent) and M51 (a created parent left).
    test('a card without pngExif removes the old one, and Restore puts it back', async () => {
        const w = await portrait({}, { pngExif: 'classic-exif' })
        const result = applied(w, ['look'])
        expect(w.slot.extentions).not.toHaveProperty('pngExif')
        expect(restore(result)).toEqual({ ok: true })
        expect((w.slot.extentions as Json).pngExif).toBe('classic-exif')
    })
    test('a card with pngExif on a card without extentions creates it, and Restore leaves it absent', async () => {
        const w = await portrait({ pngExif: 'card-exif' }, undefined)
        const result = applied(w, ['look'])
        expect(w.slot.extentions).toEqual({ pngExif: 'card-exif' })
        expect(restore(result)).toEqual({ ok: true })
        expect(Object.hasOwn(w.slot, 'extentions')).toBe(false)
        expect(w.slot.extentions).toBeUndefined()
    })
    // G6. Regression reproducer: a parent that was not an object (null, an array) is put back as it was after the update created `{}`.
    for (const [label, parent] of [['null', null], ['an array', ['x']]] as const) {
        test(`Restore puts back an extentions that was ${label}`, async () => {
            const w = await portrait({ pngExif: 'card-exif' }, undefined)
            ;(w.slot as unknown as Json).extentions = parent
            const result = applied(w, ['look'])
            expect(w.slot.extentions).toEqual({ pngExif: 'card-exif' })
            expect(restore(result)).toEqual({ ok: true })
            expect(Object.hasOwn(w.slot, 'extentions')).toBe(true)
            expect(snap(w.slot).extentions).toEqual(parent)
        })
    }
})

describe('what the reader writes and the open-time normaliser leaves alone', () => {
    // T14b2. A6b via apply. Regression reproducer against the mutant base M52 (raw incoming extentions compared).
    test('a key only the live card has and a reordered object are no change, and nothing is marked', async () => {
        const w = await world(exportBuilt('v2', riskV2()), exportBuilt('v2', riskV2()))
        ;(w.slot.extentions as Json).risutanium_asset_folders = ['f']
        w.slot.loreExt = { risu_a: true, risu_b: true }
        const incoming = { ...w.incoming, loreExt: { risu_b: true, risu_a: true } }
        recordLibrary()
        const out = applyCardUpdate(w.slot, w.chaId, incoming, w.carriage, w.sections, deps())
        expect(out).toEqual({ ok: false, reason: 'noChange' })
        expectUntouched(1)
    })

    // T28b. A14 via apply. Regression reproducer against the mutant bases M58 and M59.
    test('a target the user opened since the install reads as no change', async () => {
        const bytes = await exportBuilt('v2', riskV2())
        resetWorld()
        const first = await readAs('card.json', bytes)
        DBState.db.characters.push(toPlainJson(characterFormatUpdate(toPlainJson(first.character) as unknown as character)) as unknown as character)
        const slot = DBState.db.characters[0] as character
        const second = await readAs('card.json', bytes)
        const incoming = shapeOrThrow(second.character)
        recordLibrary()
        const out = applyCardUpdate(slot, slot.chaId, incoming, second.carriage, allSections(second.carriage, incoming), deps())
        expect(out).toEqual({ ok: false, reason: 'noChange' })
        expectUntouched(1)
    })

    // T31. A15 and I10. Regression reproducer against the mutant base M61 (the unshaped incoming written): the written
    // lore entries are a fixed point of the next open, asserted directly, and Restore after the open is `ok`.
    test('the next open leaves the written raw values unchanged, and Restore still succeeds', async () => {
        const w = await world(exportBuilt('v2', riskV2()), exportBuilt('v2', riskV2(false, { character_book: BOOK([ENTRY('hello <user>', { risu_activationPercent: 30 }), ENTRY('second <char>')]) })))
        const result = applied(w)
        const paths = result.entries.map((e) => e.path)
        const written = paths.map((p) => at(snap(w.slot), p))
        const index = DBState.db.characters.indexOf(w.slot)
        characterFormatUpdate(index)
        expect(paths.map((p) => at(snap(w.slot), p))).toEqual(written)
        expect(restore(result)).toEqual({ ok: true })
    })
    test('the same holds for a card whose book has no backgroundHTML or version (the fields the normaliser fills)', async () => {
        const w = await world(exportBuilt('v2', riskV2()), readJson(riskV2B()).then((r) => exportV2(r.character)))
        const result = applied(w)
        const written = result.entries.map((e) => at(snap(w.slot), e.path))
        characterFormatUpdate(DBState.db.characters.indexOf(w.slot))
        expect(result.entries.map((e) => at(snap(w.slot), e.path))).toEqual(written)
    })

    // T32. A16. Regression reproducer against the mutant base M63 (post-history instructions carried for an old card).
    test('an old card with post-history instructions changes no chat note and no postHistoryInstructions', async () => {
        const w = await world(exportBuilt('v2', riskV2()), bytesOf(oldCard()))
        w.slot.chats[0].note = 'n'
        expect(w.slot.postHistoryInstructions).toBe('')
        const before = { notes: snap(w.slot).chats as Json[], phi: w.slot.postHistoryInstructions }
        const result = applied(w)
        expect(result.entries.map((e) => e.path[0])).not.toContain('postHistoryInstructions')
        characterFormatUpdate(DBState.db.characters.indexOf(w.slot))
        expect((snap(w.slot).chats as Json[]).map((c) => c.note)).toEqual(before.notes.map((c) => c.note))
        expect(w.slot.postHistoryInstructions).toBe(before.phi)
    })
})
