// @vitest-environment jsdom

/**
 * The persona module checklist with 200 modules: only the rows near the view are in the page, a search still covers the
 * whole list, and a refused write still rebuilds the checkboxes. The REAL section and writers over a `$state` store;
 * layout is faked the way the other window tests do. "regression reproducer:" titles fail against the checklist that
 * mounted every row; "guard:" titles hold what it already did.
 */
import 'src/ts/polyfill'
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Database } from '../../../ts/storage/database.svelte'

vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('../../../ts/stores.svelte')
})
vi.mock('../../../ts/toast/toastHost.svelte', () => ({ postToast: vi.fn(), postUndoToast: vi.fn() }))

import { PERSONA_SET_REFS_MAX } from '../../../ts/process/personaModuleSets'
import { DBState } from '../../../ts/stores.svelte'
import { postToast } from '../../../ts/toast/toastHost.svelte'
import { setWindowGeometryForTests } from '../../../ts/windowing/windowHost.svelte'
import Section from './PersonaModuleSection.svelte'

const COUNT = 200
let bandShift = 0
const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

async function scrollTo(px: number): Promise<void> {
    bandShift = px
    window.dispatchEvent(new Event('scroll'))
    await settle()
}

async function open(modules: string[] = []): Promise<HTMLElement> {
    DBState.db = {
        personas: [{ id: 'p', name: 'P', icon: '', personaPrompt: '', note: '' }],
        selectedPersona: 0,
        modules: Array.from({ length: COUNT }, (_, index) => ({ id: `m${index}`, name: `Module ${index}` })),
        risutaniumPersonaModules: { v: 1, sets: modules.length > 0 ? [{ persona: 'p', modules }] : [] },
    } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(Section, { target, props: { personaId: 'p' } }))
    flushSync()
    target.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click()
    await settle()
    return target
}

const boxes = (target: HTMLElement) => Array.from(target.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
const names = (target: HTMLElement) => boxes(target).map((box) => box.getAttribute('aria-label'))

beforeEach(() => {
    bandShift = 0
    vi.mocked(postToast).mockClear()
    setWindowGeometryForTests({
        rectOf: () => ({ top: -bandShift, height: 600 }),
        viewport: () => 600,
        scrollBy: () => {},
        schedule: (callback) => { callback(); return () => {} },
    })
})

afterEach(async () => {
    for (const app of mounted.splice(0)) await unmount(app)
    document.body.innerHTML = ''
    setWindowGeometryForTests(undefined)
})

test('regression reproducer: 200 modules mount only the rows near the view, in list order, and say their place', async () => {
    const target = await open()
    expect(boxes(target).length).toBeGreaterThan(0)
    expect(boxes(target).length).toBeLessThan(60)
    expect(names(target)).toEqual(names(target).map((_, index) => `Module ${index}`))
    const item = boxes(target)[1].closest('li')!
    expect(item.getAttribute('aria-posinset')).toBe('2')
    expect(item.getAttribute('aria-setsize')).toBe(String(COUNT))
})

test('regression reproducer: scrolling mounts the rows there; a checked row is still checked after leaving the page', async () => {
    const target = await open(['m0', 'm150'])
    await scrollTo(150 * 44)
    expect(names(target)).toContain('Module 150')
    expect(names(target)).not.toContain('Module 0')
    expect(boxes(target).filter((box) => box.checked).map((box) => box.getAttribute('aria-label'))).toEqual(['Module 150'])
    await scrollTo(0)
    expect(boxes(target)[0].checked).toBe(true)
})

test('guard: a search finds modules that were not mounted, ignoring case and outer spaces, and a check writes the found one', async () => {
    const target = await open()
    const search = target.querySelector<HTMLInputElement>('input[type="text"]')!
    search.value = '  mODULE 19 '
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(names(target)).toEqual(['Module 19', ...Array.from({ length: 10 }, (_, index) => `Module 19${index}`)])
    boxes(target).at(-1)!.click()
    await settle()
    expect(JSON.parse(JSON.stringify(DBState.db.risutaniumPersonaModules))).toEqual({ v: 1, sets: [{ persona: 'p', modules: ['m199'] }] })
})

test('guard: a refused write rebuilds the rows far down the list, so no box keeps a state that is not stored', async () => {
    const target = await open(Array.from({ length: PERSONA_SET_REFS_MAX }, (_, index) => `gone-${index}`))
    await scrollTo(150 * 44)
    const box = boxes(target).find((entry) => entry.getAttribute('aria-label') === 'Module 150')!
    box.click()
    await settle()
    expect(postToast).toHaveBeenCalledTimes(1)
    const rebuilt = boxes(target).find((entry) => entry.getAttribute('aria-label') === 'Module 150')!
    expect(rebuilt).not.toBe(box)
    expect(rebuilt.checked).toBe(false)
})
