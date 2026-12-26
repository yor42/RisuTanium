<script lang="ts">
    import { ImageOff, ImagePlus } from '@lucide/svelte'
    import { tick } from 'svelte'
    import { language } from 'src/lang'
    import { slotConnection } from 'src/ts/connections/connections'
    import { connectionHasKey } from 'src/ts/connections/keyAccess'
    import { checkEmotionName, type EmotionNameCheck } from 'src/ts/manager/assistantEmotionName'
    import { imageSlotKey, type ImagePickOutcome } from 'src/ts/manager/assistantImagePick'
    import { ASSISTANT_DEFAULT_STATE, ASSISTANT_STATUS_NAMES, resolveAssistantImage, type AssistantView } from 'src/ts/process/utility/assistants/assistantModel'
    import { ASSISTANT_EMOTION_METHODS, readEmotionMethod, type AssistantEmotionMethod } from 'src/ts/process/utility/assistants/assistantRead'
    import { DBState } from 'src/ts/stores.svelte'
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
        onmethod: (method: AssistantEmotionMethod) => void
        /** Chooses an image for a new emotion name. */
        onadd: (name: string) => Promise<ImagePickOutcome>
    }

    let { view, disabled, picking, notice, onpick, onremove, onmethod, onadd }: Props = $props()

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

    // The fixed rows are the status images; any other stored name is an emotion image, in stored order, labelled as stored.
    const fixed: string[] = [ASSISTANT_DEFAULT_STATE, ...ASSISTANT_STATUS_NAMES]
    const emotions = $derived(view.states === null ? [] : [...view.states.keys()].filter((name) => !fixed.includes(name)))

    const METHOD_LABELS: Record<AssistantEmotionMethod, string> = {
        off: text.emotionOff,
        device: text.emotionDevice,
        model: text.emotionModel,
        decision: language.emotionMethodDecision,
    }
    const METHOD_OPTIONS: readonly AssistantEmotionMethod[] = ['off', ...ASSISTANT_EMOTION_METHODS]
    const METHOD_HELP: Record<AssistantEmotionMethod, string> = {
        off: '',
        device: text.emotionDeviceHelp,
        model: text.emotionModelHelp,
        decision: text.emotionDecisionHelp,
    }
    const decisionKeyMissing = $derived.by(() => {
        if (view.emotionMethod !== 'decision') {
            return false
        }
        const connection = slotConnection(DBState.db, 'openrouterKey')
        return connection === undefined || !connectionHasKey(connection)
    })

    let draft = $state('')
    let nameError = $state('')
    let nameField = $state<HTMLInputElement>()

    function refusalText(check: Extract<EmotionNameCheck, { ok: false }>): string {
        if (check.reason === 'taken') {
            return text.emotionNameTaken(check.name ?? '')
        }
        return check.reason === 'status' ? text.emotionNameStatus : text.emotionNameInvalid
    }

    // Holds no busy state: a cancelled chooser may never answer on some platforms.
    async function add(): Promise<void> {
        const typed = draft
        if (disabled || view.states === null || typed.trim() === '') {
            return
        }
        const check = checkEmotionName(typed, view.states)
        if (check.ok === false) {
            nameError = refusalText(check)
            return
        }
        nameError = ''
        const outcome = await onadd(check.name)
        if (outcome.kind === 'ok' && draft === typed) {
            draft = ''
        }
        else if (outcome.kind === 'refused' && outcome.text !== null) {
            nameError = outcome.text
        }
    }

    function nameKey(event: KeyboardEvent): void {
        // Enter during composition confirms the composed text, not the form.
        if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault()
            void add()
        }
    }

    // The removed row held the focus, so it goes to the name field.
    async function removeEmotion(name: string): Promise<void> {
        onremove(name)
        if (view.states?.has(name) !== true) {
            await tick()
            nameField?.focus()
        }
    }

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

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'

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
        {#each fixed as name, index (name)}
            {@render row(name, index, () => onremove(name))}
        {/each}
        <div class="flex flex-col gap-3 border-t border-darkborderc pt-4" data-testid="manager-assistant-emotion" data-part="manager-section">
            <h4 class="text-lg font-semibold" data-part="manager-assistant-images-heading">{text.emotionHeading}</h4>
            <p class="text-sm text-textcolor2" data-part="manager-assistant-images-help">{text.emotionHelp}</p>
            <div class="flex flex-col gap-1">
                <label class="text-textcolor2" for="{uid}-method" data-part="manager-field-label">{language.emotionMethod}</label>
                <select
                    id="{uid}-method"
                    class={fieldClass}
                    {disabled}
                    value={view.emotionMethod}
                    aria-describedby={view.emotionMethod === 'off' ? undefined : `${uid}-method-help`}
                    onchange={(event) => onmethod(readEmotionMethod(event.currentTarget.value))}
                    data-testid="manager-assistant-emotion-method"
                    data-part="manager-field"
                >
                    {#each METHOD_OPTIONS as method (method)}
                        <option value={method}>{METHOD_LABELS[method]}</option>
                    {/each}
                </select>
                {#if view.emotionMethod !== 'off'}
                    <p id="{uid}-method-help" class="text-sm text-textcolor2" data-testid="manager-assistant-emotion-method-help" data-part="manager-assistant-images-help">{METHOD_HELP[view.emotionMethod]}</p>
                    {#if emotions.length === 0}
                        <p class="text-sm text-textcolor2" data-testid="manager-assistant-emotion-needs-image" data-part="manager-assistant-images-help">{text.emotionNeedsImage}</p>
                    {/if}
                    {#if decisionKeyMissing}
                        <p class="text-sm text-draculared" data-testid="manager-assistant-emotion-no-key" data-part="manager-assistant-images-help">{language.emotionDecisionNoKey}</p>
                    {/if}
                {/if}
            </div>
            {#each emotions as name, index (name)}
                {@render row(name, fixed.length + index, () => removeEmotion(name))}
            {/each}
            <div class="flex flex-col gap-1">
                <label class="text-textcolor2" for="{uid}-emotion-name" data-part="manager-field-label">{text.emotionName}</label>
                <div class="flex flex-wrap gap-2">
                    <input
                        id="{uid}-emotion-name"
                        class="{fieldClass} min-w-0 flex-1 basis-40"
                        type="text"
                        maxlength="64"
                        bind:this={nameField}
                        bind:value={draft}
                        oninput={() => { nameError = '' }}
                        onkeydown={nameKey}
                        aria-describedby={nameError === '' ? undefined : `${uid}-emotion-error`}
                        data-testid="manager-assistant-emotion-name"
                        data-part="manager-field"
                    />
                    <button
                        type="button"
                        class="risu-focus-ring min-h-11 rounded-md border border-darkborderc px-3 text-textcolor2 hover:bg-darkbg disabled:opacity-60"
                        disabled={disabled || draft.trim() === ''}
                        data-testid="manager-assistant-emotion-add"
                        onclick={add}
                    >{text.emotionAdd}</button>
                </div>
                {#if nameError !== ''}
                    <p id="{uid}-emotion-error" class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-assistant-emotion-error" data-part="manager-alert">{nameError}</p>
                {/if}
            </div>
        </div>
    {/if}
</div>

{#snippet row(name: string, index: number, remove: () => void)}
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
                            onclick={remove}
                        ><span id="{uid}-{index}-remove-text">{text.remove}</span></button>
                    {/if}
                </div>
            </div>
        </div>
        {#if notice !== null && notice.slot === slot}
            <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-assistant-image-notice" data-part="manager-alert">{notice.text}</p>
        {/if}
    </div>
{/snippet}
