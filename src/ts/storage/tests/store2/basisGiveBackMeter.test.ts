// @vitest-environment node
/**
 * `noteBasisGiveBack` is a measurement-only counter: with the switch on, a settle that gave back a basis records what the
 * reset took and what was given back; with the switch off, nothing is recorded. Labels: new-rule diagnostics (the counter
 * has no release-build path, so these are diagnostics, not save-rule guards).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const flag = vi.hoisted(() => ({ measure: true }))

vi.mock('src/ts/process/memory/measureFlag', () => ({
    get MEASURE() {
        return flag.measure
    },
}))

import { previousFrom } from '../../store2/codec'
import { createKeyMint } from '../../store2/commit'
import { createSaveEncoder, type SavePassRequest, type SaveEncoder } from '../../store2/saveEncoder'
import { startSavePass, type SavePassMeterHandle } from '../../store2/savePassMeter'
import type { Database } from '../../database.svelte'
import { buildSmall, encodeWith, fakeLists, seededEnv, type Obj } from './codecFixtures'

const NOW = 1_700_000_000_000

type MeterGlobal = { __risuSavePassMeter?: SavePassMeterHandle }

function meterOf(): SavePassMeterHandle {
    const found = (globalThis as MeterGlobal).__risuSavePassMeter
    if (found === undefined) {
        throw new Error('The meter handle is not installed.')
    }
    return found
}

function request(extra: Partial<SavePassRequest> = {}): SavePassRequest {
    return { marked: new Set(), modules: false, whole: false, ...extra }
}

function encoderOf(db: Database): SaveEncoder {
    return createSaveEncoder({ previous: previousFrom(encodeWith(db)), lists: fakeLists, env: seededEnv(77), now: () => NOW })
}

beforeEach(() => {
    flag.measure = true
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'risu-measure-savepass' ? 'on' : null })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    startSavePass()
    meterOf().reset()
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    delete (globalThis as MeterGlobal).__risuSavePassMeter
})

/** An encoder that acknowledged a and b, then a tainted unchanged plan of a: the reset took two bases and re-proved one. */
async function taintedPlan() {
    const db = JSON.parse(JSON.stringify(buildSmall(4))) as Obj as unknown as Database
    const encoder = encoderOf(db)
    const a = (db.characters[0] as { chaId: string }).chaId
    const b = (db.characters[1] as { chaId: string }).chaId
    const first = await encoder.plan(db, request({ marked: new Set([a, b]) }))
    await first.commitRequest().build({ mint: createKeyMint(seededEnv(901), null).mint, seq: 2, now: NOW })
    first.acknowledge()
    const view = async (chaId: string) => await encoder.plan(db, request({ viewOnly: new Set([chaId]) }))
    expect((await view(a)).viewed).toEqual([a])
    expect((await view(b)).viewed).toEqual([b])
    const plan = await encoder.plan(db, request({ marked: new Set([a]), viewBasisReset: true }))
    expect(plan.unchanged).toBe(true)
    return plan
}

describe('the basis give-back counter', () => {
    test('with the switch on, one settle records the bases the reset took and the bases given back', async () => {
        const plan = await taintedPlan()
        expect(meterOf().basisGiveBack()).toEqual({ settles: 0, taken: 0, givenBack: 0 })
        plan.settleUnchanged()
        expect(meterOf().basisGiveBack()).toEqual({ settles: 1, taken: 2, givenBack: 1 })
    })

    test('with the switch off, a settle records nothing', async () => {
        const plan = await taintedPlan()
        vi.stubGlobal('localStorage', { getItem: () => null })
        plan.settleUnchanged()
        expect(meterOf().basisGiveBack()).toEqual({ settles: 0, taken: 0, givenBack: 0 })
    })

    test('reset clears the tally', async () => {
        const plan = await taintedPlan()
        plan.settleUnchanged()
        meterOf().reset()
        expect(meterOf().basisGiveBack()).toEqual({ settles: 0, taken: 0, givenBack: 0 })
    })
})
