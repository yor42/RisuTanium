/**
 * The reader of a reply that is still being written: it polls the reply's text on its own timer, cuts it into sentences and
 * gives them to an open player session, which is created at the first speakable sentence. A text that changed before anything
 * of it was heard is replaced; a change of heard text is reported. The reader never stops the session: the owner decides that,
 * so a stopped report never reaches the owner before the reason for it.
 *
 * Node-safe at load: the segmenter and the player's types only.
 */
import type { OpenSpeechSession } from './player'
import { createSpeechSegmenter } from './segmenter'
import type { SpeechRequest } from './types'

/** The pause between the end of one pass and the next. */
export const EARLY_PASS_MS = 250

export type EarlySession = Pick<OpenSpeechSession, 'append' | 'close' | 'withdraw' | 'begun'>

export interface EarlyReaderInput {
    /** The reply text so far, or null once it stopped being written or is no longer current. */
    read: () => string | null
    /** The requests that speak one sentence. */
    requestsOf: (sentence: string) => SpeechRequest[]
    /** Creates the session with its first items. */
    open: (items: SpeechRequest[]) => EarlySession
    /** The reader ended itself: heard text changed, or a step threw. */
    report: (cause: 'revision' | 'failure') => void
}

export interface EarlyReader {
    /** Flushes the final text into the session and closes it. */
    finish(finalText: string): void
    /** Ends the polling; the session is the owner's to stop. */
    stop(): void
    /** Whether any item has begun to play. */
    heard(): boolean
}

interface Item {
    request: SpeechRequest
    /** The source offset where the item's sentence ends. */
    end: number
}

export function startEarlyReader(input: EarlyReaderInput): EarlyReader {
    const segmenter = createSpeechSegmenter()
    const items: Item[] = []
    let session: EarlySession | null = null
    /** The last text whose prefix is what the segmenter committed. */
    let seen = ''
    let last: string | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false

    function stop(): void {
        stopped = true
        clearTimeout(timer)
    }

    function fail(cause: 'revision' | 'failure'): void {
        stop()
        input.report(cause)
    }

    /**
     * Takes back what has not begun to play. False when the reading cannot go on: the text up to the last item that has
     * begun is different, or the session takes no changes.
     */
    function revise(text: string): boolean {
        const kept = session === null ? 0 : session.withdraw()
        if (kept === null) {
            fail('failure')
            return false
        }
        const heardEnd = kept > 0 ? items[kept - 1].end : 0
        // The rest of a sentence that has partly begun is still the reply's text and is spoken after it.
        const rest = items.slice(kept).filter((item) => item.end === heardEnd)
        items.length = kept
        if (!text.startsWith(seen.slice(0, heardEnd))) {
            fail('revision')
            return false
        }
        if (rest.length > 0) {
            items.push(...rest)
            session?.append(rest.map((item) => item.request))
        }
        segmenter.rewind(heardEnd)
        return true
    }

    function feed(text: string, final: boolean): void {
        const push = () => final ? segmenter.finish(text) : segmenter.push(text)
        // A final text shorter than what was committed lacks queued text, which the segmenter alone would accept.
        let events = final && text.length < segmenter.committedEnd ? null : push()
        if (events === null || events.some((event) => event.kind === 'revised')) {
            if (!revise(text) || stopped) return
            events = push()
        }
        if (text.length >= segmenter.committedEnd) seen = text
        const added: Item[] = []
        for (const event of events) {
            if (event.kind !== 'segment') continue
            for (const request of input.requestsOf(event.segment.text)) added.push({ request, end: event.segment.end })
        }
        if (added.length === 0) return
        items.push(...added)
        const requests = added.map((item) => item.request)
        if (session === null) session = input.open(requests)
        else session.append(requests)
    }

    function schedule(): void {
        if (!stopped) timer = setTimeout(pass, EARLY_PASS_MS)
    }

    function pass(): void {
        if (stopped) return
        try {
            const text = input.read()
            // The terminal event of the reply decides what happens next.
            if (text === null) return
            if (text !== last) {
                last = text
                feed(text, false)
            }
        } catch (error) {
            console.error('Early reading failed:', error)
            fail('failure')
            return
        }
        schedule()
    }

    schedule()

    return {
        finish(finalText) {
            if (stopped) return
            clearTimeout(timer)
            try {
                feed(finalText, true)
                if (!stopped) session?.close()
                stopped = true
            } catch (error) {
                console.error('Early reading could not finish:', error)
                fail('failure')
            }
        },
        stop,
        heard: () => session !== null && session.begun() > 0,
    }
}
