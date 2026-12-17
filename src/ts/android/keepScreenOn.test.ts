// @vitest-environment happy-dom

/**
 * The screen flag a restore holds, against a fake host channel. A passing test says nothing about the native window flag.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createHostChannelFake } from './hostChannelFake'
import { connectHostBridge } from './hostBridge'
import { holdKeepScreenOn, resetKeepScreenOnForTest } from './keepScreenOn'
import { beginBusy } from '../process/memory/busyActions'

let fake: ReturnType<typeof createHostChannelFake>
const sent = () => fake.postedTo('keepScreenOn', 'set').map((message) => (message.args as unknown[])[0])

beforeEach(() => {
    resetKeepScreenOnForTest()
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    connectHostBridge()
})

afterEach(() => {
    window.dispatchEvent(new Event('pagehide'))
    delete window.__risuTaniumHost
    delete window.__risuTaniumKeepScreenOn
    connectHostBridge()
    vi.restoreAllMocks()
})

describe('holdKeepScreenOn', () => {
    test('the flag is set once for overlapping holds and cleared once when the last is released', () => {
        const first = holdKeepScreenOn()
        const second = holdKeepScreenOn()
        expect(sent()).toEqual([true])
        first()
        expect(sent()).toEqual([true])
        second()
        expect(sent()).toEqual([true, false])
    })

    test('a release is idempotent and never takes another hold with it', () => {
        const first = holdKeepScreenOn()
        const second = holdKeepScreenOn()
        first()
        first()
        expect(sent()).toEqual([true])
        second()
        expect(sent()).toEqual([true, false])
    })

    test('the page ending clears the flag, and a late release does not send again', () => {
        const release = holdKeepScreenOn()
        window.dispatchEvent(new Event('pagehide'))
        expect(sent()).toEqual([true, false])
        release()
        expect(sent()).toEqual([true, false])
    })

    test('without a host nothing is called and nothing throws', () => {
        delete window.__risuTaniumHost
        connectHostBridge()
        expect(() => holdKeepScreenOn()()).not.toThrow()
    })

    test('a throwing separate host object never rejects the hold', () => {
        delete window.__risuTaniumHost
        connectHostBridge()
        window.__risuTaniumKeepScreenOn = { set: () => { throw new Error('host gone') } }
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        const release = holdKeepScreenOn()
        expect(() => release()).not.toThrow()
    })

    test('the separate host object gets the same calls when no channel exists', () => {
        delete window.__risuTaniumHost
        connectHostBridge()
        const set = vi.fn()
        window.__risuTaniumKeepScreenOn = { set }
        holdKeepScreenOn()()
        expect(set.mock.calls).toEqual([[true], [false]])
    })
})

describe('a backup restore entry holds the screen', () => {
    test('a backupLoad entry sets the flag when it begins and clears it when it ends, however often end is called', () => {
        const busy = beginBusy('backupLoad')
        expect(sent()).toEqual([true])
        busy.end()
        busy.end()
        expect(sent()).toEqual([true, false])
    })

    test('a restore that ends through a throw in its caller still clears the flag', async () => {
        const run = async () => {
            const busy = beginBusy('backupLoad')
            try {
                throw new Error('restore failed')
            } finally {
                busy.end()
            }
        }
        await expect(run()).rejects.toThrow('restore failed')
        expect(sent()).toEqual([true, false])
    })

    test('other busy kinds leave the screen alone', () => {
        const busy = beginBusy('backupSave')
        busy.end()
        expect(sent()).toEqual([])
    })
})
