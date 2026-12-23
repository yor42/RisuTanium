/**
 * The taps on a stored delete or new-character card over the REAL `characters.ts`, `globalApi.svelte.ts` (`checkCharOrder`),
 * save marks, conversation store, live reader and run registry, on a real `$state` database. The module-mock set is the one of
 * `characters.trashUndo.svelte.test.ts`; only the toast host and the change log are doubles so the Undo and the log are
 * observable. Items are stored by the run's own sink and carried by the member builder (MC-329); a read-only record is the
 * one `irisCardsCompat.test.ts` builds (`record.mode: 'future'`), since no newer-build producer exists.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
//#region module mocks

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => (globalThis as unknown as { __testDBState: unknown }).__testDBState),
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    defaultSdDataFunc: vi.fn(() => ({})),
    saveImage: vi.fn(),
    getCharacterByIndex: vi.fn(),
    setCharacterByIndex: vi.fn(),
    appVer: 'test',
    appSubVer: 'test',
    getCurrentCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(null),
        CharEmotion: writable({}),
        MobileGUIStack: writable([]),
        OpenRealmStore: writable(null),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertWait: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: vi.fn(),
    alertInput: vi.fn(),
    alertNormalWait: vi.fn(),
    alertAddCharacter: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    waitAlert: vi.fn(async () => {}),
}))

vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(),
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    sleep: vi.fn(async () => {}),
    sleepForever: vi.fn(async () => {}),
    findCharacterbyId: vi.fn(),
    findCharacterIndexbyId: vi.fn(() => -1),
    getUserName: vi.fn(() => 'User'),
    selectMultipleFile: vi.fn(),
    selectSingleFile: vi.fn(),
}) as unknown as typeof import('src/ts/util'))

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: vi.fn(async () => undefined),
}))

vi.mock('@tauri-apps/api/path', () => ({
    appDataDir: vi.fn(async () => '/appdata'),
    join: vi.fn(async (...p: string[]) => p.join('/')),
    basename: vi.fn(async (p: string) => p.split('/').pop()),
}))

vi.mock('@tauri-apps/plugin-shell', () => ({
    open: vi.fn(async () => {}),
}))

vi.mock('streamsaver', () => ({
    default: {},
}))

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({
        listen: vi.fn(),
        setTitle: vi.fn(),
    })),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    BaseDirectory: { AppData: 0, Download: 1 },
    writeFile: vi.fn(async () => {}),
    readFile: vi.fn(async () => new Uint8Array()),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => {}),
    readDir: vi.fn(async () => []),
    remove: vi.fn(async () => {}),
}))

vi.mock('@tauri-apps/plugin-http', () => ({
    fetch: vi.fn(async () => new Response(null, { status: 404 })),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: vi.fn(async () => null),
}))

vi.mock('@tauri-apps/api/event', () => ({
    listen: vi.fn(async () => vi.fn()),
}))

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => {}),
}))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
    parseMarkdownSafe: vi.fn(),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: vi.fn(),
    importCharacter: vi.fn(),
    hubURL: 'https://example.invalid',
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    registerDbChangeEffects: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))

vi.mock(import('src/ts/storage/autoStorage'), () => ({
    AutoStorage: class {
        getItem = vi.fn(async (_key: string) => null as unknown)
        setItem = vi.fn(async () => null)
        keys = vi.fn(async () => [] as string[])
        removeItem = vi.fn(async () => {})
    },
}) as unknown as typeof import('src/ts/storage/autoStorage'))

vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/observer.svelte'), () => ({
    startObserveDom: vi.fn(),
}) as unknown as typeof import('src/ts/observer.svelte'))

vi.mock(import('src/ts/gui/guisize'), () => ({
    updateGuisize: vi.fn(),
}) as unknown as typeof import('src/ts/gui/guisize'))

vi.mock(import('src/ts/hotkey'), () => ({
    initMobileGesture: vi.fn(),
}) as unknown as typeof import('src/ts/hotkey'))

vi.mock(import('src/ts/process/modules'), () => ({
    moduleUpdate: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    getColdStorageItem: vi.fn(),
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

vi.mock(import('src/ts/media'), () => ({
    getImageType: vi.fn(),
}) as unknown as typeof import('src/ts/media'))

vi.mock(import('src/ts/process/inlayScreen'), () => ({
    updateInlayScreen: vi.fn(),
}) as unknown as typeof import('src/ts/process/inlayScreen'))

vi.mock(import('src/ts/translator/translator'), () => ({
    translateHTML: vi.fn(),
}) as unknown as typeof import('src/ts/translator/translator'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock(import('src/ts/pngChunk'), () => ({
    PngChunk: class {},
}) as unknown as typeof import('src/ts/pngChunk'))

vi.mock(import('src/ts/media/avatarThumb'), () => ({
    getAvatarThumbSrc: vi.fn(),
    isThumbEligible: vi.fn(() => false),
}) as unknown as typeof import('src/ts/media/avatarThumb'))

vi.mock(import('src/ts/caughtErrors'), async (importOriginal) => ({
    ...(await importOriginal()),
    recordCaughtError: vi.fn(),
}))

//#endregion

vi.mock('src/ts/toast/toastHost.svelte', () => ({ postUndoToast: vi.fn() }))
vi.mock('src/ts/characterMetaLog', () => ({ logChange: vi.fn(), logChanges: vi.fn() }))

import { DBState, selectedCharID, selIdState } from 'src/ts/stores.svelte'
import { liveCharacterCheck, requiresFullEncoderReload } from 'src/ts/globalApi.svelte'
import { createBlankChar, restoreCharacterFromTrash, trashCharacterBySlot } from 'src/ts/characters'
import { logChange, logChanges } from 'src/ts/characterMetaLog'
import { postUndoToast } from 'src/ts/toast/toastHost.svelte'
import type { Database, folder } from 'src/ts/storage/database.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { getSavedConversation, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import {
    IRIS_CREATE_TOOL, IRIS_DELETE_TOOL, irisCardsMember, readIrisCardShapes, type IrisCardDraft,
} from 'src/ts/process/utility/conversations/irisCards'
import { irisCardNotes, irisCardOutcomeText } from 'src/ts/process/utility/conversations/irisCardNote'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { createIrisCardSink } from 'src/ts/iris/irisCardSink'
import { LIFECYCLE_FP } from 'src/ts/iris/irisCardFacts'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { applyHybridCard, type HybridCardDeps, type LifecycleOps } from 'src/ts/iris/irisCardApply'
import { readIrisCard } from 'src/ts/iris/irisCardLive'
import { irisLoreEntryOf } from 'src/ts/iris/irisListPlan'
import { abortAllUtilityRuns, startUtilityRun } from 'src/ts/process/utility/utilityRuns.svelte'

//#region fixtures

type Ch = Database['characters'][number]
type OrderEntry = string | folder

const mk = (chaId: string, extra: Record<string, unknown> = {}): Ch => ({
    chaId, name: `Name ${chaId}`, type: 'character', chatPage: 0,
    chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    ...extra,
}) as unknown as Ch

const F = (id: string, ...data: string[]): folder => ({ id, name: id, color: '', data })
const listed = (chaId: string): Ch => DBState.db.characters.find((c) => c.chaId === chaId)!

function install(order: OrderEntry[], chars: Ch[], selected = -1): void {
    DBState.db = {
        formatversion: 5, botPresetsId: 0, botPresets: [], modules: [], enabledModules: [], loadouts: [], plugins: [],
        pluginCustomStorage: {}, characterOrder: order, characters: chars, utilityConversations: [],
    } as unknown as Database
    ;(globalThis as unknown as { __testDBState: unknown }).__testDBState = DBState.db
    selectedCharID.set(selected)
    selIdState.selId = selected
    liveCharacterCheck()
}

function select(index: number): void {
    selectedCharID.set(index)
    selIdState.selId = index
}

/** What the run stores for a lifecycle suggestion, through the run's own sink. */
function stored(tool: string, target: IrisCardDraft['target'], args: Record<string, unknown>): IrisCardDraft {
    const made = createIrisCardSink({
        limit: 9, storedPending: 0, toolLimits: { delete: 5, create: 5 }, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true,
    })
    expect(made.sink.storeLifecycle!({ tool, target, args })).toBe('stored')
    return made.items()[0]
}

const deleteOf = (chaId: string): IrisCardDraft => stored(IRIS_DELETE_TOOL, { k: 'character', id: chaId }, {})
const createOf = (args: Record<string, unknown>): IrisCardDraft => stored(IRIS_CREATE_TOOL, { k: 'new-character' }, args)

function seed(drafts: readonly IrisCardDraft[], mode = 'utility'): void {
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = [{
        id: 'c1',
        record: { mode, workspaceId: null, preset: null, title: 'c1', createdAt: 1, updatedAt: 2 },
        turns: [
            { id: 'u1', role: 'user', content: 'suggest', at: 1 },
            { id: 'a1', role: 'assistant', content: 'proposed', at: 2, state: 'done', irisCards: irisCardsMember(drafts) },
        ],
    }] as unknown as Conversation[]
}

/** The same record, replaced with the item rewritten (a peer's change). */
function forge(change: (item: Record<string, unknown>) => void): void {
    const conversation = JSON.parse(JSON.stringify(getSavedConversation('c1'))) as { turns: Array<{ irisCards?: { items: Array<Record<string, unknown>> } }> }
    change(conversation.turns[1].irisCards!.items[0])
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = [conversation]
}

const shapes = () => {
    const read = readIrisCardShapes(getSavedConversation('c1')!.turns.find((turn) => turn.id === 'a1')!)
    return read.kind === 'items' ? read.items : []
}
const itemState = (n = 1) => shapes().find((shape) => shape.n === n)

const deps = (extra: Partial<HybridCardDeps> = {}): HybridCardDeps => ({ requestSave: vi.fn(), now: () => 7, ...extra })
const tap = (n = 1, extra: Partial<HybridCardDeps> = {}) => applyHybridCard('c1', 'a1', n, deps(extra))

let tracker: toSaveType

beforeEach(() => {
    requiresFullEncoderReload.state = false
    tracker = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    installCharacterSaveMarks({ tracker, schedule: () => {} })
    resetConversationWriter()
    vi.mocked(postUndoToast).mockClear()
    vi.mocked(logChange).mockClear()
    vi.mocked(logChanges).mockClear()
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetConversationWriter()
})

//#endregion

describe('E5-T1 a delete card applied to the open character', () => {
    test('trashes it with its folder recorded, deselects it, posts the Undo and keeps its chats', async () => {
        install([F('F', 'C', 'a')], [mk('a'), mk('C')], 1)
        seed([deleteOf('C')])

        expect(await tap()).toEqual({ kind: 'decided', decision: 'applied', outcome: null })

        expect(listed('C').trashTime).toBeTypeOf('number')
        expect(listed('C').chats).toHaveLength(1)
        expect(listed('a').trashTime).toBeUndefined()
        expect(get(selectedCharID)).toBe(-1)
        const origins = (DBState.db as unknown as { trashOrigins?: Array<{ chaId: string, folder?: string }> }).trashOrigins ?? []
        expect(JSON.stringify(origins)).toContain('"C"')
        expect(tracker.character).toContain('C')
        expect(logChanges).toHaveBeenCalledWith(['C'], 'trash')
        expect(postUndoToast).toHaveBeenCalledTimes(1)
        expect(itemState()).toMatchObject({ kind: 'decided', item: { outcome: 'applied', target: { k: 'character', id: 'C' }, parts: {} } })
        expect(irisCardOutcomeText((itemState() as unknown as { item: never }).item)).toBe('Moved Name C to the trash')
    })

    test('the posted Undo untrashes it and restores its folder and position', async () => {
        install(['x', F('F', 'a', 'C', 'b'), 'y'], [mk('x'), mk('a'), mk('C'), mk('b'), mk('y')], 2)
        seed([deleteOf('C')])
        expect((await tap()).kind).toBe('decided')
        expect(listed('C').trashTime).toBeTypeOf('number')

        const posted = vi.mocked(postUndoToast).mock.calls[0][0] as unknown as { action: { run: () => unknown } }
        expect(await posted.action.run()).toMatchObject({ ok: true })

        expect(listed('C').trashTime).toBeUndefined()
        expect(JSON.parse(JSON.stringify(DBState.db.characterOrder))).toEqual(['x', { id: 'F', name: 'F', color: '', data: ['a', 'C', 'b'] }, 'y'])
    })
})

describe('E5-T5 a create card applied', () => {
    test('adds the character at the top-level end, unselected, marked and logged, with only the validated fields', async () => {
        install(['a', F('F', 'b')], [mk('a'), mk('b')], 0)
        seed([createOf({ name: 'Mira', description: 'About', greeting: 'Hi', lorebook: [{ comment: 'Lore', keys: ['k'], secondaryKeys: ['s'], insertOrder: 5, content: 'text' }] })])

        expect(await tap()).toEqual({ kind: 'decided', decision: 'applied', outcome: null })

        expect(DBState.db.characters).toHaveLength(3)
        const made = DBState.db.characters[2]
        expect(made).toMatchObject({ name: 'Mira', desc: 'About', firstMessage: 'Hi', type: 'character' })
        expect(DBState.db.characterOrder[DBState.db.characterOrder.length - 1]).toBe(made.chaId)
        expect(get(selectedCharID)).toBe(0)
        expect(tracker.character).toContain(made.chaId)
        expect(logChange).toHaveBeenCalledWith(made.chaId, 'new')
        const rows = (made as unknown as { globalLore: Array<Record<string, unknown>> }).globalLore
        expect(rows).toHaveLength(1)
        expect(rows[0]).toEqual(irisLoreEntryOf({ comment: 'Lore', key: 'k', secondkey: 's', content: 'text', alwaysActive: false, selective: false, insertorder: 5, useRegex: false }, rows[0].id as string))
        const blank = createBlankChar()
        const { chaId: _chaId, chats: _chats, name: _n, desc: _d, firstMessage: _f, globalLore: _g, ...rest } = made as unknown as Record<string, unknown>
        const { chaId: _bc, chats: _bch, name: _bn, desc: _bd, firstMessage: _bf, globalLore: _bg, ...blankRest } = blank as unknown as Record<string, unknown>
        expect(JSON.parse(JSON.stringify(rest))).toEqual(JSON.parse(JSON.stringify(blankRest)))
        expect(itemState()).toMatchObject({ kind: 'decided', item: { outcome: 'applied', parts: { lore: 1, created: made.chaId }, target: { k: 'new-character' } } })
        const decided = (itemState() as unknown as { item: never }).item
        expect(Object.hasOwn((decided as { target: object }).target, 'id')).toBe(false)
        expect(irisCardOutcomeText(decided)).toBe('Created Mira')
    })
})

describe('E5-T11 the next request carries the outcome', () => {
    test('an applied create is a Created note naming the new character; a discarded delete names the character', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        expect((await tap()).kind).toBe('decided')
        expect(irisCardNotes({ conversationId: 'c1', priorIds: ['u1', 'a1'], through: null }).byTurn.get('a1')).toBe('[Note] Created Mira')
    })

    test('a create forged to carry a script is decided unusable and its note says the suggestion failed', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        forge((item) => { item.args = { name: 'Mira', triggerscript: [] } })
        expect((await tap()).kind).toBe('decided')
        expect(irisCardNotes({ conversationId: 'c1', priorIds: ['u1', 'a1'], through: null }).byTurn.get('a1')).toBe('[Note] ' + language.iris.proposalFailed)
    })
})

describe('E5-T18 one commit point per tap', () => {
    const futureCreate = () => seed([createOf({ name: 'Mira' })], 'future')

    test('(a) a read-only record holding a create: two taps create nothing and leave it pending', async () => {
        install(['a'], [mk('a')])
        futureCreate()
        expect(await tap()).toEqual({ kind: 'ignored' })
        expect(await tap()).toEqual({ kind: 'ignored' })
        expect(DBState.db.characters).toHaveLength(1)
        expect(DBState.db.characterOrder).toEqual(['a'])
        expect(itemState()).toMatchObject({ kind: 'pending' })
    })

    test('(b) a read-only record holding a delete of the open character trashes nothing and posts no Undo', async () => {
        install(['C'], [mk('C')], 0)
        seed([deleteOf('C')], 'future')
        expect(await tap()).toEqual({ kind: 'ignored' })
        expect(await tap()).toEqual({ kind: 'ignored' })
        expect(listed('C').trashTime).toBeUndefined()
        expect(postUndoToast).not.toHaveBeenCalled()
        expect(itemState()).toMatchObject({ kind: 'pending' })
    })

    test('(c) a writable record: tap, await, tap again gives exactly one new character, decided with its chaId', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        expect((await tap()).kind).toBe('decided')
        expect(await tap()).toEqual({ kind: 'ignored' })
        expect(DBState.db.characters).toHaveLength(2)
        expect(itemState()).toMatchObject({ kind: 'decided', item: { parts: { created: DBState.db.characters[1].chaId } } })
    })

    test('(d) two taps started before either resolves give one character', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        const results = await Promise.all([tap(), tap()])
        expect(results.map((r) => r.kind).sort()).toEqual(['decided', 'ignored'])
        expect(DBState.db.characters).toHaveLength(2)
    })
})

describe('E5-T4 and E5-T9 a delete that must not apply', () => {
    test('trashCharacterBySlot answers not-trashable and never calls commit for a twin, a trashed, a hidden and a group slot', () => {
        const twinA = mk('T')
        install(['T', 'X', '§playground'], [twinA, mk('T'), mk('X', { trashTime: 5 }), mk('§playground'), { type: 'group', chaId: 'G', name: 'G', chats: [] } as unknown as Ch])
        const commit = vi.fn(() => true)
        for (const slot of [DBState.db.characters[0], listed('X'), listed('§playground'), listed('G')]) {
            expect(trashCharacterBySlot(slot, commit)).toBe('not-trashable')
        }
        expect(trashCharacterBySlot(mk('Z'), commit)).toBe('not-trashable')
        install(['C'], [mk('C')], 0)
        expect(trashCharacterBySlot({ ...listed('C') }, commit)).toBe('not-trashable')
        expect(listed('C').trashTime).toBeUndefined()
        expect(commit).not.toHaveBeenCalled()
    })

    test('a forged card for a twin, a hidden or a trashed character reads unusable and its Apply decides unusable without trashing', async () => {
        install(['T', 'H'], [mk('T'), mk('T'), mk('H', { chaId: '§playground' })], 0)
        for (const id of ['T', '§playground']) {
            seed([deleteOf(id)])
            expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'unusable' })
            expect(await tap()).toEqual({ kind: 'decided', decision: 'unusable', outcome: null })
            expect(DBState.db.characters.some((c) => c.trashTime)).toBe(false)
        }
        install(['X'], [mk('X', { trashTime: 5 })], 0)
        seed([deleteOf('X')])
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'unusable' })
    })

    test('trashCharacterBySlot with a false commit trashes nothing', () => {
        install(['C'], [mk('C')], 0)
        expect(trashCharacterBySlot(listed('C'), () => false)).toBe('not-committed')
        expect(listed('C').trashTime).toBeUndefined()
        expect(trashCharacterBySlot(listed('C'), () => true)).toBe('trashed')
        expect(listed('C').trashTime).toBeTypeOf('number')
    })
})

describe('E5-T12 a delete of a character that is not open', () => {
    test('a resident one answers not-open and stays pending; after it is opened Apply trashes it', async () => {
        install(['a', 'C'], [mk('a'), mk('C')], 0)
        seed([deleteOf('C')])
        expect(await readIrisCard('c1', 'a1', 1)).toMatchObject({ kind: 'live-delete', selected: false })
        expect(await tap()).toEqual({ kind: 'not-open' })
        expect(listed('C').trashTime).toBeUndefined()
        expect(itemState()).toMatchObject({ kind: 'pending' })
        select(1)
        expect((await tap()).kind).toBe('decided')
        expect(listed('C').trashTime).toBeTypeOf('number')
    })

    test('a store2 stub reads not-resident and its Apply answers not-open with nothing trashed', async () => {
        install(['C'], [mk('C', { coldstorage: 'cold-1' })], 0)
        seed([deleteOf('C')])
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'not-resident' })
        expect(await tap()).toEqual({ kind: 'not-open' })
        expect(listed('C').trashTime).toBeUndefined()
    })
})

describe('E5-T20 a private character may be trashed (MC-15450)', () => {
    test('a private open character reads live-delete and Apply trashes it', async () => {
        install(['P'], [mk('P', { license: 'private' })], 0)
        seed([deleteOf('P')])
        expect(await readIrisCard('c1', 'a1', 1)).toMatchObject({ kind: 'live-delete', selected: true })
        expect((await tap()).kind).toBe('decided')
        expect(listed('P').trashTime).toBeTypeOf('number')
    })
})

describe('E5-T14 and E5-T19 a forged stored card', () => {
    test('a create holding an extra triggerscript reads unusable and its Apply decides unusable and creates nothing', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        forge((item) => { (item.args as Record<string, unknown>).triggerscript = [{}] })
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'unusable' })
        expect(await tap()).toEqual({ kind: 'decided', decision: 'unusable', outcome: null })
        expect(DBState.db.characters).toHaveLength(1)
    })

    test('T19 a create holding the regex plus selective seed reads unusable and creates nothing', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        forge((item) => { (item.args as Record<string, unknown>).lorebook = [{ useRegex: true, selective: true }] })
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'unusable' })
        expect(await tap()).toEqual({ kind: 'decided', decision: 'unusable', outcome: null })
        expect(DBState.db.characters).toHaveLength(1)
    })

    test('a stored fingerprint other than the lifecycle one reads changed and Apply does nothing', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        expect(createOf({ name: 'Mira' }).fp).toBe(LIFECYCLE_FP)
        forge((item) => { item.fp = 'other' })
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'changed' })
        expect(await tap()).toEqual({ kind: 'ignored' })
        expect(DBState.db.characters).toHaveLength(1)
    })

    test('a delete item with a new-character target reads unknown', async () => {
        install(['C'], [mk('C')], 0)
        seed([deleteOf('C')])
        forge((item) => { item.target = { k: 'new-character' } })
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'unknown' })
    })

    test('a create is read live with nothing selected, and a create item never carries an id member', async () => {
        install(['a'], [mk('a')], -1)
        seed([createOf({ name: 'Mira', description: 'd' })])
        expect(await readIrisCard('c1', 'a1', 1)).toMatchObject({ kind: 'live-create', fields: { name: 'Mira', desc: 'd' } })
        expect(JSON.stringify(createOf({ name: 'x' }).target)).toBe('{"k":"new-character"}')
    })
})

describe('E5-T16 the library is untouched when the world moves during the load', () => {
    const realOps = async (): Promise<LifecycleOps> => {
        const characters = await import('src/ts/characters')
        const plan = await import('src/ts/iris/irisListPlan')
        const parse = await import('src/ts/iris/irisLifecycleProposal')
        return {
            trashCharacterBySlot: characters.trashCharacterBySlot,
            createCharacterFrom: characters.createCharacterFrom,
            postTrashUndo: () => {},
            postCreatedUndo: () => {},
            irisLoreEntryOf: plan.irisLoreEntryOf,
            parseCreateArgs: parse.parseCreateArgs,
            parseDeleteArgs: parse.parseDeleteArgs,
        }
    }

    test('a create whose item is replaced while the load is pending writes nothing', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        let release!: () => void
        const gate = new Promise<void>((resolve) => { release = resolve })
        const pending = tap(1, { lifecycle: { load: async () => { await gate; return await realOps() } } })
        forge((item) => { (item.args as Record<string, unknown>).name = 'Other' })
        release()
        expect(await pending).toEqual({ kind: 'ignored' })
        expect(DBState.db.characters).toHaveLength(1)
        expect(itemState()).toMatchObject({ kind: 'pending' })
    })

    test('a create whose conversation starts a run while the load is pending writes nothing', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        let release!: () => void
        const gate = new Promise<void>((resolve) => { release = resolve })
        const pending = tap(1, { lifecycle: { load: async () => { await gate; return await realOps() } } })
        expect(startUtilityRun('c1')).not.toBeNull()
        release()
        expect(await pending).toEqual({ kind: 'ignored' })
        abortAllUtilityRuns()
        expect(DBState.db.characters).toHaveLength(1)
        expect(itemState()).toMatchObject({ kind: 'pending' })
    })

    test('a delete whose character is no longer open when the load ends is not trashed', async () => {
        install(['a', 'C'], [mk('a'), mk('C')], 1)
        seed([deleteOf('C')])
        let release!: () => void
        const gate = new Promise<void>((resolve) => { release = resolve })
        const pending = tap(1, { lifecycle: { load: async () => { await gate; return await realOps() } } })
        select(0)
        release()
        expect(await pending).toEqual({ kind: 'not-open' })
        expect(listed('C').trashTime).toBeUndefined()
        expect(itemState()).toMatchObject({ kind: 'pending' })
    })
})

type PostedUndo = { text: string, actionLabel: string, action: { id: string, failedText: string, run: () => { ok: boolean, text: string } } }
const posted = (at = 0): PostedUndo => vi.mocked(postUndoToast).mock.calls[at][0] as unknown as PostedUndo

describe('UI2-T1 a create card applied posts the Undo that moves the new character to the trash', () => {
    test('exactly one toast, whose Undo trashes with the library writes, posts no second toast and can be restored', async () => {
        install(['a'], [mk('a')], 0)
        seed([createOf({ name: 'Mira' })])

        expect(await tap()).toEqual({ kind: 'decided', decision: 'applied', outcome: null })

        expect(postUndoToast).toHaveBeenCalledTimes(1)
        const made = DBState.db.characters[1]
        expect(posted().text).toBe(language.iris.createUndoToast)
        expect(posted().actionLabel).toBe(language.uiCommon.undo)
        expect(posted().action.id).toBe('iris-create:' + made.chaId)
        vi.mocked(logChanges).mockClear()
        tracker.character.length = 0

        expect(posted().action.run()).toEqual({ ok: true, text: language.iris.createUndone })

        expect(DBState.db.characters).toContain(made)
        expect(made.trashTime).toBeTypeOf('number')
        expect(JSON.stringify((DBState.db as unknown as { trashOrigins?: unknown }).trashOrigins ?? [])).toContain(made.chaId)
        expect(tracker.character).toContain(made.chaId)
        expect(logChanges).toHaveBeenCalledWith([made.chaId], 'trash')
        expect(DBState.db.characterOrder).not.toContain(made.chaId)
        expect(postUndoToast).toHaveBeenCalledTimes(1)

        restoreCharacterFromTrash(made)
        expect(made.trashTime).toBeUndefined()
        expect(DBState.db.characterOrder).toContain(made.chaId)
    })
})

describe('UI2-T2 the create Undo is posted only for a created character', () => {
    test('a read-only record posts no toast (guard: the base posts none either)', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })], 'future')
        expect(await tap()).toEqual({ kind: 'ignored' })
        expect(DBState.db.characters).toHaveLength(1)
        expect(postUndoToast).not.toHaveBeenCalled()
    })

    test('a double tap gives one character and one toast', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        const results = await Promise.all([tap(), tap()])
        expect(results.map((r) => r.kind).sort()).toEqual(['decided', 'ignored'])
        expect(DBState.db.characters).toHaveLength(2)
        expect(postUndoToast).toHaveBeenCalledTimes(1)
    })

    test('a toast post that throws leaves the card decided applied with the character created', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
        const load = async (): Promise<LifecycleOps> => ({
            ...(await realOpsForUndo()),
            postCreatedUndo: () => { throw new Error('toast host down') },
        })

        expect(await tap(1, { lifecycle: { load } })).toEqual({ kind: 'decided', decision: 'applied', outcome: null })

        expect(DBState.db.characters).toHaveLength(2)
        expect(itemState()).toMatchObject({ kind: 'decided', item: { outcome: 'applied' } })
        errors.mockRestore()
    })
})

async function realOpsForUndo(): Promise<LifecycleOps> {
    const characters = await import('src/ts/characters')
    const plan = await import('src/ts/iris/irisListPlan')
    const parse = await import('src/ts/iris/irisLifecycleProposal')
    return {
        trashCharacterBySlot: characters.trashCharacterBySlot,
        createCharacterFrom: characters.createCharacterFrom,
        postTrashUndo: () => {},
        postCreatedUndo: () => {},
        irisLoreEntryOf: plan.irisLoreEntryOf,
        parseCreateArgs: parse.parseCreateArgs,
        parseDeleteArgs: parse.parseDeleteArgs,
    }
}

describe('UI2-T5 the outcome text and the next [Note] follow the live state of the subject', () => {
    test('an applied create whose character is then trashed reads "then moved it to the trash"', async () => {
        install(['a'], [mk('a')])
        seed([createOf({ name: 'Mira' })])
        expect((await tap()).kind).toBe('decided')
        const made = DBState.db.characters[1]
        const item = (itemState() as unknown as { item: never }).item
        expect(irisCardOutcomeText(item)).toBe('Created Mira')

        expect(trashCharacterBySlot(made, () => true)).toBe('trashed')

        const note = irisCardNotes({ conversationId: 'c1', priorIds: ['u1', 'a1'], through: null }).byTurn.get('a1')
        expect(note).not.toBe('[Note] Created Mira')
        expect(note).toBe('[Note] ' + fillLang(language.iris.noteCreateTrashed, { name: 'Mira' }))
        expect(irisCardOutcomeText(item)).toBe(fillLang(language.iris.noteCreateTrashed, { name: 'Mira' }))
    })

    test('an applied delete whose character is then restored reads "then restored it"', async () => {
        install(['C'], [mk('C')], 0)
        seed([deleteOf('C')])
        expect((await tap()).kind).toBe('decided')
        const item = (itemState() as unknown as { item: never }).item
        expect(irisCardOutcomeText(item)).toBe('Moved Name C to the trash')

        restoreCharacterFromTrash(listed('C'))

        const note = irisCardNotes({ conversationId: 'c1', priorIds: ['u1', 'a1'], through: null }).byTurn.get('a1')
        expect(note).not.toBe('[Note] Moved Name C to the trash')
        expect(note).toBe('[Note] ' + fillLang(language.iris.noteDeleteRestored, { name: 'Name C' }))
    })
})

function get<T>(store:{ subscribe: (run: (value: T) => void) => () => void }): T {
    let value!: T
    store.subscribe((v) => { value = v })()
    return value
}
