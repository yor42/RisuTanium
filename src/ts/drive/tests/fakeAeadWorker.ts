import { handleAeadMessage, type AeadReply } from '../rtb/sealed/aeadWorker'

/**
 * A fake `Worker` for the AES-GCM client (`drive/rtb/sealed/aeadClient.ts`). It crosses the worker boundary as a real
 * one does: a posted message and a reply both go through `structuredClone`, with the transfer list honoured, so a
 * transferred buffer is detached in the sender. It runs the real `handleAeadMessage`, so the replies are the real
 * worker's.
 *
 * Replies are delivered after a macrotask (`auto`), or kept until `deliver()` (`hold`), oldest first. A worker whose URL
 * is not the AEAD worker's is refused, as a platform without that module would refuse it, and recorded in
 * `foreignUrls`.
 *
 * It keeps the page's own objects of every post (`sentKey`, `sentData`, recorded before a `postThrowsAt` throw, so a
 * failed post is observable) and the page-side `out` of every delivered reply (`deliveredOut`, after the clone), so a
 * test can read whether the page zeroed them.
 */

export type FakeAeadPolicy = 'auto' | 'hold'

/**
 * What goes wrong with a job. `malformed` replies with the named field wrong. `falseAuth` answers an open with a tag
 * verdict although the tag is good; `authOnSeal` answers a seal with one.
 */
export type FakeAeadFailure =
    | 'error' | 'messageerror' | 'silent' | 'errorReply' | 'falseAuth' | 'authOnSeal'
    | { malformed: 'id' | 'out' | 'length' }

export interface FakeAeadOptions {
    policy?: FakeAeadPolicy
    failure?: FakeAeadFailure
    /** The 1-based job (seal and open together) from which `failure` applies; 1 when absent. */
    failFrom?: number
    /** Construction throws, as a platform without module workers does. */
    throwOnSpawn?: boolean
    /** The 1-based post whose `postMessage` throws. */
    postThrowsAt?: number
}

export interface FakeAeadPost {
    op: string
    /** The byte length of the posted data. */
    length: number
    /** The byte length of the buffer it arrived in: equal to `length` only for an exactly sized transfer. */
    bufferBytes: number
}

export interface FakeAeadController {
    /** The posts that reached the worker, in order. */
    readonly posts: FakeAeadPost[]
    /** The key arrays the page posted, as the page's objects before the clone; a post that threw is included. */
    readonly sentKey: Uint8Array[]
    /** The data arrays the page posted, as the page's objects before the clone; a post that threw is included. */
    readonly sentData: Uint8Array[]
    /** The `out` of every reply the page received, as the page's objects after the clone. */
    readonly deliveredOut: Uint8Array[]
    /** Workers constructed successfully. */
    readonly spawns: () => number
    /** Constructions attempted at the AEAD worker URL, whether or not one threw. */
    readonly spawnAttempts: () => number
    readonly terminations: () => number
    /** Seal jobs posted to a worker, whether or not it answered. */
    readonly sealJobs: () => number
    /** Open jobs posted to a worker, whether or not it answered. */
    readonly openJobs: () => number
    /** Jobs posted and neither answered nor ended by a termination. */
    readonly pendingCount: () => number
    /** Waits up to `ticks` macrotasks for a pending job; true when one was seen. Real timers, even under fake ones. */
    whenPending(ticks?: number): Promise<boolean>
    readonly foreignUrls: string[]
    /** Sends the oldest held reply to its worker, unless that worker was terminated. */
    deliver(): void
    uninstall(): void
}

const WORKER_URL_SUFFIX = '/aeadWorker.ts'

const realSetTimeout = globalThis.setTimeout

function mutateReply(reply: AeadReply, field: 'id' | 'out' | 'length'): AeadReply {
    if (field === 'id') {
        return { ...reply, id: reply.id + 999 }
    }
    if (!('out' in reply)) {
        return reply
    }
    return field === 'out'
        ? { id: reply.id, out: 'not bytes' as unknown as Uint8Array }
        : { id: reply.id, out: new Uint8Array(3) }
}

/** Installs the fake as the global `Worker` and returns its controller; `uninstall` restores the previous global. */
export function installFakeAeadWorker(options: FakeAeadOptions = {}): FakeAeadController {
    const policy = options.policy ?? 'auto'
    const previous = (globalThis as { Worker?: unknown }).Worker
    const posts: FakeAeadPost[] = []
    const sentKey: Uint8Array[] = []
    const sentData: Uint8Array[] = []
    const deliveredOut: Uint8Array[] = []
    const foreignUrls: string[] = []
    let spawnCount = 0
    let attemptCount = 0
    let terminatedCount = 0
    let sealCount = 0
    let openCount = 0
    let postCount = 0
    const held: { worker: FakeWorker, reply: AeadReply, key: number }[] = []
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
        }

        postMessage(message: unknown, transfer?: Transferable[] | { transfer?: Transferable[] }): void {
            const posted = message as { op: string, key: Uint8Array, data: Uint8Array }
            sentKey.push(posted.key)
            sentData.push(posted.data)
            if (options.postThrowsAt === postCount + 1) {
                postCount += 1
                throw new Error('postMessage failed')
            }
            postCount += 1
            const list = Array.isArray(transfer) ? transfer : transfer?.transfer ?? []
            const data = structuredClone(message, { transfer: list }) as { id: number, op: string, data: Uint8Array }
            posts.push({ op: data.op, length: data.data.length, bufferBytes: data.data.buffer.byteLength })
            if (data.op === 'seal') {
                sealCount += 1
            } else {
                openCount += 1
            }
            if (this.stopped) {
                return
            }
            const key = nextKey
            nextKey += 1
            this.keys.add(key)
            open.add(key)
            const jobNumber = sealCount + openCount
            void handleAeadMessage(data).then((reply) => {
                if (this.stopped) {
                    return
                }
                if (options.failure !== undefined && jobNumber >= (options.failFrom ?? 1)) {
                    this.fail(options.failure, reply, key, data.op)
                } else {
                    this.route(reply, key)
                }
            })
        }

        terminate(): void {
            this.stopped = true
            terminatedCount += 1
            for (const key of this.keys) {
                open.delete(key)
            }
            this.keys.clear()
        }

        private close(key: number): void {
            this.keys.delete(key)
            open.delete(key)
        }

        private fail(failure: FakeAeadFailure, reply: AeadReply, key: number, op: string): void {
            if (failure === 'error') {
                globalThis.setTimeout(() => this.onerror?.(new Event('error')), 0)
            } else if (failure === 'messageerror') {
                globalThis.setTimeout(() => this.onmessageerror?.(new MessageEvent('messageerror')), 0)
            } else if (failure === 'errorReply') {
                this.route({ id: reply.id, error: 'the worker failed' }, key)
            } else if (failure === 'falseAuth') {
                this.route(op === 'open' ? { id: reply.id, auth: true } : reply, key)
            } else if (failure === 'authOnSeal') {
                this.route(op === 'seal' ? { id: reply.id, auth: true } : reply, key)
            } else if (failure !== 'silent') {
                this.route(mutateReply(reply, failure.malformed), key)
            }
        }

        private route(reply: AeadReply, key: number): void {
            if (policy === 'hold') {
                held.push({ worker: this, reply, key })
            } else {
                globalThis.setTimeout(() => this.send(reply, key), 0)
            }
        }

        /** The reply goes back through a structured clone that transfers its output buffer, as the real wiring does. */
        send(reply: AeadReply, key: number): void {
            if (this.stopped) {
                return
            }
            this.close(key)
            const transfer = 'out' in reply && reply.out instanceof Uint8Array ? [reply.out.buffer as ArrayBuffer] : []
            const cloned = structuredClone(reply, { transfer }) as AeadReply
            if ('out' in cloned && cloned.out instanceof Uint8Array) {
                deliveredOut.push(cloned.out)
            }
            this.onmessage?.(new MessageEvent('message', { data: cloned }))
        }
    }

    ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
    return {
        posts,
        sentKey,
        sentData,
        deliveredOut,
        spawns: () => spawnCount,
        spawnAttempts: () => attemptCount,
        terminations: () => terminatedCount,
        sealJobs: () => sealCount,
        openJobs: () => openCount,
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
