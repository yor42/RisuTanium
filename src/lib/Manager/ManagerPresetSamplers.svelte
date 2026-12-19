<script lang="ts">
    import { language } from 'src/lang'
    import {
        ADAPTIVE_EFFORTS, DEEPSEEK_THINKING, SAMPLER_RULES, THINKING_TYPES,
        type AdaptiveEffortValue, type DeepseekThinkingValue, type TaskPreset, type ThinkingTypeValue,
    } from 'src/ts/process/utility/taskPreset'
    import { DBState } from 'src/ts/stores.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
    import NumberInput from '../UI/GUI/NumberInput.svelte'
    import OptionInput from '../UI/GUI/OptionInput.svelte'
    import SelectInput from '../UI/GUI/SelectInput.svelte'

    interface Props {
        /** The stored preset itself: every edit assigns or deletes its own keys in place, so a key this build does not know stays. */
        preset: TaskPreset
    }

    let { preset }: Props = $props()

    const uid = $props.id()

    type SamplerRule = (typeof SAMPLER_RULES)[number]

    function labelOf(rule: SamplerRule): string {
        return language.utility.manager.samplers[rule.key as keyof typeof language.utility.manager.samplers] as string
    }

    function present(rule: SamplerRule): number | undefined {
        const value: unknown = preset[rule.key]
        return typeof value === 'number' ? value : undefined
    }

    function clamp(rule: SamplerRule, entered: number): number {
        const bounded = Math.min(rule.max ?? Number.MAX_SAFE_INTEGER, Math.max(rule.min, entered))
        return rule.integer ? Math.round(bounded) : bounded
    }

    /** The configured value on the preset's scale, as the starting point when a row leaves "Use global". */
    function globalStart(rule: SamplerRule): number {
        const db = DBState.db
        const configured: Partial<Record<SamplerRule['key'], number | undefined>> = {
            topP: db.top_p, minP: db.min_p, topA: db.top_a, topK: db.top_k, repetitionPenalty: db.repetition_penalty,
            frequencyPenalty: db.frequencyPenalty === undefined ? undefined : db.frequencyPenalty / 100,
            presencePenalty: db.PresensePenalty === undefined ? undefined : db.PresensePenalty / 100,
            reasoningEffort: db.reasoningEffort, verbosity: db.verbosity, thinkingTokens: db.thinkingTokens,
        }
        const value = configured[rule.key]
        return typeof value === 'number' && Number.isFinite(value) ? clamp(rule, value) : clamp(rule, rule.min)
    }

    function setUseGlobal(rule: SamplerRule, useGlobal: boolean): void {
        if (useGlobal) {
            delete preset[rule.key]
        }
        else {
            Object.assign(preset, { [rule.key]: globalStart(rule) })
        }
    }

    // A blank or non-numeric entry leaves the stored value alone; the others are brought into the range the format accepts.
    function setNumber(rule: SamplerRule, entered: number): void {
        if (Number.isFinite(entered)) {
            Object.assign(preset, { [rule.key]: clamp(rule, entered) })
        }
    }

    function setThinkingType(value: string): void {
        if (THINKING_TYPES.includes(value as ThinkingTypeValue)) {
            preset.thinkingType = value as ThinkingTypeValue
        }
    }

    function setAdaptive(value: string): void {
        if (ADAPTIVE_EFFORTS.includes(value as AdaptiveEffortValue)) {
            preset.adaptiveThinkingEffort = value as AdaptiveEffortValue
        }
    }

    function setDeepseek(value: string): void {
        if (DEEPSEEK_THINKING.includes(value as DeepseekThinkingValue)) {
            preset.deepseekThinking = value as DeepseekThinkingValue
        }
    }

    const thinkingLabels: Record<ThinkingTypeValue, () => string> = {
        off: () => language.utility.manager.samplers.thinkingOff,
        budget: () => language.utility.manager.samplers.thinkingBudget,
        adaptive: () => language.utility.manager.samplers.thinkingAdaptive,
    }
    const deepseekLabels: Record<DeepseekThinkingValue, () => string> = {
        enabled: () => language.utility.manager.samplers.deepseekEnabled,
        disabled: () => language.utility.manager.samplers.deepseekDisabled,
    }
</script>

<div class="mt-2 flex flex-col gap-3 border-t border-darkborderc pt-4" data-testid="manager-preset-samplers" data-part="manager-samplers">
    <span class="font-bold text-textcolor" data-part="manager-samplers-heading">{language.utility.manager.samplers.heading}</span>
    <!-- A row that overrides the global value carries the accent rule; a row on "Use global" keeps a transparent rule of the same width. -->
    {#each SAMPLER_RULES as rule (rule.key)}
        {@const value = present(rule)}
        <div class="flex flex-col gap-1 border-l-2 pl-3 {value === undefined ? 'border-transparent' : 'border-borderc'}" data-part="manager-sampler">
            <div class="flex flex-wrap items-center justify-between gap-x-3" data-part="manager-sampler-head">
                <span id="{uid}-{rule.key}-label" class="min-w-0 text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-sampler-label">{labelOf(rule)}</span>
                <CheckInput
                    className="min-h-11"
                    margin={false}
                    grayText
                    name={language.utility.manager.samplers.useGlobal}
                    label={language.utility.manager.samplers.useGlobalFor(labelOf(rule))}
                    check={value === undefined}
                    onChange={(useGlobal) => setUseGlobal(rule, useGlobal)}
                />
            </div>
            {#if value !== undefined}
                <NumberInput id="{uid}-{rule.key}" labelId="{uid}-{rule.key}-label" min={rule.min} max={rule.max} value={value} onChange={(event) => setNumber(rule, event.currentTarget.valueAsNumber)} />
            {/if}
        </div>
    {/each}

    <div class="flex flex-col gap-1 border-l-2 pl-3 {preset.thinkingType === undefined ? 'border-transparent' : 'border-borderc'}" data-part="manager-sampler">
        <div class="flex flex-wrap items-center justify-between gap-x-3" data-part="manager-sampler-head">
            <span id="{uid}-thinkingType-label" class="min-w-0 text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-sampler-label">{language.utility.manager.samplers.thinkingType}</span>
            <CheckInput
                className="min-h-11"
                margin={false}
                grayText
                name={language.utility.manager.samplers.useGlobal}
                label={language.utility.manager.samplers.useGlobalFor(language.utility.manager.samplers.thinkingType)}
                check={preset.thinkingType === undefined}
                onChange={(useGlobal) => { if (useGlobal) delete preset.thinkingType; else preset.thinkingType = DBState.db.thinkingType ?? 'off' }}
            />
        </div>
        {#if preset.thinkingType !== undefined}
            <SelectInput value={preset.thinkingType} labelId="{uid}-thinkingType-label" onchange={(event) => setThinkingType(event.currentTarget.value)}>
                {#each THINKING_TYPES as type (type)}
                    <OptionInput value={type} selected={preset.thinkingType === type}>{thinkingLabels[type]()}</OptionInput>
                {/each}
            </SelectInput>
        {/if}
    </div>

    <div class="flex flex-col gap-1 border-l-2 pl-3 {preset.adaptiveThinkingEffort === undefined ? 'border-transparent' : 'border-borderc'}" data-part="manager-sampler">
        <div class="flex flex-wrap items-center justify-between gap-x-3" data-part="manager-sampler-head">
            <span id="{uid}-adaptive-label" class="min-w-0 text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-sampler-label">{language.utility.manager.samplers.adaptiveThinkingEffort}</span>
            <CheckInput
                className="min-h-11"
                margin={false}
                grayText
                name={language.utility.manager.samplers.useGlobal}
                label={language.utility.manager.samplers.useGlobalFor(language.utility.manager.samplers.adaptiveThinkingEffort)}
                check={preset.adaptiveThinkingEffort === undefined}
                onChange={(useGlobal) => { if (useGlobal) delete preset.adaptiveThinkingEffort; else preset.adaptiveThinkingEffort = DBState.db.adaptiveThinkingEffort ?? 'high' }}
            />
        </div>
        {#if preset.adaptiveThinkingEffort !== undefined}
            <SelectInput value={preset.adaptiveThinkingEffort} labelId="{uid}-adaptive-label" onchange={(event) => setAdaptive(event.currentTarget.value)}>
                {#each ADAPTIVE_EFFORTS as effort (effort)}
                    <OptionInput value={effort} selected={preset.adaptiveThinkingEffort === effort}>{effort}</OptionInput>
                {/each}
            </SelectInput>
        {/if}
    </div>

    <div class="flex flex-col gap-1 border-l-2 pl-3 {preset.deepseekThinking === undefined ? 'border-transparent' : 'border-borderc'}" data-part="manager-sampler">
        <div class="flex flex-wrap items-center justify-between gap-x-3" data-part="manager-sampler-head">
            <span id="{uid}-deepseek-label" class="min-w-0 text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-sampler-label">{language.utility.manager.samplers.deepseekThinking}</span>
            <CheckInput
                className="min-h-11"
                margin={false}
                grayText
                name={language.utility.manager.samplers.useGlobal}
                label={language.utility.manager.samplers.useGlobalFor(language.utility.manager.samplers.deepseekThinking)}
                check={preset.deepseekThinking === undefined}
                onChange={(useGlobal) => { if (useGlobal) delete preset.deepseekThinking; else preset.deepseekThinking = DBState.db.deepseekThinkingType === 'enabled' ? 'enabled' : 'disabled' }}
            />
        </div>
        {#if preset.deepseekThinking !== undefined}
            <SelectInput value={preset.deepseekThinking} labelId="{uid}-deepseek-label" onchange={(event) => setDeepseek(event.currentTarget.value)}>
                {#each DEEPSEEK_THINKING as mode (mode)}
                    <OptionInput value={mode} selected={preset.deepseekThinking === mode}>{deepseekLabels[mode]()}</OptionInput>
                {/each}
            </SelectInput>
        {/if}
    </div>
</div>
