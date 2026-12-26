/**
 * Asks one classifier which emotion image fits a finished reply. Node-safe and it never throws. Only the visible tail of
 * the reply reaches an adapter, and each adapter is loaded only when it runs, so with the method off nothing is loaded.
 */
import { raceAbort } from '../../abortRace'
import { emotionClassifierSchema } from '../../emotionClassifier'
import { emotionLabels, matchEmotionAnswer, visibleReplyTail } from './assistantEmotion'
import type { AssistantEmotionMethod, AssistantView } from './assistantRead'

export type EmotionFailure =
    | { cause: 'no-key' } | { cause: 'key', message: string }
    | { cause: 'decision', status: string } | { cause: 'model' } | { cause: 'device' }
export type EmotionOutcome = { kind: 'pick', name: string } | { kind: 'none' } | ({ kind: 'failed' } & EmotionFailure)
export interface EmotionAsk { labels: readonly string[], text: string }
export type EmotionAdapter = (ask: EmotionAsk, signal: AbortSignal) => Promise<EmotionOutcome>

/** The longest a pick is waited for, whatever the method. */
export const EMOTION_PICK_LIMIT_MS = 30_000

const NONE: EmotionOutcome = { kind: 'none' }
// Lower case: E5 places a capitalised label by its spelling, and "Sad" then loses to other labels on sad replies.
const documentOf = (label: string): string => 'emotion:' + label.toLowerCase()
const MODEL_PROMPT = "Choose the one label that best matches the speaker's emotion at the end of the message. Answer with that label only, exactly as written."

// Always the local E5 model: the user's memory model may be a remote service, and the reply must not leave the device.
const device: EmotionAdapter = async ({ labels, text }) => {
    const { HypaProcesser } = await import('../../memory/hypamemory')
    const processer = new HypaProcesser('multiE5Small')
    await processer.addText(labels.map(documentOf))
    const [top] = await processer.similaritySearchScored(text)
    const name = labels.find((label) => documentOf(label) === top?.[0])
    return name === undefined ? NONE : { kind: 'pick', name }
}

// `requestChatDataMain`, not `requestChatData`: the latter runs plugin replacers and the open character's request
// trigger on the text, and retries and walks fallback models.
const model: EmotionAdapter = async ({ labels, text }, signal) => {
    const [{ requestChatDataMain }, { suppressInterceptorsFor }] = await Promise.all([
        import('../../request/request'),
        import('../../request/interceptorSuppression'),
    ])
    // Suppression is by identity, so the request must carry this very signal.
    suppressInterceptorsFor(signal)
    const response = await requestChatDataMain({
        formated: [
            { role: 'system', content: `${MODEL_PROMPT}\nLabels: ${JSON.stringify(labels)}` },
            { role: 'user', content: text },
        ],
        bias: {},
        maxTokens: 100,
        useStreaming: false,
        noMultiGen: true,
        tools: [],
        schema: emotionClassifierSchema([...labels]),
        extractJson: 'emotion',
    }, 'emotion', signal)
    if (response.type === 'success') {
        const name = matchEmotionAnswer(response.result, labels)
        return name === null ? NONE : { kind: 'pick', name }
    }
    if (response.type === 'streaming') {
        void response.result.cancel().catch(() => {})
    }
    return { kind: 'failed', cause: 'model' }
}

const decision: EmotionAdapter = async ({ labels, text }, signal) => {
    const [{ runEmotionDecision, DECISION_MODEL }, { currentKey }, { resolveSecretForProxy }, { globalFetch }, { suppressInterceptorsFor }] = await Promise.all([
        import('../../emotionDecision'),
        import('../../request/secretKey'),
        import('../../../secretRef'),
        import('../../../globalApi.svelte'),
        import('../../request/interceptorSuppression'),
    ])
    const outcome = await runEmotionDecision({
        labels,
        state: text,
        model: DECISION_MODEL,
        readKey: () => currentKey('openrouterKey'),
        resolve: resolveSecretForProxy,
        // The decision module makes its own signal per request, so suppression is registered here.
        fetch: (url, args) => {
            suppressInterceptorsFor(args.abortSignal)
            return globalFetch(url, args)
        },
        signal,
        timeoutMs: 8000,
        graceMs: 2000,
    })
    switch (outcome.kind) {
        case 'pick': return { kind: 'pick', name: outcome.label }
        case 'noKey': return { kind: 'failed', cause: 'no-key' }
        case 'keyStop': return { kind: 'failed', cause: 'key', message: outcome.message }
        case 'failed':
            if (outcome.reason === 'timeout') {
                return NONE
            }
            return { kind: 'failed', cause: 'decision', status: outcome.reason === 'status' ? String(outcome.status) : '-' }
        default: return NONE
    }
}

export const emotionAdapters: Record<Exclude<AssistantEmotionMethod, 'off'>, EmotionAdapter> = { device, model, decision }

/**
 * The emotion image to show for `reply`, chosen among `view`'s emotions. With one emotion image it is returned with no
 * request. A pick that is not made within `EMOTION_PICK_LIMIT_MS`, or whose `signal` aborts, is `none`. Only a device
 * failure that arrives after the limit is passed to `onLateFailure`: the other methods fail because they were abandoned.
 */
export async function pickAssistantEmotion(
    view: Pick<AssistantView, 'states' | 'emotionMethod'>,
    reply: string,
    signal: AbortSignal,
    options?: { adapters?: typeof emotionAdapters, onLateFailure?: (failure: EmotionFailure) => void },
): Promise<EmotionOutcome> {
    const method = view.emotionMethod
    const labels = emotionLabels(view.states)
    if (method === 'off' || labels.length === 0) {
        return NONE
    }
    if (labels.length === 1) {
        return { kind: 'pick', name: labels[0] }
    }
    const text = visibleReplyTail(reply)
    if (text === '') {
        return NONE
    }
    const adapter = (options?.adapters ?? emotionAdapters)[method]
    const thrown: EmotionFailure = method === 'decision' ? { cause: 'decision', status: '-' } : { cause: method }
    const work = async (abandoned: AbortSignal): Promise<EmotionOutcome> => {
        let outcome: EmotionOutcome
        try {
            outcome = await adapter({ labels, text }, abandoned)
        } catch {
            outcome = { kind: 'failed', ...thrown }
        }
        if (outcome.kind === 'failed') {
            // Cause and status only: a provider's text or a key message must not reach the log.
            console.warn('The emotion pick failed', outcome.cause, outcome.cause === 'decision' ? outcome.status : '')
        }
        return outcome
    }
    const raced = await raceAbort(signal, work, {
        label: 'The emotion pick',
        timeoutMs: EMOTION_PICK_LIMIT_MS,
        onLateValue: (late) => {
            if (method === 'device' && late.kind === 'failed' && !signal.aborted) {
                options?.onLateFailure?.({ cause: 'device' })
            }
        },
    })
    if (!raced.settled || signal.aborted) {
        return NONE
    }
    const outcome = raced.value
    return outcome.kind === 'pick' && !labels.includes(outcome.name) ? NONE : outcome
}
