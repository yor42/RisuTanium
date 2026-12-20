/**
 * The target of an Iris run: the one thing every Iris tool reads or proposes on, and the thing a suggestion card is
 * about. A run registers its target on its tool loop, as it registers its proposal sink; a tool resolves the target
 * through `irisTargetOf` and never reads the call context's subject on its own. A leaf: only types are imported, so the
 * static Iris and MCP graph gains nothing.
 */
import type { RunSubject } from '../process/chatOrigin'
import type { ToolLoopState } from '../process/request/toolLoop'
import type { character } from '../storage/database.svelte'
import type { IrisAnyProposal } from './irisProposal'

/** A character, addressed through the run's subject. The subject is resolved at each use, never when the target is built. */
export type IrisTarget = { readonly kind: 'character', readonly subject: RunSubject }

export function irisTargetFromSubject(subject: RunSubject): IrisTarget {
    return Object.freeze({ kind: 'character', subject })
}

const targets = new WeakMap<ToolLoopState, IrisTarget | null>()

/** Registers the target of the run on `loop`; `null` says the run has no target, so every Iris tool of it refuses. */
export function registerIrisTarget(loop: ToolLoopState, target: IrisTarget | null): void {
    targets.set(loop, target)
}

/**
 * The target of a tool call. A registration on the call's loop is authoritative, `null` included; only a loop with no
 * registration falls back to the call's own subject, which is how a direct caller names its character.
 */
export function irisTargetOf(ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): IrisTarget | null {
    const loop = ctx?.toolLoop
    if (loop !== undefined && targets.has(loop)) {
        return targets.get(loop) ?? null
    }
    const subject = ctx?.subject
    return subject ? irisTargetFromSubject(subject) : null
}

/** The live character the target names, or null when it is gone, is a group, or cannot be resolved now. */
export function resolveIrisTargetCharacter(target: IrisTarget): character | null {
    const owner = target.subject.resolve()?.owner
    if (!owner || owner.type === 'group') {
        return null
    }
    return owner
}

/** Whether a model-given `id` may name this character: empty, absent or null, or its chaId or its name. */
export function irisIdNamesTarget(id: unknown, who: { chaId: string, name: string }): boolean {
    if (id === undefined || id === null || id === '') {
        return true
    }
    return typeof id === 'string' && (id === who.chaId || id === who.name)
}

/** The target a suggestion card is about, as recorded when the card was made. */
export function irisCardTarget(proposal: IrisAnyProposal): { readonly kind: 'character', readonly chaId: string } {
    return { kind: 'character', chaId: proposal.chaId }
}
