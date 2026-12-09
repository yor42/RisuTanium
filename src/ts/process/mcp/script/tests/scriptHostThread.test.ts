// @vitest-environment node
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { describe, expect, test } from 'vitest'
import { createScriptHost, SCRIPT_CAPS, type ScriptRunRequest, type ScriptWorkerPort } from '../scriptHost'
import { CHURN, HANG_SHAPES, MIB } from './luaFixtures'

const WORKER_FILE = fileURLToPath(new URL('./nodeScriptWorker.mjs', import.meta.url))
const SANDBOX_URL = pathToFileURL(fileURLToPath(new URL('../scriptSandbox.ts', import.meta.url))).href
const GLUE = fileURLToPath(import.meta.resolve('wasmoon/dist/glue.wasm'))
const SLOW = 60_000

interface ThreadRecord {
    terminated: number
    exited: Promise<number>
}

function threadHost() {
    const threads: ThreadRecord[] = []
    const host = createScriptHost({
        portFactory: (): ScriptWorkerPort => {
            const worker = new Worker(WORKER_FILE, { workerData: { glue: GLUE, sandboxUrl: SANDBOX_URL } })
            const record: ThreadRecord = {
                terminated: 0,
                exited: new Promise((resolve) => worker.once('exit', resolve)),
            }
            threads.push(record)
            return {
                post: (message) => worker.postMessage(message),
                listen(onReply, onFailure) {
                    worker.on('message', onReply)
                    worker.on('error', onFailure)
                    worker.on('messageerror', onFailure)
                },
                terminate() {
                    record.terminated++
                    void worker.terminate()
                },
            }
        },
    })
    return { host, threads }
}

function req(source: string, over: Partial<ScriptRunRequest['caps']> = {}): ScriptRunRequest {
    return { source, args: {}, schema: { type: 'object', properties: {} }, caps: { ...SCRIPT_CAPS, ...over } }
}

describe('T1 the real host over a real thread', () => {
    test('a script runs and its result crosses the thread', async () => {
        const { host, threads } = threadHost()
        await expect(host.run(req('return 2+2'))).resolves.toEqual({ kind: 'ok', text: '4', cut: false })
        expect(threads[0].terminated).toBe(1)
        await threads[0].exited
    }, SLOW)

    test.each(Object.entries(HANG_SHAPES))('the hang shape %s ends at the time cap and the thread exits', async (_shape, source) => {
        const { host, threads } = threadHost()
        await expect(host.run(req(source, { timeMs: 1500 }))).resolves.toEqual({ kind: 'refused', reason: 'time-cap' })
        expect(threads[0].terminated).toBe(1)
        await expect(threads[0].exited).resolves.toBeTypeOf('number')
    }, SLOW)

    test('an uncaught 40 MiB request ends as a memory cap', async () => {
        const { host, threads } = threadHost()
        const result = await host.run(req(`return #string.rep('x', ${40 * MIB})`))
        expect(result).toMatchObject({ kind: 'refused', reason: 'memory-cap' })
        expect(threads[0].terminated).toBe(1)
    }, SLOW)

    test('a 70 000 byte result crosses as at most 64 KiB', async () => {
        const { host } = threadHost()
        const result = await host.run(req(`return string.rep('a', 70000)`))
        expect(result.kind).toBe('ok')
        if (result.kind === 'ok') {
            expect(new TextEncoder().encode(result.text).length).toBeLessThanOrEqual(65536)
            expect(result.cut).toBe(true)
        }
    }, SLOW)

    test('a script that churns 8 MiB blocks finishes inside the bounds', async () => {
        const { host } = threadHost()
        await expect(host.run(req(CHURN))).resolves.toEqual({ kind: 'ok', text: String(8 * MIB), cut: false })
    }, SLOW)
})
