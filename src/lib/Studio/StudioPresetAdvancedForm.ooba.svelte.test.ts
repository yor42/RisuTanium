// @vitest-environment jsdom
/**
 * The Ooba rows of the preset advanced form over the real history service on the memory doubles, the real preset adapter
 * and producers and the real English `language`: which parameter and argument rows show for the preset's own model, switch
 * and mode (P-c3), the custom stop strings for `ooba` (P-c3b), the optional switch and its steps (P-c7), the inherited note
 * (P-c8), the display of an absent or foreign parameter leaf (P-c8b) and the reworded classic link (L-c1).
 * MOCKED: the page store, the platform and plugin modules, the model data store and the two OpenRouter fetches.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    marks: 0,
    selection: { selId: 0 },
    quick: { open: true },
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => h.marks,
    getFileSrc: async (path: string, use: string) => `blob:${use}:${path}`,
    readImage: () => Promise.resolve(undefined),
    saveAsset: vi.fn(),
    downloadFile: vi.fn(),
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    aiWatermarkingLawApplies: () => false,
}))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown })
    return {
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        CharConfigSubMenu: writable(0),
        SettingsMenuIndex: writable(-1),
        botMakerMode: writable(false),
        sideBarStore: writable(false),
        frozenSaveKeysStore: writable([]),
        selectedCharID: writable(0),
        clearCharEmotionCache: vi.fn(),
        DBState: state,
        get selIdState() { return h.selection },
        get QuickSettings() { return h.quick },
    }
})
vi.mock('src/ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('src/ts/alertPrompts', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alertPrompts')>()), pageCovered: () => false }))
vi.mock('src/ts/horde/getModels', () => ({ getHordeModels: vi.fn(async () => []) }))
vi.mock('src/ts/model/modelData/modelDataStore', () => ({ startModelData: vi.fn(), refreshModelDataNow: vi.fn(), refreshAllNow: vi.fn(async () => {}) }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/plugins/plugins.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { customProviderStore: writable([]), pluginV2: { providerOptions: new Map(), providers: new Map() } }
})
vi.mock('src/ts/plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))
vi.mock('src/ts/model/openrouter', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/model/openrouter')>()),
    getOpenRouterProviders: vi.fn(async () => []),
    getOpenRouterModels: vi.fn(async () => []),
}))

import { DBState } from 'src/ts/stores.svelte'
import { languageEnglish } from 'src/lang/en'
import { defaultOoba, presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { resetAddedModelsForTests } from 'src/ts/model/modelData/addedModels.svelte'
import { resetModelDataForTests } from 'src/ts/model/modelData/modelDataService.svelte'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { setMacroIndexForTests } from 'src/ts/studio/longText/macroIndexService'
import { createMacroIndex } from 'src/ts/studio/longText/macroIndex'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import StudioPresetAdvancedForm from './StudioPresetAdvancedForm.svelte'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const oobaOf = (holder: Record<string, unknown>): Record<string, unknown> => holder.ooba as Record<string, unknown>
const argsOf = (holder: Record<string, unknown>): Record<string, unknown> => holder.reverseProxyOobaArgs as Record<string, unknown>

// The data-path strings the form is expected to render, written out so a renamed or dropped row fails here.
const PARAMS = [
    'presetOobaRepetitionPenalty',
    'presetOobaLengthPenalty',
    'presetOobaTopK',
    'presetOobaTopP',
    'presetOobaTypicalP',
    'presetOobaTopA',
    'presetOobaNoRepeatNgramSize',
    'presetOobaDoSample',
    'presetOobaAddBosToken',
    'presetOobaBanEosToken',
    'presetOobaSkipSpecialTokens',
    'presetOobaUseName',
]
const COMMON = [
    'presetOobaArgTokenizer',
    'presetOobaArgMinP',
    'presetOobaArgTopK',
    'presetOobaArgRepetitionPenalty',
    'presetOobaArgRepetitionPenaltyRange',
    'presetOobaArgTypicalP',
    'presetOobaArgTfs',
    'presetOobaArgTopA',
    'presetOobaArgEpsilonCutoff',
    'presetOobaArgEtaCutoff',
    'presetOobaArgGuidanceScale',
    'presetOobaArgPenaltyAlpha',
    'presetOobaArgMirostatMode',
    'presetOobaArgMirostatTau',
    'presetOobaArgMirostatEta',
    'presetOobaArgEncoderRepetitionPenalty',
    'presetOobaArgNoRepeatNgramSize',
    'presetOobaArgMinLength',
    'presetOobaArgNumBeams',
    'presetOobaArgLengthPenalty',
    'presetOobaArgTruncationLength',
    'presetOobaArgMaxTokensSecond',
    'presetOobaArgNegativePrompt',
    'presetOobaArgCustomTokenBans',
    'presetOobaArgGrammarString',
    'presetOobaArgTemperatureLast',
    'presetOobaArgDoSample',
    'presetOobaArgEarlyStopping',
    'presetOobaArgAutoMaxNewTokens',
    'presetOobaArgBanEosToken',
    'presetOobaArgAddBosToken',
    'presetOobaArgSkipSpecialTokens',
]
const INSTRUCT_ROWS = ['presetOobaArgName1Instruct', 'presetOobaArgName2Instruct', 'presetOobaArgContextInstruct', 'presetOobaArgSystemMessage']
const CHAT_ROWS = ['presetOobaArgName1', 'presetOobaArgName2', 'presetOobaArgContext', 'presetOobaArgGreeting']
const CHAT_INSTRUCT_ROW = 'presetOobaArgChatInstructCommand'
const MODE = 'presetOobaArgsMode'

function makeAck(clock: FakeClock): SaveAck {
    const deps: SaveAckDeps = {
        getMarkCount: () => h.marks,
        getCommittedMarkCount: () => 0,
        afterNextCommit: () => {},
        requestSaveNow: () => {},
        getPeerSaveCount: () => 0,
        onStopped: () => () => {},
        isStopped: () => false,
        subscribeFailure: () => () => {},
        currentFailure: () => null,
        frozenKeys: () => new Set<string>(),
        isCharacterUnsavable: () => false,
        onPassStart: () => () => {},
        visible: () => true,
        onVisibilityChange: () => () => {},
        clock,
    }
    return createSaveAck(deps)
}

let service: OwnerHistoryService
let ids: string[]
let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

function makeService(): void {
    const clock = createFakeClock()
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        registerLeaveFlush: () => () => {},
    })
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests(makeAck(clock))
}

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
    await drainMicrotasks()
    flushSync()
}

async function mountPreset(index: number): Promise<void> {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = mount(StudioPresetAdvancedForm, { target: host, props: { presetId: ids[index] } })
    mounted.push({ app, host })
    flushSync()
    await settle()
}

async function unmountAll(): Promise<void> {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
}

// Preset 0 is active on an OpenAI model with the default Ooba parameters; presets 1 and 2 are built by the real producer
// from the working settings, so each holds its own `ooba` and `reverseProxyOobaArgs`.
function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a=A'), presetNamed('B', 'b=B'), presetNamed('C', 'c=C')], 0, 'a=A')
    dbBag().showUnrecommended = false
    dbBag().aiModel = 'gpt4o'
    dbBag().subModel = 'gpt4o'
    dbBag().dynamicModelRegistry = true
    dbBag().customModels = []
    dbBag().reverseProxyOobaMode = false
    dbBag().useInstructPrompt = false
    dbBag().instructChatTemplate = 'chatml'
    dbBag().customProxyRequestModel = ''
    dbBag().openrouterRequestModel = 'working/model'
    dbBag().ooba = structuredClone(defaultOoba)
    dbBag().reverseProxyOobaArgs = { mode: 'instruct' }
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
}

const owner = (index: number) => presetOwnerKey(ids[index])
const providerRow = (path: string) => document.querySelector<HTMLElement>(`[data-section="provider"] [data-path="${path}"]`)
const providerPaths = (): string[] => [...new Set([...document.querySelectorAll<HTMLElement>('[data-section="provider"] [data-path]')].map((element) => element.dataset.path ?? ''))]
const paramPaths = (): string[] => providerPaths().filter((path) => path.startsWith('presetOoba') && !path.startsWith('presetOobaArg'))
const argPaths = (): string[] => providerPaths().filter((path) => path.startsWith('presetOobaArg') && path !== MODE)
const partIn = (path: string, part: string): HTMLElement | null => providerRow(path)?.querySelector<HTMLElement>(`[data-part="${part}"]`) ?? null
const part = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-section="provider"] [data-part="${name}"]`)
const switchOf = (path: string): HTMLInputElement | null => providerRow(path)?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null
const sliderOf = (path: string): HTMLElement | null => providerRow(path)?.querySelector<HTMLElement>('[role="slider"]') ?? null

function click(element: HTMLElement | null): void {
    expect(element).not.toBeNull()
    element?.click()
    flushSync()
}

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    studioScreen.visitId = 'v1'
    studioScreen.open = true
    localStorage.clear()
    resetModelDataForTests()
    resetAddedModelsForTests()
    seed()
    makeService()
    setMacroIndexForTests(createMacroIndex([{ name: 'char', aliases: [], summary: 'char', usage: null, docOnly: false, internalOnly: false, blockSyntax: false, deprecated: null }]))
})

afterEach(async () => {
    setMacroIndexForTests(null)
    await unmountAll()
    resetStudioHistoryAccessorForTests()
    resetStudioScreenForTests()
    resetModelDataForTests()
    resetAddedModelsForTests()
})

describe('P-c3: the rows follow the preset own model, switch and mode (acceptance of the feature; fails on the base only because the rows do not exist)', () => {
    test('ooba: the common arguments only, no mode choice, no mode rows, no parameters', async () => {
        dbBag().aiModel = 'ooba'
        await mountPreset(0)
        expect(argPaths()).toEqual(COMMON)
        expect(argPaths()).toHaveLength(32)
        expect(providerRow(MODE)).toBeNull()
        expect(paramPaths()).toEqual([])
    })

    test.each([
        ['instruct', [...INSTRUCT_ROWS, ...COMMON]],
        ['chat', [...CHAT_ROWS, ...COMMON]],
        ['chat-instruct', [...CHAT_ROWS, CHAT_INSTRUCT_ROW, ...COMMON]],
    ])('reverse_proxy with the Ooba switch on, mode %s: the mode choice and that mode rows', async (mode, expected) => {
        dbBag().aiModel = 'reverse_proxy'
        dbBag().reverseProxyOobaMode = true
        argsOf(dbBag()).mode = mode
        await mountPreset(0)
        expect(providerRow(MODE)).not.toBeNull()
        expect(providerRow(MODE)?.querySelector('select')?.value).toBe(mode)
        expect(argPaths()).toEqual(expected)
        expect(paramPaths()).toEqual([])
    })

    test.each([
        ['reverse_proxy with the switch off', { aiModel: 'reverse_proxy', subModel: 'gpt4o', reverseProxyOobaMode: false }],
        ['gpt4o with the switch on', { aiModel: 'gpt4o', subModel: 'gpt4o', reverseProxyOobaMode: true }],
        ['a sub model ooba', { aiModel: 'gpt4o', subModel: 'ooba', reverseProxyOobaMode: false }],
        ['textgen_webui with the switch on', { aiModel: 'textgen_webui', subModel: 'gpt4o', reverseProxyOobaMode: true }],
    ])('%s: no argument rows and no mode choice', async (_name, working) => {
        Object.assign(dbBag(), working)
        await mountPreset(0)
        expect(argPaths()).toEqual([])
        expect(providerRow(MODE)).toBeNull()
    })

    test.each(['textgen_webui', 'mancer', 'local_x', 'hf:::x'])('%s: the 12 parameters, in classic order, and no arguments', async (model) => {
        dbBag().aiModel = model
        await mountPreset(0)
        expect(paramPaths()).toEqual(PARAMS)
        expect(argPaths()).toEqual([])
    })

    test.each(['gpt4o', 'ooba', 'reverse_proxy', 'openrouter/x', 'kobold'])('%s: no parameters', async (model) => {
        dbBag().aiModel = model
        await mountPreset(0)
        expect(paramPaths()).toEqual([])
    })

    test('an inactive preset on reverse_proxy in chat mode shows the chat rows while the working mode is instruct', async () => {
        dbBag().reverseProxyOobaMode = true
        Object.assign(slotBag(1), { aiModel: 'reverse_proxy' })
        argsOf(slotBag(1)).mode = 'chat'
        await mountPreset(1)
        expect(argPaths()).toEqual([...CHAT_ROWS, ...COMMON])
        expect(providerRow(MODE)?.querySelector('select')?.value).toBe('chat')
    })

    test('an inactive preset on ooba shows the arguments while the working model is gpt4o, and the reverse', async () => {
        Object.assign(slotBag(1), { aiModel: 'ooba' })
        await mountPreset(1)
        expect(argPaths()).toEqual(COMMON)
        await unmountAll()
        dbBag().aiModel = 'ooba'
        Object.assign(slotBag(2), { aiModel: 'gpt4o' })
        await mountPreset(2)
        expect(argPaths()).toEqual([])
    })

    test('an inactive preset on textgen_webui shows the parameters while the working model is gpt4o', async () => {
        Object.assign(slotBag(1), { aiModel: 'textgen_webui' })
        await mountPreset(1)
        expect(paramPaths()).toEqual(PARAMS)
    })
})

describe('P-c3b: ooba takes the custom stop strings (reproducer on the base: the model set excluded ooba)', () => {
    const stops = () => document.querySelector('[data-section="parameters"] [data-path="presetLocalStopStrings"]')

    test.each([['ooba', true], ['textgen_webui', true], ['gpt4o', false], ['reverse_proxy', false]] as const)('%s shows the stop strings: %s', async (model, shown) => {
        dbBag().aiModel = model
        await mountPreset(0)
        expect(stops() !== null).toBe(shown)
    })
})

describe('P-c7: an optional argument is off while null or missing; the switch writes one step each way', () => {
    const MIN_P = 'presetOobaArgMinP'
    const TOKENIZER = 'presetOobaArgTokenizer'
    const DO_SAMPLE = 'presetOobaArgDoSample'

    beforeEach(() => {
        dbBag().aiModel = 'ooba'
    })

    test('a missing key reads off; switching on writes the kind starting value 0, false and an empty text', async () => {
        await mountPreset(0)
        for (const path of [MIN_P, TOKENIZER, DO_SAMPLE]) {
            expect(switchOf(path)?.checked, path).toBe(false)
            expect(partIn(path, 'studio-preset-optional-off'), path).not.toBeNull()
        }
        click(switchOf(MIN_P))
        click(switchOf(TOKENIZER))
        click(switchOf(DO_SAMPLE))
        await settle()
        expect(argsOf(dbBag()).min_p).toBe(0)
        expect(argsOf(dbBag()).tokenizer).toBe('')
        expect(argsOf(dbBag()).do_sample).toBe(false)
        for (const path of [MIN_P, TOKENIZER, DO_SAMPLE]) {
            expect(switchOf(path)?.checked, path).toBe(true)
            expect(partIn(path, 'studio-preset-optional-value'), path).not.toBeNull()
        }
    })

    test('switching off writes null in one step, and one undo puts the value back; an undo of switching on removes the key', async () => {
        argsOf(dbBag()).min_p = 0.5
        await mountPreset(0)
        expect(switchOf(MIN_P)?.checked).toBe(true)
        click(switchOf(MIN_P))
        await settle()
        expect(Object.hasOwn(argsOf(dbBag()), 'min_p')).toBe(true)
        expect(argsOf(dbBag()).min_p).toBeNull()
        expect(switchOf(MIN_P)?.checked).toBe(false)
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(argsOf(dbBag()).min_p).toBe(0.5)
        expect(switchOf(MIN_P)?.checked).toBe(true)

        click(switchOf(TOKENIZER))
        await settle()
        expect(argsOf(dbBag()).tokenizer).toBe('')
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(Object.hasOwn(argsOf(dbBag()), 'tokenizer')).toBe(false)
        expect(switchOf(TOKENIZER)?.checked).toBe(false)
    })

    test('a stored null reads off, switching on writes 0 and the undo puts the null back', async () => {
        argsOf(dbBag()).min_p = null
        await mountPreset(0)
        expect(switchOf(MIN_P)?.checked).toBe(false)
        click(switchOf(MIN_P))
        await settle()
        expect(argsOf(dbBag()).min_p).toBe(0)
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(argsOf(dbBag()).min_p).toBeNull()
    })

    test('a stored value of another type shows as on with its JSON, and the switch turns it off and back', async () => {
        argsOf(dbBag()).min_p = '0.3'
        await mountPreset(0)
        expect(switchOf(MIN_P)?.checked).toBe(true)
        expect((partIn(MIN_P, 'studio-preset-optional-foreign') as HTMLInputElement | null)?.value).toBe('"0.3"')
        click(switchOf(MIN_P))
        await settle()
        expect(argsOf(dbBag()).min_p).toBeNull()
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(argsOf(dbBag()).min_p).toBe('0.3')
    })

    test('the boolean choice writes true or false, and the writes go to the preset own copy when it is inactive', async () => {
        Object.assign(slotBag(1), { aiModel: 'ooba' })
        await mountPreset(1)
        click(switchOf(DO_SAMPLE))
        await settle()
        expect(argsOf(slotBag(1)).do_sample).toBe(false)
        const buttons = providerRow(DO_SAMPLE)?.querySelectorAll<HTMLButtonElement>('[data-part="studio-preset-optional-value"] button') ?? []
        expect(buttons).toHaveLength(2)
        click(buttons[0])
        await settle()
        expect(argsOf(slotBag(1)).do_sample).toBe(true)
        expect(Object.hasOwn(argsOf(dbBag()), 'do_sample'), 'the working copy is untouched').toBe(false)
    })

    test('typing writes the number and the text of an argument that is on, as one undoable step each', async () => {
        argsOf(dbBag()).min_p = 0.5
        argsOf(dbBag()).tokenizer = 'a'
        await mountPreset(0)
        const number = providerRow(MIN_P)?.querySelector<HTMLInputElement>('input[type="number"]') ?? null
        expect(number).not.toBeNull()
        if (number) {
            number.value = '0.25'
            number.dispatchEvent(new Event('input', { bubbles: true }))
        }
        const text = providerRow(TOKENIZER)?.querySelector<HTMLInputElement>('[data-part="studio-preset-optional-value"]') ?? null
        expect(text).not.toBeNull()
        if (text) {
            text.value = 'abc'
            text.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
        }
        flushSync()
        await settle()
        expect(argsOf(dbBag()).min_p).toBe(0.25)
        expect(argsOf(dbBag()).tokenizer).toBe('abc')
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(argsOf(dbBag()).tokenizer).toBe('a')
        expect(argsOf(dbBag()).min_p).toBe(0.25)
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(argsOf(dbBag()).min_p).toBe(0.5)
    })

    test('the argument label is the classic prose text for the eight prose rows and the identifier for the others', async () => {
        dbBag().aiModel = 'reverse_proxy'
        dbBag().reverseProxyOobaMode = true
        await mountPreset(0)
        expect(providerRow('presetOobaArgName1Instruct')?.textContent).toContain(languageEnglish.studioPresetOobaUserPrefix)
        expect(providerRow(MIN_P)?.textContent).toContain('min_p')
    })
})

describe('P-c8: the inherited note', () => {
    const note = () => part('studio-preset-ooba-inherited')

    test('an inactive preset without an ooba object shows it until the first edit saves the whole object', async () => {
        Object.assign(slotBag(1), { aiModel: 'textgen_webui' })
        delete slotBag(1).ooba
        await mountPreset(1)
        expect(note()?.textContent).toBe(languageEnglish.studioPresetOobaInherited)
        expect(service.editValue(owner(1), 'presetOobaTopK', 33)).toEqual({ ok: true })
        await settle()
        expect(note()).toBeNull()
        expect(oobaOf(slotBag(1)).top_k).toBe(33)
    })

    test('an inactive preset with its own ooba, and the active preset, never show it', async () => {
        Object.assign(slotBag(1), { aiModel: 'textgen_webui' })
        await mountPreset(1)
        expect(note()).toBeNull()
        await unmountAll()
        dbBag().aiModel = 'textgen_webui'
        delete slotBag(0).ooba
        await mountPreset(0)
        expect(note()).toBeNull()
    })
})

describe('P-c8b: an absent or foreign parameter leaf shows what the writer compares against', () => {
    const textOfSlider = (path: string): string => sliderOf(path)?.querySelector('span')?.textContent?.trim() ?? ''
    const unsaved = (path: string) => partIn(path, 'studio-preset-ooba-unsaved')
    const leafNotSet = (path: string) => partIn(path, 'studio-preset-ooba-leaf-not-set')
    const notSet = (path: string) => partIn(path, 'studio-preset-not-set')
    const REP = 'presetOobaRepetitionPenalty'
    const SKIP = 'presetOobaSkipSpecialTokens'

    test('the active preset shows the working default with the unsaved note, and the first edit removes the note', async () => {
        dbBag().aiModel = 'textgen_webui'
        delete oobaOf(dbBag()).repetition_penalty
        delete oobaOf(dbBag()).skip_special_tokens
        await mountPreset(0)
        expect(sliderOf(REP)?.getAttribute('aria-valuenow')).toBe('1.15')
        expect(textOfSlider(REP)).toBe('1.15')
        expect(unsaved(REP)).not.toBeNull()
        expect(notSet(REP)).toBeNull()
        expect(leafNotSet(REP)).toBeNull()
        expect(switchOf(SKIP)?.checked).toBe(true)
        expect(unsaved(SKIP)).not.toBeNull()
        expect(Object.hasOwn(oobaOf(dbBag()), 'repetition_penalty'), 'viewing writes nothing').toBe(false)

        sliderOf(REP)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
        flushSync()
        await settle()
        expect(oobaOf(dbBag()).repetition_penalty).toBeCloseTo(1.16, 5)
        expect(unsaved(REP)).toBeNull()
    })

    test('a click on an absent active check stores the opposite, and its undo stores the default again', async () => {
        dbBag().aiModel = 'textgen_webui'
        delete oobaOf(dbBag()).skip_special_tokens
        await mountPreset(0)
        click(switchOf(SKIP))
        await settle()
        expect(oobaOf(dbBag()).skip_special_tokens).toBe(false)
        expect(switchOf(SKIP)?.checked).toBe(false)
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(Object.hasOwn(oobaOf(dbBag()), 'skip_special_tokens')).toBe(true)
        expect(oobaOf(dbBag()).skip_special_tokens).toBe(true)
        expect(switchOf(SKIP)?.checked).toBe(true)
    })

    test('an inactive own ooba lacking the leaf shows the slider at its minimum as Disabled, with its own note and not the keeps note', async () => {
        Object.assign(slotBag(1), { aiModel: 'textgen_webui' })
        delete oobaOf(slotBag(1)).repetition_penalty
        await mountPreset(1)
        expect(sliderOf(REP)?.getAttribute('aria-valuenow')).toBe('1')
        expect(textOfSlider(REP)).toBe(languageEnglish.disabled)
        expect(leafNotSet(REP)).not.toBeNull()
        expect(notSet(REP)).toBeNull()
        expect(unsaved(REP)).toBeNull()
    })

    test('a stored null or string leaf shows its JSON in the foreign note on the active and the inactive preset', async () => {
        dbBag().aiModel = 'textgen_webui'
        oobaOf(dbBag()).top_a = null
        Object.assign(slotBag(1), { aiModel: 'textgen_webui' })
        oobaOf(slotBag(1)).top_a = '0.2'
        await mountPreset(0)
        expect(partIn('presetOobaTopA', 'studio-preset-ooba-foreign')?.textContent).toBe(languageEnglish.studioPresetOobaForeign('null'))
        expect(unsaved('presetOobaTopA')).toBeNull()
        await unmountAll()
        await mountPreset(1)
        expect(partIn('presetOobaTopA', 'studio-preset-ooba-foreign')?.textContent).toBe(languageEnglish.studioPresetOobaForeign('"0.2"'))
        expect(leafNotSet('presetOobaTopA')).toBeNull()
    })

    test('the three parameters the request never sends carry the not-used note', async () => {
        dbBag().aiModel = 'textgen_webui'
        await mountPreset(0)
        for (const path of ['presetOobaTopA', 'presetOobaSkipSpecialTokens', 'presetOobaUseName']) {
            expect(partIn(path, 'studio-preset-not-used'), path).not.toBeNull()
        }
        expect(partIn('presetOobaTopK', 'studio-preset-not-used')).toBeNull()
    })
})

describe('L-c1: the classic link no longer lists Ooba among the classic-only settings', () => {
    test('the list of what stays in the classic editor names no Ooba, and the Ooba Mode switch is named with the app-wide switches', () => {
        const text = languageEnglish.studioPresetProviderClassic
        const [classicOnly, appWide] = text.split('stay in the classic editor')
        expect(text).toBe('Provider settings (custom flags, separate parameters) stay in the classic editor. The app-wide fallback, middle-out and Ooba Mode switches and the key are in Settings.')
        expect(classicOnly).not.toContain('Ooba')
        expect(classicOnly).not.toContain('NovelAI')
        expect(classicOnly).not.toContain('NovelList')
        expect(appWide).toContain('Ooba Mode')
    })
})
