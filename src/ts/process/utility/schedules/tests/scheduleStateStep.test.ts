/**
 * R-T3s and R-T3s-keep: `patchScheduleState`, the shared patch-shaped step, over a byte-store fake. The mutants "the step drops
 * its in-step seal check", "the step drops the seal check right before it runs", "the step writes over an unreadable file",
 * "the step runs outside the chain", "the step writes a state that does not read back loaded", "a non-object ledger is read as
 * empty and overwritten", "a malformed notify reads as on", "the step drops a member it was not asked to change" and "a patch
 * naming arms or v is applied" turn these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({
    store: null as unknown,
    kind: 'tauri' as 'tauri' | 'node',
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})

import { pruneLedgerPatch, recordPatch, switchPatch } from '../remindLedger'
import {
    SCHEDULE_STATE_KEY, clearScheduleArmsForRestore, readScheduleArms, resetScheduleStateForTests, patchScheduleState, writeScheduleArm,
    type ScheduleStatePatch,
} from '../scheduleState'

let store: MemoryByteStore
const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes))
const stored = () => dec(store.files.get(SCHEDULE_STATE_KEY))
const parsed = () => JSON.parse(stored() ?? 'null') as Record<string, unknown>
const put = (text: string) => store.files.set(SCHEDULE_STATE_KEY, enc(text))
const ARM = { hv: 1 as const, hash: 'h1', at: 7 }
const RECORD = { slot: '2026-12-19T09:00', slotAt: 1000, rev: 7, state: 'notified' as const, at: 2000 }
const patchOf = (patch: ScheduleStatePatch | null) => ({ patch, result: 'r' })

function gate(): { wait: Promise<void>, open: () => void } {
    let open = () => { }
    const wait = new Promise<void>((resolve) => { open = resolve })
    return { wait, open }
}

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.kind = 'tauri'
    resetScheduleStateForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

describe('patchScheduleState refusals', () => {
    test('a sealed page is refused before the chain: no read, no step, no write', async () => {
        await clearScheduleArmsForRestore()
        const readsBefore = store.reads.length
        const step = vi.fn(() => patchOf(null))
        expect(await patchScheduleState(step)).toEqual({ ok: false, reason: 'sealed' })
        expect(step).not.toHaveBeenCalled()
        expect(store.reads).toHaveLength(readsBefore)
        expect(store.writes).toEqual([])
    })

    test('a seal set while the step was queued refuses it as the first act in the step, before any read', async () => {
        const held = gate()
        const read = store.read.bind(store)
        store.read = async (key) => { await held.wait; return await read(key) }
        const first = readScheduleArms()
        const step = vi.fn(() => patchOf({ set: { ledger: {} } }))
        const queued = patchScheduleState(step)
        const clear = clearScheduleArmsForRestore()
        held.open()
        await first
        expect(await queued).toEqual({ ok: false, reason: 'sealed' })
        expect(step).not.toHaveBeenCalled()
        expect(store.reads).toHaveLength(1)
        expect((await clear).ok).toBe(true)
        expect(store.writes).toEqual([])
    })

    test('a seal set during the step\'s own read refuses it right before the step runs', async () => {
        put('{"v":1}')
        const held = gate()
        const read = store.read.bind(store)
        let started = 0
        store.read = async (key) => { started += 1; await held.wait; return await read(key) }
        const step = vi.fn(() => patchOf({ set: { ledger: {} } }))
        const update = patchScheduleState(step)
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(started).toBe(1)
        const clear = clearScheduleArmsForRestore()
        held.open()
        expect(await update).toEqual({ ok: false, reason: 'sealed' })
        expect(step).not.toHaveBeenCalled()
        await clear
        expect(parsed()).toEqual({ v: 1, arms: {} })
    })

    test('a store that is not Tauri\'s is unsupported and untouched', async () => {
        rig.kind = 'node'
        const step = vi.fn(() => patchOf({ set: { ledger: {} } }))
        expect(await patchScheduleState(step)).toEqual({ ok: false, reason: 'unsupported' })
        expect(step).not.toHaveBeenCalled()
        expect(store.writes).toEqual([])
    })

    test.each(['not json', '{"v":2,"arms":{}}', '[]', '{"v":1,"arms":3}'])('an unreadable file (%s) keeps its bytes and never runs the step', async (bytes) => {
        put(bytes)
        const step = vi.fn(() => patchOf({ set: { ledger: {} } }))
        expect(await patchScheduleState(step)).toEqual({ ok: false, reason: 'unreadable' })
        expect(step).not.toHaveBeenCalled()
        expect(stored()).toBe(bytes)
        expect(store.writes).toEqual([])
    })

    test('a read that throws is a failure with nothing written', async () => {
        store.failRead = () => new Error('disk')
        expect(await patchScheduleState(() => patchOf({ set: { ledger: {} } }))).toEqual({ ok: false, reason: 'failed' })
        expect(store.writes).toEqual([])
    })

    test('a step that throws is failed and writes nothing', async () => {
        put('{"v":1,"ledger":{"a":1}}')
        const before = stored()
        expect(await patchScheduleState(() => { throw new Error('boom') })).toEqual({ ok: false, reason: 'failed' })
        expect(stored()).toBe(before)
        expect(store.writes).toEqual([])
    })

    test('a patch that names v or arms, in set or remove, is failed and writes nothing', async () => {
        put('{"v":1,"arms":{"a":{"hv":1,"hash":"h","at":1}}}')
        const before = stored()
        for (const patch of [{ set: { arms: {} } }, { set: { v: 2 } }, { remove: ['arms'] }, { remove: ['v'] }, { set: { ledger: {} }, remove: ['arms'] }]) {
            expect(await patchScheduleState(() => patchOf(patch))).toEqual({ ok: false, reason: 'failed' })
        }
        expect(stored()).toBe(before)
        expect(store.writes).toEqual([])
    })

    test('a patched state that would not read back as loaded is failed and writes nothing', async () => {
        put('{"v":1}')
        const before = stored()
        const hostile = { toJSON: () => 'not a state' }
        expect(await patchScheduleState(() => patchOf({ set: { toJSON: hostile.toJSON } }))).toEqual({ ok: false, reason: 'failed' })
        expect(stored()).toBe(before)
        expect(store.writes).toEqual([])
    })

    test('a failing write is failed after the step ran', async () => {
        const step = vi.fn(() => patchOf({ set: { ledger: {} } }))
        store.failWrite = () => new Error('full')
        expect(await patchScheduleState(step)).toEqual({ ok: false, reason: 'failed' })
        expect(step).toHaveBeenCalledTimes(1)
    })
})

describe('patchScheduleState writes', () => {
    test('an absent file gives the step an empty v1 and is created by the patch', async () => {
        let seen: unknown
        const result = await patchScheduleState((state) => {
            seen = { ...state }
            return { patch: { set: { ledger: { a: 1 } } }, result: 42 }
        })
        expect(result).toEqual({ ok: true, result: 42 })
        expect(seen).toEqual({ v: 1 })
        expect(parsed()).toEqual({ v: 1, ledger: { a: 1 } })
    })

    test('a null patch writes nothing, not even an absent file, and answers the result', async () => {
        expect(await patchScheduleState(() => patchOf(null))).toEqual({ ok: true, result: 'r' })
        expect(store.writes).toEqual([])
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
    })

    test('the step sees what is stored now, a patch can remove members, and a __proto__ key stays an ordinary key', async () => {
        put('{"v":1,"ledger":{"a":1},"day":{"d":1}}')
        const result = await patchScheduleState((state) => ({
            patch: { set: { remind: { notify: false }, ['__proto__']: { p: 1 } }, remove: ['day'] }, result: Object.keys(state),
        }))
        expect(result).toEqual({ ok: true, result: ['v', 'ledger', 'day'] })
        expect(Object.keys(JSON.parse(stored() ?? '{}'))).toEqual(['v', 'ledger', 'remind', '__proto__'])
    })

    test('a step may not change the file by mutating its copy', async () => {
        put('{"v":1,"ledger":{"a":1}}')
        await patchScheduleState((state) => {
            ;(state as Record<string, unknown>).ledger = 'mutated'
            return patchOf(null)
        })
        expect(parsed()).toEqual({ v: 1, ledger: { a: 1 } })
    })

    test('an arm write started before the step finishes first; the step reads after that write resolves and both members survive', async () => {
        const held = gate()
        const events: string[] = []
        const read = store.read.bind(store)
        const write = store.write.bind(store)
        store.read = async (key) => { events.push('read'); return await read(key) }
        store.write = async (key, bytes, condition) => {
            events.push('write:start')
            await held.wait
            const done = await write(key, bytes, condition)
            events.push('write:end')
            return done
        }
        const arm = writeScheduleArm('a', ARM)
        const update = patchScheduleState(() => ({ patch: { set: { ledger: { x: 1 } } }, result: null }))
        await new Promise((resolve) => setTimeout(resolve, 0))
        held.open()
        expect(await arm).toEqual({ ok: true })
        expect(await update).toEqual({ ok: true, result: null })
        expect(events).toEqual(['read', 'write:start', 'write:end', 'read', 'write:start', 'write:end'])
        expect(parsed()).toEqual({ v: 1, arms: { a: ARM }, ledger: { x: 1 } })
    })

    test('an arm write queued behind the step lands after it and both members survive', async () => {
        const update = patchScheduleState(() => ({ patch: { set: { ledger: { x: 1 } } }, result: null }))
        const arm = writeScheduleArm('a', ARM)
        await update
        await arm
        expect(parsed()).toEqual({ v: 1, ledger: { x: 1 }, arms: { a: ARM } })
    })
})

describe('R-T3s-keep: every member the patch does not name is kept by the module', () => {
    const SEED = {
        v: 1, arms: { a: { hv: 1, hash: 'h', at: 1 }, odd: 5 }, day: { date: 'd', runs: 1 }, caps: { replyTokens: 3 },
        future: { x: [1] }, remind: { notify: true }, ledger: { a: { slot: '2026-12-19T09:00', slotAt: 1, state: 'missed', reason: 'reminders off', at: 1, rev: 7 } },
    }

    test.each<[string, (state: Readonly<Record<string, unknown>>) => ReturnType<typeof recordPatch>, string]>([
        ['a ledger record', (state) => recordPatch(state, 'a', RECORD), 'ledger'],
        ['a cleanup of ledger entries', (state) => pruneLedgerPatch(state, ['a']), 'ledger'],
        ['a switch write', (state) => switchPatch(state, false), 'remind'],
    ])('%s', async (_name, build, written) => {
        put(JSON.stringify(SEED))
        const result = await patchScheduleState((state) => {
            const built = build(state)
            return { patch: built.patch, result: built.outcome }
        })
        expect(result).toEqual({ ok: true, result: 'changed' })
        const after = parsed()
        for (const key of Object.keys(SEED)) {
            if (key !== written) {
                expect(after[key]).toEqual((SEED as Record<string, unknown>)[key])
            }
        }
        expect(after[written]).not.toEqual((SEED as Record<string, unknown>)[written])
    })
})

describe('F8: an unreadable reminder member writes nothing and the bytes stay', () => {
    test.each(['{"v":1,"ledger":[1]}', '{"v":1,"ledger":"x","arms":{}}', '{"v":1,"ledger":null}'])(
        'an unreadable ledger (%s) keeps its bytes when a record is attempted, and nothing is posted', async (bytes) => {
            put(bytes)
            let posted = 0
            const result = await patchScheduleState((state) => {
                const built = recordPatch(state, 'a', RECORD)
                if (built.outcome === 'changed') {
                    posted += 1
                }
                return { patch: built.patch, result: built.outcome }
            })
            expect(result).toEqual({ ok: true, result: 'unreadable' })
            expect(posted).toBe(0)
            expect(stored()).toBe(bytes)
            expect(store.writes).toEqual([])
        })

    test.each(['{"v":1,"remind":"x"}', '{"v":1,"remind":{"notify":"yes"}}', '{"v":1,"remind":[true]}'])(
        'an unreadable switch (%s) keeps its bytes when a switch write is attempted', async (bytes) => {
            put(bytes)
            const result = await patchScheduleState((state) => {
                const built = switchPatch(state, false)
                return { patch: built.patch, result: built.outcome }
            })
            expect(result).toEqual({ ok: true, result: 'unreadable' })
            expect(stored()).toBe(bytes)
            expect(store.writes).toEqual([])
        })

    test('an unreadable ledger does not stop a switch write, and an unreadable switch does not stop a record', async () => {
        put('{"v":1,"ledger":[1]}')
        await patchScheduleState((state) => { const built = switchPatch(state, false); return { patch: built.patch, result: null } })
        expect(parsed()).toEqual({ v: 1, ledger: [1], remind: { notify: false } })
        put('{"v":1,"remind":{"notify":"yes"}}')
        await patchScheduleState((state) => { const built = recordPatch(state, 'a', RECORD); return { patch: built.patch, result: null } })
        expect(parsed().remind).toEqual({ notify: 'yes' })
        expect(parsed().ledger).toMatchObject({ a: { state: 'notified' } })
    })
})

describe('the record-shape guard applies to a patched write', () => {
    test('a patch that adds a grant, handle, alias or approval member is failed and the bytes stay', async () => {
        put(JSON.stringify({ v: 1, arms: {} }))
        const before = stored()
        const result = await patchScheduleState(() => patchOf({ set: { remind: { notify: true, approvals: {} } } }))
        expect(result).toEqual({ ok: false, reason: 'failed' })
        expect(stored()).toBe(before)
    })

    test('a member of that kind a newer build stored stays as stored and does not block a patch elsewhere', async () => {
        put(JSON.stringify({ v: 1, arms: {}, handles: { x: 1 } }))
        const result = await patchScheduleState(() => patchOf({ set: { remind: { notify: false } } }))
        expect(result).toEqual({ ok: true, result: 'r' })
        expect(parsed().handles).toEqual({ x: 1 })
    })
})
