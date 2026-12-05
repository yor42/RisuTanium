import { capabilityFlags, type CapabilityClass } from './toolCapability'
import { workspacePathTarget } from './toolPathArgs'

/**
 * The approval slot: the one seam where a later auto-approve judge may plug into the tool gate (#1265 PLAN G). In this
 * build the slot is INERT. Nothing a user, a record, a hook, a plugin or a model can do installs a judge or arms it;
 * `activeApprovalSlot` returns a slot that abstains, and `createApprovalSlot` is reached only by tests. The gate, not the
 * slot, decides what a verdict may do (see `consultApprovalSlot` and `decideToolCall`): a slot cannot widen beyond the
 * classes the capability table marks `autoApprove`, cannot override a refusal, and creates no grant or allowance.
 */

/** What a slot may answer. `approve` is honoured per call, only for an eligible class; `deny` is always allowed. */
export type SlotVerdict = 'abstain' | 'approve' | 'deny'

/**
 * The redacted view of one call a judge sees: never the argument values, never a tool result. `argsHash` binds a verdict to
 * the exact arguments object the gate decided on.
 */
export type SlotDescriptor = {
    readonly cap: CapabilityClass
    readonly tool: string
    readonly ws: string | null
    /** The normalized workspace path(s) the call names (`a -> b` for a move), or null. */
    readonly path: string | null
    /** UTF-8 byte size of the text a write carries, or null when it carries none. */
    readonly bytes: number | null
    readonly mode: 'utility' | 'hybrid' | 'rp'
    /** SHA-256 hex of the canonical JSON of the arguments. */
    readonly argsHash: string
}

export type ApprovalSlot = {
    /** Never trusted: a throw, a rejection, a late answer or any value other than 'approve'/'deny' is an abstain. */
    consult(descriptor: SlotDescriptor, signal: AbortSignal): Promise<SlotVerdict> | SlotVerdict
}

/** One judge of a slot built by the test factory. */
export type SlotAdvisor = (descriptor: SlotDescriptor, signal: AbortSignal) => Promise<unknown> | unknown

/** How long the gate waits for a slot before treating it as an abstain. */
export const SLOT_TIMEOUT_MS = 3000

/** The default slot: it never approves and never denies. */
export const NO_APPROVAL_SLOT: ApprovalSlot = Object.freeze({ consult: () => 'abstain' as const })

/**
 * The slot the gate consults. A constant in this build: there is no setter, no setting and no registration path, so no
 * judge can be installed until a later ticket adds one with its own review.
 */
export function activeApprovalSlot(): ApprovalSlot {
    return NO_APPROVAL_SLOT
}

/** Whether a class may be auto-approved at all. Reads only the capability table. */
export function slotEligible(cap: CapabilityClass): boolean {
    return capabilityFlags(cap).autoApprove
}

/**
 * Builds a slot from advisors. Test factory: nothing in the app calls it. An unarmed slot never calls an advisor and
 * abstains. An armed slot abstains for an ineligible class, abstains when any advisor throws, times out or answers
 * anything but 'approve'/'deny'/'abstain', denies when any advisor denies, and approves only when every advisor
 * approves and there is at least one.
 */
export function createApprovalSlot(options: { armed: boolean, advisors: readonly SlotAdvisor[] }): ApprovalSlot {
    const { armed, advisors } = options
    return {
        async consult(descriptor, signal) {
            if(!armed || advisors.length === 0 || !slotEligible(descriptor.cap)) {
                return 'abstain'
            }
            const answers: SlotVerdict[] = []
            for(const advisor of advisors) {
                let answer: unknown
                try {
                    answer = await advisor(descriptor, signal)
                } catch {
                    return 'abstain'
                }
                if(answer !== 'approve' && answer !== 'deny' && answer !== 'abstain') {
                    return 'abstain'
                }
                answers.push(answer)
            }
            if(answers.includes('deny')) {
                return 'deny'
            }
            return answers.every((answer) => answer === 'approve') ? 'approve' : 'abstain'
        },
    }
}

/**
 * The canonical text of a call's arguments, the one snapshot a slot verdict is bound to; null unless the arguments are
 * plain data (strings, finite numbers, booleans, null, arrays and plain objects with enumerable own data properties
 * only). An object with a getter, a non-enumerable key, a `toJSON` or another prototype can read differently each time, so
 * equal text would not mean equal arguments; such a call gets no slot. Synchronous: it reads the arguments once.
 */
export function snapshotArgs(args: unknown): string | null {
    try {
        return plainText(args, 0)
    } catch {
        return null
    }
}

function plainText(value: unknown, depth: number): string | null {
    if(depth > 32) {
        return null
    }
    if(value === null || typeof value === 'boolean' || typeof value === 'string') {
        return JSON.stringify(value)
    }
    if(typeof value === 'number') {
        return Number.isFinite(value) ? JSON.stringify(value) : null
    }
    if(typeof value !== 'object') {
        return null
    }
    if(Array.isArray(value)) {
        const items: string[] = []
        for(let index = 0; index < value.length; index++) {
            const descriptor = Object.getOwnPropertyDescriptor(value, index)
            if(!descriptor || !('value' in descriptor)) {
                return null
            }
            const item = plainText(descriptor.value, depth + 1)
            if(item === null) {
                return null
            }
            items.push(item)
        }
        return Object.getOwnPropertyNames(value).length === value.length + 1 && Object.getOwnPropertySymbols(value).length === 0 ? `[${items.join(',')}]` : null
    }
    const proto = Object.getPrototypeOf(value)
    if(proto !== Object.prototype && proto !== null) {
        return null
    }
    if(Object.getOwnPropertySymbols(value).length > 0) {
        return null
    }
    const entries: string[] = []
    for(const key of Object.getOwnPropertyNames(value).sort()) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key)
        if(!descriptor || !('value' in descriptor) || descriptor.enumerable !== true) {
            return null
        }
        const item = plainText(descriptor.value, depth + 1)
        if(item === null) {
            return null
        }
        entries.push(`${JSON.stringify(key)}:${item}`)
    }
    return `{${entries.join(',')}}`
}

/** SHA-256 hex of a snapshot. Never throws; null when hashing fails. */
export async function hashSnapshot(snapshot: string): Promise<string | null> {
    try {
        const { sha256Hex } = await import('src/ts/assetHash')
        return await sha256Hex(new TextEncoder().encode(snapshot))
    } catch {
        return null
    }
}

/** SHA-256 hex of the arguments, or null when they are not plain data. Never throws. */
export async function slotArgsHash(args: unknown): Promise<string | null> {
    const snapshot = snapshotArgs(args)
    return snapshot === null ? null : hashSnapshot(snapshot)
}

/**
 * The redacted descriptor of a call, built only from its snapshot (no live reads, nothing awaited before the fields are
 * read), so the judge's view and its hash are one value. Null when the snapshot cannot be read or hashed.
 */
export async function buildSlotDescriptor(input: {
    cap: CapabilityClass
    tool: string
    ws: string | null
    snapshot: string
    mode: 'utility' | 'hybrid' | 'rp'
}): Promise<SlotDescriptor | null> {
    let parsed: unknown
    try {
        parsed = JSON.parse(input.snapshot)
    } catch {
        return null
    }
    const record = parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}
    // Keyed by tool: a model-added field of another name must not set the size a judge sees.
    const field = input.tool === 'write_file' ? 'text' : input.tool === 'edit_file' ? 'new_text' : null
    const value = field === null ? undefined : record[field]
    const text = typeof value === 'string' ? value : null
    const path = workspacePathTarget(input.tool, parsed)
    const bytes = text === null ? null : new TextEncoder().encode(text).length
    const argsHash = await hashSnapshot(input.snapshot)
    if(argsHash === null) {
        return null
    }
    return Object.freeze({ cap: input.cap, tool: input.tool, ws: input.ws, path, bytes, mode: input.mode, argsHash })
}

/**
 * Asks a slot and returns its verdict, never throwing and never waiting past the timeout or the run's stop: a slot that
 * throws, rejects, answers late, answers anything but 'approve'/'deny', or whose run was stopped, abstains.
 */
export async function consultApprovalSlot(slot: ApprovalSlot, descriptor: SlotDescriptor, options: { signal?: AbortSignal | null, timeoutMs?: number } = {}): Promise<SlotVerdict> {
    const controller = new AbortController()
    const outer = options.signal ?? null
    const onStop = () => controller.abort()
    if(outer?.aborted) {
        return 'abstain'
    }
    outer?.addEventListener('abort', onStop, { once: true })
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
        const limit = new Promise<SlotVerdict>((resolve) => {
            timer = setTimeout(() => { controller.abort(); resolve('abstain') }, options.timeoutMs ?? SLOT_TIMEOUT_MS)
            controller.signal.addEventListener('abort', () => resolve('abstain'), { once: true })
        })
        const answer = (async (): Promise<SlotVerdict> => {
            try {
                const verdict: unknown = await slot.consult(descriptor, controller.signal)
                return verdict === 'approve' || verdict === 'deny' ? verdict : 'abstain'
            } catch {
                return 'abstain'
            }
        })()
        const verdict = await Promise.race([answer, limit])
        return controller.signal.aborted ? 'abstain' : verdict
    } finally {
        if(timer !== undefined) {
            clearTimeout(timer)
        }
        outer?.removeEventListener('abort', onStop)
    }
}
