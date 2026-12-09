/**
 * The pure-script measurement entry of a measurement build. It exists only there: `maintenance.ts` calls
 * `installScriptMeasure` only under `if (MEASURE)`, so a normal build folds the call away and drops this module and the
 * global name with it; `pnpm check:dist` fails a release build that still holds the marker.
 *
 * Use, in the page's console or over CDP `Runtime.evaluate` (`awaitPromise: true, returnByValue: true`):
 *
 * - `await __risuScriptMeasure.run(source, args, schema, caps)` runs one script through the production Worker and host.
 *   `args`, `schema` and `caps` are optional; `caps` is merged over `SCRIPT_CAPS` and may raise or lower `timeMs`. It
 *   returns `{ result, wallMs, t0, t1 }`: `t0` and `t1` are `performance.timeOrigin + performance.now()` at the call and
 *   at the Worker's `terminate()`, comparable with a device clock.
 */
import { createScriptHost, createScriptWorkerPort, SCRIPT_CAPS } from './scriptHost'
import type { ScriptArgSchema, ScriptRunRequest, ScriptRunResult } from './scriptHost'

type Caps = ScriptRunRequest['caps']

export interface ScriptMeasureReport {
    result: ScriptRunResult
    wallMs: number
    t0: number
    t1: number
}

export interface ScriptMeasureHandle {
    run(source: string, args?: ScriptRunRequest['args'], schema?: ScriptArgSchema, caps?: Partial<Caps>): Promise<ScriptMeasureReport>
}

function clockNow(): number {
    return performance.timeOrigin + performance.now()
}

const EMPTY_SCHEMA: ScriptArgSchema = { type: 'object', properties: {} }

/** Installs the measurement handle on `target` and returns it. It only defines the global; nothing is constructed. */
export function installScriptMeasure(target: object = globalThis): ScriptMeasureHandle {
    const handle: ScriptMeasureHandle = {
        async run(source, args = {}, schema = EMPTY_SCHEMA, caps) {
            let t1 = 0
            const host = createScriptHost({
                portFactory: () => {
                    const port = createScriptWorkerPort()
                    return port === null ? null : { ...port, terminate: () => { t1 = clockNow(); port.terminate() } }
                },
            })
            const t0 = clockNow()
            const started = performance.now()
            const result = await host.run({ source, args, schema, caps: { ...SCRIPT_CAPS, ...caps } })
            const wallMs = performance.now() - started
            return { result, wallMs, t0, t1: t1 === 0 ? clockNow() : t1 }
        },
    }
    ;(target as { __risuScriptMeasure?: ScriptMeasureHandle }).__risuScriptMeasure = handle
    return handle
}
