<script lang="ts">
    import { language } from 'src/lang'
    import { skipReasonText } from 'src/ts/manager/assistantFromCharacterText'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'

    interface Props {
        nav: AssistantNav
    }

    let { nav }: Props = $props()

    const text = language.utility.manager.fromCharacter
    const notice = $derived(nav.createdNotice)
</script>

{#if notice !== null}
    <div class="mb-4 flex flex-col gap-2 rounded-md border border-darkborderc p-3 text-textcolor" role="status" data-testid="manager-assistant-created-notice" data-part="manager-assistant-created-notice">
        <p>{text.createdSkipped(notice.skipped.length)}</p>
        <ul class="flex flex-col gap-1 text-sm text-textcolor2">
            {#each notice.skipped as skip, index (index)}
                <li class="[overflow-wrap:anywhere]">{text.skippedItem(skip.slot === 'icon' ? text.skippedIcon : (skip.name ?? ''), skipReasonText(skip.reason))}</li>
            {/each}
        </ul>
        <div data-part="manager-assistant-actions">
            <button type="button" class="risu-focus-ring min-h-11 rounded-md border border-darkborderc px-3 text-textcolor2 hover:bg-darkbg" data-testid="manager-assistant-created-notice-dismiss" onclick={() => { nav.createdNotice = null }}>{text.dismiss}</button>
        </div>
    </div>
{/if}
