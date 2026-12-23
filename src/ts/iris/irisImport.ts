import { language } from 'src/lang'
import { queueNotice } from '../alertPrompts'
import { restoreInProgress } from '../drive/restoreInProgress'
import { readAssistants } from '../process/utility/assistants/assistantRead'
import { BUILTIN_IRIS_ID } from '../process/utility/assistants/builtinIris'
import { readUtilityLimits } from '../process/utility/conversations/conversationLimits'
import { importedKeyOf, readImportedFrom, readImportMarkers, turnBudget, turnBytes, type Conversation, type Turn } from '../process/utility/conversations/conversationModel'
import { conversationBytes, createConversation, newConversationRecord, readableConversations, totalSavedBytes } from '../process/utility/conversations/conversationStore'
import { utilityAvailable } from '../process/utility/utilityAvailable'
import { isSaveLoopParked, isSaveLoopStopped } from '../storage/store2/saveLoop'
import { DBState } from '../stores.svelte'
import { randomUuid } from '../util/randomUuid'
import { irisBucketKeys, IRIS_NOTE_SPEAKER, readBucketForImport, type IrisLine } from './irisDialogue'

/**
 * The copy-import of the Iris history buckets into History: each readable bucket of `iris_dialogues` becomes one Hybrid
 * conversation bound to the built-in Iris assistant, marked by `importedFrom`. The pass only reads the store and never
 * writes it, never truncates a turn, never deletes a saved conversation to make room, and writes one unit per import (the
 * conversation): the root map `irisHistoryImports` is written only by the conversation writer when the person removes an
 * imported conversation, so the import never lands a marker without its conversation.
 *
 * This module is loaded by dynamic import only, because it reaches the browser store and the save loop.
 */

/** Whether the import runs. On: the pass copies each readable Iris bucket into History once. Only tests override it, through the seam below. */
export const IRIS_IMPORT_ENABLED: boolean = true

let switchOverride: boolean | null = null

/** Test seam: turns the pass on or off regardless of `IRIS_IMPORT_ENABLED`; null restores the constant. Production never calls it. */
export function setIrisImportSwitchForTests(on: boolean | null): void {
    switchOverride = on
}

function importSwitchOn(): boolean {
    return switchOverride ?? IRIS_IMPORT_ENABLED
}

export interface IrisImportResult {
    kind: 'off' | 'unavailable' | 'stopped' | 'done'
    /** Conversations this pass created. */
    imported: number
    /** Buckets refused whole because they do not fit the History limits or the writer's guards. */
    waiting: number
    /** Buckets this build could not fully read; they stay in the store and in `.rtb` backups. */
    unreadable: number
}

function result(kind: IrisImportResult['kind'], imported = 0, waiting = 0, unreadable = 0): IrisImportResult {
    return { kind, imported, waiting, unreadable }
}

/**
 * Whether the pass may run or continue: the switch is on, Utility is available, the built-in assistant is readable, no
 * restore is running, the save loop is neither stopped nor parked, and the marker container is one this build can read.
 */
function gate(): 'ok' | 'off' | 'unavailable' {
    if (!importSwitchOn()) {
        return 'off'
    }
    if (!utilityAvailable() || restoreInProgress()) {
        return 'unavailable'
    }
    if (isSaveLoopStopped() || isSaveLoopParked()) {
        return 'unavailable'
    }
    const builtin = readAssistants(DBState.db.utilityAssistants).find((view) => view.readable && view.id === BUILTIN_IRIS_ID)
    if (builtin === undefined) {
        return 'unavailable'
    }
    return readImportMarkers(DBState.db.irisHistoryImports).kind === 'unreadable' ? 'unavailable' : 'ok'
}

/**
 * Whether `key` is already settled: the person removed its import (an own key in the root map), or a readable
 * conversation names it. A damaged placeholder names nothing, so its bucket is imported again (MC-15472).
 */
function settled(key: string): boolean {
    const markers = readImportMarkers(DBState.db.irisHistoryImports)
    if (markers.kind === 'map' && Object.hasOwn(markers.map, key)) {
        return true
    }
    return readableConversations().some((conversation) => importedKeyOf(readImportedFrom(conversation.record)) === key)
}

/**
 * The turns of one bucket, in order. The intro (the only line with a `tip`) is dropped; a `You` line is a user turn, an
 * `Iris` line an assistant turn and a `Note` line a user turn written `[Note] <text>`; consecutive lines of one role are
 * merged with a newline. A leading assistant turn and a trailing user turn are kept.
 */
export function bucketTurns(lines: readonly IrisLine[], at: number, newId: () => string): Turn[] {
    const merged: { role: 'user' | 'assistant', content: string }[] = []
    for (const line of lines) {
        if (line.tip !== undefined) {
            continue
        }
        if (line.speaker !== 'You' && line.speaker !== 'Iris' && line.speaker !== IRIS_NOTE_SPEAKER) {
            continue
        }
        const role = line.speaker === 'Iris' ? 'assistant' : 'user'
        const text = line.speaker === IRIS_NOTE_SPEAKER ? `[Note] ${line.text}` : line.text
        const last = merged[merged.length - 1]
        if (last?.role === role) {
            last.content = `${last.content}\n${text}`
        } else {
            merged.push({ role, content: text })
        }
    }
    return merged.map((turn): Turn => turn.role === 'user'
        ? { id: newId(), role: 'user', content: turn.content, at }
        : { id: newId(), role: 'assistant', content: turn.content, at, state: 'done' })
}

function noticeText(waiting: number, unreadable: number): string {
    const parts: string[] = []
    if (waiting > 0) {
        parts.push(language.utility.irisHistoryWaiting(waiting))
    }
    if (unreadable > 0) {
        parts.push(language.utility.irisHistoryUnreadable(unreadable))
    }
    return parts.join(' ')
}

async function pass(): Promise<IrisImportResult> {
    const start = gate()
    if (start !== 'ok') {
        return result(start)
    }
    let keys: string[]
    try {
        keys = await irisBucketKeys()
    } catch {
        return result('stopped')
    }
    let imported = 0
    let waiting = 0
    let unreadable = 0
    for (const key of keys) {
        if (gate() !== 'ok') {
            return result('stopped', imported, waiting, unreadable)
        }
        if (settled(key)) {
            continue
        }
        const read = await readBucketForImport(key)
        // One synchronous stretch from here to the write: whatever changed during the read is judged again.
        if (gate() !== 'ok') {
            return result('stopped', imported, waiting, unreadable)
        }
        if (settled(key)) {
            continue
        }
        if (read.status === 'failed') {
            continue
        }
        if (read.status === 'unreadable') {
            unreadable++
            continue
        }
        const at = Date.now()
        const turns = bucketTurns(read.lines, at, randomUuid)
        if (turns.length === 0) {
            continue
        }
        const limits = readUtilityLimits(DBState.db)
        const budget = turnBudget(limits.turnBytes)
        const candidate: Conversation = {
            id: randomUuid(),
            record: newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: language.utility.irisHistoryTitle, at, assistantId: BUILTIN_IRIS_ID, importedFrom: key }),
            turns,
        }
        const size = conversationBytes(candidate)
        const fits = turns.every((turn) => turnBytes(turn) <= budget)
            && (limits.conversationBytes === 0 || size <= limits.conversationBytes)
            && (limits.totalBytes === 0 || totalSavedBytes() + size <= limits.totalBytes)
        if (!fits || !createConversation(candidate).ok) {
            waiting++
            continue
        }
        imported++
    }
    if (waiting > 0 || unreadable > 0) {
        queueNotice(noticeText(waiting, unreadable))
    }
    return result('done', imported, waiting, unreadable)
}

let running: Promise<IrisImportResult> | null = null

/** Runs one pass; a trigger that arrives while a pass runs gets that pass's result. */
function runPass(): Promise<IrisImportResult> {
    if (running === null) {
        const current = pass().finally(() => {
            if (running === current) {
                running = null
            }
        })
        running = current
    }
    return running
}

/** The boot trigger: after the writable page has started saving. */
export function irisImportAtBoot(): Promise<IrisImportResult> {
    return runPass()
}

/** The toggle trigger: Iris was switched on and the built-in assistant is present. */
export function irisImportAfterSeed(): Promise<IrisImportResult> {
    return runPass()
}
