import { withBusy } from '../../process/memory/busyActions'
import { pageHoldsLandedPull } from './pullCommit'
import type { NotOpened, SlotOptions } from './syncKeys'
import type { CleanApplyReply, CleanItem, CleanListReply, CleanStop, SyncNative, SyncSessionNative } from './syncNative'
import { stopOf, type PushStop } from './syncPush'
import { withSyncSession } from './syncSession'

/**
 * The clean-up of the sync folder (#410 S6): the list of files the user may confirm, and the apply of those chosen. Rust
 * decides what is listed and what is done; this flow only holds the busy entry and the key session around one command.
 *
 * Neither call flushes or reads a view, so both run while a question, an unfinished pull or a recorded choice stands.
 */

export interface SyncCleanInput {
    readonly slots: SyncNative
    readonly session: SyncSessionNative
    readonly password: Uint8Array
    readonly slotOptions?: SlotOptions
}

export type CleanResult<R> =
    | { readonly kind: 'unlock', readonly result: NotOpened }
    | { readonly kind: 'stopped', readonly stop: PushStop }
    | { readonly kind: 'done', readonly reply: R }

/** A `newer` or `set-up-twice` stop writes nothing more, the close included. */
const endsWithoutWrite = (code: string | null | undefined): boolean => code === 'newer' || code === 'set-up-twice'

async function oneCommand<R extends { readonly stop: CleanStop | null }>(
    input: SyncCleanInput, run: (native: SyncSessionNative, token: number) => Promise<R>,
): Promise<CleanResult<R>> {
    // A page that holds a landed pull stops before it waits for the busy entry.
    if (pageHoldsLandedPull()) {
        return { kind: 'stopped', stop: { code: 'restart' } }
    }
    return await withBusy('sync', async () => {
        try {
            const outcome = await withSyncSession(input.slots, input.session, input.password, async (session): Promise<R> => {
                try {
                    const reply = await run(session.native, session.token)
                    if (endsWithoutWrite(reply.stop)) {
                        session.discardOnClose()
                    }
                    return reply
                } catch (error) {
                    if (endsWithoutWrite(stopOf(error)?.code)) {
                        session.discardOnClose()
                    }
                    throw error
                }
            }, input.slotOptions)
            return outcome.kind === 'ok' ? { kind: 'done', reply: outcome.value } : { kind: 'unlock', result: outcome.result }
        } catch (error) {
            const stop = stopOf(error)
            if (stop === null) {
                throw error
            }
            return { kind: 'stopped', stop }
        }
    })
}

/** What the clean-up offers now. */
export async function syncCleanList(input: SyncCleanInput): Promise<CleanResult<CleanListReply>> {
    return await oneCommand(input, (native, token) => native.cleanList(token))
}

/** Acts on `items`, the listed items the user chose, unchanged. */
export async function syncCleanApply(input: SyncCleanInput, items: readonly CleanItem[]): Promise<CleanResult<CleanApplyReply>> {
    return await oneCommand(input, (native, token) => native.cleanApply(token, items))
}
