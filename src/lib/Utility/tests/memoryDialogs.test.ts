/**
 * T-1b (no DOM): the host registry and the one pending request of the memory dialogs. The mutants M2 (cancel maps to exclude),
 * M3 (secondary maps to include), M5 (the host's unmount leaves the promise pending), M6 (a second request replaces the first),
 * M55 (a second host is accepted), M56 (any token unregisters), M47 (the no-host path resolves silently) and the F8 mutants
 * (an unknown token answers, a second answer resolves again, `secondary` on a two-button request consents) turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { PatternWarningDef } from '../../Nexus/pattern/patternWarning'
import {
    answerRequest, beginMemoryBusy, endMemoryBusy, memoryBusy, pendingRequest, registerHost, requestConfirm, requestInclude,
    requestLegacyAnswer, resetMemoryDialogsForTests, unregisterHost,
} from '../memory/memoryDialogs.svelte'

const DEF: PatternWarningDef = { severity: 'confirm', headline: 'h', actions: { cancel: 'c', primary: 'p' } }

let errors: ReturnType<typeof vi.spyOn>

/** Tracks a promise so a test can tell pending from settled without awaiting it forever. */
function track<Value>(promise: Promise<Value>): { value: () => Value | undefined, settled: () => boolean } {
    let done = false
    let result: Value | undefined
    void promise.then((value) => {
        done = true
        result = value
    })
    return { value: () => result, settled: () => done }
}

async function flush(): Promise<void> {
    await Promise.resolve()
    await Promise.resolve()
}

beforeEach(() => {
    resetMemoryDialogsForTests()
    errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
    errors.mockRestore()
    resetMemoryDialogsForTests()
})

describe('no host', () => {
    test('every request resolves no-host and logs, and nothing becomes pending', async () => {
        await expect(requestLegacyAnswer()).resolves.toBe('no-host')
        await expect(requestInclude()).resolves.toBe('no-host')
        await expect(requestConfirm(DEF)).resolves.toBe('no-host')
        expect(errors).toHaveBeenCalledTimes(3)
        expect(pendingRequest()).toBeNull()
    })

    test('after the host unregisters, a request is no-host again', async () => {
        const host = {}
        registerHost(host)
        unregisterHost(host)
        await expect(requestConfirm(DEF)).resolves.toBe('no-host')
    })
})

describe('the one host', () => {
    test('the first registers; a second is refused with console.error; the same token again is fine', () => {
        const first = {}
        expect(registerHost(first)).toBe(true)
        expect(errors).not.toHaveBeenCalled()
        expect(registerHost({})).toBe(false)
        expect(errors).toHaveBeenCalledTimes(1)
        expect(registerHost(first)).toBe(true)
    })

    test('a refused host may not answer, and its unmount leaves the pending request and the registration alone', async () => {
        const first = {}
        const second = {}
        registerHost(first)
        registerHost(second)
        const pending = track(requestConfirm(DEF))
        answerRequest(second, 'confirm')
        unregisterHost(second)
        await flush()
        expect(pending.settled()).toBe(false)
        expect(pendingRequest()).not.toBeNull()
        answerRequest(first, 'confirm')
        await flush()
        expect(pending.value()).toBe('confirm')
    })

    test("only the registered token's unregister settles a pending request to its non-consent value", async () => {
        const first = {}
        registerHost(first)
        const legacy = track(requestLegacyAnswer())
        unregisterHost({})
        await flush()
        expect(legacy.settled()).toBe(false)
        unregisterHost(first)
        await flush()
        expect(legacy.value()).toBe('dismiss')
        expect(pendingRequest()).toBeNull()
    })

    test('the unmount of the host settles each request kind to its own non-consent value', async () => {
        for (const [make, expected] of [
            [() => requestLegacyAnswer(), 'dismiss'],
            [() => requestInclude(), 'cancel'],
            [() => requestConfirm(DEF), 'cancel'],
        ] as const) {
            const host = {}
            registerHost(host)
            const pending = track(make())
            unregisterHost(host)
            await flush()
            expect(pending.value()).toBe(expected)
        }
    })
})

describe('answers', () => {
    test('the older-chats question maps confirm to include, secondary to exclude and cancel to dismiss', async () => {
        const host = {}
        registerHost(host)
        for (const [button, expected] of [['confirm', 'include'], ['secondary', 'exclude'], ['cancel', 'dismiss']] as const) {
            const pending = track(requestLegacyAnswer())
            expect(pendingRequest()?.kind).toBe('legacy')
            answerRequest(host, button)
            await flush()
            expect(pending.value()).toBe(expected)
        }
    })

    test('requestInclude consents only on confirm; secondary is a cancel', async () => {
        const host = {}
        registerHost(host)
        for (const [button, expected] of [['confirm', 'include'], ['secondary', 'cancel'], ['cancel', 'cancel']] as const) {
            const pending = track(requestInclude())
            expect(pendingRequest()?.kind).toBe('include')
            answerRequest(host, button)
            await flush()
            expect(pending.value()).toBe(expected)
        }
    })

    test('requestConfirm consents only on confirm; secondary is a cancel', async () => {
        const host = {}
        registerHost(host)
        for (const [button, expected] of [['confirm', 'confirm'], ['secondary', 'cancel'], ['cancel', 'cancel']] as const) {
            const pending = track(requestConfirm(DEF))
            expect(pendingRequest()).toMatchObject({ kind: 'confirm', def: DEF })
            answerRequest(host, button)
            await flush()
            expect(pending.value()).toBe(expected)
        }
    })

    test('every outcome is a string, never a boolean', async () => {
        const host = {}
        registerHost(host)
        const outcomes: unknown[] = [await (async () => { unregisterHost(host); return requestInclude() })()]
        registerHost(host)
        const a = requestLegacyAnswer()
        const b = requestInclude()
        const c = requestConfirm(DEF)
        answerRequest(host, 'cancel')
        outcomes.push(await a, await b, await c)
        for (const outcome of outcomes) {
            expect(typeof outcome).toBe('string')
        }
    })

    test('an unknown token or no pending request does nothing', async () => {
        const host = {}
        registerHost(host)
        answerRequest(host, 'confirm')
        const pending = track(requestConfirm(DEF))
        answerRequest({}, 'confirm')
        await flush()
        expect(pending.settled()).toBe(false)
        answerRequest(host, 'cancel')
        await flush()
        expect(pending.value()).toBe('cancel')
    })

    test('a request resolves once: a later answer changes nothing and starts nothing', async () => {
        const host = {}
        registerHost(host)
        const pending = track(requestConfirm(DEF))
        answerRequest(host, 'cancel')
        answerRequest(host, 'confirm')
        await flush()
        expect(pending.value()).toBe('cancel')
        expect(pendingRequest()).toBeNull()
    })

    test('a second request while one is pending resolves to its non-consent value and leaves the first pending', async () => {
        const host = {}
        registerHost(host)
        const first = track(requestConfirm(DEF))
        const secondConfirm = track(requestConfirm(DEF))
        const secondLegacy = track(requestLegacyAnswer())
        const secondInclude = track(requestInclude())
        await flush()
        expect(secondConfirm.value()).toBe('cancel')
        expect(secondLegacy.value()).toBe('dismiss')
        expect(secondInclude.value()).toBe('cancel')
        expect(first.settled()).toBe(false)
        expect(pendingRequest()?.kind).toBe('confirm')
        answerRequest(host, 'confirm')
        await flush()
        expect(first.value()).toBe('confirm')
    })

    test('the trigger travels with the request', () => {
        const host = {}
        registerHost(host)
        const trigger = { tagName: 'BUTTON' } as unknown as HTMLElement
        void requestInclude(trigger)
        expect(pendingRequest()).toEqual({ kind: 'include', trigger })
    })
})

describe('busy', () => {
    test('begin is true once per assistant, end clears it, ids are independent', () => {
        expect(memoryBusy('a')).toBe(false)
        expect(beginMemoryBusy('a')).toBe(true)
        expect(beginMemoryBusy('a')).toBe(false)
        expect(beginMemoryBusy('b')).toBe(true)
        expect(memoryBusy('a')).toBe(true)
        endMemoryBusy('a')
        expect(memoryBusy('a')).toBe(false)
        expect(memoryBusy('b')).toBe(true)
    })
})
