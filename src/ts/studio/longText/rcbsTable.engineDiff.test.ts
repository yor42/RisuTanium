// T33: the whole-table differential in display and display-script options (the prompt column is the next stage's, MC-15820).
// Names are enumerated at test time from the registry (`registerCBS` with a capturing `registerFunction`), plus the block
// forms, every `#when` operator, the extended number vocabulary and the names the engine's own data section carries.
// Each case runs through the real router and through the fork alone; a case that differs fails the test and names the
// template and both outputs, which is how a name reaches `DENIED_NAMES`.
// REAL: the wasm, loader, engine, host, router and the fork parser. MOCKED: the database, the stores and the asset URL.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { bootRealEngine, displayOptions, displayScriptOptions, pinClock, resetWorld, unpinClock, world, type RealEngine } from 'src/ts/parser/rcbs/tests/realEngine.test-helpers'
import type { RisuChatParserArg } from 'src/ts/parser/parser.svelte'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock('@panpka/rapidcbs/rcbs.wasm?url', async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.wasmUrl())
vi.mock(import('src/ts/storage/database.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.database() as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/globalApi.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.globalApi())
vi.mock(import('src/ts/stores.svelte'), async () => (await import('src/ts/parser/rcbs/tests/realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('src/ts/stores.svelte'))

import { CBS_BLOCK_NAMES } from 'src/ts/parser/parser.svelte'
import { defaultCBSRegisterArg, registerCBS } from 'src/ts/cbs'

const LONG = process.env.RCBS_LONG === '1'

// Every name and alias the registry declares, doc_only registrations included (the fork keeps those as text).
function registryNames(): string[] {
    const names: string[] = []
    registerCBS({
        ...defaultCBSRegisterArg,
        registerFunction: (arg) => {
            names.push(arg.name, ...arg.alias)
        },
        getDatabase: () => ({}) as Database,
    })
    return [...new Set(names)]
}

// Lower-case identifier-shaped strings in the engine's own data section that the registry does not name.
function engineOnlyCandidates(known: ReadonlySet<string>): string[] {
    const bytes = readFileSync(resolve(process.cwd(), 'node_modules/@panpka/rapidcbs/dist/rcbs.wasm'))
    const strings = bytes.toString('latin1').match(/[ -~]{2,40}/g) ?? []
    const found = new Set(strings.filter((s) => /^[a-z][a-z0-9_-]*$/.test(s)))
    return [...found].filter((s) => !known.has(s)).sort()
}

const OPENERS = ['{{', '{#'] as const

const NUMBERS = LONG
    ? ['0', '-0', 'NaN', 'Infinity', '-Infinity', '1e309', '8639999999999', '8640000000001', '8640000000000000000', '8640000000000001000', '0x10', '1e3', '1.5', '1e20']
    : ['0', '-0', 'NaN', 'Infinity', '1e309', '8640000000001', '8640000000000001000', '0x10']

// The fork's `range` allocates one array element per unit up to its end value, so an end of Infinity or 8.6e12 exhausts
// memory in the fork itself before any comparison could be made. These names take only small numbers.
const LOOP_NAMES: ReadonlySet<string> = new Set(['range'])
const SMALL_NUMBERS = ['0', '-0', 'NaN', '0x10']

// Argument shapes of the fixed vocabulary: empty, text, JSON arrays and objects, braces, role tags, nested macros, numbers.
function casesOf(name: string): string[] {
    const cases: string[] = []
    for (const open of OPENERS) {
        const at = (body: string) => `${open}${name}${body}}}`
        cases.push(
            at(''),
            at('::a'),
            at('::a::b'),
            at(':a'),
            at('::["a","b"]'),
            at('::{"k":"v"}'),
            at('::{x}'),
            at('::<user>'),
            at('::{{user}}'),
            at('::a::{{char}}'),
        )
        for (const n of LOOP_NAMES.has(name) ? SMALL_NUMBERS : NUMBERS) {
            cases.push(at(`::${n}`), at(`::a::${n}`))
        }
    }
    return cases
}

const NAME_LIST = registryNames()
const KNOWN = new Set(NAME_LIST)

// The block forms and every `#when` operator the block matcher accepts, under both openers.
function blockCases(): string[] {
    const cases: string[] = []
    const values = ['1', '0', 'a', 'b', '']
    for (const open of OPENERS) {
        const head = (h: string, body: string, close: string) => `x${open}${h}}}${body}${close}y`
        for (const cond of ['1', '0', '', 'true', 'false', 'null', 'a']) {
            cases.push(head(`#if ${cond}`, 'A', '{{/if}}'), head(`#if_pure ${cond}`, 'A', '{{/if_pure}}'), head(`#if::${cond}`, 'A', '{{/if}}'))
        }
        cases.push(
            head('#pure', '{{user}}', '{{/pure}}'),
            head('#pure_display', '{{user}}', '{{/pure_display}}'),
            head('#puredisplay', '{{user}}', '{{/puredisplay}}'),
            head('#code', '{{user}} \\n', '{{/code}}'),
            head('#escape', '{{user}}', '{{/escape}}'),
            head('#escape::keep', '(a){{user}}', '{{/escape}}'),
            head('#each [1,2] as x', '<{{slot::x}}>', '{{/each}}'),
            head('#each::keep [1,2] as x', '<{{slot::x}}>', '{{/each}}'),
            head('#each a§b as x', '<{{slot::x}}>', '{{/each}}'),
            head('#func f', '[{{arg::1}}]', '{{/func}}{{call::f::z}}'),
            head('#func f', '[{{arg::1}}]', '{{/func}}'),
            head('#when::1', 'a{{:else}}b', '{{/when}}'),
            head('#when 0', 'a{{:else}}b', '{{/when}}'),
            head('#when::0', 'a', '{{/when}}'),
            head('#when::legacy::1', 'a', '{{/when}}'),
            head('#when::keep::1', ' a ', '{{/when}}'),
            head('#when::', 'a', '{{/when}}'),
            head('#codex', 'a', '{{/codex}}'),
            head('#', 'a', '{{/}}'),
            head('', 'a', '{{/}}'),
        )
        for (const a of values) {
            for (const b of values) {
                for (const op of ['is', 'isnot', 'and', 'or', '>', '<', '>=', '<=', 'tis', 'tisnot', 'vis', 'visnot']) {
                    cases.push(head(`#when::${a}::${op}::${b}`, 'y', '{{:else}}n{{/when}}'))
                }
            }
            for (const op of ['not', 'var', 'toggle', 'keep', 'legacy']) {
                cases.push(head(`#when::${op}::${a}`, 'y', '{{:else}}n{{/when}}'))
            }
            cases.push(head(`#when ${a}`, 'y', '{{/when}}'), head(`#when::keep::${a}::is::${a}`, 'y', '{{/when}}'))
        }
    }
    return cases
}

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

type Tally = { cases: number; engine: number; mismatches: string[] }

function runCases(set: OptionSet, templates: readonly string[], tally: Tally): void {
    const options = optionsFor(set)
    for (const template of templates) {
        // A case must see the same chat state on both sides, so each side starts from the defaults.
        resetWorld()
        const fork = rt.fork(template, options)
        resetWorld()
        const { out, attempt } = rt.attemptOf(template, options)
        tally.cases++
        if (attempt?.ok) {
            tally.engine++
        }
        if (out !== fork) {
            tally.mismatches.push(`${JSON.stringify(template)} fork=${JSON.stringify(fork)} routed=${JSON.stringify(out)}`)
        }
    }
}

const CHUNK = 24
const chunks = <T>(list: readonly T[]): T[][] => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK))

describe('T33 enumeration', () => {
    // Compatibility guard: the enumeration follows the registry, so a registration added later is covered automatically.
    test('the registry enumerates 179 registrations, and the block names are known to the parser', () => {
        expect(NAME_LIST.length).toBeGreaterThanOrEqual(179)
        expect(CBS_BLOCK_NAMES.length).toBeGreaterThan(5)
        expect(NAME_LIST).toContain('user')
        expect(NAME_LIST).toContain('date')
    })

    test('the symbol names and the engine-only candidates are in the table', () => {
        for (const symbol of ['(', ')', '<', '>', ';', '__']) {
            expect(NAME_LIST, symbol).toContain(symbol)
        }
        expect(engineOnlyCandidates(KNOWN).length).toBeGreaterThan(0)
    })
})

describe.each<OptionSet>(['display', 'display-script'])('T33 %s options', (set) => {
    // Compatibility guard for the names the engine and the fork both know; regression reproducer for M61 (a name whose
    // output differs and that is not routed to the fork).
    test.each(chunks(NAME_LIST).map((names, i) => [i, names] as const))('registry names, chunk %i', (_i, names) => {
        const tally: Tally = { cases: 0, engine: 0, mismatches: [] }
        runCases(set, names.flatMap(casesOf), tally)
        expect(tally.mismatches).toEqual([])
        expect(tally.cases).toBeGreaterThan(0)
    })

    test('the block forms and every #when operator', () => {
        const tally: Tally = { cases: 0, engine: 0, mismatches: [] }
        runCases(set, blockCases(), tally)
        expect(tally.mismatches).toEqual([])
        // The table is not vacuous: most block forms are rendered by the engine rather than refused.
        expect(tally.engine).toBeGreaterThan(tally.cases / 4)
    })

    test('names found only in the engine data section', () => {
        const tally: Tally = { cases: 0, engine: 0, mismatches: [] }
        runCases(set, engineOnlyCandidates(KNOWN).flatMap((name) => OPENERS.flatMap((open) => [`${open}${name}}}`, `${open}${name}::a}}`])), tally)
        expect(tally.mismatches).toEqual([])
    })

    test('the names listed by the design cases', () => {
        const names = ['unicodedecode', 'u', 'a', 'tempvar', 'settempvar', 'range', '?', 'xor', '(', ')', '<', '>', ';', '__']
        const forms = names.flatMap((name) => OPENERS.flatMap((open) => [`${open}${name}}}`, `${open}${name}::a}}`, `${open}${name}:a}}`]))
        const tally: Tally = { cases: 0, engine: 0, mismatches: [] }
        runCases(set, forms, tally)
        expect(tally.mismatches).toEqual([])
    })
})
