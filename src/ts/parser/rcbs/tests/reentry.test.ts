// T19: the re-entry flag lifecycle of an engine attempt, on the pinned wasm.
// REAL: the wasm, loader.ts, engine.ts, the host and the fork parser. MOCKED: the database, the stores and the asset URL
// (it hands the loader the installed wasm bytes). A re-entry or an error is produced by the real host reading
// `username` through an accessor that calls the parser or throws, so the failure happens inside the wasm render.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { bootRealEngine, displayOptions, resetWorld, world, type RealEngine } from './realEngine.test-helpers'

vi.mock('@panpka/rapidcbs/rcbs.wasm?url', async () => (await import('./realEngine.test-helpers')).worldModules.wasmUrl())
vi.mock(import('../../../storage/database.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.database() as unknown as typeof import('../../../storage/database.svelte'))
vi.mock(import('../../../globalApi.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.globalApi())
vi.mock(import('../../../stores.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('../../../stores.svelte'))

let rt: RealEngine
let userName: () => string = () => 'Alice'
let nestedParse = 0

beforeAll(async () => {
    Object.defineProperty(world.db, 'username', {
        configurable: true,
        get: () => userName(),
        set: () => undefined,
    })
    rt = await bootRealEngine()
}, 60_000)

afterAll(() => {
    rt.loader.sync(undefined)
    Object.defineProperty(world.db, 'username', { configurable: true, writable: true, value: 'Alice' })
})

beforeEach(() => {
    resetWorld()
    rt.cache.clearCache()
    rt.breaker.resetBreaker()
    nestedParse = 0
    userName = () => 'Alice'
})

afterEach(() => {
    expect(rt.loader.rcbsLoaderState()).toBe('ready')
})

const TEMPLATE = '[{{user}}] {{char}}'

// The host reads the user name while the wasm render runs; this stands for any host callback that parses. It parses
// once per arming, so the fork render that follows a refusal does not start another engine attempt and overwrite the
// record the test reads.
function reenterOnce(): () => string {
    let armed = true
    return () => {
        if (armed) {
            armed = false
            nestedParse++
            rt.parser.risuChatParser('{{char}}', displayOptions())
        }
        return 'Alice'
    }
}

describe('T19 re-entry flag lifecycle', () => {
    // Regression reproducer for M22 (the outer attempt keeps the engine result): the nested parse must make the outer
    // attempt a refusal, and the output must still be the fork's.
    test('(a) a parse started from the host abandons the outer attempt and the output equals the fork', () => {
        userName = reenterOnce()
        const forkOut = rt.fork(TEMPLATE, displayOptions())
        userName = reenterOnce()
        const { out, attempt } = rt.attemptOf(TEMPLATE, displayOptions())
        expect(nestedParse).toBe(2)
        expect(attempt).toEqual({ ok: false, kind: 're-entry', stage: 'engine' })
        expect(out).toBe(forkOut)
        expect(out).toBe('[Alice] Chara')
        expect(rt.cache.cacheSize()).toBe(0)
    })

    // Regression reproducer for M-S4j (`running` cleared only on success): after an engine error the next plain dispatch
    // must attempt and succeed, not be refused as a re-entry.
    test('(b) after an engine error the next plain macro dispatch attempts and succeeds', () => {
        userName = () => {
            throw new TypeError('host failure')
        }
        const first = rt.attemptOf(TEMPLATE, displayOptions())
        expect(first.attempt).toEqual({ ok: false, kind: 'engine', stage: 'engine' })
        userName = () => 'Alice'
        const next = rt.attemptOf('{{user}} and {{char}}', displayOptions())
        expect(next.attempt).toEqual({ ok: true, out: 'Alice and Chara' })
        expect(next.out).toBe('Alice and Chara')
    })

    test('(b) after a refusal from the host the next plain macro dispatch attempts and succeeds', () => {
        // `getListLen` refuses with no chat; a template that reads the message count reaches it.
        world.char.chats = []
        const first = rt.attemptOf('{{lastmessageid}}', displayOptions({ chara: world.char as never }))
        expect(first.attempt?.ok).toBe(false)
        resetWorld()
        const next = rt.attemptOf('{{user}} and {{char}}', displayOptions())
        expect(next.attempt).toEqual({ ok: true, out: 'Alice and Chara' })
    })

    // Regression reproducer for M-S4m (`abandoned` not reset at attempt start): once an abandoned attempt has ended, a
    // clean attempt must not inherit the flag.
    test('(c) after an abandoned attempt the next attempt is not abandoned', () => {
        userName = reenterOnce()
        expect(rt.attemptOf(TEMPLATE, displayOptions()).attempt).toMatchObject({ ok: false, kind: 're-entry' })
        userName = () => 'Alice'
        const next = rt.attemptOf(TEMPLATE, displayOptions())
        expect(next.attempt).toEqual({ ok: true, out: '[Alice] Chara' })
    })
})
