// @vitest-environment node
/**
 * The memo commit controller (U-5, U-6, U-7, F3). (N) = new rule with a mutant that makes the row fail; (G) = guard.
 * U-5 runs through the real `saveOnHide` leave-flush registry (`flushPageBeforeLeaving`); the writers are the real ones
 * over a plain host. U-13 (the dirty mark) is in `characterMetaMemo.svelte.test.ts`.
 *
 * MOCKED: `globalApi.svelte` and `stores.svelte` (the full modules drag in the whole app), and the draft flush and the
 * in-flight registries `saveOnHide` reads. The save request is a spy; nothing is saved.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const { requestSaveNow } = vi.hoisted(() => ({ requestSaveNow: vi.fn() }))

vi.mock('./globalApi.svelte', () => ({
    requestSaveNow,
    hasUnsavedSaveMarks: vi.fn(() => false),
    requestNetSweep: vi.fn(),
}))
vi.mock('./stores.svelte', () => ({ DBState: { db: { characters: [] } } }))
vi.mock('./alert', () => ({ alertNormal: vi.fn(), alertError: vi.fn() }))
vi.mock('./draftContentOrphanGate', () => ({ flushPersistedDrafts: vi.fn(() => false) }))

import { MEMO_MAX, readCharMeta, type CharMetaHost } from './characterMeta'
import { MEMO_IDLE_MS, createMemoController } from './characterMetaMemo'
import { flushPageBeforeLeaving } from './process/saveOnHide'

type Host = { risutaniumCharMeta?: unknown, characters: { chaId?: string }[] }

function makeHost(meta?: unknown): Host {
    const host: Host = { characters: [{ chaId: 'A' }] }
    if (meta !== undefined) {
        host.risutaniumCharMeta = meta
    }
    return host
}

const memoOf = (host: Host): string | undefined => {
    const read = readCharMeta(host.risutaniumCharMeta)
    return read.kind === 'readable' ? read.value.entries.find((entry) => entry.chaId === 'A')?.memo : undefined
}

let cleanups: (() => void)[] = []

function controllerFor(host: Host, extra: Parameters<typeof createMemoController>[0] extends infer P ? Partial<P> : never = {}) {
    const requestSave = vi.fn()
    const controller = createMemoController({ chaId: 'A', host: () => host, requestSave, settle: () => {}, ...extra })
    cleanups.push(() => controller.dispose())
    return { controller, requestSave }
}

beforeEach(() => {
    requestSaveNow.mockClear()
    vi.useFakeTimers()
})

afterEach(() => {
    for (const cleanup of cleanups.splice(0)) {
        cleanup()
    }
    vi.useRealTimers()
})

describe('leave flush (U-5)', () => {
    test('(N) T2-N13 typed text is committed and a save requested by the page leave rule', () => {
        const host = makeHost()
        const controller = createMemoController({ chaId: 'A', host: () => host, settle: () => {} })
        cleanups.push(() => controller.dispose())
        controller.edit('typed just before Home')
        expect(memoOf(host)).toBeUndefined()

        flushPageBeforeLeaving()

        expect(memoOf(host)).toBe('typed just before Home')
        expect(requestSaveNow).toHaveBeenCalledTimes(1)
    })

    test('(N) T2-N14 a repeat flush with nothing new writes nothing and requests nothing', () => {
        const host = makeHost()
        const controller = createMemoController({ chaId: 'A', host: () => host, settle: () => {} })
        cleanups.push(() => controller.dispose())
        controller.edit('once')
        flushPageBeforeLeaving()
        const stored = JSON.stringify(host.risutaniumCharMeta)
        requestSaveNow.mockClear()

        flushPageBeforeLeaving()
        flushPageBeforeLeaving()

        expect(requestSaveNow).not.toHaveBeenCalled()
        expect(JSON.stringify(host.risutaniumCharMeta)).toBe(stored)
    })

    test('(N) retyping the stored text writes nothing and requests no save', () => {
        const host = makeHost({ v: 1, entries: [{ chaId: 'A', memo: 'same' }] })
        const { controller, requestSave } = controllerFor(host)
        controller.edit('same')
        controller.flush()
        expect(requestSave).not.toHaveBeenCalled()
    })

    test('(N) the leave flush is unregistered by dispose', () => {
        const remove = vi.fn()
        const register = vi.fn(() => remove)
        const { controller } = controllerFor(makeHost(), { register })
        expect(register).toHaveBeenCalledTimes(1)
        controller.dispose()
        expect(remove).toHaveBeenCalledTimes(1)
    })
})

describe('idle commit (U-6)', () => {
    test('(N) one second without an edit commits; an edit inside the second re-arms the timer', () => {
        const host = makeHost()
        const { controller, requestSave } = controllerFor(host)
        controller.edit('a')
        vi.advanceTimersByTime(MEMO_IDLE_MS - 1)
        expect(memoOf(host)).toBeUndefined()
        controller.edit('ab')
        vi.advanceTimersByTime(MEMO_IDLE_MS - 1)
        expect(memoOf(host)).toBeUndefined()
        vi.advanceTimersByTime(1)
        expect(memoOf(host)).toBe('ab')
        expect(requestSave).not.toHaveBeenCalled()
    })

    test('(N) blur commits at once and leaves no timer to write again', () => {
        const host = makeHost()
        const { controller } = controllerFor(host)
        controller.edit('now')
        controller.blur()
        expect(memoOf(host)).toBe('now')
        expect(vi.getTimerCount()).toBe(0)
    })

    test('(N) dispose commits the pending text, stops the timer and ignores later edits', () => {
        const host = makeHost()
        const { controller } = controllerFor(host)
        controller.edit('pending')
        controller.dispose()
        expect(memoOf(host)).toBe('pending')
        expect(vi.getTimerCount()).toBe(0)
        controller.edit('after')
        vi.advanceTimersByTime(MEMO_IDLE_MS * 2)
        expect(memoOf(host)).toBe('pending')
    })
})

describe('memo cap and unchanged results (U-7, F3)', () => {
    test('(N) 2,001 units held store 2,000, and a repeat flush requests no second save', () => {
        const host = makeHost()
        const { controller, requestSave } = controllerFor(host)
        controller.edit('x'.repeat(MEMO_MAX + 1))
        controller.flush()
        expect(memoOf(host)?.length).toBe(MEMO_MAX)
        expect(requestSave).toHaveBeenCalledTimes(1)
        controller.edit('x'.repeat(MEMO_MAX + 1))
        controller.flush()
        expect(requestSave).toHaveBeenCalledTimes(1)
    })

    test('(N) an empty text held against an absent memo writes nothing and requests no save', () => {
        const host = makeHost()
        const { controller, requestSave } = controllerFor(host)
        controller.edit('')
        controller.flush()
        expect(requestSave).not.toHaveBeenCalled()
        expect(host.risutaniumCharMeta).toBeUndefined()
    })

    test('(N) an unreadable meta announces once per controller and keeps its bytes', () => {
        const meta = { v: 5, entries: [] }
        const host = makeHost(meta)
        const announceUnreadable = vi.fn()
        const { controller, requestSave } = controllerFor(host, { announceUnreadable })
        controller.edit('one')
        controller.flush()
        controller.edit('two')
        controller.flush()
        expect(announceUnreadable).toHaveBeenCalledTimes(1)
        expect(requestSave).not.toHaveBeenCalled()
        expect(host.risutaniumCharMeta).toBe(meta)
        expect(meta).toEqual({ v: 5, entries: [] })
    })

    test('(G) a character that left is silent: nothing written, no notice, no save', () => {
        const host = makeHost()
        const announceUnreadable = vi.fn()
        const { controller, requestSave } = controllerFor(host, { announceUnreadable })
        host.characters.splice(0, 1)
        controller.edit('late')
        controller.flush()
        expect(announceUnreadable).not.toHaveBeenCalled()
        expect(requestSave).not.toHaveBeenCalled()
        expect(host.risutaniumCharMeta).toBeUndefined()
    })
})
