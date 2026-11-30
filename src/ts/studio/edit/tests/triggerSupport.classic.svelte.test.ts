// @vitest-environment jsdom

/**
 * Drift guard for `triggerSupport.ts`: the real classic `TriggerV2List` is mounted for each kind of event with Low Level
 * Access on and off, and the effect types its add picker offers must be exactly the types `checkSupported` accepts
 * under `supportContextOf`. Both type lists live in classic's component data, so a change on either side fails here.
 * Compatibility guard: passes before and after a correct change.
 */
import { writable } from 'svelte/store'
import { afterAll, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/process/triggers'), () => ({
    displayAllowList: ['v2GetDisplayState', 'v2SetDisplayState'],
    requestAllowList: ['v2GetRequestState', 'v2SetRequestState', 'v2GetRequestStateRole', 'v2SetRequestStateRole', 'v2GetRequestStateLength'],
}) as unknown as typeof import('src/ts/process/triggers'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: { showDeprecatedTriggerV2: true, showDeprecatedTriggerV1: true } as unknown as Record<string, unknown> })
    const selId = $state({ selId: 0 })
    return {
        DBState: state,
        selIdState: selId,
        alertStore: writable({ type: 'none', msg: '' }),
        disableHighlight: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/alert'), () => ({
    alertMd: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/util'), () => ({
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/util'))

import type { Component } from 'svelte'
import { language } from 'src/lang'
import TriggerV2List from 'src/lib/SideBars/Scripts/TriggerV2List.svelte'
import { checkSupported } from 'src/ts/triggerEffectDisplay'
import { V2_DEFAULT_TYPES } from '../triggerV2Defaults'
import { LOW_LEVEL_EFFECT_TYPES, SPECIAL_EFFECT_TYPES, supportContextOf } from '../triggerSupport'
import {
    categoryButtons, chooseCategory, mountBound, openPicker, openV2Panel, typeButtons, typeLabelOf, unmountAll, v2ListWith,
    type V2EventKind,
} from './classicTriggerDriver.test-helpers.svelte'

async function offeredLabels(kind: V2EventKind, lowLevel: boolean): Promise<string[]> {
    await unmountAll()
    mountBound(TriggerV2List as unknown as Component<never>, v2ListWith(kind), { lowLevelAble: lowLevel })
    await openV2Panel()
    await openPicker()
    const labels: string[] = []
    const count = categoryButtons().length
    for (let c = 0; c < count; c++) {
        if (categoryButtons().length === 0) await openPicker()
        await chooseCategory(c)
        labels.push(...typeButtons().map(typeLabelOf))
    }
    return labels.sort()
}

afterAll(async () => {
    await unmountAll()
})

describe('triggerSupport against the classic picker', () => {
    test('compatibility guard: the lists name only pickable types', () => {
        for (const type of [...SPECIAL_EFFECT_TYPES, ...LOW_LEVEL_EFFECT_TYPES]) expect(V2_DEFAULT_TYPES).toContain(type)
    })

    test.each([
        ['manual', true], ['manual', false], ['display', true], ['display', false], ['request', true], ['request', false],
    ] as const)('compatibility guard: %s event, low level %s offers what checkSupported accepts', async (kind, lowLevel) => {
        const event = v2ListWith(kind)[1]
        const expected = V2_DEFAULT_TYPES
            .filter((type) => type !== 'v2Else' && checkSupported(type, supportContextOf(event, lowLevel)))
            .map((type) => String(language.triggerDesc[type]))
            .sort()
        expect(expected.length).toBeGreaterThan(0)
        expect(await offeredLabels(kind, lowLevel)).toEqual(expected)
    }, 60_000)
})
