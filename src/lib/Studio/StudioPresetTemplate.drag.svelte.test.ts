// @vitest-environment jsdom
/**
 * The prompt template list's drag by its grip handle, through the real form, history service and preset adapter: a drop is one
 * step with the post-removal position, an unchanged order writes nothing, Escape, an outside change and losing the right to edit
 * end the drag without a write, and held writes land on their own items before the drag starts (T-c2, T-c6).
 * MOCKED: the page store, the platform and plugin modules, the model data store, the two OpenRouter fetches and layout
 * (the card heights and the scroller are set by hand).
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
import StudioPresetTemplate from './StudioPresetTemplate.svelte'
import { templateEdit, templateMove } from '../../ts/studio/edit/promptTemplateOps'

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
type Field = HTMLInputElement | HTMLTextAreaElement

// The page is laid out by hand: a collapsed card is CLOSED_PX high, an opened one OPEN_PX, and the list starts LIST_TOP below
// the top of the scroller (the body). The drop is computed from these measured heights.
const CLOSED_PX = 56
const OPEN_PX = 200
const LIST_TOP = 100
const at = (local: number): number => LIST_TOP + local

const live = (): Entry[] => dbBag().promptTemplate as Entry[]
const stored = (): Entry[] => JSON.parse(JSON.stringify(live())) as Entry[]
const texts = (): unknown[] => live().map((entry) => entry.text)
const done = (): number => service.view(owner(0)).done.length
const handle = (index: number): HTMLElement => parts('studio-preset-template-drag-handle')[index]
const dropLine = (): HTMLElement | null => part('studio-preset-template-drop-line')
const announce = (): string => part('studio-preset-template-announce')?.textContent ?? ''
const nameInputs = (): HTMLInputElement[] => parts('studio-preset-template-name') as HTMLInputElement[]
const textAreas = (): HTMLTextAreaElement[] => parts('studio-preset-template-text') as HTMLTextAreaElement[]
const abc = (): Entry[] => [plain('a'), plain('b', 'user'), plain('c', 'assistant'), plain('d')]

function ptr(type: string, clientY: number, init: PointerEventInit = {}): PointerEvent {
    return new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientY, bubbles: true, cancelable: true, ...init })
}
function down(element: HTMLElement, clientY: number, init: PointerEventInit = {}): void {
    element.dispatchEvent(ptr('pointerdown', clientY, init))
    flushSync()
}
function moveTo(clientY: number): void {
    document.body.dispatchEvent(ptr('pointermove', clientY))
    flushSync()
}
async function up(clientY: number): Promise<void> {
    document.body.dispatchEvent(ptr('pointerup', clientY))
    flushSync()
    await settle()
}
async function fire(element: HTMLElement, event: Event): Promise<void> {
    element.dispatchEvent(event)
    await settle()
}
async function expandAll(): Promise<void> {
    await click(part('studio-preset-template-expand-all'))
    // Expand all mounts one body in its own task and stages the rest, then colours them, over real animation frames;
    // wait (bounded) until every body is mounted and every text field has its colour overlay.
    const staged = (): boolean => {
        const bodies = [...document.querySelectorAll<HTMLElement>('[data-part="studio-preset-template-item-body"]')]
        const areas = [...document.querySelectorAll<HTMLElement>('[data-part="studio-preset-template-list"] textarea')]
        return bodies.every((body) => !body.hidden) && areas.every((area) => area.parentElement?.querySelector('[data-part="studio-lt-overlay"]') != null)
    }
    for (let waited = 0; waited < 5000 && !staged(); waited += 20) {
        await new Promise<void>((resolve) => setTimeout(resolve, 20))
        flushSync()
    }
}
async function compositionStart(field: Field): Promise<void> {
    await fire(field, new Event('compositionstart', { bubbles: true }))
}
async function composingInput(field: Field, value: string): Promise<void> {
    field.value = value
    await fire(field, new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText', data: value }))
}
async function compositionEnd(field: Field, value: string): Promise<void> {
    field.value = value
    await fire(field, new Event('compositionend', { bubbles: true }))
}

beforeEach(() => {
    document.body.style.overflowY = 'auto'
    const rectOf = (element: Element): { top: number; height: number } => {
        if (element === document.body) {
            return { top: 0, height: 2000 }
        }
        if (element.getAttribute('data-part') === 'studio-preset-template-list') {
            return { top: LIST_TOP, height: 0 }
        }
        if (element.getAttribute('data-part') === 'studio-preset-template-item') {
            return { top: 0, height: element.querySelector('[aria-expanded="true"]') !== null ? OPEN_PX : CLOSED_PX }
        }
        return { top: 0, height: 0 }
    }
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const { top, height } = rectOf(this)
        return { top, bottom: top + height, left: 0, right: 280, width: 280, height, x: 0, y: top, toJSON: () => ({}) }
    })
})

afterEach(() => {
    vi.restoreAllMocks()
    document.body.style.overflowY = ''
})

describe('T-c2: buttons, keys and drag give the same list', () => {
    test('moving the first of four items to the third position by the down button, by Alt+ArrowDown and by drag gives one list', async () => {
        const results: unknown[][] = []
        for (const how of ['buttons', 'keys', 'drag'] as const) {
            dbBag().promptTemplate = abc()
            await mountPreset(0)
            if (how === 'buttons') {
                await click(parts('studio-preset-template-down')[0])
                await click(parts('studio-preset-template-down')[1])
            } else if (how === 'keys') {
                await fire(parts('studio-preset-template-item-toggle')[0], new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }))
                await fire(parts('studio-preset-template-item-toggle')[1], new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }))
            } else {
                down(handle(0), at(20))
                moveTo(at(150))
                await up(at(150))
            }
            results.push(texts())
            await unmountAll()
        }
        expect(results).toEqual([['b', 'c', 'a', 'd'], ['b', 'c', 'a', 'd'], ['b', 'c', 'a', 'd']])
    })
})

describe('T-c6: the drag', () => {
    test('a drop is one set step with the post-removal position, announced, and the line is gone afterwards', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        expect(handle(0).getAttribute('data-panel-gesture')).toBe('off')
        down(handle(0), at(20))
        expect(handle(0).closest('li')?.getAttribute('data-dragging')).toBe('true')
        moveTo(at(150))
        expect(dropLine()?.getAttribute('aria-hidden')).toBe('true')
        expect(dropLine()?.style.top).toBe(`${3 * CLOSED_PX - 1}px`)
        await up(at(150))
        expect(texts()).toEqual(['b', 'c', 'a', 'd'])
        expect(done()).toBe(1)
        expect(announce()).toBe('Moved to position 3 of 4')
        expect(dropLine()).toBeNull()
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(texts()).toEqual(['a', 'b', 'c', 'd'])
    })

    test('a drop that leaves the order unchanged writes nothing and announces nothing', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        down(handle(1), at(CLOSED_PX + 20))
        moveTo(at(CLOSED_PX + 30))
        await up(at(CLOSED_PX + 30))
        expect(texts()).toEqual(['a', 'b', 'c', 'd'])
        expect(done()).toBe(0)
        expect(announce()).toBe('')
    })

    test('Escape ends the drag, writes nothing and reaches no listener beyond the window', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        const seen = vi.fn()
        document.addEventListener('keydown', seen)
        try {
            down(handle(0), at(20))
            moveTo(at(150))
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
            flushSync()
            expect(seen).not.toHaveBeenCalled()
            expect(dropLine()).toBeNull()
            await up(at(150))
            expect(done()).toBe(0)
            expect(texts()).toEqual(['a', 'b', 'c', 'd'])
        } finally {
            document.removeEventListener('keydown', seen)
        }
    })

    test('a change to the list from outside ends the drag and the release writes nothing', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        down(handle(0), at(20))
        moveTo(at(150))
        expect(dropLine()).not.toBeNull()
        live().splice(0, 0, plain('x'))
        flushSync()
        expect(dropLine()).toBeNull()
        moveTo(at(150))
        await up(at(150))
        expect(done()).toBe(0)
        expect(texts()).toEqual(['x', 'a', 'b', 'c', 'd'])
    })

    test('losing the right to edit ends the drag and the release writes nothing', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        await unmountAll()
        const props = $state({ editable: true })
        const host = document.createElement('div')
        document.body.appendChild(host)
        const app = mount(StudioPresetTemplate, {
            target: host,
            props: {
                presetId: ids[0],
                owner: owner(0),
                service,
                get editable() { return props.editable },
                ownerLabel: 'A',
                fieldClass: '',
                lineClass: '',
                buttonClass: '',
            },
        })
        mounted.push({ app, host })
        await settle()
        down(handle(0), at(20))
        moveTo(at(150))
        expect(dropLine()).not.toBeNull()
        props.editable = false
        flushSync()
        expect(dropLine()).toBeNull()
        await up(at(150))
        expect(done()).toBe(0)
        expect(texts()).toEqual(['a', 'b', 'c', 'd'])
    })

    test.each([
        ['a secondary pointer', { isPrimary: false }],
        ['a non-primary button', { button: 2 }],
    ])('%s on the handle starts no drag', async (_name, init) => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        down(handle(0), at(20), init)
        moveTo(at(150))
        expect(dropLine()).toBeNull()
        await up(at(150))
        expect(done()).toBe(0)
    })

    test('a drag started while text is held in the dragged card and in another card survives its flush and lands each text on its own item', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        await expandAll()
        expect(document.activeElement === textAreas()[0] || document.activeElement === textAreas()[2]).toBe(false)
        await compositionStart(textAreas()[0])
        await composingInput(textAreas()[0], 'a-held')
        await compositionStart(textAreas()[2])
        await composingInput(textAreas()[2], 'c-held')
        expect(texts()).toEqual(['a', 'b', 'c', 'd'])
        down(handle(0), at(20))
        // The flush has landed both held texts, and the drag is still live after it.
        await Promise.resolve()
        expect(texts()).toEqual(['a-held', 'b', 'c-held', 'd'])
        const before = done()
        expect(handle(0).closest('li')?.getAttribute('data-dragging')).toBe('true')
        // Four opened cards of OPEN_PX: the pointer below the second card's middle drops after it.
        moveTo(at(OPEN_PX + 150))
        expect(dropLine()).not.toBeNull()
        await up(at(OPEN_PX + 150))
        expect(texts()).toEqual(['b', 'a-held', 'c-held', 'd'])
        expect(live()[1]).toEqual({ ...plain('a-held'), role: 'system' })
        expect(done()).toBe(before + 1)
    })

    test('a name held in another card lands on its own item at the drag start; its composition ending after the reorder is refused', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        await expandAll()
        await compositionStart(nameInputs()[2])
        await composingInput(nameInputs()[2], 'c-name')
        down(handle(0), at(20))
        await Promise.resolve()
        expect(stored()[2]).toEqual({ ...plain('c', 'assistant'), name: 'c-name' })
        moveTo(at(OPEN_PX * 2 + 150))
        await up(at(OPEN_PX * 2 + 150))
        // a moved behind c: [b, c(named), a, d]
        expect(stored()).toEqual([plain('b', 'user'), { ...plain('c', 'assistant'), name: 'c-name' }, plain('a'), plain('d')])
        const afterDrag = stored()
        // The field of card 3 now shows item a; the composition began on c, so the late end writes nothing.
        await compositionEnd(nameInputs()[2], 'c-late')
        expect(stored()).toEqual(afterDrag)
    })
})

describe('compatibility guard (MC-175, MC-350): a stored template is untouched by an edit that changes nothing', () => {
    // CG: passes before and after the stage; it pins that a no-op leaves the stored list deep-equal and JSON-identical
    // (key order kept), as the real producers store it.
    const producerShaped = (): Entry[] => [
        { text: 'a', role: 'user', type: 'plain', type2: 'main' },
        { type: 'chat', rangeStart: -1000, rangeEnd: 'end' },
        { text: 'c', type: 'jailbreak', role: 'system', type2: 'normal', name: 'jb' },
    ]

    test('a drag that ends in place, a write of the stored text and a move to the same position leave the list and its key order as stored', async () => {
        dbBag().promptTemplate = producerShaped()
        await mountPreset(0)
        const json = JSON.stringify(live())
        const copy = stored()
        down(handle(1), at(CLOSED_PX + 20))
        moveTo(at(CLOSED_PX + 25))
        await up(at(CLOSED_PX + 25))
        expect(JSON.stringify(live())).toBe(json)
        await expandAll()
        const area = textAreas()[0]
        area.value = 'a'
        await fire(area, new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'a' }))
        const result = service.sessionEdit(owner(0), templateEdit((list) => templateMove(list, 0, 0, list[0])))
        expect(result).toMatchObject({ ok: true, unchanged: true })
        expect(live()).toEqual(copy)
        expect(JSON.stringify(live())).toBe(json)
        expect(done()).toBe(0)
    })
})
