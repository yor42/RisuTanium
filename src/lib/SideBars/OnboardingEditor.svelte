<script lang="ts">
    import { ArrowDown, ArrowUp, EyeIcon, PlusIcon, TrashIcon, XIcon } from "@lucide/svelte";
    import { onDestroy, untrack } from "svelte";
    import { language } from "src/lang";
    import { DBState } from "src/ts/stores.svelte";
    import { markCharacterForSave } from "src/ts/storage/characterSaveMarks";
    import { canEditOnboarding, createOnboarding, createOnboardingQuestion } from "src/ts/onboarding";
    import Help from "../Others/Help.svelte";
    import OnboardingModal from "../Others/OnboardingModal.svelte";
    import CheckInput from "../UI/GUI/CheckInput.svelte";
    import TextInput from "../UI/GUI/TextInput.svelte";
    import TextAreaInput from "../UI/GUI/TextAreaInput.svelte";
    import SelectInput from "../UI/GUI/SelectInput.svelte";
    import OptionInput from "../UI/GUI/OptionInput.svelte";
    import SegmentedControl from "../UI/GUI/SegmentedControl.svelte";
    import Button from "../UI/GUI/Button.svelte";

    // `StudioOnboardingForm.svelte` is the Studio editor of the same shape: a control added here is added there.
    // The editor writes the character named by `chaId`, looked up on every render, never the selected one: the
    // Studio form can show a character other than the selected one.
    interface Props {
        chaId: string;
    }

    let { chaId }: Props = $props();

    const live = $derived(DBState.db.characters?.find((candidate) => candidate?.chaId === chaId));
    const char = $derived(canEditOnboarding(live) ? live : undefined);
    let showPreview = $state(false);

    const modeOptions = [
        { value: 'form', label: language.charOnboardingModeForm },
        { value: 'html', label: language.charOnboardingModeHTML },
    ];

    function moveQuestion(index: number, direction: -1 | 1) {
        const questions = char?.onboarding?.questions;
        if (!questions) {
            return;
        }
        const target = index + direction;
        if (target < 0 || target >= questions.length) {
            return;
        }
        const [question] = questions.splice(index, 1);
        questions.splice(target, 0, question);
    }

    // The edited character may not be the selected one, so the editor marks it explicitly, whatever other trackers
    // do. The comparison against the last seen content keeps mounting, a selection change and a slot replacement from
    // marking.
    let seen: string | null = null;
    function markIfChanged() {
        const current = DBState.db.characters?.find((candidate) => candidate?.chaId === chaId);
        if (!canEditOnboarding(current)) {
            return;
        }
        const now = JSON.stringify($state.snapshot(current.onboarding) ?? null);
        if (seen !== null && now !== seen) {
            markCharacterForSave(chaId);
        }
        seen = now;
    }

    $effect(() => {
        if (char) {
            JSON.stringify($state.snapshot(char.onboarding) ?? null);
        }
        untrack(markIfChanged);
    });

    onDestroy(markIfChanged);
</script>

{#if char}
    <span class="text-textcolor mt-4">{language.charOnboarding} <Help key="charOnboarding" /></span>
    <CheckInput
        check={!!char.onboarding?.enabled}
        name={language.charOnboardingEnable}
        onChange={(check) => {
            if (check && !char.onboarding) {
                char.onboarding = createOnboarding();
                return;
            }
            if (char.onboarding) {
                char.onboarding.enabled = check;
            }
        }}
    />

    {#if char.onboarding?.enabled}
        <div data-part="onboarding-editor" class="flex flex-col gap-2 mt-2 p-3 rounded-md border border-darkborderc risu-panel risu-onboarding">
            <div class="flex items-center gap-2 flex-wrap">
                <SegmentedControl bind:value={char.onboarding.mode} options={modeOptions} size="sm" />
                <div class="flex-1"></div>
                <Button size="sm" styled="outlined" onclick={() => { showPreview = true }}>
                    <span class="flex items-center gap-1.5"><EyeIcon size={14} aria-hidden="true" />{language.preview}</span>
                </Button>
            </div>

            <CheckInput bind:check={char.onboarding.floatingButton} name={language.charOnboardingFloatingButton} margin={false} />

            {#if char.onboarding.floatingButton}
                <span class="text-textcolor2 text-sm">{language.charOnboardingFloatingButtonHTML} <Help key="charOnboardingFloatingButtonHTML" /></span>
                <TextAreaInput highlight margin="none" autocomplete="off" bind:value={char.onboarding.floatingButtonHTML} />
            {/if}

            <span class="text-textcolor2 text-sm">{language.charOnboardingTitle}</span>
            <TextInput size="sm" fullwidth bind:value={char.onboarding.title} placeholder={char.name} />

            {#if char.onboarding.mode === 'html'}
                <CheckInput bind:check={char.onboarding.fullCustomHTML} name={language.charOnboardingFullCustomHTML} margin={false}>
                    <Help key="charOnboardingFullCustomHTML" />
                </CheckInput>
                <span class="text-textcolor2 text-sm">HTML <Help key="charOnboardingHTML" /></span>
                <TextAreaInput highlight margin="none" autocomplete="off" bind:value={char.onboarding.html} />
            {:else}
                <span class="text-textcolor2 text-sm">{language.description}</span>
                <TextAreaInput margin="none" autocomplete="off" bind:value={char.onboarding.description} />

                {#each char.onboarding.questions as question, i (question.id)}
                    <div class="flex flex-col gap-2 mt-2 p-3 rounded-md bg-darkbg border border-darkborderc risu-onboarding-question">
                        <div class="flex items-center gap-2">
                            <span class="text-xs font-medium uppercase tracking-wider text-textcolor2">{language.charOnboardingQuestion} {i + 1}</span>
                            <div class="flex-1"></div>
                            <button class="p-2 text-textcolor2 hover:text-textcolor transition-colors disabled:opacity-30" aria-label={language.charOnboardingMoveUp} disabled={i === 0} onclick={() => moveQuestion(i, -1)}>
                                <ArrowUp size={16} aria-hidden="true" />
                            </button>
                            <button class="p-2 text-textcolor2 hover:text-textcolor transition-colors disabled:opacity-30" aria-label={language.charOnboardingMoveDown} disabled={i === char.onboarding.questions.length - 1} onclick={() => moveQuestion(i, 1)}>
                                <ArrowDown size={16} aria-hidden="true" />
                            </button>
                            <button class="p-2 text-textcolor2 hover:text-draculared transition-colors" aria-label={language.charOnboardingRemoveQuestion} onclick={() => { char.onboarding?.questions.splice(i, 1) }}>
                                <TrashIcon size={16} aria-hidden="true" />
                            </button>
                        </div>

                        <TextInput size="sm" fullwidth bind:value={question.title} placeholder={language.charOnboardingQuestion} />
                        <TextInput size="sm" fullwidth bind:value={question.description} placeholder={language.description} />

                        <div class="flex gap-2 flex-wrap">
                            <div class="flex flex-col flex-1 min-w-32">
                                <span class="text-xs text-textcolor2 mb-1">{language.charOnboardingVarName}</span>
                                <TextInput size="sm" fullwidth bind:value={question.varName} placeholder="varname" />
                            </div>
                            <div class="flex flex-col flex-1 min-w-32">
                                <span class="text-xs text-textcolor2 mb-1">{language.type}</span>
                                <SelectInput size="sm" bind:value={question.type}>
                                    <OptionInput value="single">{language.charOnboardingTypeSingle}</OptionInput>
                                    <OptionInput value="multiple">{language.charOnboardingTypeMultiple}</OptionInput>
                                    <OptionInput value="text">{language.charOnboardingTypeText}</OptionInput>
                                </SelectInput>
                            </div>
                        </div>
                        {#if !question.varName}
                            <span class="text-xs text-draculared">{language.charOnboardingVarNameMissing}</span>
                        {/if}

                        {#if question.type === 'text'}
                            <TextInput size="sm" fullwidth bind:value={question.placeholder} placeholder={language.charOnboardingPlaceholder} />
                        {:else}
                            <div class="flex flex-col gap-1.5">
                                {#each question.options as option, j}
                                    <div class="flex items-center gap-2">
                                        <TextInput size="sm" className="flex-1 min-w-0" bind:value={option.label} placeholder={language.charOnboardingOptionLabel} />
                                        <TextInput size="sm" className="flex-1 min-w-0" bind:value={option.value} placeholder={option.label || language.charOnboardingOptionValue} />
                                        <button class="shrink-0 p-2 text-textcolor2 hover:text-draculared transition-colors" aria-label={language.charOnboardingRemoveOption} onclick={() => { question.options.splice(j, 1) }}>
                                            <XIcon size={16} aria-hidden="true" />
                                        </button>
                                    </div>
                                {/each}
                                <button class="self-start min-h-11 flex items-center gap-1 text-sm text-textcolor2 hover:text-textcolor transition-colors" onclick={() => { question.options.push({ label: '', value: '' }) }}>
                                    <PlusIcon size={14} aria-hidden="true" />{language.charOnboardingAddOption}
                                </button>
                            </div>
                        {/if}

                        <CheckInput bind:check={question.required} name={language.charOnboardingRequired} margin={false} />
                    </div>
                {/each}

                <button class="mt-2 min-h-11 flex items-center justify-center gap-1 w-full py-2 rounded-md border border-dashed border-darkborderc text-sm text-textcolor2 hover:text-textcolor hover:bg-selected transition-colors risu-icon-add" onclick={() => { char.onboarding?.questions.push(createOnboardingQuestion()) }}>
                    <PlusIcon size={16} aria-hidden="true" />{language.charOnboardingAddQuestion}
                </button>
            {/if}
        </div>
    {/if}

    {#if showPreview}
        <OnboardingModal preview previewChar={char} onclose={() => { showPreview = false }} />
    {/if}
{/if}
