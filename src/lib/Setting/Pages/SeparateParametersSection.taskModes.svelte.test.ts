// @vitest-environment jsdom

/**
 * #929 S2: the classic Separate Parameters section is four rows (Same as main / Own) written through `setTaskMode`, an editor
 * only for a task that reads Own, the container's other keys while any task is Own, and the by-model note. The REAL section is
 * mounted with its real Accordion and SegmentedControl; the block editor is a marker that records its `paramKey`.
 *
 * Titles: `reproducer` fails on the pre-change base for the stated defect; `new-behaviour` fails there because the control it
 * drives does not exist; `guard` passes before and after.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { mainValuesAsBlock, setTaskMode } from 'src/ts/storage/taskParameterModes'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as Record<string, unknown> })
    return { DBState: state, selIdState: { selId: 0 } } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/lib/Others/AllSeperateParameters.svelte', () => ({
    default: ($$anchor: Comment, props: { paramKey: string }) => {
        const marker = document.createElement('i')
        marker.setAttribute('data-editor', props.paramKey)
        $$anchor.before(marker)
    },
}))

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import SeparateParametersSection from './SeparateParametersSection.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

const ROWS = ['longTermMemory', 'emotionImage', 'translator', 'others'] as const
const TASK_LABELS: Record<string, string> = { memory: language.longTermMemory, emotion: language.emotionImage, translate: language.translator, otherAx: language.others }

function blocks(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { memory: { temperature: 1 }, emotion: {}, translate: {}, otherAx: {}, overrides: {}, ...extra }
}

function database(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { seperateParametersEnabled: false, seperateParameters: blocks(), temperature: 70, top_k: 40, thinkingTokens: null, ...extra }
}

function mountWith(db: Record<string, unknown>): HTMLElement {
    DBState.db = db as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(SeparateParametersSection, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

function accordionHeaders(root: HTMLElement): HTMLButtonElement[] {
    return Array.from(root.querySelectorAll('button')).filter((b) => !b.hasAttribute('data-segment-btn'))
}

/** Opens the outer section if closed, then every inner accordion that is rendered, so each editor marker is in the document. */
function openAll(root: HTMLElement) {
    const outer = accordionHeaders(root).find((b) => b.textContent?.trim() === language.seperateParameters)
    if (!outer) throw new Error('no section header')
    if (!root.querySelector('[role="group"]')) {
        outer.click()
        flushSync()
    }
    for (const header of accordionHeaders(root)) {
        if (header !== outer) header.click()
    }
    flushSync()
}

function editors(root: HTMLElement): string[] {
    return Array.from(root.querySelectorAll('[data-editor]')).map((e) => e.getAttribute('data-editor') ?? '')
}

function row(root: HTMLElement, label: string): HTMLElement {
    const group = Array.from(root.querySelectorAll('[role="group"]')).find((g) => g.getAttribute('aria-label') === label)
    if (!(group instanceof HTMLElement)) throw new Error('no row ' + label)
    return group
}

function segment(root: HTMLElement, label: string, text: string): HTMLButtonElement {
    const button = Array.from(row(root, label).querySelectorAll('button')).find((b) => b.textContent?.trim() === text)
    if (!(button instanceof HTMLButtonElement)) throw new Error('no segment ' + text)
    return button
}

function active(root: HTMLElement, label: string): string {
    const button = Array.from(row(root, label).querySelectorAll('button')).find((b) => b.classList.contains('segmented-btn-active'))
    return button?.textContent?.trim() ?? ''
}

function click(button: HTMLElement) {
    button.click()
    flushSync()
}

function dbOf(): Record<string, unknown> {
    return DBState.db as unknown as Record<string, unknown>
}

function container(): Record<string, unknown> {
    return dbOf().seperateParameters as Record<string, unknown>
}

beforeEach(() => {
    DBState.db = {} as unknown as Database
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('S2 rows and editors follow the task modes', () => {
    test('reproducer S2-R1: a mix (memory Own, rest Same) renders only the memory editor and the other container keys', () => {
        const db = database()
        setTaskMode(db as never, 'memory', 'own')
        const root = mountWith(db)
        openAll(root)

        expect(editors(root)).toEqual(['memory', 'overrides'])
    })

    test('new-behaviour S2-N1: four rows in task order read the effective modes; legacy flag on reads all Own, off all Same', () => {
        const on = mountWith(database({ seperateParametersEnabled: true }))
        openAll(on)
        const groups = Array.from(on.querySelectorAll('[role="group"]')).map((g) => g.getAttribute('aria-label'))
        expect(groups).toEqual(ROWS.map((key) => language[key]))
        for (const label of groups) expect(active(on, label ?? '')).toBe(language.taskParamModes.own)

        const off = mountWith(database({ seperateParametersEnabled: false }))
        openAll(off)
        for (const label of ROWS.map((key) => language[key])) expect(active(off, label)).toBe(language.taskParamModes.sameAsMain)
        expect(editors(off)).toEqual([])
    })

    test('new-behaviour S2-N1 variant: a task that reads Own with a missing or non-object block shows no editor', () => {
        const root = mountWith(database({ seperateParametersEnabled: true, seperateParameters: { memory: { temperature: 1 }, emotion: 'x', overrides: {} } }))
        openAll(root)

        expect(editors(root)).toEqual(['memory', 'overrides'])
    })

    test('new-behaviour S2-N2: Same to Own on an empty block copies the main values into a new block and sets the flag', () => {
        const root = mountWith(database())
        openAll(root)
        const before = container()
        const emotion = before.emotion
        const overrides = before.overrides

        click(segment(root, TASK_LABELS.translate, language.taskParamModes.own))

        const block = container().translate as Record<string, unknown>
        expect(block).toEqual({ temperature: 70, top_k: 40, thinking_tokens: null })
        expect(Object.hasOwn(block, 'top_p')).toBe(false)
        expect(block).toEqual(mainValuesAsBlock(dbOf() as never, 'working'))
        expect(container().emotion).toBe(emotion)
        expect(container().overrides).toBe(overrides)
        expect(container().memory).toEqual({ temperature: 1 })
        expect(dbOf().seperateParametersEnabled).toBe(true)
        expect(container().taskModes).toEqual({ memory: 'same', emotion: 'same', translate: 'own', otherAx: 'same' })
    })

    test('new-behaviour S2-N3: Same to Own keeps a non-empty block', () => {
        const root = mountWith(database())
        openAll(root)

        click(segment(root, TASK_LABELS.memory, language.taskParamModes.own))

        expect(container().memory).toEqual({ temperature: 1 })
    })

    test('new-behaviour S2-N4: Own to Same (last) to Own flips the flag, keeps the block and hides the other keys while all Same', () => {
        const root = mountWith(database())
        openAll(root)
        click(segment(root, TASK_LABELS.memory, language.taskParamModes.own))
        expect(dbOf().seperateParametersEnabled).toBe(true)

        click(segment(root, TASK_LABELS.memory, language.taskParamModes.sameAsMain))
        openAll(root)
        expect(dbOf().seperateParametersEnabled).toBe(false)
        expect(container().memory).toEqual({ temperature: 1 })
        expect(editors(root)).toEqual([])

        click(segment(root, TASK_LABELS.memory, language.taskParamModes.own))
        expect(dbOf().seperateParametersEnabled).toBe(true)
        expect(container().memory).toEqual({ temperature: 1 })
    })
})

describe('S2 by-model note', () => {
    test('new-behaviour S2-N5: shown while by-model is on (all Same or some Own), hidden while off, and follows the switch', () => {
        const note = language.taskParamModes.byModelNote
        const text = (root: HTMLElement) => root.textContent ?? ''

        const allSame = mountWith(database({ seperateParametersByModel: true }))
        openAll(allSame)
        expect(text(allSame)).toContain(note)
        click(segment(allSame, TASK_LABELS.memory, language.taskParamModes.own))
        expect(text(allSame)).toContain(note)

        const off = mountWith(database({ seperateParametersByModel: false }))
        openAll(off)
        expect(text(off)).not.toContain(note)
        dbOf().seperateParametersByModel = true
        flushSync()
        expect(text(off)).toContain(note)
        dbOf().seperateParametersByModel = false
        flushSync()
        expect(text(off)).not.toContain(note)
    })
})

describe('S2 compatibility', () => {
    test('guard S2-G1 (passes before and after): no taskModes editor; an unknown key and overrides render while any task is Own', () => {
        const root = mountWith(database({ seperateParametersEnabled: true, seperateParameters: blocks({ taskModes: { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }, extra: {} }) }))
        openAll(root)

        const keys = editors(root)
        expect(keys).not.toContain('taskModes')
        expect(keys).toContain('overrides')
        expect(keys).toContain('extra')
    })

    test('guard S2-G2 (passes before and after): a legacy flag on with no modes key shows all four editors', () => {
        const root = mountWith(database({ seperateParametersEnabled: true }))
        openAll(root)

        expect(editors(root)).toEqual(['memory', 'emotion', 'translate', 'otherAx', 'overrides'])
    })
})