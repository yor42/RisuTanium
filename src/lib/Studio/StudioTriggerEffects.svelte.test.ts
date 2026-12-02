// @vitest-environment jsdom
/**
 * The effect list of one V2 event mounted on its own with a fake `run`: the gating of Edit, Insert above, Add effect and the
 * pending note by `canEdit` and `onpick`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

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
import type { triggerEffect } from '../../ts/process/triggers'
import { V2_DEFAULT_TYPES, v2DefaultEffect } from '../../ts/studio/edit/triggerV2Defaults'
import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
import type { TriggerOp } from '../../ts/studio/edit/triggerOps'
import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import StudioTriggerEffects from './StudioTriggerEffects.svelte'

type Pick = { kind: 'add' } | { kind: 'insert'; index: number } | { kind: 'edit'; index: number }
type Row = Record<string, unknown>
const L = languageEnglish

const mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

function mountEffects(effects: unknown[], extra: { canEdit?: (type: string) => boolean; onpick?: (request: Pick) => void } = {}): { run: ReturnType<typeof vi.fn> } {
    const run = vi.fn((_op: TriggerOp): StudioResult => ({ ok: true }))
    const rows: Row[] = [HEADER(), EVENT('E1', effects)]
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = mount(StudioTriggerEffects, {
        target: host,
        props: { readRows: () => rows, eventIndex: 1, editable: true, lowLevel: true, run, effectClip: null, onclip: () => {}, ...extra },
    })
    mounted.push({ app, host })
    flushSync()
    return { run }
}

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
})

const MIXED = (): unknown[] => [
    { type: 'v2Header', indent: 0 },
    v2DefaultEffect('v2SetVar'),
    v2DefaultEffect('v2IfAdvanced'),
    { type: 'v2Else', indent: 0 },
    { type: 'v2EndIndent', indent: 1 },
    { type: 'triggerlua', code: 'x' },
    { type: 'triggercode', code: 'x' },
    { type: 'setvar', var: 'a', value: '', operator: '=' },
    { type: 'madeUp' },
]
const rowParts = (name: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)]

async function itemsOf(index: number): Promise<Record<string, boolean>> {
    document.querySelector<HTMLElement>(`[data-part="studio-scripts-effect-menu"][data-index="${index}"]`)!.click()
    await Promise.resolve()
    flushSync()
    const state: Record<string, boolean> = {}
    for (const item of document.querySelectorAll<HTMLButtonElement>('[data-menu="effect"] [data-action]')) state[item.dataset.action!] = !item.disabled
    document.querySelector<HTMLElement>(`[data-part="studio-scripts-effect-menu"][data-index="${index}"]`)!.click()
    flushSync()
    return state
}

describe('T14: Edit gating', () => {
    test('with canEdit and onpick: Edit and Insert above are live on ordinary V2 rows, absent where the kind has no sheet', async () => {
        const onpick = vi.fn()
        mountEffects(MIXED(), { canEdit: () => true, onpick })
        const items = async (index: number): Promise<string[]> => Object.keys(await itemsOf(index))
        expect(await items(1)).toContain('edit')
        expect((await itemsOf(1)).edit).toBe(true)
        expect((await itemsOf(1))['insert-above']).toBe(true)
        for (const index of [0, 3, 4, 5, 6, 7, 8]) expect(await items(index), `row ${index}`).not.toContain('edit')
        document.querySelector<HTMLElement>('[data-part="studio-scripts-effect-menu"][data-index="1"]')!.click()
        await Promise.resolve()
        flushSync()
        document.querySelector<HTMLButtonElement>('[data-action="edit"]')!.click()
        flushSync()
        // Insert above and Edit carry the menu's open-time ref and effect copy.
        const snapshot = { ref: { index: 1, anchor: expect.any(Number) }, effects: MIXED() }
        expect(onpick).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'edit', index: 1, ...snapshot }))
        document.querySelector<HTMLElement>('[data-part="studio-scripts-effect-menu"][data-index="1"]')!.click()
        await Promise.resolve()
        flushSync()
        document.querySelector<HTMLButtonElement>('[data-action="insert-above"]')!.click()
        flushSync()
        expect(onpick).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'insert', index: 1, ...snapshot }))
        ;(document.querySelector('[data-part="studio-scripts-effect-add"]') as HTMLButtonElement).click()
        expect(onpick).toHaveBeenLastCalledWith({ kind: 'add' })
    })

    test('a stored effect of a type outside the known set shows its own unknown row, never a pending marker, and offers no Edit', async () => {
        mountEffects([{ type: 'v2FutureVersionType', indent: 0 }], { canEdit: () => true, onpick: vi.fn() })
        const row = rowParts('studio-scripts-effect-row')[0]
        expect(row.querySelector('[data-part="studio-scripts-effect-unknown"]')).not.toBeNull()
        expect(row.querySelector('[data-part="studio-scripts-effect-pending"]')).toBeNull()
        expect(Object.keys(await itemsOf(0))).not.toContain('edit')
    })

    test('by default no ordinary V2 row offers Edit and none shows a pending marker; header, else and end do not; Add and Insert are inert', async () => {
        const ordinary = V2_DEFAULT_TYPES.filter((type) => type !== 'v2Else').map((type) => v2DefaultEffect(type) as triggerEffect)
        const { run } = mountEffects([{ type: 'v2Header', indent: 0 }, ...ordinary, { type: 'v2Else', indent: 0 }, { type: 'v2EndIndent', indent: 0 }])
        const rows = rowParts('studio-scripts-effect-row')
        for (const row of rows) expect(row.querySelector('[data-part="studio-scripts-effect-pending"]')).toBeNull()
        const state = await itemsOf(1)
        expect(Object.keys(state)).not.toContain('edit')
        expect(state['insert-above']).toBe(false)
        const add = document.querySelector('[data-part="studio-scripts-effect-add"]') as HTMLButtonElement
        expect(add.disabled).toBe(true)
        add.click()
        expect(run).not.toHaveBeenCalled()
    })
})
