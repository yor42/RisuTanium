/**
 * T-guard-b: the guard on the three write paths of schedule records (MC-13207, MC-350). The list writer refuses a new or
 * edited entry that carries a grant, handle, alias or approval member; the state file refuses a step that would write one into
 * any member; a member a newer build stored stays byte for byte and never blocks a write. The state file's page store module is
 * replaced by a memory store, as in `scheduleState.test.ts`. The mutants "createSchedule skips the guard", "updateSchedule
 * skips the guard", "updateSchedule refuses a stored member too", "putState skips the guard", "putState judges the id keys",
 * "putState refuses a kept member" and "the guard strips instead of refusing" turn these red; the lifecycle test is the
 * structural check that the run entries, ledger, arms and day this build writes stay clean.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { DBState } from '../../../../stores.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

const rig = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})

import { createSchedule, updateSchedule } from '../scheduleStore'
import { readSchedules } from '../scheduleList'
import { forbiddenMemberPaths } from '../scheduleRecordGuard'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { createStateFileClaimPort } from '../scheduleClaimPort'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests, updateScheduleState, writeScheduleArm, clearScheduleArmsForRestore } from '../scheduleState'

type Host = { utilitySchedules?: unknown }
const host = () => DBState.db as unknown as Host

function runItem(id: string, extra: Record<string, unknown> = {}): JsonObject {
    return {
        v: 1, id, action: 'run', target: { kind: 'utility', conversationId: 'c1' },
        trigger: { kind: 'wall', time: { h: 8, m: 0 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'hi',
        createdAt: 1, updatedAt: 2, ...extra,
    } as JsonObject
}

describe('the list writer', () => {
    beforeEach(() => {
        DBState.db = {} as unknown as Database
    })

    test.each([
        ['a top-level grant', { grant: { tool: 't' } }],
        ['a nested folder handle', { run: { presetId: 'p1', folderHandle: 'h' } }],
        ['an alias in the target', { target: { kind: 'utility', conversationId: 'c1', alias: 'a' } }],
        ['an approval in the trigger', { trigger: { kind: 'wall', time: { h: 8, m: 0 }, repeat: { kind: 'daily' }, approvals: [1] } }],
    ])('create refuses %s and stores nothing', (_name, extra) => {
        expect(createSchedule(runItem('a', extra))).toEqual({ ok: false, reason: 'forbidden-member' })
        expect(host().utilitySchedules).toBeUndefined()
    })

    test('create accepts a clean entry and keeps an unknown, harmless member', () => {
        expect(createSchedule(runItem('a', { later: { x: 1 } }))).toEqual({ ok: true })
    })

    test('update refuses an edit that adds one and keeps the stored entry', () => {
        createSchedule(runItem('a'))
        const state = readSchedules(host().utilitySchedules)
        if (state.kind !== 'list') {
            throw new Error('no list')
        }
        const before = JSON.stringify(host().utilitySchedules)
        expect(updateSchedule(state.items[0], (copy) => { (copy.run as JsonObject).approved = true })).toEqual({ ok: false, reason: 'forbidden-member' })
        expect(JSON.stringify(host().utilitySchedules)).toBe(before)
    })

    test('update of an entry that already holds a later build\'s member is allowed and keeps it', () => {
        host().utilitySchedules = [runItem('a', { grants: { kept: 1 } })]
        const state = readSchedules(host().utilitySchedules)
        if (state.kind !== 'list') {
            throw new Error('no list')
        }
        expect(updateSchedule(state.items[0], (copy) => { copy.text = 'new' })).toEqual({ ok: true })
        const list = host().utilitySchedules as JsonObject[]
        expect(list[0].grants).toEqual({ kept: 1 })
        expect(list[0].text).toBe('new')
        const again = readSchedules(host().utilitySchedules)
        if (again.kind !== 'list') {
            throw new Error('no list')
        }
        expect(updateSchedule(again.items[0], (copy) => { copy.approval = true })).toEqual({ ok: false, reason: 'forbidden-member' })
    })
})

describe('the state file', () => {
    let store: MemoryByteStore
    const text = () => new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))
    const put = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify(value)))
    const ARM = { hv: 1 as const, hash: 'h1', at: 7 }
    const refusals = { sealed: 'sealed', unsupported: 'unsupported', unreadable: 'unreadable', failed: 'failed' } as const

    beforeEach(() => {
        store = createMemoryByteStore()
        rig.store = store
        resetScheduleStateForTests()
        vi.spyOn(console, 'error').mockImplementation(() => { })
        vi.spyOn(console, 'warn').mockImplementation(() => { })
    })

    test('a step that adds a forbidden member to a ledger entry is refused with no write', async () => {
        put({ v: 1, arms: {} })
        const result = await updateScheduleState(
            (view) => ({ next: { ...view, ledger: { r1: { slot: 's', slotAt: 1, state: 'done', at: 2, folderHandle: 'h' } } }, result: 'ran' }), refusals)
        expect(result).toBe('failed')
        expect(store.writes).toEqual([])
        expect(JSON.parse(text())).toEqual({ v: 1, arms: {} })
    })

    test.each(['grants', 'approval', 'alias'])('a step that adds a top-level %s member is refused', async (name) => {
        put({ v: 1 })
        const result = await updateScheduleState((view) => ({ next: { ...view, [name]: {} }, result: 'ran' }), refusals)
        expect(result).toBe('failed')
        expect(store.writes).toEqual([])
    })

    test('a step on an absent file that adds one is refused and creates nothing', async () => {
        const result = await updateScheduleState((view) => ({ next: { ...view, grant: 1 }, result: 'ran' }), refusals)
        expect(result).toBe('failed')
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
    })

    test('a schedule id that names a grant is an ordinary key of arms and ledger', async () => {
        expect(await writeScheduleArm('grant-1', ARM)).toEqual({ ok: true })
        const result = await updateScheduleState(
            (view) => ({ next: { ...view, ledger: { 'handle-job': { slot: 's', slotAt: 1, state: 'done', at: 2 } } }, result: 'ran' }), refusals)
        expect(result).toBe('ran')
        expect(Object.keys(JSON.parse(text()).arms)).toEqual(['grant-1'])
    })

    test('a member a newer build stored is kept byte for byte through arm, step and clear writes', async () => {
        put({ v: 1, arms: {}, remind: { grants: { a: 1 }, handle: 'x' }, ledger: { r1: { slot: 's', slotAt: 1, state: 'done', at: 2, approval: 'older' } } })
        expect(await writeScheduleArm('r1', ARM)).toEqual({ ok: true })
        expect(await updateScheduleState((view) => ({ next: { ...view, day: { date: '2026-12-19', runs: 1, tokens: 0 } }, result: 'ran' }), refusals)).toBe('ran')
        const clear = await clearScheduleArmsForRestore()
        expect(clear.ok).toBe(true)
        const state = JSON.parse(text())
        expect(state.remind).toEqual({ grants: { a: 1 }, handle: 'x' })
        expect(state.ledger.r1.approval).toBe('older')
        expect(state.day).toEqual({ date: '2026-12-19', runs: 1, tokens: 0 })
        if (clear.ok) {
            clear.release()
        }
    })

    test('a step that changes a nested member in place is judged against the stored file, not its own change', async () => {
        put({ v: 1, ledger: { r1: { slot: 's', slotAt: 1, state: 'done', at: 2 } } })
        const result = await updateScheduleState((view) => {
            (view.ledger as Record<string, Record<string, unknown>>).r1.folderHandle = 'h'
            return { next: view, result: 'ran' }
        }, refusals)
        expect(result).toBe('failed')
        expect(store.writes).toEqual([])
    })

    test('a step that adds a second forbidden member beside a kept one is refused', async () => {
        put({ v: 1, remind: { grants: 1 } })
        const result = await updateScheduleState((view) => ({ next: { ...view, remind: { grants: 1, handles: 2 } }, result: 'ran' }), refusals)
        expect(result).toBe('failed')
        expect(store.writes).toEqual([])
    })

    test('the whole claim, attempt, settle, outcome and abandon lifecycle writes no forbidden member', async () => {
        const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
        const ME = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }
        put({ v: 1, arms: { r1: { hv: 1, hash: 'H', at: NOW - 3_600_000 } }, runs: { on: true } })
        resetScheduleClaimsForTests()
        const port = createStateFileClaimPort({ now: () => NOW, owner: ME })
        const claim = await port.claim({ id: 'r1', slot: '2026-12-19T11:59', slotAt: NOW - 60_000, armHash: 'H' })
        if (!claim.ok) {
            throw new Error('claim refused')
        }
        expect(await port.noteAttempt(claim.ticket, 2, 5)).toEqual({ ok: true })
        expect(await port.settle(claim.ticket, () => ({ state: 'done', tokens: 5 }))).toEqual({ ok: true })
        await port.recordOutcome({ id: 'r2', slot: 's2', slotAt: NOW - 1000, state: 'missed', reason: 'late' })
        await port.resolveAbandonedClaims()
        const state = JSON.parse(text())
        expect(Object.keys(state.ledger).sort()).toEqual(['r1', 'r2'])
        expect(forbiddenMemberPaths(state, ['arms', 'ledger'])).toEqual([])
    })
})
