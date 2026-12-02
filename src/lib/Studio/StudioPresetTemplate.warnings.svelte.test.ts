// @vitest-environment jsdom
/**
 * The warnings box and the two token totals of the prompt template section, over the real history service on the memory
 * doubles, the real preset adapter, the real English `language` and the real counter route (T-c1 chip, T-c3 mapping, T-c4).
 * MOCKED: the page store, the platform and plugin modules, the model data store, the OpenRouter fetches, the tokenizer
 * (one token per character, through the real route resolver and model list) and the network, which is a spy that fails the call.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    marks: 0,
    selection: { selId: 0 },
    quick: { open: true },
    remoteCalls: 0,
    fetchCalls: 0,
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => h.marks,
    getFileSrc: async (path: string, use: string) => `blob:${use}:${path}`,
    readImage: () => Promise.resolve(undefined),
    saveAsset: vi.fn(),
    downloadFile: vi.fn(),
    fetchNative: vi.fn(async () => { h.remoteCalls++; throw new Error('fetchNative must not be reached') }),
    globalFetch: vi.fn(async () => { h.remoteCalls++; throw new Error('globalFetch must not be reached') }),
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

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import { getModelInfo } from 'src/ts/model/modellist'
import { resetAddedModelsForTests } from 'src/ts/model/modelData/addedModels.svelte'
import { resetModelDataForTests } from 'src/ts/model/modelData/modelDataService.svelte'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { resolveTokenRoute } from 'src/ts/studio/longText/tokenCountApp'
import { setPresetTotalsDepsForTests, type TotalsDeps } from 'src/ts/studio/presetTemplateTokens'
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
let clock: FakeClock
let ids: string[]
let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

function makeService(): void {
    clock = createFakeClock()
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

const ACTIVE_MODEL = 'gpt4o'
const OTHER_MODEL = 'claude-3-5-sonnet-latest'

function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a=A'), presetNamed('B', 'b=B')], 0, 'a=A')
    Object.assign(dbBag(), {
        showUnrecommended: false,
        aiModel: ACTIVE_MODEL,
        subModel: ACTIVE_MODEL,
        dynamicModelRegistry: true,
        customModels: [],
        customTokenizer: 'tik',
        currentPluginProvider: '',
        googleClaudeTokenizing: false,
        useTokenizerCaching: false,
    })
    Object.assign(slotBag(0), { aiModel: ACTIVE_MODEL, subModel: ACTIVE_MODEL })
    Object.assign(slotBag(1), { aiModel: OTHER_MODEL, subModel: OTHER_MODEL })
}

const part = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
const parts = (name: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)]
const warningCodes = (): string[] => parts('studio-preset-template-warning').map((entry) => entry.dataset.code ?? '')
const warningTexts = (): string[] => parts('studio-preset-template-warning').map((entry) => entry.textContent ?? '')
const picker = () => part('studio-preset-template-add') as HTMLSelectElement | null

async function pick(type: string): Promise<void> {
    const select = picker()!
    select.value = type
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
}

const plain = (text: string, type2 = 'normal') => ({ type: 'plain', type2, text, role: 'system' })
const complete = [plain('main', 'main'), { ...plain('note', 'globalNote'), type: 'jailbreak' }, { type: 'description' }, { type: 'lorebook' }, { type: 'chat', rangeStart: 0, rangeEnd: 'end' }]

// The active model's route and name are the real ones; only the encoder is one token per character.
const baseDeps: TotalsDeps = {
    encode: async (text) => Array.from({ length: text.length }, () => 1),
    modelName: () => getModelInfo(String(dbBag().aiModel)).name,
    route: () => resolveTokenRoute({
        aiModel: String(dbBag().aiModel),
        customTokenizer: String(dbBag().customTokenizer),
        pluginTokenizer: undefined,
        hasPluginTokenizerFunc: false,
        modelTokenizer: getModelInfo(String(dbBag().aiModel)).tokenizer,
        googleClaudeTokenizing: dbBag().googleClaudeTokenizing === true,
    }),
    parse: (text) => text,
}

beforeAll(() => {
    setPresetTotalsDepsForTests(baseDeps)
    vi.stubGlobal('fetch', () => {
        h.fetchCalls++
        return Promise.reject(new Error('fetch must not be reached'))
    })
})
afterAll(() => {
    setPresetTotalsDepsForTests(null)
    vi.unstubAllGlobals()
})

beforeEach(() => {
    h.marks = 0
    h.remoteCalls = 0
    h.fetchCalls = 0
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
    setPresetTotalsDepsForTests(baseDeps)
    await unmountAll()
    resetStudioHistoryAccessorForTests()
    resetStudioScreenForTests()
    resetModelDataForTests()
    resetAddedModelsForTests()
})

describe('T-c3 / T-c4: the warnings box', () => {
    test('an empty template shows the five missing warnings under the Warning title in a polite status region', async () => {
        dbBag().promptTemplate = []
        await mountPreset(0)
        const region = part('studio-preset-template-warnings')!
        expect(region.getAttribute('role')).toBe('status')
        expect(region.getAttribute('aria-live')).toBe('polite')
        expect(part('studio-preset-template-warnings-box')!.textContent).toContain(language.settingsPage.warning)
        expect(warningCodes()).toEqual(['noMain', 'noGlobalNote', 'noDescription', 'noLorebook', 'noChatEnd'])
    })

    test('each code maps to its own key text', async () => {
        const unconnected = [...complete, { type: 'chat', rangeStart: 5, rangeEnd: 10 }]
        dbBag().promptTemplate = [plain('a', 'main'), plain('b', 'main'), { ...plain('c', 'globalNote') }, { ...plain('d', 'globalNote') }, ...unconnected.slice(2)]
        await mountPreset(0)
        expect(warningCodes()).toEqual(['multipleMain', 'multipleGlobalNote', 'unconnected'])
        expect(warningTexts()).toEqual([
            language.studioPresetTemplateWarnMultipleMain,
            language.studioPresetTemplateWarnMultipleGlobalNote,
            language.studioPresetTemplateWarnUnconnected('5, 10'),
        ])
        expect(warningTexts()[2]).toBe('Chat ranges not connected: [5, 10]')
    })

    test('the five missing codes carry their own texts', async () => {
        dbBag().promptTemplate = []
        await mountPreset(0)
        expect(warningTexts()).toEqual([
            language.studioPresetTemplateWarnNoMain,
            language.studioPresetTemplateWarnNoGlobalNote,
            language.studioPresetTemplateWarnNoDescription,
            language.studioPresetTemplateWarnNoLorebook,
            language.studioPresetTemplateWarnNoChatEnd,
        ])
    })

    test('a well-formed template shows no box', async () => {
        dbBag().promptTemplate = complete
        await mountPreset(0)
        expect(part('studio-preset-template-warnings-box')).toBeNull()
        expect(part('studio-preset-template-warnings')).not.toBeNull()
    })

    test('an inactive preset shows the warnings of its own list', async () => {
        dbBag().promptTemplate = complete
        slotBag(1).promptTemplate = [plain('only', 'main')]
        await mountPreset(1)
        expect(warningCodes()).toEqual(['noGlobalNote', 'noDescription', 'noLorebook', 'noChatEnd'])
    })

    test('warnings recompute on an edit and never block one', async () => {
        dbBag().promptTemplate = [...complete.filter((item) => item.type !== 'lorebook')]
        await mountPreset(0)
        expect(warningCodes()).toEqual(['noLorebook'])
        await pick('lorebook')
        expect(dbBag().promptTemplate).toHaveLength(complete.length)
        expect(warningCodes()).toEqual([])
        // With warnings showing again, a write still lands.
        await pick('plain')
        await pick('plain')
        dbBag().promptTemplate = [plain('a')]
        await settle()
        expect(warningCodes()).toContain('noMain')
        await pick('jailbreak')
        expect(dbBag().promptTemplate).toHaveLength(2)
    })
})

describe('T-c1: the token totals and their chip', { timeout: 120000 }, () => {
    const waitTotals = () => vi.waitFor(() => expect(part('studio-preset-template-tokens-fixed')).not.toBeNull(), { timeout: 30000, interval: 20 })

    test('count the preset own template with the ACTIVE model, named in the chip, inactive preset included', async () => {
        dbBag().promptTemplate = [plain('hello')]
        slotBag(1).promptTemplate = [plain('hello world')]
        await mountPreset(1)
        await waitTotals()
        const activeName = getModelInfo(ACTIVE_MODEL).name
        const otherName = getModelInfo(OTHER_MODEL).name
        expect(part('studio-preset-template-tokens-fixed')!.textContent).toBe(`11 ${language.fixedTokens}`)
        expect(part('studio-preset-template-tokens-exact')!.textContent).toBe(`11 ${language.exactTokens}`)
        expect(part('studio-preset-template-tokens-model')!.textContent).toBe(language.studioPresetTemplateTokensModel(activeName))
        expect(otherName).not.toBe(activeName)
        expect(part('studio-preset-template-tokens-model')!.textContent).not.toContain(otherName)
    })

    test('recount after an edit of the list', async () => {
        dbBag().promptTemplate = [plain('hello')]
        await mountPreset(0)
        await waitTotals()
        expect(part('studio-preset-template-tokens-fixed')!.textContent).toBe(`5 ${language.fixedTokens}`)
        dbBag().promptTemplate = [plain('hello'), plain('abc')]
        await settle()
        await vi.waitFor(() => expect(part('studio-preset-template-tokens-fixed')!.textContent).toBe(`8 ${language.fixedTokens}`), { timeout: 30000, interval: 20 })
    })

    test('a change of the active model recounts and the chip names the new model', async () => {
        dbBag().promptTemplate = [plain('hello')]
        await mountPreset(0)
        await waitTotals()
        const activeName = getModelInfo(ACTIVE_MODEL).name
        const otherName = getModelInfo(OTHER_MODEL).name
        expect(part('studio-preset-template-tokens-model')!.textContent).toContain(activeName)
        dbBag().aiModel = OTHER_MODEL
        await settle()
        await vi.waitFor(() => expect(part('studio-preset-template-tokens-model')!.textContent).toContain(otherName), { timeout: 5000, interval: 20 })
        expect(part('studio-preset-template-tokens-model')!.textContent).not.toContain(activeName)
    })

    // An encoder whose calls stay open until released, and the texts it was asked for, in order.
    function deferredEncoder() {
        const pending: { text: string; resolve: () => void }[] = []
        const asked: string[] = []
        const deps: TotalsDeps = {
            ...baseDeps,
            encode: (text) => new Promise((resolve) => {
                asked.push(text)
                pending.push({ text, resolve: () => resolve(Array.from({ length: text.length }, () => 1)) })
            }),
        }
        // Releases every call for `text`, including the later calls of the same request, until none is left open.
        async function release(text: string): Promise<void> {
            for (let round = 0; round < 6; round++) {
                const open = pending.filter((entry) => entry.text === text)
                if (open.length === 0) {
                    await drainMicrotasks()
                    if (!pending.some((entry) => entry.text === text)) {
                        return
                    }
                    continue
                }
                for (const entry of open) {
                    pending.splice(pending.indexOf(entry), 1)
                    entry.resolve()
                }
                await drainMicrotasks()
            }
        }
        return { deps, asked, release, waitAsked: (text: string) => vi.waitFor(() => expect(asked).toContain(text), { timeout: 5000, interval: 20 }) }
    }

    test('the result of an older request that resolves last never replaces the newer one', async () => {
        dbBag().promptTemplate = [plain('hello')]
        await mountPreset(0)
        await waitTotals()
        const encoder = deferredEncoder()
        setPresetTotalsDepsForTests(encoder.deps)
        dbBag().promptTemplate = [plain('xx')]
        await settle()
        await encoder.waitAsked('xx')
        dbBag().promptTemplate = [plain('yyyy')]
        await settle()
        await encoder.waitAsked('yyyy')
        await encoder.release('yyyy')
        await vi.waitFor(() => expect(part('studio-preset-template-tokens-fixed')!.textContent).toBe(`4 ${language.fixedTokens}`), { timeout: 5000, interval: 20 })
        await encoder.release('xx')
        await settle()
        expect(part('studio-preset-template-tokens-fixed')!.textContent).toBe(`4 ${language.fixedTokens}`)
        expect(part('studio-preset-template-tokens-exact')!.textContent).toBe(`4 ${language.exactTokens}`)
    })

    test('a request in flight when the list changes is dropped even before a newer request starts', async () => {
        dbBag().promptTemplate = [plain('hello')]
        await mountPreset(0)
        await waitTotals()
        const encoder = deferredEncoder()
        setPresetTotalsDepsForTests(encoder.deps)
        dbBag().promptTemplate = [plain('xx')]
        await settle()
        await encoder.waitAsked('xx')
        dbBag().promptTemplate = [plain('yyyy')]
        await settle()
        await encoder.release('xx')
        await settle()
        expect(part('studio-preset-template-tokens-fixed')!.textContent).toBe(`5 ${language.fixedTokens}`)
    })

    test('a destroyed section starts no recount and applies nothing', async () => {
        dbBag().promptTemplate = [plain('hello')]
        await mountPreset(0)
        await waitTotals()
        const encoder = deferredEncoder()
        setPresetTotalsDepsForTests(encoder.deps)
        dbBag().promptTemplate = [plain('xx')]
        await settle()
        await unmountAll()
        await new Promise((resolve) => setTimeout(resolve, 900))
        expect(encoder.asked).toEqual([])
    })

    test('an online-only model makes no request and the chip says the totals are estimates', async () => {
        Object.assign(dbBag(), { aiModel: 'gemini-flash-latest', googleClaudeTokenizing: true })
        dbBag().promptTemplate = [plain('hello')]
        await mountPreset(0)
        await waitTotals()
        const name = getModelInfo('gemini-flash-latest').name
        expect(part('studio-preset-template-tokens-model')!.textContent).toBe(language.ltTokEstOnline(name))
        expect(part('studio-preset-template-tokens-fixed')!.textContent).toMatch(/^≈ /)
        expect(h.remoteCalls).toBe(0)
        expect(h.fetchCalls).toBe(0)
    })

    test('the token chip of the long-text fields stays off inside the template', async () => {
        dbBag().promptTemplate = [plain('hello')]
        await mountPreset(0)
        const open = part('studio-preset-template-item')!.querySelector<HTMLElement>('button[aria-expanded]')
        open?.click()
        await settle()
        expect(part('studio-preset-template-text')).not.toBeNull()
        expect(document.querySelector('[data-part="studio-preset-template-text"] [data-part="lt-tokens"]')).toBeNull()
    })
})
