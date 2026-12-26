/**
 * The pure rules of an assistant's emotion pick: which of its images are emotions, which part of a reply may be shown to
 * a classifier, and which label an answer names. Node-safe: no store, no network.
 */
import { emotionClassifierInput } from '../../emotionClassifier'
import { thoughtRegion } from '../speech/segmenterProjection'
import { ASSISTANT_DEFAULT_STATE, ASSISTANT_STATUS_NAMES, type AssistantView } from './assistantRead'

const NOT_EMOTIONS: ReadonlySet<string> = new Set([ASSISTANT_DEFAULT_STATE, ...ASSISTANT_STATUS_NAMES])

/** The emotion images of an assistant, in stored order; none when its images are unreadable. */
export function emotionLabels(states: AssistantView['states']): string[] {
    return states === null ? [] : [...states.keys()].filter((name) => !NOT_EMOTIONS.has(name))
}

function withoutThoughts(text: string): string {
    const region = thoughtRegion(text)
    return region === null ? text : text.slice(0, region.start) + '\n' + text.slice(region.end)
}

/**
 * The end of the visible reply, or '' when there is nothing to classify. Thoughts and tool blocks are removed from the
 * whole reply before the tail is cut, so a tail can never start inside one.
 */
export function visibleReplyTail(raw: string): string {
    return emotionClassifierInput(withoutThoughts(raw))
}

const OUTER_NOISE = /^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu

function fold(text: string): string {
    return text.normalize('NFC').toLowerCase().replace(OUTER_NOISE, '')
}

function escapeForRegExp(text: string): string {
    return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
}

function answerText(raw: string): string {
    const answer = withoutThoughts(raw).trim()
    if (!answer.startsWith('{')) {
        return answer
    }
    try {
        const parsed: unknown = JSON.parse(answer)
        const emotion = typeof parsed === 'object' && parsed !== null && 'emotion' in parsed ? parsed.emotion : undefined
        return typeof emotion === 'string' ? emotion : ''
    } catch {
        // Not JSON after all: read it as the plain text it is.
        return answer
    }
}

/**
 * The label an answer names, or null. An exact label wins; otherwise case, form and outer punctuation are ignored, and
 * then a label standing as a whole word counts, in both cases only when exactly one label matches.
 */
export function matchEmotionAnswer(raw: string, labels: readonly string[]): string | null {
    const answer = answerText(raw)
    if (labels.includes(answer)) {
        return answer
    }
    const folded = fold(answer)
    if (folded === '') {
        return null
    }
    const candidates = labels.map((label) => ({ label, key: fold(label) })).filter(({ key }) => key !== '')
    let found = candidates.filter(({ key }) => key === folded)
    if (found.length === 0) {
        found = candidates.filter(({ key }) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeForRegExp(key)}(?![\\p{L}\\p{N}])`, 'u').test(folded))
    }
    return found.length === 1 ? found[0].label : null
}
