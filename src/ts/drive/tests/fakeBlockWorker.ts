import { blockReplyTransfer, createBlockHandler, type BlockReply } from '../rtbBlockWorker'

/**
 * A fake `Worker` for the `.rtb` block client (`drive/rtbBlockClient.ts`). It crosses the worker boundary as a real one
 * does: a posted message and a reply both go through `structuredClone`, with the transfer list honoured, so a
 * transferred buffer is detached in the sender. It runs the real `createBlockHandler`, bracketed by `inWorker()` so a
 * test can tell worker work from calling-thread work.
 *
 * Replies are delivered after a macrotask (`auto`), or kept until `deliver()` (`hold`), oldest first. It records only
 * numbers and keeps no message after replying. A worker whose URL is not the block worker's is refused, as a platform
 * without that module would refuse it, and recorded in `foreignUrls`.
 *
 * Inflate sessions are counted: `openSessions()` is the number of sessions whose state the real handler still holds
 * in a live worker. A session ends by an `end` message, by an `inflateError` reply (the handler drops its state) or by
 * the worker's termination.
 */

export type FakeBlockPolicy = 'auto' | 'hold'

/**
 * What goes wrong with a job. `malformed` replies with the named field wrong. `falseNegative`, `corruptByte` and
 * `oversize` change an inflate reply only: a false `inflateError`, a flipped byte in the output, and output longer than
 * the declared size.
 */
export type FakeBlockFailure =
    | 'error' | 'messageerror' | 'silent' | 'errorReply' | 'falseNegative' | 'corruptByte' | 'oversize'
    | { malformed: 'id' | 'packed' | 'empty' | 'parts' }

export interface FakeBlockOptions {
    policy?: FakeBlockPolicy
    failure?: FakeBlockFailure
    /** The 1-based job (deflate and inflate together) from which `failure` applies; 1 when absent. */
    failFrom?: number
    /** Construction throws, as a platform without module workers does. */
    throwOnSpawn?: boolean
    /** The 1-based post (deflate and inflate together, `end` excluded) whose `postMessage` throws. */
    postThrowsAt?: number
}

export interface FakeBlockPost {
    /** The byte length of the posted bytes. */
    length: number
    /** The byte length of the buffer they arrived in: equal to `length` only for an exactly sized transfer. */
    bufferBytes: number
    level: number
}

export interface FakeInflatePost {
    session: number
    declared: number
    length: number
    final: boolean
}

export interface FakeBlockController {
    /** The deflate posts. */
    readonly posts: FakeBlockPost[]
    /** The inflate posts, in order. */
    readonly inflatePosts: FakeInflatePost[]
    readonly spawns: () => number
    readonly terminations: () => number
    /** Deflate jobs posted to a worker, whether or not it answered. */
    readonly deflateJobs: () => number
    /** Inflate reads posted to a worker, whether or not it answered. */
    readonly inflateJobs: () => number
    /** Sessions whose state a live worker still holds. */
    readonly openSessions: () => number
    /** `end` messages a live worker received. */
    readonly sessionEnds: () => number
    /** Jobs posted and neither answered nor ended by a termination. */
    readonly pendingCount: () => number
    /** Waits up to `ticks` macrotasks for a pending job; true when one was seen. Real timers, even under fake ones. */
    whenPending(ticks?: number): Promise<boolean>
    readonly foreignUrls: string[]
    /** True while the real handler runs, i.e. while work is on the worker side. */
    readonly inWorker: () => boolean
    /** Sends the oldest held reply to its worker, unless that worker was terminated. */
    deliver(): void
    uninstall(): void
}

const WORKER_URL_SUFFIX = '/rtbBlockWorker.ts'

const realSetTimeout = globalThis.setTimeout

function mutateReply(reply: BlockReply, field: 'id' | 'packed' | 'empty' | 'parts'): BlockReply {
    if ('error' in reply || 'inflateError' in reply) {
        return reply
    }
    if (field === 'id') {
        return { ...reply, id: reply.id + 999 }
    }
    if ('parts' in reply) {
        return field === 'parts' ? { id: reply.id, parts: 'not parts' as unknown as Uint8Array[], overflow: reply.overflow } : reply
    }
    if (field === 'empty') {
        return { ...reply, packed: new Uint8Array(0) }
    }
    return { id: reply.id, packed: 'not bytes' as unknown as Uint8Array }
}

/** The buffers a reply transfers; a malformed reply moves none. */
function transferOf(reply: BlockReply): ArrayBuffer[] {
    if ('packed' in reply) {
        return reply.packed instanceof Uint8Array ? blockReplyTransfer(reply) : []
    }
    if ('parts' in reply) {
        return Array.isArray(reply.parts) ? blockReplyTransfer(reply) : []
    }
    return []
}

/** Installs the fake as the global `Worker` and returns its controller; `uninstall` restores the previous global. */
export function installFakeBlockWorker(options: FakeBlockOptions = {}): FakeBlockController {
    const policy = options.policy ?? 'auto'
    const previous = (globalThis as { Worker?: unknown }).Worker
    const posts: FakeBlockPost[] = []
    const inflatePosts: FakeInflatePost[] = []
    const foreignUrls: string[] = []
    let spawnCount = 0
    let terminatedCount = 0
    let deflateCount = 0
    let inflateCount = 0
    let endCount = 0
    let postCount = 0
    let running = false
    const held: { worker: FakeWorker, reply: BlockReply, key: number }[] = []
    const open = new Set<number>()
    const sessions = new Set<string>()
    let nextKey = 1
    let nextWorker = 1

    class FakeWorker {
        onmessage: ((event: MessageEvent<unknown>) => void) | null = null
        onerror: ((event: Event) => void) | null = null
        onmessageerror: ((event: MessageEvent<unknown>) => void) | null = null
        private stopped = false
        private handle = createBlockHandler()
        private keys = new Set<number>()
        private number = nextWorker++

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
        }

        private sessionKey(session: number): string {
            return `${this.number}:${session}`
        }

        postMessage(message: unknown, transfer?: Transferable[] | { transfer?: Transferable[] }): void {
            const op = typeof message === 'object' && message !== null ? (message as { op?: unknown }).op : undefined
            if (op === 'end') {
                if (!this.stopped) {
                    endCount += 1
                    sessions.delete(this.sessionKey((message as { session: number }).session))
                    this.handle(structuredClone(message))
                }
                return
            }
            if (options.postThrowsAt === postCount + 1) {
                postCount += 1
                if (op === 'inflate') {
                    inflatePosts.push({ session: -1, declared: -1, length: -1, final: false })
                } else {
                    posts.push({ length: -1, bufferBytes: -1, level: -1 })
                }
                throw new Error('postMessage failed')
            }
            postCount += 1
            const list = Array.isArray(transfer) ? transfer : transfer?.transfer ?? []
            const data = structuredClone(message, { transfer: list }) as { bytes?: Uint8Array, level?: number, session?: number, declared?: number, final?: boolean }
            if (op === 'inflate') {
                inflateCount += 1
                inflatePosts.push({ session: data.session ?? -1, declared: data.declared ?? -1, length: data.bytes?.length ?? -1, final: data.final === true })
            } else {
                deflateCount += 1
                posts.push({ length: data.bytes?.length ?? -1, bufferBytes: data.bytes?.buffer.byteLength ?? -1, level: data.level ?? -1 })
            }
            if (this.stopped) {
                return
            }
            const key = nextKey
            nextKey += 1
            this.keys.add(key)
            open.add(key)
            if (op === 'inflate') {
                sessions.add(this.sessionKey(data.session as number))
            }
            running = true
            let reply: BlockReply | null
            try {
                reply = this.handle(data)
            } finally {
                running = false
            }
            if (reply === null) {
                this.close(key)
                return
            }
            if ('inflateError' in reply) {
                sessions.delete(this.sessionKey(data.session as number))
            }
            if (options.failure !== undefined && deflateCount + inflateCount >= (options.failFrom ?? 1)) {
                this.fail(options.failure, reply, key, data.session)
                return
            }
            this.route(reply, key)
        }

        terminate(): void {
            this.stopped = true
            terminatedCount += 1
            for (const key of this.keys) {
                open.delete(key)
            }
            this.keys.clear()
            for (const key of [...sessions]) {
                if (key.startsWith(`${this.number}:`)) {
                    sessions.delete(key)
                }
            }
        }

        private close(key: number): void {
            this.keys.delete(key)
            open.delete(key)
        }

        private fail(failure: FakeBlockFailure, reply: BlockReply, key: number, session: number | undefined): void {
            if (failure === 'error') {
                globalThis.setTimeout(() => this.onerror?.(new Event('error')), 0)
            } else if (failure === 'messageerror') {
                globalThis.setTimeout(() => this.onmessageerror?.(new MessageEvent('messageerror')), 0)
            } else if (failure === 'errorReply') {
                this.route({ id: reply.id, error: 'the worker failed' }, key)
            } else if (failure === 'falseNegative') {
                if ('parts' in reply && session !== undefined) {
                    // The worker that reports damage holds no state for the session afterwards.
                    this.handle({ op: 'end', session })
                    sessions.delete(this.sessionKey(session))
                    this.route({ id: reply.id, inflateError: 'injected damage' }, key)
                } else {
                    this.route(reply, key)
                }
            } else if (failure === 'corruptByte') {
                if ('parts' in reply && reply.parts.length > 0) {
                    const first = reply.parts[0].slice()
                    first[0] ^= 0xFF
                    this.route({ ...reply, parts: [first, ...reply.parts.slice(1)] }, key)
                } else {
                    this.route(reply, key)
                }
            } else if (failure === 'oversize') {
                this.route('parts' in reply ? { ...reply, parts: [...reply.parts, new Uint8Array(16)] } : reply, key)
            } else if (failure !== 'silent') {
                this.route(mutateReply(reply, failure.malformed), key)
            }
        }

        private route(reply: BlockReply, key: number): void {
            if (policy === 'hold') {
                held.push({ worker: this, reply, key })
            } else {
                globalThis.setTimeout(() => this.send(reply, key), 0)
            }
        }

        /** The reply goes back through a structured clone that transfers its buffers. */
        send(reply: BlockReply, key: number): void {
            if (this.stopped) {
                return
            }
            this.close(key)
            const cloned = structuredClone(reply, { transfer: transferOf(reply) })
            this.onmessage?.(new MessageEvent('message', { data: cloned }))
        }
    }

    ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
    return {
        posts,
        inflatePosts,
        spawns: () => spawnCount,
        terminations: () => terminatedCount,
        deflateJobs: () => deflateCount,
        inflateJobs: () => inflateCount,
        openSessions: () => sessions.size,
        sessionEnds: () => endCount,
        pendingCount: () => open.size,
        async whenPending(ticks = 10) {
            for (let i = 0; i < ticks; i++) {
                if (open.size > 0) {
                    return true
                }
                await new Promise<void>((resolve) => realSetTimeout.call(globalThis, resolve, 0))
            }
            return open.size > 0
        },
        foreignUrls,
        inWorker: () => running,
        deliver() {
            const next = held.shift()
            if (next !== undefined) {
                next.worker.send(next.reply, next.key)
            }
        },
        uninstall() {
            ;(globalThis as { Worker?: unknown }).Worker = previous
        },
    }
}

export { withoutWorker } from './fakePackWorker'
