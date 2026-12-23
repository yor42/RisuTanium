/**
 * `attachFetchLogResponse`: the response text of a log row. Diagnostic tests of a new helper, on synthetic
 * `Response` objects with small caps so each limit is reachable.
 */
import { describe, expect, test, vi } from 'vitest'
import { attachFetchLogResponse } from 'src/ts/fetchLogResponse'
import type { FetchLogField } from 'src/ts/requestLogRedact'

type Entry = { response: string, success: boolean, status?: number }

const SECRET = 'SYNTHETICsecret0000'

function newEntry(): Entry {
    return { response: 'Streamed Fetch', success: true }
}

/** A redactor that masks one literal secret, like the real one masks a configured credential. */
function maskSecret(_field: FetchLogField, text: string): string {
    return text.split(SECRET).join('[masked]')
}

async function drain(response: Response): Promise<string> {
    return await response.text()
}

function chunked(parts: Uint8Array[], init: ResponseInit = { status: 200 }): Response {
    let index = 0
    return new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
            if (index < parts.length) {
                controller.enqueue(parts[index++])
            }
            else {
                controller.close()
            }
        },
    }), init)
}

const encoder = new TextEncoder()

describe('attachFetchLogResponse', () => {
    test('T15 a text body is logged redacted and the caller reads it unchanged', async () => {
        const entry = newEntry()
        const body = `a ${SECRET} b`
        const wrapped = attachFetchLogResponse(entry, new Response(body, { status: 201, statusText: 'Created' }), maskSecret)
        expect(wrapped.status).toBe(201)
        expect(wrapped.statusText).toBe('Created')
        expect(await drain(wrapped)).toBe(body)
        expect(entry.response).toBe('a [masked] b')
        expect(entry.status).toBe(201)
        expect(entry.success).toBe(true)
    })

    test('T15 a failing status sets success false', async () => {
        const entry = newEntry()
        await drain(attachFetchLogResponse(entry, new Response('x', { status: 503 }), maskSecret))
        expect(entry.status).toBe(503)
        expect(entry.success).toBe(false)
    })

    test('T15 binary content types log the placeholder and return the same response', () => {
        for (const type of ['image/png', 'audio/mpeg', 'video/mp4', 'application/octet-stream', 'application/pdf', 'application/zip', 'application/x-protobuf', 'IMAGE/PNG; charset=x']) {
            const entry = newEntry()
            const res = new Response('bytes', { status: 200, headers: { 'content-type': type } })
            expect(attachFetchLogResponse(entry, res, maskSecret), type).toBe(res)
            expect(entry.response, type).toBe('[Binary Response]')
            expect(entry.status, type).toBe(200)
        }
    })

    test('T15 an application/json body is not binary', async () => {
        const entry = newEntry()
        await drain(attachFetchLogResponse(entry, new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }), maskSecret))
        expect(entry.response).toBe('{}')
    })

    test('T15 a null body and 204, 205, 304 log the empty string and return the same response', () => {
        const nullBody = new Response(null, { status: 200 })
        const entry = newEntry()
        expect(attachFetchLogResponse(entry, nullBody, maskSecret)).toBe(nullBody)
        expect(entry.response).toBe('')
        for (const status of [204, 205, 304]) {
            const other = newEntry()
            const res = new Response(null, { status })
            expect(attachFetchLogResponse(other, res, maskSecret), String(status)).toBe(res)
            expect(other.response, String(status)).toBe('')
            expect(other.status, String(status)).toBe(status)
        }
    })

    test('T15 over the cap, the text is cut in bytes after redaction and the marker follows', async () => {
        const entry = newEntry()
        const body = 'a'.repeat(100)
        await drain(attachFetchLogResponse(entry, new Response(body, { status: 200 }), maskSecret, { maxBytes: 40, marginBytes: 10 }))
        expect(entry.response).toBe('a'.repeat(40) + '\n\n...[truncated after 40 bytes]')
    })

    test('T15 a body exactly at the cap carries no marker', async () => {
        const entry = newEntry()
        await drain(attachFetchLogResponse(entry, new Response('a'.repeat(40), { status: 200 }), maskSecret, { maxBytes: 40, marginBytes: 10 }))
        expect(entry.response).toBe('a'.repeat(40))
    })

    test('T15 the cap counts bytes, never splits a character and the caller still gets every byte', async () => {
        const entry = newEntry()
        const body = '€'.repeat(20)
        const wrapped = attachFetchLogResponse(entry, new Response(body, { status: 200 }), maskSecret, { maxBytes: 10, marginBytes: 6 })
        expect(await drain(wrapped)).toBe(body)
        expect(entry.response).toBe('€'.repeat(3) + '\n\n...[truncated after 10 bytes]')
    })

    test('T15 a secret that straddles the cap is masked whole before the cut', async () => {
        const entry = newEntry()
        const body = 'x'.repeat(30) + SECRET + 'y'.repeat(30)
        await drain(attachFetchLogResponse(entry, new Response(body, { status: 200 }), maskSecret, { maxBytes: 40, marginBytes: 40 }))
        expect(entry.response).not.toContain('SYNTHETICs')
        expect(entry.response.startsWith('x'.repeat(30) + '[masked]')).toBe(true)
        expect(entry.response.endsWith('\n\n...[truncated after 40 bytes]')).toBe(true)
    })

    test('T15 the marker is appended after redaction, not run through the redactor', async () => {
        const entry = newEntry()
        const redact = vi.fn((_field: FetchLogField, text: string) => text)
        await drain(attachFetchLogResponse(entry, new Response('a'.repeat(100), { status: 200 }), redact, { maxBytes: 40, marginBytes: 10 }))
        expect(redact).toHaveBeenCalledTimes(1)
        expect(redact.mock.calls[0][0]).toBe('response')
        expect(redact.mock.calls[0][1]).not.toContain('truncated')
    })

    test('T15 a multibyte character split across chunks is decoded whole', async () => {
        const entry = newEntry()
        const bytes = encoder.encode('a€b')
        await drain(attachFetchLogResponse(entry, chunked([bytes.subarray(0, 2), bytes.subarray(2)]), maskSecret))
        expect(entry.response).toBe('a€b')
    })

    test('T17 a cancel finishes the row, then cancels the source with the reason', async () => {
        const entry = newEntry()
        const sourceCancel = vi.fn()
        const res = new Response(new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(encoder.encode(`one ${SECRET}`))
            },
            cancel: sourceCancel,
        }), { status: 200 })
        const reader = attachFetchLogResponse(entry, res, maskSecret).body!.getReader()
        await reader.read()
        expect(entry.response).toBe('Streamed Fetch')
        await reader.cancel('why')
        expect(entry.response).toBe('one [masked]')
        expect(sourceCancel).toHaveBeenCalledWith('why')
    })

    test('T18 a source error finishes the row with the partial text and errors the caller', async () => {
        const entry = newEntry()
        let fail: (() => void) | undefined
        const res = new Response(new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(encoder.encode('half'))
                fail = () => controller.error(new Error('boom'))
            },
        }), { status: 200 })
        const reader = attachFetchLogResponse(entry, res, maskSecret).body!.getReader()
        await reader.read()
        fail?.()
        await expect(reader.read()).rejects.toThrow('boom')
        expect(entry.response).toBe('half')
    })

    test('T24 the source is read only as the caller reads (no tee read-ahead)', async () => {
        const entry = newEntry()
        let pulls = 0
        const res = new Response(new ReadableStream<Uint8Array>({
            pull(controller) {
                pulls++
                controller.enqueue(encoder.encode('c'))
            },
        }, { highWaterMark: 0 }), { status: 200 })
        const wrapped = attachFetchLogResponse(entry, res, maskSecret)
        await new Promise((resolve) => setTimeout(resolve, 10))
        expect(pulls).toBe(0)
        const reader = wrapped.body!.getReader()
        await reader.read()
        await new Promise((resolve) => setTimeout(resolve, 10))
        expect(pulls).toBe(1)
        await reader.cancel()
    })

    test('a status outside 200-599 is returned as it came instead of throwing', async () => {
        const entry = newEntry()
        const source = new Response('x', { status: 200 })
        Object.defineProperty(source, 'status', { value: 0 })
        const result = attachFetchLogResponse(entry, source, maskSecret)
        expect(result).toBe(source)
        expect(await drain(result)).toBe('x')
    })

    test('a locked body is returned as it came instead of throwing', async () => {
        const entry = newEntry()
        const source = new Response('x', { status: 200 })
        const reader = source.body!.getReader()
        const result = attachFetchLogResponse(entry, source, maskSecret)
        expect(result).toBe(source)
        reader.releaseLock()
    })
})
