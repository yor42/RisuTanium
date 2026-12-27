<script lang="ts">
    import { language } from 'src/lang'
    import { autoApproveChanges, readAutoApprove, setAutoApprove, type AutoApproveMode } from 'src/ts/process/mcp/autoApprove.svelte'

    /**
     * The "Tool approval" choice of a chat (`chatKey`) or, without one, of an assistant. A chat bound to an assistant can also
     * follow it. A choice that lets more run than now is saved only after the warning's confirm button; Ask and a smaller choice at once.
     */
    interface Props {
        chatKey: string | null
        assistantId: string | null
        disabled?: boolean
    }

    let { chatKey, assistantId, disabled = false }: Props = $props()

    const RANK: Record<AutoApproveMode, number> = { ask: 0, files: 1, everything: 2 }

    const uid = $props.id()
    const text = $derived(language.utility.autoApprove)
    const canFollow = $derived(chatKey !== null && assistantId !== null)
    let own = $state<AutoApproveMode | null>(null)
    let inherited = $state<AutoApproveMode>('ask')
    let loaded = $state(false)
    /** The choice waiting for the warning's answer; undefined when none is. */
    let pending = $state<AutoApproveMode | null | undefined>(undefined)
    let notice = $state('')
    let warning = $state<HTMLElement>()

    $effect(() => {
        void autoApproveChanges()
        const chat = chatKey
        const assistant = assistantId
        let current = true
        void readAutoApprove(chat, assistant).then((read) => {
            if (current) {
                own = chat === null ? read.assistant : read.chat
                inherited = chat === null ? 'ask' : read.assistant ?? 'ask'
                loaded = true
            }
        })
        return () => { current = false }
    })

    // A warning belongs to the chat or assistant it was opened for.
    $effect(() => {
        void chatKey
        void assistantId
        pending = undefined
        notice = ''
    })

    // The warning is the next thing to read and answer, so it takes focus when it opens.
    $effect(() => { warning?.focus() })

    const effectOf = (mode: AutoApproveMode | null): AutoApproveMode => mode ?? inherited
    const asked = $derived(pending === undefined ? null : effectOf(pending))
    const shown = $derived.by(() => {
        const mode = pending === undefined ? own : pending
        return mode ?? (canFollow ? 'follow' : 'ask')
    })
    const options = $derived([
        ...(canFollow ? [{ value: 'follow' as const, label: text.follow(text[inherited]) }] : []),
        ...(['ask', 'files', 'everything'] as const).map((value) => ({ value, label: text[value] })),
    ])

    function choose(value: AutoApproveMode | 'follow') {
        const mode = value === 'follow' ? null : value
        notice = ''
        if (RANK[effectOf(mode)] > RANK[effectOf(own)]) {
            pending = mode
            return
        }
        pending = undefined
        void save(mode)
    }

    async function save(mode: AutoApproveMode | null) {
        const scope = chatKey !== null ? { kind: 'chat' as const, id: chatKey } : assistantId !== null ? { kind: 'assistant' as const, id: assistantId } : null
        if (scope === null) {
            return
        }
        own = mode
        const result = await setAutoApprove(scope, mode)
        if (result === 'held') {
            notice = text.notSaved
        } else if (result === 'refused') {
            own = null
            notice = language.utility.toolRounds.restoring
        }
    }

    function confirm() {
        const mode = pending
        pending = undefined
        if (mode !== undefined) {
            void save(mode)
        }
    }

    function keydown(event: KeyboardEvent) {
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            pending = undefined
        }
    }
</script>

<section class="flex flex-col gap-2 rounded-md border border-darkborderc p-3 text-textcolor" data-testid="tool-approval-choice">
    <fieldset class="flex flex-col border-0 p-0" disabled={disabled || !loaded}>
        <legend class="font-bold">{text.heading}</legend>
        {#each options as option (option.value)}
            <label class="flex min-h-11 items-center gap-2">
                <input type="radio" class="h-4 w-4 shrink-0 risu-focus-ring" name="{uid}-mode" value={option.value} checked={shown === option.value} data-testid="tool-approval-choice-{option.value}" onchange={() => choose(option.value)} />
                <span class="min-w-0 [overflow-wrap:anywhere]">{option.label}</span>
            </label>
        {/each}
    </fieldset>
    {#if asked === 'files' || asked === 'everything'}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div bind:this={warning} class="flex flex-col gap-2 rounded-md border border-draculared bg-darkbg p-3" role="group" aria-labelledby="{uid}-title" tabindex="-1" data-testid="tool-approval-warning" onkeydown={keydown}>
            <h3 id="{uid}-title" class="font-bold">{asked === 'files' ? text.filesTitle : text.everythingTitle}</h3>
            {#each asked === 'files' ? text.filesWarning : text.everythingWarning as line (line)}
                <p class="text-sm">{line}</p>
            {/each}
            <div class="flex flex-wrap justify-end gap-2">
                <button type="button" class="risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor2 hover:bg-darkbutton" data-testid="tool-approval-warning-cancel" onclick={() => { pending = undefined }}>{text.cancel}</button>
                <button type="button" class="risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-darkbutton px-4 py-2 text-textcolor hover:bg-selected" data-testid="tool-approval-warning-confirm" onclick={confirm}>{text.confirm}</button>
            </div>
        </div>
    {/if}
    {#if notice !== ''}
        <p class="text-sm text-draculared" role="alert" data-testid="tool-approval-notice">{notice}</p>
    {/if}
    <p class="text-sm text-textcolor2">{chatKey === null ? text.assistantHelp : text.chatHelp}</p>
</section>
