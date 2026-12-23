<script lang="ts">
    import { X } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { fillLang } from 'src/lang/fill'
    import { appDataTargetOfChaId } from 'src/ts/process/utility/appDataReading.svelte'
    import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
    import { setSideChatTargetCleared, utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'

    // Shown for a character side chat whose assistant reads app data and whose character can still be read: exactly the
    // case in which a send has a target. Derived only from the open key and the clear flag; the Utility screen's reading
    // binding is never read or written here.
    const target = $derived.by(() => {
        const open = utilityConversation.sideChat
        if (open.kind !== 'key' || open.key.k !== 'character') {
            return null
        }
        const id = utilityConversation.assistantId
        if (id === null || findAssistant(id)?.readsAppData !== true) {
            return null
        }
        return appDataTargetOfChaId(open.key.id)
    })
    const name = $derived(typeof target?.name === 'string' ? target.name : '')
    const cleared = $derived(utilityConversation.sideChatTargetCleared)
    const busy = $derived(utilityConversation.runId !== null || utilityConversation.preparing)
</script>

{#if target !== null}
    <div class="flex min-w-0 flex-wrap items-center gap-2 text-sm text-textcolor2" data-part="side-chat-reading" data-testid="side-chat-reading">
        {#if cleared}
            <span class="min-w-0 truncate" data-testid="side-chat-reading-text"><bdi>{fillLang(language.utility.sideChatNotReading, { name })}</bdi></span>
            <button
                type="button"
                class="min-h-11 rounded-md border border-darkborderc px-3 text-textcolor2 hover:bg-darkbg disabled:cursor-not-allowed disabled:opacity-50 risu-focus-ring"
                disabled={busy}
                data-testid="side-chat-reading-again"
                onclick={() => { setSideChatTargetCleared(false) }}
            ><bdi>{fillLang(language.utility.sideChatReadAgain, { name })}</bdi></button>
        {:else}
            <span class="min-w-0 truncate" data-testid="side-chat-reading-text"><bdi>{fillLang(language.utility.appDataReading, { name })}</bdi></span>
            <button
                type="button"
                class="flex min-h-11 min-w-11 items-center justify-center rounded-md border border-darkborderc text-textcolor2 hover:bg-darkbg disabled:cursor-not-allowed disabled:opacity-50 risu-focus-ring"
                aria-label={fillLang(language.utility.appDataReadingClear, { name })}
                disabled={busy}
                data-testid="side-chat-reading-clear"
                onclick={() => { setSideChatTargetCleared(true) }}
            ><X size={16} aria-hidden="true" /></button>
        {/if}
    </div>
{/if}
