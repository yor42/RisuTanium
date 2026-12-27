import type { ByteStore, StoreCondition } from 'src/ts/storage/store/contract'
import { StoreVersionConflictError } from 'src/ts/storage/store/errors'
import type { RunSubject } from '../chatOrigin'
import { rootOf, type ToolLoopState } from '../request/toolLoop'
import { capabilityFlags, type CapabilityClass } from './toolCapability'

/**
 * The user's choice between asking about tool calls and approving them automatically (MC-17070), per chat and per assistant. A chat with
 * no choice of its own follows its assistant; without either, tool calls ask. The choice lives in a device-local file: it is
 * never in the database, a card, a `.bin`, a `.rtb` or a synced folder, so nothing imported can bring one along, and a
 * restore or import empties it. Only the choice controls call the setter; no tool, plugin API or setting reaches it.
 * A leaf module for the gate, the grants store and the controls: the byte store is loaded on demand.
 */
export type AutoApproveMode = 'ask' | 'files' | 'everything'

/** What a choice is saved for: a chat (its key) or an assistant (its id). */
export type AutoApproveScope = { readonly kind: 'chat' | 'assistant', readonly id: string }

/** The device-local key of the choices. Never in the database, a `.bin` or a `.rtb`. */
export const AUTO_APPROVE_KEY = 'consent/auto-approve.json'

const WRITE_ATTEMPTS = 3
const MODES: readonly AutoApproveMode[] = ['ask', 'files', 'everything']

/** The stored choices by slot (`chat:<key>`, `assistant:<id>`). `newer` is a file of a later version: it reads as Ask and is never overwritten. */
type Stored = { choices: Map<string, AutoApproveMode>, newer: boolean }

/** Bumped whenever this page changes a choice, so a control reads it again. */
let changes = $state(0)
/** Choices made here whose write has not succeeded: they win over the file. Null is "no own choice". */
const held = new Map<string, AutoApproveMode | null>()
/** Set while a restore or an import holds the clear: every read is Ask and no choice is taken. */
let sealed = false
let chain: Promise<void> = Promise.resolve()

const slotOf = (scope: AutoApproveScope): string => `${scope.kind}:${scope.id}`

/** The chat key of an ordinary chat; a Utility or Hybrid conversation uses its `<mode>:<id>` conversation key. */
export function plainChatKey(chaId: string, chatId: string): string {
    return `rp:${chaId}:${chatId}`
}

async function getStore(): Promise<ByteStore> {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

/** Only exact mode strings count; damaged bytes hold no choice. */
function decode(bytes: Uint8Array | null): Stored {
    const empty: Stored = { choices: new Map(), newer: false }
    if (bytes === null) {
        return empty
    }
    try {
        const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
        if (typeof data !== 'object' || data === null) {
            return empty
        }
        const { v, choices } = data as { v?: unknown, choices?: unknown }
        if (v !== 1) {
            return { choices: empty.choices, newer: typeof v === 'number' && v > 1 }
        }
        if (typeof choices !== 'object' || choices === null) {
            return empty
        }
        for (const [slot, mode] of Object.entries(choices)) {
            const known = MODES.find((candidate) => candidate === mode)
            if (known !== undefined) {
                empty.choices.set(slot, known)
            }
        }
        return empty
    } catch {
        return empty
    }
}

function encode(choices: ReadonlyMap<string, AutoApproveMode>): Uint8Array {
    return new TextEncoder().encode(JSON.stringify({ v: 1, choices: Object.fromEntries(choices) }))
}

/** Tracks the choices of this page in a component; read it before calling a reader below. */
export function autoApproveChanges(): number {
    return changes
}

/**
 * The own choices of a chat and an assistant, read fresh from the store; null where none is made. A read that fails, a damaged file
 * and a sealed page have no choice, so the calls ask. Never throws.
 */
export async function readAutoApprove(chat: string | null, assistant: string | null): Promise<{ chat: AutoApproveMode | null, assistant: AutoApproveMode | null }> {
    if (sealed || (chat === null && assistant === null)) {
        return { chat: null, assistant: null }
    }
    let choices: ReadonlyMap<string, AutoApproveMode> = new Map()
    try {
        choices = decode((await (await getStore()).read(AUTO_APPROVE_KEY)).bytes).choices
    } catch (error) {
        console.error('Auto-approve: The choices could not be read:', error)
    }
    if (sealed) {
        return { chat: null, assistant: null }
    }
    const own = (kind: AutoApproveScope['kind'], id: string | null): AutoApproveMode | null => {
        if (id === null) {
            return null
        }
        const slot = slotOf({ kind, id })
        return held.has(slot) ? held.get(slot) ?? null : choices.get(slot) ?? null
    }
    return { chat: own('chat', chat), assistant: own('assistant', assistant) }
}

/** The choice in effect: the chat's own, else its assistant's, else Ask. */
export async function effectiveAutoApprove(chat: string | null, assistant: string | null): Promise<AutoApproveMode> {
    const own = await readAutoApprove(chat, assistant)
    return own.chat ?? own.assistant ?? 'ask'
}

/** The choice that holds for a run now. A run that names neither a conversation nor a chat asks. */
export async function runAutoApprove(toolLoop: ToolLoopState | undefined, subject: RunSubject | undefined): Promise<AutoApproveMode> {
    const conversation = toolLoop === undefined ? undefined : rootOf(toolLoop).conversation
    if (conversation !== undefined) {
        return await effectiveAutoApprove(conversation.key, conversation.assistantId ?? null)
    }
    const origin = subject?.origin
    return origin ? await effectiveAutoApprove(plainChatKey(origin.chaId, origin.chatId), null) : 'ask'
}

/** Whether `mode` answers for a call of class `cap`: file changes, or every class that asks. */
export function autoApproves(mode: AutoApproveMode, cap: CapabilityClass): boolean {
    const flags = capabilityFlags(cap)
    return flags.prompt && (mode === 'everything' || (mode === 'files' && flags.fileChange))
}

/**
 * Saves the user's choice; null removes it, so a chat follows its assistant again. It holds in this page from this moment, before
 * the write, so a switch back to Ask counts from the next call whatever the write does. `held` is a choice that could not be saved: it
 * holds until the app closes. A sealed page takes no choice (`refused`).
 */
export async function setAutoApprove(scope: AutoApproveScope, mode: AutoApproveMode | null): Promise<'saved' | 'held' | 'refused'> {
    if (sealed) {
        return 'refused'
    }
    const slot = slotOf(scope)
    held.set(slot, mode)
    changes++
    const step = chain.then(async (): Promise<'saved' | 'held' | 'refused'> => {
        try {
            const store = await getStore()
            for (let attempt = 1; ; attempt++) {
                const read = await store.read(AUTO_APPROVE_KEY)
                const { choices, newer } = decode(read.bytes)
                if (sealed) {
                    return 'refused'
                }
                if (newer) {
                    return 'held'
                }
                // The newest choice made here, so queued writes never put an older one back.
                const latest = held.has(slot) ? held.get(slot) ?? null : mode
                if (latest === null) {
                    choices.delete(slot)
                } else {
                    choices.set(slot, latest)
                }
                const condition: StoreCondition = store.capabilities.conditionalWrites && read.version !== null ? { ifVersion: read.version } : 'unconditional'
                try {
                    await store.write(AUTO_APPROVE_KEY, encode(choices), condition)
                } catch (error) {
                    if (error instanceof StoreVersionConflictError && condition !== 'unconditional' && attempt < WRITE_ATTEMPTS) {
                        continue
                    }
                    throw error
                }
                if (held.has(slot) && (held.get(slot) ?? null) === latest) {
                    held.delete(slot)
                }
                return 'saved'
            }
        } catch (error) {
            console.error('Auto-approve: The choice could not be saved:', error)
            return 'held'
        }
    })
    chain = step.then(() => undefined)
    return await step
}

/** From now on every call of this page asks, until `releaseAutoApprove`. Synchronous; a restore or import calls it first. */
export function sealAutoApprove(): void {
    sealed = true
    changes++
}

export function releaseAutoApprove(): void {
    sealed = false
    changes++
}

/**
 * Empties the choices in `store` for a restore or an import, after any write in flight, and tells whether one was on. A file
 * that cannot be read counts as on. Throws when the write fails, so the caller can stop with nothing replaced.
 */
export function clearAutoApproveForRestore(store: ByteStore): Promise<boolean> {
    const step = chain.then(async () => {
        let wasOn: boolean
        try {
            const { choices, newer } = decode((await store.read(AUTO_APPROVE_KEY)).bytes)
            wasOn = newer || [...choices.values()].some((mode) => mode !== 'ask')
        } catch {
            wasOn = true
        }
        await store.write(AUTO_APPROVE_KEY, encode(new Map()), 'unconditional')
        // Only now: when the write fails and the restore stops, an unsaved Ask still holds over the old file.
        held.clear()
        return wasOn
    })
    chain = step.then(() => undefined, () => undefined)
    return step
}

/** Forgets the held choices, the chain and the seal between tests. */
export function resetAutoApproveForTests(): void {
    held.clear()
    sealed = false
    chain = Promise.resolve()
}
