// @vitest-environment jsdom
/**
 * The prompt template of the preset advanced form over the real history service on the memory doubles, the real preset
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

describe('the enabling switch', () => {
    test('is shown while the preset holds no list; one click writes an empty list as one step, and undo restores the switch', async () => {
        delete dbBag().promptTemplate
        await mountPreset(0)
        expect(switchInput()).not.toBeNull()
        expect(part('studio-preset-template')).toBeNull()
        await click(switchInput())
        expect(dbBag().promptTemplate).toEqual([])
        expect(switchInput()).toBeNull()
        expect(part('studio-preset-template')).not.toBeNull()
        expect(service.view(owner(0)).done).toHaveLength(1)
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(dbBag().promptTemplate).toBeNull()
        expect(switchInput()).not.toBeNull()
    })

    test('is not shown while the preset holds a list', async () => {
        dbBag().promptTemplate = []
        await mountPreset(0)
        expect(switchInput()).toBeNull()
        expect(part('studio-preset-template')).not.toBeNull()
        expect(part('studio-preset-template-empty')?.textContent).toBe('No format')
    })
})

describe('T-a8: add, move and remove by buttons', () => {
    test('the picker adds the picked type as one step; cot is offered only while the preset allows it', async () => {
        dbBag().promptTemplate = [plain('a')]
        await mountPreset(0)
        expect([...picker()!.options].map((option) => option.value)).not.toContain('cot')
        expect([...picker()!.options].map((option) => option.value)).toContain('chatML')
        await pick('chatML')
        expect(dbBag().promptTemplate).toEqual([plain('a'), { type: 'chatML', text: '' }])
        expect(itemTypes()).toEqual(['plain', 'chatML'])
        expect(service.view(owner(0)).done).toHaveLength(1)
        expect(picker()!.value).toBe('')
    })

    test('move down, move up and remove are one step each and never coalesce', async () => {
        dbBag().promptTemplate = [plain('a'), plain('b'), plain('c')]
        await mountPreset(0)
        await click(parts('studio-preset-template-down')[0])
        expect((dbBag().promptTemplate as { text: string }[]).map((item) => item.text)).toEqual(['b', 'a', 'c'])
        await click(parts('studio-preset-template-up')[2])
        expect((dbBag().promptTemplate as { text: string }[]).map((item) => item.text)).toEqual(['b', 'c', 'a'])
        await click(parts('studio-preset-template-remove')[0])
        expect((dbBag().promptTemplate as { text: string }[]).map((item) => item.text)).toEqual(['c', 'a'])
        expect(service.view(owner(0)).done).toHaveLength(3)
    })

    test('a name typed into a card lands on its item and typing coalesces into one step', async () => {
        dbBag().promptTemplate = [plain('a'), plain('b')]
        await mountPreset(0)
        const input = parts('studio-preset-template-name')[1] as HTMLInputElement
        for (const value of ['n', 'ne', 'new']) {
            input.value = value
            input.dispatchEvent(new Event('input', { bubbles: true }))
            // The card re-renders between keystrokes, so it names the item as the previous keystroke left it.
            await settle()
            clock.tick(COALESCE_MS / 4)
        }
        expect(dbBag().promptTemplate).toEqual([plain('a'), { ...plain('b'), name: 'new' }])
        expect(service.view(owner(0)).done).toHaveLength(1)
    })

    test('an inactive preset is edited in its slot only', async () => {
        slotBag(1).promptTemplate = [plain('x')]
        dbBag().promptTemplate = [plain('a')]
        await mountPreset(1)
        await pick('lorebook')
        expect(slotBag(1).promptTemplate).toEqual([plain('x'), { type: 'lorebook' }])
        expect(dbBag().promptTemplate).toEqual([plain('a')])
    })
})

describe('T-a12: a list the codec refuses (form part, compatibility guard)', () => {
    // Inside the `$state` database every read of a cyclic entry yields a fresh proxy, so the codec's cycle check never
    // sees the same object twice and the walk overflows the stack; the list is unreadable all the same.
    test.each([
        ['a bigint entry', () => [{ big: 1n }]],
        ['a cyclic entry', () => {
            const entry: Record<string, unknown> = { type: 'plain' }
            entry.self = entry
            return [entry]
        }],
    ])('%s keeps the note and the classic button, shows no switch and leaves the list as stored', async (_name, make) => {
        const stored = make()
        dbBag().promptTemplate = stored
        slotBag(1).promptTemplate = stored
        await mountPreset(0)
        expect(part('studio-preset-uses-template')).not.toBeNull()
        expect(part('studio-preset-edit-template')).not.toBeNull()
        expect(switchInput()).toBeNull()
        expect(part('studio-preset-template')).toBeNull()
        const live = dbBag().promptTemplate as Record<string, unknown>[]
        expect(Array.isArray(live)).toBe(true)
        expect(live).toHaveLength(1)
        expect(Object.keys(live[0])).toEqual(Object.keys(stored[0]))
        expect(service.view(owner(0)).done).toHaveLength(0)
    })
})

// T-a11: held text, compositions and the expected-item guard. Each fixture flushes the rendering after every change,
// writes the composed text into the DOM value before each composing input and compositionend, and gives the item that
// sits at the old position a different role from the item the field began on, so only the guard tells them apart.
describe('T-a11: held writes land on their own item or are refused', () => {
    type Field = HTMLInputElement | HTMLTextAreaElement
    type Entry = Record<string, unknown>
    const nameInputs = (): HTMLInputElement[] => parts('studio-preset-template-name') as HTMLInputElement[]
    const textAreas = (): HTMLTextAreaElement[] => parts('studio-preset-template-text') as HTMLTextAreaElement[]
    const live = (): Entry[] => dbBag().promptTemplate as Entry[]
    const stored = (): Entry[] => JSON.parse(JSON.stringify(live())) as Entry[]

    async function fire(element: HTMLElement, event: Event): Promise<void> {
        element.dispatchEvent(event)
        await settle()
    }
    const compositionStart = (field: Field) => fire(field, new Event('compositionstart', { bubbles: true }))
    async function composingInput(field: Field, value: string): Promise<void> {
        field.value = value
        await fire(field, new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText', data: value }))
    }
    async function compositionEnd(field: Field, value: string): Promise<void> {
        field.value = value
        await fire(field, new Event('compositionend', { bubbles: true }))
    }
    async function typedInput(field: Field, value: string): Promise<void> {
        field.value = value
        await fire(field, new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }))
    }

    test.each([
        ['remove', () => click(parts('studio-preset-template-remove')[0]), [plain('b-held', 'user'), { ...plain('c', 'assistant'), name: 'c-name' }]],
        ['move down', () => click(parts('studio-preset-template-down')[0]), [plain('b-held', 'user'), plain('a'), { ...plain('c', 'assistant'), name: 'c-name' }]],
    ])('a text held in card 2 and a name held in card 3 land on their own items before a %s of card 1', async (_name, run, after) => {
        dbBag().promptTemplate = [plain('a'), plain('b', 'user'), plain('c', 'assistant')]
        await mountPreset(0)
        expect(document.activeElement === textAreas()[1] || document.activeElement === nameInputs()[2]).toBe(false)
        await compositionStart(textAreas()[1])
        await composingInput(textAreas()[1], 'b-held')
        await compositionStart(nameInputs()[2])
        await composingInput(nameInputs()[2], 'c-name')
        expect(stored()).toEqual([plain('a'), plain('b', 'user'), plain('c', 'assistant')])
        await run()
        expect(stored()).toEqual(after)
        // The text step, the name step and the one structural step.
        expect(service.view(owner(0)).done).toHaveLength(3)
    })

    test('a text composition held in a field that is not active is refused after an outside splice put an equal-text item at its position', async () => {
        dbBag().promptTemplate = [plain('same', 'system'), plain('same', 'user')]
        await mountPreset(0)
        const area = textAreas()[0]
        await compositionStart(area)
        live().splice(0, 1)
        await settle()
        await composingInput(textAreas()[0], 'composed')
        await compositionEnd(textAreas()[0], 'composed')
        expect(stored()).toEqual([plain('same', 'user')])
        expect(service.view(owner(0)).done).toHaveLength(0)
    })

    test('the same refusal holds after a mid-composition flush landed the held text', async () => {
        dbBag().promptTemplate = [plain('same', 'system'), plain('comp1', 'user')]
        await mountPreset(0)
        await compositionStart(textAreas()[0])
        await composingInput(textAreas()[0], 'comp1')
        flushStudioFields('leave')
        await settle()
        expect(stored()).toEqual([plain('comp1', 'system'), plain('comp1', 'user')])
        expect(service.view(owner(0)).done).toHaveLength(1)
        live().splice(0, 1)
        await settle()
        await composingInput(textAreas()[0], 'comp2')
        await compositionEnd(textAreas()[0], 'comp2')
        expect(stored()).toEqual([plain('comp1', 'user')])
        expect(service.view(owner(0)).done).toHaveLength(1)
    })

    function threeItems(): void {
        dbBag().promptTemplate = [plain('x', 'assistant'), plain('a', 'system'), plain('b', 'user')]
    }
    // An outside in-place reorder: item A (position 2) moves behind item B.
    async function outsideReorder(): Promise<void> {
        const [moved] = live().splice(1, 1)
        live().splice(2, 0, moved)
        await settle()
    }

    test.each([
        ['compositionend alone', false],
        ['a composing input and then compositionend', true],
    ])('a name composition flushed by an outside flush lands on its item; after an outside reorder %s is refused', async (_name, composeAgain) => {
        threeItems()
        await mountPreset(0)
        await compositionStart(nameInputs()[1])
        await composingInput(nameInputs()[1], 'N1')
        flushStudioFields('leave')
        await settle()
        expect(stored()[1]).toEqual({ ...plain('a', 'system'), name: 'N1' })
        await outsideReorder()
        expect(stored()[1]).toEqual(plain('b', 'user'))
        if (composeAgain) {
            await composingInput(nameInputs()[1], 'N2')
        }
        await compositionEnd(nameInputs()[1], 'N2')
        expect(stored()).toEqual([plain('x', 'assistant'), plain('b', 'user'), { ...plain('a', 'system'), name: 'N1' }])
        expect(nameInputs()[1].value).toBe('')
    })

    test('a composition ended after the card blurred by a move button is refused when another item sits at its position', async () => {
        threeItems()
        await mountPreset(0)
        nameInputs()[1].focus()
        await compositionStart(nameInputs()[1])
        await composingInput(nameInputs()[1], 'N1')
        await click(parts('studio-preset-template-down')[1])
        expect(stored()).toEqual([plain('x', 'assistant'), plain('b', 'user'), { ...plain('a', 'system'), name: 'N1' }])
        await compositionEnd(nameInputs()[1], 'N1')
        expect(stored()).toEqual([plain('x', 'assistant'), plain('b', 'user'), { ...plain('a', 'system'), name: 'N1' }])
    })

    test('a composition that ended by blur leaves no anchor: a later keystroke lands on the item then displayed', async () => {
        threeItems()
        await mountPreset(0)
        const input = nameInputs()[1]
        input.focus()
        await compositionStart(input)
        await composingInput(input, 'N1')
        input.blur()
        await settle()
        expect(stored()[1]).toEqual({ ...plain('a', 'system'), name: 'N1' })
        const select = parts('studio-preset-template-type')[1] as HTMLSelectElement
        select.value = 'jailbreak'
        await fire(select, new Event('change', { bubbles: true }))
        expect(stored()[1].type).toBe('jailbreak')
        nameInputs()[1].focus()
        await typedInput(nameInputs()[1], 'N1x')
        expect(stored()[1]).toMatchObject({ type: 'jailbreak', name: 'N1x' })
    })

    test('a text composition flushed mid-way and then ended with no reorder lands its final text on the same item', async () => {
        dbBag().promptTemplate = [plain('same', 'system'), plain('other', 'user')]
        await mountPreset(0)
        await compositionStart(textAreas()[0])
        await composingInput(textAreas()[0], 'comp1')
        flushStudioFields('leave')
        await settle()
        expect(stored()[0]).toEqual(plain('comp1', 'system'))
        await composingInput(textAreas()[0], 'comp2')
        await compositionEnd(textAreas()[0], 'comp2')
        expect(stored()).toEqual([plain('comp2', 'system'), plain('other', 'user')])
    })

    test('a name composition flushed mid-way and then ended with no reorder lands its final name on the same item', async () => {
        dbBag().promptTemplate = [plain('a', 'system'), plain('b', 'user')]
        await mountPreset(0)
        await compositionStart(nameInputs()[0])
        await composingInput(nameInputs()[0], 'N1')
        flushStudioFields('leave')
        await settle()
        expect(stored()[0]).toEqual({ ...plain('a', 'system'), name: 'N1' })
        await composingInput(nameInputs()[0], 'N2')
        await compositionEnd(nameInputs()[0], 'N2')
        expect(stored()).toEqual([{ ...plain('a', 'system'), name: 'N2' }, plain('b', 'user')])
    })

    test('a remove clicked after an outside reorder that has not rendered is refused and writes nothing', async () => {
        dbBag().promptTemplate = [plain('a', 'system'), plain('b', 'user')]
        await mountPreset(0)
        const button = parts('studio-preset-template-remove')[0]
        const [moved] = live().splice(0, 1)
        live().push(moved)
        button.click()
        await settle()
        expect(stored()).toEqual([plain('b', 'user'), plain('a', 'system')])
        expect(service.view(owner(0)).done).toHaveLength(0)
    })

    test('a text write held in a composition and flushed after the template stopped being a list writes nothing', async () => {
        dbBag().promptTemplate = [plain('a')]
        await mountPreset(0)
        await compositionStart(textAreas()[0])
        await composingInput(textAreas()[0], 'held')
        dbBag().promptTemplate = null
        flushStudioFields('leave')
        await settle()
        expect(dbBag().promptTemplate).toBeNull()
        expect(service.view(owner(0)).done).toHaveLength(0)
    })

    test('the enabling switch clicked after an unreadable array arrived and before the row re-rendered writes nothing', async () => {
        delete dbBag().promptTemplate
        await mountPreset(0)
        const input = switchInput()!
        dbBag().promptTemplate = [{ big: 1n }]
        input.click()
        await settle()
        const stillThere = dbBag().promptTemplate as Entry[]
        expect(Array.isArray(stillThere)).toBe(true)
        expect(stillThere).toHaveLength(1)
        expect(Object.keys(stillThere[0])).toEqual(['big'])
        expect(service.view(owner(0)).done).toHaveLength(0)
    })

    test('an entry with an unknown string type shows "{type} (unknown)" and never its content; other entries show only a fallback title', async () => {
        dbBag().promptTemplate = [{ type: 'weird', text: 'x'.repeat(300) }, 'loose', null]
        await mountPreset(0)
        expect(items()).toHaveLength(3)
        expect(parts('studio-preset-template-unknown').map((each) => each.textContent)).toEqual(['weird (unknown)'])
        expect(items().map((each) => each.textContent?.includes('xxxx'))).toEqual([false, false, false])
        expect(parts('studio-preset-template-item-title').map((each) => each.textContent)).toEqual(['Item 1', 'Item 2', 'Item 3'])
    })

    test('a structural operation leaves the focus of a select alone', async () => {
        dbBag().promptTemplate = [plain('a'), plain('b'), plain('c')]
        await mountPreset(0)
        const select = parts('studio-preset-template-type')[0] as HTMLSelectElement
        select.focus()
        expect(document.activeElement).toBe(select)
        // A type change is the structural operation that keeps focus on the select (a move places focus by 4.9).
        select.value = 'jailbreak'
        await fire(select, new Event('change', { bubbles: true }))
        expect(stored().map((each) => each.type)).toEqual(['jailbreak', 'plain', 'plain'])
        expect(document.activeElement).toBe(select)
    })
})
