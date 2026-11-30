<script lang="ts">
    import { language } from '../../lang'
    import { CUSTOM_FLAG_ROWS, toggledFlags, type CustomFlagRow } from '../../ts/setting/customFlagBlocks'
    import { presetValueAllowed } from '../../ts/studio/edit/presetFields'
    import { presetStoredValue, readPresetField } from '../../ts/studio/edit/presetTarget'
    import { refusalTextOf } from '../../ts/studio/edit/studioToasts'
    import { isNumberList } from '../../ts/studio/history/fieldAccess'
    import type { OwnerHistoryService, StudioRefusal, StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import type { OwnerKey } from '../../ts/studio/history/ownerPhase'

    // The custom flag buttons of one preset, as whole-list steps of the preset owner. The list is read through the adapter
    // on every render and a toggle hands the service the whole new list, so one click is one undoable step. A stored entry
    // no button stands for is shown as a read-only chip and stays in the list through every toggle.
    interface Props {
        presetId: string
        owner: OwnerKey
        rows: readonly CustomFlagRow[]
        service: OwnerHistoryService | null
        editable: boolean
    }

    let { presetId, owner, rows, service, editable }: Props = $props()

    const BUTTON_CLASS = 'min-h-11 rounded-md border px-3 text-textcolor cursor-pointer disabled:opacity-50'
    const KNOWN = new Set<number>(CUSTOM_FLAG_ROWS.map((row) => row.flag))

    const read = $derived(readPresetField(presetId, 'presetCustomFlags'))
    const list = $derived(read.had === true && isNumberList(read.value) ? read.value : [])
    const foreign = $derived(read.had === 'foreign')
    const unknown = $derived(list.filter((entry) => !KNOWN.has(entry)))
    const locked = $derived(!service || !editable)

    let refusal = $state<StudioRefusal | null>(null)
    function noted(result: StudioResult): boolean {
        refusal = result.ok === false ? result.reason : null
        return result.ok
    }

    function toggle(flag: number): void {
        const current = readPresetField(presetId, 'presetCustomFlags')
        const live = current.had === true && isNumberList(current.value) ? current.value : []
        const next = toggledFlags(live, flag)
        if (!service || !editable || !presetValueAllowed('presetCustomFlags', next)) return
        if (noted(service.editField(owner, 'presetCustomFlags', next, { coalesceKey: null }))) service.closeOpenStep(owner)
    }
</script>

<div aria-busy={locked ? 'true' : undefined} class="flex flex-col gap-2">
    {#if foreign}
        <p data-part="studio-preset-ooba-foreign" class="text-sm text-textcolor2">{language.studioPresetOobaForeign(JSON.stringify(presetStoredValue(presetId, 'presetCustomFlags')))}</p>
    {/if}
    <div class="flex flex-wrap gap-2">
        {#each rows as row (row.flag)}
            {@const on = list.includes(row.flag)}
            <button
                type="button"
                data-part="studio-preset-custom-flag"
                data-flag={row.flag}
                aria-pressed={on}
                disabled={locked}
                class="{BUTTON_CLASS} {on ? 'border-selected bg-darkbutton' : 'border-darkborderc bg-transparent'}"
                onclick={() => toggle(row.flag)}
            >{row.name}</button>
        {/each}
    </div>
    {#each unknown as entry, index (index)}
        <span data-part="studio-preset-unknown-flag" class="text-sm text-textcolor2">{language.studioPresetUnknownValue(String(entry))}</span>
    {/each}
    {#if refusal}
        <p role="alert" data-part="studio-form-refusal" class="text-sm text-draculared">{refusalTextOf({ reason: refusal }, owner)}</p>
    {/if}
</div>
