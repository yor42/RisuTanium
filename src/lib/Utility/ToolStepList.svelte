<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { language } from 'src/lang'
    import type { FolderUndoItem } from 'src/ts/process/mcp/folder/folderUndo'
    import type { ToolStep, ToolStepOutcome } from 'src/ts/process/request/toolLoop'
    import FolderUndoPanel from './FolderUndoPanel.svelte'
    import { createFolderUndoController, folderUndoBlocked, folderUndoBusy, loadFolderUndoModules } from './folderUndoRun.svelte'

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

    type UndoRef = { id: string, ws: string, run: string }

    let epoch = $state(0)
    let listed = $state.raw<Map<string, FolderUndoItem[]>>(new Map())
    let replyOk = $state.raw<Set<string>>(new Set())
    let listToken = 0
    const undoController = createFolderUndoController(() => { epoch++ })

    const undoRefs = $derived(steps.flatMap((step): UndoRef[] => step.outcome === 'ran' && step.undo !== undefined ? [{ id: step.undo.id, ws: step.undo.ws, run: step.undo.run }] : []))
    const refsKey = $derived(undoRefs.map((ref) => `${ref.ws}\u0000${ref.run}\u0000${ref.id}`).join('\u0001'))
    const blockedKey = $derived(undoRefs.map((ref) => folderUndoBlocked(ref.ws) ? '1' : '0').join(''))
    const replyKey = (ws: string, run: string) => `${ws}\u0000${run}`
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

    async function refreshListing(refs: UndoRef[], token: number): Promise<void> {
        try {
            const loaded = await loadFolderUndoModules()
            if (loaded === null || token !== listToken) {
                return
            }
            const items = new Map<string, FolderUndoItem[]>()
            const ok = new Set<string>()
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
            if (token === listToken) {
                listed = items
                replyOk = ok
            }
        }
        catch (error) {
            console.error(error)
            if (token === listToken) {
                listed = new Map()
                replyOk = new Set()
            }
        }
    }

    // A new listing starts on a step change, after any undo and when a run in the workspace starts or ends; the latest wins.
    $effect(() => {
        void refsKey
        void epoch
        void blockedKey
        const refs = untrack(() => undoRefs)
        const token = ++listToken
        if (refs.length === 0) {
            listed = new Map()
            replyOk = new Set()
            return
        }
        void refreshListing(refs, token)
    })

    // A new reply clears the steps: the panel and the result of the old one go with them, and the ticket is released.
    $effect(() => {
        const origins = new Set<string>()
        for (const step of steps) {
            if (step.undo !== undefined) {
                origins.add(`step:${step.undo.id}`)
                origins.add(`reply:${step.undo.run}`)
            }
        }
        untrack(() => undoController.keepOnly(origins))
    })

    onDestroy(() => undoController.destroy())

    function stepUndo(step: ToolStep): UndoRef | null {
        const undo = step.undo
        if (step.outcome !== 'ran' || undo === undefined) {
            return null
        }
        return listed.get(undo.ws)?.some((item) => item.id === undo.id && item.undoable === 'yes') === true ? undo : null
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
                <li class="flex flex-wrap items-baseline gap-x-2 rounded-md border border-darkborderc px-3 py-1 text-sm" data-testid="tool-step">
                    <bdi class="font-bold" data-testid="tool-step-name">{step.name}</bdi>
                    <span class={failed(step.outcome) ? 'text-draculared' : 'text-textcolor2'} data-testid="tool-step-outcome">{outcomeText(step)}</span>
                    {#if step.summary !== ''}
                        <bdi class="min-w-0 break-all text-textcolor2" data-testid="tool-step-target">{step.summary}</bdi>
                    {/if}
                    {#if step.via === 'grant' || step.via === 'run' || step.via === 'server'}
                        <span class="text-xs text-textcolor2" data-testid="tool-step-via">{language.utility.steps.via[step.via]}</span>
                    {/if}
                    {#if undo !== null}
                        <button type="button" class={undoButton} disabled={folderUndoBlocked(undo.ws) || folderUndoBusy()} data-testid="tool-step-undo" onclick={() => undoStep(undo)}>{language.utility.workspaces.folderUndo}</button>
                    {/if}
                </li>
            {/each}
        </ul>
        {#each replies as reply (`${reply.ws}:${reply.run}`)}
            <div>
                <button type="button" class={undoButton} disabled={folderUndoBlocked(reply.ws) || folderUndoBusy()} data-testid="tool-step-undo-reply" onclick={() => undoReply(reply.ws, reply.run)}>{language.utility.workspaces.folderUndoThisReply}</button>
            </div>
        {/each}
        <FolderUndoPanel controller={undoController} />
    </div>
{/if}
