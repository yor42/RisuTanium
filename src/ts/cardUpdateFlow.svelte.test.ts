// @vitest-environment happy-dom

/**
 * The flow of "Update from file" (`runCardUpdate`) end to end on a `$state` library: real reader on card files built the
 * way card makers and this build's writers produce them, real `runImportBatch`, real `cardUpdate.ts` engine and real
 * `CardUpdateSheet.svelte`. The sheet's rows are the real `summarizeUpdate` of real cards, so what a user would be offered
 * for a card shape is asserted here, and the applied update and Restore are checked on the slot the application holds.
 *
 * Labels: (RR) a regression reproducer against the named mutant (the files are new, so no earlier build exists to run
 * them against; each RR was broken by a scratch mutant and failed, see the stage report); (CG) a compatibility guard.
 *
 * MOCKED: the database module, the stores (a `$state` database), asset storage (content-derived keys), alerts, work
 * registrations, the restore gate, the save-mark and boot-window recorders, `getCharImage` and the toast post
 * (`postUndoToast`, recorded). A card is authored, read by the real reader and written back by the real v2/v3 writers.
 * One fixture is edited after the install, not producer-built: the emotion and additional asset lists of a v3 target
 * (`ccAssets` ships through the charx route, which has its own tests).
 */

import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

//#region module mocks

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: { characters: [], statics: { imports: 0 } } as unknown as Database })
    return {
        DBState: state, SettingsMenuIndex: writable(0), ShowRealmFrameStore: writable(false), selectedCharID: writable(-1), settingsOpen: writable(false),
        OpenRealmStore: writable(false), CharEmotion: writable({}), alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})
const h = vi.hoisted(() => ({
    uuid: 0,
    work: new Set<string>(),
    restoreOpen: false,
    marks: [] as string[],
    exported: [] as Uint8Array[],
    normal: [] as string[],
    toasts: [] as unknown[],
    summarizeCalls: 0,
}))

vi.mock('uuid', () => ({ v4: () => `uuid-${++h.uuid}` }))
vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: false }) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/upstreamAgreement'), () => ({ askUpstreamAgreement: vi.fn(async () => true), isUpstreamAccepted: vi.fn(() => true), publishUpstreamAccepted: vi.fn() }) as unknown as typeof import('src/ts/upstreamAgreement'))
vi.mock(import('src/ts/alert'), () => ({
    alertCardExport: vi.fn(), alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertMd: vi.fn(), alertNormal: vi.fn((msg: string) => { h.normal.push(msg) }),
    alertClear: vi.fn(), alertAddCharacter: vi.fn(), alertSelect: vi.fn(), alertStore: writable({ type: 'none', msg: '' }), alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    return {
        defaultSdDataFunc: vi.fn(() => ({})), setDatabase: vi.fn(), importPreset: vi.fn(), setCurrentCharacter: vi.fn(), getCurrentCharacter: vi.fn(),
        getDatabase: vi.fn(() => DBState.db), setDatabaseLite: vi.fn(), appVer: 'test', getCharacterByIndex: vi.fn((i: number) => DBState.db.characters[i]), getCurrentChat: vi.fn(), saveImage: vi.fn(),
        setCharacterByIndex: vi.fn((i: number, c: unknown) => { DBState.db.characters[i] = c as never }),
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
        saveAsset: vi.fn(async (data: Uint8Array) => createHash('sha1').update(data).digest('hex')),
    } as unknown as typeof import('src/ts/globalApi.svelte')
})
vi.mock(import('src/ts/media'), () => ({ compressImage: vi.fn(async (d: unknown) => d), getImageType: vi.fn(() => 'png') }) as unknown as typeof import('src/ts/media'))
vi.mock(import('src/ts/parser/parser.svelte'), () => ({ hasher: vi.fn((s: string) => s), risuChatParser: vi.fn(), parseMarkdownSafe: vi.fn(), sanitizeMarkdownSafe: vi.fn() }) as unknown as typeof import('src/ts/parser/parser.svelte'))
vi.mock(import('src/ts/process/files/inlays'), () => ({ reencodeImage: vi.fn(async (d: unknown) => d) }) as unknown as typeof import('src/ts/process/files/inlays'))
vi.mock(import('src/ts/process/modules'), () => ({ exportModuleLegacy: vi.fn(), readModule: vi.fn(async () => ({ lorebook: undefined, trigger: [], regex: [] })), getModuleLorebooks: vi.fn(() => []) }) as unknown as typeof import('src/ts/process/modules'))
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
vi.mock(import('src/ts/bootWindow'), async (importOriginal) => ({ ...(await importOriginal()), markBootWrite: vi.fn() }))
vi.mock(import('src/ts/characters'), async (importOriginal) => ({ ...(await importOriginal()), getCharImage: vi.fn(async () => null) }))
vi.mock(import('src/ts/toast/toastHost.svelte'), async (importOriginal) => ({ ...(await importOriginal()), postUndoToast: vi.fn((init: unknown) => { h.toasts.push(init); return 0 as never }) }))
vi.mock(import('src/ts/cardUpdate'), async (importOriginal) => {
    const real = await importOriginal()
    return { ...real, summarizeUpdate: vi.fn((...args: Parameters<typeof real.summarizeUpdate>) => { h.summarizeCalls++; return real.summarizeUpdate(...args) }) }
})

//#endregion

import { answerTask, resetTaskHostForTests, setTaskClockForTests, taskResultShowing } from 'src/ts/alertTask.svelte'
import { createBaseV3, exportCharacterCard, importCharacterFile } from 'src/ts/characterCards'
import { runCardUpdate } from 'src/ts/cardUpdateFlow'
import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import { safeStructuredClone } from 'src/ts/polyfill'
import type { character, Database } from 'src/ts/storage/database.svelte'
import type { TaskClock } from 'src/lib/Nexus/pattern/taskProgress'
import type { UndoToastInit } from 'src/ts/toast/toastHost.svelte'

// ---------------------------------------------------------------------------------------------
// Producers: cards are authored the way a card maker writes them, read by the real reader, and exported by the real writers
// ---------------------------------------------------------------------------------------------

type Json = Record<string, unknown>
const enc = new TextEncoder()
const bytesOf = (value: unknown): Uint8Array => enc.encode(JSON.stringify(value))

const ENTRY = (content: string, extensions: Json = {}): Json => ({
    keys: ['k'], content, extensions, enabled: true, insertion_order: 100, constant: false, name: 'e0', comment: 'e0', case_sensitive: false, use_regex: false,
})
const BOOK = (entries: Json[]): Json => ({ scan_depth: 5, token_budget: 100, recursive_scanning: true, extensions: {}, entries })
const RISU_EXT = (): Json => ({
    viewScreen: 'none', customScripts: [], triggerscript: [], sdData: [['a', 'b']], bias: [], utilityBot: false, additionalText: 'at', largePortrait: false,
})
const DATA = (over: Json = {}): Json => ({
    name: 'Ann', description: 'desc', personality: 'per', scenario: 'sce', first_mes: 'first', mes_example: 'ex', creator_notes: 'cn', system_prompt: 'sp',
    post_history_instructions: 'phi', alternate_greetings: ['g1', 'g2'], tags: ['t'], creator: 'me',
    character_book: BOOK([ENTRY('hello <user>', { risu_activationPercent: 30 })]),
    ...over,
})
const riskV2 = (over: Json = {}): Json => ({ spec: 'chara_card_v2', spec_version: '2.0', data: DATA({ extensions: { risuai: RISU_EXT(), custom_ext: { a: 1 } }, ...over }) })
const plainV2 = (over: Json = {}): Json => ({ spec: 'chara_card_v2', spec_version: '2.0', data: DATA({ extensions: { custom_ext: { a: 1 } }, ...over }) })
const riskV3 = (over: Json = {}): Json => ({
    spec: 'chara_card_v3', spec_version: '3.0',
    data: DATA({ nickname: 'Annie', group_only_greetings: ['gg'], source: ['src'], creation_date: 11, modification_date: 22, extensions: { risuai: RISU_EXT(), custom_ext: { a: 1 } }, assets: [], ...over }),
})
const oldCard = (over: Json = {}): Json => ({ spec_version: '2.0', data: { name: 'Ann', description: 'desc', personality: 'per', scenario: 'sce', first_mes: 'first', mes_example: 'ex', system_prompt: 'sp', post_history_instructions: 'phi', ...over } })

/** The card maker's second edition of `riskV2()`: every section differs and the greetings shrink. */
const riskV2B = (): Json => riskV2({ name: 'Ann B', description: 'descB', alternate_greetings: ['g1'], tags: ['t', 'u'], character_book: BOOK([ENTRY('hello B')]) })

async function readAs(name: string, data: Uint8Array): Promise<character> {
    const outcome = await importCharacterFile({ name, data, returnCharacter: true })
    if (outcome.kind !== 'imported' || !outcome.character) {
        throw new Error('the file was not read as a character: ' + JSON.stringify(outcome))
    }
    return outcome.character
}

let exporting: Promise<unknown> = Promise.resolve()
async function exportV2(char: character): Promise<Uint8Array> {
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
/** A card as this build's writer produces it: authored, read, written back. */
async function exportBuilt(kind: 'v2' | 'v3', source: Json): Promise<Uint8Array> {
    const character = await readAs('card.json', bytesOf(source))
    return kind === 'v2' ? await exportV2(character) : bytesOf(createBaseV3(safeStructuredClone(character)))
}

/** Installs a card as an import does and returns the slot the application holds (the rune proxy). */
async function install(data: Uint8Array): Promise<character> {
    DBState.db.characters.push(await readAs('card.json', data))
    return DBState.db.characters[DBState.db.characters.length - 1] as character
}

// ---------------------------------------------------------------------------------------------
// Driving the flow
// ---------------------------------------------------------------------------------------------

const sleep = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const sheet = (): HTMLElement | null => document.querySelector('[data-part="card-update-sheet"]')
const press = (name: string): void => { (document.querySelector(`[data-part="${name}"]`) as HTMLButtonElement).click(); flushSync() }
const row = (id: string): HTMLElement => document.querySelector(`[data-part="card-update-section"][data-section="${id}"]`) as HTMLElement
const box = (id: string): HTMLInputElement => row(id).querySelector('input[type="checkbox"]') as HTMLInputElement
const sub = (id: string, part: string): string | null => row(id).querySelector(`[data-part="card-update-section-${part}"]`)?.textContent ?? null
const apply = (): HTMLButtonElement => document.querySelector('[data-part="card-update-apply"]') as HTMLButtonElement

/** Starts the flow on the card file and returns once the sheet is open (or the flow ended without one). */
async function open(slot: character, data: Uint8Array, name = 'card.json'): Promise<{ done: Promise<void>, sheetShown: boolean }> {
    const done = runCardUpdate(slot, new File([new Uint8Array(data)], name))
    let ended = false
    void done.then(() => { ended = true })
    for (let i = 0; i < 600 && !ended && !sheet(); i++) {
        if (taskResultShowing()) {
            answerTask({ kind: 'ok' })
        }
        await sleep()
    }
    flushSync()
    return { done, sheetShown: sheet() !== null }
}

beforeEach(() => {
    h.work.clear()
    h.restoreOpen = false
    h.marks.length = 0
    h.normal.length = 0
    h.toasts.length = 0
    h.summarizeCalls = 0
    DBState.db = { characters: [], statics: { imports: 0 } } as unknown as Database
    let now = 0
    const clock: TaskClock = { now: () => (now += 1000), setTimeout: () => 0 as unknown as ReturnType<typeof setTimeout>, clearTimeout: () => {}, hidden: () => false }
    setTaskClockForTests(clock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    document.body.innerHTML = ''
    resetTaskHostForTests()
    flushSync()
    vi.restoreAllMocks()
})

describe('what the sheet offers for real cards', () => {
    // T18/T20/T21/T22. The rows are the real `summarizeUpdate` of cards the real reader produced.
    test('(RR M23/M39) a second edition of a Risu card ticks its changed sections and leaves the unchanged ones unticked', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const { done, sheetShown } = await open(slot, await exportBuilt('v2', riskV2B()))
        expect(sheetShown).toBe(true)
        for (const id of ['name', 'core', 'greetings', 'lore']) {
            expect(box(id).checked, id).toBe(true)
            expect(box(id).disabled, id).toBe(false)
        }
        // The system prompt, the examples and the triggers are identical in the two editions.
        for (const id of ['prompts', 'examples', 'triggers']) {
            expect(box(id).checked, id).toBe(false)
            expect(sub(id, 'count'), id).toBe(language.cardUpdate.unchanged)
        }
        expect(sub('lore', 'flag')).toBe(language.cardUpdate.flagNote)
        expect(apply().disabled).toBe(false)
        press('card-update-cancel')
        await done
    })

    test('(RR M39) a v2 card without Risu settings offers no Risu-only section and says why, while the common fields stay offered', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const { done, sheetShown } = await open(slot, bytesOf(plainV2({ name: 'Ann B', description: 'descB' })))
        expect(sheetShown).toBe(true)
        for (const id of ['regex', 'triggers', 'advanced']) {
            expect(box(id).disabled, id).toBe(true)
            expect(box(id).checked, id).toBe(false)
            expect(sub(id, 'reason'), id).toBe(language.cardUpdate.disabledNoRisuSettings)
        }
        expect(box('core').disabled).toBe(false)
        expect(box('core').checked).toBe(true)
        // T22: the name differs, so the sheet warns and shows both names, and Update stays enabled.
        expect(document.querySelector('[data-part="card-update-name-mismatch"]')!.textContent).toBe(language.cardUpdate.nameMismatch)
        expect(document.querySelector('[data-part="card-update-name-old"]')!.textContent).toBe('Ann')
        expect(document.querySelector('[data-part="card-update-name-new"]')!.textContent).toBe('Ann B')
        expect(apply().disabled).toBe(false)
        press('card-update-cancel')
        await done
    })

    test('(RR) an old-format card offers no Risu section ("format"), and shows the post-history note only when it carries such text', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const first = await open(slot, bytesOf(oldCard({ description: 'descC' })))
        expect(first.sheetShown).toBe(true)
        for (const id of ['regex', 'triggers', 'look', 'advanced']) {
            expect(box(id).disabled, id).toBe(true)
            expect(sub(id, 'reason'), id).toBe(language.cardUpdate.disabledFormat)
        }
        expect(document.querySelector('[data-part="card-update-posthistory-note"]')!.textContent).toBe(language.cardUpdate.postHistoryNote)
        press('card-update-cancel')
        await first.done
        const second = await open(slot, bytesOf(oldCard({ description: 'descC', post_history_instructions: '' })))
        expect(second.sheetShown).toBe(true)
        expect(document.querySelector('[data-part="card-update-posthistory-note"]')).toBeNull()
        press('card-update-cancel')
        await second.done
    })

    test('(RR M26) the same card file again changes nothing: every row says no change and Update is disabled', async () => {
        const bytes = await exportBuilt('v2', riskV2())
        const slot = await install(bytes)
        const { done, sheetShown } = await open(slot, bytes)
        expect(sheetShown).toBe(true)
        for (const id of ['name', 'core', 'prompts', 'greetings', 'examples', 'creator', 'lore', 'regex', 'triggers', 'look', 'advanced']) {
            expect(box(id).checked, id).toBe(false)
            expect(sub(id, 'count'), id).toBe(language.cardUpdate.unchanged)
        }
        expect(apply().disabled).toBe(true)
        expect(document.querySelector('[data-part="card-update-name-mismatch"]')).toBeNull()
        press('card-update-cancel')
        await done
    })

    test('(RR M30) the greetings warning shows when the greetings change and not when only the name does', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const changed = await open(slot, await exportBuilt('v2', riskV2B()))
        expect(document.querySelector('[data-part="card-update-greetings-warning"]')!.textContent).toBe(language.cardUpdate.greetingsWarning)
        press('card-update-cancel')
        await changed.done
        const same = await open(slot, await exportBuilt('v2', riskV2({ name: 'Ann Renamed' })))
        expect(same.sheetShown).toBe(true)
        expect(document.querySelector('[data-part="card-update-greetings-warning"]')).toBeNull()
        press('card-update-cancel')
        await same.done
    })

    test('(RR M27) a lorebook that shrinks says how many entries it will remove', async () => {
        const five = BOOK([1, 2, 3, 4, 5].map((n) => ENTRY(`entry ${n}`)))
        const slot = await install(await exportBuilt('v2', riskV2({ character_book: five })))
        const { done, sheetShown } = await open(slot, await exportBuilt('v2', riskV2({ character_book: BOOK([ENTRY('entry 1')]) })))
        expect(sheetShown).toBe(true)
        expect(sub('lore', 'remove')).toBe(language.cardUpdate.willRemove(4))
        press('card-update-cancel')
        await done
    })

    // MC-7411: a v3 card that lists `assets` carries the emotion and additional assets, so a card whose list is empty or
    // holds only the main icon empties the target's lists and the sheet must say how many go.
    for (const [label, assets] of [['an empty assets list', []], ['only the main icon', [{ type: 'icon', uri: 'ccdefault:', name: 'main', ext: 'png' }]]] as const) {
        test(`(RR M27) a v3 card with ${label} says how many emotion and additional assets it will remove`, async () => {
            const slot = await install(await exportBuilt('v3', riskV3()))
            slot.emotionImages = [['happy', 'k1'], ['sad', 'k2']]
            slot.additionalAssets = [['bg', 'k3', 'png']]
            const { done, sheetShown } = await open(slot, bytesOf(riskV3({ assets: [...assets] })))
            expect(sheetShown).toBe(true)
            expect(sub('look', 'remove')).toBe(language.cardUpdate.willRemove(3))
            press('card-update-cancel')
            await done
        })
    }

    test('(CG) a v3 card that lists no assets key leaves the target asset lists out of the update (nothing to remove)', async () => {
        const slot = await install(await exportBuilt('v3', riskV3()))
        slot.emotionImages = [['happy', 'k1']]
        const data = riskV3()
        delete (data.data as Json).assets
        const { done, sheetShown } = await open(slot, bytesOf(data))
        expect(sheetShown).toBe(true)
        expect(sub('look', 'remove')).toBeNull()
        press('card-update-cancel')
        await done
    })
})

describe('the summary is computed once, outside any tracker', () => {
    // T24c. RR vs M65 (the sheet's summary derived reactively from the live proxy): a write to the live card while the
    // sheet is open re-runs a derived summary, so the counts below would move and `summarizeUpdate` would run again.
    test('(RR M65) a live edit while the sheet is open neither recomputes the summary nor changes what the sheet shows', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const { done, sheetShown } = await open(slot, await exportBuilt('v2', riskV2B()))
        expect(sheetShown).toBe(true)
        expect(h.summarizeCalls).toBe(1)
        const before = document.querySelector('[data-part="card-update-sections"]')!.textContent
        slot.desc = 'edited while the sheet is open'
        slot.name = 'Renamed live'
        slot.alternateGreetings = ['g1']
        slot.globalLore.push({ key: 'k', comment: 'c', content: 'added', mode: 'normal', insertorder: 1, alwaysActive: false, secondkey: '', selective: false } as never)
        flushSync()
        await sleep()
        flushSync()
        expect(h.summarizeCalls).toBe(1)
        expect(document.querySelector('[data-part="card-update-sections"]')!.textContent).toBe(before)
        expect(document.querySelector('[data-part="card-update-name-old"]')!.textContent).toBe('Ann')
        press('card-update-cancel')
        await done
        expect(h.summarizeCalls).toBe(1)
    })
})

describe('Update and Restore on the library the application holds', () => {
    test('(RR) Update writes the ticked sections into the same slot, puts the old card into Trash and posts the toast; Undo restores it', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const chaId = slot.chaId
        const { done, sheetShown } = await open(slot, await exportBuilt('v2', riskV2B()))
        expect(sheetShown).toBe(true)
        // The user unticks the greetings: only the other ticked sections are written.
        const box0 = box('greetings')
        box0.checked = false
        box0.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        press('card-update-apply')
        await done
        expect(sheet()).toBeNull()
        expect(DBState.db.characters[0]).toBe(slot)
        expect(slot.chaId).toBe(chaId)
        expect(slot.desc).toBe('descB')
        expect(slot.alternateGreetings).toEqual(['g1', 'g2'])
        expect(DBState.db.characters).toHaveLength(2)
        expect(DBState.db.characters[1].trashTime).toBeTruthy()
        expect((DBState.db.characters[1] as character).desc).toBe('desc')
        expect(h.toasts).toHaveLength(1)
        const toast = h.toasts[0] as UndoToastInit
        expect(toast.text).toContain('Ann')
        expect(toast.text).toContain('Trash')
        expect(toast.durationMs).toBe(10000)
        expect(toast.actionLabel).toBe(language.uiCommon.undo)
        const outcome = await toast.action.run()
        expect(outcome).toEqual({ ok: true, text: language.cardUpdate.restored })
        expect(slot.desc).toBe('desc')
        expect(DBState.db.characters).toHaveLength(2)
    })

    test('T3-N6: an applied update writes one update row on the live character, none on the Trash snapshot and none for the read or the Undo', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const metaOf = () => (DBState.db as unknown as { risutaniumCharMeta?: { entries: { chaId: string, log?: unknown[] }[] } }).risutaniumCharMeta
        const { done } = await open(slot, await exportBuilt('v2', riskV2B()))
        expect(metaOf(), 'reading the card file for the update writes no row').toBeUndefined()
        press('card-update-apply')
        await done

        const snapshot = DBState.db.characters[1]
        expect(snapshot.trashTime).toBeTruthy()
        expect(snapshot.chaId).not.toBe(slot.chaId)
        expect(metaOf()?.entries).toEqual([{ chaId: slot.chaId, log: [[expect.any(Number), 'update']] }])

        const outcome = await (h.toasts[0] as UndoToastInit).action.run()
        expect(outcome.ok).toBe(true)
        expect(metaOf()?.entries, 'Undo adds no row').toEqual([{ chaId: slot.chaId, log: [[expect.any(Number), 'update']] }])
    })

    test('T3-N6: a refused update writes no row', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const { done } = await open(slot, await exportBuilt('v2', riskV2B()))
        slot.trashTime = 9
        press('card-update-apply')
        await done

        expect((DBState.db as unknown as { risutaniumCharMeta?: unknown }).risutaniumCharMeta).toBeUndefined()
    })

    test('(RR M33) Undo after the card was edited says so and writes nothing', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const { done } = await open(slot, await exportBuilt('v2', riskV2B()))
        press('card-update-apply')
        await done
        slot.desc = 'my own edit'
        const outcome = await (h.toasts[0] as UndoToastInit).action.run()
        expect(outcome).toEqual({ ok: false, text: language.cardUpdate.undoRefusal.editedSince })
        expect(slot.desc).toBe('my own edit')
    })

    test('(RR M32) a character that went into Trash while the sheet was open is refused with its text, and nothing is written', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const { done } = await open(slot, await exportBuilt('v2', riskV2B()))
        slot.trashTime = 9
        press('card-update-apply')
        await done
        expect(h.normal).toEqual([language.cardUpdate.refusal.trashed])
        expect(h.toasts).toEqual([])
        expect(slot.desc).toBe('desc')
        expect(DBState.db.characters).toHaveLength(1)
    })

    test('(RR M32) a character that began replying while the sheet was open is refused as busy', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const { done } = await open(slot, await exportBuilt('v2', riskV2B()))
        h.work.add(slot.chaId)
        press('card-update-apply')
        await done
        expect(h.normal).toEqual([language.cardUpdate.refusal.work])
        expect(slot.desc).toBe('desc')
    })

    test('(RR M32) a character that left the library before the file was read ends the flow with the "gone" text and no sheet', async () => {
        const slot = await install(await exportBuilt('v2', riskV2()))
        const done = runCardUpdate(slot, new File([new Uint8Array(await exportBuilt('v2', riskV2B()))], 'card.json'))
        DBState.db.characters.splice(0, 1)
        for (let i = 0; i < 600 && !sheet(); i++) {
            await sleep()
            if (h.normal.length > 0) {
                break
            }
        }
        await done
        expect(sheet()).toBeNull()
        expect(h.normal).toEqual([language.cardUpdate.refusal.gone])
    })
})
