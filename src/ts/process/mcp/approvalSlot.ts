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
 * The canonical text of a call's arguments for hashing; null when it cannot be rendered (a cycle, a throwing getter, a
 * bigint), which the gate treats as "no slot".
 */
function canonicalArgs(args: unknown): string | null {
    try {
        return JSON.stringify(args, (_key, value) => {
            if(value && typeof value === 'object' && !Array.isArray(value)) {
                const sorted: Record<string, unknown> = {}
                for(const key of Object.keys(value).sort()) {
                    sorted[key] = (value as Record<string, unknown>)[key]
                }
                return sorted
            }
            return value
        }) ?? null
    } catch {
        return null
    }
}

/** SHA-256 hex of the arguments, or null when they cannot be rendered. Never throws. */
export async function slotArgsHash(args: unknown): Promise<string | null> {
    try {
        const text = canonicalArgs(args)
        if(text === null) {
            return null
        }
        const { sha256Hex } = await import('src/ts/assetHash')
        return await sha256Hex(new TextEncoder().encode(text))
    } catch {
        return null
    }
}

/** The redacted descriptor of a call; null when its arguments cannot be hashed. */
export async function buildSlotDescriptor(input: {
    cap: CapabilityClass
    tool: string
    ws: string | null
    args: unknown
    mode: 'utility' | 'hybrid' | 'rp'
}): Promise<SlotDescriptor | null> {
    const argsHash = await slotArgsHash(input.args)
    if(argsHash === null) {
        return null
    }
    const record = input.args && typeof input.args === 'object' ? input.args as Record<string, unknown> : {}
    // Keyed by tool: a model-added field of another name must not set the size a judge sees.
    const field = input.tool === 'write_file' ? 'text' : input.tool === 'edit_file' ? 'new_text' : null
    const value = field === null ? undefined : record[field]
    const text = typeof value === 'string' ? value : null
    return Object.freeze({
        cap: input.cap,
        tool: input.tool,
        ws: input.ws,
        path: workspacePathTarget(input.tool, input.args),
        bytes: text === null ? null : new TextEncoder().encode(text).length,
        mode: input.mode,
        argsHash,
    })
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
