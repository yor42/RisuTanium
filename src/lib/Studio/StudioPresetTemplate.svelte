<script lang="ts">
    import { language } from '../../lang'
    import { sameJsonValue } from '../../ts/storage/store2/codec/normalize'
    import { refusalTextOf } from '../../ts/studio/edit/studioToasts'
    import { readPresetField } from '../../ts/studio/edit/presetTarget'
    import { isTextEntry, templateAdd, templateEdit, templateListOf, templateMove, templateRemove, templateRetype, templateSetFields, TEMPLATE_ADD_TYPES, TEMPLATE_PATH, type TemplateItemType, type TemplateResult } from '../../ts/studio/edit/promptTemplateOps'
    import type { PromptTemplateEntry } from '../../ts/studio/history/fieldAccess'
    import type { OwnerHistoryService, StudioRefusal, StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import type { OwnerKey } from '../../ts/studio/history/ownerPhase'
    import { flushStudioFields } from '../../ts/studio/fieldFlush'
    import StudioPromptItemCard from './StudioPromptItemCard.svelte'

    // The item list of one preset's prompt template. The list is one history value: the list is read through the adapter on
    // every render, and each add, remove, move or type change hands the service a builder that runs on the live list and
    // names the item it is meant for, so a stale click is refused rather than landing on another item.
    interface Props {
        presetId: string
        owner: OwnerKey
        service: OwnerHistoryService | null
        editable: boolean
        ownerLabel: string
        fieldClass: string
        lineClass: string
        buttonClass: string
    }

    let { presetId, owner, service, editable, ownerLabel, fieldClass, lineClass, buttonClass }: Props = $props()

    const read = $derived(readPresetField(presetId, TEMPLATE_PATH))
    const list = $derived(templateListOf(read) ?? [])
    const cot = $derived.by(() => {
        const flag = readPresetField(presetId, 'presetCustomChainOfThought')
        return flag.had === true && flag.value === true
    })

    // The preset's own `sendChatAsSystem`, which decides whether a chat item offers `chatAsOriginalOnSystem`.
    const sendAsSystem = $derived.by(() => {
        const flag = readPresetField(presetId, 'presetSendChatAsSystem')
        return flag.had === true && flag.value === true
    })

    let refusal = $state<StudioRefusal | null>(null)
    function noted(result: StudioResult | null): boolean {
        if (result === null) {
            return false
        }
        refusal = result.ok === false ? result.reason : null
        return result.ok
    }

    // A structural operation first lets a focused text entry write what it holds, so the builder sees the list the user
    // sees and the held write lands before the list changes shape.
    function leaveFocusedField(): void {
        const focused = document.activeElement
        if (focused instanceof HTMLElement && isTextEntry(focused)) {
            focused.blur()
        }
        flushStudioFields('leave')
    }

    // `shown` is the item the click was made on. When the live item at the position is that item before the flush, the
    // flush may only have landed the card's own held text on it, so the operation names the item as the flush left it;
    // when it is not (an outside change the card has not rendered yet), the operation names the item shown and is refused.
    function structural(index: number, shown: PromptTemplateEntry, compute: (live: PromptTemplateEntry[], expected: PromptTemplateEntry) => TemplateResult): void {
        if (!service || !editable) {
            return
        }
        const before = templateListOf(readPresetField(presetId, TEMPLATE_PATH))
        const unchanged = before !== null && index < before.length && sameJsonValue(before[index], shown)
        leaveFocusedField()
        const build = templateEdit((live) => compute(live, unchanged && index < live.length ? live[index] : shown))
        if (noted(service.sessionEdit(owner, build))) {
            service.closeOpenStep(owner)
        }
    }

    // A field write: the whole next list through `editField`, so typing coalesces by path into one step. The guard runs on
    // the live list in the same call.
    // `discrete` (a select, a switch or a number) is a step of its own; typing coalesces.
    function editItem(index: number, patch: Record<string, PromptTemplateEntry>, expected: PromptTemplateEntry, discrete: boolean): StudioResult | null {
        if (!service || !editable) {
            return null
        }
        const live = templateListOf(readPresetField(presetId, TEMPLATE_PATH))
        if (live === null) {
            return { ok: false, reason: 'precondition' }
        }
        const result = templateSetFields(live, index, expected, patch)
        if (result.ok === false) {
            return result.reason === 'unchanged' ? { ok: true, unchanged: true } : { ok: false, reason: 'precondition' }
        }
        return discrete ? service.editField(owner, TEMPLATE_PATH, result.list, { coalesceKey: null }) : service.editField(owner, TEMPLATE_PATH, result.list)
    }

    function typeLabel(type: TemplateItemType): string {
        switch (type) {
            case 'plain': return language.formating.plain
            case 'jailbreak': return language.formating.jailbreak
            case 'chat': return language.Chat
            case 'persona': return language.formating.personaPrompt
            case 'description': return language.formating.description
            case 'authornote': return language.formating.authorNote
            case 'lorebook': return language.formating.lorebook
            case 'memory': return language.formating.memory
            case 'postEverything': return language.formating.postEverything
            case 'chatML': return 'ChatML'
            case 'cache': return language.cachePoint
            case 'cot': return language.cot
        }
    }

    function onAdd(event: Event & { currentTarget: HTMLSelectElement }): void {
        const select = event.currentTarget
        const type = TEMPLATE_ADD_TYPES.find((candidate) => candidate === select.value)
        select.value = ''
        if (type !== undefined) {
            structural(-1, null, (live) => templateAdd(live, type, { customChainOfThought: cot }))
        }
    }
</script>

<div data-part="studio-preset-template" class="flex flex-col gap-2">
    <div class="flex items-center gap-2">
        <span data-part="studio-preset-template-count" class="font-bold">{language.promptTemplate} ({language.studioItemCount(list.length)})</span>
    </div>
    {#if list.length === 0}
        <p data-part="studio-preset-template-empty" class="text-sm text-textcolor2">{language.settingsPage.noFormat}</p>
    {/if}
    {#each list as item, index (index)}
        <StudioPromptItemCard
            {item}
            {index}
            count={list.length}
            {editable}
            {ownerLabel}
            customChainOfThought={cot}
            sendChatAsSystem={sendAsSystem}
            {fieldClass}
            {lineClass}
            {buttonClass}
            onedit={(patch, expected, discrete) => editItem(index, patch, expected, discrete)}
            onmove={(to) => structural(index, item, (live, expected) => templateMove(live, index, to, expected))}
            onremove={() => structural(index, item, (live, expected) => templateRemove(live, index, expected))}
            onretype={(type) => structural(index, item, (live, expected) => templateRetype(live, index, expected, type))}
            onclose={() => service?.closeOpenStep(owner)}
            onresult={(result) => { if (result) noted(result) }}
        />
    {/each}
    <select data-part="studio-preset-template-add" class={lineClass} disabled={!editable} aria-label={language.studioPresetTemplateAddTitle} onchange={onAdd}>
        <option value="" selected disabled>{language.studioPresetTemplateAddTitle}</option>
        {#each TEMPLATE_ADD_TYPES.filter((type) => type !== 'cot' || cot) as type (type)}
            <option value={type}>{typeLabel(type)}</option>
        {/each}
    </select>
    {#if refusal}
        <p role="alert" data-part="studio-form-refusal" class="text-sm text-draculared">{refusalTextOf({ reason: refusal }, owner)}</p>
    {/if}
</div>
