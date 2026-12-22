import { describe, expect, test } from 'vitest'
import { collectStreamText } from '../streamText'
import type { StreamResponseChunk } from '../request'

function streamOf(chunks: StreamResponseChunk[]): ReadableStream<StreamResponseChunk> {
    return new ReadableStream<StreamResponseChunk>({
        start(controller) {
            for (const chunk of chunks) {
                controller.enqueue(chunk)
            }
            controller.close()
        },
    })
}

describe('collectStreamText', () => {
    test('T1 cumulative chunks: the last chunk is the whole reply', async () => {
        const text = await collectStreamText(streamOf([{ '0': 'Hel' }, { '0': 'Hello' }, { '0': 'Hello world' }]), null)

        expect(text).toBe('Hello world')
    })

    test('T1 a stream with no chunk gives null', async () => {
        expect(await collectStreamText(streamOf([]), null)).toBeNull()
    })

    test('T1 a last chunk without a string "0" gives null', async () => {
        expect(await collectStreamText(streamOf([{ '0': 'partial' }, { other: 'x' }]), null)).toBeNull()
    })

    test('T1 a reader failure after a chunk rejects', async () => {
        const failing = new ReadableStream<StreamResponseChunk>({
            start(controller) {
                controller.enqueue({ '0': 'one' })
                controller.error(new Error('provider broke'))
            },
        })

        await expect(collectStreamText(failing, null)).rejects.toThrow('provider broke')
    })

    test('T1 an abort cancels the reader and rejects', async () => {
        let cancelled = false
        const open = new ReadableStream<StreamResponseChunk>({
            start(controller) {
                controller.enqueue({ '0': 'one' })
            },
            cancel() {
                cancelled = true
            },
        })
        const controller = new AbortController()

        const pending = collectStreamText(open, controller.signal)
        setTimeout(() => controller.abort(), 0)

        await expect(pending).rejects.toThrow()
        expect(cancelled).toBe(true)
    })

    test('T1 an already aborted signal cancels without reading and rejects', async () => {
        let cancelled = false
        const open = new ReadableStream<StreamResponseChunk>({
            cancel() {
                cancelled = true
            },
        })
        const controller = new AbortController()
        controller.abort()

        await expect(collectStreamText(open, controller.signal)).rejects.toThrow()
        expect(cancelled).toBe(true)
    })
})
