// @vitest-environment jsdom

/**
 * New starts are refused while the native restore copy runs (#2546), with the existing restore-running line and nothing
 * started. REAL: the flag, the helper, `sendChat`'s admission, `sendUtility`'s admission, `playMessageTTS`. MOCKED: the
 * toast and the speech engine.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import 'src/ts/polyfill'
import { language } from 'src/lang'
import { setNativeRestoreJob } from 'src/ts/drive/nativeRestoreFlag'

const h = vi.hoisted(() => ({ toast: vi.fn(), say: vi.fn(async () => {}) }))

// The store graph is stubbed to the few names these paths read, as the utility send tests do.
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { DBState: { db: {} }, selIdState: { selId: -1 }, selectedCharID: writable(-1) }
})
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertToast: h.toast }))
vi.mock('src/ts/process/tts', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/process/tts')>()), sayTTS: h.say }))

import { newSendRefusalIn } from '../sendAdmission'
import { nativeRestoreRefusesStart, refuseStartWhileNativeRestore } from '../restoreSendRefusal'

const LINE = 'A restore is running. Try again when it has finished.'

beforeEach(() => {
    h.toast.mockClear()
    h.say.mockClear()
})
afterEach(() => setNativeRestoreJob(false))

describe('the refusal text', () => {
    test('is the existing restore-running line', () => {
        expect(language.reminders.failSealed).toBe(LINE)
    })
})

describe('the helper', () => {
    test('refuses with a toast while the job flag is up, and is silent after it clears', async () => {
        setNativeRestoreJob(true)
        expect(nativeRestoreRefusesStart()).toBe(true)
        expect(refuseStartWhileNativeRestore()).toBe(true)
        await vi.waitFor(() => expect(h.toast).toHaveBeenCalledExactlyOnceWith(LINE), { timeout: 5000 })
        setNativeRestoreJob(false)
        h.toast.mockClear()
        expect(nativeRestoreRefusesStart()).toBe(false)
        expect(refuseStartWhileNativeRestore()).toBe(false)
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(h.toast).not.toHaveBeenCalled()
    })
})

describe('read-aloud press in a chat', () => {
    test('is refused during the copy and speaks again once the flag clears', async () => {
        setNativeRestoreJob(true)
        await (await import('../messageActions.svelte')).playMessageTTS(false, null, 'Hello', undefined as never)
        expect(h.say).not.toHaveBeenCalled()
        await vi.waitFor(() => expect(h.toast).toHaveBeenCalledExactlyOnceWith(LINE))
        setNativeRestoreJob(false)
        await (await import('../messageActions.svelte')).playMessageTTS(false, null, 'Hello', undefined as never)
        expect(h.say).toHaveBeenCalledOnce()
    })
})

describe('a utility run', () => {
    test('is refused as busy with the line, and only while the copy runs', async () => {
        setNativeRestoreJob(true)
        const refused = await (await import('../utility/utilityConversation.svelte')).sendUtility('no-such-preset', 'hi')
        expect(refused).toEqual({ status: 'refused', reason: 'busy', message: LINE })
        setNativeRestoreJob(false)
        const after = await (await import('../utility/utilityConversation.svelte')).sendUtility('no-such-preset', 'hi')
        expect(after.status === 'refused' && after.message).not.toBe(LINE)
    })
})

describe('a chat send', () => {
    test('is refused by the flag whatever the chat holds, and falls through to the chat gate once it clears', () => {
        const key = { chaId: 'c', chatId: 'k' }
        setNativeRestoreJob(true)
        expect(newSendRefusalIn(key)).toBe('restoring')
        expect(newSendRefusalIn(null)).toBe('restoring')
        setNativeRestoreJob(false)
        expect(newSendRefusalIn(key)).toBeNull()
    })
})
