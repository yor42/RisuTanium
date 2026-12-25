// A chat-variable change re-renders a display `$derived` that parses a template, on the RapidCBS engine and on the JS
// parser: the engine's host reads the variable through the same reactive store as the JS macro, so the dependency is
// tracked either way.
// REAL: the pinned wasm, `rapidcbs.ts`, the JS parser, the display options builder and a `$state` chat-variable record.
// MOCKED: the database, the stores, and the SDK's `rcbsChatParser` only as a pass-through spy that counts engine calls.
import { rcbsChatParser } from '@panpka/rapidcbs'
import { flushSync } from 'svelte'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { buildDisplayParseOptions } from '../../../process/displayParseOptions'
import { risuChatParser } from '../../parser.svelte'
import { initRapidCBS, resetRapidCBSForTesting } from '../../rapidcbs'
import { resetWorld, wasmBytes, world } from './rapidcbsWorld.test-helpers'

vi.mock('@panpka/rapidcbs', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@panpka/rapidcbs')>()
    return { ...actual, rcbsChatParser: vi.fn(actual.rcbsChatParser) }
})
vi.mock('@panpka/rapidcbs/rcbs.wasm?url', () => ({ default: 'rcbs.wasm' }))
vi.mock(import('../../../storage/database.svelte'), async () => (await import('./rapidcbsWorld.test-helpers')).worldModules.database() as unknown as typeof import('../../../storage/database.svelte'))
vi.mock(import('../../../globalApi.svelte'), async () => (await import('./rapidcbsWorld.test-helpers')).worldModules.globalApi())
vi.mock(import('../../../stores.svelte'), async () => (await import('./rapidcbsWorld.test-helpers')).worldModules.stores() as unknown as typeof import('../../../stores.svelte'))

const db = world.db as typeof world.db & { useLegacyCBS?: boolean }
const sdkCalls = () => vi.mocked(rcbsChatParser).mock.calls.length

beforeAll(async () => {
    expect(await initRapidCBS(wasmBytes())).toBe(true)
}, 60_000)

afterAll(() => {
    resetRapidCBSForTesting()
})

beforeEach(() => {
    resetWorld()
    db.useLegacyCBS = false
    vi.mocked(rcbsChatParser).mockClear()
})

describe('T24 a chat-variable change re-renders a display derived', () => {
    test.each([['RapidCBS', false], ['legacy', true]] as const)('%s: the derived follows the variable and re-runs once per change', (_engine, legacy) => {
        db.useLegacyCBS = legacy
        const vars = $state<Record<string, string>>({})
        world.char.chats[0].scriptstate = vars
        const seen: string[] = []
        let runs = 0
        const cleanup = $effect.root(() => {
            const view = $derived.by(() => {
                runs++
                return risuChatParser('[{{getvar::x}}]', buildDisplayParseOptions({ chara: world.char.name, chatID: -1, firstmsg: false, chatRole: null }))
            })
            $effect(() => {
                seen.push(view)
            })
        })
        flushSync()
        expect(seen).toEqual(['[null]'])
        vars['$x'] = 'one'
        flushSync()
        vars['$x'] = 'two'
        flushSync()
        // A write of the same value changes nothing, so nothing re-renders.
        vars['$x'] = 'two'
        flushSync()
        expect(seen).toEqual(['[null]', '[one]', '[two]'])
        expect(runs).toBe(3)
        expect(sdkCalls()).toBe(legacy ? 0 : 3)
        cleanup()
    })
})
