/**
 * The emotion image of the side chat's novel view: one pick per conversation, in page memory only. The pick is started
 * by the finished reply while a novel view is mounted and lives at module level, so leaving the view does not lose it.
 */
import { language } from 'src/lang'
import { alertToast } from 'src/ts/alert'
import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
import { pickAssistantEmotion, type EmotionFailure } from 'src/ts/process/utility/assistants/assistantEmotionPick'
import type { AssistantView } from 'src/ts/process/utility/assistants/assistantRead'
import type { FinalReplyEvent } from 'src/ts/process/utility/utilityConversation.svelte'

interface EmotionEntry { turnId: string, assistantId: string, name: string }
interface EmotionDeps { find: typeof findAssistant, pick: typeof pickAssistantEmotion, toast: (text: string) => void }
type FinalReply = Extract<FinalReplyEvent, { kind: 'final' }>

// Replaced, never mutated, so a reader tracks the one assignment.
let picks = $state.raw<ReadonlyMap<string, EmotionEntry>>(new Map())
// Stays in place after its pick settled, so a later cancel or reply also ends a late failure report.
let running: AbortController | null = null
let attachedViews = 0
const told = new Set<string>()

/** The emotion image name to show for this turn of this assistant, or null. */
export function sideChatEmotionFor(conversationId: string, turnId: string, view: AssistantView | undefined): string | null {
    const entry = picks.get(conversationId)
    if (entry === undefined || view === undefined || entry.turnId !== turnId || entry.assistantId !== view.id
        || view.emotionMethod === 'off' || view.states?.has(entry.name) !== true) {
        return null
    }
    return entry.name
}

/** What a failure says, and the key under which it is said once. */
function failureNotice(failure: EmotionFailure): { cause: string, text: string } {
    switch (failure.cause) {
        case 'no-key': return { cause: failure.cause, text: language.errors.emotionDecisionNoKey }
        case 'key': return { cause: failure.cause, text: failure.message }
        case 'decision': return { cause: `${failure.cause} ${failure.status}`, text: language.errors.emotionDecisionFailed(failure.status) }
        case 'model': return { cause: failure.cause, text: language.errors.emotionModelFailed }
        case 'device': return { cause: failure.cause, text: language.errors.emotionDeviceFailed }
    }
}

async function runPick(event: FinalReply, view: AssistantView, controller: AbortController, deps: EmotionDeps): Promise<void> {
    const current = (): boolean => !controller.signal.aborted && event.isCurrent()
    // With no novel view mounted the failure is not said, and not counted as said.
    const tell = (failure: EmotionFailure): void => {
        if (!current() || attachedViews === 0) {
            return
        }
        const { cause, text } = failureNotice(failure)
        if (!told.has(cause)) {
            told.add(cause)
            deps.toast(text)
        }
    }
    const outcome = await deps.pick(view, event.text, controller.signal, { onLateFailure: tell })
    if (!current()) {
        return
    }
    if (outcome.kind === 'failed') {
        tell(outcome)
    }
    else if (outcome.kind === 'pick') {
        const { conversationId, turnId, assistantId } = event.owner
        picks = new Map(picks).set(conversationId, { turnId, assistantId, name: outcome.name })
    }
}

/**
 * Listens for finished replies on behalf of one mounted novel view and returns the detach. Detaching only stops
 * listening: a running pick goes on and the stored picks stay.
 */
export function attachSideChatEmotion(
    subscribe: (listener: (event: FinalReplyEvent) => void) => () => void,
    deps: EmotionDeps = { find: findAssistant, pick: pickAssistantEmotion, toast: alertToast },
): () => void {
    const unsubscribe = subscribe((event) => {
        if (event.kind === 'cancel') {
            running?.abort()
            return
        }
        if (event.kind !== 'final') {
            return
        }
        const view = deps.find(event.owner.assistantId)
        if (view === undefined || view.emotionMethod === 'off') {
            return
        }
        running?.abort()
        running = new AbortController()
        void runPick(event, view, running, deps)
    })
    attachedViews++
    let attached = true
    return () => {
        if (attached) {
            attached = false
            attachedViews--
            unsubscribe()
        }
    }
}

export function resetSideChatEmotionForTests(): void {
    running?.abort()
    running = null
    attachedViews = 0
    told.clear()
    picks = new Map()
}
