// @vitest-environment node
// The shared delete flow: the bounded store open, the target resolver, the keep-then-remove order and the
// delete-skip mark. The real adapter runs over the memory double; only the store open and the confirm are mocked.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { botPreset } from 'src/ts/storage/database.svelte'
import { createPresetKeepStore, type PresetKeepStore } from '../adapter'
import { KEEP_OPEN_TIMEOUT_MS, deleteConfirmText, keepStoreWithin, keepThenDelete, resolveKeepTarget } from '../deleteFlow'
import { isBeingDeleted, resetDeletingForTests, withDeleteSkip } from '../deleting'
import { markerKey } from '../layout'
import { createMemoryBackend, type MemoryKeepBackend } from '../memory'
import { language } from 'src/lang'

const mocks = vi.hoisted(() => ({
    open: undefined as undefined | (() => Promise<unknown>),
    confirms: [] as { message: string; settle: (answer: boolean) => void }[],
}))

vi.mock('src/ts/storage/presetKeep/idb', () => ({ getPresetKeepStore: () => mocks.open!() }))
vi.mock('src/ts/alert', () => ({
    alertConfirm: (message: string) => new Promise<boolean>((settle) => mocks.confirms.push({ message, settle })),
}))

function preset(name: string, id?: string): botPreset {
    return { name, mainPrompt: 'm', ...(id === undefined ? {} : { id }) } as botPreset
}

let backend: MemoryKeepBackend
let store: PresetKeepStore

beforeEach(() => {
    backend = createMemoryBackend()
    store = createPresetKeepStore(backend)
    mocks.open = async () => store
    mocks.confirms.length = 0
    resetDeletingForTests()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('keepStoreWithin', () => {
    test('R4e: a store that never opens gives null after the timeout', async () => {
        vi.useFakeTimers()
        mocks.open = () => new Promise(() => {})
        const answer = keepStoreWithin()
        let settled = false
        void answer.then(() => (settled = true))
        await vi.advanceTimersByTimeAsync(KEEP_OPEN_TIMEOUT_MS - 1)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        expect(await answer).toBeNull()
        expect(vi.getTimerCount()).toBe(0)
    })

    test('an open that rejects gives null', async () => {
        mocks.open = async () => {
            throw new Error('open failed')
        }
        expect(await keepStoreWithin()).toBeNull()
    })

    test('an open that settles in time gives the store and leaves no timer', async () => {
        vi.useFakeTimers()
        expect(await keepStoreWithin()).toBe(store)
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe('deleteConfirmText', () => {
    test('R4: with no store the text names permanent loss, with a store it is the classic question', () => {
        expect(deleteConfirmText('P1', store)).toBe(`${language.removeConfirm}P1`)
        const text = deleteConfirmText('P1', null)
        expect(text).toContain(`${language.removeConfirm}P1`)
        expect(text).toContain(language.presetDeleteUnrecoverable)
    })
})

describe('resolveKeepTarget', () => {
    const list = () => ({ botPresets: [preset('A', 'a'), preset('B', 'b'), preset('C')], botPresetsId: 1 })

    test('finds by id with the active state of that moment', () => {
        const db = list()
        expect(resolveKeepTarget(db, 'b')).toMatchObject({ index: 1, active: true })
        expect(resolveKeepTarget(db, 'a')).toMatchObject({ index: 0, active: false })
        db.botPresets.unshift(preset('N', 'n'))
        expect(resolveKeepTarget(db, 'b')).toMatchObject({ index: 2, active: false })
    })

    test('null for a missing id, a shared id and an id-less preset that was not held', () => {
        const db = list()
        expect(resolveKeepTarget(db, 'zz')).toBeNull()
        db.botPresets.push(preset('dup', 'a'))
        expect(resolveKeepTarget(db, 'a')).toBeNull()
        expect(resolveKeepTarget(db, '')).toBeNull()
    })

    test('an id-less preset is found by the held object only', () => {
        const db = list()
        const held = db.botPresets[2]
        expect(resolveKeepTarget(db, '', held)).toMatchObject({ index: 2, slot: held })
        db.botPresets[2] = preset('C')
        expect(resolveKeepTarget(db, '', held)).toBeNull()
    })

    test('a botPresetsId that is not an index is never active', () => {
        const db = { ...list(), botPresetsId: 1.5 }
        expect(resolveKeepTarget(db, 'b')?.active).toBe(false)
    })
})

describe('withDeleteSkip', () => {
    test('R4s: the mark is set while run executes and cleared after it, also after a throw', () => {
        let seen = false
        withDeleteSkip('p', () => {
            seen = isBeingDeleted('p')
        })
        expect(seen).toBe(true)
        expect(isBeingDeleted('p')).toBe(false)
        expect(() =>
            withDeleteSkip('p', () => {
                throw new Error('boom')
            }),
        ).toThrow('boom')
        expect(isBeingDeleted('p')).toBe(false)
    })
})

describe('keepThenDelete', () => {
    test('keeps the snapshot as a marker, then removes under the delete mark', async () => {
        let markedDuringRemove = false
        const outcome = await keepThenDelete({
            store,
            pid: 'p',
            snapshot: () => preset('P', 'p'),
            remove: () => {
                markedDuringRemove = isBeingDeleted('p')
                return 'done'
            },
        })
        expect(outcome).toEqual({ outcome: 'removed', value: 'done' })
        expect(markedDuringRemove).toBe(true)
        expect(isBeingDeleted('p')).toBe(false)
        expect(backend.data.has(markerKey('p'))).toBe(true)
        expect(backend.runs).toEqual([{ durability: 'strict' }])
    })

    test('R4c: remove runs only after the trash commits', async () => {
        const hold = backend.holdNext()
        const remove = vi.fn(() => 'done')
        const flow = keepThenDelete({ store, pid: 'p', snapshot: () => preset('P', 'p'), remove })
        await new Promise((resolve) => setTimeout(resolve, 5))
        expect(remove).not.toHaveBeenCalled()
        hold.release()
        await flow
        expect(remove).toHaveBeenCalledTimes(1)
    })

    test('a null snapshot is gone: nothing is kept and remove does not run', async () => {
        const remove = vi.fn(() => 'done')
        expect(await keepThenDelete({ store, pid: 'p', snapshot: () => null, remove })).toEqual({ outcome: 'gone' })
        expect(remove).not.toHaveBeenCalled()
        expect(backend.runs).toEqual([])
    })

    test('the snapshot is taken at entry, before the trash is awaited', async () => {
        const order: string[] = []
        const flow = keepThenDelete({
            store,
            pid: 'p',
            snapshot: () => {
                order.push('snapshot')
                return preset('P', 'p')
            },
            remove: () => 'done',
        })
        order.push('after call')
        await flow
        expect(order).toEqual(['snapshot', 'after call'])
    })

    test('R4: with no store no trash is attempted and no second confirm is asked', async () => {
        const remove = vi.fn(() => 'done')
        expect(await keepThenDelete({ store: null, pid: 'p', snapshot: () => preset('P', 'p'), remove })).toEqual({
            outcome: 'removed',
            value: 'done',
        })
        expect(mocks.confirms).toHaveLength(0)
    })

    test('R4b: a rejected trash asks again; cancel keeps the preset, confirm removes it', async () => {
        const failing: PresetKeepStore = {
            ...store,
            trash: async () => {
                throw new Error('disk full')
            },
        }
        const remove = vi.fn(() => 'done')
        const first = keepThenDelete({ store: failing, pid: 'p', snapshot: () => preset('P', 'p'), remove })
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(mocks.confirms.map((c) => c.message)).toEqual([language.presetDeleteStoreFailed])
        mocks.confirms.shift()!.settle(false)
        expect(await first).toEqual({ outcome: 'cancelled' })
        expect(remove).not.toHaveBeenCalled()

        const second = keepThenDelete({ store: failing, pid: 'p', snapshot: () => preset('P', 'p'), remove })
        await new Promise((resolve) => setTimeout(resolve, 0))
        mocks.confirms.shift()!.settle(true)
        expect(await second).toEqual({ outcome: 'removed', value: 'done' })
        expect(remove).toHaveBeenCalledTimes(1)
    })

    test('R4f: an id-less preset cannot be kept, so it asks the second confirm', async () => {
        const remove = vi.fn(() => 'done')
        const flow = keepThenDelete({ store, pid: '', snapshot: () => preset('P'), remove })
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(mocks.confirms).toHaveLength(1)
        mocks.confirms.shift()!.settle(true)
        await flow
        expect(remove).toHaveBeenCalledTimes(1)
        expect([...backend.data.keys()].some((key) => key.startsWith('v1/del/'))).toBe(false)
    })

    test('the delete mark is cleared when remove throws, and the error reaches the caller', async () => {
        await expect(
            keepThenDelete({
                store,
                pid: 'p',
                snapshot: () => preset('P', 'p'),
                remove: () => {
                    throw new Error('boom')
                },
            }),
        ).rejects.toThrow('boom')
        expect(isBeingDeleted('p')).toBe(false)
    })
})
