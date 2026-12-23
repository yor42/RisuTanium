// T32 (the `utcOffset` tap on the pinned SDK, with the D-5 boundary) and T26b (card text that holds a literal row hit is
// refused at ingress, never evaluated by the engine).
// REAL: the pinned wasm. T32 drives the SDK directly with a counting host; T26b drives the whole router. MOCKED: the
// database, the stores and the asset URL.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { dropPanpkaRcbs, initPanpkaRcbs, rcbsChatParser, type RCBSHost } from '@panpka/rapidcbs'
import { bootRealEngine, displayOptions, pinClock, resetWorld, unpinClock, wasmBytes, world, type RealEngine } from './realEngine.test-helpers'

vi.mock('@panpka/rapidcbs/rcbs.wasm?url', async () => (await import('./realEngine.test-helpers')).worldModules.wasmUrl())
vi.mock(import('../../../storage/database.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.database() as unknown as typeof import('../../../storage/database.svelte'))
vi.mock(import('../../../globalApi.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.globalApi())
vi.mock(import('../../../stores.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('../../../stores.svelte'))

const BS = String.fromCharCode(92)
const esc = (s: string): string => s.replaceAll('{', BS + 'u007b').replaceAll('}', BS + 'u007d')
const NOW = Date.UTC(2026, 3, 2, 15, 4, 5)

const offsets: number[] = []
const countingHost: RCBSHost<object> = {
    getText: () => undefined,
    getBool: () => false,
    getListItem: () => undefined,
    getListLen: () => 0,
    setChatVar: () => undefined,
    getChatVar: () => undefined,
    getGlobalVar: () => undefined,
    getCurrIndex: () => 0,
    getLastMsg: () => undefined,
    getMsgTime: () => undefined,
    isModuleEnabled: () => false,
    getModuleAsset: () => undefined,
    getModuleAssetLen: () => 0,
    now: () => NOW,
    utcOffset(time) {
        offsets.push(time)
        return 0
    },
    random: () => 0.5,
}

// The offset calls one render makes, and its output.
function tap(template: string): { out: string; calls: number } {
    offsets.length = 0
    const out = rcbsChatParser(template, { compat: 'compat' })
    return { out, calls: offsets.length }
}

describe('T32 utcOffset tap liveness on the pinned SDK', () => {
    beforeAll(async () => {
        await initPanpkaRcbs(wasmBytes(), countingHost)
    })

    afterAll(() => {
        expect(dropPanpkaRcbs()).toBe(true)
    })

    const OPENERS = ['{{', '{#'] as const

    // Compatibility guard: it passes on the pinned SDK and fails when an SDK change moves a form across the boundary.
    describe.each(OPENERS)('opener %s', (open) => {
        const form = (body: string): string => open + body + '}}'

        test.each([
            'YYYY', 'YY', 'MMMM', 'MMM', 'MM', 'M', 'DD', 'D', 'dddd', 'ddd', 'd', 'HH', 'H', 'hh', 'h', 'mm', 'm', 'ss', 's', 'A', 'a', 'X', 'x', '[lit]', 'abc', ' ',
        ])('every format token taps once: date::%s', (token) => {
            expect(tap(form(`date::${token}`)).calls).toBe(1)
            expect(tap(form(`time::${token}`)).calls).toBe(1)
            expect(tap(form(`datetimeformat::${token}`)).calls).toBe(1)
        })

        test('a colon-prefixed format and a single-colon form tap', () => {
            expect(tap(form('date:::YYYY')).calls).toBe(1)
            expect(tap(form('date:::YYYY::5')).calls).toBe(1)
            expect(tap(form('time:HH')).calls).toBe(1)
            expect(tap(form('date:YYYY')).calls).toBe(1)
        })

        test('a format of 300 characters taps and one of 301 does not call and renders empty', () => {
            expect(tap(form('date::' + 'Y'.repeat(300))).calls).toBe(1)
            const long = tap(form('date::' + 'Y'.repeat(301)))
            expect(long.calls).toBe(0)
            expect(long.out).toBe('')
            expect(tap(form('date::' + 'Y'.repeat(301) + '::5')).calls).toBe(0)
        })

        test('an empty format makes no call and renders empty', () => {
            for (const body of ['date::', 'time::', 'datetimeformat::', 'date::::', 'date::::5', 'date:::']) {
                const result = tap(form(body))
                expect(result.calls, body).toBe(0)
                expect(result.out, body).toBe('')
            }
        })

        test('undated forms tap in every spelling', () => {
            for (const body of ['date', 'time', 'datetimeformat', 'DATE', 'Date::YYYY', 'date_time_format::YYYY', ' date ', 'da te::YYYY', 'date-time-format::YYYY', 'TIME', 'dateTimeFormat::YYYY', 'DateTimeFormat', 'time_::HH']) {
                expect(tap(form(body)).calls, body).toBe(1)
            }
        })

        // D-5: a non-finite or over-range timestamp makes no callback and the engine keeps the tag as written.
        test.each(['Infinity', '-Infinity', '1e309', '1e400', '8640000000000001000', '1e20', '1e300'])('timestamp %s makes no call and keeps the tag', (stamp) => {
            const result = tap(form(`date::YYYY::${stamp}`))
            expect(result.calls).toBe(0)
            expect(result.out).toContain(`date::YYYY::${stamp}`)
        })

        test('the boundary: 8.64e18 itself taps', () => {
            const result = tap(form('date::YYYY::8640000000000000000'))
            expect(result.calls).toBe(1)
            expect(tap(form('date::YYYY::9e15')).calls).toBe(1)
            expect(tap(form('date::YYYY::-0')).calls).toBe(1)
            // A timestamp that does not parse as a number taps too: only the non-finite and over-range values skip the call.
            expect(tap(form('date::YYYY::NaN')).calls).toBe(1)
        })
    })

    test('an assembled date taps through every route that reaches the evaluator', () => {
        const routes = [
            '{{#each ["' + esc('{{date::YYYY::1700000000}}') + '"] as x}}{{slot::x}}{{/each}}',
            '{{#each ["{{unicodedecode::123}}{{unicodedecode::123}}date::YYYY::1700000000{{unicodedecode::125}}{{unicodedecode::125}}"] as x}}{{slot::x}}{{/each}}',
            '{{#each ["::YYYY-MM-DD::1700000000"] as m}}{{date{{slot::m}}}}{{/each}}',
        ]
        for (const route of routes) {
            expect(tap(route).calls, route).toBe(1)
        }
    })

    test('an assembled non-finite date makes no call (the tag is kept, and the output backstop sees it)', () => {
        const result = tap('{{#each ["' + esc('{{date::YYYY::Infinity}}') + '"] as x}}{{slot::x}}{{/each}}')
        expect(result.calls).toBe(0)
        expect(result.out).toBe('{{date::YYYY::Infinity}}')
    })

    test('a comment, an unknown name and a non-date time macro never call the tap', () => {
        for (const template of ['a{{// c}}b', 'a{{zzz::1}}b', '{{unixtime}}|{{isotime}}']) {
            expect(tap(template).calls, template).toBe(0)
        }
    })
})

describe('T26b host text that holds a Tier B hit is refused at ingress', () => {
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

    // Regression reproducer for M35 (host strings unscanned: a date would reach the engine and be refused at
    // `evaluation`, a `{#//` at `backstop`), M57 and M65 (the consumed non-finite case completes on the engine and
    // differs from the fork).
    test.each([
        '{{// x}}',
        '{#// x}}',
        '{{date::YYYY::0}}',
        '{#date::YYYY::0}}',
        '{{length::{{date::YYYY::Infinity}}}}',
    ])('description %j is refused at ingress and the output equals the fork', (card) => {
        world.char.desc = card
        const options = displayOptions({ chara: world.char as never })
        const fork = rt.fork('[{{description}}]', options)
        const { out, attempt } = rt.attemptOf('[{{description}}]', options)
        expect(attempt).toEqual({ ok: false, kind: 'host-text', stage: 'ingress' })
        expect(out).toBe(fork)
    })

    test('a description without a row hit is rendered by the engine and equals the fork', () => {
        world.char.desc = 'plain {{user}}'
        const options = displayOptions({ chara: world.char as never })
        const { out, attempt } = rt.attemptOf('[{{description}}]', options)
        expect(attempt?.ok).toBe(true)
        expect(out).toBe(rt.fork('[{{description}}]', options))
    })
})
