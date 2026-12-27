/**
 * The Node schedule gate: one holder, settled once from the server's caps, read by four surfaces. REAL: the holder, the page
 * storage mode, `utilityAvailable`, `utilityVisible`, `runsSupported` and `nodeCommandsOpen`. MOCKED: the byte-store kind (the
 * desktop/Android transport answers are the real ones, false in a test page). The mutants "a truthy caps value opens", "a later settle overrides the first", "a
 * rejecting reader opens or stays pending", "the Node clause ignores the gate" and "runsSupported drops the store2 check" turn
 * these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const store = vi.hoisted(() => ({ kind: 'node' as string }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStoreKind: async (): Promise<string> => store.kind }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: { utilitySchedules: [] } }, selIdState: { selId: -1 } }))

import { utilityVisible } from '../../../../../lib/Utility/utilityGate'
import { getPageStorageMode, setPageStorageMode } from '../../../../storage/pageStorageMode'
import { utilityAvailable } from '../../utilityAvailable'
import {
    loadNodeRunnerGate, nodeRunnerGateOpen, resetNodeRunnerGateForTests, setNodeRunnerGateForTests,
} from '../nodeRunnerGate'
import { runsSupported } from '../runCommands'
import { nodeCommandsOpen } from '../scheduleStateNode'

const nodeGlobal = globalThis as typeof globalThis & { __NODE__?: boolean }

beforeEach(() => {
    resetNodeRunnerGateForTests()
    store.kind = 'node'
    nodeGlobal.__NODE__ = true
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    resetNodeRunnerGateForTests()
    delete nodeGlobal.__NODE__
    setPageStorageMode({ kind: 'unset' })
})

describe('T4-4a the gate holder', () => {
    test('is closed before it settles and opens only for the JSON value true', async () => {
        expect(nodeRunnerGateOpen()).toBe(false)
        await loadNodeRunnerGate(async () => ({ scheduleRunner: true }))
        expect(nodeRunnerGateOpen()).toBe(true)
    })

    test.each([[false], [1], ['true'], [undefined], [null]])('stays closed for scheduleRunner %j', async (value) => {
        await loadNodeRunnerGate(async () => ({ scheduleRunner: value as boolean }))
        expect(nodeRunnerGateOpen()).toBe(false)
    })

    test('a rejecting reader, synchronous or not, settles closed and never rejects', async () => {
        await expect(loadNodeRunnerGate(async () => { throw new Error('caps') })).resolves.toBeUndefined()
        expect(nodeRunnerGateOpen()).toBe(false)
        resetNodeRunnerGateForTests()
        await expect(loadNodeRunnerGate(() => { throw new Error('sync') })).resolves.toBeUndefined()
        expect(nodeRunnerGateOpen()).toBe(false)
    })

    test('the first settle wins: a later answer never reopens or closes it, and the reader is not asked again', async () => {
        const first = vi.fn(async () => ({ scheduleRunner: true }))
        const second = vi.fn(async () => ({ scheduleRunner: false }))
        await loadNodeRunnerGate(first)
        await loadNodeRunnerGate(second)
        expect(second).not.toHaveBeenCalled()
        expect(nodeRunnerGateOpen()).toBe(true)
        resetNodeRunnerGateForTests()
        await loadNodeRunnerGate(async () => ({ scheduleRunner: false }))
        await loadNodeRunnerGate(async () => ({ scheduleRunner: true }))
        expect(nodeRunnerGateOpen()).toBe(false)
    })

    test('the test seam wins over the settled answer and null restores it', async () => {
        await loadNodeRunnerGate(async () => ({ scheduleRunner: true }))
        setNodeRunnerGateForTests(false)
        expect(nodeRunnerGateOpen()).toBe(false)
        setNodeRunnerGateForTests(null)
        expect(nodeRunnerGateOpen()).toBe(true)
    })
})

describe('T4-4b the schedule surfaces read the one gate, Utility does not', () => {
    async function surfaces(): Promise<boolean[]> {
        return [utilityAvailable(), utilityVisible(getPageStorageMode()), await runsSupported(), nodeCommandsOpen()]
    }

    test('on a Node store2 page Utility is open either way, and the schedule surfaces only with the gate open', async () => {
        expect(await surfaces()).toEqual([true, true, false, false])
        setNodeRunnerGateForTests(true)
        expect(await surfaces()).toEqual([true, true, true, true])
    })

    test('a page that is not store2 keeps the page surfaces closed', async () => {
        setNodeRunnerGateForTests(true)
        setPageStorageMode({ kind: 'read-only', reason: 'backend-unavailable' })
        const [available, visible, supported] = await surfaces()
        expect([available, visible, supported]).toEqual([false, false, false])
    })

    test('a build that is not a Node server build keeps utility closed whatever the gate says', async () => {
        setNodeRunnerGateForTests(true)
        delete nodeGlobal.__NODE__
        expect(utilityAvailable()).toBe(false)
        expect(utilityVisible({ kind: 'store2' } as never)).toBe(false)
    })
})
