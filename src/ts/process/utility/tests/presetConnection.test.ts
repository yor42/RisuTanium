import { describe, expect, test } from 'vitest'
import { LLMFormat } from '../../../model/types'
import {
    effectiveProxyFormat, pinnedEntry, pinnedTargetIdentity, pinOf, presetConnectionState, type ConnectionPin, type PinDb,
} from '../presetConnection'
import { importableTaskPresets, parameterOverridesOf, thinkingOverridesOf, validateTaskPreset } from '../taskPreset'

/** The pin judgement and the preset's own fields, with no store, request or model list behind them. RR = reproducer, CG = guard. */

const proxy = { id: 'c1', name: 'Proxy', provider: 'reverse_proxy', key: 'sk-test-AAAA', url: 'https://p.invalid/v1' }
const custom = { id: 'c2', name: 'Custom', provider: 'custom', key: 'sk-test-BBBB', url: 'https://c.invalid/v1' }

function dbWith(extra: Partial<PinDb> = {}, live: unknown = 'c1'): PinDb {
    return {
        connections: [proxy, custom] as never, customAPIFormat: LLMFormat.OpenAICompatible, customProxyRequestModel: 'global-m',
        customModels: [{ id: 'xcustom:::m1', internalId: 'inner', format: LLMFormat.OpenAICompatible }],
        taskPresets: [{ id: 'p1', connectionId: live }], ...extra,
    }
}

const pin = (extra: Partial<ConnectionPin> = {}): ConnectionPin => ({ presetId: 'p1', id: 'c1', ...extra })

describe('pinOf', () => {
    test('T2.15 (RR): no pin exactly when connectionId is undefined, by value', () => {
        expect(pinOf({ id: 'p1' })).toBeNull()
        expect(pinOf({ id: 'p1', connectionId: undefined } as never)).toBeNull()
        for (const connectionId of ['', 'c1', 5, null, false]) {
            expect(pinOf({ id: 'p1', connectionId } as never)).toMatchObject({ presetId: 'p1', id: connectionId })
        }
    })

    test('T2.15b (CG): the pin carries the proxy fields only when present', () => {
        expect(pinOf({ id: 'p1', connectionId: 'c1' } as never)).toEqual({ presetId: 'p1', id: 'c1' })
        expect(pinOf({ id: 'p1', connectionId: 'c1', proxyRequestModel: 'm', proxyFormat: 2 } as never)).toEqual({ presetId: 'p1', id: 'c1', proxyRequestModel: 'm', proxyFormat: 2 })
    })
})

describe('pinnedEntry', () => {
    test('T2.15c (RR): the reverse_proxy target is the connection URL, the pinned model and the effective format', () => {
        const entry = pinnedEntry(dbWith(), { aiModel: 'reverse_proxy', connectionPin: pin({ proxyRequestModel: 'pm', proxyFormat: LLMFormat.Anthropic }) })
        expect(entry).toMatchObject({ ok: true, field: 'proxyKey', target: { url: 'https://p.invalid/v1', requestModel: 'pm', format: LLMFormat.Anthropic } })
    })

    test('T2.15d (RR): the custom target takes the model internal id and format and reads the custom key field', () => {
        const entry = pinnedEntry(dbWith({}, 'c2'), { aiModel: 'xcustom:::m1', connectionPin: pin({ id: 'c2' }) })
        expect(entry).toMatchObject({ ok: true, field: 'customModels:xcustom:::m1', target: { url: 'https://c.invalid/v1', requestModel: 'inner' } })
    })

    test('T2.15e (RR): malformed, removed, model-kind, format, replaced and absent each refuse with their own reason, in order', () => {
        const reason = (db: PinDb, aiModel: string, p: ConnectionPin) => {
            const entry = pinnedEntry(db, { aiModel, connectionPin: p })
            return entry.ok === false ? entry.reason : 'ok'
        }
        expect(reason(dbWith(), 'reverse_proxy', pin({ id: 7 }))).toBe('malformed')
        expect(reason(dbWith(), 'reverse_proxy', pin({ id: '' }))).toBe('missing')
        expect(reason(dbWith(), 'gpt4o', pin())).toBe('mismatch')
        expect(reason(dbWith({ customAPIFormat: LLMFormat.Ooba }), 'reverse_proxy', pin())).toBe('mismatch')
        expect(reason(dbWith({}, 'c2'), 'reverse_proxy', pin())).toBe('replaced')
        expect(reason(dbWith(), 'reverse_proxy', pin({ id: 'nope' }))).toBe('replaced')
        expect(reason(dbWith({}, 'nope'), 'reverse_proxy', pin({ id: 'nope' }))).toBe('missing')
        expect(reason(dbWith(), 'xcustom:::unknown', pin())).toBe('mismatch')
    })

    test('T2.15f (RR): a connection of the other provider does not satisfy the pin', () => {
        const entry = pinnedEntry(dbWith({}, 'c2'), { aiModel: 'reverse_proxy', connectionPin: pin({ id: 'c2' }) })
        expect(entry).toEqual({ ok: false, reason: 'missing' })
    })
})

describe('presetConnectionState and effectiveProxyFormat', () => {
    test('T2.15g (RR): the state reads the preset own values, with a removed pin missing and a bad model mismatched', () => {
        const state = (preset: Record<string, unknown>, model = 'reverse_proxy') => presetConnectionState({ id: 'p1', model, ...preset } as never, dbWith())
        expect(state({})).toBe('global')
        expect(state({ connectionId: 'c1' })).toBe('pinned')
        expect(state({ connectionId: '' })).toBe('missing')
        expect(state({ connectionId: 'gone' })).toBe('missing')
        expect(state({ connectionId: 5 })).toBe('malformed')
        expect(state({ connectionId: 'c1' }, 'gpt4o')).toBe('mismatch')
    })

    test('T2.15h (CG): a pin carries its own format; no pin or a removed pin uses the global one', () => {
        const db = { customAPIFormat: LLMFormat.OpenAICompatible }
        expect(effectiveProxyFormat(pin({ proxyFormat: LLMFormat.Anthropic }), db)).toBe(LLMFormat.Anthropic)
        expect(effectiveProxyFormat(pin({ id: '', proxyFormat: LLMFormat.Anthropic }), db)).toBe(LLMFormat.OpenAICompatible)
        expect(effectiveProxyFormat(null, db)).toBe(LLMFormat.OpenAICompatible)
    })
})

describe('pinnedTargetIdentity', () => {
    test('T2.29 (RR): the identity never carries the connection, its key or the key field', () => {
        const identity = pinnedTargetIdentity(dbWith(), 'reverse_proxy', { id: 'p1', connectionId: 'c1' } as never)
        expect(identity).toEqual({ kind: 'pinned', connectionId: 'c1', target: { url: 'https://p.invalid/v1', requestModel: 'global-m', format: LLMFormat.OpenAICompatible } })
        expect(JSON.stringify(identity)).not.toContain('sk-test')
        expect(JSON.stringify(identity)).not.toContain('proxyKey')
    })

    test('T2.29b (CG): a refusal and no pin read as such', () => {
        expect(pinnedTargetIdentity(dbWith(), 'reverse_proxy', { id: 'p1' })).toEqual({ kind: 'global' })
        expect(pinnedTargetIdentity(dbWith(), 'reverse_proxy', { id: 'p1', connectionId: '' } as never)).toEqual({ kind: 'refused', reason: 'missing' })
    })
})

describe('preset fields', () => {
    const base = { id: 'p1', name: 'one', instructions: 'x', model: 'gpt4o' }

    test('T2.8 (RR): out-of-range and malformed pin or sampler values make a preset damaged; valid ones do not', () => {
        expect(validateTaskPreset({ ...base, connectionId: 'c1', connectionLabel: 'L', proxyRequestModel: 'm', proxyFormat: 2, topP: 0.5, topK: 0, thinkingType: 'budget', deepseekThinking: 'enabled' } as never)).toEqual([])
        expect(validateTaskPreset({ ...base, connectionId: '' } as never)).toEqual([])
        for (const bad of [{ connectionId: 5 }, { connectionLabel: 5 }, { proxyRequestModel: 5 }, { proxyFormat: 1.5 }, { topP: 2 }, { topK: 1.5 }, { frequencyPenalty: 3 }, { thinkingType: 'x' }, { adaptiveThinkingEffort: 'x' }, { deepseekThinking: 'x' }, { topP: Number.NaN }]) {
            expect(validateTaskPreset({ ...base, ...bad } as never).length, JSON.stringify(bad)).toBeGreaterThan(0)
        }
    })

    test('T2.8b (RR): the override maps carry only valid present values', () => {
        expect(parameterOverridesOf({ topP: 0.3, topK: 0, minP: 9, verbosity: 'x' })).toEqual({ top_p: 0.3, top_k: 0 })
        expect(thinkingOverridesOf({ thinkingType: 'adaptive', adaptiveThinkingEffort: 'x', deepseekThinking: 'disabled' })).toEqual({ thinkingType: 'adaptive', deepseekThinking: 'disabled' })
    })

    test('T2.11 (RR): an import blanks a string connectionId and keeps the label and proxy fields', () => {
        const [item] = importableTaskPresets([{ id: 'p1', connectionId: 'c1', connectionLabel: 'L', proxyRequestModel: 'm' }])
        expect(item).toEqual({ id: 'p1', connectionId: '', connectionLabel: 'L', proxyRequestModel: 'm' })
        const [bare] = importableTaskPresets([{ id: 'p2' }])
        expect(Object.hasOwn(bare, 'connectionId')).toBe(false)
    })
})
