import { describe, expect, test, vi } from 'vitest'

// The real triggers module reaches the whole app graph; the summary reads only the two allow-lists.
vi.mock(import('./process/triggers'), () => ({
    displayAllowList: ['v2GetDisplayState', 'v2SetDisplayState', 'v2SetVar'],
    requestAllowList: ['v2GetRequestState', 'v2SetRequestState', 'v2SetVar'],
}) as any)

import { language } from 'src/lang'
import type { triggerEffect, triggerscript } from './process/triggers'
import { V2_DEFAULT_TYPES, v2DefaultEffect } from './studio/edit/triggerV2Defaults'
import { effectSummaryParts, formatEffectDisplay, formatEffectLabel, type EffectSupportContext, type SummaryTone } from './triggerEffectDisplay'

function context(): EffectSupportContext {
    const trigger: triggerscript = { comment: '', type: 'start', conditions: [], effect: [] }
    return { value: [trigger], selectedIndex: 0, lowLevelAble: true, specialEffects: [], lowLevelEffects: [] }
}

// The colour class classic gives each tone; plain runs carry no span.
const CLASSIC_CLASS: Record<Exclude<SummaryTone, 'plain' | 'unsupported'>, string> = {
    value: 'text-blue-500', literal: 'text-green-500', variable: 'text-yellow-500', localVar: 'text-cyan-500', comment: 'text-gray-400',
}

const filled = (type: (typeof V2_DEFAULT_TYPES)[number]): triggerEffect => {
    const effect: Record<string, unknown> = { ...v2DefaultEffect(type) }
    for (const key of Object.keys(effect)) if (effect[key] === '') effect[key] = 'v'
    return effect as unknown as triggerEffect
}

describe('effectSummaryParts', () => {
    test('joins to the classic label and carries the classic colour of every run, for every V2 default effect', () => {
        for (const type of V2_DEFAULT_TYPES) {
            for (const effect of [v2DefaultEffect(type) as triggerEffect, filled(type)]) {
                const parts = effectSummaryParts(effect, context())
                expect(parts.map((part) => part.text).join(''), type).toBe(formatEffectLabel(effect, context()))
                const classic = [...formatEffectDisplay(effect, context()).matchAll(/<span class="(text-[a-z]+-\d+)">/g)].map((m) => m[1])
                const ours = parts.filter((part) => part.tone !== 'plain').map((part) => CLASSIC_CLASS[part.tone as keyof typeof CLASSIC_CLASS])
                expect(ours, type).toEqual(classic)
            }
        }
    })

    test('an unsupported effect is one unsupported run', () => {
        const effect = { type: 'notAnEffect' } as unknown as triggerEffect
        const lowLevel: EffectSupportContext = { ...context(), lowLevelAble: false, lowLevelEffects: ['notAnEffect'] }
        expect(effectSummaryParts(effect, lowLevel)).toEqual([{ text: String(language.triggerDesc.v2UnsupportedTriggerDesc), tone: 'unsupported' }])
    })

    test('hostile card values stay text, are cut and never throw', () => {
        const base = { ...v2DefaultEffect('v2SetVar') } as Record<string, unknown>
        const hostile: unknown[] = [
            { toString() { throw new Error('ran') } },
            [1, 2, { a: 1 }],
            null,
            'x'.repeat(1_000_000),
            '\ud83d'.repeat(5000),
            { toJSON() { throw new Error('json') } },
        ]
        for (const value of hostile) {
            const parts = effectSummaryParts({ ...base, value, var: value } as unknown as triggerEffect, context())
            for (const part of parts) expect(part.text.length).toBeLessThanOrEqual(2200)
        }
        const object = effectSummaryParts({ ...base, value: { toString() { return 'RAN' } }, valueType: 'value' } as unknown as triggerEffect, context())
        expect(object.map((part) => part.text).join('')).not.toContain('RAN')
        const huge = effectSummaryParts({ ...base, value: 'x'.repeat(1_000_000), valueType: 'value' } as unknown as triggerEffect, context())
        expect(huge.some((part) => part.text.length > 1900 && part.text.length <= 2002)).toBe(true)
    })
})
