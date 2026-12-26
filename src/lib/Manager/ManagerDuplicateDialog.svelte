<script lang="ts">
    import { language } from 'src/lang'
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import { assistantCopyName, duplicateFromManager } from 'src/ts/manager/assistantActions'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import { assistantLabel } from 'src/ts/process/utility/assistants/assistantLifecycle'
    import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
    import Button from '../UI/GUI/Button.svelte'

    interface Props {
        nav: AssistantNav
        id: string
    }

    let { nav, id }: Props = $props()

    const view = $derived(findAssistant(id))
    const copyName = $derived(assistantCopyName(id))
    let notice = $state('')

    // The assistant went away while the dialog was open: nothing is left to duplicate.
    $effect(() => {
        if (view === undefined) nav.dialog = null
    })

    // Back closes the dialog before anything under it.
    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => nav.dialog !== null,
        snapshot: () => nav.dialog === null,
        close: () => { nav.dialog = null },
    })))

    function confirm(): void {
        const made = duplicateFromManager(id)
        if ('text' in made) {
            notice = made.text
            return
        }
        nav.dialog = null
        nav.openDetail(made.id)
    }
</script>

{#if view !== undefined && copyName !== undefined}
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" data-testid="manager-duplicate-backdrop">
        <div role="dialog" aria-modal="true" aria-labelledby="manager-duplicate-title" class="flex max-h-full w-full max-w-md flex-col gap-3 overflow-y-auto rounded-md border border-darkborderc bg-bgcolor p-4 text-textcolor" data-testid="manager-duplicate-dialog">
            <h2 id="manager-duplicate-title" class="text-xl font-bold [overflow-wrap:anywhere]">{language.utility.manager.duplicateTitle(assistantLabel(view))}</h2>
            <div>
                <p class="text-textcolor2">{language.utility.manager.duplicateKeeps}</p>
                <ul class="list-disc pl-6" data-testid="manager-duplicate-keeps">
                    <li class="[overflow-wrap:anywhere]">{language.utility.manager.duplicateKeepsName(copyName)}</li>
                    <li>{language.utility.manager.duplicateKeepsPreset}</li>
                    <li>{language.utility.manager.duplicateKeepsMemory}</li>
                    {#if typeof view.persona === 'string' && view.persona.trim() !== ''}
                        <li>{language.utility.manager.duplicateKeepsPersona}</li>
                    {/if}
                    {#if view.emotionMethod !== 'off'}
                        <li>{language.utility.manager.duplicateKeepsEmotion}</li>
                    {/if}
                </ul>
            </div>
            <div>
                <p class="text-textcolor2">{language.utility.manager.duplicateSkips}</p>
                <ul class="list-disc pl-6" data-testid="manager-duplicate-skips">
                    <li>{language.utility.manager.duplicateSkipsNotes}</li>
                    <li>{language.utility.manager.duplicateSkipsFolders}</li>
                    <li>{language.utility.manager.duplicateSkipsReadsAppData}</li>
                </ul>
            </div>
            {#if notice !== ''}
                <p class="text-draculared" role="alert" data-testid="manager-duplicate-notice">{notice}</p>
            {/if}
            <div class="flex flex-wrap justify-end gap-2">
                <Button className="min-h-11" styled="outlined" onclick={() => { nav.dialog = null }}>{language.utility.manager.duplicateCancel}</Button>
                <Button className="min-h-11" onclick={confirm}>{language.utility.manager.duplicateConfirm}</Button>
            </div>
        </div>
    </div>
{/if}
