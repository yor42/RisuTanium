/**
 * Test-only helpers that give a write the authority the production paths give it. `asUserCall` does what the
 * Playground does (marks the very arguments object), and `userWriteContext` is the context of a handler or
 * method called directly. Nothing in production imports this file. A test that uses `vi.resetModules()` must
 * import it dynamically, so it shares the module graph of the client it drives.
 */
import { markUserCall, type RisuWriteContext } from '../approvalBinding'

export function asUserCall<T>(args: T): T {
    markUserCall(args)
    return args
}

export function userWriteContext(extra?: Partial<RisuWriteContext>): RisuWriteContext {
    return { touched: new Set<string>(), writeAuthority: { kind: 'user' }, ...extra }
}
