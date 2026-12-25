// @vitest-environment jsdom
/**
 * The provider section of the preset advanced form over the real history service on the memory doubles, the real
 * preset adapter, the real `changeToPreset`, the real picker (`ModelList`) and the real English `language`: which of the
 * five provider rows (chat template, Jinja template, proxy request model, API format, API type) show for the preset's
 * own model, sub model, instruct switch and template, what each control writes, and how a not-set or unknown stored
 * value reads. The matrix test compares the section with what the classic page rendered (`CLASSIC_GOLDEN`).
 * MOCKED: the page store, the horde model fetch, the model data store, the platform and plugin modules, and
 * `alertConfirm` (a spy whose answer each test sets).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0, selection: { selId: 0 }, quick: { open: true }, confirm: vi.fn<(text: string) => Promise<boolean>>() }))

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
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertConfirm: h.confirm }))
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
import { changeToPreset } from 'src/ts/storage/database.svelte'
import { resetAddedModelsForTests } from 'src/ts/model/modelData/addedModels.svelte'
import { resetModelDataForTests, seedLiteLLMForTests } from 'src/ts/model/modelData/modelDataService.svelte'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { PRESET_SEP_MODES_PATH, presetValueAllowed } from 'src/ts/studio/edit/presetFields'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { placeFocusAfterHistory } from 'src/ts/studio/historyFocus'
import { readOwnerFields } from 'src/ts/studio/ownerFields'
import { createMacroIndex } from 'src/ts/studio/longText/macroIndex'
import { setMacroIndexForTests } from 'src/ts/studio/longText/macroIndexService'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { PRESET_706A_PATHS, PRESET_706B_LIST_PATHS, PRESET_706B_PATHS, PRESET_706C_PATHS } from '../../ts/studio/history/tests/presetPaths.test-helpers'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import { CLASSIC_GOLDEN, MATRIX, classicShowsChatFormat, type MatrixRow } from '../Setting/Pages/providerMatrix.test-helpers'
import StudioPresetAdvancedForm from './StudioPresetAdvancedForm.svelte'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>

const DATASET_ID = 'gpt-zz-dataset'
const NOW = 1_800_000_000_000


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

// Preset 0 is active on an OpenAI model with a ChatML working template; presets 1 and 2 are inactive and hold none of
// the provider values unless a test gives them.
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
    dbBag().JinjaTemplate = 'working jinja'
    dbBag().customAPIFormat = 0
    dbBag().customProxyRequestModel = ''
}

function applyRow(row: MatrixRow): void {
    dbBag().aiModel = row.aiModel
    dbBag().subModel = row.subModel
    dbBag().reverseProxyOobaMode = row.reverseProxyOobaMode
    dbBag().useInstructPrompt = row.useInstructPrompt
    dbBag().instructChatTemplate = row.instructChatTemplate
}

const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
const field = (path: string) => part(`studio-preset-${path}`)
const owner = (index: number) => presetOwnerKey(ids[index])
const section = (name: string) => document.querySelector<HTMLElement>(`[data-part="studio-preset-section"][data-section="${name}"]`)
const sectionToggle = (name: string) => section(name)?.querySelector<HTMLButtonElement>('[data-part="studio-preset-section-toggle"]') ?? null
const rowOf = (path: string) => document.querySelector<HTMLElement>(`[data-section="provider"] [data-path="${path}"]`)
const noteOf = (path: string) => rowOf(path)?.querySelector('[data-part="studio-preset-not-set"]') ?? null
// A list row carries its path on the field wrapper and on the list component inside it: one path, once.
const providerPaths = (): string[] => [...new Set([...document.querySelectorAll<HTMLElement>('[data-section="provider"] [data-path]')].map((element) => element.dataset.path ?? ''))]

function typeIn(element: HTMLTextAreaElement | HTMLInputElement, value: string): void {
    element.value = value
    element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    flushSync()
}

function pick(select: HTMLSelectElement, value: string): void {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

beforeEach(() => {
    h.marks = 0
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetStudioScreenForTests()
    studioScreen.visitId = 'v1'
    studioScreen.open = true
    localStorage.clear()
    resetModelDataForTests()
    resetAddedModelsForTests()
    seedLiteLLMForTests({ v: 1, fetchedAt: NOW, rows: { [DATASET_ID]: { p: 'openai', m: 'chat', ctx: 1000 } } })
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

// The Ooba rows of stage c, in the order of the registry: the 12 parameters, the mode choice, then the arguments (the four
// instruct rows, the four chat rows, the chat-instruct row, then the 32 common ones).
const OOBA_PARAM_PATHS = PRESET_706C_PATHS.slice(0, 12)
const OOBA_MODE_PATH = PRESET_706C_PATHS[12]
const OOBA_INSTRUCT_PATHS = PRESET_706C_PATHS.slice(13, 17)
const OOBA_COMMON_PATHS = PRESET_706C_PATHS.slice(22)
// The matrix rows whose model carries the Ooba parameter block.
const OOBA_PARAM_ROWS = ['textgen_webui', 'mancer', 'local', 'hf']

describe('P-aC: the section follows the classic placement, row by row, and holds exactly its nine paths', () => {
    test('over the matrix the chat pair, the Jinja row and the proxy rows show where the classic page showed them', async () => {
        const shown: Record<string, string[]> = {}
        const expected: Record<string, string[]> = {}
        for (const row of MATRIX) {
            seed()
            applyRow(row)
            await mountPreset(0)
            shown[row.name] = providerPaths()
            const golden = CLASSIC_GOLDEN[row.name]
            const chat = classicShowsChatFormat(golden, row)
            expected[row.name] = [
                ...(chat ? ['presetInstructChatTemplate'] : []),
                ...(chat && row.instructChatTemplate === 'jinja' ? ['presetJinjaTemplate'] : []),
                ...(golden.proxyRows ? ['presetCustomProxyRequestModel', 'presetCustomApiFormat'] : []),
                ...(OOBA_PARAM_ROWS.includes(row.name) ? OOBA_PARAM_PATHS : []),
                ...(golden.ooba === true ? OOBA_COMMON_PATHS : []),
                ...(golden.ooba === false ? [OOBA_MODE_PATH, ...OOBA_INSTRUCT_PATHS, ...OOBA_COMMON_PATHS] : []),
                ...(golden.openrouter ? PRESET_706B_LIST_PATHS : []),
                'presetEnableCustomFlags',
                PRESET_SEP_MODES_PATH,
                'presetApiType',
            ]
            await unmountAll()
        }
        expect(shown).toEqual(expected)
    }, 60_000)

    test('a context that shows every row renders exactly the nine paths and the mode pair, in the order of the section', async () => {
        dbBag().aiModel = 'openrouter'
        dbBag().subModel = 'reverse_proxy'
        dbBag().useInstructPrompt = true
        dbBag().instructChatTemplate = 'jinja'
        await mountPreset(0)
        const stageA = [...PRESET_706A_PATHS]
        expect(providerPaths()).toEqual([...stageA.slice(0, -1), ...PRESET_706B_PATHS, 'presetEnableCustomFlags', PRESET_SEP_MODES_PATH, 'presetApiType'])
    })

    test('a context on openrouter/x shows the lists but not the request model row', async () => {
        dbBag().aiModel = 'openrouter/x'
        dbBag().subModel = 'reverse_proxy'
        dbBag().useInstructPrompt = true
        dbBag().instructChatTemplate = 'jinja'
        await mountPreset(0)
        expect(providerPaths()).toEqual([...PRESET_706A_PATHS.slice(0, -1), ...PRESET_706B_LIST_PATHS, 'presetEnableCustomFlags', PRESET_SEP_MODES_PATH, 'presetApiType'])
    })
})

describe('P-a1: the Jinja template follows the preset\'s own chat template', () => {
    test('an inactive kobold preset with a Jinja template shows the textarea, writes the slot and leaves the working value', async () => {
        Object.assign(slotBag(1), { aiModel: 'kobold', instructChatTemplate: 'jinja', JinjaTemplate: 'slot jinja' })
        await mountPreset(1)
        const area = field('presetJinjaTemplate') as HTMLTextAreaElement
        expect(area).not.toBeNull()
        expect(area.value).toBe('slot jinja')
        typeIn(area, 'edited jinja')
        await settle()
        expect(slotBag(1).JinjaTemplate).toBe('edited jinja')
        expect(dbBag().JinjaTemplate).toBe('working jinja')
        changeToPreset(1)
        expect(dbBag().JinjaTemplate).toBe('edited jinja')
    })

    test('the slot template decides, not the working one', async () => {
        Object.assign(slotBag(1), { aiModel: 'kobold', instructChatTemplate: 'chatml', JinjaTemplate: 'slot jinja' })
        dbBag().instructChatTemplate = 'jinja'
        await mountPreset(1)
        expect(rowOf('presetInstructChatTemplate')).not.toBeNull()
        expect(rowOf('presetJinjaTemplate')).toBeNull()
        await unmountAll()
        Object.assign(slotBag(1), { instructChatTemplate: 'jinja' })
        dbBag().instructChatTemplate = 'chatml'
        await mountPreset(1)
        expect(rowOf('presetJinjaTemplate')).not.toBeNull()
    })
})

describe('P-a2: the proxy rows follow the preset\'s own model', () => {
    test('an inactive preset on reverse proxy shows them while the active one on another model does not, and the reverse', async () => {
        slotBag(1).aiModel = 'reverse_proxy'
        await mountPreset(1)
        expect(rowOf('presetCustomProxyRequestModel')).not.toBeNull()
        expect(rowOf('presetCustomApiFormat')).not.toBeNull()
        await unmountAll()
        await mountPreset(0)
        expect(rowOf('presetCustomProxyRequestModel')).toBeNull()
        expect(rowOf('presetCustomApiFormat')).toBeNull()
        await unmountAll()
        dbBag().aiModel = 'reverse_proxy'
        slotBag(1).aiModel = 'gpt4o'
        await mountPreset(0)
        expect(rowOf('presetCustomProxyRequestModel')).not.toBeNull()
        await unmountAll()
        await mountPreset(1)
        expect(rowOf('presetCustomProxyRequestModel')).toBeNull()
    })

    test('the preset\'s own sub model counts, and a slot without a sub model reads the working one', async () => {
        slotBag(1).subModel = 'reverse_proxy'
        await mountPreset(1)
        expect(rowOf('presetCustomApiFormat')).not.toBeNull()
        await unmountAll()
        dbBag().subModel = 'reverse_proxy'
        await mountPreset(2)
        expect(slotBag(2).subModel).toBeUndefined()
        expect(rowOf('presetCustomApiFormat')).not.toBeNull()
        await unmountAll()
        dbBag().subModel = 'gpt4o'
        slotBag(2).subModel = 'gpt4o'
        await mountPreset(2)
        expect(rowOf('presetCustomApiFormat')).toBeNull()
    })

    test('the proxy request model is a text edit of the slot', async () => {
        slotBag(1).aiModel = 'reverse_proxy'
        await mountPreset(1)
        typeIn(field('presetCustomProxyRequestModel') as HTMLInputElement, 'proxy-model')
        await settle()
        expect(slotBag(1).customProxyRequestModel).toBe('proxy-model')
        expect(dbBag().customProxyRequestModel).toBe('')
    })
})

describe('P-a3: the chat template pair shows once, for the models the classic page shows it for', () => {
    test('Ooba shows it; reverse proxy does not, with the Ooba switch on or off', async () => {
        slotBag(1).aiModel = 'ooba'
        await mountPreset(1)
        expect(document.querySelectorAll('[data-path="presetInstructChatTemplate"]')).toHaveLength(1)
        await unmountAll()
        slotBag(1).aiModel = 'reverse_proxy'
        for (const mode of [false, true]) {
            dbBag().reverseProxyOobaMode = mode
            await mountPreset(1)
            expect(rowOf('presetInstructChatTemplate'), `switch ${mode}`).toBeNull()
            await unmountAll()
        }
    })

    test('OpenRouter shows it only while the preset\'s own instruct prompt is on', async () => {
        Object.assign(slotBag(1), { aiModel: 'openrouter/x', useInstructPrompt: true })
        dbBag().useInstructPrompt = false
        await mountPreset(1)
        expect(document.querySelectorAll('[data-path="presetInstructChatTemplate"]')).toHaveLength(1)
        await unmountAll()
        Object.assign(slotBag(1), { useInstructPrompt: false })
        dbBag().useInstructPrompt = true
        await mountPreset(1)
        expect(rowOf('presetInstructChatTemplate')).toBeNull()
    })

    test('a sub model of horde, kobold or Ooba does not show it', async () => {
        for (const sub of ['horde:::x', 'kobold', 'ooba']) {
            slotBag(1).subModel = sub
            await mountPreset(1)
            expect(rowOf('presetInstructChatTemplate'), sub).toBeNull()
            await unmountAll()
        }
    })
})

describe('P-a4: the API format is a number choice of the six classic formats', () => {
    const select = () => field('presetCustomApiFormat') as HTMLSelectElement
    const offered = () => [...select().options].filter((option) => !option.disabled).map((option) => option.value)

    test('a stored format is selected, a pick writes a number and undo restores the prior one, an absent one reads 0', async () => {
        Object.assign(slotBag(1), { aiModel: 'reverse_proxy', customAPIFormat: 18 })
        await mountPreset(1)
        expect(select()).not.toBeNull()
        expect(select().value).toBe('18')
        expect(offered()).toEqual(['0', '18', '2', '4', '5', '8'])
        pick(select(), '2')
        expect(slotBag(1).customAPIFormat).toBe(2)
        expect(typeof slotBag(1).customAPIFormat).toBe('number')
        expect(service.undo(owner(1))).toEqual({ ok: true })
        expect(slotBag(1).customAPIFormat).toBe(18)
        await unmountAll()
        delete slotBag(1).customAPIFormat
        await mountPreset(1)
        expect(select().value).toBe('0')
    })

    test('a value the list does not offer is refused, the form goes back and the writer rejects it', async () => {
        Object.assign(slotBag(1), { aiModel: 'reverse_proxy', customAPIFormat: 18 })
        await mountPreset(1)
        select().append(Object.assign(document.createElement('option'), { value: '1', textContent: 'Legacy' }))
        pick(select(), '1')
        expect(slotBag(1).customAPIFormat).toBe(18)
        expect(select().value).toBe('18')
        expect(presetValueAllowed('presetCustomApiFormat', 1)).toBe(false)
        expect(presetValueAllowed('presetCustomApiFormat', 18)).toBe(true)
    })

    test('a stored number the list does not offer shows as a disabled unknown option and survives an unrelated edit and a switch round trip', async () => {
        Object.assign(slotBag(1), { aiModel: 'reverse_proxy', customAPIFormat: 1 })
        await mountPreset(1)
        const unknown = [...select().options].find((option) => option.value === '1')
        expect(unknown?.disabled).toBe(true)
        expect(unknown?.textContent).toBe(languageEnglish.studioPresetUnknownValue('1'))
        expect(select().value).toBe('1')
        typeIn(field('presetCustomProxyRequestModel') as HTMLInputElement, 'other')
        await settle()
        expect(slotBag(1).customAPIFormat).toBe(1)
        changeToPreset(1)
        changeToPreset(0)
        expect(slotBag(1).customAPIFormat).toBe(1)
    })
})

describe('P-a5: the chat template of a preset that holds none', () => {
    const select = () => field('presetInstructChatTemplate') as HTMLSelectElement

    test('an inactive preset without a template shows a disabled blank option and the not-set note; picking one writes the slot', async () => {
        slotBag(1).aiModel = 'ooba'
        await mountPreset(1)
        expect(select()).not.toBeNull()
        const selected = select().selectedOptions[0]
        expect(selected.value).toBe('')
        expect(selected.disabled).toBe(true)
        expect(noteOf('presetInstructChatTemplate')?.textContent).toBe(languageEnglish.studioPresetNotSet)
        pick(select(), 'llama3')
        expect(slotBag(1).instructChatTemplate).toBe('llama3')
        expect(select().selectedOptions[0].disabled).toBe(false)
        expect(noteOf('presetInstructChatTemplate')).toBeNull()
    })

    test('the active preset never shows a blank option, and an unknown stored template is a disabled unknown option', async () => {
        dbBag().aiModel = 'ooba'
        await mountPreset(0)
        expect([...select().options].some((option) => option.disabled)).toBe(false)
        expect(select().value).toBe('chatml')
        await unmountAll()
        Object.assign(slotBag(1), { aiModel: 'ooba', instructChatTemplate: 'x' })
        await mountPreset(1)
        const unknown = [...select().options].find((option) => option.value === 'x')
        expect(unknown?.disabled).toBe(true)
        expect(unknown?.textContent).toBe(languageEnglish.studioPresetUnknownValue('x'))
    })
})

describe('P-a6: the API type row is always shown, says it is not used, and has no reader', () => {
    test('the row shows for any model with exactly one not-used note in the section, and a typed value writes the slot', async () => {
        await mountPreset(1)
        expect(rowOf('presetApiType')).not.toBeNull()
        expect(document.querySelectorAll('[data-section="provider"] [data-part="studio-preset-not-used"]')).toHaveLength(1)
        typeIn(field('presetApiType') as HTMLInputElement, 'custom-api')
        await settle()
        expect(slotBag(1).apiType).toBe('custom-api')
    })

    // The recorded result of `\bapiType\b` over non-test `src`. A new reader or request path fails here and must be
    // looked at: the row is only honest while nothing consumes the value.
    test('the value is read only by storage, copy and key-list code, never by a component or the request path', () => {
        const allowed = [
            // Names keys that never affect a rendered chat row; it never reads the value.
            'lib/ChatScreens/chatRowInertKeys.ts',
            'ts/drive/rtb/settingsFields.ts',
            'ts/drive/rtb/settingsPayload.ts',
            'ts/process/stPresetFormats.ts',
            'ts/process/templates/templates.ts',
            // Has a rule for every settings key and describes the values only in the bug-report file; no request uses it.
            'ts/settingsReport.ts',
            'ts/storage/database.svelte.ts',
            // Names every preset key in its classification table; it never reads the value.
            'ts/storage/presetKeep/fieldClass.ts',
            'ts/storage/store2/fastForward/records.ts',
            'ts/studio/edit/presetFields.ts',
        ]
        const root = join(process.cwd(), 'src')
        const found: string[] = []
        const walk = (directory: string): void => {
            for (const name of readdirSync(directory)) {
                const path = join(directory, name)
                if (statSync(path).isDirectory()) {
                    walk(path)
                } else if (/\.(ts|svelte)$/.test(name) && !/\.test\.|\.test-helpers\./.test(name) && !/[\\/]tests[\\/]/.test(path)) {
                    if (/\bapiType\b/.test(readFileSync(path, 'utf8'))) found.push(relative(root, path).replaceAll('\\', '/'))
                }
            }
        }
        walk(root)
        expect(found.filter((path) => !allowed.includes(path))).toEqual([])
        expect(found.filter((path) => path.endsWith('.svelte'))).toEqual([])
        expect(found.filter((path) => path.startsWith('ts/process/request'))).toEqual([])
    })
})

describe('P-a7: the provider section sits between fallback and other and opens for a history focus', () => {
    test('the section order and the per-preset collapse', async () => {
        await mountPreset(1)
        expect([...document.querySelectorAll<HTMLElement>('[data-part="studio-preset-section"]')].map((element) => element.dataset.section)).toEqual(['nameIcon', 'model', 'parameters', 'prompt', 'promptOptions', 'fallback', 'provider', 'other'])
        sectionToggle('provider')!.click()
        flushSync()
        expect(sectionToggle('provider')!.getAttribute('aria-expanded')).toBe('false')
        expect(rowOf('presetApiType')).toBeNull()
        await unmountAll()
        await mountPreset(1)
        expect(sectionToggle('provider')!.getAttribute('aria-expanded')).toBe('false')
        await unmountAll()
        await mountPreset(2)
        expect(sectionToggle('provider')!.getAttribute('aria-expanded')).toBe('true')
    })

    test('an undo of an API format edit opens the collapsed section and focuses the select', async () => {
        slotBag(1).aiModel = 'reverse_proxy'
        await mountPreset(1)
        const key = owner(1)
        expect(service.editValue(key, 'presetCustomApiFormat', 18)).toEqual({ ok: true })
        await settle()
        sectionToggle('provider')!.click()
        flushSync()
        expect(field('presetCustomApiFormat')).toBeNull()
        const before = readOwnerFields(key)
        expect(service.undo(key)).toEqual({ ok: true })
        await placeFocusAfterHistory(before, readOwnerFields(key), () => document.body, () => null)
        expect(sectionToggle('provider')!.getAttribute('aria-expanded')).toBe('true')
        expect(document.activeElement).toBe(field('presetCustomApiFormat'))
    })

    // Every provider path must be listed in the provider entry of the form's section table: a path missing there leaves
    // its section collapsed after a history focus. Each case collapses the section, undoes an edit and expects the
    // section open and the row's control focused.
    const REVEAL_CASES: readonly { readonly path: 'presetInstructChatTemplate' | 'presetJinjaTemplate' | 'presetCustomProxyRequestModel' | 'presetCustomApiFormat' | 'presetApiType'; readonly model: string; readonly template: string; readonly value: string | number }[] = [
        { path: 'presetInstructChatTemplate', model: 'ooba', template: 'chatml', value: 'llama3' },
        { path: 'presetJinjaTemplate', model: 'ooba', template: 'jinja', value: 'edited-jinja' },
        { path: 'presetCustomProxyRequestModel', model: 'reverse_proxy', template: 'chatml', value: 'edited-model' },
        { path: 'presetCustomApiFormat', model: 'reverse_proxy', template: 'chatml', value: 18 },
        { path: 'presetApiType', model: 'gpt4o', template: 'chatml', value: 'edited-type' },
    ]
    test.each(REVEAL_CASES)('an undo on $path opens the collapsed provider section and focuses the row', async ({ path, model, template, value }) => {
        slotBag(1).aiModel = model
        Object.assign(slotBag(1), { instructChatTemplate: template, JinjaTemplate: 'slot jinja', apiType: 'slot-type' })
        await mountPreset(1)
        const key = owner(1)
        expect(typeof value === 'number' ? service.editValue(key, path, value) : service.editText(key, path, value, 'single')).toEqual({ ok: true })
        await settle()
        expect(field(path)).not.toBeNull()
        sectionToggle('provider')!.click()
        flushSync()
        expect(field(path)).toBeNull()
        const before = readOwnerFields(key)
        expect(service.undo(key)).toEqual({ ok: true })
        await placeFocusAfterHistory(before, readOwnerFields(key), () => document.body, () => null)
        expect(sectionToggle('provider')!.getAttribute('aria-expanded')).toBe('true')
        expect(document.activeElement).toBe(field(path))
    })
})
