import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/globalApi.svelte', () => ({ globalFetch: vi.fn() }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('src/ts/secretRef', () => ({ resolveSecretForProxy: async (secret: string) => secret }))
vi.mock('../request/secretKey', () => ({ currentServiceKey: async () => 'k' }))
vi.mock('src/ts/tokenizerInstance', () => ({ countVoyageTokens: vi.fn() }))
vi.mock('./hypamemory', () => ({ contextHash: vi.fn() }))

import { globalFetch } from 'src/ts/globalApi.svelte'
import { countVoyageTokens } from 'src/ts/tokenizerInstance'
import { getContextProvider } from './contextualEmbedding'

interface VoyageBody { inputs: string[][] }

describe('contextual embedding document batches', () => {
  beforeEach(() => {
    vi.mocked(globalFetch).mockReset()
    vi.mocked(countVoyageTokens).mockReset()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  // The fake answers in the endpoint's shape: one vector list per input group, each vector marked by its text.
  const markers: Record<string, number> = { g0a: 0, g0b: 1, g1: 2, g2: 3 }
  function answerLikeVoyage() {
    vi.mocked(globalFetch).mockImplementation((async (_url: string, args: { body: VoyageBody }) => ({
      ok: true,
      data: {
        data: args.body.inputs.map(group => ({
          data: group.map(text => ({ embedding: [markers[text]] }))
        }))
      }
    })) as unknown as typeof globalFetch)
  }
  const sentInputs = () => vi.mocked(globalFetch).mock.calls.map(([, args]) => (args as unknown as { body: VoyageBody }).body.inputs)

  // regression reproducer: T5 (the base sends one request for the three groups)
  test.each([
    { name: 'splits groups at the token budget', g0a: 30_000, g0b: 30_000, g1: 60_000, g2: 5_000 },
    { name: 'sends an oversized group alone', g0a: 100_000, g0b: 100_000, g1: 1_000, g2: 1_000 }
  ])('$name and preserves group and chunk order', async ({ name: _name, ...counts }) => {
    const groups = [['g0a', 'g0b'], ['g1'], ['g2']]
    vi.mocked(countVoyageTokens).mockImplementation(async text => counts[text as keyof typeof counts])
    answerLikeVoyage()

    const result = await getContextProvider('voyageContext3')!.embedDocumentGroups(groups)

    expect(sentInputs()).toEqual([[groups[0]], [groups[1], groups[2]]])
    expect(result).toEqual([[[0], [1]], [[2]], [[3]]])
  })

  // new-rule: T20c, no base counterpart; a Voyage vocabulary that cannot load counts the wave by bytes and the embed goes on
  test('T20c: a counter that rejects falls back to bytes and still embeds in order', async () => {
    const groups = [['g0a', 'g0b'], ['g1'], ['g2']]
    vi.mocked(countVoyageTokens).mockRejectedValue(new Error('no vocabulary'))
    answerLikeVoyage()

    const result = await getContextProvider('voyageContext4')!.embedDocumentGroups(groups)

    expect(sentInputs()).toEqual([groups])
    expect(result).toEqual([[[0], [1]], [[2]], [[3]]])
    expect(countVoyageTokens).toHaveBeenCalledTimes(1)
    expect(console.warn).toHaveBeenCalledTimes(1)
  })

  // new-rule: T20c, bytes drive the split when the counter fails
  test('T20c: byte counts split the groups at the budget when the counter rejects', async () => {
    const big = 'x'.repeat(60_000)
    const groups = [[big], [big], ['g2']]
    vi.mocked(countVoyageTokens).mockRejectedValue(new Error('no vocabulary'))
    vi.mocked(globalFetch).mockImplementation((async (_url: string, args: { body: VoyageBody }) => ({
      ok: true,
      data: { data: args.body.inputs.map(group => ({ data: group.map(() => ({ embedding: [1] })) })) }
    })) as unknown as typeof globalFetch)

    await getContextProvider('voyageContext3')!.embedDocumentGroups(groups)

    expect(sentInputs().map(batch => batch.length)).toEqual([1, 2])
  })
})
