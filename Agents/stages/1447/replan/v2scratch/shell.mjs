// Node worker_threads shell: maps extensionless relative specifiers to .ts, then runs the TS core.
import { parentPort, workerData } from 'node:worker_threads'
import { registerHooks } from 'node:module'
import { createRequire } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\.[cm]?[jt]s$/.test(specifier)) {
      try { return nextResolve(specifier + '.ts', context) } catch { /* fall through */ }
    }
    return nextResolve(specifier, context)
  },
})
const { runOnce } = await import('./core.ts')
const req = createRequire(import.meta.url)
await runOnce({ post: (m) => parentPort.postMessage(m) }, req.resolve('wasmoon/dist/glue.wasm'), workerData.source)
