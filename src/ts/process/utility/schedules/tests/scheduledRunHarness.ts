import { vi } from 'vitest'
import { resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import type { ScheduleRunEvent } from '../scheduleRunEvents'
import { resetScheduleRunEventsForTests, showReport } from '../scheduleRunEvents'
import { DBState } from '../../../../stores.svelte'
import type { RunCommitDeps } from '../../../../pluginImport/commitWait'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { requestWithPreset } from '../../utilityConversation.svelte'
import {
    appendUserTurn, createConversation, newConversationRecord, resetConversationWriter, setConversationHooks, settleAssistantTurn,
} from '../../conversations/conversationStore'
import { createSchedule } from '../scheduleStore'
import { createStateFileReportStore, drainStoredReports } from '../scheduleReportStore'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import { createStateFileClaimPort, type ScheduleClaimPort } from '../scheduleClaimPort'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import type { ScheduleOwner } from '../scheduleLedger'
import { createScheduledRunner, type ScheduledRunSeams, type ScheduledRunner } from '../scheduledRun'
import { scheduleRunModel } from '../scheduleRunTarget'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests } from '../scheduleState'
import { rig } from './scheduledRunRig'
import type { TaskPreset } from '../../taskPreset'
import type { Database } from '../../../../storage/database.svelte'

export const OWNER: ScheduleOwner = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }
export const NOW = Date.UTC(2026, 11, 19, 12, 0)
export const SLOT = '2026-12-19T11:55'
export const SLOT_AT = NOW - 5 * 60_000
export const ITEM_ID = 'r1'
export const CONVERSATION_ID = 'c1'

export interface FakeLoop {
    deps: RunCommitDeps
    marks: number
    committed: number
    stopped: boolean
    live: boolean
    /** Whether a requested save commits on its own, as a healthy loop does; false holds every commit until `commit()`. */
    auto: boolean
    waiters: Array<() => void>
    stopListeners: Set<() => void>
    /** Commits everything marked so far and wakes the waiters. */
    commit(): void
    stop(): void
}

export function fakeLoop(): FakeLoop {
    const loop: FakeLoop = {
        marks: 0, committed: 0, stopped: false, live: true, auto: true, waiters: [], stopListeners: new Set(),
        commit() {
            loop.committed = loop.marks
            for (const waiter of loop.waiters.splice(0)) {
                waiter()
            }
        },
        stop() {
            loop.stopped = true
            for (const listener of [...loop.stopListeners]) {
                listener()
            }
        },
        deps: {
            getMarkCount: () => loop.marks,
            getCommittedMarkCount: () => loop.committed,
            afterNextCommit: (callback) => { loop.waiters.push(callback) },
            requestSaveNow: () => {
                if (loop.live) {
                    loop.marks += 1
                    if (loop.auto) {
                        queueMicrotask(() => loop.commit())
                    }
                }
            },
            isStopped: () => loop.stopped,
            onStopped: (callback) => {
                loop.stopListeners.add(callback)
                if (loop.stopped) {
                    callback()
                }
                return () => { loop.stopListeners.delete(callback) }
            },
            setTimer: (fn, ms) => window.setTimeout(fn, ms),
            clearTimer: (handle) => window.clearTimeout(handle),
            now: () => Date.now(),
        },
    }
    return loop
}

export type Chunk = Record<string, string>

/** A streamed reply: each chunk carries the whole text so far under its first key, as the providers' streams do. */
export function streamOf(parts: string[], failAfter?: Error): { type: 'streaming', result: ReadableStream<Chunk> } {
    let index = 0
    let text = ''
    return {
        type: 'streaming',
        result: new ReadableStream<Chunk>({
            pull(controller) {
                if (index < parts.length) {
                    text += parts[index]
                    index += 1
                    controller.enqueue({ '0': text })
                    return
                }
                if (failAfter !== undefined) {
                    controller.error(failAfter)
                    return
                }
                controller.close()
            },
        }),
    }
}

export interface Harness {
    clock: { now: number }
    store: MemoryByteStore
    port: ScheduleClaimPort
    loop: FakeLoop
    events: ScheduleRunEvent[]
    sleeps: number[]
    visible: { value: boolean }
    estimate: { tokens: number }
    runner: ScheduledRunner
    seams: ScheduledRunSeams
    ledger(): Record<string, unknown> | undefined
    file(): Record<string, unknown>
    put(value: unknown): void
    reports(): Array<Record<string, unknown>>
}

export type SetupOptions = {
    paused?: boolean
    armed?: boolean
    seed?: Record<string, unknown>
    itemExtra?: Record<string, unknown>
    presetExtra?: Record<string, unknown>
    conversationExtra?: { mode?: string, assistantId?: string | null }
    listener?: boolean
    /** The tool authority the arm holds (`makeArm`'s own); absent: an arm with none. */
    auth?: { tools: boolean, files: boolean }
    /** How far the claim port's clock runs ahead of the runner's, so a report stamped by the wrong clock differs from the ledger. */
    portSkewMs?: number
}

export async function setup(options: SetupOptions = {}): Promise<Harness> {
    const store = createMemoryByteStore()
    rig.store = store
    rig.kind = 'tauri'
    rig.stopped = false
    rig.parked = false
    resetRestoreInProgressForTests()
    rig.request.mockReset()
    rig.outer.mockReset()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    resetConversationWriter()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    const loop = fakeLoop()
    setConversationHooks({ requestSaveNow: () => loop.deps.requestSaveNow(), fetchLogRedactor: () => (_field, text) => text })
    const preset = { id: 'p1', name: 'Fixer', instructions: 'Do it.', model: 'gpt4o', ...options.presetExtra } as TaskPreset
    const db = {
        customAPIFormat: 0, useInstructPrompt: false, taskPresets: [preset], utilityWorkspaces: [], utilityAssistants: [], utilitySchedules: [], utilityConversations: [],
    } as unknown as Database
    ;(DBState as unknown as { db: Database }).db = db
    const created = createConversation({
        id: CONVERSATION_ID,
        record: newConversationRecord({ mode: options.conversationExtra?.mode ?? 'utility', workspaceId: null, preset: null, firstText: 'earlier', at: NOW - 86_400_000, assistantId: options.conversationExtra?.assistantId }),
        turns: [],
    })
    if (!created.ok) {
        throw new Error('conversation not created')
    }
    appendUserTurn(CONVERSATION_ID, { id: 't1', role: 'user', content: 'earlier question', at: NOW - 86_000_000 }, null)
    settleAssistantTurn(CONVERSATION_ID, { id: 't2', role: 'assistant', content: 'earlier answer', at: NOW - 85_000_000, state: 'done' }, 100_000)
    loop.marks = 0
    loop.committed = 0
    const created2 = createSchedule({
        v: 1, id: ITEM_ID, action: 'run', target: { kind: 'utility', conversationId: CONVERSATION_ID },
        trigger: { kind: 'wall', time: { h: 11, m: 55 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'good morning',
        createdAt: NOW - 2 * 86_400_000, updatedAt: NOW - 2 * 86_400_000, ...(options.paused === true ? { paused: true } : {}), ...options.itemExtra,
    })
    if (created2.ok === false) {
        throw new Error(`item not created: ${created2.reason}`)
    }
    const put = (value: unknown): void => {
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify(value)))
    }
    const model = scheduleRunModel(db, preset)
    const hash = await scheduleArmHash((db.utilitySchedules as unknown[])[0], model)
    put({
        v: 1, runs: { on: true }, ...(options.armed === false ? {} : { arms: { [ITEM_ID]: makeArm(hash as string, NOW - 3 * 3_600_000, options.auth) } }), ...options.seed,
    })
    const clock = { now: NOW }
    const events: ScheduleRunEvent[] = []
    const sleeps: number[] = []
    const visible = { value: true }
    const estimate = { tokens: 0 }
    const port = createStateFileClaimPort({ now: () => clock.now + (options.portSkewMs ?? 0), owner: OWNER })
    const notify = (event: ScheduleRunEvent): boolean => {
        if (options.listener === false) {
            return false
        }
        events.push(event)
        return true
    }
    const reportStore = createStateFileReportStore()
    const seams: ScheduledRunSeams = {
        now: () => clock.now,
        zone: () => 'UTC',
        isVisible: () => visible.value,
        storeKind: async () => rig.kind,
        port,
        request: requestWithPreset,
        notify,
        // The production door over the harness listener: displaced reports are shown, then the stored ones are listed, shown and marked.
        outcomes: async (ids, displaced) => {
            for (const report of displaced) {
                showReport(report, notify)
            }
            await drainStoredReports(reportStore, ids ?? [ITEM_ID], (report) => showReport(report, notify))
        },
        sleep: async (ms) => { sleeps.push(ms) },
        commitDeps: loop.deps,
        estimate: async () => estimate.tokens,
    }
    const file = (): Record<string, unknown> => JSON.parse(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))) as Record<string, unknown>
    return {
        clock, store, port, loop, events, sleeps, visible, estimate, seams, runner: createScheduledRunner(seams),
        ledger: () => {
            const ledger = file().ledger as Record<string, Record<string, unknown>> | undefined
            return ledger?.[ITEM_ID]
        },
        file,
        put,
        reports: () => events.flatMap((event) => (event.kind === 'outcome' ? [event.report as unknown as Record<string, unknown>] : [])),
    }
}

/** Lets queued microtasks and the zero-delay work behind them run. */
export async function flush(times = 30): Promise<void> {
    for (let i = 0; i < times; i++) {
        await Promise.resolve()
    }
}

/** Waits, a macrotask at a time, until `condition` holds; fails after `limit` turns. */
export async function until(condition: () => boolean, limit = 200): Promise<void> {
    for (let i = 0; i < limit; i++) {
        if (condition()) {
            return
        }
        await new Promise<void>((resolve) => { setTimeout(resolve, 0) })
    }
    throw new Error('condition never held')
}

export const PAST_CHAT = 'every morning I always want zebra facts'
export const NOTE_TEXT = 'Say something good in pirate speech.'
export const MEMORY_MARK = '<assistant_memory>'
export const ASSISTANT_ID = 'a1'

/**
 * Real memory over the harness's database: a past chat of the conversation's owner and, for an assistant, one note. With
 * `assistant` the harness conversation must be bound to `ASSISTANT_ID` (`conversationExtra.assistantId`); without it the
 * past chat is unbound and the casual switch is turned on.
 */
export async function seedMemory(options: { assistant?: boolean, memory?: boolean, note?: string, past?: string, mode?: string } = {}): Promise<{ noteId: string | null }> {
    const assistant = options.assistant !== false
    const memory = options.memory !== false
    const { createNote, setCasualMemory, setLegacyChoice } = await import('../../assistants/memoryStore')
    if (assistant) {
        ;(DBState.db.utilityAssistants as unknown[]).push({ v: 1, id: ASSISTANT_ID, name: 'A', presetId: 'p1', memory })
    }
    // Chats stored without the marker are sources only once the person chose to include them.
    if (!setLegacyChoice('include', 1).ok) {
        throw new Error('legacy choice not set')
    }
    const past = options.past ?? PAST_CHAT
    const record = newConversationRecord({
        mode: options.mode ?? 'utility', workspaceId: null, preset: null, firstText: past, at: NOW - 3 * 86_400_000,
        ...(assistant ? { assistantId: ASSISTANT_ID } : {}),
    })
    if (!createConversation({ id: 'past', record, turns: [] }).ok) {
        throw new Error('past conversation not created')
    }
    appendUserTurn('past', { id: 'past-u', role: 'user', content: past, at: NOW - 3 * 86_400_000 }, null)
    settleAssistantTurn('past', { id: 'past-a', role: 'assistant', content: 'Understood.', at: NOW - 3 * 86_400_000, state: 'done' }, 100_000)
    if (!assistant) {
        if (memory && !setCasualMemory(true, 1).ok) {
            throw new Error('casual memory not set')
        }
        return { noteId: null }
    }
    if (!memory) {
        return { noteId: null }
    }
    const made = createNote(ASSISTANT_ID, options.note ?? NOTE_TEXT)
    if (!made.ok) {
        throw new Error('note not created')
    }
    return { noteId: made.id }
}
