// T24 (compatibility guard: passes with the engine and with the fork alone): a chat-variable change re-renders a display
// `$derived` that parses a template through the router, under both paths. The engine's host reads the variable through
// the same reactive store as the fork's macro, so the dependency is tracked either way.
// REAL: the pinned wasm, the router, the host and the fork parser, and a `$state` chat-variable record. MOCKED: the
// database, the stores and the asset URL.
import { flushSync } from 'svelte'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { bootRealEngine, displayOptions, resetWorld, world, type RealEngine } from './realEngine.test-helpers'

vi.mock('@panpka/rapidcbs/rcbs.wasm?url', async () => (await import('./realEngine.test-helpers')).worldModules.wasmUrl())
vi.mock(import('../../../storage/database.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.database() as unknown as typeof import('../../../storage/database.svelte'))
vi.mock(import('../../../globalApi.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.globalApi())
vi.mock(import('../../../stores.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('../../../stores.svelte'))

let rt: RealEngine

beforeAll(async () => {
    rt = await bootRealEngine()
}, 60_000)

afterAll(() => {
    rt.loader.sync(undefined)
})

beforeEach(() => {
    resetWorld()
    rt.cache.clearCache()
    rt.breaker.resetBreaker()
})

type Path = 'engine' | 'fork'

// Runs one display parse on the chosen path and says whether the engine rendered it.
function render(path: Path, template: string): { out: string; engine: boolean } {
    const options = displayOptions({ chara: world.char as never })
    if (path === 'fork') {
        return { out: rt.fork(template, options), engine: false }
    }
    const { out, attempt } = rt.attemptOf(template, options)
    return { out, engine: attempt?.ok === true }
}

describe('T24 a chat-variable change re-renders a display derived', () => {
    test.each<Path>(['engine', 'fork'])('%s path: the derived follows the variable and re-runs once per change', (path) => {
        const vars = $state<Record<string, string>>({})
        world.char.chats[0].scriptstate = vars
        const seen: string[] = []
        let runs = 0
        let engineRuns = 0
        const cleanup = $effect.root(() => {
            const view = $derived.by(() => {
                runs++
                const rendered = render(path, '[{{getvar::x}}]')
                if (rendered.engine) {
                    engineRuns++
                }
                return rendered.out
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
        expect(engineRuns).toBe(path === 'engine' ? 3 : 0)
        cleanup()
    })

    test('both paths show the same text for the same variable', () => {
        const vars = $state<Record<string, string>>({})
        world.char.chats[0].scriptstate = vars
        for (const value of ['a', '{{user}}', '<user>', '']) {
            vars['$x'] = value
            expect(render('engine', '<{{getvar::x}}>').out).toBe(render('fork', '<{{getvar::x}}>').out)
        }
    })
})
