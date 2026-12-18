import { describe, expect, test, vi } from 'vitest'
import { compactEnter, compactLeave, maximizeAtBoot, QUICK_CHAT_EVENT } from './compactNative'

function deferred() {
    let resolve!: () => void
    let reject!: (error: Error) => void
    const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
}

describe('the wrappers use the native command names and pass no geometry', () => {
    test('enter takes no arguments and leave passes only the minimize flag', async () => {
        const call = vi.fn(async () => undefined)
        await compactEnter(call)
        await compactLeave(call, true)
        await compactLeave(call, false)
        expect(call.mock.calls).toEqual([
            ['quick_chat_compact_enter'],
            ['quick_chat_compact_leave', { minimize: true }],
            ['quick_chat_compact_leave', { minimize: false }],
        ])
    })

    test('the event name is the one the native handler emits', () => {
        expect(QUICK_CHAT_EVENT).toBe('risu-quick-chat')
    })
})

describe('T7: maximizeAtBoot leaves compact, then maximizes, then resolves', () => {
    test('maximize waits for a slow leave and the promise waits for maximize', async () => {
        const leave = deferred()
        const maximize = deferred()
        const log: string[] = []
        const call = vi.fn(async (command: string) => {
            log.push(command)
            await leave.promise
        })
        const window = { maximize: vi.fn(async () => { log.push('maximize'); await maximize.promise }) }
        let settled = false
        const done = maximizeAtBoot(window, call).then(() => { settled = true })
        await Promise.resolve()
        await Promise.resolve()
        expect(log).toEqual(['quick_chat_compact_leave'])
        expect(window.maximize).not.toHaveBeenCalled()
        leave.resolve()
        await vi.waitFor(() => expect(window.maximize).toHaveBeenCalledTimes(1))
        expect(settled).toBe(false)
        maximize.resolve()
        await done
        expect(settled).toBe(true)
        expect(call).toHaveBeenCalledWith('quick_chat_compact_leave', { minimize: false })
    })

    test('a rejected leave still maximizes and a rejected maximize still resolves', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        const call = vi.fn(async () => { throw new Error('leave failed') })
        const window = { maximize: vi.fn(async () => { throw new Error('maximize failed') }) }
        await expect(maximizeAtBoot(window, call)).resolves.toBeUndefined()
        expect(window.maximize).toHaveBeenCalledTimes(1)
        expect(log).toHaveBeenCalledTimes(2)
        log.mockRestore()
    })

    test('with no window neither call is made', async () => {
        const call = vi.fn(async () => undefined)
        await expect(maximizeAtBoot(null, call)).resolves.toBeUndefined()
        expect(call).not.toHaveBeenCalled()
    })
})
