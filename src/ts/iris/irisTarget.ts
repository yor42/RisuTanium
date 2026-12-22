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

/**
 * A character addressed through the run's subject, resolved at each use and never when the target is built, or a
 * character addressed by its chaId alone, which has no run subject and so resolves to no live character.
 */
export type IrisTarget =
    | { readonly kind: 'character', readonly subject: RunSubject }
    | { readonly kind: 'character-id', readonly chaId: string }

export function irisTargetFromSubject(subject: RunSubject): IrisTarget {
    return Object.freeze({ kind: 'character', subject })
}

const targets = new WeakMap<ToolLoopState, IrisTarget | null>()

/** Registers the target of the run on `loop`; `null` says the run has no target, so every Iris tool of it refuses. */
export function registerIrisTarget(loop: ToolLoopState, target: IrisTarget | null): void {
    targets.set(loop, target)
}

/**
 * The target of a tool call: the registration on the call's loop, `null` included. A loop with no registration, or a
 * call with no loop, has no target, so a tool never falls back to the call's own subject.
 */
export function irisTargetOf(ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): IrisTarget | null {
    const loop = ctx?.toolLoop
    return loop === undefined ? null : (targets.get(loop) ?? null)
}

/** Finds the live character a chaId names for one run, or null when the run may not use it. */
export type IrisCharacterLookup = (chaId: string) => character | null

const characterLookups = new WeakMap<ToolLoopState, IrisCharacterLookup>()

/** Registers how `loop` resolves a `character-id` target. Only an app-data run registers one. */
export function registerIrisCharacterLookup(loop: ToolLoopState, lookup: IrisCharacterLookup): void {
    characterLookups.set(loop, lookup)
}

/**
 * The live character the target names, or null when it is gone, is a group, or cannot be resolved now. A `character-id`
 * target has no subject to resolve through: it resolves only through the lookup registered on `ctx.toolLoop`, and fails
 * closed on a loop with none.
 */
export function resolveIrisTargetCharacter(target: IrisTarget, ctx?: { toolLoop?: ToolLoopState }): character | null {
    if (target.kind === 'character-id') {
        const loop = ctx?.toolLoop
        const lookup = loop === undefined ? undefined : characterLookups.get(loop)
        return lookup === undefined ? null : lookup(target.chaId)
    }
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
