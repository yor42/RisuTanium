/**
 * The Worker shell of a pure script: it runs one request through the sandbox and posts exactly one reply. The page ends
 * the Worker with `terminate()`; this file never calls `close()` and never passes the sandbox's test options.
 *
 * A rejected promise in a module Worker does not reach the page's `onerror`, so any failure here becomes an
 * `unavailable` reply instead of a silent wait for the time cap.
 */
import glueUrl from 'wasmoon/dist/glue.wasm?url'
import { runSandbox, type SandboxRequest, type WorkerReply } from './scriptSandbox'

self.onmessage = async (event: MessageEvent<SandboxRequest>) => {
    let reply: WorkerReply
    try {
        reply = await runSandbox(glueUrl, event.data)
    } catch {
        reply = { type: 'fail', kind: 'unavailable', detail: 'the script engine failed' }
    }
    self.postMessage(reply)
}
