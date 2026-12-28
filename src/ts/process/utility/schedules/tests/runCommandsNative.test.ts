// @vitest-environment jsdom

/**
 * The scheduled-run commands with the host's copy in play (A2-T17 command side, T25, T26, T27's command bracket, A2-c, A2-h).
 * REAL: the commands, the revocation channel, the list and state-file writers and the conversation engine over a memory byte
 * store. FAKED: the host's `sync` and the probe state (answers are the host encoder's), the registry's local abort (a spy), the
 * boot's runner start and active port (a spy and a scripted port). The mutants "the database or state write before the
 * revocation", "the four unreadable-store codes refuse a delete", "a refused revocation still writes", "a resume revokes", "a
 * command skips end()", "the listing takes the arm from the host", "the listing ignores the host's ledger entry" and "switch off
 * aborts before its revocation passed" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { SchedSyncPatch, SchedSyncResult } from 'src/ts/android/schedHost'
import { rig } from './scheduledRunRig'

const host = vi.hoisted(() => ({
    state: 'open' as 'open' | 'dormant' | 'unavailable' | 'unknown' | 'pending',
    sync: undefined as unknown as (patch: unknown) => Promise<unknown>,
}))
const boot = vi.hoisted(() => ({
    start: undefined as unknown as () => Promise<boolean>,
    active: null as null | { kind: 'native' | 'state-file', port: unknown },
}))
const registry = vi.hoisted(() => ({ abort: undefined as unknown as (cause: string, ids?: readonly string[]) => void }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('src/ts/android/schedHost', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/schedHost')>()),
    peekNativeSyncState: () => host.state,
    nativeSyncState: async () => (host.state === 'pending' ? 'open' : host.state),
    syncScheduledRuns: (patch: unknown) => host.sync(patch),
}))
vi.mock('../scheduledRunBoot', () => ({
    startScheduledRunsIfOn: () => boot.start(),
    activeClaimPort: () => boot.active,
}))
vi.mock('../scheduleClaimRegistry', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../scheduleClaimRegistry')>()),
    abortScheduledRuns: (cause: string, ids?: readonly string[]) => registry.abort(cause, ids),
}))
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import {
    createRun, deleteRun, editRun, listRuns, resetRunCaps, saveRunCaps, setRunPaused, setScheduleSwitch, stopRun, type RunDeps, type RunFailure,
} from '../runCommands'
import type { ScheduleRunView, ScheduleSnapshotRead } from '../scheduleClaimPort'
import type { ScheduleRunEntry } from '../scheduleLedger'
import { commandEpoch, registerReconcile, resetScheduleRevokeForTests } from '../scheduleRevoke'
import { onScheduleRunEvent, resetScheduleRunEventsForTests, type ScheduleRunEvent } from '../scheduleRunEvents'
import { resetScheduleStateForTests } from '../scheduleState'
import { NOW, buildWorld, fileOf, listOf, putFile, viewOf, type World } from './runCommandsFixture'

const CAPS = { replyTokens: 2000, minutes: 7, runsPerDay: 12, tokensPerDay: 300000, maxSchedules: 30, lateMinutes: 15 }
const INPUT = { conversationId: 'c1', text: 'Check the plants', h: 13, m: 0, repeat: { kind: 'daily' } as const }
const FIELDS = { text: 'Check the plants', h: 13, m: 0, repeat: { kind: 'daily' } as const }

let world: World
let ids = 0
let sent: SchedSyncPatch[]
let answer: SchedSyncResult
let atSync: Array<{ items: number, runsOn: unknown }>
let events: ScheduleRunEvent[]
let aborts: Array<{ cause: string, ids?: readonly string[] }>
let started: number
let requested: string[]

const deps = (): Partial<RunDeps> => ({ now: () => NOW, zone: () => 'UTC', newId: () => `run${++ids}` })
const rawOf = (id: string): JsonObject => viewOf(id).raw as JsonObject
const reasonOf = (result: { ok: boolean }): string | undefined => (result.ok ? undefined : (result as RunFailure).reason)

beforeEach(() => {
    world = buildWorld()
    setPageStorageMode({ kind: 'store2' })
    resetScheduleRevokeForTests()
    resetScheduleRunEventsForTests()
    ids = 0
    sent = []
    atSync = []
    aborts = []
    started = 0
    requested = []
    events = []
    answer = { ok: true, gen: 1 }
    host.state = 'open'
    host.sync = async (patch) => {
        sent.push(patch as SchedSyncPatch)
        atSync.push({ items: listOf().length, runsOn: (fileOf(world)?.runs as { on?: unknown } | undefined)?.on })
        return answer
    }
    registry.abort = (cause, abortIds) => { aborts.push(abortIds === undefined ? { cause } : { cause, ids: abortIds }) }
    boot.start = async () => { started += 1; return true }
    boot.active = null
    registerReconcile((trigger) => { requested.push(trigger) })
    onScheduleRunEvent((event) => { events.push(event) })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    registerReconcile(null)
    resetScheduleStateForTests()
    vi.restoreAllMocks()
})

describe('A2-c delete and the softlock rule', () => {
    test('the revocation is exactly the id, reaches the host while the item is still stored, and the delete then writes', async () => {
        await createRun(INPUT, deps())
        await createRun(INPUT, deps())
        sent.length = 0
        atSync.length = 0

        expect(await deleteRun(viewOf('run1'))).toEqual({ ok: true })

        expect(sent).toEqual([{ entries: { run1: null } }])
        expect(atSync).toEqual([{ items: 2, runsOn: undefined }])
        expect(listOf()).toHaveLength(1)
        expect((fileOf(world).arms as Record<string, unknown>).run1).toBeUndefined()
    })

    test.each(['due-newer', 'due-mismatched', 'install-lost', 'due-unreadable'])('under %s the delete passes and writes the database', async (code) => {
        await createRun(INPUT, deps())
        answer = { ok: false, code }

        expect(await deleteRun(viewOf('run1'))).toEqual({ ok: true })

        expect(listOf()).toHaveLength(0)
    })

    test('under io the delete is refused, and neither the database nor the arm changes', async () => {
        await createRun(INPUT, deps())
        const armBefore = structuredClone((fileOf(world).arms as Record<string, unknown>).run1)
        answer = { ok: false, code: 'io' }

        const result = await deleteRun(viewOf('run1'))

        expect(result).toEqual({ ok: false, reason: 'native-refused', nativeCode: 'io' })
        expect(listOf()).toHaveLength(1)
        expect((fileOf(world).arms as Record<string, unknown>).run1).toEqual(armBefore)
        expect(events).toContainEqual({ kind: 'sync-refused', code: 'io', id: 'run1', channel: 'revoke' })
    })

    test.each(['dormant', 'unavailable'] as const)('with the probe %s no call is made and the delete writes', async (state) => {
        await createRun(INPUT, deps())
        host.state = state

        expect(await deleteRun(viewOf('run1'))).toEqual({ ok: true })

        expect(sent).toEqual([])
        expect(listOf()).toHaveLength(0)
    })
})

describe('pause, resume, edit and create', () => {
    test('a pause revokes first and a refused pause leaves the item unpaused', async () => {
        await createRun(INPUT, deps())
        answer = { ok: false, code: 'timeout' }

        expect(reasonOf(await setRunPaused(viewOf('run1'), true))).toBe('native-refused')
        expect(rawOf('run1').paused).toBeUndefined()

        answer = { ok: true, gen: 2 }
        sent.length = 0
        expect(await setRunPaused(viewOf('run1'), true)).toEqual({ ok: true })
        expect(sent).toEqual([{ entries: { run1: null } }])
        expect(rawOf('run1').paused).toBe(true)
    })

    test('a resume and a create send nothing to the host', async () => {
        await createRun(INPUT, deps())
        await setRunPaused(viewOf('run1'), true)
        sent.length = 0

        expect(await setRunPaused(viewOf('run1'), false)).toEqual({ ok: true })
        expect(await createRun(INPUT, deps())).toMatchObject({ ok: true })

        expect(sent).toEqual([])
    })

    test('a create is a command: it asks for one content round when it ends and leaves the epoch moved', async () => {
        const before = commandEpoch().epoch
        requested.length = 0

        expect(await createRun(INPUT, deps())).toMatchObject({ ok: true })

        expect(requested).toEqual(['command'])
        expect(commandEpoch()).toEqual({ epoch: before + 2, open: 0 })
    })

    test('an edit revokes first; a refused revocation changes neither the item nor the arm', async () => {
        await createRun(INPUT, deps())
        const before = structuredClone(viewOf('run1').raw)
        const armBefore = structuredClone((fileOf(world).arms as Record<string, unknown>).run1)
        answer = { ok: false, code: 'io' }

        expect(reasonOf(await editRun(viewOf('run1'), { ...FIELDS, text: 'Other' }, deps()))).toBe('native-refused')

        expect(viewOf('run1').raw).toEqual(before)
        expect((fileOf(world).arms as Record<string, unknown>).run1).toEqual(armBefore)

        answer = { ok: true, gen: 2 }
        sent.length = 0
        expect(await editRun(viewOf('run1'), { ...FIELDS, text: 'Other' }, deps())).toMatchObject({ ok: true })
        expect(sent).toEqual([{ entries: { run1: null } }])
        expect(rawOf('run1').text).toBe('Other')
    })
})

describe('A2-T26 limits, switch and Stop order', () => {
    test('a refused limits save writes no state; an accepted one sends the limits first', async () => {
        answer = { ok: false, code: 'io' }
        expect(reasonOf(await saveRunCaps(CAPS))).toBe('native-refused')
        expect(world.store.files.size).toBe(0)

        answer = { ok: true, gen: 2 }
        expect(await saveRunCaps(CAPS)).toEqual({ ok: true })
        expect(sent[sent.length - 1]).toEqual({ caps: CAPS })
        expect(fileOf(world).caps).toEqual(CAPS)
    })

    test('an invalid limits save is refused before any revocation', async () => {
        expect(reasonOf(await saveRunCaps({ ...CAPS, minutes: -1 }))).toBe('caps-invalid')
        expect(sent).toEqual([])
    })

    test('Reset sends the default limits first', async () => {
        await saveRunCaps(CAPS)
        sent.length = 0
        expect(await resetRunCaps()).toEqual({ ok: true })
        expect(sent).toEqual([{ caps: { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 } }])
    })

    test('switch off: the host first (the switch still on in the file), then the state, then the local abort', async () => {
        putFile(world, { v: 1, runs: { on: true } })

        expect(await setScheduleSwitch(false)).toEqual({ ok: true })

        expect(sent).toEqual([{ switch: { on: false } }])
        expect(atSync).toEqual([{ items: 0, runsOn: true }])
        expect(fileOf(world).runs).toEqual({ on: false })
        expect(aborts).toEqual([{ cause: 'cancelled' }])
    })

    test('a refused switch off leaves the switch on and aborts nothing', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        answer = { ok: false, code: 'io' }

        expect(reasonOf(await setScheduleSwitch(false))).toBe('native-refused')

        expect(fileOf(world).runs).toEqual({ on: true })
        expect(aborts).toEqual([])
    })

    test('switch on writes the state, sends nothing itself and asks for the runner start', async () => {
        putFile(world, { v: 1, runs: { on: false, keep: 1 } })

        expect(await setScheduleSwitch(true)).toEqual({ ok: true })

        expect(fileOf(world).runs).toEqual({ on: true, keep: 1 })
        expect(sent).toEqual([])
        expect(started).toBe(1)
        expect(aborts).toEqual([])
    })

    test('Stop sends the cancel first and then aborts that id; a refused cancel aborts nothing', async () => {
        answer = { ok: false, code: 'io' }
        expect(reasonOf(await stopRun('run1'))).toBe('native-refused')
        expect(aborts).toEqual([])

        answer = { ok: true, gen: 2 }
        expect(await stopRun('run1')).toEqual({ ok: true })
        expect(sent[sent.length - 1]).toEqual({ cancel: ['run1'] })
        expect(aborts).toEqual([{ cause: 'cancelled', ids: ['run1'] }])
    })
})

describe('A2-T27 every command is bracketed', () => {
    test('after a refused command and an accepted one the epoch moved twice each and no command is left open', async () => {
        answer = { ok: false, code: 'io' }
        await stopRun('run1')
        expect(commandEpoch()).toEqual({ epoch: 2, open: 0 })
        answer = { ok: true, gen: 2 }
        await stopRun('run1')
        expect(commandEpoch()).toEqual({ epoch: 4, open: 0 })
        expect(requested).toEqual(['command', 'command'])
    })

    test('a command that throws still closes', async () => {
        host.sync = async () => { throw new Error('boom') }
        await stopRun('run1')
        expect(commandEpoch().open).toBe(0)
    })
})

describe('A2-h the listing with the host port', () => {
    function native(views: ScheduleSnapshotRead & { ok: true }): void {
        boot.active = { kind: 'native', port: { snapshot: async () => views } }
    }

    test('an owed id lists as active with the host ledger entry as its last, and the switch and limits come from the host', async () => {
        await createRun(INPUT, deps())
        await createRun(INPUT, deps())
        const last: ScheduleRunEntry = { slot: '2026-12-18T13:00', slotAt: 1, state: 'done', at: 2, owner: null }
        native({ ok: true, switchOn: true, caps: CAPS, views: new Map<string, ScheduleRunView>([['run1', { arm: null, entry: last }]]) })

        const listing = await listRuns(deps())

        expect(listing.state.ok && listing.state.switchOn).toBe(true)
        expect(listing.state.ok && listing.state.caps).toEqual(CAPS)
        const [first, second] = listing.entries
        expect(first.group).toBe('active')
        expect(first.last).toEqual(last)
        expect(second.group).toBe('active')
        expect(second.last).toBeNull()
    })

    test('an unconfirmed id still lists as needing confirmation: the arm is the state file\'s', async () => {
        await createRun(INPUT, deps())
        putFile(world, { v: 1 })
        native({ ok: true, switchOn: false, caps: CAPS, views: new Map<string, ScheduleRunView>([['run1', { arm: { at: 1 }, entry: null }]]) })

        const listing = await listRuns(deps())

        expect(listing.entries[0].group).toBe('needs-confirmation')
    })

    test('with the state-file port, or a refused host snapshot, the state file is listed', async () => {
        await createRun(INPUT, deps())
        boot.active = { kind: 'state-file', port: { snapshot: async () => { throw new Error('not asked') } } }
        expect((await listRuns(deps())).entries[0].group).toBe('active')
        boot.active = { kind: 'native', port: { snapshot: async () => ({ ok: false, reason: 'failed' }) } }
        expect((await listRuns(deps())).entries[0].group).toBe('active')
    })
})
