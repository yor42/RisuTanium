<script lang="ts">
    import { language } from '../../lang'
    import { fillLang } from '../../lang/fill'
    import type { LongTextWritePort } from '../../ts/studio/longText/fieldWrite'
    import { OPERAND_TYPE_OPTIONS, TRUTHY_CONDITION, TRUTHY_TARGET_OPTIONS, displayText, fieldLabelText, type EffectField, type FieldOption } from '../../ts/studio/edit/triggerV2Specs'
    import { isSeamHoldable } from '../../ts/studio/scriptMode'
    import LongTextField from './LongTextField.svelte'
    import { ROW_JSON_LIMIT, clipText, clippedJson } from './StudioScriptsRows.svelte'

    // One field of the effect sheet over the sheet's draft (a plain copy of the effect, held as state). A field writes
    // its own key only on input or change: a key the user does not touch keeps its stored value and type, so a number,
    // an object or an unknown key survives a Save. Typing into a text-like field replaces the stored value with the
    // typed string, as classic's bound text input does. Every value reaches the page as text or as an input value.
    interface Props {
        field: EffectField
        draft: Record<string, unknown>
        editable: boolean
        // The live event list, for the event-name choices.
        readRows: () => readonly unknown[]
    }

    let { field, draft, editable, readRows }: Props = $props()

    // The select value of a stored value the options do not list; choosing it writes nothing.
    const OTHER = '\u0000other'

    const uid = $props.id()
    const labelId = `${uid}-label`
    const helpId = `${uid}-help`
    // The classic help string the spec names, said under the field; a key the language has no text for shows nothing.
    const helpText = $derived.by((): string => {
        if (field.help === undefined) return ''
        const text = (language.help as Record<string, string | undefined>)[field.help]
        return typeof text === 'string' ? text : ''
    })
    const labelOf = (key: FieldOption['labelKey']): string => fieldLabelText(language, key)
    const operandLabel = (): string => fillLang(language.triggerInputLabels.operandType, { label: labelOf(field.labelKey) })

    const fieldClass = 'min-h-11 w-full rounded-md border border-darkborderc bg-darkbg px-2 text-textcolor disabled:cursor-default disabled:opacity-50'

    // The stored value of `key` as the select value: the option it equals, else the extra option.
    function selectedOf(key: string, values: readonly string[]): string {
        const stored = draft[key]
        return typeof stored === 'string' && values.includes(stored) ? stored : OTHER
    }

    // The text of the extra option: empty for an absent or empty value, else the value said as another one.
    function otherLabel(key: string): string {
        const stored = draft[key]
        if (stored === undefined || stored === '') return ''
        return language.studioScriptsOtherType(typeof stored === 'string' ? clipText(stored, ROW_JSON_LIMIT) : clippedJson(stored).shown)
    }

    function chooseOption(key: string, value: string, also?: Readonly<Record<string, string>>): void {
        if (value === OTHER) return
        draft[key] = value
        if (also) for (const [other, patch] of Object.entries(also)) draft[other] = patch
    }

    // Rows 1..n of the live list: each holdable row with a string name is a choice, the unnamed one labelled as such.
    const events = $derived.by((): { value: string; label: string }[] => {
        const rows = readRows()
        const out: { value: string; label: string }[] = []
        for (let index = 1; index < rows.length; index++) {
            const row = rows[index]
            if (!isSeamHoldable(row) || typeof row.comment !== 'string') continue
            out.push({ value: row.comment, label: clipText(row.comment === '' ? language.sidebarUi.unnamedTrigger : row.comment, ROW_JSON_LIMIT) })
        }
        return out
    })

    const ports = new Map<string, LongTextWritePort>()
    // The draft port of one key: it reads what the field shows and writes into the draft only, so nothing reaches the
    // owner before Save.
    function portOf(key: string): LongTextWritePort {
        let port = ports.get(key)
        if (!port) {
            port = {
                read: () => displayText(draft[key]),
                write: (value) => { draft[key] = value; return { ok: true } },
                closeStep: () => {},
            }
            ports.set(key, port)
        }
        return port
    }

    function typeNumber(key: string, text: string): void {
        const parsed = Number(text)
        draft[key] = typeof draft[key] === 'number' && text.trim() !== '' && Number.isFinite(parsed) ? parsed : text
    }

    const truthy = $derived(draft.condition === TRUTHY_CONDITION)
</script>

{#snippet optionsOf(options: readonly FieldOption[], key: string)}
    {#if selectedOf(key, options.map((option) => option.value)) === OTHER}
        <option value={OTHER}>{otherLabel(key)}</option>
    {/if}
    {#each options as option (option.value)}
        <option value={option.value}>{labelOf(option.labelKey)}</option>
    {/each}
{/snippet}

{#snippet textBox(key: string, kind: 'text' | 'varName' | 'number')}
    {#if kind === 'varName'}
        <input type="text" aria-labelledby={labelId} class={fieldClass} value={displayText(draft[key])} disabled={!editable} autocapitalize="off" autocomplete="off" spellcheck="false" oninput={(event) => { draft[key] = event.currentTarget.value }} />
    {:else if kind === 'number'}
        <input type="text" inputmode="decimal" aria-labelledby={labelId} class={fieldClass} value={displayText(draft[key])} disabled={!editable} oninput={(event) => typeNumber(key, event.currentTarget.value)} />
    {:else}
        <input type="text" aria-labelledby={labelId} class={fieldClass} value={displayText(draft[key])} disabled={!editable} oninput={(event) => { draft[key] = event.currentTarget.value }} />
    {/if}
{/snippet}

{#snippet operandOf(key: string, typeKey: string, multiline: boolean, typeOptions: readonly FieldOption[] = OPERAND_TYPE_OPTIONS)}
    <select data-type-field={typeKey} aria-label={operandLabel()} class={fieldClass} value={selectedOf(typeKey, typeOptions.map((option) => option.value))} disabled={!editable} onchange={(event) => chooseOption(typeKey, event.currentTarget.value)}>
        {@render optionsOf(typeOptions, typeKey)}
    </select>
    {#if multiline}
        <LongTextField
            port={portOf(key)}
            part="studio-scripts-field-text"
            labelId={labelId}
            kind="advanced"
            mode="plain"
            cbsAssist={false}
            fieldClass={fieldClass}
            editable={editable}
            busy={false}
            onresult={() => {}}
        />
    {:else}
        {@render textBox(key, 'text')}
    {/if}
{/snippet}

<!-- One group holds the label, the controls (an operand has a select and a text control) and the help, so the help is
     described to every control of the field, including the long-text textarea that takes no description of its own. -->
<div data-part="studio-scripts-field" data-field={field.key} role={helpText === '' ? undefined : 'group'} aria-labelledby={helpText === '' ? undefined : labelId} aria-describedby={helpText === '' ? undefined : helpId} class="flex flex-col gap-1">
    <span id={labelId} class="block text-textcolor">{labelOf(field.labelKey)}</span>
    {#if field.kind === 'operand' && field.typeKey !== undefined}
        {@render operandOf(field.key, field.typeKey, field.multiline === true, field.typeOptions)}
    {:else if field.kind === 'ifTarget' && field.typeKey !== undefined}
        {#if truthy}
            <select aria-labelledby={labelId} class={fieldClass} value={selectedOf(field.key, TRUTHY_TARGET_OPTIONS.map((option) => option.value))} disabled={!editable} onchange={(event) => chooseOption(field.key, event.currentTarget.value)}>
                {@render optionsOf(TRUTHY_TARGET_OPTIONS, field.key)}
            </select>
        {:else}
            {@render operandOf(field.key, field.typeKey, false)}
        {/if}
    {:else if field.kind === 'enum' && field.options !== undefined}
        <select aria-labelledby={labelId} class={fieldClass} value={selectedOf(field.key, field.options.map((option) => option.value))} disabled={!editable} onchange={(event) => chooseOption(field.key, event.currentTarget.value, field.also?.[event.currentTarget.value])}>
            {@render optionsOf(field.options, field.key)}
        </select>
    {:else if field.kind === 'eventName'}
        <select aria-labelledby={labelId} class={fieldClass} value={selectedOf(field.key, events.map((event) => event.value))} disabled={!editable} onchange={(event) => chooseOption(field.key, event.currentTarget.value)}>
            {#if selectedOf(field.key, events.map((event) => event.value)) === OTHER}
                <option value={OTHER}>{otherLabel(field.key)}</option>
            {/if}
            {#each events as event, position (position)}
                <option value={event.value}>{event.label}</option>
            {/each}
        </select>
    {:else if field.kind === 'bool'}
        <input type="checkbox" aria-labelledby={labelId} class="min-h-11 min-w-11" checked={draft[field.key] === true} disabled={!editable} onchange={(event) => { draft[field.key] = event.currentTarget.checked }} />
    {:else if field.kind === 'longText'}
        <LongTextField
            port={portOf(field.key)}
            part="studio-scripts-field-text"
            labelId={labelId}
            kind="advanced"
            mode="plain"
            cbsAssist={false}
            fieldClass={fieldClass}
            editable={editable}
            busy={false}
            onresult={() => {}}
        />
    {:else if field.kind === 'varName' || field.kind === 'number'}
        {@render textBox(field.key, field.kind)}
    {:else}
        {@render textBox(field.key, 'text')}
    {/if}
    {#if helpText !== ''}
        <p id={helpId} class="whitespace-pre-wrap break-words text-sm text-textcolor2">{helpText}</p>
    {/if}
</div>
