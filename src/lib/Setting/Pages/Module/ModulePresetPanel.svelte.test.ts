// @vitest-environment jsdom

/**
 * `ModulePresetPanel.svelte` mounted for real over a `$state` database and the real preset writers: the collapsed disclosure,
 * save with the overwrite confirm, apply with its Undo toast, rename, delete with the defaults it clears, the default
 * pickers and the unreadable line. MOCKED: alerts (prompt answers and toasts), the toast host (a spy), the tooltip action.
 * A pass says nothing about the on-device layout.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    alertInput: vi.fn(),
    alertConfirm: vi.fn(),
    alertToast: vi.fn(),
    postUndoToast: vi.fn(),
}))

vi.mock('src/ts/alert', () => ({ alertInput: h.alertInput, alertConfirm: h.alertConfirm, alertToast: h.alertToast }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({ postUndoToast: h.postUndoToast }))
vi.mock('src/ts/gui/tooltip', () => ({ tooltip: () => ({}) }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { ALERT_INPUT_CANCEL } from 'src/ts/alertCancel'
import { DBState } from 'src/ts/stores.svelte'
import ModulePresetPanel from './ModulePresetPanel.svelte'

type Stored = { v: 1, presets: { name: string, modules: string[] }[], defaultMobile?: string, defaultDesktop?: string }

let mounted: ReturnType<typeof mount> | null = null
let target: HTMLElement

function seed(presets: Stored['presets'] = [], defaults: { defaultMobile?: string, defaultDesktop?: string } = {}): void {
    DBState.db.risutaniumModulePresets = { v: 1, presets, ...defaults }
}
const stored = (): Stored => DBState.db.risutaniumModulePresets as Stored

const toggle = (): HTMLButtonElement => target.querySelector('button[aria-expanded]')!
const byLabel = (label: string): HTMLButtonElement | null => target.querySelector(`button[aria-label="${label}"]`)
const buttonText = (text: string): HTMLButtonElement | undefined => Array.from(target.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)
const settle = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
}

async function openPanel(): Promise<void> {
    mounted = mount(ModulePresetPanel, { target })
    flushSync()
    toggle().click()
    flushSync()
}

beforeEach(() => {
    DBState.db = {
        modules: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C', namespace: 'ns-c' }],
        enabledModules: ['a', 'b'],
    } as unknown as Database
    h.alertInput.mockReset()
    h.alertConfirm.mockReset()
    h.alertToast.mockReset()
    h.postUndoToast.mockReset()
    target = document.createElement('div')
    document.body.appendChild(target)
})

afterEach(() => {
    if (mounted) {
        unmount(mounted)
        mounted = null
    }
    target.remove()
    document.body.replaceChildren()
})

describe('ModulePresetPanel', () => {
    test('the disclosure is closed by default and toggles aria-expanded', () => {
        mounted = mount(ModulePresetPanel, { target })
        flushSync()
        expect(toggle().getAttribute('aria-expanded')).toBe('false')
        expect(target.textContent).toContain(language.modulePresets)
        expect(target.textContent).not.toContain(language.modulePresetsEmpty)
        toggle().click()
        flushSync()
        expect(toggle().getAttribute('aria-expanded')).toBe('true')
        expect(target.textContent).toContain(language.modulePresetsEmpty)
        expect(target.textContent).toContain(language.modulePresetSaveCurrent)
    })

    test('save stores the enabled set and a taken name asks before overwriting', async () => {
        await openPanel()
        h.alertInput.mockResolvedValue('Lean')
        buttonText(language.modulePresetSaveCurrent)!.click()
        await settle()
        expect(stored().presets).toEqual([{ name: 'Lean', modules: ['a', 'b'] }])
        expect(h.alertToast).toHaveBeenCalledWith(language.modulePresetSaved('Lean'))

        DBState.db.enabledModules = ['c']
        h.alertInput.mockResolvedValue('lean')
        h.alertConfirm.mockResolvedValue(false)
        buttonText(language.modulePresetSaveCurrent)!.click()
        await settle()
        expect(h.alertConfirm).toHaveBeenCalledWith(language.modulePresetOverwriteConfirm('Lean'))
        expect(stored().presets).toEqual([{ name: 'Lean', modules: ['a', 'b'] }])

        h.alertConfirm.mockResolvedValue(true)
        buttonText(language.modulePresetSaveCurrent)!.click()
        await settle()
        expect(stored().presets).toEqual([{ name: 'Lean', modules: ['c'] }])
    })

    test('a cancelled name prompt saves nothing', async () => {
        await openPanel()
        h.alertInput.mockResolvedValue(ALERT_INPUT_CANCEL)
        buttonText(language.modulePresetSaveCurrent)!.click()
        await settle()
        expect(DBState.db.risutaniumModulePresets).toBeUndefined()
        expect(h.alertToast).not.toHaveBeenCalled()
    })

    test('apply replaces the set, counts uninstalled refs and posts an Undo that refuses once the set changed', async () => {
        seed([{ name: 'Lean', modules: ['ns-c', 'ghost'] }])
        await openPanel()
        byLabel(language.modulePresetApplyLabel('Lean'))!.click()
        flushSync()
        expect(DBState.db.enabledModules).toEqual(['ns-c'])
        expect(h.postUndoToast).toHaveBeenCalledTimes(1)
        const toast = h.postUndoToast.mock.calls[0][0]
        expect(toast.text).toBe(language.modulePresetApplied('Lean', 1))
        expect(toast.actionLabel).toBe(language.uiCommon.undo)
        DBState.db.enabledModules = ['a']
        expect(await toast.action.run()).toEqual({ ok: false, text: language.modulePresetUndoRefused })
        expect(DBState.db.enabledModules).toEqual(['a'])

        DBState.db.enabledModules = ['a', 'b']
        byLabel(language.modulePresetApplyLabel('Lean'))!.click()
        const second = h.postUndoToast.mock.calls[1][0]
        expect(await second.action.run()).toEqual({ ok: true, text: language.modulePresetUndone })
        expect(DBState.db.enabledModules).toEqual(['a', 'b'])
    })

    test('applying a preset that already matches posts no Undo', async () => {
        seed([{ name: 'Same', modules: ['b', 'a'] }])
        await openPanel()
        const before = DBState.db.enabledModules
        byLabel(language.modulePresetApplyLabel('Same'))!.click()
        flushSync()
        expect(h.postUndoToast).not.toHaveBeenCalled()
        expect(h.alertToast).toHaveBeenCalledWith(language.modulePresetAlreadyOn('Same', 0))
        expect(DBState.db.enabledModules).toBe(before)
    })

    test('rename moves the defaults with it and refuses a taken name', async () => {
        seed([{ name: 'Lean', modules: ['a'] }, { name: 'Full', modules: ['a', 'b'] }], { defaultMobile: 'Lean', defaultDesktop: 'Lean' })
        await openPanel()
        h.alertInput.mockResolvedValue('full')
        byLabel(language.modulePresetRenameLabel('Lean'))!.click()
        await settle()
        expect(h.alertToast).toHaveBeenCalledWith(language.modulePresetNameTaken('full'))
        expect(stored().presets[0].name).toBe('Lean')

        h.alertInput.mockResolvedValue('Slim')
        byLabel(language.modulePresetRenameLabel('Lean'))!.click()
        await settle()
        expect(stored().presets[0].name).toBe('Slim')
        expect(stored().defaultMobile).toBe('Slim')
        expect(stored().defaultDesktop).toBe('Slim')
    })

    test('delete confirm names the defaults it clears and deleting clears them', async () => {
        seed([{ name: 'Lean', modules: ['a'] }, { name: 'Full', modules: ['b'] }], { defaultMobile: 'Lean', defaultDesktop: 'Full' })
        await openPanel()
        h.alertConfirm.mockResolvedValue(false)
        byLabel(language.modulePresetDeleteLabel('Lean'))!.click()
        await settle()
        expect(h.alertConfirm).toHaveBeenLastCalledWith(language.modulePresetDeleteConfirm('Lean', true, false))
        expect(language.modulePresetDeleteConfirm('Lean', true, false)).toContain(language.modulePresetPhoneDefault.toLowerCase())
        expect(stored().presets).toHaveLength(2)

        h.alertConfirm.mockResolvedValue(true)
        byLabel(language.modulePresetDeleteLabel('Lean'))!.click()
        await settle()
        expect(stored().presets).toEqual([{ name: 'Full', modules: ['b'] }])
        expect(stored().defaultMobile).toBeUndefined()
        expect(stored().defaultDesktop).toBe('Full')
    })

    test('the default pickers set a preset and None clears it', async () => {
        seed([{ name: 'Lean', modules: ['a'] }])
        await openPanel()
        const selects = target.querySelectorAll('select')
        expect(selects).toHaveLength(2)
        expect(selects[0].value).toBe('')
        selects[0].value = 'Lean'
        selects[0].dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(stored().defaultMobile).toBe('Lean')
        expect(stored().defaultDesktop).toBeUndefined()
        expect(target.textContent).toContain(language.modulePresetPhoneDefault)
        expect(target.textContent).toContain(language.modulePresetsHint)

        selects[0].value = ''
        selects[0].dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(stored().defaultMobile).toBeUndefined()
    })

    test('an unreadable value shows one line, offers no write control and is kept as is', async () => {
        const unreadable = { v: 2, presets: 'x' }
        DBState.db.risutaniumModulePresets = unreadable
        await openPanel()
        expect(target.textContent).toContain(language.modulePresetsUnreadable)
        expect(target.querySelectorAll('button')).toHaveLength(1)
        expect(target.querySelectorAll('select')).toHaveLength(0)
        expect(DBState.db.risutaniumModulePresets).toEqual(unreadable)
    })

    test('the hint states that the default replaces the enabled set', () => {
        expect(language.modulePresetsHint).toContain('turns off all others')
    })
})
