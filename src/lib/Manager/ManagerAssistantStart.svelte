<script lang="ts">
    import { language } from 'src/lang'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'

    interface Props {
        nav: AssistantNav
    }

    let { nav }: Props = $props()

    const text = language.utility.manager

    const optionClass = 'risu-focus-ring min-h-11 w-full rounded-md border border-darkborderc px-4 py-2 text-left text-textcolor hover:bg-darkbg'
</script>

<div class="flex flex-col gap-2 text-textcolor" data-testid="manager-assistant-start" data-part="manager-assistant-start">
    <h2 class="mb-2 text-xl font-bold" data-part="manager-assistant-create-title">{text.assistantCreateTitle}</h2>
    <div class="flex flex-col gap-3 sm:flex-row" role="group" aria-label={text.fromCharacter.startLabel}>
        <button type="button" class="{optionClass} sm:flex-1" data-testid="manager-assistant-start-blank" data-part="manager-assistant-start-option" onclick={() => nav.chooseBlank()}>{text.fromCharacter.startBlank}</button>
        <button type="button" class="{optionClass} sm:flex-1" data-testid="manager-assistant-start-character" data-part="manager-assistant-start-option" onclick={() => nav.chooseFromCharacter()}>{text.fromCharacter.startCharacter}</button>
    </div>
</div>
