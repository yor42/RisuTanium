import { afterEach, describe, expect, test } from 'vitest'
import type { DbWriteMark } from '../characterSaveMarks'
import { marksStatics, noteStaticsWriteMark, setStaticsSignalLive, staticsWriteGeneration } from '../staticsWriteSignal'

/**
 * The statics write generation (#1589). Labels: N (new behaviour: red on the base by construction, the module does not
 * exist there, so it is not a regression reproducer) and the classifier rows T-FS (fail-safe for a future mark kind).
 * The generation is `null` while no live hook backs it, and every mark kind except those positively unrelated to statics
 * bumps it, so a kind added later fails safe.
 */

afterEach(() => {
    setStaticsSignalLive(false)
})

function bumped(mark: DbWriteMark): boolean {
    setStaticsSignalLive(true)
    const before = staticsWriteGeneration()
    noteStaticsWriteMark(mark)
    return staticsWriteGeneration() !== before
}

describe('T-GEN (N): the generation reads null while not live and counts while live', () => {
    test('null before going live and after going off; a number while live', () => {
        setStaticsSignalLive(false)
        expect(staticsWriteGeneration()).toBeNull()
        setStaticsSignalLive(true)
        expect(typeof staticsWriteGeneration()).toBe('number')
        setStaticsSignalLive(false)
        expect(staticsWriteGeneration()).toBeNull()
    })

    test('going live and going off each change the number, so no memo survives an off period', () => {
        setStaticsSignalLive(true)
        const first = staticsWriteGeneration()
        setStaticsSignalLive(false)
        setStaticsSignalLive(true)
        const second = staticsWriteGeneration()
        expect(second).not.toBe(first)
        setStaticsSignalLive(true)
        expect(staticsWriteGeneration()).not.toBe(second)
    })

    test('a mark while not live is never visible as a number', () => {
        setStaticsSignalLive(false)
        noteStaticsWriteMark({ kind: 'root', prop: 'db' })
        expect(staticsWriteGeneration()).toBeNull()
    })

    test('reading the generation does not change it', () => {
        setStaticsSignalLive(true)
        const before = staticsWriteGeneration()
        expect(staticsWriteGeneration()).toBe(before)
    })
})

describe('T-FS (N): the classifier is fail-safe', () => {
    test('the kinds that can carry a statics write bump', () => {
        expect(bumped({ kind: 'setting', key: 'statics' })).toBe(true)
        expect(bumped({ kind: 'root', prop: 'db' })).toBe(true)
        expect(bumped({ kind: 'fallback', cause: 'error', id: undefined })).toBe(true)
        expect(bumped({ kind: 'fallback', cause: 'noCharId', id: 'x' })).toBe(true)
    })

    test('the kinds positively unrelated to statics do not bump', () => {
        expect(bumped({ kind: 'owner', id: 'a' })).toBe(false)
        expect(bumped({ kind: 'owner', id: 'a', view: true })).toBe(false)
        expect(bumped({ kind: 'placed', id: 'a' })).toBe(false)
        expect(bumped({ kind: 'listShape', prop: '0' })).toBe(false)
        expect(bumped({ kind: 'listWhole' })).toBe(false)
        expect(bumped({ kind: 'setting', key: 'temperature' })).toBe(false)
    })

    test('a kind the classifier has never heard of bumps', () => {
        // The cast is the test boundary: a future kind reaches the classifier as a value the type does not name.
        expect(bumped({ kind: 'somethingNew' } as unknown as DbWriteMark)).toBe(true)
    })

    test('marksStatics agrees with the bump', () => {
        expect(marksStatics({ kind: 'setting', key: 'statics' })).toBe(true)
        expect(marksStatics({ kind: 'setting', key: 'other' })).toBe(false)
        expect(marksStatics({ kind: 'listWhole' })).toBe(false)
        expect(marksStatics({ kind: 'somethingNew' } as unknown as DbWriteMark)).toBe(true)
    })

    test('noting a malformed mark never throws and still bumps', () => {
        setStaticsSignalLive(true)
        const before = staticsWriteGeneration()
        expect(() => { noteStaticsWriteMark(null as unknown as DbWriteMark) }).not.toThrow()
        expect(staticsWriteGeneration()).not.toBe(before)
    })
})
