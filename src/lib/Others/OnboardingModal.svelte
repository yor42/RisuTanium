<script lang="ts">
    import { CheckIcon, CompassIcon, XIcon } from "@lucide/svelte";
    import { tick, untrack } from "svelte";
    import { get } from "svelte/store";
    import { language } from "src/lang";
    import { DBState, ReloadGUIPointer, selectedCharID } from "src/ts/stores.svelte";
    import { ColorSchemeTypeStore } from "src/ts/gui/colorscheme";
    import type { character, Chat, OnboardingQuestion } from "src/ts/storage/database.svelte";
    import {
        getActiveOnboarding,
        getOptionValue,
        isQuestionAnswered,
        onboardingActionAttr,
        onboardingChatReady,
        onboardingVarModeAttr,
        onboardingVarNameAttr,
        onboardingVarValueAttr,
        parseMultipleValue,
        toggleMultipleValue,
    } from "src/ts/onboarding";
    import {
        applyOnboardingAnswers,
        beginHtmlVarSession,
        finishHtmlSession,
        readFormAnswers,
        readOnboardingVar,
        restoreHtmlVars,
        skipHtmlSession,
        writeHtmlVar,
        type HtmlVarSession,
    } from "src/ts/onboardingChat";
    import { closeOnboardingModal, onboardingModalTarget } from "src/ts/onboardingModal.svelte";
    import { createCoalescedRender } from "src/ts/onboardingRender";
    import { redrawGuiSoft } from "src/ts/process/softRedraw";
    import { parseOnboardingHTML } from "src/ts/parser/parser.svelte";
    import { backCloseHandler, registerBackHandler } from "src/ts/backHandlers";
    import { keyEventBlocked } from "src/ts/keyEventBlocked";
    import Button from "../UI/GUI/Button.svelte";
    import TextInput from "../UI/GUI/TextInput.svelte";

    interface Props {
        /** Shows the creator's draft without touching any chat. */
        preview?: boolean;
        /** The character whose draft is previewed; read only in preview. */
        previewChar?: character;
        onclose?: () => void;
    }

    let { preview = false, previewChar, onclose }: Props = $props();

    // The mode is fixed for the life of a mount.
    const isPreview = untrack(() => preview);

    // The character and chat are bound once, at mount, to the ones the user tapped (else the selection then). A later
    // selection change never re-binds them: the watcher below closes the layer instead.
    function resolveBinding(): { char: character | undefined, chat: Chat | undefined } {
        if (isPreview) {
            return { char: undefined, chat: undefined };
        }
        const target = onboardingModalTarget();
        if (target) {
            const found = DBState.db.characters.find((candidate) => candidate?.chaId === target.chaId);
            return { char: found && found.type !== 'group' ? found : undefined, chat: target.chat };
        }
        const selected = DBState.db.characters[get(selectedCharID)];
        if (!selected || selected.type === 'group') {
            return { char: undefined, chat: undefined };
        }
        return { char: selected, chat: selected.chats?.[selected.chatPage] };
    }
    const binding = untrack(resolveBinding);
    const openChar = binding.char;
    const openChat = binding.chat;

    const char = $derived(isPreview ? previewChar : openChar);
    const onboarding = $derived(isPreview ? previewChar?.onboarding : getActiveOnboarding(openChar));
    const questions = $derived(onboarding?.questions?.filter((q) => q.varName) ?? []);
    const fullCustom = $derived(onboarding?.mode === 'html' && !!onboarding?.fullCustomHTML);
    // A chat whose first message is a cold-storage pointer holds stub variables: nothing renders or writes until the load.
    const ready = $derived(isPreview || onboardingChatReady(openChat));

    // Form answers are staged here and only written to the chat on Done, so Skip leaves the chat untouched.
    let answers: Record<string, string> = $state({});
    let renderedHTML = $state('');
    let renderFailed = $state(false);
    let htmlContainer: HTMLDivElement | undefined = $state();
    let scrollContainer: HTMLDivElement | undefined = $state();
    let showRequiredError = $state(false);
    let hasCustomCloseAction = $state(false);
    let closed = $state(false);
    let renderSeq = 0;

    // HTML variable session on the chat bound at mount; started at most once, when that chat's variables are real.
    let session: HtmlVarSession | null = null;
    let sessionStarted = false;

    const missingRequired = $derived(
        onboarding?.mode === 'form' && questions.some((q) => q.required && !isQuestionAnswered(q, answers))
    );

    const renderer = createCoalescedRender({ run: renderHTML });
    // Redraws the chat behind an open HTML layer as its choices write variables. Every exit that restores or keeps
    // written variables calls bump(), so a refresh dropped by dispose never leaves the chat showing old values.
    const chatRefresh = createCoalescedRender({ run: refreshChatBehind, minIntervalMs: 250 });

    function refreshChatBehind() {
        if (closed || !onboardingChatReady(openChat)) {
            return;
        }
        redrawGuiSoft();
    }

    // Only a live session writes variables: preview and a chat that is not loaded have none.
    function requestChatRefresh() {
        if (!isPreview && session) {
            chatRefresh.request();
        }
    }

    function bump() {
        ReloadGUIPointer.update((value) => value + 1);
    }

    function leave() {
        renderer.dispose();
        chatRefresh.dispose();
        if (onclose) {
            onclose();
            return;
        }
        closeOnboardingModal();
    }

    // Close without Done: puts back the variables this layer wrote. One refresh only when something was put back.
    function close() {
        if (closed) {
            return;
        }
        closed = true;
        if (!isPreview && session && restoreHtmlVars(session)) {
            bump();
        }
        leave();
    }

    function skip() {
        if (closed || !ready) {
            return;
        }
        closed = true;
        if (!isPreview && openChat) {
            if (session) {
                skipHtmlSession(session);
            } else {
                openChat.onboardingDone = true;
            }
            bump();
        }
        leave();
    }

    function finish() {
        if (closed || !ready) {
            return;
        }
        if (missingRequired) {
            showRequiredError = true;
            return;
        }
        closed = true;
        if (!isPreview && openChat) {
            if (onboarding?.mode === 'html') {
                if (session) {
                    finishHtmlSession(session);
                } else {
                    openChat.onboardingDone = true;
                }
            } else {
                applyOnboardingAnswers(openChat, $state.snapshot(answers));
            }
            bump();
        }
        leave();
    }

    $effect(() => {
        if (isPreview) {
            return;
        }
        if (!onboardingChatReady(openChat)) {
            return;
        }
        untrack(() => {
            if (sessionStarted || closed) {
                return;
            }
            sessionStarted = true;
            session = beginHtmlVarSession(openChat);
        });
    });

    // A change of the selected chat closes the layer as a close without Done, restoring in the bound chat.
    $effect(() => {
        if (isPreview) {
            return;
        }
        const selected = DBState.db.characters[$selectedCharID];
        const current = selected && selected.type !== 'group' ? selected.chats?.[selected.chatPage] : undefined;
        if (current !== openChat) {
            untrack(close);
        }
    });

    $effect(() => {
        if (!onboarding || !ready || closed) {
            return;
        }
        const mode = onboarding.mode;
        const html = onboarding.html ?? '';
        const currentQuestions = questions;
        untrack(() => {
            answers = mode === 'form' && !isPreview ? readFormAnswers(currentQuestions, openChat, openChar?.defaultVariables) : {};
            if (mode === 'html') {
                void html;
                renderer.request();
            }
        });
    });

    // Back does what the X does, in every mode. `closed` is the snapshot, so Back is handled only when the close acted.
    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => !closed,
        snapshot: () => closed,
        close,
    })));

    // Teardown uses the bound chat's session only; it is a no-op once the session was restored or settled.
    $effect(() => () => {
        renderer.dispose();
        chatRefresh.dispose();
        if (session && restoreHtmlVars(session)) {
            bump();
        }
    });

    async function renderHTML() {
        if (closed) {
            return;
        }
        const html = untrack(() => onboarding?.html ?? '');
        const target = untrack(() => char);
        const seq = ++renderSeq;
        const savedScrollTop = scrollContainer?.scrollTop ?? 0;
        let nextHTML: string;
        try {
            if (!target) {
                throw new Error('onboarding has no character');
            }
            nextHTML = await parseOnboardingHTML(html, target);
        } catch (error) {
            console.error('onboarding render failed', error);
            if (seq === renderSeq && !closed) {
                renderFailed = true;
                renderedHTML = '';
                hasCustomCloseAction = false;
            }
            return;
        }
        if (seq !== renderSeq || closed) {
            return;
        }
        renderFailed = false;
        renderedHTML = nextHTML;
        await tick();
        if (seq !== renderSeq || closed) {
            return;
        }
        syncHTMLState(true);
        hasCustomCloseAction = !!htmlContainer?.querySelector(
            `[${onboardingActionAttr}="done"], [${onboardingActionAttr}="close"], [${onboardingActionAttr}="skip"]`
        );
        if (scrollContainer) {
            scrollContainer.scrollTop = savedScrollTop;
        }
    }

    function getBoundElements(): HTMLElement[] {
        if (!htmlContainer) {
            return [];
        }
        return Array.from(htmlContainer.querySelectorAll<HTMLElement>(`[${onboardingVarNameAttr}]`));
    }

    function isFormControl(el: Element): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
        return el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;
    }

    function getCurrentValue(varName: string): string | undefined {
        if (isPreview) {
            return varName in answers ? answers[varName] : undefined;
        }
        return readOnboardingVar(varName, openChat, openChar?.defaultVariables);
    }

    function writeBoundVar(varName: string, value: string) {
        answers[varName] = value;
        if (!isPreview && session) {
            writeHtmlVar(session, varName, value);
        }
    }

    /**
     * Marks clickable choices whose value matches the variable with the `selected` class (scoped to
     * `x-risu-selected`, so creators style it with `.selected` in their <style>). When `fillInputs` is set,
     * form controls are also filled from the current values.
     */
    function syncHTMLState(fillInputs: boolean) {
        for (const el of getBoundElements()) {
            const varName = el.getAttribute(onboardingVarNameAttr);
            if (!varName) {
                continue;
            }
            const current = getCurrentValue(varName);
            if (isFormControl(el)) {
                if (!fillInputs || current === undefined) {
                    continue;
                }
                if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
                    const onValue = el.getAttribute(onboardingVarValueAttr) ?? (el.type === 'checkbox' ? '1' : el.value);
                    el.checked = current === onValue;
                } else {
                    el.value = current;
                }
                continue;
            }
            const targetVal = el.getAttribute(onboardingVarValueAttr) ?? '';
            const isToggle = el.getAttribute(onboardingVarModeAttr) === 'toggle';
            const selected = current !== undefined && (
                isToggle
                    ? parseMultipleValue(current).includes(targetVal)
                    : current === targetVal
            );
            el.classList.toggle('x-risu-selected', selected);
        }
    }

    function onHTMLClick(e: MouseEvent) {
        const rawTarget = e.target as Element | null;
        const varTarget = rawTarget?.closest?.(`[${onboardingVarNameAttr}]`);
        const actionTarget = rawTarget?.closest?.(`[${onboardingActionAttr}]`);

        let updatedVar = false;
        if (varTarget && htmlContainer?.contains(varTarget) && !isFormControl(varTarget)) {
            e.preventDefault();
            const varName = varTarget.getAttribute(onboardingVarNameAttr);
            if (varName) {
                const varValue = varTarget.getAttribute(onboardingVarValueAttr) ?? '';
                if (varTarget.getAttribute(onboardingVarModeAttr) === 'toggle') {
                    writeBoundVar(varName, toggleMultipleValue(getCurrentValue(varName), varValue));
                } else {
                    writeBoundVar(varName, varValue);
                }
                updatedVar = true;
            }
        }

        if (actionTarget && htmlContainer?.contains(actionTarget)) {
            const action = actionTarget.getAttribute(onboardingActionAttr)?.toLowerCase();
            if (action === 'done') {
                e.preventDefault();
                finish();
                return;
            }
            if (action === 'skip') {
                e.preventDefault();
                skip();
                return;
            }
            if (action === 'close') {
                e.preventDefault();
                close();
                return;
            }
        }

        if (updatedVar) {
            syncHTMLState(false);
            renderer.request();
            requestChatRefresh();
        }
    }

    function applyFormControlValue(target: Element): boolean {
        if (!isFormControl(target) || !target.hasAttribute(onboardingVarNameAttr)) {
            return false;
        }
        const varName = target.getAttribute(onboardingVarNameAttr);
        if (!varName) {
            return false;
        }
        const fixedValue = target.getAttribute(onboardingVarValueAttr);
        if (target instanceof HTMLInputElement && target.type === 'checkbox') {
            writeBoundVar(varName, target.checked ? (fixedValue ?? '1') : '0');
        } else if (target instanceof HTMLInputElement && target.type === 'radio') {
            if (target.checked) {
                writeBoundVar(varName, fixedValue ?? target.value);
            }
        } else {
            writeBoundVar(varName, target.value);
        }
        return true;
    }

    function onHTMLInput(e: Event) {
        const target = e.target as Element;
        if (!applyFormControlValue(target)) {
            return;
        }
        syncHTMLState(false);
    }

    function onHTMLChange(e: Event) {
        const target = e.target as Element;
        if (!applyFormControlValue(target)) {
            return;
        }
        syncHTMLState(false);
        renderer.request();
        requestChatRefresh();
    }

    function selectSingle(question: OnboardingQuestion, value: string) {
        answers[question.varName] = value;
    }

    function toggleMultiple(question: OnboardingQuestion, value: string) {
        answers[question.varName] = toggleMultipleValue(answers[question.varName], value);
    }

    const dialogLabel = $derived(onboarding?.title || char?.name || language.charOnboarding);
</script>

<svelte:window onkeydown={(e) => {
    if (keyEventBlocked(e)) {
        return;
    }
    if (e.key === 'Escape') {
        close();
    }
}} />

{#snippet choice(selected: boolean, multiple: boolean, label: string, onclick: () => void)}
    <button
        class="flex items-center gap-3 w-full text-left px-3 py-2.5 rounded-md border transition-colors {selected
            ? 'border-borderc bg-selected text-textcolor'
            : 'border-darkborderc bg-textcolor/5 text-textcolor/80 hover:bg-textcolor/10'}"
        role={multiple ? 'checkbox' : 'radio'}
        aria-checked={selected}
        onclick={onclick}
    >
        <span
            class="shrink-0 w-4 h-4 flex items-center justify-center border transition-colors {multiple ? 'rounded-sm' : 'rounded-full'} {selected
                ? 'border-textcolor bg-textcolor text-bgcolor'
                : 'border-textcolor/40'}"
        >
            {#if selected}
                {#if multiple}
                    <CheckIcon size={12} strokeWidth={3} aria-hidden="true" />
                {:else}
                    <span class="w-1.5 h-1.5 rounded-full bg-bgcolor"></span>
                {/if}
            {/if}
        </span>
        <span class="text-sm break-any">{label}</span>
    </button>
{/snippet}

{#if fullCustom}
    <div
        data-part="onboarding-layer"
        class="fixed inset-0 z-50 w-full h-dvh"
        role="dialog"
        aria-modal="true"
        aria-label={dialogLabel}
    >
        <!-- Stacking context only: no contain, transform, filter or will-change here, so card position:fixed content keeps the viewport. -->
        <div
            class="relative z-0 w-full h-full overflow-y-auto"
            style="isolation: isolate"
            bind:this={scrollContainer}
        >
            {#if !ready}
                <p role="status" class="p-6 text-sm text-textcolor/70">{language.loadingChatData}</p>
            {:else}
                {#if renderFailed}
                    <p role="status" class="p-6 text-sm text-textcolor/70">{language.charOnboardingRenderFailed}</p>
                {/if}
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div
                    class="chattext w-full min-h-full text-textcolor"
                    bind:this={htmlContainer}
                    onclick={onHTMLClick}
                    oninput={onHTMLInput}
                    onchange={onHTMLChange}
                    onsubmit={(e) => e.preventDefault()}
                >
                    {@html renderedHTML}
                </div>
            {/if}
        </div>

        <!-- Later sibling of the card scroller, outside .chattext: card z-index cannot reach it. -->
        <div
            data-part="onboarding-chip"
            class="absolute z-10 flex items-center gap-1 min-h-11 pl-3 pr-1 rounded-full bg-darkbg/90 text-textcolor border border-darkborderc shadow-lg text-xs"
            style="top: max(0.5rem, env(safe-area-inset-top)); right: max(0.5rem, env(safe-area-inset-right))"
        >
            <span>{isPreview ? language.preview : language.charOnboardingCardLayer}</span>
            {#if !isPreview && ready}
                <button
                    data-part="onboarding-chip-skip"
                    class="min-h-11 px-3 rounded-full hover:bg-selected transition-colors"
                    onclick={skip}
                >{language.charOnboardingSkip}</button>
            {/if}
            <button
                data-part="onboarding-chip-close"
                class="min-h-11 min-w-11 flex items-center justify-center rounded-full hover:bg-selected transition-colors"
                onclick={close}
                aria-label={language.charOnboardingClose}
            >
                <XIcon size={16} aria-hidden="true" />
            </button>
        </div>

        {#if ready && !hasCustomCloseAction}
            <div
                data-part="onboarding-bar"
                class="absolute z-10 flex items-center gap-2 p-2 rounded-lg bg-darkbg/90 border border-darkborderc shadow-xl"
                style="bottom: max(1rem, env(safe-area-inset-bottom)); right: max(1rem, env(safe-area-inset-right))"
            >
                <Button styled="outlined" size="sm" onclick={skip}>{language.charOnboardingSkip}</Button>
                <Button size="sm" onclick={finish}>{language.charOnboardingDone}</Button>
            </div>
        {/if}
    </div>
{:else}
    <div
        data-part="onboarding-backdrop"
        class="fixed inset-0 z-50 bg-black/60 flex justify-center items-center p-4"
        role="presentation"
        onclick={(e) => {
            if (e.target === e.currentTarget) close();
        }}
    >
        <div
            data-part="onboarding-dialog"
            class="bg-darkbg rounded-lg flex flex-col w-full max-w-2xl max-h-[90vh] overflow-hidden shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-label={dialogLabel}
        >
            <div class="flex items-center justify-between gap-2 px-5 py-3 border-b border-textcolor/10 shrink-0">
                <span class="flex items-center gap-2 min-w-0 text-base font-semibold text-textcolor/90">
                    <CompassIcon size={18} class="shrink-0" aria-hidden="true" />
                    <span class="truncate">{onboarding?.title || char?.name || language.charOnboarding}</span>
                    {#if isPreview}
                        <span class="shrink-0 px-2 py-0.5 rounded text-xs font-medium bg-textcolor/10 text-textcolor/60">{language.preview}</span>
                    {/if}
                </span>
                <button
                    data-part="onboarding-close"
                    class="text-textcolor/50 hover:text-textcolor/90 transition-colors"
                    onclick={close}
                    aria-label={language.charOnboardingClose}
                >
                    <XIcon size={18} aria-hidden="true" />
                </button>
            </div>

            <div class="overflow-y-auto flex-1 px-5 py-4 flex flex-col gap-5 break-any" bind:this={scrollContainer}>
                {#if !ready}
                    <p role="status" class="text-textcolor/70 text-sm">{language.loadingChatData}</p>
                {:else if !onboarding}
                    <p class="text-textcolor/40 text-sm">{language.noData}</p>
                {:else if onboarding.mode === 'html'}
                    {#if renderFailed}
                        <p role="status" class="text-textcolor/70 text-sm">{language.charOnboardingRenderFailed}</p>
                    {/if}
                    <!-- svelte-ignore a11y_click_events_have_key_events -->
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <div
                        class="chattext prose max-w-full wrap-break-word text-textcolor"
                        class:prose-invert={$ColorSchemeTypeStore === 'dark'}
                        bind:this={htmlContainer}
                        onclick={onHTMLClick}
                        oninput={onHTMLInput}
                        onchange={onHTMLChange}
                        onsubmit={(e) => e.preventDefault()}
                    >
                        {@html renderedHTML}
                    </div>
                {:else}
                    {#if onboarding.description}
                        <p class="text-sm text-textcolor/70 whitespace-pre-wrap">{onboarding.description}</p>
                    {/if}
                    {#each questions as question (question.id)}
                        {@const invalid = showRequiredError && question.required && !isQuestionAnswered(question, answers)}
                        <section class="flex flex-col gap-2">
                            <div>
                                <h3 class="text-sm font-semibold text-textcolor/90">
                                    {question.title || question.varName}
                                    {#if question.required}
                                        <span class="text-draculared">*</span>
                                    {/if}
                                </h3>
                                {#if question.description}
                                    <p class="text-xs text-textcolor/50 mt-0.5 whitespace-pre-wrap">{question.description}</p>
                                {/if}
                            </div>
                            {#if question.type === 'text'}
                                <TextInput
                                    size="sm"
                                    fullwidth
                                    placeholder={question.placeholder ?? ''}
                                    value={answers[question.varName] ?? ''}
                                    oninput={(e) => { answers[question.varName] = (e.currentTarget as HTMLInputElement).value }}
                                />
                            {:else}
                                <div class="flex flex-col gap-1.5" role={question.type === 'single' ? 'radiogroup' : 'group'}>
                                    {#each question.options as option}
                                        {@const value = getOptionValue(option)}
                                        {#if question.type === 'multiple'}
                                            {@render choice(parseMultipleValue(answers[question.varName]).includes(value), true, option.label || value, () => toggleMultiple(question, value))}
                                        {:else}
                                            {@render choice(answers[question.varName] === value, false, option.label || value, () => selectSingle(question, value))}
                                        {/if}
                                    {/each}
                                </div>
                            {/if}
                            {#if invalid}
                                <span class="text-xs text-draculared">{language.charOnboardingRequiredMissing}</span>
                            {/if}
                        </section>
                    {/each}
                {/if}
            </div>

            {#if ready}
                <div class="flex items-center justify-end gap-2 px-5 py-3 border-t border-textcolor/10 shrink-0">
                    <Button styled="outlined" size="sm" onclick={skip}>{language.charOnboardingSkip}</Button>
                    <Button size="sm" onclick={finish} className={missingRequired ? 'opacity-60' : ''}>{language.charOnboardingDone}</Button>
                </div>
            {/if}
        </div>
    </div>
{/if}
