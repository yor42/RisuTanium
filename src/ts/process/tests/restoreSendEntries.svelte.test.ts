// @vitest-environment jsdom

/**
 * The entries that begin a chat send (#2546): `sendChat`, the composer's send and auto mode refuse while the native
 * restore copy runs, before the chat's own gate is asked. `activeUnits.has` is the chat gate's first read, so it is the
 * probe: not read while the flag is up, read once it clears. REAL: the flag, the three entries, `activeUnits`.
 * MOCKED: the store graph (stubbed to a selected chat) and the toast.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import 'src/ts/polyfill'
import { setNativeRestoreJob } from 'src/ts/drive/nativeRestoreFlag'

const h = vi.hoisted(() => ({ toast: vi.fn() }))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const db = { characters: [{ chaId: 'c1', type: 'character', chatPage: 0, chats: [{ id: 'k1', message: [] }] }] }
    return { DBState: { db }, selIdState: { selId: 0 }, selectedCharID: writable(0) }
})
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertToast: h.toast }))

import { activeUnits } from '../activeUnits'
import { sendChat } from '../index.svelte'
import { runAutoMode, sendMain } from '../composerActions.svelte'

const LINE = 'A restore is running. Try again when it has finished.'
let has: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    h.toast.mockClear()
    // A held chat makes the chat gate refuse, so a call that passes the flag ends there and starts nothing.
    has = vi.spyOn(activeUnits, 'has').mockReturnValue(true)
})
afterEach(() => {
    setNativeRestoreJob(false)
    has.mockRestore()
})

describe('sendChat', () => {
    const origin = { chaId: 'c1', chatId: 'k1' } as never
    test('is refused before the chat gate while the copy runs, and reaches it once the flag clears', async () => {
        setNativeRestoreJob(true)
        expect(await sendChat(-1, { origin })).toBe(false)
        expect(has).not.toHaveBeenCalled()
        setNativeRestoreJob(false)
        expect(await sendChat(-1, { origin })).toBe(false)
        expect(has).toHaveBeenCalled()
    })
})

describe('the composer send', () => {
    test('is refused with the line before the chat gate, and reaches it once the flag clears', async () => {
        setNativeRestoreJob(true)
        await sendMain({} as never, false)
        await vi.waitFor(() => expect(h.toast).toHaveBeenCalledExactlyOnceWith(LINE))
        expect(has).not.toHaveBeenCalled()
        setNativeRestoreJob(false)
        await sendMain({} as never, false)
        expect(has).toHaveBeenCalled()
    })
})

describe('auto mode', () => {
    test('is refused with the line before the chat gate, and reaches it once the flag clears', async () => {
        setNativeRestoreJob(true)
        await runAutoMode({} as never)
        await vi.waitFor(() => expect(h.toast).toHaveBeenCalledExactlyOnceWith(LINE))
        expect(has).not.toHaveBeenCalled()
        setNativeRestoreJob(false)
        await runAutoMode({} as never)
        expect(has).toHaveBeenCalled()
    })
})
