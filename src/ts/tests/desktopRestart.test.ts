/**
 * The desktop restart answer (`../desktopRestart`): one `launch_was_restart` call, an exact boolean maps to restore or
 * launch, everything else is unknown. FAKED: the invoke call. The command name is checked against lib.rs's handler list.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { desktopRestartSignal, resetDesktopRestartForTests, startDesktopRestartQuery } from '../desktopRestart'

beforeEach(() => {
    resetDesktopRestartForTests()
})

async function settle(): Promise<void> {
    await Promise.resolve()
    await Promise.resolve()
}

describe('T20: desktopRestartSignal', () => {
    test('true is restore, false is launch', async () => {
        startDesktopRestartQuery(vi.fn(async () => true))
        await settle()
        expect(desktopRestartSignal()).toBe('restore')
        resetDesktopRestartForTests()
        startDesktopRestartQuery(vi.fn(async () => false))
        await settle()
        expect(desktopRestartSignal()).toBe('launch')
    })

    test('pending is unknown', () => {
        startDesktopRestartQuery(() => new Promise<unknown>(() => { }))
        expect(desktopRestartSignal()).toBe('unknown')
    })

    test('before any query it is unknown', () => {
        expect(desktopRestartSignal()).toBe('unknown')
    })

    test('a rejection is unknown', async () => {
        startDesktopRestartQuery(vi.fn(async () => { throw new Error('state not managed') }))
        await settle()
        expect(desktopRestartSignal()).toBe('unknown')
    })

    test('a call that throws synchronously is unknown', () => {
        startDesktopRestartQuery(() => { throw new Error('no bridge') })
        expect(desktopRestartSignal()).toBe('unknown')
    })

    test.each([['"true"', 'true'], ['1', 1], ['undefined', undefined], ['null', null]])('a non-boolean answer of %s is unknown', async (_name, value) => {
        startDesktopRestartQuery(vi.fn(async () => value))
        await settle()
        expect(desktopRestartSignal()).toBe('unknown')
    })

    test('the query is sent once, with the command name the native side registers', () => {
        const call = vi.fn(async () => false)
        startDesktopRestartQuery(call)
        startDesktopRestartQuery(call)
        expect(call).toHaveBeenCalledTimes(1)
        const sent = (call.mock.calls[0] as unknown as [string])[0]
        expect(sent).toBe('launch_was_restart')
        const lib = readFileSync(resolve(__dirname, '../../../src-tauri/src/lib.rs'), 'utf8')
        const handlers = lib.slice(lib.indexOf('generate_handler!'))
        expect(handlers).toContain(sent)
    })
})
