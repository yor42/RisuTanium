// T34: the seeded generative differential. Templates come from the grammar in cbsGen.test-helpers.ts (names built from
// nested output, computed `#each` headers over temp vars and chat variables, char-code and escaped braces, `{#` openers,
// role tags, glued braces, and dates with the whole timestamp vocabulary). Each one runs through the real router and the
// fork alone, in display and display-script options. A mismatch passes only for a case the generator tagged as Tier C.
// The case count is fixed so the run time is deterministic; the seeds and the count are in the test names, and a long run
// is opt-in with RCBS_LONG=1 (RCBS_SEED overrides the first seed to replay a failure).
// REAL: the wasm, loader, engine, host, router and the fork parser. MOCKED: the database, the stores and the asset URL.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { bootRealEngine, displayOptions, displayScriptOptions, pinClock, resetWorld, unpinClock, world, type RealEngine } from 'src/ts/parser/rcbs/tests/realEngine.test-helpers'
import type { RisuChatParserArg } from 'src/ts/parser/parser.svelte'
import { genRcbsCase, RCBS_GEN_VARS, seededRandom } from './cbsGen.test-helpers'

vi.mock('@panpka/rapidcbs/rcbs.wasm?url', async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.wasmUrl())
vi.mock(import('src/ts/storage/database.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.database() as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/globalApi.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.globalApi())
vi.mock(import('src/ts/stores.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('src/ts/stores.svelte'))

const LONG = process.env.RCBS_LONG === '1'
const FIRST_SEED = Number(process.env.RCBS_SEED ?? 20261224)
// Calibrated so each test runs well under the 20 s test timeout; the long run is uncapped by the default budget.
const CASES_PER_SEED = LONG ? 60000 : 6000
const SEEDS = [FIRST_SEED, FIRST_SEED + 1]

let rt: RealEngine

beforeAll(async () => {
    pinClock()
    rt = await bootRealEngine()
}, 60_000)

afterAll(() => {
    rt.loader.sync(undefined)
    unpinClock()
})

beforeEach(() => {
    resetWorld()
    rt.cache.clearCache()
    rt.breaker.resetBreaker()
})

afterEach(() => {
    expect(rt.loader.rcbsLoaderState()).toBe('ready')
})

type OptionSet = 'display' | 'display-script'
const optionsFor = (set: OptionSet): RisuChatParserArg =>
    set === 'display' ? displayOptions({ chara: world.char as never }) : displayScriptOptions()

function setVars(): void {
    world.char.chats[0].scriptstate = Object.fromEntries(Object.entries(RCBS_GEN_VARS).map(([key, value]) => ['$' + key, value]))
}

describe.each<OptionSet>(['display', 'display-script'])('T34 %s options', (set) => {
    // Compatibility guard for the shapes the router accepts; regression reproducer for M56, M59 and M66 (an assembled
    // date or comment the router no longer refuses shows up as a mismatch on an untagged case).
    test.each(SEEDS)(`seed %i, ${CASES_PER_SEED} cases`, (seed) => {
        const next = seededRandom(seed)
        const options = optionsFor(set)
        let engine = 0
        let tagged = 0
        const mismatches: string[] = []
        for (let i = 0; i < CASES_PER_SEED; i++) {
            const { template, tierC } = genRcbsCase(next)
            resetWorld()
            setVars()
            const fork = rt.fork(template, options)
            resetWorld()
            setVars()
            const { out, attempt } = rt.attemptOf(template, options)
            if (attempt?.ok) {
                engine++
            }
            if (tierC) {
                tagged++
            }
            if (out !== fork && !tierC) {
                mismatches.push(`case ${i} ${JSON.stringify(template)} fork=${JSON.stringify(fork)} routed=${JSON.stringify(out)}`)
            }
        }
        expect(mismatches.slice(0, 5)).toEqual([])
        // The run is not vacuous: a good share of the cases are rendered by the engine, and some cases are Tier C.
        expect(engine).toBeGreaterThan(CASES_PER_SEED / 10)
        expect(tagged).toBeGreaterThan(0)
    }, 60_000)
})

describe('T34 the generator', () => {
    test('the same seed gives the same cases', () => {
        const first = seededRandom(7)
        const second = seededRandom(7)
        for (let i = 0; i < 50; i++) {
            expect(genRcbsCase(first)).toEqual(genRcbsCase(second))
        }
    })
})
