import { createGzipJobHandler, gzipReplyTransfer, type GzipJobReply } from '../exportGzipWorker'

/**
 * A fake `Worker` for the export's gzip client (`drive/exportGzipClient.ts`). It crosses the worker boundary as a real
 * one does: a posted message and a reply both go through `structuredClone`, with the transfer list honoured, so a
 * transferred buffer is detached in the sender and a received batch reports the capacity of the buffer it arrived in.
 * It runs the real `createGzipJobHandler`, bracketed by `inWorker()` so a test can tell worker gzip work from main-thread
 * gzip work.
 *
 * It records only numbers (batch lengths and buffer capacities) and keeps no message after replying; none of its methods
 * is a `vi.fn`, because a mock would keep the bytes alive and the retention tests must be able to see that they are not.
 * A worker whose URL is not the gzip worker's is refused, as a platform without that module would refuse it, and recorded
 * in `foreignUrls`: the stub packing client then falls back inline, as it does under plain vitest.
 */

export type FakeGzipPolicy = 'immediate' | 'hold'

/** What goes wrong at the end message. `malformed` replies with the named field wrong; the others are events or a bad reply. */
export type FakeGzipFailure = 'error' | 'messageerror' | 'silent' | 'errorReply' | { malformed: 'id' | 'header' | 'length' | 'input' }

export interface FakeGzipOptions {
    policy?: FakeGzipPolicy
    failure?: FakeGzipFailure
    /** Construction throws, as a platform without module workers does. */
    throwOnSpawn?: boolean
    /** The 1-based post whose `postMessage` throws; `'end'` makes the end message throw. */
    postThrowsAt?: number | 'end'
}

export interface FakeGzipBatchRecord {
    /** The number of msgpack bytes in the batch. */
    length: number
    /** The byte length of the buffer the batch arrived in: equal to `length` only for an exactly sized transfer. */
    bufferBytes: number
}

export interface FakeGzipController {
    readonly batches: FakeGzipBatchRecord[]
    readonly batchCount: () => number
    readonly endReceived: () => boolean
    readonly spawns: () => number
    readonly terminations: () => number
    readonly foreignUrls: string[]
    /** True while the real handler runs, i.e. while gzip work is on the worker side. */
    readonly inWorker: () => boolean
    /** Sends the held reply to the last spawned worker, unless it was terminated. */
    deliver(): void
    uninstall(): void
}

const WORKER_URL_SUFFIX = '/exportGzipWorker.ts'

function mutateReply(reply: GzipJobReply, field: 'id' | 'header' | 'length' | 'input'): GzipJobReply {
    if ('error' in reply) {
        return reply
    }
    if (field === 'id') {
        return { ...reply, id: reply.id + 999 }
    }
    if (field === 'length') {
        return { ...reply, length: reply.length + 1 }
    }
    if (field === 'input') {
        return { ...reply, input: reply.input + 1 }
    }
    const pieces = reply.pieces.map((piece, index) => {
        if (index !== 0) {
            return piece
        }
        const changed = Uint8Array.from(piece)
        changed[0] ^= 1
        return changed
    })
    return { ...reply, pieces }
}

/** Installs the fake as the global `Worker` and returns its controller; `uninstall` restores the previous global. */
export function installFakeGzipWorker(options: FakeGzipOptions = {}): FakeGzipController {
    const policy = options.policy ?? 'immediate'
    const previous = (globalThis as { Worker?: unknown }).Worker
    const batches: FakeGzipBatchRecord[] = []
    const foreignUrls: string[] = []
    let spawnCount = 0
    let terminatedCount = 0
    let ended = false
    let running = false
    let held: GzipJobReply | null = null
    let last: FakeWorker | null = null

    class FakeWorker {
        onmessage: ((event: MessageEvent<unknown>) => void) | null = null
        onerror: ((event: Event) => void) | null = null
        onmessageerror: ((event: MessageEvent<unknown>) => void) | null = null
        private stopped = false
        private posts = 0
        private handle = createGzipJobHandler()

        constructor(url: unknown, _options?: unknown) {
            // The bundler tooling may append a query (`?worker_file&type=module`) to the worker module's URL.
            if (!String(url).split(/[?#]/)[0].endsWith(WORKER_URL_SUFFIX)) {
                foreignUrls.push(String(url))
                throw new Error('no such worker module')
            }
            if (options.throwOnSpawn === true) {
                throw new Error('no module workers here')
            }
            spawnCount += 1
            last = this
        }

        postMessage(message: unknown, transfer?: Transferable[] | { transfer?: Transferable[] }): void {
            this.posts += 1
            const isEnd = typeof message === 'object' && message !== null && (message as { end?: unknown }).end === true
            if (options.postThrowsAt === this.posts || (options.postThrowsAt === 'end' && isEnd)) {
                throw new Error('postMessage failed')
            }
            const list = Array.isArray(transfer) ? transfer : transfer?.transfer ?? []
            const data = structuredClone(message, { transfer: list }) as { batch?: Uint8Array, lengths?: number[] }
            if (data.batch instanceof Uint8Array) {
                batches.push({ length: data.batch.length, bufferBytes: data.batch.buffer.byteLength })
            }
            if (isEnd) {
                ended = true
            }
            if (this.stopped) {
                return
            }
            running = true
            let reply: GzipJobReply | null
            try {
                reply = this.handle(data)
            } finally {
                running = false
            }
            if (reply === null) {
                return
            }
            if (isEnd && options.failure !== undefined) {
                this.fail(options.failure, reply)
                return
            }
            this.route(reply)
        }

        terminate(): void {
            this.stopped = true
            terminatedCount += 1
        }

        private fail(failure: FakeGzipFailure, reply: GzipJobReply): void {
            if (failure === 'error') {
                setTimeout(() => this.onerror?.(new Event('error')), 0)
            } else if (failure === 'messageerror') {
                setTimeout(() => this.onmessageerror?.(new MessageEvent('messageerror')), 0)
            } else if (failure === 'errorReply') {
                this.route({ id: 'id' in reply ? reply.id : 0, error: 'the worker failed' })
            } else if (failure !== 'silent') {
                this.route(mutateReply(reply, failure.malformed))
            }
        }

        private route(reply: GzipJobReply): void {
            if (policy === 'hold') {
                held = reply
            } else {
                setTimeout(() => this.send(reply), 0)
            }
        }

        /** The reply goes back through a structured clone that transfers the compressed buffers. */
        send(reply: GzipJobReply): void {
            if (this.stopped) {
                return
            }
            const cloned = structuredClone(reply, { transfer: gzipReplyTransfer(reply) })
            this.onmessage?.(new MessageEvent('message', { data: cloned }))
        }
    }

    ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
    return {
        batches,
        batchCount: () => batches.length,
        endReceived: () => ended,
        spawns: () => spawnCount,
        terminations: () => terminatedCount,
        foreignUrls,
        inWorker: () => running,
        deliver() {
            const reply = held
            held = null
            if (reply !== null) {
                last?.send(reply)
            }
        },
        uninstall() {
            ;(globalThis as { Worker?: unknown }).Worker = previous
        },
    }
}

export { withoutWorker } from './fakePackWorker'
