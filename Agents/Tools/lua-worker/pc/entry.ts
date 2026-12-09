// The scratch page of the PC acceptance row (P1). It imports the production host, so the Worker, the glue asset and the
// protocol are the ones the app builds. Nothing in src imports this file.
import { createScriptHost, SCRIPT_CAPS, type ScriptRunRequest, type ScriptRunResult } from '../../../../src/ts/process/mcp/script/scriptHost'
import { CORPUS, HANG_SHAPES, STAIR } from '../../../../src/ts/process/mcp/script/tests/luaFixtures'

const host = createScriptHost()

export interface HarnessReport {
    result: ScriptRunResult
    wallMs: number
}

async function run(source: string, caps: Partial<ScriptRunRequest['caps']> = {}, args: ScriptRunRequest['args'] = {}): Promise<HarnessReport> {
    const started = performance.now()
    const result = await host.run({ source, args, schema: { type: 'object', properties: {} }, caps: { ...SCRIPT_CAPS, ...caps } })
    return { result, wallMs: performance.now() - started }
}

;(window as unknown as { __luaHarness: unknown }).__luaHarness = { run, SCRIPT_CAPS, HANG_SHAPES, CORPUS, STAIR }
