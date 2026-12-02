<script module lang="ts">
    import type { V1List } from '../../ts/studio/edit/triggerV1Specs'

    /** What a field writes: a row's own key, a key of one condition or effect, or the type of one (the whole template). */
    export type V1Target =
        | { kind: 'row'; field: 'comment' | 'type' }
        | { kind: 'element'; list: V1List; index: number; key: string }
        | { kind: 'elementType'; list: V1List; index: number }
</script>

<script lang="ts">
    import { language } from '../../lang'
    import { buildV1Array, buildV1Field, triggerRowRef, type TriggerOp, type TriggerRowRef } from '../../ts/studio/edit/triggerOps'
    import { displayText } from '../../ts/studio/edit/triggerV2Specs'
    import { v1AsConditions, v1AsEffects, v1ChangeType, v1SelectValue, v1SetField, type V1Field, type V1LabelKey } from '../../ts/studio/edit/triggerV1Specs'
    import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import { isSeamHoldable } from '../../ts/studio/scriptMode'
    import { ROW_JSON_LIMIT, clipText, clippedJson } from './StudioScriptsRows.svelte'

    // One inline field of the V1 editor. It shows the live value and writes it back as one builder step when the control
    // commits: a text control on blur or Enter (not while an IME composes), a select on change. Nothing is bound to the
    // stored data, and a key the user does not touch keeps its stored value. A text control takes its row ref when the
    // input starts (focus, or the first input after a refusal), renews it after a landed step and drops it after a
    // refusal and when the control loses focus, so the user's own landed edit never refuses the next one. A select
    // takes its ref at its change, so the user's own Undo while it holds focus never refuses the pick. The next value
    // is computed at commit from the live row, so a row changed since a text input started fails the anchor check.
    interface Props {
        field: V1Field
        target: V1Target
        // The row the field edits; its anchor is checked at every write.
        rowIndex: number
        // The live list, read at each use so a value is the live one and never a snapshot.
        readRows: () => readonly unknown[]
        editable: boolean
        run: (op: TriggerOp, options?: { reportStep?: boolean }) => StudioResult
    }

    let { field, target, rowIndex, readRows, editable, run }: Props = $props()

    // The select value of a stored value the options do not list; choosing it writes nothing.
    const OTHER = '\u0000other'

    const uid = $props.id()
    const labelId = `${uid}-label`
    const helpId = `${uid}-help`
    const fieldClass = 'min-h-11 w-full rounded-md border border-darkborderc bg-darkbg px-2 text-textcolor disabled:cursor-default disabled:opacity-50'

    const labelOf = (key: V1LabelKey): string => language[key]
    const helpText = $derived.by((): string => {
        if (field.help === undefined) return ''
        const text = (language.help as Record<string, string | undefined>)[field.help]
        return typeof text === 'string' ? text : ''
    })
    const fieldName = $derived(target.kind === 'row' ? target.field : target.kind === 'element' ? target.key : 'type')

    function liveValue(): unknown {
        const row: unknown = readRows()[rowIndex]
        if (!isSeamHoldable(row)) return undefined
        if (target.kind === 'row') return row[target.field]
        const list = row[target.list]
        const element: unknown = Array.isArray(list) ? list[target.index] : undefined
        if (!isSeamHoldable(element)) return undefined
        return element[target.kind === 'element' ? target.key : 'type']
    }

    const liveText = $derived(displayText(liveValue()))
    const optionValues = $derived((field.options ?? []).map((option) => option.value))
    const selected = $derived(v1SelectValue(liveValue(), optionValues))

    // The text of the extra option: empty for an absent or empty value, else the value said as another one.
    const otherLabel = $derived.by((): string => {
        const stored = liveValue()
        if (stored === undefined || stored === '') return ''
        return language.studioScriptsOtherType(typeof stored === 'string' ? clipText(stored, ROW_JSON_LIMIT) : clippedJson(stored).shown)
    })

    // ---------------------------------------------------------------- the write

    let ref: TriggerRowRef | null = null
    // An input event has happened since focus or the last commit.
    let dirty = false

    function take(): void {
        ref = triggerRowRef(readRows(), rowIndex)
    }

    // The op of one commit, with its list computed from the live row the ref names.
    function opFor(at: TriggerRowRef, value: string | number): TriggerOp | null {
        const t = target
        if (t.kind === 'row') return typeof value === 'string' ? buildV1Field(at, t.field, value) : null
        const row: unknown = readRows()[at.index]
        const list: unknown = isSeamHoldable(row) ? row[t.list] : undefined
        if (!Array.isArray(list)) return null
        const next = t.kind === 'element'
            ? v1SetField(list, t.index, t.key, value)
            : typeof value === 'string' ? v1ChangeType(list, t.index, t.list === 'conditions' ? 'condition' : 'effect', value) : null
        if (next === null) return null
        return buildV1Array(at, t.list, t.list === 'conditions' ? v1AsConditions(next) : v1AsEffects(next))
    }

    // True when the step landed or changed nothing; false when it was refused or could not be built. A landed step
    // renews the ref; a refusal drops it.
    function submit(value: string | number): boolean {
        const held = ref
        if (held === null) return false
        const op = opFor(held, value)
        if (op === null) {
            ref = null
            return false
        }
        const result = run(op)
        if (!result.ok) {
            ref = null
            return false
        }
        const landed = op.landed()
        if (landed !== null) ref = triggerRowRef(readRows(), landed)
        return true
    }

    // Empty or non-finite text writes nothing: classic writes null there, this editor leaves the stored number alone.
    function numberOf(text: string): number | null {
        if (text.trim() === '') return null
        const parsed = Number(text)
        return Number.isFinite(parsed) ? parsed : null
    }

    function commitText(control: HTMLInputElement | HTMLTextAreaElement): void {
        if (!dirty) return
        dirty = false
        const draft = control.value
        if (draft === liveText) return
        let value: string | number = draft
        if (field.kind === 'number') {
            const parsed = numberOf(draft)
            if (parsed === null) {
                control.value = liveText
                return
            }
            if (parsed === liveValue()) return
            value = parsed
        }
        if (!submit(value)) control.value = liveText
    }

    function onFocus(): void {
        take()
        dirty = false
    }

    function onInput(): void {
        if (ref === null) take()
        dirty = true
    }

    function onBlur(control: HTMLInputElement | HTMLTextAreaElement): void {
        commitText(control)
        ref = null
    }

    function onKey(event: KeyboardEvent): void {
        if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return
        event.preventDefault()
        commitText(event.currentTarget as HTMLInputElement)
    }

    function onChange(select: HTMLSelectElement): void {
        const chosen = select.value
        const restore = (): void => { select.value = selected ?? OTHER }
        if (chosen === OTHER || !optionValues.includes(chosen)) {
            restore()
            return
        }
        // The same entry again is no change; for a type select it would replace the element with a fresh template.
        if (chosen === selected) return
        // A select has no draft: the next value is computed from the live row at commit, so a ref taken here cannot carry
        // a stale value, and a ref held since focus would refuse the pick after the user's own undo.
        take()
        if (!submit(chosen)) restore()
    }
</script>

<div data-part="studio-scripts-field" data-field={fieldName} data-list={target.kind === 'row' ? undefined : target.list} data-index={target.kind === 'row' ? undefined : target.index} role={helpText === '' ? undefined : 'group'} aria-labelledby={helpText === '' ? undefined : labelId} aria-describedby={helpText === '' ? undefined : helpId} class="flex flex-col gap-1">
    <span id={labelId} class="block text-textcolor">{labelOf(field.labelKey)}</span>
    {#if field.kind === 'enum' && field.options !== undefined}
        <select aria-labelledby={labelId} class={fieldClass} value={selected ?? OTHER} disabled={!editable} onfocus={onFocus} onblur={() => { ref = null }} onchange={(event) => onChange(event.currentTarget)}>
            {#if selected === null}
                <option value={OTHER}>{otherLabel}</option>
            {/if}
            {#each field.options as option (option.value)}
                <option value={option.value}>{labelOf(option.labelKey)}</option>
            {/each}
        </select>
    {:else if field.kind === 'longText'}
        <textarea aria-labelledby={labelId} class="{fieldClass} min-h-20 py-1 font-mono" value={liveText} disabled={!editable} onfocus={onFocus} oninput={onInput} onblur={(event) => onBlur(event.currentTarget)}></textarea>
    {:else if field.kind === 'number'}
        <input type="text" inputmode="decimal" aria-labelledby={labelId} class={fieldClass} value={liveText} disabled={!editable} onfocus={onFocus} oninput={onInput} onblur={(event) => onBlur(event.currentTarget)} onkeydown={onKey} />
    {:else if field.kind === 'varName'}
        <input type="text" aria-labelledby={labelId} class={fieldClass} value={liveText} disabled={!editable} autocapitalize="off" autocomplete="off" spellcheck="false" onfocus={onFocus} oninput={onInput} onblur={(event) => onBlur(event.currentTarget)} onkeydown={onKey} />
    {:else}
        <input type="text" aria-labelledby={labelId} class={fieldClass} value={liveText} disabled={!editable} onfocus={onFocus} oninput={onInput} onblur={(event) => onBlur(event.currentTarget)} onkeydown={onKey} />
    {/if}
    {#if helpText !== ''}
        <p id={helpId} class="whitespace-pre-wrap break-words text-sm text-textcolor2">{helpText}</p>
    {/if}
</div>
