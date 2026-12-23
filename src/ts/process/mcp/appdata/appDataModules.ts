/**
 * The module scope of a run: the listable modules the run's own targets hold. "Held" is the character's own `modules`
 * list, matched by id or by a non-empty namespace (`matchesModuleRef`); not `enabledModules`, the chat, the persona or a
 * character granted for this run only. A target contributes only when it is admitted and loads as a readable character,
 * so a group, absent or unreadable target holds nothing, and a private one holds nothing until the user confirmed it in this run
 * (`LoadOptions.privateGranted`). Nothing is cached: the scope is read from the targets
 * as they are when a module call is made.
 */
import type { ToolLoopState } from '../../request/toolLoop'
import { matchesModuleRef } from '../../moduleRefs'
import { admitItem, attachedModuleRefs, listableModules, loadAdmitted, type LoadOptions, type Slot } from './appDataAdmit'
import { targetChaIdsOf } from './appDataRun'

/** The module scope, and whether a target that would hold modules was left out only because it is private and not confirmed. */
export interface ModuleScopeDetail {
    readonly scope: ReadonlySet<string>
    readonly privatePending: boolean
    /**
     * For each module of the scope, the chaId of a target that holds it: the last non-private target in target order, and a
     * private target (confirmed in this run) only when no non-private target holds the module.
     */
    readonly holders: ReadonlyMap<string, string>
}

export async function moduleScopeDetail(
    loop: ToolLoopState,
    slots: readonly Slot[],
    modules: readonly unknown[],
    options: LoadOptions,
): Promise<ModuleScopeDetail> {
    const refs = new Set<string>()
    const held: { chaId: string, refs: ReadonlySet<string>, isPrivate: boolean }[] = []
    let privatePending = false
    for (const chaId of targetChaIdsOf(loop)) {
        const holder = slots.find((slot) => slot?.chaId === chaId)
        const item = holder ? admitItem(holder, slots, new Set([chaId])) : null
        if (!item) {
            continue
        }
        const loaded = await loadAdmitted(item, 'info', options)
        if (loaded.status === 'ok') {
            const own = new Set(attachedModuleRefs(loaded.source))
            for (const ref of own) {
                refs.add(ref)
            }
            held.push({ chaId, refs: own, isPrivate: loaded.source.character.license === 'private' })
        } else if (loaded.status === 'private') {
            privatePending = true
        }
    }
    const scope = new Set<string>()
    const holders = new Map<string, string>()
    const privateHolders = new Map<string, string>()
    for (const listed of listableModules(modules)) {
        if (!matchesModuleRef({ id: listed.id, namespace: listed.module.namespace }, refs)) {
            continue
        }
        scope.add(listed.id)
        for (const target of held) {
            if (matchesModuleRef({ id: listed.id, namespace: listed.module.namespace }, target.refs)) {
                (target.isPrivate ? privateHolders : holders).set(listed.id, target.chaId)
            }
        }
        if (!holders.has(listed.id) && privateHolders.has(listed.id)) {
            holders.set(listed.id, privateHolders.get(listed.id) as string)
        }
    }
    return { scope, privatePending, holders }
}

export async function moduleScopeOf(
    loop: ToolLoopState,
    slots: readonly Slot[],
    modules: readonly unknown[],
    options: LoadOptions,
): Promise<ReadonlySet<string>> {
    return (await moduleScopeDetail(loop, slots, modules, options)).scope
}
