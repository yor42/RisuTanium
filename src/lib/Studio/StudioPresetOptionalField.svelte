<script lang="ts">
    import { onDestroy, onMount } from 'svelte'
    import { language } from '../../lang'
    import { optionalOnValue, type OptionalKind } from '../../ts/setting/oobaBlocks'
    import { presetValueAllowed, type PresetPath } from '../../ts/studio/edit/presetFields'
    import { readPresetField } from '../../ts/studio/edit/presetTarget'
    import type { OwnerHistoryService, StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import type { OwnerKey } from '../../ts/studio/history/ownerPhase'
    import { registerStudioField } from '../../ts/studio/fieldFlush'
    import { createCompositionGate } from '../../ts/studio/toggleBuilderModel'
    import NumberInput from '../UI/GUI/NumberInput.svelte'

    // One optional Ooba argument of a preset: a switch and the value it holds. Off is the stored `null` classic writes
    // (or a missing key), which the request leaves out. Switching on writes the kind's starting value (0, false, ''),
    // switching off writes `null` as one step of its own, so an undo puts the previous value back exactly. A stored value
    // of another type shows as on with its JSON and is changed only by the switch.
    interface Props {
        presetId: string
        owner: OwnerKey
        path: PresetPath
        kind: OptionalKind
        label: string
        // The focus target the history reveal scrolls to; the switch carries it.
        part: string
        service: OwnerHistoryService | null
        editable: boolean
        onresult: (result: StudioResult | null) => void
    }

    let { presetId, owner, path, kind, label, part, service, editable, onresult }: Props = $props()

    const idBase = $props.id()
    const LINE_CLASS = 'min-h-11 w-full rounded-md border border-darkborderc bg-darkbg p-2 text-textcolor'
    const BUTTON_CLASS = 'min-h-11 flex-1 border border-darkborderc px-2'

    const read = $derived(readPresetField(presetId, path))
    const foreign = $derived(read.had === 'foreign')
    const off = $derived(!read.had || (read.had === 'foreign' && read.value === null))
    const textValue = $derived(read.had === true && typeof read.value === 'string' ? read.value : '')
    const numberValue = $derived(read.had === true && typeof read.value === 'number' ? read.value : undefined)
    const boolValue = $derived(read.had === true && read.value === true)
    const foreignText = $derived(read.had === 'foreign' ? JSON.stringify(read.value) : '')

    function settle(result: StudioResult | null, discrete: boolean): void {
        onresult(result)
        if (discrete && result?.ok === true) service?.closeOpenStep(owner)
    }

    function toggle(): void {
        if (!service || !editable) return
        if (!off) {
            settle(service.setNull(owner, path), true)
            return
        }
        const start = optionalOnValue(kind)
        if (!presetValueAllowed(path, start)) return
        settle(typeof start === 'string' ? service.editText(owner, path, start, 'single') : service.editValue(owner, path, start), true)
    }

    function writeText(value: string): void {
        if (!service || !editable || !presetValueAllowed(path, value)) return
        settle(service.editText(owner, path, value, 'typing'), false)
    }

    function writeNumber(value: number): void {
        if (!Number.isFinite(value) || !service || !editable || !presetValueAllowed(path, value)) return
        settle(service.editValue(owner, path, value, { coalesce: true }), false)
    }

    function writeBool(value: boolean): void {
        if (!service || !editable || !presetValueAllowed(path, value)) return
        settle(service.editValue(owner, path, value), true)
    }

    // The text value writes through a composition gate: nothing is written while an IME composes.
    const gate = createCompositionGate(writeText)
    onMount(() => registerStudioField(() => gate.flush()))
    onDestroy(() => {
        const closing = service
        queueMicrotask(() => {
            try {
                gate.flush()
                closing?.closeOpenStep(owner)
            } catch (error) {
                console.error('Studio optional field flush failed', error)
            }
        })
    })
    function onTextInput(event: Event & { currentTarget: HTMLInputElement }): void {
        gate.input(event.currentTarget.value, event instanceof InputEvent && event.isComposing)
    }
    function onTextBlur(): void {
        gate.flush()
        service?.closeOpenStep(owner)
    }
    function onNumberSettled(event: Event & { currentTarget: HTMLInputElement }): void {
        service?.closeOpenStep(owner)
        event.currentTarget.value = numberValue === undefined ? '' : String(numberValue)
    }
</script>

<div data-path={path} class="flex flex-col gap-1">
    <div class="flex items-center gap-2">
        <label class="flex min-h-11 items-center gap-2">
            <input
                type="checkbox"
                data-part={part}
                disabled={!editable}
                aria-busy={editable ? undefined : 'true'}
                checked={!off}
                onchange={toggle}
            />
            <span id="{idBase}-label" class="font-bold">{label}</span>
        </label>
    </div>
    {#if off}
        <input type="text" data-part="studio-preset-optional-off" aria-labelledby="{idBase}-label" class={LINE_CLASS} value={language.uiCommon.usingDefault} disabled />
    {:else if foreign}
        <input type="text" data-part="studio-preset-optional-foreign" aria-labelledby="{idBase}-label" class={LINE_CLASS} value={foreignText} disabled />
    {:else if kind === 'text'}
        <input
            type="text"
            data-part="studio-preset-optional-value"
            aria-labelledby="{idBase}-label"
            class={LINE_CLASS}
            readonly={!editable}
            value={textValue}
            oninput={onTextInput}
            oncompositionstart={() => gate.start()}
            oncompositionend={(event) => { gate.end(event.currentTarget.value) }}
            onblur={onTextBlur}
        />
    {:else if kind === 'number'}
        <div data-part="studio-preset-optional-value">
            <NumberInput
                id="{idBase}-value"
                size="md"
                fullwidth
                disabled={!editable}
                bind:value={() => numberValue, writeNumber}
                onChange={onNumberSettled}
            />
        </div>
    {:else}
        <div data-part="studio-preset-optional-value" role="group" aria-labelledby="{idBase}-label" class="flex">
            <button type="button" class={BUTTON_CLASS} class:text-textcolor2={!boolValue} disabled={!editable} aria-pressed={boolValue} onclick={() => writeBool(true)}>{language.uiCommon.trueLabel}</button>
            <button type="button" class={BUTTON_CLASS} class:text-textcolor2={boolValue} disabled={!editable} aria-pressed={!boolValue} onclick={() => writeBool(false)}>{language.uiCommon.falseLabel}</button>
        </div>
    {/if}
</div>
