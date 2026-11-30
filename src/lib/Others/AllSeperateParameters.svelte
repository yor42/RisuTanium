<script lang="ts">
    import { DBState } from "src/ts/stores.svelte";
    import Help from "./Help.svelte";
    import { language } from "src/lang";
    import SliderInput from "../UI/GUI/SliderInput.svelte";
    import SegmentedControl from "../UI/GUI/SegmentedControl.svelte";
    import ClaudeThinkingSeparateParams from "../Setting/Pages/ClaudeThinkingSeparateParams.svelte";
    import type { SeparateParameters } from "src/ts/storage/database.svelte";
    import { downloadFile } from "src/ts/globalApi.svelte";
    import { FileDownIcon, FileUpIcon, ImportIcon } from "@lucide/svelte";
    import { selectSingleFile } from "src/ts/util";
    import { getModelInfo } from "src/ts/model/modellist";
    import { auxSlotModel } from "src/ts/process/request/auxModelSlot";
    import { clampReasoningEffort, sepLabelText, SEP_PARAM_ROWS, SEP_THINKING_KEYS, type SepSegmentedRow, type SepSliderRow } from "src/ts/setting/separateParamBlocks";

    type AuxModelKey = 'memory' | 'emotion' | 'translate' | 'otherAx'
    const auxModelKeys: AuxModelKey[] = ['memory', 'emotion', 'translate', 'otherAx']

    let {
        value = $bindable(),
        withImportExport = false,
        paramKey,
    }:{
        value: SeparateParameters
        withImportExport?: boolean
        paramKey?: string
    } = $props()

    const uid = $props.id()

    let effectiveModel = $derived.by(() => {
        if (!paramKey) return DBState.db.subModel
        if (auxModelKeys.includes(paramKey as AuxModelKey)) {
            return auxSlotModel(DBState.db.seperateModels, paramKey) || DBState.db.subModel
        }
        return paramKey
    })
    let modelInfo = $derived(getModelInfo(effectiveModel))

    const sliderRows = SEP_PARAM_ROWS.filter((row): row is SepSliderRow => row.kind === 'slider' && !SEP_THINKING_KEYS.includes(row.key))
    const segmentedRows = SEP_PARAM_ROWS.filter((row): row is SepSegmentedRow => row.kind === 'segmented')

    $effect(() => {
        const next = clampReasoningEffort(value.reasoning_effort, modelInfo.parameters)
        if (!Object.is(next, value.reasoning_effort)) {
            value.reasoning_effort = next
        }
    })
</script>

{#each sliderRows as row (row.key)}
{#if row.visible(modelInfo, value)}
{#if row.key === 'temperature'}
<span class="text-textcolor"><span id="{uid}-{row.id}">{sepLabelText(row.label, language)}</span> <Help key="tempature"/></span>
{:else}
<span id="{uid}-{row.id}" class="text-textcolor">{sepLabelText(row.label, language)}</span>
{/if}
<SliderInput min={row.min} max={row.max} marginBottom step={row.step} multiple={row.multiple} fixed={row.fixed} labelId="{uid}-{row.id}" label={sepLabelText(row.label, language)} bind:value={value[row.key]} memoryKey={value} disableable/>
{/if}
{/each}
<ClaudeThinkingSeparateParams bind:value={value} {paramKey} />
{#each segmentedRows as row (row.key)}
{#if row.visible(modelInfo, value)}
<span class="text-textcolor">{sepLabelText(row.label, language)}</span>
<SegmentedControl bind:value={value[row.key]} options={row.options(modelInfo).map((option) => ({ value: option.value, label: sepLabelText(option.label, language) }))} />
{/if}
{/each}
{#if withImportExport}
    <div class="flex">
        <button class="bg-selected text-textcolor ring-1 ring-borderc hover:ring-2 hover:ring-textcolor2 font-bold py-2 px-4 rounded" aria-label={language.export} onclick={() => {
            const json = JSON.stringify(value, null, 2)
            downloadFile(`parameters-${Date.now()}.json`, json)
        }}>
            <FileDownIcon aria-hidden="true" />
        </button>
        <button class="bg-selected text-textcolor ring-1 ring-borderc hover:ring-2 hover:ring-textcolor2 font-bold py-2 px-4 rounded ml-2" aria-label={language.import} onclick={async () => {
            const file = await selectSingleFile(['json'])
            if(!file){
                return
            }
            const fileText = await (new TextDecoder()).decode(file.data)
            try {
                const json = JSON.parse(fileText)

                value = json
            } catch (e) {
                alert(language.noData)
            }
        }}>
            <FileUpIcon aria-hidden="true" />
        </button>
    </div>
{/if}
