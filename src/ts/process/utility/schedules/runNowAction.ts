import { language } from 'src/lang'
import type { TaskPreset } from '../taskPreset'
import type { SendResult } from '../utilityConversation.svelte'
import { formatRunWhen, lastLine } from './runCopy'
import { runNow, type RunListEntry } from './runCommands'
import { isDoneByYou, type ScheduleRunEntry } from './scheduleLedger'
import { runNowEligibility, type RunNowResult } from './scheduleRunNow'

/**
 * What a tap on Run now does, in one place the Scheduled runs section calls: the preset the message goes out with, the confirm
 * that gates everything, the closure the engine-free `runNow` command is given (open the conversation, then send the run's text),
 * the line the person sees for each typed result, and the by-you last line. The static imports are light; the conversation
 * engine, the alert, the store and the page database are reached only through the default dependencies, which load them on the
 * tap, so a suite that mounts the section never loads the engine.
 */

type PresetName = Pick<TaskPreset, 'id' | 'name'>
type Sync<T> = T | Promise<T>

/** The preset a Run now sends with, and the name the confirm shows; `none` when no usable preset remains. */
export type RunNowPresetChoice = { kind: 'use', presetId: string, name: string } | { kind: 'none' }

/**
 * Chooses the preset in this order: a bound assistant's own preset (the send replaces any id with it, so a fallback would be
 * overridden and misnamed), the run's own preset, the Utility picker's current one. A preset counts when the list holds its id,
 * as the engine's own check does; a damaged one is used and the send refuses it with its own message.
 */
export function chooseRunNowPreset(input: {
    runPresetId: string
    assistantPresetId: string | null
    currentId: string
    presets: readonly PresetName[]
}): RunNowPresetChoice {
    const found = (id: string): RunNowPresetChoice => {
        const preset = input.presets.find((candidate) => candidate.id === id)
        return preset === undefined ? { kind: 'none' } : { kind: 'use', presetId: preset.id, name: preset.name || language.utility.editor.untitled }
    }
    if (input.assistantPresetId !== null) {
        return found(input.assistantPresetId)
    }
    const own = found(input.runPresetId)
    if (own.kind === 'use') {
        return own
    }
    return input.currentId === '' ? { kind: 'none' } : found(input.currentId)
}

/** How far the open of the conversation got, so a send that did not happen is told apart from one that failed. */
export type RunNowOpen = 'not-reached' | 'opened' | 'declined' | 'unavailable' | 'threw'

/** What the section shows after a tap: nothing, an error line, or a calm note for a message that was sent. */
export type RunNowOutcome = { kind: 'none' } | { kind: 'error', text: string } | { kind: 'note', text: string }

const NONE: RunNowOutcome = { kind: 'none' }
const failed = (): RunNowOutcome => ({ kind: 'error', text: language.scheduledRuns.runNowFailed })

/** A refusal is told by its reason: the empty-message ones are the person's own Stop, a busy engine or a changed conversation. */
function sendRefusalOutcome(send: Extract<SendResult, { status: 'refused' }>): RunNowOutcome {
    switch (send.reason) {
        case 'busy': return { kind: 'error', text: language.scheduledRuns.runNowBusy }
        // The person's own Stop on the token-cap question: nothing went wrong and the run stays offered.
        case 'cap-stopped': return NONE
        case 'stale':
        case 'empty': return failed()
        default: return send.message === '' ? failed() : { kind: 'error', text: send.message }
    }
}

/** The line for one answer of the command. A message that was stored is never reported as not sent. */
export function runNowOutcome(result: RunNowResult, open: RunNowOpen): RunNowOutcome {
    if (result.ok === true) {
        return NONE
    }
    if (result.sent === true) {
        return result.code === 'resolved'
            ? { kind: 'note', text: language.scheduledRuns.runNowSentSettled }
            : { kind: 'error', text: language.scheduledRuns.runNowSentNotMarked }
    }
    switch (result.reason) {
        case 'pending':
        case 'resolved':
        case 'changed':
        case 'already-done':
            return NONE
        case 'absent':
        case 'not-ready':
        case 'state-unreadable':
        case 'sealed':
        case 'store-refused':
        case 'unsupported':
            return failed()
        case 'not-sent': {
            const send = result.send
            if (send !== null) {
                return send.status === 'refused' ? sendRefusalOutcome(send) : { kind: 'error', text: language.scheduledRuns.runNowNotSaved }
            }
            switch (open) {
                case 'declined': return NONE
                case 'unavailable': return { kind: 'error', text: language.scheduledRuns.failConversationGone }
                default: return failed()
            }
        }
    }
}

/** What the action needs from outside; the defaults load the engine on the tap. */
export type RunNowDeps = {
    runNow: typeof runNow
    confirm(message: string): Promise<boolean>
    openConversation(id: string, confirmDiscard: () => Promise<boolean>): Promise<'opened' | 'declined' | 'unavailable'>
    send(presetId: string, text: string): Promise<SendResult>
    leaveConfirm(): Promise<boolean>
    presets(): Sync<readonly PresetName[]>
    currentPresetId(): Sync<string>
    assistantPresetId(conversationId: string): Sync<string | null>
}

const defaultDeps: RunNowDeps = {
    runNow,
    async confirm(message) {
        const { alertConfirm } = await import('../../../alert')
        return alertConfirm(message)
    },
    async openConversation(id, confirmDiscard) {
        const { openUtilityConversation } = await import('../utilityConversation.svelte')
        return openUtilityConversation(id, confirmDiscard)
    },
    async send(presetId, text) {
        const { sendUtility } = await import('../utilityConversation.svelte')
        return sendUtility(presetId, text)
    },
    async leaveConfirm() {
        const { alertConfirm } = await import('../../../alert')
        return alertConfirm(language.utility.history.leaveConfirm)
    },
    async presets() {
        const { DBState } = await import('../../../stores.svelte')
        return DBState.db.taskPresets ?? []
    },
    async currentPresetId() {
        // The selection is empty until the Utility screen has mounted once.
        const engine = await import('../utilityConversation.svelte')
        engine.restoreUtilitySelection()
        return engine.utilitySelection.presetId
    },
    async assistantPresetId(conversationId) {
        const { getSavedConversation } = await import('../conversations/conversationStore')
        const { schedulePresetId } = await import('./scheduleRunTarget')
        const saved = getSavedConversation(conversationId)
        if (saved === undefined) {
            return null
        }
        const read = schedulePresetId(saved.record, '')
        return read.ok && read.presetId !== '' ? read.presetId : null
    },
}

/**
 * The last line of a row: the engine's line, except that a slot the person ran by hand reads as done by you and a run whose
 * reply was left unfinished never reads as done.
 */
export function lastRunLine(entry: ScheduleRunEntry, zone?: string, unfinished = false): string {
    if (unfinished) {
        return language.scheduledRuns.lastUnfinished(formatRunWhen(entry.at, zone))
    }
    return isDoneByYou(entry) ? language.scheduledRuns.lastDoneByYou(formatRunWhen(entry.at, zone)) : lastLine(entry, zone)
}

/**
 * One tap on Run now. The preset is chosen before the confirm and before the open, because the open overwrites the Utility
 * picker; the chosen id is passed to the send explicitly, so the overwrite cannot change it. No answer to the confirm other than
 * Yes reaches the command, the open or the send.
 */
export async function runNowAction(entry: RunListEntry, partial: Partial<RunNowDeps> = {}): Promise<RunNowOutcome> {
    const deps: RunNowDeps = { ...defaultDeps, ...partial }
    const eligibility = runNowEligibility(entry)
    if (eligibility.ok === false || entry.fields === null) {
        return NONE
    }
    const target = eligibility.target
    const choice = chooseRunNowPreset({
        runPresetId: entry.fields.presetId,
        assistantPresetId: await deps.assistantPresetId(target.conversationId),
        currentId: await deps.currentPresetId(),
        presets: await deps.presets(),
    })
    if (choice.kind === 'none') {
        return { kind: 'error', text: language.scheduledRuns.runNowNoPreset }
    }
    const confirmed = await deps.confirm(language.scheduledRuns.runNowConfirm(entry.title ?? language.reminders.untitledConversation, choice.name))
    if (!confirmed) {
        return NONE
    }
    let open: RunNowOpen = 'not-reached'
    const result = await deps.runNow(target, async () => {
        open = 'threw'
        const opened = await deps.openConversation(target.conversationId, deps.leaveConfirm)
        open = opened
        return opened === 'opened' ? await deps.send(choice.presetId, target.text) : null
    })
    return runNowOutcome(result, open)
}
