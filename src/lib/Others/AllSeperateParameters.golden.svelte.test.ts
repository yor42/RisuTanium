// @vitest-environment jsdom

/**
 * The classic `AllSeperateParameters.svelte` with the real `ClaudeThinkingSeparateParams.svelte`: per matrix cell the labels,
 * the control kind, the bound value, the options, min, max, step, decimals and multiple of each control in document order,
 * and the block after the clamp effects ran, over the paramKeys, the model parameter and flag sets and the block states of
 * `separateParamsMatrix.test-helpers.ts`. Compatibility guard: it passes before and after the editor is rendered from a data
 * module, because the golden was recorded on the editor as it was before the move; it fails if the move changes a label, a
 * range, a binding, an option, the order, a condition that shows a control or a clamp (including the classic coercion of a
 * `null` reasoning effort to 1 under `reasoning_effort_min_medium`, and a `NaN` reasoning effort that stays).
 *
 * MOCKED: `getModelInfo` answers from the model table of the helpers (so `overrides` answers the default set, not the real
 * fallback); `SliderInput` and `SegmentedControl` record their props and are read after the effects ran; `Help` renders
 * nothing. The selects and options are the real components and are read from the DOM.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SeparateParameters } from 'src/ts/storage/database.svelte'
import { LLMFlags } from 'src/ts/model/types'
import { F1_AUX_DB, F1_BLOCKS, F1_DEFAULT_MODEL, F1_GOLDEN, F1_MODELS, f1Block, f1Cells, repr, type F1Cell, type F1Observation } from './separateParamsMatrix.test-helpers'

const h = vi.hoisted(() => ({
    controls: [] as Array<Record<string, unknown>>,
    models: {} as Record<string, { parameters: string[], claudeX: boolean }>,
    fallback: { parameters: ['temperature'], claudeX: false },
}))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/util'), () => ({
    selectSingleFile: vi.fn(),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/model/modellist'), async () => {
    const types = await vi.importActual<typeof import('src/ts/model/types')>('src/ts/model/types')
    return {
        getModelInfo: vi.fn((id: string) => {
            const spec = h.models[id] ?? h.fallback
            return { parameters: spec.parameters, flags: spec.claudeX ? [types.LLMFlags.claudeXHighEffort] : [] }
        }),
    } as unknown as typeof import('src/ts/model/modellist')
})

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: { subModel: 'sub', seperateModels: {} } },
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock('src/lib/Others/Help.svelte', () => ({ default: () => {} }))

vi.mock('src/lib/UI/GUI/SliderInput.svelte', () => ({
    default: ($$anchor: Comment, props: Record<string, unknown>) => {
        const marker = document.createElement('i')
        marker.setAttribute('data-ctl', String(h.controls.length))
        h.controls.push(props)
        $$anchor.before(marker)
    },
}))
vi.mock('src/lib/UI/GUI/SegmentedControl.svelte', () => ({
    default: ($$anchor: Comment, props: Record<string, unknown>) => {
        const marker = document.createElement('i')
        marker.setAttribute('data-ctl', String(h.controls.length))
        h.controls.push(props)
        $$anchor.before(marker)
    },
}))

import { DBState } from 'src/ts/stores.svelte'
import AllSeperateParameters from './AllSeperateParameters.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

// The label id without the per-instance prefix.
function idSuffix(id: unknown): string {
    return typeof id === 'string' ? id.slice(id.indexOf('-') + 1) : repr(id)
}

function describeControl(props: Record<string, unknown>): string {
    if (Array.isArray(props.options)) {
        const options = (props.options as Array<{ value: unknown, label: string }>).map((o) => `${repr(o.value)}:${o.label}`).join(',')
        return `segmented value=${repr(props.value)} options=[${options}]`
    }
    return `slider ${idSuffix(props.labelId)} label=${repr(props.label)} min=${repr(props.min)} max=${repr(props.max)} step=${repr(props.step)} multiple=${repr(props.multiple)} fixed=${repr(props.fixed)} marginBottom=${repr(props.marginBottom)} disableable=${repr(props.disableable)} value=${repr(props.value)}`
}

function describeSelect(select: HTMLSelectElement, root: HTMLElement): string {
    const labelId = select.getAttribute('aria-labelledby')
    const label = labelId ? root.querySelector(`[id="${labelId}"]`)?.textContent?.trim() : undefined
    const options = Array.from(select.options).map((o) => `${o.value}:${o.textContent?.trim()}`).join(',')
    return `select ${labelId ? idSuffix(labelId) : ''} label=${repr(label)} dom=${repr(select.value)} options=[${options}]`
}

function observe(cell: F1Cell): F1Observation {
    h.controls = []
    h.models = Object.fromEntries(Object.entries(F1_MODELS).map(([id, spec]) => [id, { parameters: spec.parameters, claudeX: spec.claudeX }]))
    h.fallback = { parameters: F1_DEFAULT_MODEL.parameters, claudeX: F1_DEFAULT_MODEL.claudeX }
    ;(DBState as unknown as { db: Record<string, unknown> }).db = { subModel: F1_AUX_DB.subModel, seperateModels: { ...F1_AUX_DB.seperateModels } }
    const block = f1Block(cell)
    const target = document.createElement('div')
    document.body.appendChild(target)
    const props: { value: SeparateParameters, paramKey?: string } = { value: block as unknown as SeparateParameters }
    if (cell.paramKey !== undefined) props.paramKey = cell.paramKey
    const app = mount(AllSeperateParameters, { target, props }) as unknown as Record<string, unknown>
    mounted.push({ app, target })
    flushSync()
    const controls: string[] = []
    for (const node of Array.from(target.querySelectorAll<HTMLElement>('span.text-textcolor, i[data-ctl], select'))) {
        if (node.tagName === 'SPAN') controls.push(`label ${repr(node.textContent?.trim())}`)
        else if (node.tagName === 'SELECT') controls.push(describeSelect(node as HTMLSelectElement, target))
        else controls.push(describeControl(h.controls[Number(node.getAttribute('data-ctl'))]))
    }
    return { controls, block: Object.entries(block).map(([key, value]) => `${key}=${repr(value)}`) }
}

describe('the classic separate-parameter editor renders as it did before it moved to a data module', () => {
    test('the model table names the claude flag the editor reads', () => {
        expect(LLMFlags.claudeXHighEffort).toBeDefined()
        expect(Object.keys(F1_BLOCKS)).toContain('re-nan')
    })

    test('golden over the paramKeys, model sets and block states', () => {
        const recorded: Record<string, F1Observation> = {}
        for (const cell of f1Cells()) {
            recorded[cell.name] = observe(cell)
            const unmountNow = mounted.pop()
            if (unmountNow) {
                void unmount(unmountNow.app as never)
                unmountNow.target.remove()
            }
        }
        if (Object.keys(F1_GOLDEN).length === 0) {
            console.log('SEP_F1_GOLDEN_RECORDING ' + JSON.stringify(recorded))
        }
        expect(Object.keys(F1_GOLDEN).length).toBeGreaterThan(0)
        expect(recorded).toEqual(F1_GOLDEN)
    })

    test('the golden records the classic clamps', () => {
        expect(F1_GOLDEN['m-re-mm|re-null']?.block).toContain('reasoning_effort=1')
        expect(F1_GOLDEN['m-re-mm|re-0']?.block).toContain('reasoning_effort=1')
        expect(F1_GOLDEN['m-re-mm|re-nan']?.block).toContain('reasoning_effort=NaN')
        expect(F1_GOLDEN['m-re|re-3']?.block).toContain('reasoning_effort=2')
        expect(F1_GOLDEN['m-re-xhigh|re-3']?.block).toContain('reasoning_effort=3')
        expect(F1_GOLDEN['m-temp|think-adaptive-xhigh']?.block).toContain('adaptive_thinking_effort="high"')
        expect(F1_GOLDEN['m-claude-x|think-adaptive-xhigh']?.block).toContain('adaptive_thinking_effort="xhigh"')
    })

    // The goldens above mount a plain object, which an assignment inside the clamp effect cannot re-trigger. In the app the
    // block is a reactive $state proxy, so a clamp that treats NaN as different from itself would write forever.
    test('a reactive block holding a NaN reasoning effort mounts without an effect loop and stays NaN', () => {
        h.controls = []
        h.models = Object.fromEntries(Object.entries(F1_MODELS).map(([id, spec]) => [id, { parameters: spec.parameters, claudeX: spec.claudeX }]))
        ;(DBState as unknown as { db: Record<string, unknown> }).db = { subModel: F1_AUX_DB.subModel, seperateModels: { ...F1_AUX_DB.seperateModels } }
        const block = $state<Record<string, unknown>>({ reasoning_effort: Number.NaN })
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = { value: block as unknown as SeparateParameters, paramKey: 'm-re-mm' }
        expect(() => {
            const app = mount(AllSeperateParameters, { target, props }) as unknown as Record<string, unknown>
            mounted.push({ app, target })
            flushSync()
        }).not.toThrow()
        expect(Number.isNaN(block.reasoning_effort)).toBe(true)
    })
})
