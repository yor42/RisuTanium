// @vitest-environment jsdom
/**
 * The apply of a suggestion card that nobody watches (a schedule's): it writes a character that is not open, leaves a card
 * pending where a press would settle it, and trashes a character only while it is as the suggestion saw it. Over the real
 * conversation store, live reader, owner history service, setters, `characters.ts` and `chatOrigin`, on a `$state`
 * database. The save lock is a double that runs `judge` at once (the real loop is in `irisUnattendedSave.svelte.test.ts`);
 * only the toast host and the change log are doubles besides.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ marks: 0, lock: { current: true, judged: 0 }, grants: null as import('src/ts/storage/store/contract').ByteStore | null }))

//#region module mocks

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.grants }))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) },
}))
vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }) as unknown as typeof import('src/ts/platform'))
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
    const popUp = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
    // The app mirrors the selection store into `selIdState`; Studio's end-of-visit effect follows the mirror.
    const selectedCharID = writable(-1)
    const selIdState = $state({ selId: -1 })
    selectedCharID.subscribe((index) => { selIdState.selId = index })
    return {
        DBState: state,
        popUpEditorStore: popUp,
        selectedCharID,
        selIdState,
        alertStore: writable({ type: 'none', msg: '' }),
        settingsOpen: writable(false),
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
        clearCharEmotionCache: () => {},
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(), alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertWait: vi.fn(), alertMd: vi.fn(),
    alertNormal: vi.fn(), alertSelect: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(), alertNormalWait: vi.fn(),
    alertAddCharacter: vi.fn(), alertStore: writable({ type: 'none', msg: '' }), waitAlert: vi.fn(async () => {}),
}))
vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(), checkNullish: vi.fn((v: unknown) => v === null || v === undefined), sleep: vi.fn(async () => {}),
    sleepForever: vi.fn(async () => {}), findCharacterbyId: vi.fn(), findCharacterIndexbyId: vi.fn(() => -1),
    getUserName: vi.fn(() => 'User'), selectMultipleFile: vi.fn(), selectSingleFile: vi.fn(),
}) as unknown as typeof import('src/ts/util'))
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: vi.fn((p: string) => p), invoke: vi.fn(async () => undefined) }))
vi.mock('@tauri-apps/api/path', () => ({ appDataDir: vi.fn(async () => '/appdata'), join: vi.fn(async (...p: string[]) => p.join('/')), basename: vi.fn(async (p: string) => p) }))
vi.mock('@tauri-apps/plugin-shell', () => ({ open: vi.fn(async () => {}) }))
vi.mock('streamsaver', () => ({ default: {} }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('@tauri-apps/plugin-fs', () => ({ BaseDirectory: { AppData: 0, Download: 1 }, writeFile: vi.fn(), readFile: vi.fn(async () => new Uint8Array()), exists: vi.fn(async () => false), mkdir: vi.fn(), readDir: vi.fn(async () => []), remove: vi.fn() }))
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn(async () => new Response(null, { status: 404 })) }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => vi.fn()) }))
vi.mock(import('src/ts/update'), () => ({ checkRisuUpdate: vi.fn(async () => {}) }))
vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({ loadPlugins: vi.fn(async () => {}) }) as unknown as typeof import('src/ts/plugins/plugins.svelte'))
vi.mock(import('src/ts/parser/parser.svelte'), () => ({ hasher: vi.fn((s: string) => s), parseMarkdownSafe: vi.fn(), risuChatParser: vi.fn((s: string) => s) }) as unknown as typeof import('src/ts/parser/parser.svelte'))
vi.mock(import('src/ts/characterCards'), () => ({ characterURLImport: vi.fn(), importCharacter: vi.fn(), hubURL: 'https://example.invalid' }) as unknown as typeof import('src/ts/characterCards'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({ registerDbChangeEffects: vi.fn(), markIdentitySeen: vi.fn() }) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/storage/autoStorage'), () => ({
    AutoStorage: class {
        getItem = vi.fn(async () => null as unknown)
        setItem = vi.fn(async () => null)
        keys = vi.fn(async () => [] as string[])
        removeItem = vi.fn(async () => {})
    },
}) as unknown as typeof import('src/ts/storage/autoStorage'))
vi.mock(import('src/ts/gui/animation'), () => ({ updateAnimationSpeed: vi.fn() }) as unknown as typeof import('src/ts/gui/animation'))
vi.mock(import('src/ts/gui/colorscheme'), () => ({ updateColorScheme: vi.fn(), updateTextThemeAndCSS: vi.fn() }) as unknown as typeof import('src/ts/gui/colorscheme'))
vi.mock(import('src/ts/observer.svelte'), () => ({ startObserveDom: vi.fn() }) as unknown as typeof import('src/ts/observer.svelte'))
vi.mock(import('src/ts/gui/guisize'), () => ({ updateGuisize: vi.fn() }) as unknown as typeof import('src/ts/gui/guisize'))
vi.mock(import('src/ts/hotkey'), () => ({ initMobileGesture: vi.fn() }) as unknown as typeof import('src/ts/hotkey'))
vi.mock(import('src/ts/process/modules'), () => ({ moduleUpdate: vi.fn(async () => {}) }) as unknown as typeof import('src/ts/process/modules'))
vi.mock(import('src/ts/process/coldstorage.svelte'), async (importOriginal) => ({ ...(await importOriginal()), getColdStorageItem: vi.fn() }))
vi.mock(import('src/ts/media'), () => ({ getImageType: vi.fn() }) as unknown as typeof import('src/ts/media'))
vi.mock(import('src/ts/process/inlayScreen'), () => ({ updateInlayScreen: vi.fn() }) as unknown as typeof import('src/ts/process/inlayScreen'))
vi.mock(import('src/ts/translator/translator'), () => ({ translateHTML: vi.fn() }) as unknown as typeof import('src/ts/translator/translator'))
vi.mock(import('src/ts/process/index.svelte'), () => ({ doingChat: writable(false) }) as unknown as typeof import('src/ts/process/index.svelte'))
vi.mock(import('src/ts/pngChunk'), () => ({ PngChunk: class {} }) as unknown as typeof import('src/ts/pngChunk'))
vi.mock(import('src/ts/media/avatarThumb'), () => ({ getAvatarThumbSrc: vi.fn(), isThumbEligible: vi.fn(() => false) }) as unknown as typeof import('src/ts/media/avatarThumb'))
vi.mock(import('src/ts/caughtErrors'), async (importOriginal) => ({ ...(await importOriginal()), recordCaughtError: vi.fn() }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({ postUndoToast: vi.fn() }))
vi.mock('src/ts/characterMetaLog', () => ({ logChange: vi.fn(), logChanges: vi.fn() }))
vi.mock(import('src/ts/storage/store2/saveLoop'), async (importOriginal) => ({
    ...(await importOriginal()),
    withCurrentTree: (async <T>(judge: () => T) => {
        if (!h.lock.current) {
            return { current: false as const }
        }
        h.lock.judged += 1
        return { current: true as const, value: judge() }
    }),
}))

//#endregion

import { DBState, popUpEditorStore, selectedCharID, selIdState } from 'src/ts/stores.svelte'
import { liveCharacterCheck } from 'src/ts/globalApi.svelte'
import { postUndoToast } from 'src/ts/toast/toastHost.svelte'
import type { Database, character } from 'src/ts/storage/database.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { getSavedConversation, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import {
    IRIS_CREATE_TOOL, IRIS_DELETE_TOOL, IRIS_PERSONA_TOOL, IRIS_SETTINGS_TOOL, irisCardsMember, readIrisCardShapes, type IrisCardDraft, type IrisLeftReason,
} from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { abortAllUtilityRuns, startUtilityRun } from 'src/ts/process/utility/utilityRuns.svelte'
import { registerWork } from 'src/ts/process/chatOrigin'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock, type FakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, type MemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { openStudio, resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { studioSwitch } from 'src/ts/studio/studioSwitch.svelte'
import { applyHybridCard, noteHybridCardLeft, type HybridCardDeps, type UnattendedApply } from '../irisCardApply'
import { createIrisCardSink } from '../irisCardSink'
import { characterStamp } from '../irisDeleteStamp'
import { evictIrisCards } from '../irisCardLive'
import { parseProposalArgs, snapshotProposal } from '../irisProposal'
import { parseScriptArgs, snapshotScriptProposal } from '../irisScriptProposal'
import { parseListArgs, snapshotListProposal } from '../irisListProposal'
import type { IrisListName } from '../irisListKind'
import { parsePersonaArgs, snapshotPersona } from '../irisPersonaProposal'
import { parseSettingsArgs, snapshotSettings } from '../irisSettingsProposal'
import { ownedFpOf } from '../irisCardFacts'
import { restoreArchivedForWriteQuiet } from 'src/ts/process/coldCharacterAccess'
import { resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { addReadGrant } from 'src/ts/process/mcp/appdata/appDataReadGrants'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { readIrisCard } from '../irisCardLive'
import { ASSISTANT, EPOCH, putBackCharacters, unattendedRun } from './unattendedKit.test-helpers'

//#region fixtures

type Row = Record<string, unknown>
const LUA_ROW = { comment: '', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'x = 1' }] }
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

const mk = (chaId: string, extra: Row = {}): Row => ({
    type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', backgroundHTML: '',
    chatPage: 0, chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    globalLore: [{ key: 'k0', comment: 'E0', content: 'c0', mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 }],
    customscript: [{ comment: 'S0', in: 'in0', out: 'out0', type: 'editinput' }], alternateGreetings: ['g0'],
    triggerscript: [JSON.parse(JSON.stringify(LUA_ROW))], ...extra,
})

const characters = (): Row[] => DBState.db.characters as unknown as Row[]
const named = (chaId: string): Row => characters().find((candidate) => candidate.chaId === chaId)!
const at = (index: number): Row => characters()[index]

function select(index: number): void {
    selectedCharID.set(index)
}

function install(rows: Row[], selected = 0, extra: Row = {}): void {
    DBState.db = {
        formatversion: 5, botPresetsId: 0, botPresets: [], modules: [], enabledModules: [], loadouts: [], plugins: [], pluginCustomStorage: {},
        characterOrder: rows.map((row) => row.chaId), characters: rows, utilityConversations: [], temperature: 80,
        personas: [{ id: 'p1', name: 'Me', personaPrompt: 'old persona', note: '', icon: '' }], selectedPersona: 0, username: 'Me', personaPrompt: 'old persona', userNote: '', userIcon: '',
        ...extra,
    } as unknown as Database
    ;(globalThis as unknown as { __testDBState: unknown }).__testDBState = DBState.db
    select(selected)
    liveCharacterCheck()
}

function seed(...drafts: IrisCardDraft[]): void {
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = [{
        id: 'c1',
        record: { mode: 'utility', workspaceId: null, preset: null, title: 'c1', createdAt: 1, updatedAt: 2 },
        turns: [{ id: 'u1', role: 'user', content: 'x', at: 1 }, { id: 'a1', role: 'assistant', content: 'y', at: 2, state: 'done', irisCards: irisCardsMember(drafts) }],
    }] as unknown as Conversation[]
}

const shape = (n: number) => {
    const read = readIrisCardShapes(getSavedConversation('c1')!.turns.find((turn) => turn.id === 'a1')!)
    return read.kind === 'items' ? read.items.find((item) => item.n === n) : undefined
}
const decidedOf = (n: number) => {
    const found = shape(n)
    return found?.kind === 'decided' ? found.item.outcome : null
}
const pendingItem = (n: number) => {
    const found = shape(n)
    return found?.kind === 'pending' ? found.item : null
}

function sinkOf(toolLimits = { delete: 5, create: 5 }) {
    return createIrisCardSink({ limit: 20, storedPending: 0, toolLimits, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
}

/** A field or script card of `chaId`, built by the tool's own parse and snapshot and stored by the run's sink. */
function draftOf(chaId: string, tool: 'iris-propose-character-edit' | 'iris-propose-script-edit', args: Row): IrisCardDraft {
    const owner = named(chaId) as unknown as character
    const who = { chaId, name: owner.name }
    const made = sinkOf()
    if (tool === 'iris-propose-script-edit') {
        const parsed = parseScriptArgs(args, who)
        if (parsed.ok === false) throw new Error(parsed.error)
        const snapshot = snapshotScriptProposal(owner, parsed.parsed)
        if (snapshot.ok === false) throw new Error(snapshot.error)
        expect(made.sink(snapshot.proposal, { tool, args })).toBe(true)
    } else {
        const parsed = parseProposalArgs(args, who)
        if ('error' in parsed) throw new Error(parsed.error)
        const snapshot = snapshotProposal(owner, parsed.parsed)
        if ('error' in snapshot) throw new Error(snapshot.error)
        expect(made.sink(snapshot.proposal, { tool, args })).toBe(true)
    }
    return made.items()[0]
}

const field = (chaId: string, args: Row) => draftOf(chaId, 'iris-propose-character-edit', args)

const LIST_TOOLS: Record<IrisListName, string> = {
    globalLore: 'iris-propose-lorebook-edit', customscript: 'iris-propose-regex-edit', alternateGreetings: 'iris-propose-greeting-edit',
}

function listCard(chaId: string, list: IrisListName, args: Row): IrisCardDraft {
    const owner = named(chaId) as unknown as character
    const parsed = parseListArgs(list, args, { chaId, name: owner.name })
    if (parsed.ok === false) throw new Error(parsed.error)
    const snapshot = snapshotListProposal(owner, parsed.parsed)
    if (snapshot.ok === false) throw new Error(snapshot.error)
    const made = sinkOf()
    expect(made.sink(snapshot.proposal, { tool: LIST_TOOLS[list], args })).toBe(true)
    return made.items()[0]
}

/** A delete card with the stamp of the character as it reads now, as an unattended run stores it. */
function deleteCard(chaId: string, stamp: string | null = characterStamp(named(chaId) as unknown as character)): IrisCardDraft {
    const made = sinkOf()
    expect(made.sink.storeLifecycle!({ tool: IRIS_DELETE_TOOL, target: { k: 'character', id: chaId }, args: {} })).toBe('stored')
    const draft = made.items()[0]
    return stamp === null ? draft : { ...draft, stamp }
}

function createCard(args: Row): IrisCardDraft {
    const made = sinkOf()
    expect(made.sink.storeLifecycle!({ tool: IRIS_CREATE_TOOL, target: { k: 'new-character' }, args })).toBe('stored')
    return made.items()[0]
}

function personaCard(args: Row): IrisCardDraft {
    const parsed = parsePersonaArgs(args)
    if (parsed.ok === false) throw new Error(parsed.error)
    const snapshot = snapshotPersona('p1', parsed.parsed)
    if (snapshot.ok === false) throw new Error(snapshot.error)
    return { tool: IRIS_PERSONA_TOOL, target: { k: 'persona', id: 'p1' }, args: args as never, fp: ownedFpOf(snapshot.proposal) }
}

function settingsCard(args: Row): IrisCardDraft {
    const parsed = parseSettingsArgs(args)
    if (parsed.ok === false) throw new Error(parsed.error)
    const snapshot = snapshotSettings(parsed.parsed)
    if (snapshot.ok === false) throw new Error(snapshot.error)
    return { tool: IRIS_SETTINGS_TOOL, target: { k: 'settings' }, args: args as never, fp: ownedFpOf(snapshot.proposal) }
}

let clock: FakeClock
let store: MemoryStudioStore
let service: OwnerHistoryService

function build(session = 'p1'): OwnerHistoryService {
    return createOwnerHistoryService({
        store,
        claim: createClaimDouble(),
        clock,
        pageSession: session,
        getVisitId: () => studioScreen.visitId,
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
    })
}

const saves = { count: 0 }
let checked: IrisLeftReason | null = null
const unattended: UnattendedApply = { check: () => checked }
const deps = (extra: Partial<HybridCardDeps> = {}): HybridCardDeps => ({ unattended, loadService: async () => service, requestSave: () => { saves.count += 1 }, now: () => 4242, ...extra })
const apply = (n = 1, extra: Partial<HybridCardDeps> = {}) => applyHybridCard('c1', 'a1', n, deps(extra))

beforeEach(() => {
    h.marks = 0
    h.lock.current = true
    h.lock.judged = 0
    saves.count = 0
    checked = null
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    tracker.character.length = 0
    resetConversationWriter()
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    popUpEditorStore.open = false
    studioSwitch.enabled = true
    clock = createFakeClock(1000)
    store = createMemoryStudioStore({ pageSession: 'p1' })
    service = build()
    install([mk('O'), mk('C')], 0)
    h.grants = createMemoryByteStore()
    evictIrisCards('c1')
})

afterEach(() => {
    abortAllUtilityRuns()
    evictIrisCards('c1')
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    resetResidencyForTest()
    studioSwitch.enabled = false
})

//#endregion

describe('T9 each character card kind writes a closed character', () => {
    const cases: Array<[string, () => IrisCardDraft, (row: Row) => unknown, unknown, unknown]> = [
        ['fields', () => field('C', { description: 'new desc' }), (row) => row.desc, 'new desc', 'd0'],
        ['lorebook', () => listCard('C', 'globalLore', { changes: [{ op: 'change', index: 0, name: 'E0', content: 'new lore' }] }), (row) => (row.globalLore as Row[])[0].content, 'new lore', 'c0'],
        ['regex', () => listCard('C', 'customscript', { changes: [{ op: 'change', index: 0, name: 'S0', out: 'new out' }] }), (row) => (row.customscript as Row[])[0].out, 'new out', 'out0'],
        ['greetings', () => listCard('C', 'alternateGreetings', { changes: [{ op: 'change', index: 0, text: 'new greeting' }] }), (row) => (row.alternateGreetings as string[])[0], 'new greeting', 'g0'],
        ['scripts', () => draftOf('C', 'iris-propose-script-edit', { lua: 'y = 2' }), (row) => ((row.triggerscript as Array<{ effect: Row[] }>)[0].effect[0]).code, 'y = 2', 'x = 1'],
    ]

    test.each(cases)('%s: applied while another character is open, nothing on screen moves, and Undo works after a restart', async (_name, card, read, after, before) => {
        seed(card())
        const screenBefore = { chaId: studioScreen.chaId, open: studioScreen.open }
        const result = await apply()
        expect(result).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(read(named('C'))).toEqual(after)
        expect(decidedOf(1)).toBe('applied')
        expect(tracker.character).toContain('C')
        expect(selIdState.selId).toBe(0)
        expect({ chaId: studioScreen.chaId, open: studioScreen.open }).toEqual(screenBefore)
        expect(h.lock.judged).toBe(1)

        await clock.advance(60_000)
        const restarted = build('p2')
        select(1)
        studioScreen.chaId = 'C'
        await restarted.whenReady(characterOwnerKey('C'))
        expect(restarted.view(characterOwnerKey('C')).done.length).toBeGreaterThan(0)
        expect(restarted.undo(characterOwnerKey('C')).ok).toBe(true)
        expect(read(named('C'))).toEqual(before)
    })

    test('the open character is written without binding the Studio screen to it', async () => {
        seed(field('C', { description: 'new desc' }))
        select(1)
        expect(studioScreen.chaId).not.toBe('C')
        const before = studioScreen.chaId
        expect(await apply()).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(named('C').desc).toBe('new desc')
        expect(studioScreen.chaId).toBe(before)
    })

    test('a history that would not survive a restart leaves the card and writes nothing', async () => {
        seed(field('C', { description: 'new desc' }))
        const forgetful = new Proxy(service, {
            get: (target, key) => {
                if (key === 'view') {
                    return (owner: never) => ({ ...target.view(owner), persisted: false })
                }
                const value: unknown = Reflect.get(target, key)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
        expect(await apply(1, { loadService: async () => forgetful })).toEqual({ kind: 'left', reason: 'failed' })
        expect(named('C').desc).toBe('d0')
        expect(pendingItem(1)).not.toBeNull()
    })
})

// T26 fails on the base: there a history that only lasts until a reload refuses every unattended write. T27 is a guard.
describe('a page without Web Locks, or without a history for another reason', () => {
    /** The page's history service over a claim that answers as `claim` is set up to. */
    function serviceWith(claim: ReturnType<typeof createClaimDouble>): OwnerHistoryService {
        return createOwnerHistoryService({
            store, claim, clock, pageSession: 'p1', getVisitId: () => studioScreen.visitId, getMarkCount: () => h.marks, registerLeaveFlush: () => () => {},
        })
    }

    const cases: Array<[string, () => IrisCardDraft, (row: Row) => unknown, unknown, unknown]> = [
        ['a description', () => field('C', { description: 'new desc' }), (row) => row.desc, 'new desc', 'd0'],
        ['a lorebook entry', () => listCard('C', 'globalLore', { changes: [{ op: 'change', index: 0, name: 'E0', content: 'c1' }] }), (row) => (row.globalLore as Row[])[0].content, 'c1', 'c0'],
        ['a script', () => draftOf('C', 'iris-propose-script-edit', { lua: 'y = 2' }), (row) => ((row.triggerscript as Array<{ effect: Row[] }>)[0].effect[0]).code, 'y = 2', 'x = 1'],
    ]

    test.each(cases)('T26 %s is applied without Web Locks, and Undo gives the old value', async (_name, card, read, after, before) => {
        const claim = createClaimDouble()
        claim.unsupported = true
        service = serviceWith(claim)
        seed(card())

        expect(await apply()).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(read(named('C'))).toEqual(after)
        const owner = characterOwnerKey('C')
        expect(service.view(owner).banner).toBe('noLocks')
        select(1)
        studioScreen.chaId = 'C'
        expect(service.undo(owner).ok).toBe(true)
        expect(read(named('C'))).toEqual(before)
    })

    test.each([
        ['another tab holds the character', (claim: ReturnType<typeof createClaimDouble>) => { claim.forced = 'held' }],
        ['the claim failed', (claim: ReturnType<typeof createClaimDouble>) => { claim.forced = 'failed' }],
        ['the history store is unavailable', () => { store.simulateClose() }],
    ])('T27 %s: the card is left as failed and nothing is written', async (_name, arrange) => {
        const claim = createClaimDouble()
        arrange(claim)
        service = serviceWith(claim)
        seed(field('C', { description: 'new desc' }))

        expect(await apply()).toEqual({ kind: 'left', reason: 'failed' })
        expect(named('C').desc).toBe('d0')
    })
})

describe('T10 a refused write of a second field rolls the first back under the grant', () => {
    test('the closed character holds its old values and the card stays pending', async () => {
        seed(field('C', { description: 'new desc', greeting: 'new hello' }))
        let edits = 0
        const refusing = new Proxy(service, {
            get: (target, key) => {
                const value: unknown = Reflect.get(target, key)
                if (key === 'editField') {
                    return (...args: unknown[]) => (++edits === 2 ? { ok: false, reason: 'precondition' } : (value as (...a: unknown[]) => unknown).apply(target, args))
                }
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
        expect(await apply(1, { loadService: async () => refusing })).toEqual({ kind: 'left', reason: 'failed' })
        expect(edits).toBe(2)
        expect([named('C').desc, named('C').firstMessage]).toEqual(['d0', 'f0'])
        expect(pendingItem(1)).not.toBeNull()
    })
})

describe('the reason a card is left', () => {
    test('a field edited after the suggestion: changed, not decided stale, the edit stays', async () => {
        seed(field('C', { description: 'new desc' }))
        named('C').desc = 'mine'
        expect(await apply()).toEqual({ kind: 'left', reason: 'changed' })
        expect(named('C').desc).toBe('mine')
        expect(pendingItem(1)).not.toBeNull()
    })

    test('the check of the caller answers in the write step, before anything is written', async () => {
        seed(field('C', { description: 'new desc' }))
        checked = 'permission'
        expect(await apply()).toEqual({ kind: 'left', reason: 'permission' })
        expect(named('C').desc).toBe('d0')
        expect(h.lock.judged).toBe(1)
    })

    test('a private character is found before anything settles the card', async () => {
        seed(field('C', { description: 'new desc' }))
        named('C').license = 'private'
        expect(await apply()).toEqual({ kind: 'left', reason: 'private' })
        expect(pendingItem(1)).not.toBeNull()
        expect(h.lock.judged).toBe(0)
    })

    test('a character that turns private after the first check is found in the write step', async () => {
        seed(field('C', { description: 'new desc' }))
        const turning: UnattendedApply = { check: () => { named('C').license = 'private'; return null } }
        expect(await apply(1, { unattended: turning })).toEqual({ kind: 'left', reason: 'private' })
        expect(h.lock.judged).toBe(1)
        expect(named('C').desc).toBe('d0')
        expect(pendingItem(1)).not.toBeNull()
    })

    test('a save lock that answers not current without judging is failed, and a wait of the whole bound is busy', async () => {
        seed(field('C', { description: 'new desc' }))
        h.lock.current = false
        expect(await apply()).toEqual({ kind: 'left', reason: 'failed' })
        const real = Date.now()
        const now = vi.spyOn(Date, 'now').mockReturnValueOnce(real).mockReturnValueOnce(real + 30_000)
        expect(await apply()).toEqual({ kind: 'left', reason: 'busy' })
        now.mockRestore()
        expect(named('C').desc).toBe('d0')
    })

    test('a live run in the chat is busy', async () => {
        seed(field('C', { description: 'new desc' }))
        const run = startUtilityRun('c1')
        expect(await apply()).toEqual({ kind: 'left', reason: 'busy' })
        expect(run).not.toBeNull()
    })

    test('a stub answers not-open with nothing changed, so the caller loads it again', async () => {
        seed(field('C', { description: 'new desc' }))
        named('C').coldstorage = 'u-C'
        expect(await apply()).toEqual({ kind: 'not-open' })
        expect(pendingItem(1)).not.toBeNull()
    })

    test('noteHybridCardLeft stores the reason on the pending item and asks for a save; a decided card is refused', async () => {
        seed(field('C', { description: 'new desc' }))
        checked = 'busy'
        expect(await apply()).toEqual({ kind: 'left', reason: 'busy' })
        expect(noteHybridCardLeft('c1', 'a1', 1, 'busy', { requestSave: () => { saves.count += 1 } })).toBe(true)
        expect(pendingItem(1)?.left).toBe('busy')
        expect(saves.count).toBe(1)
        expect(await applyHybridCard('c1', 'a1', 1, { loadService: async () => service, requestSave: () => {} })).toEqual({ kind: 'not-open' })
        select(1)
        expect(await applyHybridCard('c1', 'a1', 1, { loadService: async () => service, requestSave: () => {} })).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(noteHybridCardLeft('c1', 'a1', 1, 'busy', { requestSave: () => {} })).toBe(false)
    })
})

describe('T19 the old value has no room, so nothing changes', () => {
    test('an old text too long for the turn budget leaves the persona and the card', async () => {
        const long = 'x'.repeat(40_000)
        ;(DBState.db as unknown as Row).utilityHistoryLimits = { turnBytes: 16 * 1024 }
        const personas = (DBState.db as unknown as { personas: Row[] }).personas
        personas[0].personaPrompt = long
        ;(DBState.db as unknown as Row).personaPrompt = long
        seed(personaCard({ description: 'short' }))
        expect(await apply()).toEqual({ kind: 'left', reason: 'undo' })
        expect(personas[0].personaPrompt).toBe(long)
        expect(pendingItem(1)).not.toBeNull()
    })

    test('a nearly full chat leaves the setting and the card', async () => {
        ;(DBState.db as unknown as Row).utilityHistoryLimits = { conversationBytes: 64 * 1024 }
        const card = settingsCard({ temperature: 90 })
        seed(card)
        const held = getSavedConversation('c1')!
        ;(held.turns[0] as unknown as Row).content = 'x'.repeat(65_300)
        expect(await apply()).toEqual({ kind: 'left', reason: 'undo' })
        expect((DBState.db as unknown as Row).temperature).toBe(80)
        expect(pendingItem(1)).not.toBeNull()
    })

    test('with room, the setting and persona are written and their old values kept', async () => {
        seed(settingsCard({ temperature: 90 }), personaCard({ description: 'short' }))
        expect(await apply(1)).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(await apply(2)).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect((DBState.db as unknown as Row).temperature).toBe(90)
        expect((DBState.db as unknown as { personas: Row[] }).personas[0].personaPrompt).toBe('short')
        expect(h.lock.judged).toBe(2)
    })
})

describe('a new character', () => {
    test('is added once without being selected', async () => {
        seed(createCard({ name: 'Mira' }))
        expect(await apply()).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(characters().filter((row) => row.name === 'Mira')).toHaveLength(1)
        expect(selIdState.selId).toBe(0)
    })

    test('the check of the caller leaves it', async () => {
        seed(createCard({ name: 'Mira' }))
        checked = 'editor'
        expect(await apply()).toEqual({ kind: 'left', reason: 'editor' })
        expect(characters()).toHaveLength(2)
    })
})

describe('T18 a delete', () => {
    test('(c) the open character, unchanged, is trashed: nothing is selected, Studio closes, a toast with Undo is posted', async () => {
        seed(deleteCard('O'))
        expect(openStudio({}, null)).toBe(true)
        expect(await apply()).toMatchObject({ kind: 'decided', decision: 'applied' })
        flushSync()
        expect(studioScreen.open).toBe(false)
        expect(named('O').trashTime).toBeTypeOf('number')
        let selected = 0
        selectedCharID.subscribe((value) => { selected = value })()
        expect(selected).toBe(-1)
        expect(postUndoToast).toHaveBeenCalledTimes(1)
    })

    test('(d) a closed one while another is open: the selection and the Studio screen stay', async () => {
        seed(deleteCard('C'))
        expect(openStudio({}, null)).toBe(true)
        expect(await apply()).toMatchObject({ kind: 'decided', decision: 'applied' })
        flushSync()
        expect(named('C').trashTime).toBeTypeOf('number')
        expect(selIdState.selId).toBe(0)
        expect([studioScreen.open, studioScreen.chaId]).toEqual([true, 'O'])
    })

    test('left changed after a new chat message', async () => {
        seed(deleteCard('C'))
        ;(named('C').chats as Array<{ message: unknown[] }>)[0].message.push({ role: 'user', data: 'hi', time: 5 })
        expect(await apply()).toEqual({ kind: 'left', reason: 'changed' })
        expect(named('C').trashTime).toBeUndefined()
    })

    test('left busy while a reply or other work runs in the character', async () => {
        seed(deleteCard('C'))
        const work = registerWork({ chaId: 'C', chatId: 'C-chat' })
        expect(await apply()).toEqual({ kind: 'left', reason: 'busy' })
        expect(named('C').trashTime).toBeUndefined()
        work.end()
        expect(await apply()).toMatchObject({ kind: 'decided', decision: 'applied' })
    })

    test('left failed without a stamp', async () => {
        seed(deleteCard('C', null))
        expect(await apply()).toEqual({ kind: 'left', reason: 'failed' })
        expect(named('C').trashTime).toBeUndefined()
    })

    test('the open character is left while a popup editor is open over it; a closed one is trashed', async () => {
        seed(deleteCard('O'), deleteCard('C'))
        popUpEditorStore.open = true
        expect(await apply(1)).toEqual({ kind: 'left', reason: 'editor' })
        expect(named('O').trashTime).toBeUndefined()
        expect(await apply(2)).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(named('C').trashTime).toBeTypeOf('number')
    })

    test('a private character is left', async () => {
        seed(deleteCard('C'))
        named('C').license = 'private'
        expect(await apply()).toEqual({ kind: 'left', reason: 'private' })
        expect(named('C').trashTime).toBeUndefined()
    })

    test('a press still needs no stamp and needs the character open', async () => {
        seed(deleteCard('C', null))
        expect(await applyHybridCard('c1', 'a1', 1, { requestSave: () => {} })).toEqual({ kind: 'not-open' })
        select(1)
        expect(await applyHybridCard('c1', 'a1', 1, { requestSave: () => {} })).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(at(1).trashTime).toBeTypeOf('number')
    })
})

/** A run nobody watches that may read `chaIds`, over placeholders: what a schedule meets after a restart. */
async function scheduledRun(...chaIds: string[]) {
    await putBackCharacters()
    for (const chaId of chaIds) {
        expect(await addReadGrant(ASSISTANT, chaId, EPOCH)).toBe(true)
    }
    return unattendedRun()
}

const isPlaceholder = (chaId: string): boolean => typeof named(chaId).coldstorage === 'string'

describe('T8 the card made from the copy of a placeholder reads live after the load for the apply', () => {
    const cases: Array<[string, string, Row, string]> = [
        ['fields', 'iris-propose-character-edit', { description: 'new desc' }, 'live'],
        ['a field the stored character lacks', 'iris-propose-character-edit', { replaceGlobalNote: 'new note' }, 'live'],
        ['a field a load fills that the stored character lacks', 'iris-propose-character-edit', { description: 'new desc' }, 'live'],
        ['lorebook', 'iris-propose-lorebook-edit', { changes: [{ op: 'change', index: 0, name: 'E0', content: 'new lore' }] }, 'live'],
        ['regex', 'iris-propose-regex-edit', { changes: [{ op: 'change', index: 0, name: 'S0', out: 'new out' }] }, 'live'],
        ['greetings', 'iris-propose-greeting-edit', { changes: [{ op: 'change', index: 0, text: 'new greeting' }] }, 'live'],
        ['scripts', 'iris-propose-script-edit', { lua: 'y = 2' }, 'live'],
        ['delete', IRIS_DELETE_TOOL, {}, 'live-delete'],
    ]

    test.each(cases)('%s', async (name, tool, args, kind) => {
        if (name === 'a field a load fills that the stored character lacks') {
            delete named('C').desc
        }
        const run = await scheduledRun('C')
        expect(await run.call('app_open_character', { id: 'C' })).toContain('"opened"')
        const answer = await run.call(tool, args)
        expect(answer).toContain('Shown to the user')
        expect(isPlaceholder('C')).toBe(true)
        seed(...run.held.items())

        expect((await restoreArchivedForWriteQuiet('C')).status).toBe('ready')
        evictIrisCards('c1')
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe(kind)
        expect(await apply()).toMatchObject({ kind: 'decided', decision: 'applied' })
    })
})

describe('T18 (a) a delete of a placeholder named by id and never opened, while another character is the current target', () => {
    test('is trashed when it is unchanged, and the list was not changed by the suggestion', async () => {
        install([mk('O'), mk('C'), mk('D')], 0)
        const run = await scheduledRun('C', 'D')
        await run.call('app_open_character', { id: 'D' })
        expect(await run.call(IRIS_DELETE_TOOL, { id: 'C' })).toContain('Shown to the user')
        expect(isPlaceholder('C')).toBe(true)
        seed(...run.held.items())
        expect((await restoreArchivedForWriteQuiet('C')).status).toBe('ready')
        expect(await apply()).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(named('C').trashTime).toBeTypeOf('number')
        expect(named('D').trashTime).toBeUndefined()
    })

    test('is left as changed when the character was edited after the suggestion', async () => {
        const run = await scheduledRun('C')
        expect(await run.call(IRIS_DELETE_TOOL, { id: 'C' })).toContain('Shown to the user')
        seed(...run.held.items())
        expect((await restoreArchivedForWriteQuiet('C')).status).toBe('ready')
        named('C').desc = 'mine'
        expect(await apply()).toEqual({ kind: 'left', reason: 'changed' })
        expect(named('C').trashTime).toBeUndefined()
    })
})
