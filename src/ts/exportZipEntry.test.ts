import { describe, test, expect } from 'vitest'
import { createZipEntryChannel, ZipEntryConsumerStoppedError } from './exportZipEntry'

const bytes = (...values: number[]) => new Uint8Array(values)

describe('createZipEntryChannel', () => {
    test('T4-N23: a write settles only when the consumer has taken the chunk (one chunk in flight)', async () => {
        const channel = createZipEntryChannel()
        const iterator = channel.pieces[Symbol.asyncIterator]()
        let first = false
        let second = false
        const w1 = channel.writer.write(bytes(1)).then(() => { first = true })
        const w2 = channel.writer.write(bytes(2)).then(() => { second = true })
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(first).toBe(false)
        expect(second).toBe(false)
        expect(await iterator.next()).toEqual({ done: false, value: bytes(1) })
        await w1
        expect(first).toBe(true)
        expect(second).toBe(false)
        expect(await iterator.next()).toEqual({ done: false, value: bytes(2) })
        await w2
        expect(second).toBe(true)
    })

    test('T4-N23: a write to a waiting consumer is handed over at once; close ends the pieces', async () => {
        const channel = createZipEntryChannel()
        const iterator = channel.pieces[Symbol.asyncIterator]()
        const read = iterator.next()
        await channel.writer.write(bytes(7))
        expect(await read).toEqual({ done: false, value: bytes(7) })
        const last = iterator.next()
        await channel.writer.close()
        expect(await last).toEqual({ done: true, value: undefined })
        expect(channel.closed).toBe(true)
        expect(channel.failed).toBe(false)
    })

    test('T4-N23: abort makes the pieces throw and rejects the pending and later writes', async () => {
        const channel = createZipEntryChannel()
        const iterator = channel.pieces[Symbol.asyncIterator]()
        const pending = channel.writer.write(bytes(1))
        const reason = new Error('card export failed')
        channel.abort(reason)
        await expect(pending).rejects.toBe(reason)
        await expect(channel.writer.write(bytes(2))).rejects.toBe(reason)
        await expect(iterator.next()).rejects.toBe(reason)
        await expect(channel.writer.close()).rejects.toBe(reason)
        expect(channel.failed).toBe(true)
        expect(channel.closed).toBe(false)
    })

    test('T4-N23: abort wakes a consumer that is already waiting', async () => {
        const channel = createZipEntryChannel()
        const iterator = channel.pieces[Symbol.asyncIterator]()
        const waiting = iterator.next()
        const reason = new Error('stop')
        await channel.writer.abort(reason)
        await expect(waiting).rejects.toBe(reason)
    })

    test('T4-N23: a consumer that stops reading fails the pending and later writes', async () => {
        const channel = createZipEntryChannel()
        const iterator = channel.pieces[Symbol.asyncIterator]()
        const pending = channel.writer.write(bytes(1))
        await iterator.return?.()
        await expect(pending).rejects.toBeInstanceOf(ZipEntryConsumerStoppedError)
        await expect(channel.writer.write(bytes(2))).rejects.toBeInstanceOf(ZipEntryConsumerStoppedError)
        expect(channel.failed).toBe(true)
    })

    test('T4-N23: the first ending wins; a later abort does not undo a close', async () => {
        const channel = createZipEntryChannel()
        await channel.writer.close()
        channel.abort(new Error('late'))
        expect(channel.closed).toBe(true)
        expect(channel.failed).toBe(false)
        await expect(channel.writer.write(bytes(1))).rejects.toThrow(/closed/)
    })
})
