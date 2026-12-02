<script lang="ts">
    import { ArrowDownIcon, ArrowUpIcon, Trash2Icon } from '@lucide/svelte'
    import { onMount } from 'svelte'
    import { language } from '../../lang'
    import { createItemAnchor, isObjectEntry, TEMPLATE_ADD_TYPES, templateItemType, type TemplateItemType } from '../../ts/studio/edit/promptTemplateOps'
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
    // item the field began on.
    interface Props {
        item: PromptTemplateEntry
        index: number
        count: number
        editable: boolean
        ownerLabel: string
        // The preset's own chain-of-thought switch: `cot` is picked only while it is on.
        customChainOfThought: boolean
        fieldClass: string
        lineClass: string
        buttonClass: string
        onedit: (patch: Record<string, PromptTemplateEntry>, expected: PromptTemplateEntry) => StudioResult | null
        onmove: (to: number) => void
        onremove: () => void
        onretype: (type: TemplateItemType) => void
        onclose: () => void
        onresult: (result: StudioResult | null) => void
    }

    let { item, index, count, editable, ownerLabel, customChainOfThought, fieldClass, lineClass, buttonClass, onedit, onmove, onremove, onretype, onclose, onresult }: Props = $props()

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

    const type = $derived(templateItemType(item))
    const stored = $derived(isObjectEntry(item) ? item : null)
    // The stored `type` of an entry this build has no form for; an entry that is not an object, or has no string type, shows
    // only its fallback title and is never printed.
    const storedType = $derived(stored !== null && typeof stored.type === 'string' ? stored.type : null)
    const name = $derived(stored !== null && typeof stored.name === 'string' ? stored.name : '')
    // The key of the item's text, for the types that carry one.
    const textKey = $derived(type === 'plain' || type === 'jailbreak' || type === 'cot' || type === 'chatML' ? 'text' : type === 'authornote' ? 'defaultText' : null)
    const text = $derived(stored !== null && textKey !== null && typeof stored[textKey] === 'string' ? stored[textKey] : '')
    const title = $derived(name !== '' ? name : type !== null ? TYPE_LABELS[type]() : language.studioPresetTemplateItemFallback(index + 1))
    const typeOptions = $derived(TEMPLATE_ADD_TYPES.filter((candidate) => candidate !== 'cot' || customChainOfThought || type === 'cot'))
    const locked = $derived(!editable)

    const nameAnchor = createItemAnchor()
    const textAnchor = createItemAnchor()
    let nameInput: HTMLInputElement | undefined = $state()

    function write(key: string, value: string, anchor: ReturnType<typeof createItemAnchor>): StudioResult | null {
        const result = onedit({ [key]: value }, anchor.expected(item))
        if (result !== null && result.ok && isObjectEntry(item)) {
            anchor.landed({ ...item, [key]: value })
        }
        onresult(result)
        return result
    }

    const textPort: LongTextWritePort = {
        read: () => text,
        write: (value) => (textKey === null ? null : write(textKey, value, textAnchor)),
        closeStep: () => onclose(),
    }

    // The name is a single line written through a composition gate: nothing is written while an IME composes, the composed
    // value is written once, and a refused write puts the live name back into the input.
    const nameGate = createCompositionGate((value) => {
        const result = write('name', value, nameAnchor)
        if ((result === null || !result.ok) && nameInput) {
            nameInput.value = name
        }
    })
    onMount(() => registerStudioField(() => nameGate.flush()))

    function onNameInput(event: Event & { currentTarget: HTMLInputElement }): void {
        const isComposing = event instanceof InputEvent && event.isComposing
        if (nameGate.composing || isComposing) {
            nameAnchor.begin(item, false)
        }
        nameGate.input(event.currentTarget.value, isComposing)
    }

    function onTypeChange(event: Event & { currentTarget: HTMLSelectElement }): void {
        const select = event.currentTarget
        const next = TEMPLATE_ADD_TYPES.find((candidate) => candidate === select.value)
        select.value = type ?? ''
        if (next !== undefined) {
            onretype(next)
        }
    }
</script>

<div data-part="studio-preset-template-item" data-index={index} data-type={type ?? 'unknown'} class="flex flex-col gap-2 rounded-md border border-darkborderc p-2" aria-busy={locked ? 'true' : undefined}>
    <div class="flex items-center gap-1">
        <span data-part="studio-preset-template-item-title" class="min-w-0 flex-1 truncate font-bold">{title}</span>
        <button type="button" data-part="studio-preset-template-up" class="{buttonClass} min-w-11" disabled={locked || index === 0} aria-label={language.chatShellMoveUp} title={language.chatShellMoveUp} onclick={() => onmove(index - 1)}>
            <ArrowUpIcon size={16} aria-hidden="true" />
        </button>
        <button type="button" data-part="studio-preset-template-down" class="{buttonClass} min-w-11" disabled={locked || index === count - 1} aria-label={language.chatShellMoveDown} title={language.chatShellMoveDown} onclick={() => onmove(index + 1)}>
            <ArrowDownIcon size={16} aria-hidden="true" />
        </button>
        <button type="button" data-part="studio-preset-template-remove" class="{buttonClass} min-w-11" disabled={locked} aria-label={language.remove} title={language.remove} onclick={onremove}>
            <Trash2Icon size={16} aria-hidden="true" />
        </button>
    </div>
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
                bind:this={nameInput}
                oninput={onNameInput}
                oncompositionstart={() => { nameAnchor.begin(item, true); nameGate.start() }}
                oncompositionend={(event) => { nameGate.end(event.currentTarget.value); nameAnchor.clear() }}
                onblur={() => { nameGate.flush(); onclose() }}
                onfocus={() => nameAnchor.clear()}
            />
        </label>
        {#if textKey !== null}
            <LongTextField
                port={textPort}
                part="studio-preset-template-text"
                index={index}
                label={textKey === 'text' ? language.prompt : language.defaultPrompt}
                kind="advanced"
                mode="cbs"
                {ownerLabel}
                {editable}
                busy={locked}
                {fieldClass}
                cbsAssist={false}
                oncomposing={(composing) => { if (composing) { textAnchor.begin(item, true) } else { textAnchor.clear() } }}
                {onresult}
            />
        {/if}
    {/if}
</div>
