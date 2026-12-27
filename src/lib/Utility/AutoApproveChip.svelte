<script lang="ts">
    import { language } from 'src/lang'
    import { autoApproveChanges, effectiveAutoApprove, setAutoApprove, type AutoApproveMode } from 'src/ts/process/mcp/autoApprove.svelte'

    /** Shown while tool calls of the chat are approved automatically, by its own choice or its assistant's. Ask switches this chat back. */
    interface Props {
        chatKey: string | null
        assistantId: string | null
        className?: string
    }

    let { chatKey, assistantId, className = 'ml-auto' }: Props = $props()

    let mode = $state<AutoApproveMode>('ask')
    let looks = $state(0)

    $effect(() => {
        void autoApproveChanges()
        void looks
        let current = true
        void effectiveAutoApprove(chatKey, assistantId).then((read) => {
            if (current) {
                mode = read
            }
        })
        return () => { current = false }
    })

    function ask() {
        if (chatKey !== null) {
            void setAutoApprove({ kind: 'chat', id: chatKey }, 'ask')
        }
    }
</script>

<!-- Another window may have changed the choice. -->
<svelte:window onfocus={() => { looks++ }} />

{#if mode !== 'ask'}
    <div class="{className} flex items-center gap-2 rounded-md border border-darkborderc bg-darkbg px-3 text-sm text-textcolor" role="status" data-testid="auto-approve-chip">
        <span>{mode === 'files' ? language.utility.autoApprove.chipFiles : language.utility.autoApprove.chipEverything}</span>
        <button type="button" class="min-h-11 rounded-md border border-darkborderc bg-transparent px-3 text-textcolor2 hover:bg-darkbutton risu-focus-ring" aria-label={language.utility.autoApprove.chipAskLabel} data-testid="auto-approve-chip-ask" onclick={ask}>{language.utility.autoApprove.ask}</button>
    </div>
{/if}
