<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { language } from 'src/lang'
    import type { FolderUndoItem } from 'src/ts/process/mcp/folder/folderUndo'
    import type { ToolStep, ToolStepOutcome } from 'src/ts/process/request/toolLoop'
    import { replyUndoParts } from 'src/ts/process/mcp/folder/folderUndoUi'
    import type { GrantSubject } from 'src/ts/process/mcp/folder/folderGrants'
    import FolderUndoPanel from './FolderUndoPanel.svelte'
    import { createFolderUndoController, folderGrantUndoBlocked, folderUndoBlocked, folderUndoBusy, loadFolderUndoModules } from './folderUndoRun.svelte'

    let { steps }: { steps: readonly ToolStep[] } = $props()

    // A path or a tool name comes from the model: it is rendered as text only and isolated from the words around it.
    function failed(outcome: ToolStepOutcome): boolean {
        return outcome === 'denied' || outcome === 'refused' || outcome === 'error'
    }

    // A refusal by a deny rule, a hook, the folder safety floor, a missing folder or because the server changed says which; every other step keeps its generic outcome word.
    function outcomeText(step: ToolStep): string {
        if (step.outcome === 'refused' && step.reason === 'server-changed') return language.utility.steps.serverChanged
        if (step.outcome === 'refused' && step.reason === 'hook') return language.utility.steps.blockedByHook
        if (step.outcome === 'refused' && step.reason === 'deny-list') return language.utility.steps.blockedByRule
        if (step.outcome === 'refused' && step.reason === 'floor') return language.utility.steps.blockedBySafetyRule
        if (step.outcome === 'refused' && step.reason === 'folder-missing') return language.utility.steps.folderMissing
        if (step.outcome === 'refused' && step.reason === 'folder-changed') return language.utility.steps.folderAccessChanged
        return language.utility.steps.outcome[step.outcome]
    }

    // ---- undo of folder writes ----
    // A step carries `undo` only for a settled journal entry of a run in this session. The undo surfaces load the engine only
    // when some step has one, and offer an Undo only for an item the journal lists as undoable.

    // A workspace ref and a grant ref are kept apart end to end: separate refs, separate listings, separate controller calls.
    type UndoRef = { id: string, ws: string, run: string }
    type GrantRef = { id: string, sub: GrantSubject, rootKey: string, run: string, alias: string }

    let epoch = $state(0)
    let listed = $state.raw<Map<string, FolderUndoItem[]>>(new Map())
    let replyOk = $state.raw<Set<string>>(new Set())
    let grantListed = $state.raw<Map<string, FolderUndoItem[]>>(new Map())
    let grantReplyOk = $state.raw<Set<string>>(new Set())
    let listToken = 0
    const undoController = createFolderUndoController(() => { epoch++ })

    const undoRefs = $derived(steps.flatMap((step): UndoRef[] => step.outcome === 'ran' && step.undo !== undefined && step.undo.kind !== 'grant' ? [{ id: step.undo.id, ws: step.undo.ws, run: step.undo.run }] : []))
    const grantRefs = $derived(steps.flatMap((step): GrantRef[] => step.outcome === 'ran' && step.undo?.kind === 'grant' ? [{ id: step.undo.id, sub: step.undo.sub, rootKey: step.undo.rootKey, run: step.undo.run, alias: step.undo.alias }] : []))
    const refsKey = $derived(undoRefs.map((ref) => `${ref.ws}\u0000${ref.run}\u0000${ref.id}`).join('\u0001') + '\u0002' + grantRefs.map((ref) => `${grantKey(ref.sub, ref.rootKey)}\u0000${ref.run}\u0000${ref.id}`).join('\u0001'))
    const blockedKey = $derived(undoRefs.map((ref) => folderUndoBlocked(ref.ws) ? '1' : '0').join('') + '\u0002' + grantRefs.map((ref) => folderGrantUndoBlocked(ref.sub) ? '1' : '0').join(''))
    const replyKey = (ws: string, run: string) => `${ws}\u0000${run}`
    const grantKey = (sub: GrantSubject, rootKey: string) => `${sub.kind}\u0000${sub.id}\u0000${rootKey}`
    const grantReplyKey = (sub: GrantSubject, rootKey: string, run: string) => `${grantKey(sub, rootKey)}\u0000${run}`
    // One reply button per folder the reply changed. `multi` is decided by every folder of the run, available or not, so a
    // label does not flip when one folder's Undo becomes unavailable.
    const grantReplies = $derived.by(() => {
        const folders = new Map<string, Set<string>>()
        for (const ref of grantRefs) {
            const set = folders.get(ref.run) ?? new Set<string>()
            set.add(ref.rootKey)
            folders.set(ref.run, set)
        }
        const seen = new Set<string>()
        const result: { sub: GrantSubject, rootKey: string, run: string, alias: string, multi: boolean }[] = []
        for (const ref of grantRefs) {
            const key = grantReplyKey(ref.sub, ref.rootKey, ref.run)
            if (!seen.has(key) && grantReplyOk.has(key)) {
                seen.add(key)
                result.push({ sub: ref.sub, rootKey: ref.rootKey, run: ref.run, alias: ref.alias, multi: (folders.get(ref.run)?.size ?? 0) > 1 })
            }
        }
        return result
    })
    const replies = $derived.by(() => {
        const seen = new Set<string>()
        const result: { ws: string, run: string }[] = []
        for (const ref of undoRefs) {
            const key = replyKey(ref.ws, ref.run)
            if (!seen.has(key) && replyOk.has(key)) {
                seen.add(key)
                result.push({ ws: ref.ws, run: ref.run })
            }
        }
        return result
    })

    async function refreshListing(refs: UndoRef[], grants: GrantRef[], token: number): Promise<void> {
        try {
            const loaded = await loadFolderUndoModules()
            if (loaded === null || token !== listToken) {
                return
            }
            const items = new Map<string, FolderUndoItem[]>()
            const ok = new Set<string>()
            const grantItems = new Map<string, FolderUndoItem[]>()
            const grantOk = new Set<string>()
            const grantAsked = new Set<string>()
            const canons = new Map<string, string | null>()
            for (const ref of refs) {
                if (!canons.has(ref.ws)) {
                    const canon = await loaded.consent.getFolderConsent(ref.ws)
                    canons.set(ref.ws, canon)
                    if (canon !== null) {
                        const listing = await loaded.undo.listFolderUndo(ref.ws, canon)
                        items.set(ref.ws, listing.status === 'ok' ? listing.items : [])
                    }
                }
                const canon = canons.get(ref.ws) ?? null
                const key = replyKey(ref.ws, ref.run)
                if (canon !== null && !ok.has(key) && await loaded.undo.replyUndoAvailable(ref.ws, canon, ref.run)) {
                    ok.add(key)
                }
            }
            for (const ref of grants) {
                const folder = grantKey(ref.sub, ref.rootKey)
                if (!grantItems.has(folder)) {
                    const listing = await loaded.undo.listGrantFolderUndo(ref.sub, ref.rootKey)
                    grantItems.set(folder, listing.status === 'ok' ? listing.items : [])
                }
                const key = grantReplyKey(ref.sub, ref.rootKey, ref.run)
                if (!grantAsked.has(key)) {
                    grantAsked.add(key)
                    if (await loaded.undo.grantReplyUndoAvailable(ref.sub, ref.rootKey, ref.run)) {
                        grantOk.add(key)
                    }
                }
            }
            if (token === listToken) {
                listed = items
                replyOk = ok
                grantListed = grantItems
                grantReplyOk = grantOk
            }
        }
        catch (error) {
            console.error(error)
            if (token === listToken) {
                listed = new Map()
                replyOk = new Set()
                grantListed = new Map()
                grantReplyOk = new Set()
            }
        }
    }

    // The grant snapshot is a reactive read that the listing depends on, so a revoke in the manager relists. Its module is
    // loaded only once a grant ref exists: a list of workspace steps never imports the manager's grant store.
    let grantSnapshot = $state.raw<(() => unknown) | null>(null)
    $effect(() => {
        if (grantRefs.length > 0 && untrack(() => grantSnapshot) === null) {
            void import('src/ts/manager/assistantFolders.svelte').then((module) => { grantSnapshot = module.folderGrantsSnapshot }, console.error)
        }
    })

    // A new listing starts on a step change, after any undo, when a run in the workspace or of a grant's subject starts or ends,
    // and when the grant list changes (a revoke elsewhere); the latest wins.
    $effect(() => {
        void refsKey
        void epoch
        void blockedKey
        void grantSnapshot?.()
        const refs = untrack(() => undoRefs)
        const grants = untrack(() => grantRefs)
        const token = ++listToken
        if (refs.length === 0 && grants.length === 0) {
            listed = new Map()
            replyOk = new Set()
            grantListed = new Map()
            grantReplyOk = new Set()
            return
        }
        void refreshListing(refs, grants, token)
    })

    // A new reply clears the steps: the panel and the result of the old one go with them, and the ticket is released.
    $effect(() => {
        const origins = new Set<string>()
        for (const step of steps) {
            if (step.undo?.kind === 'grant') {
                origins.add(`step:${step.undo.id}`)
                origins.add(`reply:${step.undo.run}:${step.undo.rootKey}`)
            }
            else if (step.undo !== undefined) {
                origins.add(`step:${step.undo.id}`)
                origins.add(`reply:${step.undo.run}`)
            }
        }
        untrack(() => undoController.keepOnly(origins))
    })

    onDestroy(() => undoController.destroy())

    function stepUndo(step: ToolStep): UndoRef | null {
        const undo = step.undo
        if (step.outcome !== 'ran' || undo === undefined || undo.kind === 'grant') {
            return null
        }
        return listed.get(undo.ws)?.some((item) => item.id === undo.id && item.undoable === 'yes') === true ? undo : null
    }

    function grantStepUndo(step: ToolStep): GrantRef | null {
        const undo = step.undo
        if (step.outcome !== 'ran' || undo?.kind !== 'grant') {
            return null
        }
        return grantListed.get(grantKey(undo.sub, undo.rootKey))?.some((item) => item.id === undo.id && item.undoable === 'yes') === true ? undo : null
    }

    function undoGrantStep(ref: GrantRef): void {
        if (folderGrantUndoBlocked(ref.sub) || folderUndoBusy()) {
            return
        }
        void undoController.startGrant(ref.sub, ref.rootKey, { kind: 'step', id: ref.id }, `step:${ref.id}`)
    }

    function undoGrantReply(reply: { sub: GrantSubject, rootKey: string, run: string }): void {
        if (folderGrantUndoBlocked(reply.sub) || folderUndoBusy()) {
            return
        }
        void undoController.startGrant(reply.sub, reply.rootKey, { kind: 'reply', run: reply.run }, `reply:${reply.run}:${reply.rootKey}`)
    }

    function undoStep(ref: UndoRef): void {
        if (folderUndoBlocked(ref.ws) || folderUndoBusy()) {
            return
        }
        void undoController.start(ref.ws, { kind: 'step', id: ref.id }, `step:${ref.id}`)
    }

    function undoReply(ws: string, run: string): void {
        if (folderUndoBlocked(ws) || folderUndoBusy()) {
            return
        }
        void undoController.start(ws, { kind: 'reply', run }, `reply:${run}`)
    }

    const undoButton = 'min-h-[44px] rounded-md border border-darkborderc px-3 text-sm text-textcolor hover:bg-darkbutton disabled:cursor-not-allowed disabled:opacity-50'
</script>

{#if steps.length > 0}
    <div class="flex flex-col gap-1" data-testid="tool-step-list">
        <div class="text-sm text-textcolor2">{language.utility.steps.heading}</div>
        <ul class="flex flex-col gap-1">
            {#each steps as step, index (index)}
                {@const undo = stepUndo(step)}
                {@const grantUndo = grantStepUndo(step)}
                <li class="flex flex-wrap items-baseline gap-x-2 rounded-md border border-darkborderc px-3 py-1 text-sm" data-testid="tool-step">
                    <bdi class="font-bold" data-testid="tool-step-name">{step.name}</bdi>
                    <span class={failed(step.outcome) ? 'text-draculared' : 'text-textcolor2'} data-testid="tool-step-outcome">{outcomeText(step)}</span>
                    {#if step.summary !== ''}
                        <bdi class="min-w-0 break-all text-textcolor2" data-testid="tool-step-target">{step.summary}</bdi>
                    {/if}
                    {#if step.via === 'grant' || step.via === 'run' || step.via === 'server' || step.via === 'auto' || step.via === 'auto-create'}
                        <span class="text-xs text-textcolor2" data-testid="tool-step-via">{language.utility.steps.via[step.via]}</span>
                    {/if}
                    {#if undo !== null}
                        <button type="button" class={undoButton} disabled={folderUndoBlocked(undo.ws) || folderUndoBusy()} data-testid="tool-step-undo" onclick={() => undoStep(undo)}>{language.utility.workspaces.folderUndo}</button>
                    {/if}
                    {#if grantUndo !== null}
                        <button type="button" class={undoButton} disabled={folderGrantUndoBlocked(grantUndo.sub) || folderUndoBusy()} data-testid="tool-step-undo" onclick={() => undoGrantStep(grantUndo)}>{language.utility.workspaces.folderUndo}</button>
                    {/if}
                </li>
            {/each}
        </ul>
        {#each replies as reply (`${reply.ws}:${reply.run}`)}
            <div>
                <button type="button" class={undoButton} disabled={folderUndoBlocked(reply.ws) || folderUndoBusy()} data-testid="tool-step-undo-reply" onclick={() => undoReply(reply.ws, reply.run)}>{language.utility.workspaces.folderUndoThisReply}</button>
            </div>
        {/each}
        {#each grantReplies as reply (`${reply.sub.kind}:${reply.sub.id}:${reply.rootKey}:${reply.run}`)}
            <div>
                <button type="button" class={undoButton} disabled={folderGrantUndoBlocked(reply.sub) || folderUndoBusy()} data-testid="tool-step-undo-reply" onclick={() => undoGrantReply(reply)}>{#if reply.multi}{#each replyUndoParts(reply.alias) as part}{#if part.path}<bdi class="font-mono break-all">{part.text}</bdi>{:else}{part.text}{/if}{/each}{:else}{language.utility.workspaces.folderUndoThisReply}{/if}</button>
            </div>
        {/each}
        <FolderUndoPanel controller={undoController} />
    </div>
{/if}
