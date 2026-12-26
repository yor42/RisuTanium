// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

/**
 * T14: with the method off, loading the emotion modules and running a pick start no load of the request, embedding,
 * transformers, `globalApi` or decision modules. Guard (new API): there is no pre-change base; the scratch mutant that
 * imports an adapter's dependency statically is the evidence that it can fail.
 */
const loads = vi.hoisted(() => ({ request: 0, embedding: 0, transformers: 0, api: 0, decision: 0 }))
vi.mock('../../../request/request', () => {
    loads.request += 1
    return {}
})
vi.mock('../../../memory/hypamemory', () => {
    loads.embedding += 1
    return {}
})
vi.mock('../../../transformers', () => {
    loads.transformers += 1
    return {}
})
vi.mock('../../../../globalApi.svelte', () => {
    loads.api += 1
    return {}
})
vi.mock('../../../emotionDecision', () => {
    loads.decision += 1
    return {}
})

describe('the emotion modules with the method off', () => {
    it('load no adapter dependency', async () => {
        expect(typeof window).toBe('undefined')
        const rules = await import('../assistantEmotion')
        const picker = await import('../assistantEmotionPick')
        expect(rules.emotionLabels).toBeDefined()

        const view = { emotionMethod: 'off' as const, states: new Map([['happy', 'assets/probe.png'], ['sad', 'assets/probe.png']]) }
        expect(await picker.pickAssistantEmotion(view, 'Hello.', new AbortController().signal)).toEqual({ kind: 'none' })
        await vi.dynamicImportSettled()

        expect(loads).toEqual({ request: 0, embedding: 0, transformers: 0, api: 0, decision: 0 })
    })
})
