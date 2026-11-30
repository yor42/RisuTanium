// @vitest-environment jsdom

/**
 * The classic `SeparateParametersSection.svelte`: which rows, active modes, block editors and by-model note it shows over the
 * task x stored mode (Same, Own, no modes key) x block (object, empty object, absent, not an object) x legacy flag x by-model
 * matrix of `separateParamsMatrix.test-helpers.ts`, and what a click on the mode the row already shows does (`setTaskMode` runs
 * and an empty own block is replaced by a copy of the main values). Compatibility guard: it passes before and after the
 * Studio section exists, because the golden was recorded on the classic section as it is on the base.
 *
 * MOCKED: the block editor is a marker that records its `paramKey`; the section, its Accordion and SegmentedControl are real.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { F2_CLICK_GOLDEN, F2_GOLDEN, f2Cells, f2ClickCells, f2ClickDatabase, f2Database, SECTION_TASKS, type F2ClickCell, type F2ClickObservation, type F2Cell, type F2Observation } from 'src/lib/Others/separateParamsMatrix.test-helpers'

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

const TASK_LABELS: Record<string, string> = { memory: language.longTermMemory, emotion: language.emotionImage, translate: language.translator, otherAx: language.others }

function mountWith(db: Record<string, unknown>): HTMLElement {
    DBState.db = db as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(SeparateParametersSection, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

async function unmountAll(): Promise<void> {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
}

function accordionHeaders(root: HTMLElement): HTMLButtonElement[] {
    return Array.from(root.querySelectorAll('button')).filter((b) => !b.hasAttribute('data-segment-btn'))
}

/** Opens the outer section if closed, then every inner accordion that is rendered, so each editor marker is in the document. */
function openAll(root: HTMLElement): void {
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

function activeOf(group: Element): string {
    const button = Array.from(group.querySelectorAll('button')).find((b) => b.classList.contains('segmented-btn-active'))
    return button?.textContent?.trim() ?? ''
}

function observe(cell: F2Cell): F2Observation {
    const root = mountWith(f2Database(cell))
    openAll(root)
    const groups = Array.from(root.querySelectorAll('[role="group"]'))
    return {
        groups: groups.map((g) => g.getAttribute('aria-label') ?? ''),
        active: groups.map(activeOf),
        editors: Array.from(root.querySelectorAll('[data-editor]')).map((e) => e.getAttribute('data-editor') ?? ''),
        byModelNote: (root.textContent ?? '').includes(language.taskParamModes.byModelNote),
    }
}

function container(): Record<string, unknown> {
    return (DBState.db as unknown as Record<string, unknown>).seperateParameters as Record<string, unknown>
}

function observeClick(cell: F2ClickCell): F2ClickObservation {
    const root = mountWith(f2ClickDatabase(cell))
    openAll(root)
    const group = Array.from(root.querySelectorAll('[role="group"]')).find((g) => g.getAttribute('aria-label') === TASK_LABELS[cell.task])
    if (!(group instanceof HTMLElement)) throw new Error('no row ' + cell.task)
    const shownBefore = activeOf(group)
    const modesBefore = container().taskModes
    const blockBefore = container()[cell.task]
    const shownButton = Array.from(group.querySelectorAll('button')).find((b) => b.classList.contains('segmented-btn-active'))
    if (!shownButton) throw new Error('no shown segment ' + cell.name)
    shownButton.click()
    flushSync()
    const db = DBState.db as unknown as Record<string, unknown>
    return {
        shownBefore,
        modes: JSON.stringify(container().taskModes),
        flag: db.seperateParametersEnabled === true,
        block: JSON.stringify(container()[cell.task] ?? null),
        modesReplaced: container().taskModes !== modesBefore,
        blockReplaced: container()[cell.task] !== blockBefore,
    }
}

beforeEach(() => {
    DBState.db = {} as unknown as Database
})

afterEach(unmountAll)

describe('the classic Separate Parameters section shows and acts as it did before the Studio section', () => {
    test('the labels the golden records are the section texts', () => {
        expect(SECTION_TASKS.map((t) => TASK_LABELS[t])).toEqual([language.longTermMemory, language.emotionImage, language.translator, language.others])
        expect(language.taskParamModes.own).not.toBe(language.taskParamModes.sameAsMain)
    })

    test('golden: visibility over the task, stored mode, block, flag and by-model matrix', async () => {
        const recorded: Record<string, F2Observation> = {}
        for (const cell of f2Cells()) {
            recorded[cell.name] = observe(cell)
            await unmountAll()
        }
        if (Object.keys(F2_GOLDEN).length === 0) {
            console.log('SEP_F2_GOLDEN_RECORDING ' + JSON.stringify(recorded))
        }
        expect(Object.keys(F2_GOLDEN).length).toBeGreaterThan(0)
        expect(recorded).toEqual(F2_GOLDEN)
    })

    test('golden: a click on the mode the row already shows', async () => {
        const recorded: Record<string, F2ClickObservation> = {}
        for (const cell of f2ClickCells()) {
            recorded[cell.name] = observeClick(cell)
            await unmountAll()
        }
        if (Object.keys(F2_CLICK_GOLDEN).length === 0) {
            console.log('SEP_F2_CLICK_GOLDEN_RECORDING ' + JSON.stringify(recorded))
        }
        expect(Object.keys(F2_CLICK_GOLDEN).length).toBeGreaterThan(0)
        expect(recorded).toEqual(F2_CLICK_GOLDEN)
    })

    test('the click golden records setTaskMode running and the copy into an empty own block', () => {
        const emptyOwn = F2_CLICK_GOLDEN['memory|own|empty']
        expect(emptyOwn?.modesReplaced).toBe(true)
        expect(emptyOwn?.blockReplaced).toBe(true)
        expect(emptyOwn?.block).toBe(JSON.stringify({ temperature: 70, top_k: 40, thinking_tokens: null }))
        expect(F2_CLICK_GOLDEN['memory|own|object']?.blockReplaced).toBe(false)
        expect(F2_CLICK_GOLDEN['memory|same|empty']?.blockReplaced).toBe(false)
    })
})
