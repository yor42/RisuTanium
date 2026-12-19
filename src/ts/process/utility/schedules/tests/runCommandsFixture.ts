import type { JsonObject } from 'src/ts/storage/blockFrame'
import { resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import type { Database } from '../../../../storage/database.svelte'
import { DBState } from '../../../../stores.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import {
    createConversation, newConversationRecord, recordPresetOf, resetConversationWriter, setConversationHooks,
} from '../../conversations/conversationStore'
import type { TaskPreset } from '../../taskPreset'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { readSchedules, type ScheduleView } from '../scheduleList'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests } from '../scheduleState'
import { rig } from './scheduledRunRig'

/**
 * The world of the run-command tests: a memory byte store behind the state file on the Tauri kind, a database with three
 * presets of three different models, an assistant bound to p2, and saved conversations in each shape the commands treat
 * differently. Synthetic data only.
 */

export const NOW = Date.UTC(2026, 11, 19, 12, 0)
export const KEY = SCHEDULE_STATE_KEY

export const P1_NAME = 'Alpha'
export const P2_NAME = 'Beta'
export const P3_NAME = 'Gamma'

export function taskPresets(): TaskPreset[] {
    return [
        { id: 'p1', name: P1_NAME, instructions: 'Do it.', model: 'gpt4o' },
        { id: 'p2', name: P2_NAME, instructions: 'Do it differently.', model: 'gpt4_turbo' },
        { id: 'p3', name: P3_NAME, instructions: 'Do it a third way.', model: 'gpt4om' },
    ] as TaskPreset[]
}

export const presetOf = (id: string): TaskPreset => {
    const found = taskPresets().find((preset) => preset.id === id)
    if (found === undefined) {
        throw new Error(`no preset ${id}`)
    }
    return found
}

export interface World {
    store: MemoryByteStore
    db: Database
}

/**
 * Conversations: `c1` plain Utility on p1, `c2` Hybrid on p1, `c3` bound to assistant `a1` (preset p2) with p1 as its own
 * preset, `c4` with no preset, `c5` with an unreadable binding.
 */
export function buildWorld(): World {
    const store = createMemoryByteStore()
    rig.store = store
    rig.kind = 'tauri'
    rig.stopped = false
    rig.parked = false
    resetRestoreInProgressForTests()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: () => { }, fetchLogRedactor: () => (_field, text) => text })
    const db = {
        customAPIFormat: 0, useInstructPrompt: false, taskPresets: taskPresets(), utilityWorkspaces: [],
        utilityAssistants: [{ v: 1, id: 'a1', name: 'A', presetId: 'p2' }], utilitySchedules: [], utilityConversations: [],
    } as unknown as Database
    ;(DBState as unknown as { db: Database }).db = db
    const make = (id: string, extra: { mode?: string, preset?: 'p1' | null, assistantId?: string }): void => {
        const created = createConversation({
            id,
            record: newConversationRecord({
                mode: extra.mode ?? 'utility', workspaceId: null, preset: extra.preset === null ? null : recordPresetOf({ id: 'p1', name: P1_NAME }),
                firstText: `conversation ${id}`, at: NOW - 86_400_000, assistantId: extra.assistantId,
            }),
            turns: [],
        })
        if (!created.ok) {
            throw new Error(`conversation ${id} not created`)
        }
    }
    make('c1', {})
    make('c2', { mode: 'hybrid' })
    make('c3', { assistantId: 'a1' })
    make('c4', { preset: null })
    make('c5', { assistantId: '' })
    return { store, db }
}

export const enc = (text: string): Uint8Array => new TextEncoder().encode(text)
export const dec = (bytes: Uint8Array | undefined): string | undefined => (bytes === undefined ? undefined : new TextDecoder().decode(bytes))

export function db(): Database {
    return DBState.db
}

export function listOf(): unknown[] {
    return (DBState.db as unknown as { utilitySchedules?: unknown[] }).utilitySchedules ?? []
}

export function viewOf(id: string): ScheduleView {
    const read = readSchedules((DBState.db as unknown as { utilitySchedules?: unknown }).utilitySchedules)
    const found = read.kind === 'list' ? read.items.find((view) => view.status !== 'unreadable' && view.envelope.id === id) : undefined
    if (found === undefined) {
        throw new Error(`no entry ${id}`)
    }
    return found
}

export function fileOf(world: World): Record<string, unknown> {
    return JSON.parse(dec(world.store.files.get(KEY)) ?? 'null') as Record<string, unknown>
}

export function putFile(world: World, value: unknown): void {
    world.store.files.set(KEY, enc(typeof value === 'string' ? value : JSON.stringify(value)))
}

export function stateWrites(world: World): number {
    return world.store.writes.filter((key) => key === KEY).length
}

/** Logs the list identity every time the state file is written, as the order log of the commit-order rows. */
export function watchStateWrites(world: World): unknown[] {
    const log: unknown[] = []
    world.store.failWrite = (key) => {
        if (key === KEY) {
            log.push((DBState.db as unknown as { utilitySchedules?: unknown[] }).utilitySchedules)
        }
        return null
    }
    return log
}

export type RunRawOptions = {
    presetId?: string, h?: number, m?: number, repeat?: JsonObject, text?: string, at?: number, paused?: boolean
}

/** A stored `run` entry in exactly the shape the create command builds. */
export function runRaw(id: string, conversationId: string, options: RunRawOptions = {}): JsonObject {
    const at = options.at ?? NOW - 3_600_000
    return {
        v: 1,
        id,
        action: 'run',
        target: { kind: 'utility', conversationId },
        trigger: { kind: 'wall', time: { h: options.h ?? 13, m: options.m ?? 0 }, repeat: options.repeat ?? { kind: 'daily' } },
        run: { presetId: options.presetId ?? 'p1' },
        text: options.text ?? 'Check the plants',
        createdAt: at,
        updatedAt: at,
        ...(options.paused === true ? { paused: true } : {}),
    }
}
