<script lang="ts">
    import { language } from 'src/lang';
    import { DBState } from 'src/ts/stores.svelte';
    import { getModelInfo } from 'src/ts/model/modellist';
    import { LLMFlags } from 'src/ts/model/types';
    import { auxSlotModel } from 'src/ts/process/request/auxModelSlot';
    import SliderInput from 'src/lib/UI/GUI/SliderInput.svelte';
    import SelectInput from 'src/lib/UI/GUI/SelectInput.svelte';
    import OptionInput from 'src/lib/UI/GUI/OptionInput.svelte';
    import type { SeparateParameters } from 'src/ts/storage/database.svelte';
    import { clampAdaptiveEffort, sepLabelText, sepRow } from 'src/ts/setting/separateParamBlocks';

    type AuxModelKey = keyof typeof DBState.db.seperateModels

    let {
        value = $bindable(),
        paramKey,
    }:{
        value: SeparateParameters
        paramKey?: string
    } = $props()

    const uid = $props.id()

    const auxModelKeys: AuxModelKey[] = ['memory', 'emotion', 'translate', 'otherAx']

    let effectiveModel = $derived.by(() => {
        if (!paramKey) return DBState.db.subModel
        if (auxModelKeys.includes(paramKey as AuxModelKey)) {
            return auxSlotModel(DBState.db.seperateModels, paramKey) || DBState.db.subModel
        }
        return paramKey
    })
    let modelInfo = $derived(getModelInfo(effectiveModel))

    let hasXHighEffort = $derived(modelInfo.flags.includes(LLMFlags.claudeXHighEffort))

    const thinkingType = sepRow('thinking_type')
    const thinkingTokens = sepRow('thinking_tokens')
    const adaptiveEffort = sepRow('adaptive_thinking_effort')
    const deepseekThinking = sepRow('deepseek_thinking_type')
    const deepseekEffort = sepRow('deepseek_reasoning_effort')

    // A select bound to an unset value writes its first option, which is now Low; the request default is High.
    $effect.pre(() => {
        if (deepseekEffort.visible(modelInfo, value) && value.deepseek_reasoning_effort === undefined) {
            value.deepseek_reasoning_effort = 'high'
        }
    })

    $effect(() => {
        const next = clampAdaptiveEffort(value.adaptive_thinking_effort, hasXHighEffort)
        if (!Object.is(next, value.adaptive_thinking_effort)) {
            value.adaptive_thinking_effort = next
        }
    })
</script>

<span class="text-textcolor" id="{uid}-{thinkingType.id}">{sepLabelText(thinkingType.label, language)}</span>
<SelectInput labelId="{uid}-{thinkingType.id}" bind:value={value.thinking_type}>
    {#each thinkingType.options(modelInfo) as option}
        <OptionInput value={option.value}>{sepLabelText(option.label, language)}</OptionInput>
    {/each}
</SelectInput>
{#if thinkingTokens.visible(modelInfo, value)}
    <span class="text-textcolor" id="{uid}-{thinkingTokens.id}">{sepLabelText(thinkingTokens.label, language)}</span>
    <SliderInput labelId="{uid}-{thinkingTokens.id}" label={sepLabelText(thinkingTokens.label, language)} min={thinkingTokens.min} max={thinkingTokens.max} marginBottom step={thinkingTokens.step} fixed={thinkingTokens.fixed} bind:value={value.thinking_tokens} memoryKey={value} disableable/>
{/if}
{#if adaptiveEffort.visible(modelInfo, value)}
    <span class="text-textcolor" id="{uid}-{adaptiveEffort.id}">{sepLabelText(adaptiveEffort.label, language)}</span>
    <SelectInput labelId="{uid}-{adaptiveEffort.id}" bind:value={value.adaptive_thinking_effort}>
        {#each adaptiveEffort.options(modelInfo) as option}
            <OptionInput value={option.value}>{sepLabelText(option.label, language)}</OptionInput>
        {/each}
    </SelectInput>
{/if}
{#if deepseekThinking.visible(modelInfo, value)}
    <span class="text-textcolor" id="{uid}-{deepseekThinking.id}">{sepLabelText(deepseekThinking.label, language)}</span>
    <SelectInput labelId="{uid}-{deepseekThinking.id}" bind:value={value.deepseek_thinking_type}>
        {#each deepseekThinking.options(modelInfo) as option}
            <OptionInput value={option.value}>{sepLabelText(option.label, language)}</OptionInput>
        {/each}
    </SelectInput>
{/if}
{#if deepseekEffort.visible(modelInfo, value)}
    <span class="text-textcolor" id="{uid}-{deepseekEffort.id}">{sepLabelText(deepseekEffort.label, language)}</span>
    <SelectInput labelId="{uid}-{deepseekEffort.id}" bind:value={value.deepseek_reasoning_effort}>
        {#each deepseekEffort.options(modelInfo) as option}
            <OptionInput value={option.value}>{sepLabelText(option.label, language)}</OptionInput>
        {/each}
    </SelectInput>
{/if}
