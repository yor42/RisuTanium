import { deriveKey, unlock, type NotOpened, type SlotOptions } from './syncKeys'
import type { SyncNative, SyncSessionNative } from './syncNative'

/**
 * The page's key session of a push (#410 S3b, D4.2). `withSyncSession` unlocks the folder key, derives K_id and K_enc,
 * wipes the folder key, hands Rust the two keys with the folder id (Rust never sees the password), wipes K_enc right after
 * the open, and runs the work with K_id. K_id is wiped and `session_close` called in a `finally`, so a throw anywhere leaves
 * neither a key on the page nor the run held (best effort, MC-698).
 *
 * The session calls reach Rust one at a time: a call starts only after the previous one settled, so Rust's `busy` answer
 * for a concurrent call is never provoked by this page.
 */

export interface SyncSession {
    readonly token: number
    readonly folderId: string
    /** True when this run bound a folder that had no recorded pairing. */
    readonly newlyBound: boolean
    /** K_id for object ids; valid until the work returns, then zero. */
    readonly kId: Uint8Array
    /** The session commands, bound to nothing but serialized; pass `token` to each. */
    readonly native: SyncSessionNative
    /** The close then drops the dirty base record: for a stop only the page decided, which writes nothing. */
    discardOnClose(): void
}

export type SessionOutcome<T> =
    | { readonly kind: 'ok', readonly value: T }
    | { readonly kind: 'unlock', readonly result: NotOpened }

type AnyFunction = (...args: never[]) => Promise<unknown>

/** Every command of `SyncSessionNative`; the type makes a command added there without an entry here a compile error. */
const COMMANDS: Record<keyof SyncSessionNative, true> = {
    sessionOpen: true, sessionClose: true, view: true, readObjects: true, need: true, baseRead: true, recover: true,
    sweep: true, cleanList: true, cleanApply: true, checkBegin: true, checkStep: true,
    pushBegin: true, choiceDrop: true, heldSide: true, putObjects: true, objOpen: true, objWrite: true, objClose: true, hashAssets: true, putAssets: true,
    pushPrepare: true, pushPublishRoot: true, pushVerify: true, pushAdvance: true, repairBegin: true, repairEnd: true,
    locate: true, leafHead: true, stageObjects: true, stageRead: true, stageLen: true, pullBegin: true, pullAddReplacing: true,
    pullDrop: true, pullFree: true, pullProbeKeys: true, pullCommitting: true, pullUncommit: true, pullLanded: true,
    pullSideStarted: true, pullItemFailed: true, pullAdvance: true, pullFlush: true,
}

/** The same commands, each started only after the previous call settled (success or failure). */
export function serialNative(native: SyncSessionNative): SyncSessionNative {
    let tail: Promise<unknown> = Promise.resolve()
    const wrapped: Record<string, AnyFunction> = {}
    for (const name of Object.keys(COMMANDS) as (keyof SyncSessionNative)[]) {
        const call = native[name] as (...args: unknown[]) => Promise<unknown>
        wrapped[name] = ((...args: unknown[]) => {
            const result = tail.then(() => call.apply(native, args), () => call.apply(native, args))
            tail = result.catch(() => undefined)
            return result
        }) as AnyFunction
    }
    return wrapped as unknown as SyncSessionNative
}

export async function withSyncSession<T>(
    slots: SyncNative,
    session: SyncSessionNative,
    password: Uint8Array,
    work: (open: SyncSession) => Promise<T>,
    options: SlotOptions = {},
): Promise<SessionOutcome<T>> {
    const opened = await unlock(slots, password, options)
    if (opened.kind !== 'ok') {
        return { kind: 'unlock', result: opened }
    }
    const { fk, folderId } = opened
    let kId: Uint8Array | null = null
    let kEnc: Uint8Array | null = null
    let token: number | null = null
    const native = serialNative(session)
    let discard = false
    try {
        try {
            kId = deriveKey(fk, folderId, 'id')
            kEnc = deriveKey(fk, folderId, 'enc')
        } finally {
            fk.fill(0)
        }
        let newlyBound: boolean
        try {
            const reply = await native.sessionOpen(kId, kEnc, folderId)
            token = reply.token
            newlyBound = reply.newlyBound
        } finally {
            kEnc.fill(0)
        }
        const value = await work({ token, folderId, newlyBound, kId, native, discardOnClose: () => { discard = true } })
        return { kind: 'ok', value }
    } finally {
        fk.fill(0)
        kId?.fill(0)
        kEnc?.fill(0)
        if (token !== null) {
            try {
                await (discard ? native.sessionClose(token, true) : native.sessionClose(token))
            } catch {
                // Best effort: a reload or a closed session already released the run.
            }
        }
    }
}
