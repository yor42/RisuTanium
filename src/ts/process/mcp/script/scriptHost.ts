/**
 * The page side of pure scripts: it runs one script in a killable module Worker and returns one result.
 *
 * The host can be replaced. Every consumer sees only `ScriptHost` and `ScriptRunRequest`/`ScriptRunResult`; the Worker
 * types stay behind `ScriptWorkerPort`.
 *
 * The Lua contract of a script:
 * - It returns text chunks only. The environment is the one built by scriptPrelude.ts, for this host and any later one.
 * - Arguments reach the script as one table, `local args = ...`: a `string` is a Lua string, an `integer` a Lua integer,
 *   a `number` always a float, a `boolean` a boolean. A value that does not match the schema ends the call as
 *   `unavailable`, and so does an input of more than 1 MiB of source and string arguments together.
 * - The result is the first return value: a string, cut by length, or a finite number formatted by Lua `tostring`.
 *   Anything else is a `bad-result`.
 * - 32 MiB of counted Lua heap and 128 MiB of Worker linear memory, both hard; growth past either is refused with a
 *   memory error; only an uncaught memory error ends the call; a request refused by the 128 MiB bound stays refused for
 *   the rest of the call; the bounds are ceilings, and a script under them is not guaranteed to finish.
 * - 10 s per call, start-up included, enforced by `Worker.terminate()` alone.
 *
 * One running Worker per host instance: later calls wait in FIFO order, and a queued call's time starts at its own
 * spawn. A consumer must hold one module-level host, so that the page runs one script Worker at a time. A null port
 * ends the call as `unavailable`: there is no fallback and no engine on the page thread.
 */
import type { SandboxRequest, ScriptArgSchema, WorkerReply } from './scriptSandbox'
import { capResult } from '../serverToolText'

export type { ScriptArgSchema }

const MIB = 1024 * 1024
const DETAIL_POINTS = 1000

export const SCRIPT_CAPS = {
    timeMs: 10_000,
    heapBytes: 32 * MIB,
    linearBytes: 128 * MIB,
    resultBytes: 64 * 1024,
} as const

export interface ScriptRunRequest {
    source: string
    args: Record<string, string | number | boolean>
    schema: ScriptArgSchema
    caps: { timeMs: number; heapBytes: number; linearBytes: number; resultBytes: number }
}

export type ScriptRunResult =
    | { kind: 'ok'; text: string; cut: boolean }
    | { kind: 'refused'; reason: 'time-cap' | 'memory-cap' | 'lua-error' | 'bad-result' | 'unavailable' | 'stopped'; detail?: string }

export interface ScriptHost {
    run(req: ScriptRunRequest, signal?: AbortSignal): Promise<ScriptRunResult>
}

/** What the host needs of a worker; `createScriptWorkerPort` adapts a real one. */
export interface ScriptWorkerPort {
    post(message: SandboxRequest): void
    listen(onReply: (reply: unknown) => void, onFailure: () => void): void
    terminate(): void
}

/** The port over a real Worker. `terminate` is the only way it ends; it never calls `close()`. */
function portFromWorker(worker: Worker): ScriptWorkerPort {
    return {
        post: (message) => worker.postMessage(message),
        listen(onReply, onFailure) {
            worker.onmessage = (event: MessageEvent<unknown>) => onReply(event.data)
            worker.onerror = () => onFailure()
            worker.onmessageerror = () => onFailure()
        },
        terminate: () => worker.terminate(),
    }
}

export function createScriptWorkerPort(): ScriptWorkerPort | null {
    if (typeof Worker === 'undefined') {
        return null
    }
    try {
        const worker = new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' })
        return portFromWorker(worker)
    } catch {
        return null
    }
}

function isWorkerReply(value: unknown): value is WorkerReply {
    if (typeof value !== 'object' || value === null) {
        return false
    }
    const reply = value as Record<string, unknown>
    if (reply.type === 'done') {
        return typeof reply.text === 'string' && typeof reply.cut === 'boolean'
    }
    return reply.type === 'fail'
        && (reply.kind === 'memory' || reply.kind === 'lua-error' || reply.kind === 'bad-result' || reply.kind === 'unavailable')
        && typeof reply.detail === 'string'
}

function clipDetail(detail: string): string {
    return Array.from(detail).slice(0, DETAIL_POINTS).join('')
}

function refused(reason: Extract<ScriptRunResult, { kind: 'refused' }>['reason'], detail?: string): ScriptRunResult {
    return detail === undefined ? { kind: 'refused', reason } : { kind: 'refused', reason, detail: clipDetail(detail) }
}

function resultOf(reply: WorkerReply): ScriptRunResult {
    if (reply.type === 'done') {
        const part = capResult([{ type: 'text', text: reply.text }])[0]
        const text = part.type === 'text' ? part.text : reply.text
        return { kind: 'ok', text, cut: reply.cut || text !== reply.text }
    }
    return refused(reply.kind === 'memory' ? 'memory-cap' : reply.kind, reply.detail)
}

interface Job {
    req: ScriptRunRequest
    resolve(result: ScriptRunResult): void
    /** Set while the job's Worker runs; ends it as `stopped`. */
    stop: (() => void) | null
}

export function createScriptHost({ portFactory = createScriptWorkerPort }: { portFactory?: () => ScriptWorkerPort | null } = {}): ScriptHost {
    const waiting: Job[] = []
    let busy = false

    function pump(): void {
        if (busy) {
            return
        }
        const job = waiting.shift()
        if (job === undefined) {
            return
        }
        busy = true
        start(job)
    }

    function start(job: Job): void {
        let ended = false
        let timer: ReturnType<typeof setTimeout> | undefined
        let port: ScriptWorkerPort | null = null
        const finish = (result: ScriptRunResult): void => {
            if (ended) {
                return
            }
            ended = true
            clearTimeout(timer)
            job.stop = null
            port?.terminate()
            job.resolve(result)
            busy = false
            pump()
        }
        job.stop = () => finish(refused('stopped'))
        try {
            port = portFactory()
        } catch {
            finish(refused('unavailable'))
            return
        }
        if (port === null) {
            finish(refused('unavailable'))
            return
        }
        timer = setTimeout(() => finish(refused('time-cap')), job.req.caps.timeMs)
        try {
            port.listen(
                (reply) => finish(isWorkerReply(reply) ? resultOf(reply) : refused('unavailable')),
                () => finish(refused('unavailable')),
            )
            const { source, args, schema, caps } = job.req
            port.post({
                type: 'run',
                source,
                args,
                schema,
                caps: { heapBytes: caps.heapBytes, linearBytes: caps.linearBytes, resultBytes: caps.resultBytes },
            })
        } catch {
            finish(refused('unavailable'))
        }
    }

    return {
        run(req, signal) {
            return new Promise<ScriptRunResult>((resolve) => {
                if (signal?.aborted) {
                    resolve(refused('stopped'))
                    return
                }
                const onAbort = (): void => {
                    const index = waiting.indexOf(job)
                    if (index >= 0) {
                        waiting.splice(index, 1)
                        resolve(refused('stopped'))
                    } else {
                        job.stop?.()
                    }
                }
                // The listener is removed when the call ends, so a long-lived signal does not keep the job reachable.
                const job: Job = {
                    req,
                    resolve: (result) => {
                        signal?.removeEventListener('abort', onAbort)
                        resolve(result)
                    },
                    stop: null,
                }
                signal?.addEventListener('abort', onAbort, { once: true })
                waiting.push(job)
                pump()
            })
        },
    }
}
