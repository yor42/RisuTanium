import { DBState } from 'src/ts/stores.svelte'
import { BUILT_IN_TOOL_NAMES, readScripts, sameHashedFields, scriptHash, type Script } from '../utility/workspace/scriptRecords'
import type { ToolLoopState } from '../request/toolLoop'
import { SCRIPT_CAPS, createScriptHost, type ScriptHost, type ScriptRunRequest, type ScriptRunResult } from './script/scriptHost'
import { lookupScriptApproval } from './scriptApprovals'
import { markScriptEnd, markScriptStart } from '../../android/exitMarks'

/**
 * Runs one approved workspace script for a model call. It is reached only from the dispatch of `mcp.ts`, after the gate has
 * asked the user. The approvals file and the stored entry are read again for every call, after the answer and right before
 * the run, so a revoke, an edit, a rename, a removal or a restore that landed since the tool was listed is honoured; a call
 * that has begun runs to its end or its caps.
 */

export type ScriptCallResult =
    | { kind: 'ran', text: string }
    | { kind: 'refused' }
    | { kind: 'bad-args', detail: string }
    | { kind: 'failed', reason: 'time-cap' | 'memory-cap' | 'lua-error' | 'bad-result' | 'unavailable', detail?: string }
    | { kind: 'stopped' }

const ARGS_MAX_BYTES = 64 * 1024
const KEY_CLIP_POINTS = 64

/** The page runs one script Worker at a time: one host, created on first use. */
let host: ScriptHost | null = null

function scriptHostOnce(): ScriptHost {
    host ??= createScriptHost()
    return host
}

/**
 * Calls run one after another from their own turn: the approvals read and the entry re-check of a call happen right before
 * its run, with the host idle, never while an earlier call still holds the Worker. A link never rejects, so a failed call
 * does not block the ones behind it.
 */
let chain: Promise<void> = Promise.resolve()

type Snapshot = {
    workspaceId: string
    script: Script
    args: Record<string, string | number | boolean>
}

type Problem = { kind: 'refused' } | { kind: 'bad-args', detail: string }

function workspaceConfigOf(workspaceId: string): unknown {
    const list: unknown = DBState.db.utilityWorkspaces
    if (!Array.isArray(list)) {
        return undefined
    }
    const found = (list as unknown[]).find((item) => typeof item === 'object' && item !== null && (item as { id?: unknown }).id === workspaceId)
    return (found as { config?: unknown } | undefined)?.config
}

function clipKey(key: string): string {
    return Array.from(key).slice(0, KEY_CLIP_POINTS).join('')
}

/** The arguments as a fresh object of plain values, or the reason they do not fit the script's parameters. Synchronous. */
function copyArgs(args: unknown, script: Script): Record<string, string | number | boolean> | string {
    const given: unknown = args === undefined || args === null ? {} : args
    if (typeof given !== 'object' || Array.isArray(given)) {
        return 'the arguments must be an object'
    }
    const properties = script.input.properties
    const copy: Record<string, string | number | boolean> = {}
    for (const key of Object.keys(given)) {
        if (!Object.hasOwn(properties, key)) {
            return `unknown parameter "${clipKey(key)}"`
        }
        const value: unknown = (given as Record<string, unknown>)[key]
        const type = properties[key].type
        const fits = type === 'string' ? typeof value === 'string'
            : type === 'integer' ? typeof value === 'number' && Number.isSafeInteger(value)
                : type === 'number' ? typeof value === 'number' && Number.isFinite(value)
                    : typeof value === 'boolean'
        if (!fits) {
            return `parameter "${clipKey(key)}" must be ${type === 'integer' ? 'an integer' : type === 'number' ? 'a number' : `a ${type}`}`
        }
        // Set as an own key, so a parameter named `__proto__` stays an ordinary value.
        Object.defineProperty(copy, key, { value, enumerable: true, writable: true, configurable: true })
    }
    for (const key of script.input.required ?? []) {
        if (!Object.hasOwn(copy, key)) {
            return `missing parameter "${clipKey(key)}"`
        }
    }
    if (new TextEncoder().encode(JSON.stringify(copy)).length > ARGS_MAX_BYTES) {
        return 'the arguments are too large'
    }
    return copy
}

/** The one readable entry that holds `name` in the workspace, or null. Synchronous. */
function entryByName(workspaceId: string, name: string): Script | null {
    if (BUILT_IN_TOOL_NAMES.has(name)) {
        return null
    }
    const block = readScripts(workspaceConfigOf(workspaceId))
    if (block.state !== 'ok') {
        return null
    }
    const holders = block.entries.filter((read) => read.script?.name === name)
    return holders.length === 1 && holders[0].state === 'ok' && holders[0].script !== undefined ? holders[0].script : null
}

/** Taken at the start of the call, with no await before it: the entry and the arguments as they are now. */
function snapshotOf(name: string, args: unknown, workspaceId: string): Snapshot | Problem {
    const script = entryByName(workspaceId, name)
    if (script === null) {
        return { kind: 'refused' }
    }
    const copy = copyArgs(args, script)
    if (typeof copy === 'string') {
        return { kind: 'bad-args', detail: copy }
    }
    return { workspaceId, script, args: copy }
}

/** Whether the stored entry with `snapshot`'s id still reads `ok` with the very fields that were hashed. Synchronous. */
function unchanged(snapshot: Snapshot): boolean {
    const block = readScripts(workspaceConfigOf(snapshot.workspaceId))
    if (block.state !== 'ok') {
        return false
    }
    const read = block.entries.find((entry) => entry.script?.id === snapshot.script.id)
    const now = read?.script
    if (read === undefined || read.state !== 'ok' || now === undefined || BUILT_IN_TOOL_NAMES.has(now.name)) {
        return false
    }
    return sameHashedFields(now, snapshot.script)
}

async function runOnTurn(snapshot: Snapshot, signal: AbortSignal | null): Promise<ScriptCallResult> {
    if (signal?.aborted === true) {
        markScriptEnd(0, 'stopped-unstarted')
        return { kind: 'stopped' }
    }
    const { script, workspaceId } = snapshot
    const hash = await scriptHash(script)
    if (!await lookupScriptApproval(workspaceId, script.id, hash)) {
        return { kind: 'refused' }
    }
    // Nothing is awaited between this re-check and the start of the run.
    if (!unchanged(snapshot)) {
        return { kind: 'refused' }
    }
    // The start mark is synchronous, so it sits between the re-check and the run without an await in between.
    const call = markScriptStart()
    const request: ScriptRunRequest = {
        source: script.source,
        args: snapshot.args,
        schema: script.input,
        caps: SCRIPT_CAPS,
    }
    let result: ScriptRunResult
    try {
        result = await scriptHostOnce().run(request, signal ?? undefined)
    } catch (error) {
        markScriptEnd(call, 'unavailable')
        throw error
    }
    if (result.kind === 'ok') {
        markScriptEnd(call, 'ran')
        return { kind: 'ran', text: result.text }
    }
    markScriptEnd(call, result.reason)
    if (result.reason === 'stopped') {
        return { kind: 'stopped' }
    }
    return { kind: 'failed', reason: result.reason, detail: result.reason === 'time-cap' ? String(SCRIPT_CAPS.timeMs / 1000) : result.detail }
}

/** Runs the script `name` of the run's workspace with `args`. Never rejects. */
export async function runScriptCall(name: string, args: unknown, toolLoop: ToolLoopState): Promise<ScriptCallResult> {
    try {
        if (toolLoop.signal?.aborted === true) {
            markScriptEnd(0, 'stopped-unstarted')
            return { kind: 'stopped' }
        }
        if (toolLoop.workspace === undefined) {
            return { kind: 'refused' }
        }
        const snapshot = snapshotOf(name, args, toolLoop.workspace.id)
        if ('kind' in snapshot) {
            return snapshot
        }
        const turn = chain.then(() => runOnTurn(snapshot, toolLoop.signal))
        chain = turn.then(() => undefined, () => undefined)
        return await turn
    } catch (error) {
        console.error('Utility: A workspace script call failed:', error)
        return { kind: 'failed', reason: 'unavailable' }
    }
}
