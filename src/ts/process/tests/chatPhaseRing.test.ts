/**
 * The console-free chat phase ring (`../chatPhaseRing`): the three note functions record only while `MEASURE` is true,
 * the ring keeps the newest `CHAT_PHASE_RING_LIMIT` entries, a snapshot is a copy, and a failing note never reaches the
 * caller. A pass says nothing about a device; the build-level proof that a normal bundle carries no trace is
 * `util/checkReleaseDist.mjs`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const flag = vi.hoisted(() => ({ measure: true }))

vi.mock('../memory/measureFlag', () => ({
    get MEASURE() {
        return flag.measure
    },
}))

import { CHAT_PHASE_RING_LIMIT, cbsCallerOf, noteCbsParse, noteChatSelect, noteEditConfirm, noteLuaCall, noteScriptPass, noteSweepSize, type CbsCaller, type ChatPhaseRingHandle } from '../chatPhaseRing'

type RingGlobal = { __risuChatPhases?: ChatPhaseRingHandle }

function ringOf(): ChatPhaseRingHandle | undefined {
    return (globalThis as RingGlobal).__risuChatPhases
}

beforeEach(() => {
    flag.measure = true
})

afterEach(() => {
    ringOf()?.reset()
    delete (globalThis as RingGlobal).__risuChatPhases
})

describe('chat phase ring', () => {
    test('records select points, a script pass and an edit confirm in order; snapshot copies, reset empties', () => {
        noteChatSelect('start')
        noteChatSelect('flushed')
        noteChatSelect('bumped')
        noteScriptPass('editdisplay', performance.now(), 'miss', 2, 3)
        noteEditConfirm(performance.now())
        const ring = ringOf()
        expect(ring).toBeDefined()
        const snapshot = ring!.snapshot()
        expect(snapshot.map(record => record.kind)).toEqual(['select', 'select', 'select', 'script', 'edit'])
        expect(snapshot.slice(0, 3).map(record => record.kind === 'select' ? record.point : '')).toEqual(['start', 'flushed', 'bumped'])
        const first = snapshot[0]
        expect(first.kind === 'select' && first.sinceStartMs).toBe(0)
        const script = snapshot[3]
        expect(script.kind === 'script' && { mode: script.mode, cache: script.cache, scans: script.scans, earlyRejects: script.earlyRejects })
            .toEqual({ mode: 'editdisplay', cache: 'miss', scans: 2, earlyRejects: 3 })
        if (snapshot[0].kind === 'select') {
            snapshot[0].point = 'bumped'
        }
        const again = ring!.snapshot()[0]
        expect(again.kind === 'select' && again.point).toBe('start')
        ring!.reset()
        expect(ring!.snapshot()).toEqual([])
    })

    test('later select points report the time since the start point', () => {
        noteChatSelect('start')
        noteChatSelect('bumped')
        const [start, bumped] = ringOf()!.snapshot()
        expect(start.kind === 'select' && bumped.kind === 'select' && bumped.t - start.t === bumped.sinceStartMs).toBe(true)
    })

    test('keeps only the newest entries once past the cap', () => {
        for (let index = 0; index < CHAT_PHASE_RING_LIMIT + 25; index++) {
            noteScriptPass(`m${index}`, performance.now(), 'hit', 0, 0)
        }
        const snapshot = ringOf()!.snapshot()
        expect(snapshot).toHaveLength(CHAT_PHASE_RING_LIMIT)
        const modes = snapshot.map(record => record.kind === 'script' ? record.mode : '')
        expect(modes[0]).toBe('m25')
        expect(modes[modes.length - 1]).toBe(`m${CHAT_PHASE_RING_LIMIT + 24}`)
    })

    test('a note that throws never reaches the caller', () => {
        const hostile = new Proxy({}, { set() { throw new Error('refused') } })
        expect(() => noteChatSelect('start', hostile)).not.toThrow()
        expect(() => noteScriptPass('editdisplay', 0, 'hit', 0, 0, hostile)).not.toThrow()
        expect(() => noteEditConfirm(0, hostile)).not.toThrow()
        expect(() => noteCbsParse('other', 0, 0, true, hostile)).not.toThrow()
    })

    test('with the measurement flag off there is no global and nothing recorded', () => {
        flag.measure = false
        noteChatSelect('start')
        noteScriptPass('editdisplay', 0, 'hit', 0, 0)
        noteEditConfirm(0)
        noteCbsParse('display', 1, 10, false)
        expect(ringOf()).toBeUndefined()
    })
})

describe('cbs parse totals', () => {
    test('sums per caller, splits early returns from full scans, and appends after the ring records', () => {
        noteChatSelect('start')
        noteCbsParse('display', 2, 100, true)
        noteCbsParse('display', 3, 50, false)
        noteCbsParse('script', 1, 7, false)
        const snapshot = ringOf()!.snapshot()
        expect(snapshot.map(record => record.kind)).toEqual(['select', 'cbs', 'cbs'])
        const cbs = snapshot.flatMap(record => record.kind === 'cbs' ? [record] : [])
        expect(cbs.find(record => record.caller === 'display')).toEqual({ kind: 'cbs', caller: 'display', count: 2, ms: 5, chars: 150, earlyReturns: 1, fullScans: 1 })
        expect(cbs.find(record => record.caller === 'script')).toEqual({ kind: 'cbs', caller: 'script', count: 1, ms: 1, chars: 7, earlyReturns: 0, fullScans: 1 })
    })

    test('a flood of parses never evicts ring records, and reset clears the totals', () => {
        noteChatSelect('start')
        noteScriptPass('display', performance.now(), 'hit', 0, 0)
        for (let index = 0; index < CHAT_PHASE_RING_LIMIT + 500; index++) {
            noteCbsParse('other', 0, 1, true)
        }
        const snapshot = ringOf()!.snapshot()
        expect(snapshot.map(record => record.kind)).toEqual(['select', 'script', 'cbs'])
        const total = snapshot[2]
        expect(total.kind === 'cbs' && total.count).toBe(CHAT_PHASE_RING_LIMIT + 500)
        ringOf()!.reset()
        expect(ringOf()!.snapshot()).toEqual([])
    })

    test('a snapshot of the totals is a copy', () => {
        noteCbsParse('prompt', 1, 1, false)
        const first = ringOf()!.snapshot()[0]
        if (first.kind === 'cbs') {
            first.count = 99
        }
        const again = ringOf()!.snapshot()[0]
        expect(again.kind === 'cbs' && again.count).toBe(1)
    })
})

describe('lua call totals', () => {
    test('sum per entry and append after the cbs records; a flood never evicts ring records', () => {
        noteChatSelect('start')
        noteCbsParse('display', 1, 1, true)
        noteLuaCall('getFullChatMain', 2, 100)
        noteLuaCall('getFullChatMain', 3, 50)
        noteLuaCall('mode:start', 4, 0)
        for (let index = 0; index < CHAT_PHASE_RING_LIMIT + 500; index++) {
            noteLuaCall('getChat', 0, 1)
        }
        const snapshot = ringOf()!.snapshot()
        expect(snapshot.map(record => record.kind)).toEqual(['select', 'cbs', 'lua', 'lua', 'lua'])
        const lua = snapshot.flatMap(record => record.kind === 'lua' ? [record] : [])
        expect(lua.find(record => record.entry === 'getFullChatMain')).toEqual({ kind: 'lua', entry: 'getFullChatMain', count: 2, ms: 5, maxMs: 3, chars: 150 })
        expect(lua.find(record => record.entry === 'mode:start')).toEqual({ kind: 'lua', entry: 'mode:start', count: 1, ms: 4, maxMs: 4, chars: 0 })
        expect(lua.find(record => record.entry === 'getChat')?.count).toBe(CHAT_PHASE_RING_LIMIT + 500)
    })

    test('reset clears the totals and a snapshot of them is a copy', () => {
        noteLuaCall('engine:create', 1, 0)
        const first = ringOf()!.snapshot()[0]
        if (first.kind === 'lua') {
            first.count = 99
        }
        const again = ringOf()!.snapshot()[0]
        expect(again.kind === 'lua' && again.count).toBe(1)
        ringOf()!.reset()
        expect(ringOf()!.snapshot()).toEqual([])
    })

    test('a hostile target never reaches the caller and the flag off records nothing', () => {
        const hostile = new Proxy({}, { set() { throw new Error('refused') } })
        expect(() => noteLuaCall('getChat', 0, 0, hostile)).not.toThrow()
        flag.measure = false
        noteLuaCall('getChat', 1, 1)
        expect(ringOf()).toBeUndefined()
    })
})

describe('sweep size totals', () => {
    test('sum over calls, appear only after one, copy on snapshot and clear on reset; the flag off records nothing', () => {
        flag.measure = false
        noteSweepSize(5, 5)
        expect(ringOf()).toBeUndefined()
        flag.measure = true
        noteSweepSize(1000, 12)
        noteSweepSize(500, 8)
        expect(ringOf()!.snapshot()).toEqual([{ kind: 'sweepSize', count: 2, names: 1500, ms: 20 }])
        ringOf()!.reset()
        expect(ringOf()!.snapshot()).toEqual([])
        const hostile = new Proxy({}, { set() { throw new Error('refused') } })
        expect(() => noteSweepSize(1, 1, hostile)).not.toThrow()
    })
})

describe('cbsCallerOf', () => {
    const table: [string, Parameters<typeof cbsCallerOf>[0], CbsCaller][] = [
        ['no options', {}, 'other'],
        ['visualize', { visualize: true }, 'display'],
        ['visualize wins over a script condition', { visualize: true, cbsConditions: {} }, 'display'],
        ['runVar', { runVar: true }, 'chatvar'],
        ['cbsConditions', { cbsConditions: {} }, 'script'],
        ['cbsConditions wins over promptView', { cbsConditions: {}, promptView: {} }, 'script'],
        ['role with promptView', { role: 'user', promptView: {} }, 'role-prompt'],
        ['promptView alone', { promptView: {} }, 'prompt'],
        ['role alone', { role: 'user' }, 'other'],
    ]
    test.each(table)('%s', (_name, arg, expected) => {
        expect(cbsCallerOf(arg)).toBe(expected)
    })
})

describe('chat timeline', () => {
    type Observed = { startTime: number, duration: number }
    let deliver: ((entries: Observed[]) => void) | undefined
    let observeArg: { type?: string, buffered?: boolean } | undefined

    beforeEach(() => {
        deliver = undefined
        observeArg = undefined
        vi.resetModules()
        vi.stubGlobal('PerformanceObserver', class {
            constructor(callback: (list: { getEntries(): Observed[] }) => void) {
                deliver = entries => callback({ getEntries: () => entries })
            }
            observe(arg: { type?: string, buffered?: boolean }) {
                observeArg = arg
            }
        })
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    test('stamps each Lua call with its start and lays long tasks on the same clock, sorted', async () => {
        const mod = await import('../chatPhaseRing')
        const before = performance.now()
        mod.noteLuaCall('mode:editOutput', 5, 0)
        deliver!([{ startTime: before - 100, duration: 1100 }])
        const line = (globalThis as RingGlobal).__risuChatPhases!.timeline()
        expect(observeArg).toEqual({ type: 'longtask', buffered: true })
        expect(line.map(entry => entry.kind)).toEqual(['longtask', 'lua'])
        const lua = line[1]
        expect(lua.kind === 'lua' && lua.entry).toBe('mode:editOutput')
        expect(lua.t).toBeGreaterThanOrEqual(before - 5)
        expect(lua.ms).toBe(5)
        expect(line[0]).toEqual({ kind: 'longtask', t: before - 100, ms: 1100 })
    })

    test('keeps the newest CHAT_TIMELINE_LIMIT entries and reset clears them', async () => {
        const mod = await import('../chatPhaseRing')
        for (let i = 0; i < mod.CHAT_TIMELINE_LIMIT + 10; i++) {
            mod.noteLuaCall(`mode:${i}`, 1, 0)
        }
        const ring = (globalThis as RingGlobal).__risuChatPhases!
        const line = ring.timeline()
        expect(line).toHaveLength(mod.CHAT_TIMELINE_LIMIT)
        expect(line[0].kind === 'lua' && line[0].entry).toBe('mode:10')
        ring.reset()
        expect(ring.timeline()).toEqual([])
    })

    test('a browser without PerformanceObserver still records the Lua calls', async () => {
        vi.stubGlobal('PerformanceObserver', undefined)
        const mod = await import('../chatPhaseRing')
        mod.noteLuaCall('engine:create', 3, 0)
        expect((globalThis as RingGlobal).__risuChatPhases!.timeline().map(entry => entry.kind)).toEqual(['lua'])
    })

    test('records nothing and starts no observer when MEASURE is false', async () => {
        flag.measure = false
        const mod = await import('../chatPhaseRing')
        mod.noteLuaCall('mode:editOutput', 5, 0)
        expect(observeArg).toBeUndefined()
        expect((globalThis as RingGlobal).__risuChatPhases).toBeUndefined()
    })
})
