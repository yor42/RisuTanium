<script lang="ts">
    import { untrack } from 'svelte'
    import { language } from 'src/lang'
    import { fillLang } from 'src/lang/fill'
    import { escapeForApproval } from 'src/ts/process/mcp/risuaccess/writeApproval'
    import type { IrisCardRead } from 'src/ts/iris/irisCardLive'
    import { IRIS_CARD_COLLAPSE_OVER } from 'src/ts/iris/irisCardClip'
    import type { IrisListCardRow, IrisListOp, IrisListPosition } from 'src/ts/iris/irisListKind'
    import { IRIS_SETTING_RULES, type IrisOwnedChange } from 'src/ts/iris/irisOwnedKind'
    import { settingBeforeText, settingLabels, settingValueText } from 'src/ts/iris/irisSettingText'
    import { createReview, markFullOpened, MODULE_BACKGROUND_PATH, needsReview, reviewReady, reviewTicked, reviewUnlocked, setTicked } from 'src/ts/iris/irisReview.svelte'
    import IrisListChangeRows from 'src/lib/Others/IrisListChangeRows.svelte'
    import IrisMarkupList from 'src/lib/Others/IrisMarkupList.svelte'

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
        | { kind: 'value', label: string, before: string, after: string, multiline: boolean, id: string, background: boolean }
        | { kind: 'module', text: string, lowLevel: string | null }
        | { kind: 'list', change: Extract<IrisOwnedChange, { kind: 'list' }> }
        | { kind: 'template', change: Extract<IrisOwnedChange, { kind: 'template' }> }

    const SETTING_LABELS = settingLabels()
    const modelNames = $derived(new Map(read.facts.map((fact) => [fact.id, fact.name])))
    const PERSONA_LABELS: Record<string, string> = { name: language.name, description: language.description, note: language.note }
    const MODULE_LABELS: Record<string, string> = {
        name: language.name,
        description: language.description,
        backgroundEmbedding: language.backgroundHTML,
        customModuleToggle: language.customPromptTemplateToggle,
    }
    const PRESET_LABELS: Record<string, string> = {
        name: language.name,
        temperature: language.temperature,
        maxContext: language.maxContextSize,
        maxResponse: language.maxResponseSize,
        frequencyPenalty: language.frequencyPenalty,
        PresensePenalty: language.presensePenalty,
        top_p: language.studioPresetTopP,
        top_k: language.studioPresetTopK,
        repetition_penalty: language.studioPresetRepetitionPenalty,
        min_p: language.studioPresetMinP,
        top_a: language.studioPresetTopA,
        mainPrompt: language.mainPrompt,
        jailbreak: language.jailbreakPrompt,
        globalNote: language.globalNote,
    }

    // The review record is made here, once, before any child reads it: never from a template or a derived. A card shows one
    // proposal for its whole life, so the first one is the one to record.
    untrack(() => {
        if (needsReview(read.proposal)) createReview(read.proposal)
    })

    let expanded = $state<Record<string, boolean>>({})

    // Text from the model or the stored data is shown with invisible and reordering characters made visible, as plain text only.
    function shown(value: string | number, multiline: boolean): string {
        const text = escapeForApproval(String(value), { singleLine: !multiline })
        return text === '' ? language.iris.proposalEmpty : text
    }

    function body(text: string, id: string): string {
        return text.length > IRIS_CARD_COLLAPSE_OVER && !expanded[id] ? `${text.slice(0, IRIS_CARD_COLLAPSE_OVER)}…` : text
    }

    function opWord(op: IrisListOp): string {
        switch (op) {
            case 'add': return language.iris.listOpAdd
            case 'change': return language.iris.listOpChange
            case 'delete': return language.iris.listOpDelete
            case 'move': return language.iris.listOpMove
        }
    }

    function places(row: IrisListCardRow): string {
        return [row.from, row.to].filter((place): place is IrisListPosition => place !== null).map((place) => fillLang(language.iris.listPosition, { n: place.n, total: place.total })).join(' → ')
    }

    function rowOf(change: IrisOwnedChange, moduleAt: number, at: number): Row {
        if (change.kind === 'scalar') {
            return { kind: 'value', label: SETTING_LABELS[change.path] ?? change.path, before: shown(settingBeforeText(change.path, change.before, modelNames), false), after: shown(settingValueText(change.path, change.after, modelNames), false), multiline: false, id: `${at}`, background: false }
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
        if (change.kind === 'list') {
            return { kind: 'list', change }
        }
        if (change.kind === 'template') {
            return { kind: 'template', change }
        }
        if (change.kind === 'field') {
            const labels = read.proposal.owner.k === 'preset' ? PRESET_LABELS : MODULE_LABELS
            const text = typeof change.after === 'string' && change.arg !== 'name'
            return { kind: 'value', label: labels[change.arg] ?? change.arg, before: change.before.had ? shown(change.before.value, text) : language.iris.proposalEmpty, after: shown(change.after, text), multiline: text, id: change.path, background: change.path === MODULE_BACKGROUND_PATH }
        }
        return { kind: 'value', label: PERSONA_LABELS[change.arg] ?? change.arg, before: shown(change.before, true), after: shown(change.after, true), multiline: true, id: `${at}`, background: false }
    }

    const rows = $derived.by((): Row[] => {
        let moduleAt = 0
        return read.proposal.changes.map((change, at) => {
            const row = rowOf(change, moduleAt, at)
            if (change.kind === 'module') {
                moduleAt++
            }
            return row
        })
    })

    const title = $derived.by((): string => {
        const name = escapeForApproval(read.proposal.ownerName, { singleLine: true })
        switch (read.proposal.owner.k) {
            case 'persona': return fillLang(language.iris.personaCardTitle, { name })
            case 'module': return fillLang(language.iris.moduleCardTitle, { name })
            case 'preset': return fillLang(language.iris.presetCardTitle, { name })
            case 'settings': return language.iris.settingsCardTitle
        }
    })

    // A new model sends the chats to its own provider, so the card says so.
    const changesModel = $derived(read.proposal.changes.some((change) => change.kind === 'scalar' && IRIS_SETTING_RULES[change.path]?.kind === 'model'))

    const reviewed = $derived(needsReview(read.proposal))
    // Every proposed background embedding text, one per line, as the list reads it.
    const backgroundText = $derived(
        read.proposal.changes
            .flatMap((change) => (change.kind === 'field' && change.path === MODULE_BACKGROUND_PATH ? [String(change.after)] : []))
            .join('\n'),
    )
    const hintId = $derived(`iris-background-hint-${read.proposal.id}`)

    function onTick(event: Event & { currentTarget: HTMLInputElement }): void {
        const input = event.currentTarget
        // A refused tick leaves the box as the record has it.
        setTicked(read.proposal, input.checked)
        input.checked = reviewTicked(read.proposal)
    }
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
        {:else if row.kind === 'list'}
            <IrisListChangeRows proposal={row.change.proposal} />
        {:else if row.kind === 'template'}
            {#each row.change.rows as item, itemAt (itemAt)}
                <div class="flex flex-col gap-1" data-part="utility-iris-card-owned-template" data-op={item.op}>
                    <div class="font-semibold break-words text-textcolor2">{fillLang(language.iris.listRow, { op: opWord(item.op), name: shown(item.header, false) })}</div>
                    {#if places(item) !== ''}
                        <div class="text-xs text-textcolor2">{places(item)}</div>
                    {/if}
                    {#each item.settings as setting, settingAt (settingAt)}
                        <div class="text-xs font-semibold text-textcolor2">{shown(setting.title, false)}</div>
                        {#each [{ id: `${at}-${itemAt}-${settingAt}-before`, text: setting.before, side: 'before' }, { id: `${at}-${itemAt}-${settingAt}-after`, text: setting.after, side: 'after' }] as side (side.id)}
                            {#if side.text !== null}
                                {@const text = shown(side.text, true)}
                                <div class="max-w-full break-words whitespace-pre-wrap {side.side === 'after' ? 'rounded-e-md border-s-4 border-borderc bg-bgcolor px-2 py-1 text-textcolor' : 'text-textcolor2'}"><span class="text-xs">{side.side === 'after' ? language.iris.proposalAfter : language.iris.proposalBefore}:</span> {body(text, side.id)}</div>
                                {#if text.length > IRIS_CARD_COLLAPSE_OVER}
                                    <button
                                        class="risu-focus-ring min-h-11 self-start rounded-lg px-2 text-xs text-textcolor2 underline"
                                        data-part="utility-iris-card-owned-toggle"
                                        data-side={side.side}
                                        onclick={() => { expanded[side.id] = !expanded[side.id] }}
                                    >{expanded[side.id] ? language.othersUi.showLess : language.othersUi.showMore}</button>
                                {/if}
                            {/if}
                        {/each}
                    {/each}
                </div>
            {/each}
        {:else}
            <div class="flex flex-col gap-1" data-part="utility-iris-card-owned-value">
                <div class="text-xs text-textcolor2">{row.label}</div>
                <div class="max-w-full break-words text-textcolor2 {row.multiline ? 'whitespace-pre-wrap' : ''}"><span class="text-xs">{language.iris.proposalBefore}:</span> {body(row.before, `${row.id}-before`)}</div>
                <div class="max-w-full break-words rounded-e-md border-s-4 border-borderc bg-bgcolor px-2 py-1 text-textcolor {row.multiline ? 'whitespace-pre-wrap' : ''}"><span class="text-xs">{language.iris.proposalAfter}:</span> {body(row.after, `${row.id}-after`)}</div>
                {#each [{ id: `${row.id}-before`, text: row.before, side: 'before' }, { id: `${row.id}-after`, text: row.after, side: 'after' }] as side (side.id)}
                    {#if side.text.length > IRIS_CARD_COLLAPSE_OVER}
                        <button
                            class="risu-focus-ring min-h-11 self-start rounded-lg px-2 text-xs text-textcolor2 underline"
                            data-part="utility-iris-card-owned-toggle"
                            data-side={side.side}
                            onclick={() => {
                                expanded[side.id] = !expanded[side.id]
                                if (expanded[side.id] && side.side === 'after' && row.background) markFullOpened(read.proposal, MODULE_BACKGROUND_PATH)
                            }}
                        >{expanded[side.id] ? language.othersUi.showLess : language.othersUi.showMore}</button>
                    {/if}
                {/each}
            </div>
        {/if}
    {/each}
    {#if changesModel}
        <div class="text-xs text-textcolor2 break-words" data-part="utility-iris-card-owned-model-note">{language.iris.settingsModelNote}</div>
    {/if}
    {#if reviewed}
        <IrisMarkupList text={backgroundText} kind="module" />
        <label class="flex min-h-11 items-center gap-2 text-sm text-textcolor" data-part="iris-background-confirm">
            <input
                type="checkbox"
                class="risu-focus-ring size-5 shrink-0"
                checked={reviewTicked(read.proposal)}
                disabled={!reviewUnlocked(read.proposal)}
                aria-describedby={reviewUnlocked(read.proposal) ? undefined : hintId}
                onchange={onTick}
            />
            <span>{language.iris.backgroundConfirm}</span>
        </label>
        {#if !reviewUnlocked(read.proposal)}
            <div class="text-xs text-textcolor2" id={hintId} data-part="iris-background-hint">{language.iris.backgroundConfirmLocked}</div>
        {/if}
    {/if}
    <div class="flex flex-wrap items-center gap-2">
        <button
            class="risu-focus-ring min-h-11 rounded-lg border border-borderc bg-selected px-4 text-sm font-medium risu-on-selected disabled:opacity-40"
            data-part="utility-iris-card-apply"
            disabled={running || applyingAny || busy || (reviewed && !reviewReady(read.proposal))}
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
