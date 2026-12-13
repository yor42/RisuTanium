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
