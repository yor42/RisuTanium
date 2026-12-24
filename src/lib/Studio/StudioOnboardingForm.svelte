<script lang="ts">
    import { ArrowDown, ArrowUp, EyeIcon, PlusIcon, TrashIcon, XIcon } from '@lucide/svelte'
    import { onDestroy, untrack } from 'svelte'
    import { language } from '../../lang'
    import { canEditOnboarding } from '../../ts/onboarding'
    import { readStored } from '../../ts/studio/edit/moduleNamespaceNotes'
    import {
        buildAddOption,
        buildAddQuestion,
        buildMoveQuestion,
        buildOnboardingEnable,
        buildOnboardingText,
        buildOnboardingValue,
        buildOptionText,
        buildQuestionRequired,
        buildQuestionText,
        buildQuestionType,
        buildRemoveOption,
        buildRemoveQuestion,
        locateQuestion,
        type OnboardingBuilder,
        type OnboardingTextKey,
        type OptionSide,
        type QuestionRef,
        type QuestionTextField,
    } from '../../ts/studio/edit/onboardingOps'
    import { refusalText } from '../../ts/studio/edit/studioToasts'
    import type { StudioRefusal, StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import { characterOwnerKey } from '../../ts/studio/history/ownerPhase'
    import { beginOwnerVisit, ensureStudioHistory, getStudioHistoryService } from '../../ts/studio/history/studioHistoryService.svelte'
    import type { LongTextWritePort } from '../../ts/studio/longText/fieldWrite'
    import { DBState } from '../../ts/stores.svelte'
    import Help from '../Others/Help.svelte'
    import SegmentedControl from '../UI/GUI/SegmentedControl.svelte'
    import LongTextField from './LongTextField.svelte'
    import StudioOnboardingText from './StudioOnboardingText.svelte'

    // The onboarding of the character named by `chaId`, inside the Scripts kind. Every edit goes through the history
    // service, which writes the live character, marks it for saving and records the step. Every value is read from the
    // live character on each render and nothing is bound to it. A private or group character shows nothing.
    // The classic editor of the same shape is `OnboardingEditor.svelte`: a control added to one is added to the other.
    interface Props {
        chaId: string
    }

    let { chaId }: Props = $props()

    type Row = Record<string, unknown>
    // The id of a list element that is not an object: it names no row.
    const NOT_A_ROW = Symbol('not a row')

    const owner = characterOwnerKey(untrack(() => chaId))

    const service = $derived(getStudioHistoryService())
    $effect(() => {
        if (service) {
            untrack(() => beginOwnerVisit(owner))
        } else {
            ensureStudioHistory()
        }
    })

    const live = $derived.by(() => {
        const found = DBState.db.characters?.find((candidate) => candidate?.chaId === chaId)
        return canEditOnboarding(found) ? found : undefined
    })
    const view = $derived(service ? service.view(owner) : null)
    const editable = $derived(view?.editable === true)

    const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
    const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')

    const stored = (): Row | null => {
        const value: unknown = live?.onboarding
        return isRow(value) ? value : null
    }
    const onboarding = $derived(stored())
    const enabled = $derived(!!onboarding?.enabled)
    const htmlMode = $derived(onboarding?.mode === 'html')
    const floating = $derived(!!onboarding?.floatingButton)
    const questionList = (): unknown[] => {
        const list = stored()?.questions
        return Array.isArray(list) ? list : []
    }
    const questions = $derived(questionList())
    // A stored value that is not text reads as empty with a note; the first edit replaces it and undo puts it back.
    const titleRead = $derived(readStored(onboarding?.title, 'text'))
    const descriptionRead = $derived(readStored(onboarding?.description, 'text'))
    const htmlRead = $derived(readStored(onboarding?.html, 'text'))
    const floatingRead = $derived(readStored(onboarding?.floatingButtonHTML, 'text'))

    let refusal = $state<StudioRefusal | null>(null)
    function noted(result: StudioResult | null): boolean {
        if (result === null) return false
        refusal = result.ok === false ? result.reason : null
        return result.ok
    }
    const write = (build: OnboardingBuilder): StudioResult | null => (service && editable ? service.objEdit(owner, build) : null)
    const act = (build: OnboardingBuilder): boolean => noted(write(build))
    const closeStep = (): void => service?.closeOpenStep(owner)

    // A refused box goes back to the stored value.
    function onCheck(event: Event & { currentTarget: HTMLInputElement }, build: (on: boolean) => OnboardingBuilder, current: () => boolean): void {
        const box = event.currentTarget
        if (!act(build(box.checked))) box.checked = current()
    }

    function topPort(key: OnboardingTextKey): LongTextWritePort {
        return {
            read: () => {
                const record = stored()
                return record === null ? null : readStored(record[key], 'text').text
            },
            write: (value) => write(buildOnboardingText(key, value)),
            closeStep,
        }
    }
    const titlePort = topPort('title')
    const descriptionPort = topPort('description')
    const htmlPort = topPort('html')
    const floatingPort = topPort('floatingButtonHTML')

    // ---------------------------------------------------------------- questions

    const rowId = (question: unknown): unknown => (isRow(question) ? question.id : NOT_A_ROW)
    const isIdentified = (question: unknown): boolean => {
        const id = rowId(question)
        return typeof id === 'string' && id !== '' && questions.filter((other) => rowId(other) === id).length === 1
    }
    // A question with an id of its own keeps its row when it moves; any other is named by position and list length.
    const questionKey = (question: unknown, index: number): string => (isIdentified(question) ? `id:${rowId(question)}` : `at:${index}/${questions.length}`)
    const liveQuestion = (ref: QuestionRef): Row | null => {
        const list = questionList()
        const found = list[locateQuestion(list, ref)]
        return isRow(found) ? found : null
    }
    const optionsOf = (question: Row | null): unknown[] => {
        const options = question?.options
        return Array.isArray(options) ? options : []
    }
    // Absent reads as single choice; any other value the list does not offer selects a blank entry.
    const shownType = (type: unknown): string => {
        if (type === undefined) return 'single'
        return type === 'single' || type === 'multiple' || type === 'text' ? type : ''
    }

    function questionPort(ref: QuestionRef, field: QuestionTextField): LongTextWritePort {
        return {
            read: () => {
                const row = liveQuestion(ref)
                return row === null ? null : textOf(row[field])
            },
            write: (value) => write(buildQuestionText(ref, field, value)),
            closeStep,
        }
    }

    function optionPort(ref: QuestionRef, at: number, side: OptionSide): LongTextWritePort {
        return {
            read: () => {
                const option = optionsOf(liveQuestion(ref))[at]
                return isRow(option) ? textOf(option[side]) : null
            },
            write: (value) => write(buildOptionText(ref, at, side, value)),
            closeStep,
        }
    }

    // ---------------------------------------------------------------- preview

    // The preview pulls in the HTML parser, so it loads only when asked; a failed load leaves the form as it was.
    let PreviewModal = $state.raw<typeof import('../Others/OnboardingModal.svelte').default | null>(null)
    let showPreview = $state(false)
    async function openPreview(): Promise<void> {
        try {
            PreviewModal = (await import('../Others/OnboardingModal.svelte')).default
            showPreview = true
        } catch (error) {
            console.error('Onboarding preview failed to load', error)
        }
    }

    onDestroy(closeStep)

    const inputClass = 'min-h-11 w-full rounded-md border border-darkborderc bg-darkbg p-2 text-textcolor'
    const longClass = 'min-h-20 w-full rounded-md border border-darkborderc bg-darkbg p-2 text-textcolor'
    const iconClass = 'min-h-11 min-w-11 flex items-center justify-center text-textcolor2 hover:text-textcolor transition-colors disabled:opacity-30'
</script>

{#snippet foreignNote(foreign: string | null)}
    {#if foreign !== null}
        <p data-part="studio-field-note" class="text-sm text-textcolor2">{language.studioModAdvValueForeign(foreign)}</p>
    {/if}
{/snippet}

{#if live && view?.restricted !== true}
    <section data-part="studio-char-onboarding-form" data-phase={view?.phase ?? 'unused'} class="mx-auto flex w-full max-w-3xl flex-col gap-2 mt-4" aria-busy={editable ? undefined : 'true'}>
        <span class="text-textcolor">{language.charOnboarding} <Help key="charOnboarding" /></span>
        <label class="flex min-h-11 items-center gap-2">
            <input
                type="checkbox"
                data-part="studio-onboarding-enable"
                aria-label={language.charOnboardingEnable}
                disabled={!editable}
                checked={enabled}
                onchange={(event) => onCheck(event, buildOnboardingEnable, () => !!stored()?.enabled)}
            />
            <span>{language.charOnboardingEnable}</span>
        </label>

        {#if enabled && onboarding}
            <div data-part="studio-onboarding-editor" class="flex flex-col gap-2 p-3 rounded-md border border-darkborderc risu-panel risu-onboarding">
                <div class="flex items-center gap-2 flex-wrap">
                    <div data-part="studio-onboarding-mode" role="group" aria-label={language.studioOnboardingFieldMode}>
                        <SegmentedControl
                            options={[
                                { value: 'form', label: language.charOnboardingModeForm, disabled: !editable },
                                { value: 'html', label: language.charOnboardingModeHTML, disabled: !editable },
                            ]}
                            bind:value={() => textOf(onboarding.mode), (value) => { act(buildOnboardingValue('mode', String(value))) }}
                            size="sm"
                        />
                    </div>
                    <div class="flex-1"></div>
                    <button type="button" data-part="studio-onboarding-preview" class="min-h-11 flex items-center gap-1.5 rounded-md border border-darkborderc px-3 text-sm hover:bg-selected cursor-pointer" onclick={openPreview}>
                        <EyeIcon size={14} aria-hidden="true" />{language.preview}
                    </button>
                </div>

                <label class="flex min-h-11 items-center gap-2">
                    <input
                        type="checkbox"
                        data-part="studio-onboarding-floating"
                        aria-label={language.charOnboardingFloatingButton}
                        disabled={!editable}
                        checked={floating}
                        onchange={(event) => onCheck(event, (on) => buildOnboardingValue('floatingButton', on), () => !!stored()?.floatingButton)}
                    />
                    <span>{language.charOnboardingFloatingButton}</span>
                </label>

                {#if floating}
                    <span class="text-textcolor2 text-sm">{language.charOnboardingFloatingButtonHTML} <Help key="charOnboardingFloatingButtonHTML" /></span>
                    <LongTextField
                        port={floatingPort}
                        part="studio-onboarding-floating-html"
                        ariaLabel={language.charOnboardingFloatingButtonHTML}
                        kind="advanced"
                        mode="html+cbs"
                        ownerLabel={live.name}
                        {editable}
                        cbsAssist={false}
                        busy={!editable}
                        fieldClass={longClass}
                        onresult={noted}
                    />
                    {@render foreignNote(floatingRead.foreign)}
                {/if}

                <span class="text-textcolor2 text-sm">{language.charOnboardingTitle}</span>
                <StudioOnboardingText
                    port={titlePort}
                    part="studio-onboarding-title"
                    ariaLabel={language.charOnboardingTitle}
                    placeholder={live.name}
                    {editable}
                    className={inputClass}
                    onresult={noted}
                />
                {@render foreignNote(titleRead.foreign)}

                {#if htmlMode}
                    <div class="flex items-center gap-2">
                        <label class="flex min-h-11 items-center gap-2">
                            <input
                                type="checkbox"
                                data-part="studio-onboarding-full-custom"
                                aria-label={language.charOnboardingFullCustomHTML}
                                disabled={!editable}
                                checked={!!onboarding.fullCustomHTML}
                                onchange={(event) => onCheck(event, (on) => buildOnboardingValue('fullCustomHTML', on), () => !!stored()?.fullCustomHTML)}
                            />
                            <span>{language.charOnboardingFullCustomHTML}</span>
                        </label>
                        <Help key="charOnboardingFullCustomHTML" />
                    </div>
                    <span class="text-textcolor2 text-sm">HTML <Help key="charOnboardingHTML" /></span>
                    <LongTextField
                        port={htmlPort}
                        part="studio-onboarding-html"
                        ariaLabel="HTML"
                        kind="advanced"
                        mode="html+cbs"
                        ownerLabel={live.name}
                        {editable}
                        cbsAssist={false}
                        busy={!editable}
                        fieldClass={longClass}
                        onresult={noted}
                    />
                    {@render foreignNote(htmlRead.foreign)}
                {:else}
                    <span class="text-textcolor2 text-sm">{language.description}</span>
                    <LongTextField
                        port={descriptionPort}
                        part="studio-onboarding-description"
                        ariaLabel={language.description}
                        kind="advanced"
                        mode="plain"
                        ownerLabel={live.name}
                        {editable}
                        cbsAssist={false}
                        busy={!editable}
                        fieldClass={longClass}
                        onresult={noted}
                    />
                    {@render foreignNote(descriptionRead.foreign)}

                    {#each questions as question, i (questionKey(question, i))}
                        {@const row = isRow(question) ? question : {}}
                        {@const ref = { index: i, id: rowId(question) }}
                        <!-- Computed at each read, never stored: a field that loses focus while its row is being removed must see the changed list. -->
                        {@const size = () => (isIdentified(question) ? '' : questionList().length)}
                        <div data-part="studio-onboarding-question" class="flex flex-col gap-2 mt-2 p-3 rounded-md bg-darkbg border border-darkborderc risu-onboarding-question">
                            <div class="flex items-center gap-2">
                                <span class="text-xs font-medium uppercase tracking-wider text-textcolor2">{language.charOnboardingQuestion} {i + 1}</span>
                                <div class="flex-1"></div>
                                <button type="button" data-part="studio-onboarding-question-up" class={iconClass} aria-label={language.charOnboardingMoveUp} disabled={!editable || i === 0} onclick={() => { act(buildMoveQuestion(ref, -1)) }}>
                                    <ArrowUp size={16} aria-hidden="true" />
                                </button>
                                <button type="button" data-part="studio-onboarding-question-down" class={iconClass} aria-label={language.charOnboardingMoveDown} disabled={!editable || i === questions.length - 1} onclick={() => { act(buildMoveQuestion(ref, 1)) }}>
                                    <ArrowDown size={16} aria-hidden="true" />
                                </button>
                                <button type="button" data-part="studio-onboarding-question-remove" class="{iconClass} hover:text-draculared" aria-label={language.charOnboardingRemoveQuestion} disabled={!editable} onclick={() => { act(buildRemoveQuestion(ref)) }}>
                                    <TrashIcon size={16} aria-hidden="true" />
                                </button>
                            </div>

                            <StudioOnboardingText
                                port={questionPort(ref, 'title')}
                                part="studio-onboarding-question-title"
                                ariaLabel={language.charOnboardingQuestion}
                                placeholder={language.charOnboardingQuestion}
                                {editable}
                                className={inputClass}
                                {size}
                                onresult={noted}
                            />
                            <StudioOnboardingText
                                port={questionPort(ref, 'description')}
                                part="studio-onboarding-question-description"
                                ariaLabel={language.description}
                                placeholder={language.description}
                                {editable}
                                className={inputClass}
                                {size}
                                onresult={noted}
                            />

                            <div class="flex gap-2 flex-wrap">
                                <div class="flex flex-col flex-1 min-w-32">
                                    <span class="text-xs text-textcolor2 mb-1">{language.charOnboardingVarName}</span>
                                    <StudioOnboardingText
                                        port={questionPort(ref, 'varName')}
                                        part="studio-onboarding-varname"
                                        ariaLabel={language.charOnboardingVarName}
                                        placeholder="varname"
                                        {editable}
                                        className={inputClass}
                                        {size}
                                        onresult={noted}
                                    />
                                </div>
                                <div class="flex flex-col flex-1 min-w-32">
                                    <span class="text-xs text-textcolor2 mb-1">{language.type}</span>
                                    <select
                                        data-part="studio-onboarding-type"
                                        class={inputClass}
                                        aria-label={language.type}
                                        disabled={!editable}
                                        value={shownType(row.type)}
                                        onchange={(event) => {
                                            const select = event.currentTarget
                                            if (!act(buildQuestionType(ref, select.value))) select.value = shownType(liveQuestion(ref)?.type)
                                        }}
                                    >
                                        {#if shownType(row.type) === ''}
                                            <option value=""></option>
                                        {/if}
                                        <option value="single">{language.charOnboardingTypeSingle}</option>
                                        <option value="multiple">{language.charOnboardingTypeMultiple}</option>
                                        <option value="text">{language.charOnboardingTypeText}</option>
                                    </select>
                                </div>
                            </div>
                            {#if !row.varName}
                                <span data-part="studio-onboarding-varname-missing" class="text-xs text-draculared">{language.charOnboardingVarNameMissing}</span>
                            {/if}

                            {#if row.type === 'text'}
                                <StudioOnboardingText
                                    port={questionPort(ref, 'placeholder')}
                                    part="studio-onboarding-answer-placeholder"
                                    ariaLabel={language.charOnboardingPlaceholder}
                                    placeholder={language.charOnboardingPlaceholder}
                                    {editable}
                                    className={inputClass}
                                    {size}
                                    onresult={noted}
                                />
                            {:else}
                                {@const options = optionsOf(row)}
                                <div class="flex flex-col gap-1.5">
                                    {#each options as option, j (`${j}/${options.length}`)}
                                        {@const entry = isRow(option) ? option : {}}
                                        {@const optionCount = () => optionsOf(liveQuestion(ref)).length}
                                        {@const optionPosition = () => `${size()}/${optionCount()}`}
                                        <div class="flex items-center gap-2">
                                            <StudioOnboardingText
                                                port={optionPort(ref, j, 'label')}
                                                part="studio-onboarding-option-label"
                                                ariaLabel={language.charOnboardingOptionLabel}
                                                placeholder={language.charOnboardingOptionLabel}
                                                {editable}
                                                className="{inputClass} flex-1 min-w-0"
                                                size={optionPosition}
                                                onresult={noted}
                                            />
                                            <StudioOnboardingText
                                                port={optionPort(ref, j, 'value')}
                                                part="studio-onboarding-option-value"
                                                ariaLabel={language.charOnboardingOptionValue}
                                                placeholder={textOf(entry.label) || language.charOnboardingOptionValue}
                                                {editable}
                                                className="{inputClass} flex-1 min-w-0"
                                                size={optionPosition}
                                                onresult={noted}
                                            />
                                            <button type="button" data-part="studio-onboarding-option-remove" class="{iconClass} shrink-0 hover:text-draculared" aria-label={language.charOnboardingRemoveOption} disabled={!editable} onclick={() => { act(buildRemoveOption(ref, j)) }}>
                                                <XIcon size={16} aria-hidden="true" />
                                            </button>
                                        </div>
                                    {/each}
                                    <button type="button" data-part="studio-onboarding-option-add" class="self-start min-h-11 flex items-center gap-1 text-sm text-textcolor2 hover:text-textcolor transition-colors" disabled={!editable} onclick={() => { act(buildAddOption(ref)) }}>
                                        <PlusIcon size={14} aria-hidden="true" />{language.charOnboardingAddOption}
                                    </button>
                                </div>
                            {/if}

                            <label class="flex min-h-11 items-center gap-2">
                                <input
                                    type="checkbox"
                                    data-part="studio-onboarding-required"
                                    aria-label={language.charOnboardingRequired}
                                    disabled={!editable}
                                    checked={!!row.required}
                                    onchange={(event) => onCheck(event, (on) => buildQuestionRequired(ref, on), () => !!liveQuestion(ref)?.required)}
                                />
                                <span>{language.charOnboardingRequired}</span>
                            </label>
                        </div>
                    {/each}

                    <button type="button" data-part="studio-onboarding-question-add" class="mt-2 min-h-11 flex items-center justify-center gap-1 w-full py-2 rounded-md border border-dashed border-darkborderc text-sm text-textcolor2 hover:text-textcolor hover:bg-selected transition-colors risu-icon-add" disabled={!editable} onclick={() => { act(buildAddQuestion()) }}>
                        <PlusIcon size={16} aria-hidden="true" />{language.charOnboardingAddQuestion}
                    </button>
                {/if}
            </div>
        {/if}

        {#if showPreview && PreviewModal}
            <PreviewModal preview previewChar={live} onclose={() => { showPreview = false }} />
        {/if}
        {#if refusal}
            <p role="alert" data-part="studio-form-refusal" class="text-sm text-draculared">{refusalText(refusal)}</p>
        {/if}
    </section>
{/if}
