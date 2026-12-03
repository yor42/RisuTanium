// @vitest-environment jsdom
/**
 * The static graph of the Iris sheet, its cards and the Iris client holds none of the script proposal, validation,
 * diff, apply or trigger-builder modules: they load only when a proposal is made or applied. Each module is replaced by
 * a factory that counts its own evaluation.
 */
import { describe, expect, test, vi } from 'vitest'

const loads = vi.hoisted(() => ({ proposal: 0, validate: 0, diff: 0, apply: 0, triggerOps: 0 }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
// The sheet's graph reaches module-level effects that read the live stores; a store double keeps them inert. Any
// store the graph names reads as an empty writable, so the test depends on no store's contents.
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const named: Record<string, unknown> = { DBState: { db: { characters: [], modules: [] } }, selIdState: { selId: 0 }, irisStore: { open: false, view: 'sheet' } }
    return new Proxy(named, { get: (target, key) => (typeof key === 'string' ? (key in target ? target[key] : writable({})) : undefined) })
})
vi.mock('../irisScriptProposal', () => { loads.proposal++; return {} })
vi.mock('../irisScriptValidate', () => { loads.validate++; return {} })
vi.mock('../irisLineDiff', () => { loads.diff++; return {} })
vi.mock('../irisScriptApply', () => { loads.apply++; return {} })
vi.mock('src/ts/studio/edit/triggerOps', () => { loads.triggerOps++; return {} })

describe('the static graph', () => {
    test('T25 importing the sheet, the cards and the Iris client evaluates none of the heavy script modules', async () => {
        await import('src/lib/Others/IrisSheet.svelte')
        await import('src/lib/Others/IrisProposalCard.svelte')
        await import('src/lib/Others/IrisScriptChanges.svelte')
        await import('src/lib/Others/IrisCodeChange.svelte')
        await import('src/ts/process/mcp/irisclient')
        expect(loads).toEqual({ proposal: 0, validate: 0, diff: 0, apply: 0, triggerOps: 0 })
    }, 120_000)
})
