import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createLuaStops, LUA_STOP_RECORDS_MAX, LUA_STOP_WAIT_MINUTES, type LuaStops } from './luaStops'

// Every test here is a compatibility guard of the new module's contract.
const MIN = 60000
let clock = 0

beforeEach(() => {
  clock = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
})

afterEach(() => {
  vi.restoreAllMocks()
})

// Stops the text and lets its wait end.
function stopAndWait(stops: LuaStops, code: string) {
  const minutes = stops.recordStop(code)
  clock += (minutes ?? 0) * MIN
  return minutes
}

describe('how long a stopped script stays off', () => {
  test('S1 repeated stops wait 5, 10, 20, 40, 60 and then 60 minutes', () => {
    const stops = createLuaStops()
    const waits = [1, 2, 3, 4, 5, 6].map(() => stopAndWait(stops, 'code'))
    expect(waits).toEqual([5, 10, 20, 40, 60, 60])
    expect(LUA_STOP_WAIT_MINUTES).toEqual([5, 10, 20, 40, 60])
  })

  test('S2 the script is off until the wait ends, whatever the wall clock says', () => {
    const stops = createLuaStops()
    stops.recordStop('code')
    const wall = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => wall + 24 * 60 * MIN)
    clock = 5 * MIN - 1
    expect(stops.isStopped('code')).toBe(true)
    clock = 5 * MIN
    expect(stops.isStopped('code')).toBe(false)
    expect(stops.isStopped('other')).toBe(false)
  })

  test('S3 a stop while the script is off records nothing and does not extend the wait', () => {
    const stops = createLuaStops()
    stops.recordStop('code')
    clock = 3 * MIN
    expect(stops.recordStop('code')).toBeNull()
    clock = 5 * MIN
    expect(stops.isStopped('code')).toBe(false)
    expect(stops.recordStop('code')).toBe(10)
  })

  test('S4 allow ends the wait and keeps the count; an unknown text is left alone', () => {
    const stops = createLuaStops()
    stops.allow('unknown')
    expect(stops.recordStop('unknown')).toBe(5)
    stops.recordStop('code')
    stops.allow('code')
    expect(stops.isStopped('code')).toBe(false)
    expect(stops.recordStop('code')).toBe(10)
  })
})

describe('how many records are kept', () => {
  test('S5 beyond the bound the oldest ended record is dropped and the newer ones keep their count', () => {
    const stops = createLuaStops()
    for (let k = 0; k < LUA_STOP_RECORDS_MAX; k++) {
      stops.recordStop(`code ${k}`)
    }
    clock = 5 * MIN
    stops.recordStop('newest')
    expect(stops.recordStop('code 0')).toBe(5)
    expect(stops.recordStop(`code ${LUA_STOP_RECORDS_MAX - 1}`)).toBe(10)
    clock += 5 * MIN
    expect(stops.recordStop('newest')).toBe(10)
  })

  test('S6 a record that is still waiting is never dropped', () => {
    const stops = createLuaStops()
    const codes = Array.from({ length: LUA_STOP_RECORDS_MAX + 5 }, (_, k) => `code ${k}`)
    for (const code of codes) {
      stops.recordStop(code)
    }
    expect(codes.filter((code) => !stops.isStopped(code))).toEqual([])
  })

  test('S7 a script stopped again counts as newest and outlives scripts stopped only before it', () => {
    const stops = createLuaStops()
    for (let k = 0; k < LUA_STOP_RECORDS_MAX; k++) {
      stops.recordStop(`code ${k}`)
    }
    clock = 5 * MIN
    expect(stops.recordStop('code 0')).toBe(10)
    clock += 10 * MIN
    stops.recordStop('newest')
    expect(stops.recordStop('code 0')).toBe(20)
    expect(stops.recordStop('code 1')).toBe(5)
  })
})
