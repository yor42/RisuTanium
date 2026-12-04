// @vitest-environment happy-dom

/**
 * The installed shape and the fixed point of "update a card from its file", through the real reader, the real writers
 * and the real open-time normaliser (`characterFormatUpdate`).
 *
 * What runs for real: `characterCards.ts` (reader and the v2 and v3 writers), `characters.ts`, `cardUpdate.ts`. What is
 * replaced: the database module, the stores, asset storage (a content-derived key, so two reads of one file agree),
 * alerts and the dependencies of `characters.ts` that need an app.
 *
 * Producer fixtures: cards are authored as a card maker would, read by the reader, and (for the export-built rows)
 * written back by this build's writers and read again. Targets are the reader's character in the three states a stored
 * character is in: as read, as reloaded from the store (JSON round trip) and as opened (real normaliser).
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
        getDatabase: vi.fn(() => DBState.db), setDatabaseLite: vi.fn(), appVer: 'test', getCharacterByIndex: vi.fn(), getCurrentChat: vi.fn(), saveImage: vi.fn(),
        setCharacterByIndex: vi.fn(() => { h.setCalls++ }),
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
vi.mock(import('src/ts/bootWindow'), async (importOriginal) => ({ ...(await importOriginal()), markBootWrite: vi.fn(() => { h.bootWrites++ }) }))

//#endregion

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

type Json = Record<string, unknown>

const ENTRY = (content: string, extensions: Json = {}): Json => ({
    keys: ['k'], content, extensions, enabled: true, insertion_order: 100, constant: false, name: 'e0', comment: 'e0', case_sensitive: false, use_regex: false,
})

const RISU_EXT = (withGen: boolean): Json => ({
    viewScreen: 'none', customScripts: [], triggerscript: [], sdData: [['a', 'b']], bias: [], utilityBot: false, additionalText: 'at', largePortrait: false,
    ...(withGen ? { newGenData: { prompt: 'p', negative: '', instructions: 'i', emotionInstructions: 'e' } } : {}),
})

/** The fields of a card maker's data block. No `character_version` and no `backgroundHTML`, as most cards in the wild. */
const DATA = (over: Json = {}): Json => ({
    name: 'Ann', description: 'desc', personality: 'per', scenario: 'sce', first_mes: 'first', mes_example: 'ex', creator_notes: 'cn', system_prompt: 'sp',
    post_history_instructions: 'phi', alternate_greetings: ['g1', 'g2'], tags: ['t'], creator: 'me',
    character_book: { extensions: {}, entries: [ENTRY('hello <user>', { risu_activationPercent: 30 })] },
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
async function exportV2(char: character): Promise<Uint8Array> {
    h.exported.length = 0
    const copy = safeStructuredClone(char)
    copy.image ??= 'portrait'
    expect(await exportCharacterCard(copy, 'json', { spec: 'v2' })).toBe(true)
    return new Uint8Array(Buffer.concat(h.exported))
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
    h.uuid = 0
    h.work.clear()
    h.restoreOpen = false
    h.setCalls = 0
    h.marks.length = 0
    h.bootWrites = 0
    h.confirm = true
    h.module = { lorebook: undefined, trigger: [], regex: [] }
    h.exported.length = 0
    DBState.db = { characters: [], statics: { imports: 0 } } as unknown as Database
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

type Row = { id: string, name: string, bytes: () => Promise<Uint8Array> }

const withoutRisuai = (bytes: Uint8Array): Uint8Array => {
    const card = JSON.parse(Buffer.from(bytes).toString('utf-8'))
    delete card.data.extensions.risuai
    return bytesOf(card)
}

const MODULE_ENTRIES = (card: Uint8Array): Uint8Array => fflateZipArchive([['card.json', card, 6], ['module.risum', enc.encode('module'), 6]])

const ROWS: Row[] = [
    { id: 'Risu v2', name: 'card.json', bytes: () => exportBuilt('v2', riskV2()) },
    { id: 'Risu v2 with newGenData', name: 'card.json', bytes: () => exportBuilt('v2', riskV2(true)) },
    { id: 'non-Risu v2', name: 'card.json', bytes: async () => withoutRisuai(await exportBuilt('v2', plainV2())) },
    { id: 'v3 with risuai', name: 'card.json', bytes: () => exportBuilt('v3', riskV3()) },
    { id: 'v3 with risuai and newGenData', name: 'card.json', bytes: () => exportBuilt('v3', riskV3(true)) },
    { id: 'old card', name: 'card.json', bytes: async () => bytesOf(oldCard()) },
    {
        id: 'charx with module',
        name: 'card.charx',
        bytes: async () => {
            h.module = { lorebook: [{ key: 'm', comment: 'm', content: 'module <user>', mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false }], trigger: [{ comment: 't', type: 'start', conditions: [], effect: [], lowLevel: false }], regex: [{ comment: 'r', in: 'a', out: 'b', type: 'editdisplay' }] }
            return MODULE_ENTRIES(withoutRisuai(await exportBuilt('v3', riskV3())))
        },
    },
]

type State = 'raw' | 'reloaded' | 'opened'
const STATES: State[] = ['raw', 'reloaded', 'opened']

/** The reader's character in one of the states a stored character is in; each state is its own copy. */
function targetIn(state: State, read: Read): character {
    const copy = safeStructuredClone(read.character)
    if (state === 'raw') {
        return copy
    }
    const reloaded = plain(copy)
    if (state === 'reloaded') {
        return reloaded
    }
    return toPlainJson(characterFormatUpdate(toPlainJson(reloaded) as unknown as character)) as unknown as character
}

describe('A14: a card installed from a file reads as unchanged against a fresh read of the same file', () => {
    for (const row of ROWS) {
        for (const state of STATES) {
            // T28. Regression reproducer against the mutant bases M58 (no normaliser: the opened row sees lore and
            // backgroundHTML as changed), M58b (raw comparison: the reloaded row), M59 (shape on the incoming side
            // only: the never-opened row), M59c (shape on the live side only) and M60 (defaults instead of the normaliser).
            test(`${row.id}, target ${state}: no effective entry and no summary change`, async () => {
                const bytes = await row.bytes()
                const first = await readAs(row.name, bytes)
                const target = targetIn(state, first)
                const second = await readAs(row.name, bytes)
                const incoming = shapeOrThrow(second.character)
                expect(second.carriage).toEqual(first.carriage)
                const effective = effectiveOf(target, incoming, second.carriage)
                expect(effective.map((e) => e.path.join('.'))).toEqual([])
                expect(summarizeUpdate(target, incoming, second.carriage, clone).anyChange).toBe(false)
            })
        }
    }

    test('the card the rows are built from holds what makes the normaliser matter (fixture guard)', async () => {
        const read = await readJson(riskV2())
        const raw = read.character
        expect(raw.backgroundHTML).toBeUndefined()
        expect(raw.globalLore[0].bookVersion).toBeUndefined()
        const opened = installedShape(raw)
        expect(opened.backgroundHTML).toBe('')
        expect((opened.globalLore as { content: string }[])[0].content).toBe('@@probability 30\nhello {{user}}')
    })
})

describe('installedShape', () => {
    // T29. Compatibility guard: it guards a future non-idempotent normaliser step; it passes before and after.
    test('is idempotent on every carried field of every row', async () => {
        for (const row of ROWS) {
            const incoming = shapeOrThrow((await readAs(row.name, await row.bytes())).character)
            const again = installedShape(incoming as unknown as character)
            const { chats: _a, ...left } = incoming
            const { chats: _b, ...right } = again
            expect(sameJsonValue(left, right), row.id).toBe(true)
        }
    })

    // T30. Compatibility guard (passes before and after): the normaliser on an object writes no slot.
    test('the normaliser given an object writes no slot, so a shape never changes the library', async () => {
        const { character } = await readJson(riskV2())
        DBState.db.characters.push(character)
        const before = JSON.stringify(DBState.db.characters)
        characterFormatUpdate(safeStructuredClone(character))
        installedShape(DBState.db.characters[0] as character)
        shapeIncoming(character)
        expect(h.setCalls).toBe(0)
        expect(JSON.stringify(DBState.db.characters)).toBe(before)
    })

    test('a value that cannot be stored as JSON is unreadable, not a throw', async () => {
        const { character } = await readJson(riskV2())
        ;(character as unknown as Record<string, unknown>).defaultVariables = 10n
        expect(shapeIncoming(character)).toBe('unreadable')
        ;(character as unknown as Record<string, unknown>).defaultVariables = ''
        const lore = character.globalLore[0] as unknown as Record<string, unknown>
        lore.activationPercent = undefined
        lore.content = 5
        expect(shapeIncoming(character)).toBe('unreadable')
    })
})
