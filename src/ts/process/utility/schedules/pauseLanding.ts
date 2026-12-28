import { language } from 'src/lang'
import { alertToast } from 'src/ts/alert'
import { saveAndWait, type RunCommitDeps } from 'src/ts/storage/commitWait'
import { bootBaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { DBState } from '../../../stores.svelte'
import { IRIS_CARDS_KEY } from '../conversations/irisCards'
import { readUtilityLimits } from '../conversations/conversationLimits'
import { readOnlyReason, type Step } from '../conversations/conversationModel'
import { getSavedConversation, importScheduledPair, withdrawScheduledTurn } from '../conversations/conversationStore'
import { reloadOpenConversation, utilityCannotSave, utilityConversation } from '../utilityConversation.svelte'
import { utilityRunLive } from '../utilityRuns.svelte'
import { goneOfOnPage } from './nodeIntakeHost'
import type { RunnerAnswer } from './nodeRunnerTransport'
import { readPauseCards, type PauseCards } from './pausedCall'
import { noticeName } from './runCopy'
import type { RunCardFacts } from './runCardApply'
import { snapshotInStateFile } from './scheduleClaimPort'
import type { PageRunReport, PausedRun } from './scheduledRun'
import { readExternalMember } from './schedExternal'
import { fitTurnSteps } from './schedSteps'
import { pageMessageId, schedRunId } from './schedTools'
import { failureReasonOf, readBlob, runStepsOf, scheduledPairOf, type IntakeBlob } from './scheduleIntake'
import { runIdsOf } from './scheduleList'
import { showReport } from './scheduleRunEvents'
import { scheduleStateSealed, type ScheduleArmAuth } from './scheduleState'
import { readToolsMember } from './scheduleToolReport'
import type { ToolPauses } from './toolPauses'

/**
 * How a paused run of the desktop app reaches its conversation: `takeBack` removes the run's own unanswered message while a
 * question waits, and `finish` lands the message and the reply, or why there is none, as the Node server's landing record does.
 * The suggestion cards of the run go on the landed turn; a landing with a reply also applies them, after its covered save.
 */

/** Whether the page may change a conversation now: not sealed, no restore, and a save loop that takes changes. */
function pageBlocked(): boolean {
    return scheduleStateSealed() || restoreInProgress() || utilityCannotSave() !== null
}

function conversationBusy(conversationId: string): boolean {
    return utilityRunLive(conversationId)
        || (utilityConversation.conversationId === conversationId && (utilityConversation.preparing || utilityConversation.runId !== null))
}

/**
 * Takes the run's message out of its conversation. False, with nothing changed, while the page cannot change it or the
 * conversation is busy or read-only; true also when there is no message of the run to take.
 */
export function takeBack(run: PausedRun): boolean {
    if (pageBlocked() || conversationBusy(run.conversationId)) {
        return false
    }
    const taken = withdrawScheduledTurn(run.conversationId, pageMessageId(run.id, run.slot, run.slotAt), { id: run.id, slot: run.slot })
    if (taken.ok === true) {
        reloadOpenConversation(run.conversationId)
        return true
    }
    return taken.reason === 'absent'
}

export type PauseLandingDeps = {
    store: Pick<ToolPauses, 'finishCheck' | 'finishRemove'>
    now: () => number
    commitDeps: RunCommitDeps
    /** What the page shows of a landed run: its refused calls and the servers its reply does not hold. */
    report: (report: PageRunReport) => Promise<void>
    /** Applies the suggestion cards of a landed reply. */
    applyCards: (run: string, facts: RunCardFacts) => Promise<void>
}

function answer(status: number, code: string): RunnerAnswer {
    return { status, body: { code } }
}

/** The held record's answer: the entry stays and a later try lands it. */
const held = () => answer(423, 'schedule-lock')

function replyText(body64: string | undefined): string | null {
    if (body64 === undefined) {
        return ''
    }
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(body64), (char) => char.charCodeAt(0)))
    } catch {
        return null
    }
}

/**
 * The authority the schedule holds now, over the arm the question was asked under; null when it cannot be read or schedules
 * are off.
 */
async function readArmAuth(id: string, armHash: string): Promise<ScheduleArmAuth | null> {
    const snapshot = await snapshotInStateFile([{ id, armHash }])
    return snapshot.ok && snapshot.switchOn ? snapshot.views.get(id)?.arm?.auth ?? null : null
}

/** What applying the landed cards needs, all from the entry, so it is the same after a restart. */
function cardFacts(blob: IntakeBlob, turnId: string, cards: PauseCards, assistantId: string, armHash: string): RunCardFacts {
    return {
        conversationId: blob.conversationId ?? '', turnId, assistantId, readsEpoch: cards.readsEpoch,
        readAuth: () => readArmAuth(blob.id, armHash),
    }
}

export function createPauseLanding(deps: PauseLandingDeps) {
    /** The keys whose discard notice was shown this page life. */
    const discarded = new Set<string>()
    /** What a written pair still owes: the apply of its cards and its notices, by entry key; done after the first covered save. */
    const owed = new Map<string, () => Promise<void>>()

    /** The notices a written pair owes, or nothing. */
    function noticesOf(blob: IntakeBlob, text: string, wentOn: boolean, listsServers: boolean): (() => Promise<void>) | null {
        const failed = wentOn && text === ''
        const member = readToolsMember(blob.tools)
        const tools = member !== null && member.policy !== 'skip' && member.exceptions.length > 0 ? member : null
        const external = !listsServers && blob.external !== undefined ? readExternalMember(blob.external) : null
        if (!failed && tools === null && external === null) {
            return null
        }
        return async () => {
            if (failed) {
                const reason = failureReasonOf(blob.noReply)
                showReport({ id: blob.id, slot: blob.slot, slotAt: blob.slotAt, state: 'failed', at: deps.now(), ...(reason === undefined ? {} : { reason }) })
            }
            if (tools !== null || external !== null) {
                await deps.report({
                    run: schedRunId(blob.id, blob.slot, blob.slotAt), id: blob.id, name: noticeName(blob.text ?? ''),
                    conversationId: blob.conversationId ?? '', tools, external, replied: text !== '',
                })
            }
        }
    }

    /** Waits for a save that holds what is in memory now; `before` is the mark count before the change. */
    async function covered(before: number): Promise<boolean> {
        const exit = await saveAndWait(deps.commitDeps, before, new AbortController().signal)
        return exit === 'covered' && utilityCannotSave() === null
    }

    return {
        /**
         * Lands one waiting call and removes its entry. 200 only when the entry is gone or nothing is left to do. `given` are
         * the suggestions of the whole run when a later part made more than the entry holds.
         */
        async finish(key: string, claim: string | null, header: string, body64?: string, given?: PauseCards): Promise<RunnerAnswer> {
            const check = await deps.store.finishCheck(key, claim, header)
            if (check.kind === 'answer') {
                return check.answer
            }
            const blob = readBlob(JSON.stringify(check.header.blob))
            const text = replyText(body64)
            const needs = check.header.needs
            const wentOn = Array.isArray(needs) && needs.includes('paused-run')
            if (blob === null || text === null || blob.conversationId === null || blob.text === null) {
                return answer(400, 'schedule-pause-bad-request')
            }
            const steps: Step[] | null = wentOn ? runStepsOf(blob, text) : (text === '' && blob.call !== undefined ? [{ ...blob.call }] : null)
            if (steps === null) {
                return answer(400, 'schedule-pause-bad-request')
            }
            const conversationId = blob.conversationId
            if (pageBlocked() || !bootBaselineStamp().known || conversationBusy(conversationId)) {
                return held()
            }
            // The synchronous stretch: nothing here awaits until the pair is in the conversation.
            const saved = getSavedConversation(conversationId)
            if (saved !== undefined && readOnlyReason(saved) !== null) {
                return held()
            }
            const marks = deps.commitDeps.getMarkCount()
            const taken = withdrawScheduledTurn(conversationId, pageMessageId(blob.id, blob.slot, blob.slotAt), { id: blob.id, slot: blob.slot })
            const gone = goneOfOnPage(blob)
            if (gone !== null) {
                if (!discarded.has(key)) {
                    discarded.add(key)
                    alertToast(language.scheduledRuns.replyDiscardedGone)
                }
                owed.delete(key)
                if (taken.ok === true) {
                    reloadOpenConversation(conversationId)
                    if (!await covered(marks)) {
                        return answer(503, 'pause-not-saved')
                    }
                }
                return await deps.store.finishRemove(key)
            }
            const now = getSavedConversation(conversationId)
            if (!runIdsOf(DBState.db).has(blob.id) || now === undefined || readOnlyReason(now) !== null || typeof now.record.workspaceId === 'string') {
                reloadOpenConversation(conversationId)
                return held()
            }
            const limit = readUtilityLimits(DBState.db).turnBytes
            const { user, assistant } = scheduledPairOf(key, blob, text, deps.now(), steps)
            const pause = check.entry.pause
            const cards = given ?? readPauseCards(pause.cards)
            // Put on before the steps are fitted: the steps give way first and then the text is cut, never the cards.
            const fitted = fitTurnSteps(cards === null ? assistant : { ...assistant, [IRIS_CARDS_KEY]: cards.member }, limit, steps.length)
            const written = importScheduledPair(conversationId, user, fitted, blob.preset, limit)
            if (written.ok === false && written.reason !== 'exists') {
                reloadOpenConversation(conversationId)
                return held()
            }
            if (written.ok === true) {
                const notices = noticesOf(blob, text, wentOn, fitted.external !== undefined)
                const arm = typeof pause.arm === 'object' && pause.arm !== null && 'hash' in pause.arm ? pause.arm.hash : undefined
                // Only a landing with a reply applies its cards. One that answers `exists` changes no card.
                const facts = cards !== null && text !== '' && typeof arm === 'string'
                    ? cardFacts(blob, assistant.id, cards, pause.assistant, arm) : null
                if (notices !== null || facts !== null) {
                    owed.set(key, async () => {
                        // Started first and not awaited: a failing notice must not keep the cards from their one apply.
                        if (facts !== null) {
                            deps.applyCards(schedRunId(blob.id, blob.slot, blob.slotAt), facts).catch((error: unknown) => {
                                console.error('Schedules: The suggestions of a landed run could not be applied:', error)
                            })
                        }
                        await notices?.()
                    })
                }
            }
            reloadOpenConversation(conversationId)
            // After an `exists` with nothing changed the save request adds a mark of its own, so a commit past `count - 1`
            // covers the earlier write too.
            const changed = taken.ok === true || written.ok === true
            if (!await covered(changed ? marks : Math.max(0, deps.commitDeps.getMarkCount() - 1))) {
                return answer(503, 'pause-not-saved')
            }
            const due = owed.get(key)
            if (due !== undefined) {
                owed.delete(key)
                await due().catch((error: unknown) => {
                    console.error('Schedules: A landed run could not be reported:', error)
                })
            }
            return await deps.store.finishRemove(key)
        },
    }
}
