// @vitest-environment jsdom
/** #1112 field help under each field, described; #1113 focused field revealed above the keyboard. */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ count: 0, width: 600 }))
const db = $state({ db: { characters: [], modules: [], showDeprecatedTriggerV1: false } }) as LiveDb
const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
const stores = { MobileGUI: writable(false), settingsOpen: writable(false), ReloadGUIPointer: writable(0), CharConfigSubMenu: writable(0), SettingsMenuIndex: writable(-1), botMakerMode: writable(false), sideBarStore: writable(false), frozenSaveKeysStore: writable([]) }

// Getters: the statically imported modules are evaluated before these consts are initialised.
vi.mock('../../ts/stores.svelte', () => ({
    get DBState() { return db },
    get popUpEditorStore() { return popUpEditorStore },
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
vi.mock('../../ts/process/triggers', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return helpers.lightTriggersMock()
})
vi.mock('../../lang', async () => {
    const english = await import('../../lang/en')
    return { language: english.languageEnglish }
})

import { languageEnglish } from '../../lang/en'
import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { EFFECT_CATEGORIES, V2_EFFECT_SPECS } from '../../ts/studio/edit/triggerV2Specs'
import { resetToastHostForTests } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { revealDelta, watchFieldReveal } from './StudioTriggerEffectSheet.svelte'
import { A, charWith, click, dropRig, listBytes, makeRig, mountForm, part, parts, settle, steps, typeInto, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
let rig: Rig
const live = (): Row[] => db.db.characters[0].triggerscript as Row[]
const bytes = (): string => listBytes(db)
const effectsOf = (): Row[] => live()[1].effect as Row[]
const sheet = (): HTMLElement | null => part('studio-scripts-effect-sheet')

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

async function start(effects: unknown[]): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: [HEADER(), { ...EVENT('E1', effects), type: 'start' }, { ...EVENT('E2'), type: 'start' }] })], [], h)
    await mountForm(rig)
    parts('studio-scripts-event-row')[0].click()
    flushSync()
    await settle()
}

const effectMenu = (index: number): HTMLElement => document.querySelector<HTMLElement>(`[data-part="studio-scripts-effect-menu"][data-index="${index}"]`)!

async function menuAction(index: number, action: string): Promise<void> {
    effectMenu(index).click()
    await settle()
    document.querySelector<HTMLButtonElement>(`[data-menu="effect"] [data-action="${action}"]`)!.click()
    await settle()
}

async function pickType(type: string): Promise<void> {
    const category = EFFECT_CATEGORIES.find((entry) => (entry.types as readonly string[]).includes(type))!.key
    await vi.waitFor(() => { flushSync(); expect(document.querySelector(`[data-category="${category}"]`)).not.toBeNull() })
    const header = document.querySelector<HTMLElement>(`[data-category="${category}"]`)!
    if (header.getAttribute('aria-expanded') !== 'true') {
        header.click()
        await settle()
    }
    await vi.waitFor(() => { flushSync(); expect(document.querySelector(`button[data-type="${type}"]`)).not.toBeNull() })
    document.querySelector<HTMLButtonElement>(`button[data-type="${type}"]`)!.click()
    await settle()
}


const field = (key: string): HTMLElement => document.querySelector<HTMLElement>(`[data-part="studio-scripts-field"][data-field="${key}"]`)!

const WITH_HELP = [...V2_EFFECT_SPECS.entries()].flatMap(([type, spec]) => spec.fields.filter((entry) => entry.help !== undefined).map((entry) => [type, entry.key, entry.help as string] as const))
const WITHOUT_HELP = [...V2_EFFECT_SPECS.entries()].flatMap(([type, spec]) => spec.fields.filter((entry) => entry.help === undefined).map((entry) => [type, entry.key] as const))

describe('#1112 the effect field help', () => {
    test('guard: the specs that name a help are found', () => {
        expect(WITH_HELP.map(([type]) => type)).toEqual(expect.arrayContaining(['v2Calculate', 'v2GetAlertSelect']))
    })

    test.each(WITH_HELP.map((row) => [...row]))('regression reproducer: %s field %s shows its classic help under it, described', async (type, key, helpKey) => {
        await start([])
        click('studio-scripts-effect-add')
        await pickType(type)
        const holder = field(key)
        const expected = (languageEnglish.help as Record<string, string>)[helpKey]
        expect(expected).toBeTruthy()
        const helpId = holder.getAttribute('aria-describedby')
        expect(helpId).toBeTruthy()
        const help = document.getElementById(helpId as string)
        expect(help).not.toBeNull()
        expect(holder.contains(help)).toBe(true)
        expect(help?.textContent).toBe(expected)
        expect(holder.getAttribute('role')).toBe('group')
        expect(document.getElementById(holder.getAttribute('aria-labelledby') as string)).not.toBeNull()
    })

    test.each(WITHOUT_HELP.slice(0, 30).map((row) => [...row]))('guard (passes before and after): %s field %s has no help text', async (type, key) => {
        await start([])
        click('studio-scripts-effect-add')
        await pickType(type)
        expect(field(key).getAttribute('aria-describedby')).toBeNull()
        expect(field(key).querySelector('p')).toBeNull()
    })
})

const box = (top: number, bottom: number) => ({ top, bottom })

describe('#1113 revealDelta', () => {
    const panel = box(100, 545)
    const viewport = { top: 0, height: 445 }

    test('a field already visible does not move the sheet', () => {
        expect(revealDelta(box(150, 194), panel, viewport)).toBe(0)
    })

    test('a field below the keyboard edge scrolls down by what is hidden plus the margin', () => {
        expect(revealDelta(box(412, 456), panel, viewport)).toBe(456 - 437)
    })

    test('a tall field scrolls only until its bottom clears the keyboard edge', () => {
        expect(revealDelta(box(120, 470), box(100, 600), viewport)).toBe(470 - 437)
    })

    test('a field above the visible top scrolls up', () => {
        expect(revealDelta(box(30, 60), box(40, 545), viewport)).toBeLessThan(0)
    })
})

describe('#1113 watchFieldReveal', () => {
    function build(viewport: { top: number; height: number }) {
        const panelEl = document.createElement('div')
        const input = document.createElement('input')
        panelEl.append(input)
        document.body.append(panelEl)
        panelEl.getBoundingClientRect = () => ({ top: 100, bottom: 545 }) as DOMRect
        input.getBoundingClientRect = () => ({ top: 412, bottom: 456 }) as DOMRect
        const listeners = new Set<() => void>()
        const port = { read: () => viewport, subscribe: (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb) } } }
        const stop = watchFieldReveal(panelEl, port)
        return { panelEl, input, listeners, stop }
    }
    afterEach(() => { document.body.innerHTML = '' })

    test('focus with the keyboard up scrolls the panel; a viewport change after focus does too', () => {
        const r = build({ top: 0, height: 445 })
        r.input.focus()
        expect(r.panelEl.scrollTop).toBe(456 - 437)
        r.panelEl.scrollTop = 0
        for (const cb of r.listeners) cb()
        expect(r.panelEl.scrollTop).toBe(456 - 437)
        r.stop()
        expect(r.listeners.size).toBe(0)
    })

    test('guard: a field already visible leaves the scroll alone', () => {
        const r = build({ top: 0, height: 700 })
        r.input.focus()
        expect(r.panelEl.scrollTop).toBe(0)
        r.stop()
    })
})

describe('#1122 the pinned actions row', () => {
    test.each(['picker', 'fields'])('regression reproducer: Cancel (and Save) sit outside the scrolling body in the %s phase', async (phase) => {
        await start([])
        click('studio-scripts-effect-add')
        if (phase === 'fields') await pickType('v2Calculate')
        const body = part('studio-scripts-effect-sheet-body')!
        const actions = part('studio-scripts-effect-sheet-actions')!
        const cancel = part('studio-scripts-effect-sheet-cancel')!
        expect(body).not.toBeNull()
        expect(actions.contains(cancel)).toBe(true)
        expect(body.contains(actions)).toBe(false)
        expect(sheet()!.contains(body) && sheet()!.contains(actions)).toBe(true)
        expect(body.className).toContain('overflow-y-auto')
        expect(sheet()!.className).not.toContain('overflow-y-auto')
        if (phase === 'fields') expect(body.contains(part('studio-scripts-effect-sheet-fields'))).toBe(true)
    })
})
