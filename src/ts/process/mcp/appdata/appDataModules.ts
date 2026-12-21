/**
 * The module scope of a run: the listable modules the run's own targets hold. "Held" is the character's own `modules`
 * list, matched by id or by a non-empty namespace (`matchesModuleRef`); not `enabledModules`, the chat, the persona or a
 * character granted for this run only. A target contributes only when it is admitted and loads as a readable character,
 * so a private, group, absent or unreadable target holds nothing. Nothing is cached: the scope is read from the targets
 * as they are when a module call is made.
 */
import type { ToolLoopState } from '../../request/toolLoop'
import { matchesModuleRef } from '../../moduleRefs'
import { admitItem, attachedModuleRefs, listableModules, loadAdmitted, type LoadOptions, type Slot } from './appDataAdmit'
import { targetChaIdsOf } from './appDataRun'

export async function moduleScopeOf(
    loop: ToolLoopState,
    slots: readonly Slot[],
    modules: readonly unknown[],
    options: LoadOptions,
): Promise<ReadonlySet<string>> {
    const refs = new Set<string>()
    for (const chaId of targetChaIdsOf(loop)) {
        const holder = slots.find((slot) => slot?.chaId === chaId)
        const item = holder ? admitItem(holder, slots, new Set([chaId])) : null
        if (!item) {
            continue
        }
        const loaded = await loadAdmitted(item, 'info', options)
        if (loaded.status === 'ok') {
            for (const ref of attachedModuleRefs(loaded.source)) {
                refs.add(ref)
            }
        }
    }
    const scope = new Set<string>()
    for (const listed of listableModules(modules)) {
        if (matchesModuleRef({ id: listed.id, namespace: listed.module.namespace }, refs)) {
            scope.add(listed.id)
        }
    }
    return scope
}
