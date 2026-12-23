<script lang="ts">
    import { language } from 'src/lang'
    import { fillLang } from 'src/lang/fill'
    import { escapeForApproval } from 'src/ts/process/mcp/risuaccess/writeApproval'
    import type { IrisCardRead } from 'src/ts/iris/irisCardLive'
    import type { IrisOwnedChange } from 'src/ts/iris/irisOwnedKind'

    type OwnedRead = Extract<IrisCardRead, { kind: 'live-owned' }>

    interface Props {
        read: OwnedRead
        /** Whether this card's Apply is in flight. */
        busy: boolean
        /** Whether any card's Apply is in flight. */
        applyingAny: boolean
        /** Whether a run of this conversation is in flight; Apply waits for it. */
        running: boolean
        onapply: () => void
        ondiscard: () => void
    }
    let { read, busy, applyingAny, running, onapply, ondiscard }: Props = $props()

    type Row =
        | { kind: 'value', label: string, before: string, after: string, multiline: boolean }
        | { kind: 'module', text: string, lowLevel: string | null }

    const SETTING_LABELS: Record<string, string> = {
        temperature: language.temperature,
        maxResponse: language.maxResponseSize,
        theme: language.theme,
        lineHeight: language.lineHeight,
    }
    const PERSONA_LABELS: Record<string, string> = { name: language.name, description: language.description, note: language.note }

    // Text from the model or the stored data is shown with invisible and reordering characters made visible, as plain text only.
    function shown(value: string | number, multiline: boolean): string {
        const text = escapeForApproval(String(value), { singleLine: !multiline })
        return text === '' ? language.iris.proposalEmpty : text
    }

    function rowOf(change: IrisOwnedChange, moduleAt: number): Row {
        if (change.kind === 'scalar') {
            return { kind: 'value', label: SETTING_LABELS[change.path] ?? change.path, before: change.before.had ? shown(change.before.value, false) : language.iris.proposalEmpty, after: shown(change.after, false), multiline: false }
        }
        if (change.kind === 'module') {
            const fact = read.facts[moduleAt]
            const name = escapeForApproval(fact?.name ?? '', { singleLine: true })
            return {
                kind: 'module',
                text: fillLang(change.after ? language.iris.settingsModuleOn : language.iris.settingsModuleOff, { name }),
                lowLevel: fact?.lowLevel === true ? fillLang(language.iris.settingsModuleLowLevelOn, { name }) : null,
            }
        }
        return { kind: 'value', label: PERSONA_LABELS[change.arg] ?? change.arg, before: shown(change.before, true), after: shown(change.after, true), multiline: true }
    }

    const rows = $derived.by((): Row[] => {
        let moduleAt = 0
        return read.proposal.changes.map((change) => {
            const row = rowOf(change, moduleAt)
            if (change.kind === 'module') {
                moduleAt++
            }
            return row
        })
    })

    const title = $derived(read.proposal.owner.k === 'persona'
        ? fillLang(language.iris.personaCardTitle, { name: escapeForApproval(read.proposal.ownerName, { singleLine: true }) })
        : language.iris.settingsCardTitle)
</script>

<div
    class="flex w-full max-w-full flex-col gap-2 rounded-xl border border-darkborderc bg-darkbg p-3 text-sm text-textcolor"
    data-part="utility-iris-card-owned"
>
    <div class="font-semibold break-words" data-part="utility-iris-card-owned-title">{title}</div>
    {#each rows as row, at (at)}
        {#if row.kind === 'module'}
            <div class="flex flex-col gap-1" data-part="utility-iris-card-owned-module">
                <div class="break-words">{row.text}</div>
                {#if row.lowLevel !== null}
                    <div class="text-xs text-textcolor2 break-words" data-part="utility-iris-card-owned-lowlevel">{row.lowLevel}</div>
                {/if}
            </div>
        {:else}
            <div class="flex flex-col gap-1" data-part="utility-iris-card-owned-value">
                <div class="text-xs text-textcolor2">{row.label}</div>
                <div class="max-w-full break-words text-textcolor2 {row.multiline ? 'whitespace-pre-wrap' : ''}"><span class="text-xs">{language.iris.proposalBefore}:</span> {row.before}</div>
                <div class="max-w-full break-words rounded-e-md border-s-4 border-borderc bg-bgcolor px-2 py-1 text-textcolor {row.multiline ? 'whitespace-pre-wrap' : ''}"><span class="text-xs">{language.iris.proposalAfter}:</span> {row.after}</div>
            </div>
        {/if}
    {/each}
    <div class="flex flex-wrap items-center gap-2">
        <button
            class="risu-focus-ring min-h-11 rounded-lg border border-borderc bg-selected px-4 text-sm font-medium risu-on-selected disabled:opacity-40"
            data-part="utility-iris-card-apply"
            disabled={running || applyingAny || busy}
            onclick={onapply}
        >{language.iris.proposalApply}</button>
        <button
            class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
            data-part="utility-iris-card-discard"
            disabled={running || busy}
            onclick={ondiscard}
        >{language.iris.proposalDiscard}</button>
    </div>
</div>
