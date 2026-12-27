/**
 * Fixtures of the app-data client tests: a database holding characters made by the pure-layer factories, a real run
 * subject over it, and a tool loop registered the way a run registers one. A test file mocks `src/ts/stores.svelte` and
 * the key vault (the mocks cannot live here) and calls these.
 */
import type { Database, character } from 'src/ts/storage/database.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { createRunSubject, originOf, type RunSubject } from 'src/ts/process/chatOrigin'
import { newToolLoop, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { suppressInterceptorsFor } from 'src/ts/process/request/interceptorSuppression'
import { irisTargetFromSubject, type IrisTarget } from 'src/ts/iris/irisTarget'
import { registerAppDataRun, type AppDataAsker } from '../appDataRun'
import { makeDb } from './fixtures'

export type CallContext = { subject?: RunSubject, toolLoop?: ToolLoopState }

/** Puts `slots` into the database the client reads, with the configured credentials of `makeDb` and any `extra` fields. */
export function install(slots: readonly unknown[], extra: object = {}): void {
    DBState.db = { ...makeDb(), characters: [...slots], modules: [], enabledModules: [], ...extra } as unknown as Database
}

/** The real run subject of `owner` on chat `chatIndex` (default: the chat it shows). */
export function subjectOf(owner: character, chatIndex?: number): RunSubject {
    return createRunSubject(originOf(owner, owner.chats[chatIndex ?? owner.chatPage])!)
}

export interface Started extends CallContext {
    subject: RunSubject
    toolLoop: ToolLoopState
    signal: AbortSignal
}

/** A registered app-data run whose initial target is `owner`'s subject, with the interceptor suppression a real run has. */
export function startRun(owner: character, options: { asker?: AppDataAsker, autoApproved?: () => Promise<boolean>, chatIndex?: number, target?: IrisTarget, allowed?: () => boolean, controller?: AbortController, grantKey?: { conversationId: string, assistantId: string, readsEpoch: string } } = {}): Started {
    const controller = options.controller ?? new AbortController()
    suppressInterceptorsFor(controller.signal)
    const toolLoop = newToolLoop(controller.signal)
    const subject = subjectOf(owner, options.chatIndex)
    registerAppDataRun(toolLoop, { target: options.target ?? irisTargetFromSubject(subject), asker: options.asker, autoApproved: options.autoApproved, allowed: options.allowed, ...(options.grantKey === undefined ? {} : { grantKey: options.grantKey }) })
    return { subject, toolLoop, signal: controller.signal }
}

export const textOf = (result: ReadonlyArray<{ type: string, text?: string }>): string => result.map((part) => part.text ?? '').join('\n')

/** The `result` of an envelope result; fails the test when the answer is not an envelope. */
export function resultOf(result: ReadonlyArray<{ type: string, text?: string }>): Record<string, unknown> {
    const parsed: unknown = JSON.parse(textOf(result))
    if (typeof parsed !== 'object' || parsed === null || !('result' in parsed)) {
        throw new Error(`not an envelope: ${textOf(result).slice(0, 80)}`)
    }
    return (parsed as { result: Record<string, unknown> }).result
}

/** Every key of every object in `value`, at any depth. */
export function keysOf(value: unknown, into: Set<string> = new Set()): Set<string> {
    if (Array.isArray(value)) {
        for (const item of value) {
            keysOf(item, into)
        }
    } else if (typeof value === 'object' && value !== null) {
        for (const [key, inner] of Object.entries(value)) {
            into.add(key)
            keysOf(inner, into)
        }
    }
    return into
}
