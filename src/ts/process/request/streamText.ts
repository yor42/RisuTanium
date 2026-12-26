import type { StreamResponseChunk } from './request'

/** A reply stream that gives `text` as its one chunk and fails with `message` on the read after it. */
export function failedReplyStream(text: string, message: string): ReadableStream<StreamResponseChunk> {
    let given = false
    return new ReadableStream<StreamResponseChunk>({
        pull(controller) {
            if (!given) {
                given = true
                controller.enqueue({ '0': text })
                return
            }
            controller.error(new Error(message))
        },
    }, { highWaterMark: 0 })
}

/**
 * Reads a reply stream to its end and returns its text. Chunks are cumulative (each `"0"` holds the whole text so far, as the
 * plugin stream adapter builds them), so the last chunk is the reply. Null when the stream closes with no chunk or the last
 * chunk carries no string `"0"`. A reader failure rejects. An abort cancels the reader, which settles the stream's usage
 * accounting, and rejects; a stream that ends normally is read to `done`, never abandoned.
 */
export async function collectStreamText(stream: ReadableStream<StreamResponseChunk>, signal: AbortSignal | null): Promise<string | null> {
    const reader = stream.getReader()
    let last: StreamResponseChunk | undefined
    let aborted = false
    const onAbort = (): void => {
        aborted = true
        reader.cancel().catch(() => { })
    }
    if (signal?.aborted === true) {
        onAbort()
    } else {
        signal?.addEventListener('abort', onAbort, { once: true })
    }
    try {
        while (true) {
            const step = await reader.read()
            if (aborted) {
                throw new DOMException('Aborted', 'AbortError')
            }
            if (step.done) {
                break
            }
            last = step.value
        }
    } finally {
        signal?.removeEventListener('abort', onAbort)
        reader.releaseLock()
    }
    const text: unknown = last?.['0']
    return typeof text === 'string' ? text : null
}
