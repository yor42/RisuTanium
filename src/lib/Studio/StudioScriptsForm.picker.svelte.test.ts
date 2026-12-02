// @vitest-environment jsdom
/**
 * TS17-P, S7 and TS33 e: what the effect sheet's picker offers. The allow lists are the engine's real ones (the light
 * mock's are fake), the Low Level flag is read as the form reads it, and a type with no form yet is listed disabled.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// The real allow lists below make the engine module evaluate, and its imports read the mocked stores at import time,
// before the reactive state below exists: until then the stores answer a plain empty database.
const h = vi.hoisted(() => ({ count: 0, width: 1200, db: null as unknown, popUpEditorStore: null as unknown }))
const db = $state({ db: { characters: [], modules: [], showDeprecatedTriggerV1: false } }) as LiveDb
h.db = db
const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
h.popUpEditorStore = popUpEditorStore
const stores = { MobileGUI: writable(false), settingsOpen: writable(false), ReloadGUIPointer: writable(0), CharConfigSubMenu: writable(0), SettingsMenuIndex: writable(-1), botMakerMode: writable(false), sideBarStore: writable(false), frozenSaveKeysStore: writable([]) }

vi.mock('../../ts/stores.svelte', () => ({
    get DBState() { return h.db ?? { db: { characters: [], modules: [] } } },
    get popUpEditorStore() { return h.popUpEditorStore ?? { open: false, value: '', mode: 'default', language: 'markdown' } },
    get selIdState() { return { selId: 0 } },
    get QuickSettings() { return { open: true } },
    get MobileGUI() { return stores.MobileGUI },
    get settingsOpen() { return stores.settingsOpen },
    get ReloadGUIPointer() { return stores.ReloadGUIPointer },
    get CharConfigSubMenu() { return stores.CharConfigSubMenu },
    get SettingsMenuIndex() { return stores.SettingsMenuIndex },
    get botMakerMode() { return stores.botMakerMode },
    get sideBarStore() { return stores.sideBarStore },
    get frozenSaveKeysStore() { return stores.frozenSaveKeysStore },
}))
vi.mock('../../ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), openURL: vi.fn(), getSaveMarkCount: () => h.count, getFileSrc: async () => '', readImage: async () => undefined, saveAsset: async () => '' }))
vi.mock('../../ts/studio/studioBack.svelte', () => ({ registerStudioBackLayer: () => {} }))
// The engine's real allow lists (the light mock's are fake); nothing else of the engine is needed.
vi.mock('../../ts/process/triggers', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../ts/process/triggers')>()
    return { displayAllowList: real.displayAllowList, requestAllowList: real.requestAllowList }
})
vi.mock('../../lang', async () => {
    const english = await import('../../lang/en')
    return { language: english.languageEnglish }
})

import { languageEnglish } from '../../lang/en'
import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { displayAllowList, requestAllowList } from '../../ts/process/triggers'
import { EFFECT_CATEGORIES } from '../../ts/studio/edit/triggerV2Specs'
import { resetToastHostForTests } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { charWith, click, dropRig, makeRig, mountForm, part, parts, settle, steps, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const L = languageEnglish
let rig: Rig
const lists = { displayAllowList, requestAllowList }
const live = (): Row[] => db.db.characters[0].triggerscript as Row[]

const EVENT_TYPES = ['start', 'input', 'output', 'manual', 'display', 'request'] as const

beforeEach(() => {
    setStudioEnabled(true)
    resetToastHostForTests()
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => h.width })
})

afterEach(async () => {
    await unmountAll()
    dropRig()
    setStudioEnabled(false)
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
})

/** Mounts a form whose single event E1 has the given Trigger On, opens it and presses Add effect. */
async function openPicker(eventType: string, owner: Row = {}, effects: unknown[] = []): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: [HEADER(), { ...EVENT('E1', effects), type: eventType }], ...owner })], [], h)
    await mountForm(rig)
    parts('studio-scripts-event-row')[0].click()
    flushSync()
    click('studio-scripts-effect-add')
    await pickerLoaded()
}

/** The picker lists nothing until the support module has loaded. */
async function pickerLoaded(): Promise<void> {
    await vi.waitFor(() => { flushSync(); expect(document.querySelectorAll('[data-category]').length).toBeGreaterThan(0) })
    await settle()
}

const categoryKeys = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-category]')].map((button) => button.dataset.category!)
const openCategoryKey = (): string | null => document.querySelector<HTMLElement>('[data-category][aria-expanded="true"]')?.dataset.category ?? null
const shownTypes = (): string[] => [...document.querySelectorAll<HTMLElement>('button[data-type]')].map((button) => button.dataset.type!)

/** Opens every category in turn and returns the type buttons each shows. */
function offered(): Map<string, string[]> {
    const found = new Map<string, string[]>()
    for (const key of categoryKeys()) {
        if (openCategoryKey() !== key) document.querySelector<HTMLElement>(`[data-category="${key}"]`)!.click()
        flushSync()
        found.set(key, shownTypes())
    }
    return found
}

/** The hardcoded table of TS33 e: a type is hidden only for v2Loop, v2Command and v2RunTrigger in display and request events. */
const HIDDEN_IN: Record<string, readonly string[]> = { display: ['v2Loop', 'v2Command', 'v2RunTrigger'], request: ['v2Loop', 'v2Command', 'v2RunTrigger'] }

describe('TS33 e: the Control types per event type and Low Level flag', () => {
    test.each(EVENT_TYPES.flatMap((type) => [[type, false], [type, true]] as const))('%s event, Low Level %s: the picker lists the Control types the table says', async (eventType, lowLevel) => {
        await openPicker(eventType, { lowLevelAccess: lowLevel })
        const control = offered().get('Control')
        const expected = EFFECT_CATEGORIES.find((category) => category.key === 'Control')!.types
        const want = [...expected].filter((type) => !(HIDDEN_IN[eventType] ?? []).includes(type))
        if (want.length === 0) expect(control).toBeUndefined()
        else expect(control).toEqual(want)
    })
})

describe('S13 pin: the hardcoded hidden set is the engine\'s', () => {
    test('compatibility guard: the Control types missing from the real allow lists are the table\'s', () => {
        const control = EFFECT_CATEGORIES.find((category) => category.key === 'Control')!.types
        expect(control.filter((type) => !lists.displayAllowList.includes(type))).toEqual(HIDDEN_IN.display)
        expect(control.filter((type) => !lists.requestAllowList.includes(type))).toEqual(HIDDEN_IN.request)
    })
})

describe('TS17-P: the Low Level category follows the form flag', () => {
    const LOW_LEVEL_TYPES = ['v2SendAIprompt', 'v2ImgGen', 'v2CheckSimilarity', 'v2RunLLM']

    test.each([[true, true], [1, true], ['true', true], ['false', true], [false, false], [undefined, false]])('character lowLevelAccess %j: Low Level listed %s', async (flag, listed) => {
        await openPicker('start', { lowLevelAccess: flag })
        const found = offered()
        if (listed) expect(found.get('Low Level')).toEqual(LOW_LEVEL_TYPES)
        else expect(found.has('Low Level')).toBe(false)
    })

    test('a module owner reads its own flag: 1 lists the category, absent does not', async () => {
        for (const [flag, listed] of [[1, true], [undefined, false]] as const) {
            rig = makeRig(db, [charWith()], [{ id: 'M1', name: 'Module', lowLevelAccess: flag, trigger: [HEADER(), { ...EVENT('E1'), type: 'start' }] }], h)
            await mountForm(rig, { ownerType: 'module', selectionKey: 'module:M1', chaId: null, moduleId: 'M1' })
            parts('studio-scripts-event-row')[0].click()
            flushSync()
            click('studio-scripts-effect-add')
            await pickerLoaded()
            expect(offered().has('Low Level'), String(flag)).toBe(listed)
            await unmountAll()
            dropRig()
        }
    })
})

describe('S7: the picker structure', () => {
    test('the categories come in classic order, Control first and open, Deprecated last, collapsed and tagged', async () => {
        await openPicker('start', { lowLevelAccess: true })
        const keys = categoryKeys()
        // The Special types belong to display and request events only.
        expect(keys).toEqual(EFFECT_CATEGORIES.map((category) => category.key).filter((key) => key !== 'Special'))
        expect(openCategoryKey()).toBe('Control')
        const deprecated = part('studio-scripts-effect-sheet-deprecated')!
        expect(deprecated.dataset.category).toBe('Deprecated')
        expect(deprecated.getAttribute('aria-expanded')).toBe('false')
        expect(deprecated.textContent).toContain(L.sidebarUi.deprecatedTag)
        expect(keys[keys.length - 1]).toBe('Deprecated')
        expect(parts('studio-scripts-effect-sheet-category').every((button) => !button.textContent!.includes(L.sidebarUi.deprecatedTag))).toBe(true)
    })

    test('a display event hides Chat, Low Level and every category with no allowed type', async () => {
        await openPicker('display', { lowLevelAccess: true })
        const found = offered()
        for (const [key, types] of found) {
            const allowed = EFFECT_CATEGORIES.find((category) => category.key === key)!.types.filter((type) => lists.displayAllowList.includes(type))
            expect(types, key).toEqual(allowed)
        }
        expect(found.has('Chat')).toBe(false)
        expect(found.has('Low Level')).toBe(false)
        expect(found.has('Control')).toBe(true)
    })

    test('a category label is the locale text, and a key without one shows the raw key', async () => {
        await openPicker('start', { lowLevelAccess: true })
        const label = (key: string): string => document.querySelector<HTMLElement>(`[data-category="${key}"]`)!.textContent!.trim()
        expect(label('Control')).toBe(L.triggerCategories.Control)
        expect(label('Dictionary')).toBe('Dictionary')
    })

    test('showDeprecatedTriggerV2 false and true give the same picker, and the value is never written', async () => {
        const seen: unknown[] = []
        for (const flag of [false, true]) {
            await openPicker('start', { lowLevelAccess: true })
            db.db.showDeprecatedTriggerV2 = flag
            flushSync()
            seen.push(JSON.stringify([...offered()]))
            expect(db.db.showDeprecatedTriggerV2).toBe(flag)
            await unmountAll()
            dropRig()
        }
        expect(seen[0]).toBe(seen[1])
        expect(JSON.parse(String(seen[0])).some(([key]: [string]) => key === 'Deprecated')).toBe(true)
    })

    test('every listed type has a form: no entry is disabled or shows the pending text, and a Low Level type opens its fields', async () => {
        await openPicker('start', { lowLevelAccess: true })
        // One category is open at a time: visit each and check the buttons it shows.
        const seen: HTMLButtonElement[] = []
        for (const header of [...document.querySelectorAll<HTMLElement>('[data-category]')]) {
            if (header.getAttribute('aria-expanded') !== 'true') header.click()
            flushSync()
            seen.push(...document.querySelectorAll<HTMLButtonElement>('button[data-type]'))
        }
        expect(seen.length).toBeGreaterThan(80)
        for (const button of seen) {
            expect(button.disabled, button.dataset.type).toBe(false)
            expect(button.textContent, button.dataset.type).not.toContain(L.studioScriptsEffectPending)
        }
        document.querySelector<HTMLElement>('[data-category="Low Level"]')!.click()
        flushSync()
        document.querySelector<HTMLButtonElement>('button[data-type="v2SendAIprompt"]')!.click()
        flushSync()
        expect(part('studio-scripts-effect-sheet-fields')).not.toBeNull()
    })

    test('the picker refilters when the live flag changes while the sheet is open', async () => {
        await openPicker('start', { lowLevelAccess: false })
        expect(categoryKeys()).not.toContain('Low Level')
        db.db.characters[0].lowLevelAccess = true
        await settle()
        expect(categoryKeys()).toContain('Low Level')
    })

    test('picking a Control type moves to its fields and Save adds the default effect in one step', async () => {
        await openPicker('start')
        document.querySelector<HTMLButtonElement>('button[data-type="v2Comment"]')!.click()
        await settle()
        expect(part('studio-scripts-effect-sheet-title')!.textContent).toBe(L.triggerDesc.v2Comment)
        click('studio-scripts-effect-sheet-save')
        await settle()
        expect(steps(rig)).toBe(1)
        expect((live()[1].effect as Row[]).map((effect) => effect.type)).toEqual(['v2Comment'])
        expect(part('studio-scripts-effect-sheet')).toBeNull()
    })
})
