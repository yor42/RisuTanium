// The thread entry of scriptHostThread.test.ts: the Worker shell of script.worker.ts over node:worker_threads, loading
// the real TypeScript sandbox through Node's type stripping. Not a test file.
import * as nodeModule from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'

if (typeof nodeModule.registerHooks !== 'function' || !process.features.typescript) {
    throw new Error('T1 needs Node with module.registerHooks and type stripping (CI uses 24)')
}

// The sources import each other without an extension, as Vite resolves them.
nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
        if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier)) {
            try {
                return nextResolve(`${specifier}.ts`, context)
            } catch {
                // Falls through to the plain specifier.
            }
        }
        return nextResolve(specifier, context)
    },
})

const { runSandbox } = await import(workerData.sandboxUrl)

parentPort.on('message', async (request) => {
    let reply
    try {
        reply = await runSandbox(workerData.glue, request)
    } catch {
        reply = { type: 'fail', kind: 'unavailable', detail: 'the script engine failed' }
    }
    parentPort.postMessage(reply)
})
