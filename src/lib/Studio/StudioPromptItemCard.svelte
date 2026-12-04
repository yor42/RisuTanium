<script lang="ts">
    import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronRightIcon, GripVerticalIcon, Trash2Icon } from '@lucide/svelte'
    import { onMount } from 'svelte'
    import { language } from '../../lang'
    import { CACHE_ROLE_OPTIONS, createItemAnchor, isObjectEntry, ROLE_OPTIONS, TEMPLATE_ADD_TYPES, templateItemType, TYPE2_OPTIONS, type ItemAnchor, type TemplateItemType } from '../../ts/studio/edit/promptTemplateOps'
    import type { PromptTemplateEntry } from '../../ts/studio/history/fieldAccess'
    import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import { registerStudioField } from '../../ts/studio/fieldFlush'
    import type { LongTextWritePort } from '../../ts/studio/longText/fieldWrite'
    import { createCompositionGate } from '../../ts/studio/toggleBuilderModel'
    import LongTextField from './LongTextField.svelte'

    // One item of a preset's prompt template. The card shows the item it is given and reports every write through
    // `onedit`, always naming the item the write is meant for (`expected`): the list holds no item identity, so a write
    // held through a reorder is refused instead of landing on whatever item now sits at the position. While a text field
    // is held (an IME composition, or a composition-gate value waiting for blur) the item the write is meant for stays the
    // item the field began on. `discrete` writes (a select, a switch, a number) are a history step of their own.
    interface Props {
        item: PromptTemplateEntry
        index: number
        count: number
        editable: boolean
        ownerLabel: string
        // The preset's own chain-of-thought switch: `cot` is picked only while it is on.
        customChainOfThought: boolean
        // The preset's own `promptSettings.sendChatAsSystem`: a chat item offers `chatAsOriginalOnSystem` only while it is on.
        sendChatAsSystem: boolean
        fieldClass: string
        lineClass: string
        buttonClass: string
        // Whether the card shows its fields, and whether a drag of this card is live (the card is dimmed).
        open: boolean
        // An open card whose body content is not mounted yet: the body stays hidden and empty until the list mounts it.
        deferBody: boolean
        // A mounted body whose text fields stay plain until the list's colour pass reaches them.
        colourPending?: boolean
        dragging: boolean
        ontoggle: () => void
        // The press on the grip handle; the list decides whether it starts a drag.
        onhandle: (event: PointerEvent) => void
        onedit: (patch: Record<string, PromptTemplateEntry>, expected: PromptTemplateEntry, discrete: boolean) => StudioResult | null
        // `to` is the post-removal position; `via` is the control used, which decides where focus goes afterwards.
        onmove: (to: number, via: 'up' | 'down' | 'key') => void
        onremove: () => void
        onretype: (type: TemplateItemType) => void
        onclose: () => void
        onresult: (result: StudioResult | null) => void
    }

    let { item, index, count, editable, ownerLabel, customChainOfThought, sendChatAsSystem, fieldClass, lineClass, buttonClass, open, deferBody, colourPending = false, dragging, ontoggle, onhandle, onedit, onmove, onremove, onretype, onclose, onresult }: Props = $props()

    const uid = $props.id()
    const bodyId = `studio-preset-template-body-${uid}`

    const TYPE_LABELS: Readonly<Record<TemplateItemType, () => string>> = {
        plain: () => language.formating.plain,
        jailbreak: () => language.formating.jailbreak,
        chat: () => language.Chat,
        persona: () => language.formating.personaPrompt,
        description: () => language.formating.description,
        authornote: () => language.formating.authorNote,
        lorebook: () => language.formating.lorebook,
        memory: () => language.formating.memory,
        postEverything: () => language.formating.postEverything,
        chatML: () => 'ChatML',
        cache: () => language.cachePoint,
        cot: () => language.cot,
    }

    // The labels of the option values the controls offer (classic's labels).
    const ROLE_LABELS: Readonly<Record<string, () => string>> = {
        user: () => language.user,
        bot: () => language.character,
        system: () => language.systemPrompt,
    }
    const CACHE_ROLE_LABELS: Readonly<Record<string, () => string>> = {
        all: () => language.all,
        user: () => language.user,
        assistant: () => language.character,
        system: () => language.systemPrompt,
    }
    const TYPE2_LABELS: Readonly<Record<string, () => string>> = {
        normal: () => language.noSpecialType,
        main: () => language.mainPrompt,
        globalNote: () => language.globalNote,
    }

    const type = $derived(templateItemType(item))
    const stored = $derived(isObjectEntry(item) ? item : null)
    // The stored `type` of an entry this build has no form for; an entry that is not an object, or has no string type, shows
    // only its fallback title and is never printed.
    const storedType = $derived(stored !== null && typeof stored.type === 'string' ? stored.type : null)
    const name = $derived(stored !== null && typeof stored.name === 'string' ? stored.name : '')
    const title = $derived(name !== '' ? name : type !== null ? TYPE_LABELS[type]() : language.studioPresetTemplateItemFallback(index + 1))
    const typeOptions = $derived(TEMPLATE_ADD_TYPES.filter((candidate) => candidate !== 'cot' || customChainOfThought || type === 'cot'))
    const locked = $derived(!editable)

    // Alt+ArrowUp and Alt+ArrowDown on the header move the card one step, as the move buttons do; Delete is not bound.
    function onHeaderKey(event: KeyboardEvent): void {
        if (event.isComposing || event.keyCode === 229 || locked) {
            return
        }
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
            return
        }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            const to = event.key === 'ArrowUp' ? index - 1 : index + 1
            if (to >= 0 && to < count) {
                onmove(to, 'key')
            }
        }
    }
    const plainLike = $derived(type === 'plain' || type === 'jailbreak' || type === 'cot')
    const hasText = $derived(plainLike || type === 'chatML')
    const hasInnerFormat = $derived(type === 'persona' || type === 'description' || type === 'authornote' || type === 'memory')

    function field(key: string): PromptTemplateEntry | undefined {
        return stored !== null ? stored[key] : undefined
    }
    function stringOf(key: string): string {
        const value = field(key)
        return typeof value === 'string' ? value : ''
    }
    function isFiniteNumber(value: PromptTemplateEntry | undefined): value is number {
        return typeof value === 'number' && Number.isFinite(value)
    }
    // A stored value of the wrong type for its control: shown through the foreign note until the first edit replaces it. An
    // absent value and `null` are not foreign (they read as classic reads them).
    function foreignOf(key: string, valid: (value: PromptTemplateEntry) => boolean): string | null {
        const value = field(key)
        if (value === undefined || value === null || valid(value)) {
            return null
        }
        return JSON.stringify(value) ?? String(value)
    }
    const foreignText = $derived(foreignOf('text', (value) => typeof value === 'string'))
    const foreignDefaultText = $derived(foreignOf('defaultText', (value) => typeof value === 'string'))
    const foreignInner = $derived(foreignOf('innerFormat', (value) => typeof value === 'string'))
    const foreignDepth = $derived(foreignOf('depth', isFiniteNumber))
    const foreignRangeStart = $derived(foreignOf('rangeStart', isFiniteNumber))
    const foreignRangeEnd = $derived(foreignOf('rangeEnd', (value) => value === 'end' || isFiniteNumber(value)))
    const foreignChatAs = $derived(foreignOf('chatAsOriginalOnSystem', (value) => typeof value === 'boolean'))

    const advanced = $derived(field('rangeStart') !== -1000)
    const untilEnd = $derived(field('rangeEnd') === 'end')
    const innerOn = $derived(typeof field('innerFormat') === 'string')

    function write(key: string, value: string, anchor: ItemAnchor): StudioResult | null {
        const result = onedit({ [key]: value }, anchor.expected(item), false)
        if (result !== null && result.ok && isObjectEntry(item)) {
            anchor.landed({ ...item, [key]: value })
        }
        onresult(result)
        return result
    }

    // A write that holds nothing across events: it names the item the card shows.
    function put(patch: Record<string, PromptTemplateEntry>): StudioResult | null {
        const result = onedit(patch, item, true)
        onresult(result)
        return result
    }

    // The text of a long-text field of the card (`text` or `innerFormat`), with its own anchor.
    function longTextOf(key: string): { anchor: ItemAnchor; port: LongTextWritePort } {
        const anchor = createItemAnchor()
        return {
            anchor,
            port: {
                read: () => stringOf(key),
                write: (value) => write(key, value, anchor),
                closeStep: () => onclose(),
            },
        }
    }
    const textField = longTextOf('text')
    const innerField = longTextOf('innerFormat')

    // A single line written through a composition gate: nothing is written while an IME composes, the composed value is
    // written once, and a refused write puts the live value back into the input. The anchor follows the browser composition
    // (4.3), not the gate's hold.
    function gateOf(key: string) {
        const anchor = createItemAnchor()
        let input: HTMLInputElement | undefined
        const gate = createCompositionGate((value) => {
            const result = write(key, value, anchor)
            if ((result === null || !result.ok) && input) {
                input.value = stringOf(key)
            }
        })
        onMount(() => registerStudioField(() => gate.flush()))
        return {
            oninput(event: Event & { currentTarget: HTMLInputElement }): void {
                input = event.currentTarget
                const isComposing = event instanceof InputEvent && event.isComposing
                if (gate.composing || isComposing) {
                    anchor.begin(item, false)
                }
                gate.input(event.currentTarget.value, isComposing)
            },
            oncompositionstart(event: Event & { currentTarget: HTMLInputElement }): void {
                input = event.currentTarget
                anchor.begin(item, true)
                gate.start()
            },
            oncompositionend(event: Event & { currentTarget: HTMLInputElement }): void {
                input = event.currentTarget
                gate.end(event.currentTarget.value)
                anchor.clear()
            },
            onblur(event: Event & { currentTarget: HTMLInputElement }): void {
                input = event.currentTarget
                gate.flush()
                onclose()
            },
            onfocus(): void {
                anchor.clear()
            },
        }
    }
    const nameLine = gateOf('name')
    const defaultTextLine = gateOf('defaultText')

    function onTypeChange(event: Event & { currentTarget: HTMLSelectElement }): void {
        const select = event.currentTarget
        const next = TEMPLATE_ADD_TYPES.find((candidate) => candidate === select.value)
        select.value = type ?? ''
        if (next !== undefined) {
            onretype(next)
        }
    }

    // An enum select: a stored value outside the offered options shows as one extra "(unknown)" option until another is
    // picked; an absent value shows `fallback` (classic shows `system` for `role2`) or nothing.
    function enumValue(key: string, fallback: string): string {
        const value = field(key)
        return typeof value === 'string' ? value : fallback
    }
    function unknownOf(key: string, options: readonly string[], fallback: string): string | null {
        const value = enumValue(key, fallback)
        return value !== '' && !options.includes(value) ? value : null
    }
    function onEnum(key: string, options: readonly string[], fallback: string, event: Event & { currentTarget: HTMLSelectElement }): void {
        const select = event.currentTarget
        const next = options.find((candidate) => candidate === select.value)
        if (next !== undefined && next !== field(key)) {
            put({ [key]: next })
        }
        select.value = enumValue(key, fallback)
    }

    // An integer field: committed on change; anything that is not a whole number writes nothing and the input shows the
    // stored value again.
    function onInteger(key: string, event: Event & { currentTarget: HTMLInputElement }): void {
        const input = event.currentTarget
        const next = Number(input.value)
        if (input.value.trim() !== '' && Number.isInteger(next) && next !== field(key)) {
            put({ [key]: next })
        }
        const current = field(key)
        input.value = isFiniteNumber(current) ? String(current) : ''
    }
    function numberText(key: string): string {
        const value = field(key)
        return isFiniteNumber(value) ? String(value) : ''
    }

    function onAdvanced(event: Event & { currentTarget: HTMLInputElement }): void {
        const input = event.currentTarget
        put(input.checked ? { rangeStart: 0, rangeEnd: 'end' } : { rangeStart: -1000, rangeEnd: 'end' })
        input.checked = advanced
    }
    function onUntilEnd(event: Event & { currentTarget: HTMLInputElement }): void {
        const input = event.currentTarget
        put({ rangeEnd: input.checked ? 'end' : 0 })
        input.checked = untilEnd
    }
    function onChatAs(event: Event & { currentTarget: HTMLInputElement }): void {
        const input = event.currentTarget
        put({ chatAsOriginalOnSystem: input.checked })
        input.checked = field('chatAsOriginalOnSystem') === true
    }
    // The custom inner format switch writes `"{{slot}}"` on and `null` off, as classic.
    function onInnerSwitch(event: Event & { currentTarget: HTMLInputElement }): void {
        const input = event.currentTarget
        put({ innerFormat: input.checked ? '{{slot}}' : null })
        input.checked = innerOn
    }
</script>

{#snippet enumSelect(key: string, label: string, options: readonly string[], labels: Readonly<Record<string, () => string>>, fallback: string)}
    {@const unknown = unknownOf(key, options, fallback)}
    {@const foreign = foreignOf(key, (value) => typeof value === 'string')}
    <label class="flex flex-col gap-1">
        <span>{label}</span>
        <select class={lineClass} disabled={locked} value={enumValue(key, fallback)} onchange={(event) => onEnum(key, options, fallback, event)}>
            {#if enumValue(key, fallback) === ''}
                <option value="" selected disabled></option>
            {/if}
            {#each options as option (option)}
                <option value={option} selected={option === enumValue(key, fallback)}>{labels[option]()}</option>
            {/each}
            {#if unknown !== null}
                <option value={unknown} selected>{language.studioPresetUnknownValue(unknown)}</option>
            {/if}
        </select>
        {#if foreign !== null}
            <span data-part="studio-preset-template-foreign" class="text-sm text-textcolor2">{language.studioPresetOobaForeign(foreign)}</span>
        {/if}
    </label>
{/snippet}

{#snippet foreignNote(value: string | null)}
    {#if value !== null}
        <span data-part="studio-preset-template-foreign" class="text-sm text-textcolor2">{language.studioPresetOobaForeign(value)}</span>
    {/if}
{/snippet}

{#snippet integerField(key: string, label: string, disabled: boolean, shown: string | null, foreign: string | null)}
    <label class="flex flex-col gap-1">
        <span>{label}</span>
        <input type="number" step="1" class={lineClass} disabled={locked || disabled} value={shown ?? numberText(key)} onchange={(event) => onInteger(key, event)} />
        {@render foreignNote(foreign)}
    </label>
{/snippet}

{#snippet checkField(label: string, checked: boolean, onchange: (event: Event & { currentTarget: HTMLInputElement }) => void)}
    <label class="flex min-h-11 items-center gap-2">
        <input type="checkbox" disabled={locked} {checked} {onchange} />
        <span>{label}</span>
    </label>
{/snippet}

<li data-part="studio-preset-template-item" data-index={index} data-type={type ?? 'unknown'} data-dragging={dragging ? 'true' : undefined} class="flex flex-col gap-2 rounded-md border border-darkborderc p-2 {dragging ? 'opacity-60' : ''}" aria-busy={locked ? 'true' : undefined}>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div data-part="studio-preset-template-item-header" class="flex items-center gap-1" onkeydown={onHeaderKey}>
        <button
            type="button"
            data-part="studio-preset-template-drag-handle"
            data-panel-gesture="off"
            tabindex="-1"
            aria-hidden="true"
            disabled={locked}
            class="flex min-h-11 min-w-11 cursor-grab touch-none select-none items-center justify-center rounded-md hover:bg-selected disabled:cursor-default disabled:opacity-50"
            onpointerdown={onhandle}
        ><GripVerticalIcon size={18} aria-hidden="true" /></button>
        <button type="button" data-part="studio-preset-template-item-toggle" class="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-md text-left hover:bg-selected" aria-expanded={open} aria-controls={bodyId} onclick={ontoggle}>
            {#if open}
                <ChevronDownIcon size={16} aria-hidden="true" />
            {:else}
                <ChevronRightIcon size={16} aria-hidden="true" />
            {/if}
            <span data-part="studio-preset-template-item-title" class="min-w-0 truncate font-bold">{title}</span>
            {#if name !== '' && type !== null}
                <span data-part="studio-preset-template-item-type" class="shrink-0 text-xs text-textcolor2">{TYPE_LABELS[type]()}</span>
            {/if}
        </button>
        <button type="button" data-part="studio-preset-template-up" class="{buttonClass} min-w-11" disabled={locked || index === 0} aria-label={language.studioPresetTemplateMoveUpItem(title)} title={language.chatShellMoveUp} onclick={() => onmove(index - 1, 'up')}>
            <ArrowUpIcon size={16} aria-hidden="true" />
        </button>
        <button type="button" data-part="studio-preset-template-down" class="{buttonClass} min-w-11" disabled={locked || index === count - 1} aria-label={language.studioPresetTemplateMoveDownItem(title)} title={language.chatShellMoveDown} onclick={() => onmove(index + 1, 'down')}>
            <ArrowDownIcon size={16} aria-hidden="true" />
        </button>
        <button type="button" data-part="studio-preset-template-remove" class="{buttonClass} min-w-11" disabled={locked} aria-label={language.studioPresetTemplateRemoveItem(title)} title={language.remove} onclick={onremove}>
            <Trash2Icon size={16} aria-hidden="true" />
        </button>
    </div>
    <div id={bodyId} data-part="studio-preset-template-item-body" class={open && !deferBody ? 'flex flex-col gap-2' : ''} hidden={!open || deferBody}>
    {#if open && !deferBody}
    {#if type === null}
        {#if storedType !== null}
            <p data-part="studio-preset-template-unknown" class="text-sm text-textcolor2">{language.studioPresetUnknownValue(storedType)}</p>
        {/if}
    {:else}
        <label class="flex flex-col gap-1">
            <span>{language.type}</span>
            <select data-part="studio-preset-template-type" class={lineClass} disabled={locked} value={type} onchange={onTypeChange}>
                {#each typeOptions as option (option)}
                    <option value={option} selected={option === type}>{TYPE_LABELS[option]()}</option>
                {/each}
            </select>
        </label>
        <label class="flex flex-col gap-1">
            <span>{language.name}</span>
            <input
                type="text"
                data-part="studio-preset-template-name"
                class={lineClass}
                readonly={locked}
                value={name}
                oninput={nameLine.oninput}
                oncompositionstart={nameLine.oncompositionstart}
                oncompositionend={nameLine.oncompositionend}
                onblur={nameLine.onblur}
                onfocus={nameLine.onfocus}
            />
        </label>
        {#if plainLike}
            <div data-part="studio-preset-template-type2">{@render enumSelect('type2', language.specialType, TYPE2_OPTIONS, TYPE2_LABELS, '')}</div>
        {/if}
        {#if hasText}
            <LongTextField
                port={textField.port}
                part="studio-preset-template-text"
                index={index}
                label={language.prompt}
                kind="advanced"
                mode="cbs"
                {ownerLabel}
                {editable}
                busy={locked}
                {fieldClass}
                cbsAssist={false}
                {colourPending}
                oncomposing={(composing) => { if (composing) { textField.anchor.begin(item, true) } else { textField.anchor.clear() } }}
                {onresult}
            />
            {@render foreignNote(foreignText)}
        {/if}
        {#if plainLike}
            <div data-part="studio-preset-template-role">{@render enumSelect('role', language.role, ROLE_OPTIONS, ROLE_LABELS, '')}</div>
        {/if}
        {#if type === 'cache'}
            <div data-part="studio-preset-template-depth">{@render integerField('depth', language.depth, false, null, foreignDepth)}</div>
            <div data-part="studio-preset-template-role">{@render enumSelect('role', language.role, CACHE_ROLE_OPTIONS, CACHE_ROLE_LABELS, '')}</div>
        {/if}
        {#if type === 'chat'}
            {#if advanced}
                <div data-part="studio-preset-template-range-start">{@render integerField('rangeStart', language.rangeStart, false, null, foreignRangeStart)}</div>
                <div data-part="studio-preset-template-range-end">{@render integerField('rangeEnd', language.rangeEnd, untilEnd, untilEnd ? '0' : null, foreignRangeEnd)}</div>
                <div data-part="studio-preset-template-until-end">{@render checkField(language.untilChatEnd, untilEnd, onUntilEnd)}</div>
                {#if sendChatAsSystem}
                    <div data-part="studio-preset-template-chat-as-original-on-system">{@render checkField(language.chatAsOriginalOnSystem, field('chatAsOriginalOnSystem') === true, onChatAs)}</div>
                    {@render foreignNote(foreignChatAs)}
                {/if}
            {/if}
            <div data-part="studio-preset-template-advanced">{@render checkField(language.advanced, advanced, onAdvanced)}</div>
        {/if}
        {#if type === 'authornote'}
            <label class="flex flex-col gap-1">
                <span>{language.defaultPrompt}</span>
                <input
                    type="text"
                    data-part="studio-preset-template-default-text"
                    class={lineClass}
                    readonly={locked}
                    value={stringOf('defaultText')}
                    oninput={defaultTextLine.oninput}
                    oncompositionstart={defaultTextLine.oncompositionstart}
                    oncompositionend={defaultTextLine.oncompositionend}
                    onblur={defaultTextLine.onblur}
                    onfocus={defaultTextLine.onfocus}
                />
                {@render foreignNote(foreignDefaultText)}
            </label>
        {/if}
        {#if hasInnerFormat}
            {#if innerOn}
                <LongTextField
                    port={innerField.port}
                    part="studio-preset-template-inner-format"
                    index={index}
                    label={language.innerFormat}
                    kind="advanced"
                    mode="cbs"
                    {ownerLabel}
                    {editable}
                    busy={locked}
                    {fieldClass}
                    cbsAssist={false}
                    {colourPending}
                    slotAllowed
                    oncomposing={(composing) => { if (composing) { innerField.anchor.begin(item, true) } else { innerField.anchor.clear() } }}
                    {onresult}
                />
            {/if}
            {@render foreignNote(foreignInner)}
            <div data-part="studio-preset-template-inner-switch">{@render checkField(language.customInnerFormat, innerOn, onInnerSwitch)}</div>
            <div data-part="studio-preset-template-role2">{@render enumSelect('role2', language.role, ROLE_OPTIONS, ROLE_LABELS, 'system')}</div>
        {/if}
    {/if}
    {/if}
    </div>
</li>
