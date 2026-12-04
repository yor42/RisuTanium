// @vitest-environment jsdom
/**
 * The scripts form's code fields name the hint that explains them: the Lua textarea is described by the low-level status
 * line and the CharacterJS textarea by its note, so a screen reader announces them with the field. Regression reproducer:
 * each cell fails when the form stops passing `describedby` to the field or the hint loses its id.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMacroIndex } from '../../ts/studio/longText/macroIndex'
import { setMacroIndexForTests } from '../../ts/studio/longText/macroIndexService'
import { setTokenCounterForTests } from '../../ts/studio/longText/tokenService'

const h = vi.hoisted(() => ({ count: 0 }))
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
vi.mock('../../lang', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})

import { LUA_ROW } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { charWith, dropRig, makeRig, mountForm, part, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

let rig: Rig

async function start(list: unknown, over: Record<string, unknown> = {}): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list, ...over })], [], h)
    await mountForm(rig)
}

// The elements a field's `aria-describedby` points at; an id that resolves to nothing shows as null.
function described(area: HTMLTextAreaElement): (HTMLElement | null)[] {
    const ids = (area.getAttribute('aria-describedby') ?? '').split(' ').filter((id) => id !== '')
    return ids.map((id) => document.getElementById(id))
}

beforeEach(() => {
    setStudioEnabled(true)
    setMacroIndexForTests(createMacroIndex([]))
    setTokenCounterForTests({ request: async (_key, text) => ({ kind: 'app-count', count: text.length, tokenizer: 'o200k_base', model: 'M' }) })
})

afterEach(async () => {
    await unmountAll()
    setTokenCounterForTests(null)
    setMacroIndexForTests(null)
    dropRig()
    setStudioEnabled(false)
})

describe('the scripts form code fields name their hint', () => {
    test('the Lua textarea is described by the low-level status line', async () => {
        await start([{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 'x = 1' }] }])
        const area = part('studio-scripts-lua') as HTMLTextAreaElement
        const status = part('studio-scripts-lowlevel')!.querySelector('p')
        expect(status).not.toBeNull()
        const targets = described(area)
        expect(targets).not.toContain(null)
        expect(targets).toContain(status)
        expect(status!.textContent).toContain('studioScriptsLowLevel')
    })

    test('the CharacterJS textarea is described by its note', async () => {
        await start([], { virtualscript: 'var a = 1' })
        const area = part('studio-scripts-charjs') as HTMLTextAreaElement
        const targets = described(area)
        expect(targets.length).toBeGreaterThan(0)
        expect(targets).not.toContain(null)
        expect(targets[targets.length - 1]!.textContent).toContain('studioScriptsCharjsNote')
    })
})
