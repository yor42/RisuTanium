// @vitest-environment jsdom
/**
 * Stage b of the prompt template (per-type fields, type change, held fields) over the real history service on the memory doubles, the real preset
 * adapter and the real English `language`: the enabling switch is shown only while the preset holds no list, the list adds,
 * removes and moves items by buttons as one step each, a name typed into a card lands on its item, and a stored list the
 * codec refuses keeps the note and the classic button with no switch (T-a12, form part).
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
import { resetAddedModelsForTests } from 'src/ts/model/modelData/addedModels.svelte'
import { resetModelDataForTests } from 'src/ts/model/modelData/modelDataService.svelte'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { flushStudioFields } from 'src/ts/studio/fieldFlush'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { setMacroIndexForTests } from 'src/ts/studio/longText/macroIndexService'
import { createMacroIndex } from 'src/ts/studio/longText/macroIndex'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { COALESCE_MS } from '../../ts/studio/history/historyModel'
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
    // Cards start collapsed; the field tests read their fields, so every card is opened once.
    const expandAll = host.querySelector<HTMLButtonElement>('[data-part="studio-preset-template-expand-all"]')
    if (expandAll && !expandAll.disabled) {
        expandAll.click()
        await settle()
        await untilStaged(host)
    }
}

// Expand all mounts one body in its own task and stages the rest, then colours them, over real animation frames; wait
// (bounded) until every body is mounted and every text field has its colour overlay.
async function untilStaged(host: HTMLElement): Promise<void> {
    const staged = (): boolean => {
        const bodies = [...host.querySelectorAll<HTMLElement>('[data-part="studio-preset-template-item-body"]')]
        const areas = [...host.querySelectorAll<HTMLElement>('[data-part="studio-preset-template-list"] textarea')]
        return bodies.every((body) => !body.hidden) && areas.every((area) => area.parentElement?.querySelector('[data-part="studio-lt-overlay"]') != null)
    }
    for (let waited = 0; waited < 5000 && !staged(); waited += 20) {
        await new Promise<void>((resolve) => setTimeout(resolve, 20))
        flushSync()
    }
}

async function unmountAll(): Promise<void> {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
}

function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a=A'), presetNamed('B', 'b=B')], 0, 'a=A')
    dbBag().showUnrecommended = false
    dbBag().aiModel = 'gpt4o'
    dbBag().subModel = 'gpt4o'
    dbBag().dynamicModelRegistry = true
    dbBag().customModels = []
    for (const index of [0, 1]) {
        Object.assign(slotBag(index), { aiModel: 'gpt4o', subModel: 'gpt4o' })
    }
}

const owner = (index: number) => presetOwnerKey(ids[index])
const part = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
const parts = (name: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)]
const switchInput = () => document.querySelector<HTMLInputElement>('[data-part="studio-preset-template-switch"]')
const items = (): HTMLElement[] => parts('studio-preset-template-item')
const itemTypes = (): string[] => items().map((item) => item.dataset.type ?? '')
const picker = () => part('studio-preset-template-add') as HTMLSelectElement | null

async function click(element: HTMLElement | null | undefined): Promise<void> {
    if (!element) {
        throw new Error('missing element')
    }
    element.click()
    await settle()
}

async function pick(type: string): Promise<void> {
    const select = picker()!
    select.value = type
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
}

const plain = (text: string, role = 'system') => ({ type: 'plain', type2: 'normal', text, role })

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


type Entry = Record<string, unknown>
const live = (): Entry[] => dbBag().promptTemplate as Entry[]
const stored = (): Entry[] => JSON.parse(JSON.stringify(live())) as Entry[]
// A control's part names the element that holds it when it is not the control itself (a select, a number or a switch).
const fieldOf = <T extends HTMLElement>(name: string, at = 0): T => {
    const element = parts(name)[at]
    return (element.tagName === 'DIV' ? element.querySelector('select, input') : element) as T
}

async function fire(element: HTMLElement, event: Event): Promise<void> {
    element.dispatchEvent(event)
    await settle()
}
async function choose(select: HTMLSelectElement, value: string): Promise<void> {
    select.value = value
    await fire(select, new Event('change', { bubbles: true }))
}
async function setNumber(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value
    await fire(input, new Event('change', { bubbles: true }))
}
async function toggle(input: HTMLInputElement): Promise<void> {
    input.click()
    await settle()
}
const steps = (index = 0): number => service.view(owner(index)).done.length

describe('T-b1: chat item fields', () => {
    test('the advanced switch writes 0/end on and -1000/end off, and until chat end toggles end and 0', async () => {
        dbBag().promptTemplate = [{ type: 'chat', rangeStart: -1000, rangeEnd: 'end' }]
        await mountPreset(0)
        expect(parts('studio-preset-template-range-start')).toHaveLength(0)
        await toggle(fieldOf('studio-preset-template-advanced'))
        expect(stored()).toEqual([{ type: 'chat', rangeStart: 0, rangeEnd: 'end' }])
        const end = fieldOf<HTMLInputElement>('studio-preset-template-range-end')
        expect(end.disabled).toBe(true)
        expect(end.value).toBe('0')
        await toggle(fieldOf('studio-preset-template-until-end'))
        expect(stored()[0].rangeEnd).toBe(0)
        await setNumber(fieldOf('studio-preset-template-range-end'), '12')
        await setNumber(fieldOf('studio-preset-template-range-start'), '3')
        expect(stored()).toEqual([{ type: 'chat', rangeStart: 3, rangeEnd: 12 }])
        await toggle(fieldOf('studio-preset-template-until-end'))
        expect(stored()[0].rangeEnd).toBe('end')
        await toggle(fieldOf('studio-preset-template-advanced'))
        expect(stored()).toEqual([{ type: 'chat', rangeStart: -1000, rangeEnd: 'end' }])
        // Every control write is a step of its own.
        expect(steps()).toBe(6)
    })

    test('a fractional or empty number writes nothing and the input shows the stored value again', async () => {
        dbBag().promptTemplate = [{ type: 'chat', rangeStart: 2, rangeEnd: 5 }]
        await mountPreset(0)
        for (const bad of ['1.5', '']) {
            const input = fieldOf<HTMLInputElement>('studio-preset-template-range-start')
            await setNumber(input, bad)
            expect(stored()[0].rangeStart).toBe(2)
            expect(input.value).toBe('2')
        }
        expect(steps()).toBe(0)
    })

    test('chatAsOriginalOnSystem follows the preset own sendChatAsSystem, active or not', async () => {
        const chat = { type: 'chat', rangeStart: 0, rangeEnd: 'end' }
        dbBag().promptTemplate = [chat]
        slotBag(1).promptTemplate = [chat]
        const settings = (on: boolean) => ({ assistantPrefill: '', postEndInnerFormat: '', sendChatAsSystem: on, sendName: false, utilOverride: false })
        // The working settings say on; the inactive preset's own say off (and the reverse for the active preset below).
        dbBag().promptSettings = settings(true)
        slotBag(1).promptSettings = settings(false)
        await mountPreset(1)
        expect(parts('studio-preset-template-chat-as-original-on-system')).toHaveLength(0)
        await unmountAll()
        slotBag(1).promptSettings = settings(true)
        dbBag().promptSettings = settings(false)
        await mountPreset(1)
        expect(parts('studio-preset-template-chat-as-original-on-system')).toHaveLength(1)
        await toggle(fieldOf('studio-preset-template-chat-as-original-on-system'))
        expect((slotBag(1).promptTemplate as Entry[])[0].chatAsOriginalOnSystem).toBe(true)
        expect(dbBag().promptTemplate).toEqual([chat])
    })
})

describe('T-b2: cache, author note, inner format, role2 and plain fields', () => {
    test('cache depth and role write offered values only', async () => {
        dbBag().promptTemplate = [{ type: 'cache', name: 'c', depth: 1, role: 'all' }]
        await mountPreset(0)
        await setNumber(fieldOf('studio-preset-template-depth'), '4')
        await choose(fieldOf('studio-preset-template-role'), 'assistant')
        expect(stored()).toEqual([{ type: 'cache', name: 'c', depth: 4, role: 'assistant' }])
        await setNumber(fieldOf('studio-preset-template-depth'), 'abc')
        expect(stored()[0].depth).toBe(4)
        expect(steps()).toBe(2)
    })

    test('plain type2 and role selects write; an unknown stored role shows as unknown and survives an edit of another field', async () => {
        dbBag().promptTemplate = [{ type: 'plain', type2: 'weird', text: 't', role: 'narrator' }]
        await mountPreset(0)
        const roleSelect = fieldOf<HTMLSelectElement>('studio-preset-template-role')
        expect([...roleSelect.options].map((option) => option.textContent)).toContain('narrator (unknown)')
        expect(roleSelect.value).toBe('narrator')
        await choose(fieldOf('studio-preset-template-type2'), 'main')
        expect(stored()).toEqual([{ type: 'plain', type2: 'main', text: 't', role: 'narrator' }])
        await choose(fieldOf('studio-preset-template-role'), 'user')
        expect(stored()[0].role).toBe('user')
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(stored()[0].role).toBe('narrator')
    })

    test('role2 is shown as system when absent, and only persona, description, memory and authornote offer it', async () => {
        dbBag().promptTemplate = [{ type: 'persona' }, { type: 'lorebook' }, { type: 'postEverything' }, { type: 'authornote', role2: null }, { type: 'plain', type2: 'normal', text: '', role: 'system' }]
        await mountPreset(0)
        expect(parts('studio-preset-template-role2').map((_, at) => fieldOf<HTMLSelectElement>('studio-preset-template-role2', at).value)).toEqual(['system', 'system'])
        await choose(fieldOf('studio-preset-template-role2', 0), 'bot')
        expect(stored()[0]).toEqual({ type: 'persona', role2: 'bot' })
        expect(stored()[3]).toEqual({ type: 'authornote', role2: null })
    })

    test('the custom inner format switch writes {{slot}} on and null off; a stored empty string reads on', async () => {
        dbBag().promptTemplate = [{ type: 'memory' }, { type: 'persona', innerFormat: '' }]
        await mountPreset(0)
        expect(parts('studio-preset-template-inner-format')).toHaveLength(1)
        await toggle(fieldOf('studio-preset-template-inner-switch', 0))
        expect(stored()[0]).toEqual({ type: 'memory', innerFormat: '{{slot}}' })
        expect(parts('studio-preset-template-inner-format')).toHaveLength(2)
        await toggle(fieldOf('studio-preset-template-inner-switch', 0))
        expect(stored()[0]).toEqual({ type: 'memory', innerFormat: null })
        expect(parts('studio-preset-template-inner-format')).toHaveLength(1)
    })

    test('inner format text is written by its long-text field', async () => {
        dbBag().promptTemplate = [{ type: 'description', innerFormat: 'a {{slot}}' }]
        await mountPreset(0)
        const area = fieldOf<HTMLTextAreaElement>('studio-preset-template-inner-format')
        area.value = 'b {{slot}}'
        await fire(area, new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'b' }))
        expect(stored()).toEqual([{ type: 'description', innerFormat: 'b {{slot}}' }])
    })

    test('{{slot}} in the inner format shows no problem, while the same text in a plain item still warns', async () => {
        dbBag().promptTemplate = [{ type: 'persona', innerFormat: '{{slot}}' }, { type: 'plain', type2: 'normal', text: '{{slot}}', role: 'system' }]
        setMacroIndexForTests(createMacroIndex(['char', 'slot'].map((name) => ({ name, aliases: [], summary: name, usage: null, docOnly: false, internalOnly: false, blockSyntax: false, deprecated: null }))))
        await mountPreset(0)
        for (let step = 0; step < 8; step += 1) {
            await new Promise((resolve) => setTimeout(resolve, 100))
            await settle()
        }
        const countIn = (name: string) => parts(name)[0]?.closest('[data-part="studio-preset-template-item"]')?.querySelector('[data-part="studio-lt-problem-count"]')
        expect(countIn('studio-preset-template-inner-format')).toBeNull()
        const plainItem = items()[1]
        expect(plainItem.querySelector('[data-part="studio-lt-problem-count"]')).not.toBeNull()
    })

    test('an author note defaultText is a single line written through the name-style gate', async () => {
        dbBag().promptTemplate = [{ type: 'authornote', role2: 'system' }]
        await mountPreset(0)
        expect(parts('studio-preset-template-default-text')[0]).toBeInstanceOf(HTMLInputElement)
        expect(parts('studio-preset-template-default-text')[0].tagName).toBe('INPUT')
        const input = fieldOf<HTMLInputElement>('studio-preset-template-default-text')
        for (const value of ['d', 'de']) {
            input.value = value
            await fire(input, new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }))
        }
        expect(stored()).toEqual([{ type: 'authornote', role2: 'system', defaultText: 'de' }])
        expect(steps()).toBe(1)
    })

    test('wrong-typed stored values show the foreign note and the first edit replaces them; undo restores them', async () => {
        dbBag().promptTemplate = [{ type: 'cache', name: 'c', depth: 'deep', role: 'all' }]
        await mountPreset(0)
        expect(document.body.textContent).toContain('"deep"')
        await setNumber(fieldOf('studio-preset-template-depth'), '2')
        expect(stored()[0].depth).toBe(2)
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(stored()[0].depth).toBe('deep')
    })

    // Held fields (M-b4, M-b5): flushed mid-composition, then met by an outside reorder that puts another item (differing in
    // another key) at the position.
    test('a defaultText composition flushed mid-way and met by an outside reorder is refused at compositionend', async () => {
        dbBag().promptTemplate = [{ type: 'authornote', role2: 'system' }, { type: 'authornote', role2: 'user' }]
        await mountPreset(0)
        const input = fieldOf<HTMLInputElement>('studio-preset-template-default-text')
        await fire(input, new Event('compositionstart', { bubbles: true }))
        input.value = 'D1'
        await fire(input, new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText', data: 'D1' }))
        flushStudioFields('leave')
        await settle()
        expect(stored()[0]).toEqual({ type: 'authornote', role2: 'system', defaultText: 'D1' })
        const [moved] = live().splice(0, 1)
        live().push(moved)
        await settle()
        const again = fieldOf<HTMLInputElement>('studio-preset-template-default-text', 0)
        again.value = 'D2'
        await fire(again, new Event('compositionend', { bubbles: true }))
        expect(stored()).toEqual([{ type: 'authornote', role2: 'user' }, { type: 'authornote', role2: 'system', defaultText: 'D1' }])
    })

    test('an inner format composition flushed mid-way and met by an outside reorder is refused at the next composing input', async () => {
        dbBag().promptTemplate = [{ type: 'persona', role2: 'system', innerFormat: 'x' }, { type: 'persona', role2: 'user', innerFormat: 'x' }]
        await mountPreset(0)
        const area = fieldOf<HTMLTextAreaElement>('studio-preset-template-inner-format')
        await fire(area, new Event('compositionstart', { bubbles: true }))
        area.value = 'I1'
        await fire(area, new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText', data: 'I1' }))
        flushStudioFields('leave')
        await settle()
        expect(stored()[0]).toEqual({ type: 'persona', role2: 'system', innerFormat: 'I1' })
        const [moved] = live().splice(0, 1)
        live().push(moved)
        await settle()
        const again = fieldOf<HTMLTextAreaElement>('studio-preset-template-inner-format', 0)
        again.value = 'I2'
        await fire(again, new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText', data: 'I2' }))
        again.value = 'I2'
        await fire(again, new Event('compositionend', { bubbles: true }))
        expect(stored()).toEqual([{ type: 'persona', role2: 'user', innerFormat: 'x' }, { type: 'persona', role2: 'system', innerFormat: 'I1' }])
    })
})

describe('T-b3: type change', () => {
    test('builds the replacement from the defaults, keeps name, drops stale keys, is one step, and undo restores the old object', async () => {
        const old = { type: 'plain', type2: 'main', text: 'secret', role: 'user', name: 'keep' }
        dbBag().promptTemplate = [old]
        await mountPreset(0)
        await choose(fieldOf('studio-preset-template-type'), 'chat')
        expect(stored()).toEqual([{ type: 'chat', rangeStart: -1000, rangeEnd: 'end', name: 'keep' }])
        expect(steps()).toBe(1)
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(stored()).toEqual([old])
    })

    test('a change to cache on an unnamed item gets the default name, and a change to the same type writes nothing', async () => {
        dbBag().promptTemplate = [{ type: 'lorebook' }]
        await mountPreset(0)
        await choose(fieldOf('studio-preset-template-type'), 'lorebook')
        expect(steps()).toBe(0)
        await choose(fieldOf('studio-preset-template-type'), 'cache')
        expect(stored()).toEqual([{ type: 'cache', name: '', depth: 1, role: 'all' }])
    })
})

describe('T-b4: visibility follows the preset own values', () => {
    test('cot is offered for an inactive preset only while its own customChainOfThought is on; a stored cot keeps its option', async () => {
        dbBag().promptTemplate = []
        slotBag(1).promptTemplate = [{ type: 'plain', type2: 'normal', text: '', role: 'system' }]
        dbBag().promptSettings = { assistantPrefill: '', postEndInnerFormat: '', sendChatAsSystem: false, sendName: false, utilOverride: false, customChainOfThought: true }
        slotBag(1).promptSettings = { assistantPrefill: '', postEndInnerFormat: '', sendChatAsSystem: false, sendName: false, utilOverride: false, customChainOfThought: false }
        await mountPreset(1)
        expect([...fieldOf<HTMLSelectElement>('studio-preset-template-type').options].map((option) => option.value)).not.toContain('cot')
        await unmountAll()
        slotBag(1).promptTemplate = [{ type: 'cot', type2: 'normal', text: '', role: 'system' }]
        await mountPreset(1)
        expect([...fieldOf<HTMLSelectElement>('studio-preset-template-type').options].map((option) => option.value)).toContain('cot')
    })
})
