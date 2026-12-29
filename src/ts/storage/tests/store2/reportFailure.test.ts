// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

// MOCKED: the alert modules `peerUi` imports; the wording under test shows no alert.
vi.mock(import('src/ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/alert'), () => ({
    alertSelect: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

import { changeLanguage, language } from 'src/lang'
import { Store2CommitRefusedError, Store2NotFlushedError } from 'src/ts/storage/store2/saveLoop'
import { CodecInputError, StubRefusedError } from 'src/ts/storage/store2/codec'
import { describeSaveFailure, saveFailureClassOf } from 'src/ts/storage/store2/ui/peerUi'
import { isServerUnreachable } from 'src/ts/storage/store2/serverUnreachable'
import { Store2UnknownOutcomeError } from 'src/ts/storage/store2/backend/errors'
import { StoreOutcomeUnknownError } from 'src/ts/storage/store/errors'
import { NodeHttpError } from 'src/ts/storage/store/nodeHttpStore'

/**
 * What a failing store2 save tells the person (`describeSaveFailure`, applied by `reportFailure` in `globalApi`): a
 * toast at the first failure, an alert once the attempts run out, and the technical text in the sub-message only.
 * Labels: new behaviour for the two store2 failures and the storage-full reminder cadence; guard for the unmapped rows (their behaviour is
 * the one the loop already had, in the language's words).
 */

beforeEach(() => {
    changeLanguage('en')
})

describe('the storage-full row keeps its sentence and its long wait, and reminds about once a minute', () => {
    test.each([1, 13, 25])('attempt %i: the toast, no alert, five seconds', (attempts) => {
        expect(describeSaveFailure(new Error('quota'), attempts, true)).toEqual({
            toast: language.saveStorageFull,
            alert: null,
            showRaw: false,
            waitMs: 5000,
        })
    })

    test.each([2, 3, 5, 12, 14, 24])('attempt %i: no toast, still no alert and still five seconds', (attempts) => {
        expect(describeSaveFailure(new Error('quota'), attempts, true)).toEqual({
            toast: null,
            alert: null,
            showRaw: false,
            waitMs: 5000,
        })
    })

    test('the sentence says the storage is full, the latest edits could not be saved yet and the app keeps retrying', () => {
        expect(language.saveStorageFull).toContain('Your storage is full')
        expect(language.saveStorageFull).toContain('Your latest edits could not be saved yet')
        expect(language.saveStorageFull).toContain('the app keeps retrying')
    })
})

describe('a commit the storage could not confirm', () => {
    const error = new Store2NotFlushedError()

    test('the first failure is a toast in plain words, with no alert yet', () => {
        expect(describeSaveFailure(error, 1, false)).toEqual({
            toast: language.saveNotFlushed,
            alert: null,
            showRaw: false,
            waitMs: 1000,
        })
    })

    test.each([2, 3, 4])('attempt %i: nothing is shown', (attempts) => {
        expect(describeSaveFailure(error, attempts, false)).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 1000 })
    })

    test('once the attempts run out the alert says it in plain words and the technical text is the sub-message', () => {
        const report = describeSaveFailure(error, 5, false)
        expect(report.alert).toEqual({ msg: language.saveNotFlushed, submsg: error.message })
        expect(report.alert?.msg).not.toContain(error.message)
        expect(report.showRaw).toBe(false)
    })
})

describe('a commit the store refused', () => {
    const error = new Store2CommitRefusedError('marker-present', 'a marker stands')

    test('the first failure is the retrying toast', () => {
        expect(describeSaveFailure(error, 1, false)).toEqual({
            toast: language.saveRetrying,
            alert: null,
            showRaw: false,
            waitMs: 1000,
        })
    })

    test('once the attempts run out the alert says the changes exist only in this tab, and the technical text is the sub-message', () => {
        const report = describeSaveFailure(error, 5, false)
        expect(report.alert).toEqual({ msg: language.saveEscalated, submsg: error.message })
        expect(report.alert?.msg).not.toContain('marker-present')
        expect(language.saveEscalated).toContain('They exist only in this tab')
    })
})

describe('a commit refusal the person is being asked about', () => {
    const error = new Store2CommitRefusedError('marker-present', 'a marker stands', true)

    test.each([1, 4, 5, 8])('attempt %i: no toast, no alert, no raw error, so the question is never covered', (attempts) => {
        expect(describeSaveFailure(error, attempts, false)).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 1000 })
    })

    test('it is still recorded as a refused commit', () => {
        expect(saveFailureClassOf(error, false)).toBe('commit-refused')
    })
})

describe('a failure without a wording of its own', () => {
    test('the first failure is the retrying toast and the error is shown as it is only once the attempts run out', () => {
        const error = new Error('held by more than one character')
        expect(describeSaveFailure(error, 1, false)).toEqual({ toast: language.saveRetrying, alert: null, showRaw: false, waitMs: 1000 })
        expect(describeSaveFailure(error, 4, false)).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 1000 })
        expect(describeSaveFailure(error, 5, false)).toEqual({ toast: null, alert: null, showRaw: true, waitMs: 1000 })
    })

    test('a value that is not an Error is reported as text', () => {
        const report = describeSaveFailure('plain text', 5, false)
        expect(report.showRaw).toBe(true)
        expect(report.alert).toBeNull()
    })
})

describe('a codec input error (an entry the save cannot encode, for example a non-object character slot)', () => {
    // Changed compatibility expectation (MC-1798): the presentation stays quiet for the idle liveCheck gate (one retrying toast, then nothing), the raw error is shown once at the fifth failure only, and the retry waits five seconds.
    const error = new CodecInputError('characters[3] is not an object.')

    test('it is the unmapped class', () => {
        expect(saveFailureClassOf(error, false)).toBe('other')
    })

    test('attempt 1 is the retrying toast, 2 to 4 are silent, 5 shows the error as it is, later attempts are silent again, and every retry waits five seconds', () => {
        expect(describeSaveFailure(error, 1, false)).toEqual({ toast: language.saveRetrying, alert: null, showRaw: false, waitMs: 5000 })
        for (const attempts of [2, 3, 4, 6, 7]) {
            expect(describeSaveFailure(error, attempts, false)).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 5000 })
        }
        expect(describeSaveFailure(error, 5, false)).toEqual({ toast: null, alert: null, showRaw: true, waitMs: 5000 })
    })
})

describe('an edited module stub', () => {
    const edited = new StubRefusedError('module', 'mod-1', null, { name: 'Edited module', reason: 'edited' })

    test.each([1, 2, 4, 5, 9])('attempt %i: no toast, no alert, no raw error, five seconds', (attempts) => {
        expect(describeSaveFailure(edited, attempts, false)).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 5000 })
    })

    test('it is its own failure class', () => {
        expect(saveFailureClassOf(edited, false)).toBe('module-edited')
    })

    test('guard: an uncarriable module stub, a character stub and a plain error keep the generic wording and class', () => {
        const uncarriable = new StubRefusedError('module', 'mod-1', null, { name: 'Edited module', reason: 'uncarriable' })
        const character = new StubRefusedError('character', 'cha-1', null)
        for (const error of [uncarriable, character, new Error('other')]) {
            expect(describeSaveFailure(error, 1, false)).toEqual({ toast: language.saveRetrying, alert: null, showRaw: false, waitMs: 1000 })
            expect(describeSaveFailure(error, 5, false).showRaw).toBe(true)
            expect(saveFailureClassOf(error, false)).toBe('other')
        }
    })

    test('guard: a full storage still wins over the edited stub', () => {
        expect(saveFailureClassOf(edited, true)).toBe('storage-full')
        expect(describeSaveFailure(edited, 1, true).toast).toBe(language.saveStorageFull)
    })
})

describe('a failure that is the device running out of disk (the fourth argument)', () => {
    // Reproducer (red before the change: the fourth argument was ignored and the closing row said the generic retrying text).
    const error = new Error('No space left on device (os error 28)')

    test('reproducer: attempt 1 is the device-full toast and the retry still waits one second', () => {
        expect(describeSaveFailure(error, 1, false, true)).toEqual({
            toast: language.saveDeviceStorageFull,
            alert: null,
            showRaw: false,
            waitMs: 1000,
        })
    })

    test.each([2, 3, 4])('guard: attempt %i shows nothing yet', (attempts) => {
        expect(describeSaveFailure(error, attempts, false, true)).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 1000 })
    })

    test.each([5, 6, 20])('reproducer: attempt %i is an alert with the device-full sentence and the technical text as sub-message', (attempts) => {
        const report = describeSaveFailure(error, attempts, false, true)
        expect(report.toast).toBeNull()
        expect(report.alert).toEqual({ msg: language.saveDeviceStorageFull, submsg: error.message })
        expect(report.alert?.msg).not.toContain('os error 28')
        expect(report.showRaw).toBe(false)
        expect(report.waitMs).toBe(1000)
    })

    test('the sentence tells the person to free device space, not that the browser is full', () => {
        expect(language.saveDeviceStorageFull).toContain('device storage is full')
        expect(language.saveDeviceStorageFull).not.toContain('browser')
    })

    test('guard: without the flag the same error keeps the generic wording (the default is false)', () => {
        expect(describeSaveFailure(error, 1, false)).toEqual({ toast: language.saveRetrying, alert: null, showRaw: false, waitMs: 1000 })
        expect(describeSaveFailure(error, 1, false, false)).toEqual({ toast: language.saveRetrying, alert: null, showRaw: false, waitMs: 1000 })
        expect(describeSaveFailure(error, 5, false, false).showRaw).toBe(true)
        expect(describeSaveFailure(error, 5, false).alert).toBeNull()
    })

    test('guard: the earlier rows win over the flag and keep their own wording and wait', () => {
        expect(describeSaveFailure(error, 1, true, true)).toEqual({ toast: language.saveStorageFull, alert: null, showRaw: false, waitMs: 5000 })
        const notFlushed = new Store2NotFlushedError()
        expect(describeSaveFailure(notFlushed, 1, false, true)).toEqual({ toast: language.saveNotFlushed, alert: null, showRaw: false, waitMs: 1000 })
        expect(describeSaveFailure(notFlushed, 5, false, true).alert).toEqual({ msg: language.saveNotFlushed, submsg: notFlushed.message })
        const refused = new Store2CommitRefusedError('marker-present', 'a marker stands')
        expect(describeSaveFailure(refused, 1, false, true).toast).toBe(language.saveRetrying)
        expect(describeSaveFailure(refused, 5, false, true).alert).toEqual({ msg: language.saveEscalated, submsg: refused.message })
        const asked = new Store2CommitRefusedError('marker-present', 'a marker stands', true)
        expect(describeSaveFailure(asked, 5, false, true)).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 1000 })
        const edited = new StubRefusedError('module', 'mod-1', null, { name: 'Edited module', reason: 'edited' })
        expect(describeSaveFailure(edited, 1, false, true)).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 5000 })
        const codec = new CodecInputError('characters[3] is not an object.')
        expect(describeSaveFailure(codec, 1, false, true)).toEqual({ toast: language.saveRetrying, alert: null, showRaw: false, waitMs: 5000 })
        expect(describeSaveFailure(codec, 5, false, true).showRaw).toBe(true)
    })

    test('guard: the failure class is chosen from the error and the quota flag only', () => {
        expect(saveFailureClassOf(error, false)).toBe('other')
        expect(saveFailureClassOf(error, true)).toBe('storage-full')
    })
})

describe('the words name the product RisuTanium', () => {
    test.each(['saveEscalated', 'saveNotFlushed'] as const)('%s', (key) => {
        expect(language[key]).toContain('RisuTanium')
        expect(language[key]).not.toContain('RisuAI')
    })
})

describe('which failures mean that the Node server was not reached', () => {
    const noAnswer = new TypeError('Failed to fetch')

    test.each([
        ['Chromium', noAnswer],
        ['Firefox', new TypeError('NetworkError when attempting to fetch resource.')],
        ['Safari', new TypeError('Load failed')],
        ['a write whose answer was lost, wrapped by the store and the backend', new Store2UnknownOutcomeError('lost', { cause: new StoreOutcomeUnknownError('write-checked', noAnswer) })],
        ['a proxy without its server', new NodeHttpError(502, 'read')],
        ['a proxy that waited in vain', new NodeHttpError(504, 'read')],
        ['a Cloudflare tunnel without its server', new NodeHttpError(530, 'read')],
    ])('new behaviour: %s', (_name, error) => {
        expect(isServerUnreachable(error)).toBe(true)
    })

    test.each([
        ['a programming error', new TypeError('x is not a function')],
        ['a server that answers with an error', new NodeHttpError(500, 'read')],
        ['a server that is out of upload space', new NodeHttpError(503, 'write-checked')],
        ['a refused sign-in', new NodeHttpError(401, 'read')],
        ['the text without a failed request', new Error('Failed to fetch')],
        ['a value that is not an Error', 'Failed to fetch'],
    ])('guard: not %s', (_name, error) => {
        expect(isServerUnreachable(error)).toBe(false)
    })

    test('guard: an error that is its own cause ends the search', () => {
        const error = new Error('loop')
        error.cause = error
        expect(isServerUnreachable(error)).toBe(false)
    })
})

describe('a failed save pass on a page of the Node server', () => {
    const untold = { unreachableTold: false, errorTold: false, passOwed: true }
    const unreachable = new TypeError('Failed to fetch')

    test('new behaviour: an unreachable server is told once in plain words and never as the raw error', () => {
        expect(describeSaveFailure(unreachable, 1, false, false, untold)).toEqual({ toast: language.saveServerUnreachable, alert: null, showRaw: false, waitMs: 1000, notice: 'unreachable' })
        for (const attempts of [2, 4]) {
            expect(describeSaveFailure(unreachable, attempts, false, false, { ...untold, unreachableTold: true })).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 1000, notice: 'unreachable' })
        }
        for (const attempts of [5, 6, 500]) {
            expect(describeSaveFailure(unreachable, attempts, false, false, { ...untold, unreachableTold: true })).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 5000, notice: 'unreachable' })
        }
    })

    test('new behaviour: a server that goes away after other failures is still told', () => {
        expect(describeSaveFailure(unreachable, 7, false, false, { ...untold, errorTold: true }).toast).toBe(language.saveServerUnreachable)
    })

    test('new behaviour: another error is shown as it is once, then only the notice stands', () => {
        const error = new Error('held by more than one character')
        expect(describeSaveFailure(error, 1, false, false, untold)).toEqual({ toast: language.saveRetrying, alert: null, showRaw: false, waitMs: 1000 })
        expect(describeSaveFailure(error, 5, false, false, untold)).toEqual({ toast: null, alert: null, showRaw: true, waitMs: 1000, notice: 'failing' })
        expect(describeSaveFailure(error, 6, false, false, { ...untold, errorTold: true })).toEqual({ toast: null, alert: null, showRaw: false, waitMs: 1000, notice: 'failing' })
    })

    test('new behaviour: with no change waiting, an unreachable server is not told and another error leaves no lasting notice', () => {
        const idle = { ...untold, passOwed: false }
        for (const attempts of [1, 5]) {
            expect(describeSaveFailure(unreachable, attempts, false, false, idle)).toEqual({ toast: null, alert: null, showRaw: false, waitMs: attempts === 1 ? 1000 : 5000 })
        }
        expect(describeSaveFailure(new Error('x'), 5, false, false, idle)).toEqual({ toast: null, alert: null, showRaw: true, waitMs: 1000 })
    })

    test('guard: without the Node page the same failure keeps its report at every attempt from the fifth on', () => {
        for (const attempts of [5, 6, 50]) {
            expect(describeSaveFailure(unreachable, attempts, false)).toEqual({ toast: null, alert: null, showRaw: true, waitMs: 1000 })
        }
    })

    test('guard: the failures with a wording of their own are the same with and without the Node page', () => {
        for (const error of [new Store2NotFlushedError(), new Store2CommitRefusedError('marker-present', 'a marker stands'), new CodecInputError('x')]) {
            for (const attempts of [1, 5, 6]) {
                expect(describeSaveFailure(error, attempts, false, false, untold)).toEqual(describeSaveFailure(error, attempts, false))
            }
        }
        expect(describeSaveFailure(unreachable, 1, true, false, untold)).toEqual(describeSaveFailure(unreachable, 1, true))
    })
})
