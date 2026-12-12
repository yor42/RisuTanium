import { handleSha256Message, type Sha256Reply } from './sha256Worker'

/**
 * A fake `Worker` for the SHA-256 client (`sha256Client.ts`). It crosses the worker boundary as a real one does: a
 * posted message and a reply both go through `structuredClone`, with the transfer list honoured, so a transferred
 * buffer is detached in the sender. It runs the real `handleSha256Message`, so the replies are the real worker's.
 *
 * Replies are delivered after a macrotask (`auto`), or kept until `deliver()` (`hold`), oldest first. A worker whose URL
 * is not the SHA-256 worker's is refused, as a platform without that module would refuse it, and recorded in
 * `foreignUrls`. The `error` event records every `preventDefault` call, as the window error guard's absence of a report
 * depends on it.
 */

export type FakeSha256Policy = 'auto' | 'hold'

/** What goes wrong with a job. `malformed` replies with the named field wrong. */
export type FakeSha256Failure =
    | 'error' | 'messageerror' | 'silent' | 'errorReply'
    | { malformed: 'id' | 'hexType' | 'hexLength' | 'hexCase' }

export interface FakeSha256Options {
    policy?: FakeSha256Policy
    failure?: FakeSha256Failure
    /** The 1-based job from which `failure` applies; 1 when absent. */
    failFrom?: number
    /** Construction throws, as a platform without module workers does. */
    throwOnSpawn?: boolean
    /** The 1-based post whose `postMessage` throws. */
    postThrowsAt?: number
}

export interface FakeSha256Post {
    /** The byte length of the posted bytes. */
    length: number
    /** The byte length of the buffer they arrived in: equal to `length` only for an exactly sized transfer. */
    bufferBytes: number
}

export interface FakeSha256Controller {
    /** The posts that reached the worker, in order. */
    readonly posts: FakeSha256Post[]
    /** The arrays the page posted, as the page's objects before the clone; a post that threw is included. */
    readonly sentBytes: Uint8Array[]
    /** Workers constructed successfully. */
    readonly spawns: () => number
    /** Constructions attempted at the SHA-256 worker URL, whether or not one threw. */
    readonly spawnAttempts: () => number
    readonly terminations: () => number
    /** Jobs posted and neither answered nor ended by a termination. */
    readonly pendingCount: () => number
    /** How many times the page cancelled an `error` event. */
    readonly prevented: () => number
    /** Waits up to `ticks` macrotasks for a pending job; true when one was seen. Real timers, even under fake ones. */
    whenPending(ticks?: number): Promise<boolean>
    readonly foreignUrls: string[]
    /** Sends the oldest held reply to its worker, unless that worker was terminated. */
    deliver(): void
    /** Fires an event on the live worker now, as a worker fault between replies does. */
    fire(kind: 'error' | 'messageerror'): void
    uninstall(): void
}

const WORKER_URL_SUFFIX = '/sha256Worker.ts'

const realSetTimeout = globalThis.setTimeout

function mutateReply(reply: Sha256Reply, field: 'id' | 'hexType' | 'hexLength' | 'hexCase'): Sha256Reply {
    if (field === 'id') {
        return { ...reply, id: reply.id + 999 }
    }
    if (!('hex' in reply)) {
        return reply
    }
    if (field === 'hexType') {
        return { id: reply.id, hex: 5 as unknown as string }
    }
    return field === 'hexLength'
        ? { id: reply.id, hex: reply.hex.slice(0, 63) }
        : { id: reply.id, hex: `${reply.hex.slice(0, 63)}A` }
}

/** Installs the fake as the global `Worker` and returns its controller; `uninstall` restores the previous global. */
export function installFakeSha256Worker(options: FakeSha256Options = {}): FakeSha256Controller {
    const policy = options.policy ?? 'auto'
    const previous = (globalThis as { Worker?: unknown }).Worker
    const posts: FakeSha256Post[] = []
    const sentBytes: Uint8Array[] = []
    const foreignUrls: string[] = []
    let spawnCount = 0
    let attemptCount = 0
    let terminatedCount = 0
    let postCount = 0
    let preventedCount = 0
    let live: FakeWorker | null = null
    const held: { worker: FakeWorker, reply: Sha256Reply, key: number }[] = []
    const open = new Set<number>()
    let nextKey = 1

    class FakeWorker {
        onmessage: ((event: MessageEvent<unknown>) => void) | null = null
        onerror: ((event: Event) => void) | null = null
        onmessageerror: ((event: MessageEvent<unknown>) => void) | null = null
        private stopped = false
        private keys = new Set<number>()

        constructor(url: unknown, _options?: unknown) {
            // The bundler tooling may append a query (`?worker_file&type=module`) to the worker module's URL.
            if (!String(url).split(/[?#]/)[0].endsWith(WORKER_URL_SUFFIX)) {
                foreignUrls.push(String(url))
                throw new Error('no such worker module')
            }
            attemptCount += 1
            if (options.throwOnSpawn === true) {
                throw new Error('no module workers here')
            }
            spawnCount += 1
            live = this
        }

        postMessage(message: unknown, transfer?: Transferable[] | { transfer?: Transferable[] }): void {
            sentBytes.push((message as { bytes: Uint8Array }).bytes)
            if (options.postThrowsAt === postCount + 1) {
                postCount += 1
                throw new Error('postMessage failed')
            }
            postCount += 1
            const list = Array.isArray(transfer) ? transfer : transfer?.transfer ?? []
            const data = structuredClone(message, { transfer: list }) as { id: number, bytes: Uint8Array }
            posts.push({ length: data.bytes.length, bufferBytes: data.bytes.buffer.byteLength })
            if (this.stopped) {
                return
            }
            const key = nextKey
            nextKey += 1
            this.keys.add(key)
            open.add(key)
            const reply = handleSha256Message(data)
            if (options.failure !== undefined && postCount >= (options.failFrom ?? 1)) {
                this.fail(options.failure, reply, key)
            } else {
                this.route(reply, key)
            }
        }

        terminate(): void {
            this.stopped = true
            terminatedCount += 1
            for (const key of this.keys) {
                open.delete(key)
            }
            this.keys.clear()
            if (live === this) {
                live = null
            }
        }

        fireEvent(kind: 'error' | 'messageerror'): void {
            if (kind === 'error') {
                this.onerror?.({ preventDefault: () => { preventedCount += 1 } } as unknown as Event)
            } else {
                this.onmessageerror?.(new MessageEvent('messageerror'))
            }
        }

        private close(key: number): void {
            this.keys.delete(key)
            open.delete(key)
        }

        private fail(failure: FakeSha256Failure, reply: Sha256Reply, key: number): void {
            if (failure === 'error' || failure === 'messageerror') {
                realSetTimeout.call(globalThis, () => this.fireEvent(failure), 0)
            } else if (failure === 'errorReply') {
                this.route({ id: reply.id, error: 'the worker failed' }, key)
            } else if (failure !== 'silent') {
                this.route(mutateReply(reply, failure.malformed), key)
            }
        }

        private route(reply: Sha256Reply, key: number): void {
            if (policy === 'hold') {
                held.push({ worker: this, reply, key })
            } else {
                realSetTimeout.call(globalThis, () => this.send(reply, key), 0)
            }
        }

        /** The reply goes back through a structured clone, as the real wiring's does. */
        send(reply: Sha256Reply, key: number): void {
            if (this.stopped) {
                return
            }
            this.close(key)
            const cloned = structuredClone(reply) as Sha256Reply
            this.onmessage?.(new MessageEvent('message', { data: cloned }))
        }
    }

    ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
    return {
        posts,
        sentBytes,
        spawns: () => spawnCount,
        spawnAttempts: () => attemptCount,
        terminations: () => terminatedCount,
        pendingCount: () => open.size,
        prevented: () => preventedCount,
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
        deliver() {
            const next = held.shift()
            if (next !== undefined) {
                next.worker.send(next.reply, next.key)
            }
        },
        fire(kind) {
            live?.fireEvent(kind)
        },
        uninstall() {
            ;(globalThis as { Worker?: unknown }).Worker = previous
        },
    }
}
