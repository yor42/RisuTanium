<script lang="ts">
    import { ImageOff, ImagePlus } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { imageSlotKey } from 'src/ts/manager/assistantImagePick'
    import { ASSISTANT_DEFAULT_STATE, ASSISTANT_STATUS_NAMES, resolveAssistantImage, type AssistantView } from 'src/ts/process/utility/assistants/assistantModel'
    import AssistantImage from '../Utility/AssistantImage.svelte'

    interface Props {
        view: AssistantView
        /** Whether a pick or a delete holds the editor: every pick and Remove is off. */
        disabled: boolean
        /** The slot key of the pick that is running, if any. */
        picking: string | null
        /** The refusal to show, and the slot key it belongs under. */
        notice: { slot: string, text: string } | null
        onpick: (name: string) => void
        onremove: (name: string) => void
    }

    let { view, disabled, picking, notice, onpick, onremove }: Props = $props()

    const text = language.utility.manager.images
    const uid = $props.id()

    const STATUS_LABELS: Record<string, string> = {
        [ASSISTANT_DEFAULT_STATE]: text.status.default,
        idle: text.status.idle,
        thinking: text.status.thinking,
        working: text.status.working,
        'waiting-approval': text.status.waitingApproval,
        error: text.status.error,
        done: text.status.done,
    }

    // The fixed rows come first; any other stored name follows in stored order, labelled as stored.
    const names = $derived.by(() => {
        const fixed = [ASSISTANT_DEFAULT_STATE, ...ASSISTANT_STATUS_NAMES] as string[]
        const extra = view.states === null ? [] : [...view.states.keys()].filter((name) => !fixed.includes(name))
        return [...fixed, ...extra]
    })

    type Source = 'own' | 'default' | 'icon' | 'none'

    function sourceOf(name: string): Source {
        if (view.states?.has(name)) {
            return 'own'
        }
        if (name !== ASSISTANT_DEFAULT_STATE && view.states?.has(ASSISTANT_DEFAULT_STATE)) {
            return 'default'
        }
        return view.icon !== null && view.icon !== '' ? 'icon' : 'none'
    }

    let hovered = $state<string | null>(null)
    let focused = $state<string | null>(null)
    const activeRow = (name: string) => hovered === name || focused === name
    // False for a row whose image has no readable source or failed to load, so its frame shows the placeholder glyph.
    let available = $state<Record<string, boolean | undefined>>({})
</script>

<div class="flex flex-col gap-3 border-t border-darkborderc pt-4" data-testid="manager-assistant-images" data-part="manager-assistant-images">
    <h3 class="text-lg font-semibold" data-part="manager-assistant-images-heading">{text.statusHeading}</h3>
    <p class="text-sm text-textcolor2" data-part="manager-assistant-images-help">{text.statusHelp}</p>
    {#if view.states === null}
        <p class="text-sm text-textcolor2" data-testid="manager-assistant-states-unreadable" data-part="manager-assistant-images-unreadable">{text.statesUnreadable}</p>
    {:else}
        {#each names as name, index (name)}
            {@const source = sourceOf(name)}
            {@const key = resolveAssistantImage(view, name)}
            {@const slot = imageSlotKey({ kind: 'state', name })}
            {@const label = STATUS_LABELS[name] ?? name}
            {@const shown = key !== null && available[name] !== false}
            <div class="flex flex-col gap-2" data-testid="manager-assistant-image-row" data-state-name={name} data-part="manager-assistant-image-row">
                <div
                    class="flex items-start gap-3"
                    role="presentation"
                    onmouseenter={() => { hovered = name }}
                    onmouseleave={() => { hovered = null }}
                    onfocusin={() => { focused = name }}
                    onfocusout={() => { focused = null }}
                >
                    <div
                        class="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-darkbg text-textcolor2 border {source === 'own' ? 'border-borderc' : 'border-dashed border-darkborderc'} {picking === slot ? 'opacity-60' : ''}"
                        aria-busy={picking === slot ? 'true' : undefined}
                        data-part="manager-assistant-image-preview"
                    >
                        {#if key !== null}
                            <div class={source === 'own' ? '' : 'opacity-50'}>
                                <AssistantImage
                                    imageKey={key}
                                    mode="preview"
                                    active={activeRow(name)}
                                    size={62}
                                    alt=""
                                    bind:available={() => available[name] !== false, (value) => { available[name] = value }}
                                />
                            </div>
                        {/if}
                        {#if !shown}
                            {#if key !== null}
                                <ImageOff size={24} class="absolute" aria-hidden="true" />
                            {:else}
                                <ImagePlus size={24} class="absolute" aria-hidden="true" />
                            {/if}
                        {/if}
                    </div>
                    <div class="flex min-w-0 grow flex-col gap-1">
                        <span id="{uid}-{index}-label" class="text-textcolor [overflow-wrap:anywhere]" data-part="manager-assistant-image-label">{label}</span>
                        {#if source === 'default'}
                            <span class="text-sm text-textcolor2" data-testid="manager-assistant-image-source" data-part="manager-assistant-image-source">{text.usesDefault}</span>
                        {:else if source === 'icon'}
                            <span class="text-sm text-textcolor2" data-testid="manager-assistant-image-source" data-part="manager-assistant-image-source">{text.usesIcon}</span>
                        {:else if source === 'none'}
                            <span class="text-sm text-textcolor2" data-testid="manager-assistant-image-source" data-part="manager-assistant-image-source">{text.noImage}</span>
                        {/if}
                        <div
                            class="flex flex-wrap gap-2"
                            role="group"
                            aria-labelledby="{uid}-{index}-label"
                            data-part="manager-assistant-image-actions"
                        >
                            <button
                                type="button"
                                id="{uid}-{index}-pick"
                                class="risu-focus-ring min-h-11 rounded-md border border-darkborderc px-3 text-textcolor2 hover:bg-darkbg"
                                {disabled}
                                aria-labelledby="{uid}-{index}-pick-text {uid}-{index}-label"
                                data-testid="manager-assistant-image-pick"
                                onclick={() => onpick(name)}
                            ><span id="{uid}-{index}-pick-text">{source === 'own' ? text.changeImage : text.chooseImage}</span></button>
                            {#if source === 'own'}
                                <button
                                    type="button"
                                    class="risu-focus-ring min-h-11 rounded-md border border-darkborderc px-3 text-textcolor2 hover:bg-darkbg"
                                    {disabled}
                                    aria-labelledby="{uid}-{index}-remove-text {uid}-{index}-label"
                                    data-testid="manager-assistant-image-remove"
                                    onclick={() => onremove(name)}
                                ><span id="{uid}-{index}-remove-text">{text.remove}</span></button>
                            {/if}
                        </div>
                    </div>
                </div>
                {#if notice !== null && notice.slot === slot}
                    <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-assistant-image-notice" data-part="manager-alert">{notice.text}</p>
                {/if}
            </div>
        {/each}
    {/if}
</div>
