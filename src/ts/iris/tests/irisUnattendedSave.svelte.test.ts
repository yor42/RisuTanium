// @vitest-environment jsdom
/**
 * The unattended apply over the real store2 save loop: a change and its card's outcome reach the store in the same commit,
 * also when the card is applied while a save pass is between its snapshot and its commit; and a throwing effect, which
 * makes the real `withCurrentTree` answer "not current" after the write, still counts as applied. The page is booted over
 * the memory backend; only app surfaces around it are doubles.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ marks: 0 }))

//#region module mocks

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
vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({ getColdStorageItem: vi.fn() }) as unknown as typeof import('src/ts/process/coldstorage.svelte'))
vi.mock(import('src/ts/media'), () => ({ getImageType: vi.fn() }) as unknown as typeof import('src/ts/media'))
vi.mock(import('src/ts/process/inlayScreen'), () => ({ updateInlayScreen: vi.fn() }) as unknown as typeof import('src/ts/process/inlayScreen'))
vi.mock(import('src/ts/translator/translator'), () => ({ translateHTML: vi.fn() }) as unknown as typeof import('src/ts/translator/translator'))
vi.mock(import('src/ts/process/index.svelte'), () => ({ doingChat: writable(false) }) as unknown as typeof import('src/ts/process/index.svelte'))
vi.mock(import('src/ts/pngChunk'), () => ({ PngChunk: class {} }) as unknown as typeof import('src/ts/pngChunk'))
vi.mock(import('src/ts/media/avatarThumb'), () => ({ getAvatarThumbSrc: vi.fn(), isThumbEligible: vi.fn(() => false) }) as unknown as typeof import('src/ts/media/avatarThumb'))
vi.mock(import('src/ts/caughtErrors'), async (importOriginal) => ({ ...(await importOriginal()), recordCaughtError: vi.fn() }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({ postUndoToast: vi.fn() }))
vi.mock('src/ts/characterMetaLog', () => ({ logChange: vi.fn(), logChanges: vi.fn() }))
//#endregion

import { DBState, selIdState } from 'src/ts/stores.svelte'
import type { Database, character } from 'src/ts/storage/database.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import { assembleDatabase } from 'src/ts/storage/store2/codec'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import type { MemoryBackend } from 'src/ts/storage/store2/backend'
import { bootB, ffSetup, ffTeardown, ffWorld, runLoopWorld, setFfHost, sleepMs, type LoopWorld, type PageB } from 'src/ts/storage/tests/store2/ffFixtures'
import { parsedKey, until } from 'src/ts/storage/tests/store2/lineFixtures'
import { getSavedConversation, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { IRIS_CREATE_TOOL, IRIS_PERSONA_TOOL, IRIS_SETTINGS_TOOL, irisCardsMember, readIrisCardShapes, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { moduleWriteTargetId } from 'src/ts/studio/assets/openModuleForm.svelte'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { applyHybridCard, type HybridCardDeps } from '../irisCardApply'
import { createIrisCardSink } from '../irisCardSink'
import { evictIrisCards } from '../irisCardLive'
import { parseListArgs, snapshotListProposal } from '../irisListProposal'
import { parsePersonaArgs, snapshotPersona } from '../irisPersonaProposal'
import { parseSettingsArgs, snapshotSettings } from '../irisSettingsProposal'
import { parsePresetFieldArgs, snapshotPresetFields } from '../irisPresetProposal'
import { assignPresetIds } from 'src/ts/storage/presetMeta'
import { presetNamed } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { parseModuleFieldArgs, snapshotModuleFields } from '../irisModuleProposal'
import { ownedFpOf } from '../irisCardFacts'

type Row = Record<string, unknown>

let memory: MemoryBackend
let page: PageB
let loop: LoopWorld
let service: OwnerHistoryService
/** What every commit so far held, read back from the store the way a reload reads it. */
let commits: Database[]
/** Awaited before the next commit write when set, and cleared by that write. */
let gate: Promise<void> | null
let stopEffects: () => void
let held: boolean

const live = () => DBState.db as unknown as Row
const rows = () => live().characters as Row[]
const named = (db: Database, chaId: string) => (db.characters as unknown as Row[]).find((row) => row.chaId === chaId)!

function requestPass(): void {
    loop.state.due = true
    loop.state.dirty = true
}

async function assembledNow(): Promise<Database> {
    const key = (await parsedKey(memory)).current!.key
    const read = await readTreeBytes(memory, key)
    if (read.status !== 'ok') {
        throw new Error(`The committed tree read ${read.status}.`)
    }
    return assembleDatabase(read.tree.manifest, read.tree.source)
}

function sinkOf() {
    return createIrisCardSink({ limit: 20, storedPending: 0, toolLimits: { delete: 5, create: 5 }, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
}

interface Card {
    draft: () => IrisCardDraft
    /** Whether the change of the card is in `db`. */
    changed: (db: Database) => boolean
}

const CARDS: Record<string, Card> = {
    lorebook: {
        draft: () => {
            const owner = rows().find((row) => row.chaId === 'C') as unknown as character
            const args = { changes: [{ op: 'add', comment: 'Added', keys: ['k'], content: 'added lore' }] }
            const parsed = parseListArgs('globalLore', args, { chaId: 'C', name: owner.name })
            if (parsed.ok === false) throw new Error(parsed.error)
            const snapshot = snapshotListProposal(owner, parsed.parsed)
            if (snapshot.ok === false) throw new Error(snapshot.error)
            const made = sinkOf()
            expect(made.sink(snapshot.proposal, { tool: 'iris-propose-lorebook-edit', args })).toBe(true)
            return made.items()[0]
        },
        changed: (db) => (named(db, 'C').globalLore as Row[]).some((entry) => entry.content === 'added lore'),
    },
    create: {
        draft: () => {
            const made = sinkOf()
            expect(made.sink.storeLifecycle!({ tool: IRIS_CREATE_TOOL, target: { k: 'new-character' }, args: { name: 'Mira' } })).toBe('stored')
            return made.items()[0]
        },
        changed: (db) => (db.characters as unknown as Row[]).some((row) => row.name === 'Mira'),
    },
    persona: {
        draft: () => {
            const parsed = parsePersonaArgs({ description: 'new persona' })
            if (parsed.ok === false) throw new Error(parsed.error)
            const snapshot = snapshotPersona('p1', parsed.parsed)
            if (snapshot.ok === false) throw new Error(snapshot.error)
            return { tool: IRIS_PERSONA_TOOL, target: { k: 'persona', id: 'p1' }, args: { description: 'new persona' }, fp: ownedFpOf(snapshot.proposal) }
        },
        changed: (db) => (db.personas as unknown as Row[])[0].personaPrompt === 'new persona',
    },
    setting: {
        draft: () => {
            const parsed = parseSettingsArgs({ temperature: 90 })
            if (parsed.ok === false) throw new Error(parsed.error)
            const snapshot = snapshotSettings(parsed.parsed)
            if (snapshot.ok === false) throw new Error(snapshot.error)
            return { tool: IRIS_SETTINGS_TOOL, target: { k: 'settings' }, args: { temperature: 90 }, fp: ownedFpOf(snapshot.proposal) }
        },
        changed: (db) => (db as unknown as Row).temperature === 90,
    },
    preset: {
        draft: () => {
            const id = (live().botPresets as Row[])[1].id as string
            const parsed = parsePresetFieldArgs({ name: 'Renamed preset' })
            if (parsed.ok === false) throw new Error(parsed.error)
            const made = snapshotPresetFields(id, parsed.parsed)
            if (made.ok === false) throw new Error(made.error)
            return { tool: 'iris-propose-preset-edit', target: { k: 'preset', id }, args: { name: 'Renamed preset' }, fp: ownedFpOf(made.proposal) }
        },
        changed: (db) => (db.botPresets as unknown as Row[])[1].name === 'Renamed preset',
    },
    module: {
        draft: () => {
            const parsed = parseModuleFieldArgs({ description: 'new module text' })
            if (parsed.ok === false) throw new Error(parsed.error)
            const made = snapshotModuleFields('M1', 'C', parsed.parsed)
            if (made.ok === false) throw new Error(made.error)
            return { tool: 'iris-propose-module-edit', target: { k: 'module', id: 'M1', cha: 'C' }, args: { description: 'new module text' }, fp: ownedFpOf(made.proposal) }
        },
        changed: (db) => (db.modules as unknown as Row[]).find((row) => row.id === 'M1')!.description === 'new module text',
    },
}

const decidedIn = (db: Database, n: number): boolean => {
    const conversation = (db as unknown as { utilityConversations?: Conversation[] }).utilityConversations?.find((item) => item.id === 'c1')
    const turn = conversation?.turns.find((item) => item.id === 'a1')
    const read = turn === undefined ? null : readIrisCardShapes(turn)
    return read !== null && read.kind === 'items' && read.items.find((item) => item.n === n)?.kind === 'decided'
}

const deps = (): HybridCardDeps => ({ unattended: { check: () => null }, loadService: async () => service, requestSave: requestPass, now: () => 4242 })

async function waitSaved(count: number): Promise<void> {
    await until(() => loop.state.saved >= count, 'the commit', 8000)
}

beforeEach(async () => {
    ffSetup()
    setFfHost('plain')
    resetConversationWriter()
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    const world = await ffWorld()
    memory = world.memory
    page = await bootB(memory)
    DBState.db = page.db
    selIdState.selId = 0
    loop = runLoopWorld(page.context, DBState.db)
    installCharacterSaveMarks({ tracker: loop.tracker, schedule: requestPass })
    const db = live()
    db.archiveCharacters = false
    db.temperature = 80
    db.personas = [{ id: 'p1', name: 'Me', personaPrompt: 'old persona', note: '', icon: '' }]
    db.selectedPersona = 0
    db.username = 'Me'
    db.personaPrompt = 'old persona'
    db.userNote = ''
    db.userIcon = ''
    db.modules = [{ id: 'M1', name: 'Mod', description: 'd0' }]
    db.enabledModules = []
    db.botPresets = [presetNamed('A'), presetNamed('B')]
    db.botPresetsId = 0
    assignPresetIds(DBState.db)
    db.utilityConversations = []
    rows().push({ type: 'character', chaId: 'C', name: 'Cee', desc: 'd0', firstMessage: '', chats: [], chatPage: 0, globalLore: [], customscript: [], alternateGreetings: [], modules: ['M1'] })
    ;(db.characterOrder as string[]).push('C')
    // The app's own change effects, which are what mark the module list and the settings for a pass.
    const { registerDbChangeEffects } = await vi.importActual<typeof import('src/ts/storage/dbChangeEffects.svelte')>('src/ts/storage/dbChangeEffects.svelte')
    stopEffects = $effect.root(() => {
        registerDbChangeEffects({ tracker: loop.tracker, markChanged: requestPass })
    })
    flushSync()
    loop.mark('C')
    await waitSaved(1)
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }), claim: createClaimDouble(), clock: createFakeClock(1000), pageSession: 'p1',
        getVisitId: () => '', getMarkCount: () => 0, registerLeaveFlush: () => () => {}, openModuleId: moduleWriteTargetId,
    })
    commits = []
    gate = null
    held = false
    for (const method of ['casCommit', 'commitOrdinary'] as const) {
        const write = (memory[method] as (...args: unknown[]) => Promise<unknown>).bind(memory)
        vi.spyOn(memory, method).mockImplementation((async (...args: unknown[]) => {
            if (gate !== null) {
                const waited = gate
                gate = null
                held = true
                await waited
            }
            const outcome = await write(...args)
            commits.push(await assembledNow())
            return outcome
        }) as never)
    }
})

afterEach(() => {
    stopEffects()
    evictIrisCards('c1')
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    ffTeardown()
    setFfHost()
})

async function seed(names: string[]): Promise<void> {
    const drafts = names.map((name) => CARDS[name].draft())
    live().utilityConversations = [{
        id: 'c1',
        record: { mode: 'utility', workspaceId: null, preset: null, title: 'c1', createdAt: 1, updatedAt: 2 },
        turns: [{ id: 'u1', role: 'user', content: 'x', at: 1 }, { id: 'a1', role: 'assistant', content: 'y', at: 2, state: 'done', irisCards: irisCardsMember(drafts) }],
    }]
    const before = loop.state.saved
    requestPass()
    await waitSaved(before + 1)
}

/** Holds the next save pass after its snapshot, at its commit write; `release` lets it land. */
async function holdNextPass(): Promise<() => void> {
    let release: () => void = () => {}
    gate = new Promise<void>((resolve) => { release = resolve })
    held = false
    rows()[0].personality = 'an edit that starts a pass'
    loop.mark(String(rows()[0].chaId))
    await until(() => held, 'the held pass', 8000)
    return release
}

describe('T13 a card applied while a save pass is between its snapshot and its commit', () => {
    test.each([['lorebook'], ['create'], ['persona'], ['module'], ['lorebook', 'persona', 'preset', 'setting', 'module', 'create']])(
        '%s: every commit holds both the change and the outcome, or neither', async (...names) => {
            await seed(names)
            commits.length = 0
            const release = await holdNextPass()
            const applying = (async () => {
                for (let n = 1; n <= names.length; n++) {
                    expect(await applyHybridCard('c1', 'a1', n, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
                }
            })()
            // Long enough for a write that did not wait to have happened, a first load of its code included.
            await Promise.race([applying, sleepMs(1000)])
            // The write waits for the save lock, which the held pass owns.
            expect(names.filter((name) => CARDS[name].changed(DBState.db))).toEqual([])
            release()
            await applying
            await until(async () => {
                const last = commits.at(-1)
                return last !== undefined && names.every((name, at) => CARDS[name].changed(last) && decidedIn(last, at + 1))
            }, 'the change and the outcome in the store', 8000)
            for (const db of commits) {
                for (const [at, name] of names.entries()) {
                    expect([name, CARDS[name].changed(db)]).toEqual([name, decidedIn(db, at + 1)])
                }
            }
        })
})

describe('T23 an effect that throws after the write', () => {
    test('the real save lock answers not current, the card counts as applied and the next card goes on', async () => {
        await seed(['setting', 'persona'])
        const stop = $effect.root(() => {
            $effect(() => {
                if (live().temperature === 90) {
                    throw new Error('an effect failed')
                }
            })
        })
        flushSync()
        const first = await applyHybridCard('c1', 'a1', 1, deps())
        stop()
        expect(first).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(live().temperature).toBe(90)
        expect(readIrisCardShapes(getSavedConversation('c1')!.turns[1])).toMatchObject({ items: [{ kind: 'decided' }, { kind: 'pending' }] })
        expect(await applyHybridCard('c1', 'a1', 2, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(console.error).toHaveBeenCalled()
    })
})
