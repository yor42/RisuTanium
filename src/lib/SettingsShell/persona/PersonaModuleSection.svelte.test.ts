// @vitest-environment jsdom

/**
 * The persona editor's module section over the real `personaModuleSets` writers and a real `$state` store.
 * Feature acceptance (no pre-fix form). MOCKED: `stores.svelte` (DBState is a real `$state` object) and the toast host
 * (calls are recorded). The section, `CheckInput` and the writers are real.
 */
import 'src/ts/polyfill'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../ts/storage/database.svelte'

vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('../../../ts/stores.svelte')
})
vi.mock('../../../ts/toast/toastHost.svelte', () => ({ postToast: vi.fn(), postUndoToast: vi.fn() }))

import { language } from '../../../lang'
import { PERSONA_SET_REFS_MAX } from '../../../ts/process/personaModuleSets'
import { DBState } from '../../../ts/stores.svelte'
import { postToast } from '../../../ts/toast/toastHost.svelte'
import Section from './PersonaModuleSection.svelte'

const mounted: Array<ReturnType<typeof mount>> = []

type Row = { id: string, name: string, namespace?: string }

function row(id: string, extra: Partial<Row> = {}): Row {
    return { id, name: `name-${id}`, ...extra }
}

function seed(modules: Row[], sets: unknown, personaId = 'p'): void {
    DBState.db = {
        personas: [{ id: personaId, name: 'P', icon: '', personaPrompt: '', note: '' }, { id: 'q', name: 'Q', icon: '', personaPrompt: '', note: '' }],
        selectedPersona: 0,
        modules,
        ...(sets === undefined ? {} : { risutaniumPersonaModules: sets }),
    } as unknown as Database
}

function mountSection(personaId = 'p'): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(Section, { target, props: { personaId } }))
    flushSync()
    return target
}

function disclosure(target: HTMLElement): HTMLButtonElement {
    return target.querySelector<HTMLButtonElement>('button[aria-expanded]')!
}

function expand(target: HTMLElement): void {
    disclosure(target).click()
    flushSync()
}

function boxes(target: HTMLElement): HTMLInputElement[] {
    return Array.from(target.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
}

function box(target: HTMLElement, name: string): HTMLInputElement {
    const found = boxes(target).find((input) => input.getAttribute('aria-label') === name)
    if (!found) throw new Error(`no checkbox ${name}`)
    return found
}

beforeEach(() => {
    vi.mocked(postToast).mockClear()
})

afterEach(async () => {
    for (const app of mounted.splice(0)) {
        await unmount(app)
    }
    document.body.innerHTML = ''
})

describe('PersonaModuleSection (T21)', () => {
    test('collapsed by default: a disclosure button with aria-expanded and aria-controls, the count, no checklist', () => {
        seed([row('m1'), row('m2')], { v: 1, sets: [{ persona: 'p', modules: ['m1'] }] })
        const target = mountSection()
        expect(target.querySelector('[data-part="settings-persona-modules"]')).not.toBeNull()
        const button = disclosure(target)
        expect(button.getAttribute('aria-expanded')).toBe('false')
        expect(button.textContent).toContain(language.settingsShellPersonaModules)
        expect(button.textContent).toContain(language.settingsShellPersonaModulesOn(1))
        expect(boxes(target)).toHaveLength(0)
        expand(target)
        expect(button.getAttribute('aria-expanded')).toBe('true')
        expect(document.getElementById(button.getAttribute('aria-controls')!)).not.toBeNull()
        expect(target.textContent).toContain(language.settingsShellPersonaModulesHint)
    })

    test('one checkbox per module row, checked from this persona\'s set only', () => {
        seed([row('m1'), row('m2'), row('m3')], { v: 1, sets: [{ persona: 'p', modules: ['m1'] }, { persona: 'q', modules: ['m2'] }] })
        const target = mountSection()
        expand(target)
        expect(boxes(target)).toHaveLength(3)
        expect(box(target, 'name-m1').checked).toBe(true)
        expect(box(target, 'name-m2').checked).toBe(false)
        expect(box(target, 'name-m3').checked).toBe(false)
        expect(target.querySelector('li')?.firstElementChild?.className).toContain('min-h-11')
    })

    test('a checked namespace ref checks every row of that namespace', () => {
        seed([row('m1', { namespace: 'ns' }), row('m2', { namespace: 'ns' }), row('m3')], { v: 1, sets: [{ persona: 'p', modules: ['ns'] }] })
        const target = mountSection()
        expand(target)
        expect(boxes(target).map((input) => input.checked)).toEqual([true, true, false])
    })

    test('checking writes the canonical value; unchecking the last ref drops the entry', () => {
        seed([row('m1'), row('m2')], undefined)
        const target = mountSection()
        expand(target)
        box(target, 'name-m2').click()
        flushSync()
        box(target, 'name-m1').click()
        flushSync()
        expect(JSON.parse(JSON.stringify(DBState.db.risutaniumPersonaModules))).toEqual({ v: 1, sets: [{ persona: 'p', modules: ['m1', 'm2'] }] })
        expect(target.textContent).toContain(language.settingsShellPersonaModulesOn(2))
        box(target, 'name-m1').click()
        flushSync()
        box(target, 'name-m2').click()
        flushSync()
        expect(JSON.parse(JSON.stringify(DBState.db.risutaniumPersonaModules))).toEqual({ v: 1, sets: [] })
    })

    test('M43: a toggle writes the set of the persona the section was given, not the first persona', () => {
        seed([row('m1')], { v: 1, sets: [{ persona: 'p', modules: ['m1'] }] })
        const target = mountSection('q')
        expand(target)
        expect(box(target, 'name-m1').checked).toBe(false)
        box(target, 'name-m1').click()
        flushSync()
        expect(JSON.parse(JSON.stringify(DBState.db.risutaniumPersonaModules))).toEqual({ v: 1, sets: [{ persona: 'p', modules: ['m1'] }, { persona: 'q', modules: ['m1'] }] })
    })

    test('M18: unchecking a module matched by a namespace ref removes that ref', () => {
        seed([row('m1', { namespace: 'ns' }), row('m2', { namespace: 'ns' })], { v: 1, sets: [{ persona: 'p', modules: ['ns', 'zz'] }] })
        const target = mountSection()
        expand(target)
        box(target, 'name-m1').click()
        flushSync()
        expect(JSON.parse(JSON.stringify(DBState.db.risutaniumPersonaModules))).toEqual({ v: 1, sets: [{ persona: 'p', modules: ['zz'] }] })
        expect(boxes(target).map((input) => input.checked)).toEqual([false, false])
    })

    test('M23: refs that match a row (a stub keeps its id) are installed; the not-installed line counts the rest and is hidden at 0', () => {
        seed([row('m1')], { v: 1, sets: [{ persona: 'p', modules: ['gone-1', 'gone-2', 'm1'] }] })
        const target = mountSection()
        expand(target)
        expect(target.textContent).toContain(language.settingsShellPersonaModulesMissing(2))
        seed([row('m1')], { v: 1, sets: [{ persona: 'p', modules: ['m1'] }] })
        const clean = mountSection()
        expand(clean)
        expect(clean.textContent).not.toContain(language.settingsShellPersonaModulesMissing(1))
        expect(clean.textContent).not.toContain(language.settingsShellPersonaModulesMissing(2))
    })

    test('the disclosure count is the installed modules the set turns on, not the stored refs', () => {
        seed([row('m1')], { v: 1, sets: [{ persona: 'p', modules: ['gone-1', 'gone-2', 'm1'] }] })
        const text = disclosure(mountSection()).textContent ?? ''
        expect(text).toContain(language.settingsShellPersonaModulesOn(1))
        expect(text).not.toContain(language.settingsShellPersonaModulesOn(3))
    })

    test('M24: an unreadable value shows the notice, no checklist, and is never written', () => {
        const stored = { v: 2, sets: [] }
        seed([row('m1')], stored)
        const target = mountSection()
        expect(target.textContent).not.toContain(language.settingsShellPersonaModulesOn(0))
        expand(target)
        expect(target.textContent).toContain(language.settingsShellPersonaModulesUnreadable)
        expect(boxes(target)).toHaveLength(0)
        expect(JSON.stringify(DBState.db.risutaniumPersonaModules)).toBe(JSON.stringify(stored))
    })

    test('the search field appears from 8 modules and filters by name, ignoring case', () => {
        seed(Array.from({ length: 7 }, (_, i) => row(`m${i}`)), undefined)
        const seven = mountSection()
        expand(seven)
        expect(seven.querySelector('input[type="text"]')).toBeNull()
        seed(Array.from({ length: 8 }, (_, i) => row(`m${i}`, i === 3 ? { name: 'Zed Module' } : {})), undefined)
        const target = mountSection()
        expand(target)
        const field = target.querySelector<HTMLInputElement>('input[type="text"]')!
        expect(field.getAttribute('aria-label')).toBe(language.settingsShellPersonaModulesSearch)
        field.value = 'zE'
        field.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        expect(boxes(target)).toHaveLength(1)
        expect(boxes(target)[0].getAttribute('aria-label')).toBe('Zed Module')
    })

    test('a full set refuses another module with the limit toast and leaves the value identical', () => {
        const modules = Array.from({ length: PERSONA_SET_REFS_MAX }, (_, i) => `r${i}`).sort()
        const stored = { v: 1, sets: [{ persona: 'p', modules }] }
        seed([row('extra')], stored)
        const target = mountSection()
        expand(target)
        box(target, 'name-extra').click()
        flushSync()
        expect(postToast).toHaveBeenCalledWith(expect.objectContaining({ text: language.settingsShellPersonaModulesTooMany }))
        expect((DBState.db.risutaniumPersonaModules as typeof stored).sets[0].modules).toHaveLength(PERSONA_SET_REFS_MAX)
        expect(box(target, 'name-extra').checked).toBe(false)
    })
})
