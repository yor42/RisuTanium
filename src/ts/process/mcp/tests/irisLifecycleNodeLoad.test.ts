// @vitest-environment node
/**
 * Loading the Iris client and the advertised tool set in a context with no window does not load `characters.ts` or `alert.ts`.
 * The lifecycle tools are a leaf (types, the proposal sink and the card constants); the create parse and the library
 * operations load by dynamic import only. `stores.svelte` and `globalApi.svelte` are doubles because they reach
 * `characters.ts` themselves (the precedent `utilityConversationNodeLoad.test.ts` closes the same two modules).
 */
import { describe, expect, test, vi } from 'vitest'

const loads = vi.hoisted(() => ({ characters: 0, alert: 0, lifecycleProposal: 0, listProposal: 0 }))
vi.mock('src/ts/iris/irisLifecycleProposal', async (importOriginal) => {
    loads.lifecycleProposal += 1
    return await importOriginal<Record<string, unknown>>()
})
vi.mock('src/ts/iris/irisListProposal', async (importOriginal) => {
    loads.listProposal += 1
    return await importOriginal<Record<string, unknown>>()
})
vi.mock('src/ts/characters', () => {
    loads.characters += 1
    return {}
})
vi.mock('src/ts/alert', () => {
    loads.alert += 1
    return {}
})
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/globalApi.svelte', () => ({ requestSaveNow: () => {} }))

describe('E5-N1 the static graph of the Iris client', () => {
    test('irisclient lists both lifecycle tools and loads neither characters.ts nor alert.ts', async () => {
        expect(typeof window).toBe('undefined')
        const client = await import('../irisclient')
        const names = client.hybridIrisTools().map((tool) => tool.name)
        expect(names).toContain('iris-propose-character-delete')
        expect(names).toContain('iris-propose-character-create')
        await import('../../utility/advertisedFor')
        await vi.dynamicImportSettled()
        expect(loads.characters).toBe(0)
        expect(loads.alert).toBe(0)
        expect(loads.lifecycleProposal).toBe(0)
        expect(loads.listProposal).toBe(0)
    })

    test('the lifecycle tool module and the card format are leaves', async () => {
        await import('src/ts/iris/irisLifecycleTools')
        await import('src/ts/iris/irisCardSink')
        await import('src/ts/iris/irisLimits')
        await import('src/ts/iris/irisCardFacts')
        await vi.dynamicImportSettled()
        expect(loads.characters).toBe(0)
        expect(loads.alert).toBe(0)
        expect(loads.lifecycleProposal).toBe(0)
        expect(loads.listProposal).toBe(0)
    })
})
