// @vitest-environment node
/**
 * The pure SSE splitter of the MCP client. T5 is a diagnostic for a new module; the inputs are literal strings.
 */
import { describe, expect, test } from 'vitest'
import { sseFields, takeSseEvents } from '../sseEvents'

describe('takeSseEvents', () => {
    test('splits on a blank line for LF, CRLF and lone CR', () => {
        for (const nl of ['\n', '\r\n', '\r']) {
            const { events, rest } = takeSseEvents(`data: a${nl}${nl}data: b${nl}${nl}data: c`, false)
            expect(events).toEqual(['data: a', 'data: b'])
            expect(rest).toBe('data: c')
        }
    })

    test('keeps a CR at the very end of the buffer in the rest, so a CRLF cut across calls does not split', () => {
        const first = takeSseEvents('data: a\r\n\r', false)
        expect(first.events).toEqual([])
        const second = takeSseEvents(first.rest + '\n', false)
        expect(second.events).toEqual(['data: a'])
        expect(second.rest).toBe('')
    })

    test('a CR cut mid-event waits for the next call', () => {
        const first = takeSseEvents('event: x\r', false)
        expect(first.events).toEqual([])
        const second = takeSseEvents(first.rest + '\ndata: y\r\n\r\n', false)
        expect(second.events).toEqual(['event: x\ndata: y'])
    })

    test('final flushes a non-blank rest as an event and drops a blank one', () => {
        expect(takeSseEvents('data: a', true)).toEqual({ events: ['data: a'], rest: '' })
        expect(takeSseEvents('  \n', true)).toEqual({ events: [], rest: '' })
    })
})

describe('sseFields', () => {
    test('accepts data and event with or without one space', () => {
        expect(sseFields('event: endpoint\ndata: /m')).toEqual({ data: '/m', event: 'endpoint' })
        expect(sseFields('event:endpoint\ndata:/m')).toEqual({ data: '/m', event: 'endpoint' })
    })

    test('drops only one leading space of data', () => {
        expect(sseFields('data:  x')).toEqual({ data: ' x', event: '' })
    })

    test('joins data lines with a newline', () => {
        expect(sseFields('data: a\ndata: b').data).toBe('a\nb')
    })

    test('data is null when there is no data line', () => {
        expect(sseFields('event: ping').data).toBeNull()
        expect(sseFields(': comment').data).toBeNull()
    })
})
