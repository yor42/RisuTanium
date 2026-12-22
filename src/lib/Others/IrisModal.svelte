<script lang="ts">
    import { fade, fly } from "svelte/transition";
    import { untrack } from "svelte";
    import IrisImage from "../../etc/Airisu.webp";
    import { DBState, irisStore, selIdState } from "src/ts/stores.svelte";
    import { language } from "src/lang";
    import { fillLang } from "src/lang/fill";
    import { keyEventBlocked } from "src/ts/keyEventBlocked";
    import { isImeComposing } from "src/ts/ime/compositionGuard";
    import { irisBucketKey, splitSentences, trimDialogueMeta } from "src/ts/iris/irisDialogue";
    import { irisPersonaOf } from "src/ts/iris/irisPersona";
    import {
        requestCloseIris,
        irisCloseAsking,
        continueIris,
        irisModelIsPlugin,
        irisModelUnsupported,
        irisSession,
        resetIris,
        sendIris,
        stopIris,
        syncIrisEntry,
        teardownIris,
    } from "src/ts/iris/irisSession.svelte";
    import { TOOL_LOOP_MAX_ROUNDS } from "src/ts/process/request/toolLoop";
    import { backCloseHandler, registerBackHandler } from "src/ts/backHandlers";
    import IrisSheet from "./IrisSheet.svelte";

    /** One line of the novel view: a user line, or one sentence of an Iris reply. */
    interface NovelLine {
        speaker: string;
        text: string;
        tip?: string;
    }

    let currentIndex = $state(0);
    let displayedText = $state("");
    let isTyping = $state(false);
    let showBacklog = $state(false);
    let backlogEl = $state<HTMLDivElement | null>(null);

    // User input state
    let userInput = $state("");
    let userInputEl = $state<HTMLInputElement | null>(null);

    const isUnsupportedModel = $derived(irisModelUnsupported());
    const isPluginModelSelected = $derived(irisModelIsPlugin());
    const ready = $derived(irisSession.status === "ready");
    // The novel view is Iris's own skin: with the plain assistant a stored "novel" view shows the sheet instead.
    const novel = $derived(irisStore.view === "novel" && irisPersonaOf(DBState.db) === "iris");

    // The session lines, as the typewriter shows them: an Iris reply without its asides and tags, one sentence per line.
    // The session keeps the raw reply; only this view derives from it.
    const dialogue = $derived.by<NovelLine[]>(() => {
        const out: NovelLine[] = [];
        for (const line of irisSession.lines) {
            if (line.speaker === "You") {
                out.push({ speaker: line.speaker, text: line.text });
                continue;
            }
            // The intro carries its tip and stays one line; a stored reply is split sentence by sentence.
            const trimmed = trimDialogueMeta(line.text);
            const sentences = line.tip ? [trimmed] : splitSentences(trimmed);
            if (sentences.length === 0) {
                sentences.push("…");
            }
            sentences.forEach((text, index) => {
                const shown: NovelLine = { speaker: line.speaker, text };
                if (index === sentences.length - 1 && line.tip) shown.tip = line.tip;
                out.push(shown);
            });
        }
        return out;
    });
    const current = $derived<NovelLine | undefined>(dialogue[currentIndex]);

    let typingTimeout: ReturnType<typeof setTimeout> | null = null;

    const atEnd = $derived(!isTyping && currentIndex >= dialogue.length - 1);
    const waitingForReply = $derived(
        atEnd && irisSession.running,
    );
    const seenDialogue = $derived(dialogue.slice(0, currentIndex + 1));

    function startTyping(text: string) {
        if (typingTimeout) clearTimeout(typingTimeout);
        displayedText = "";
        isTyping = true;
        let i = 0;

        function typeNext() {
            if (i < text.length) {
                displayedText += text[i];
                i++;
                typingTimeout = setTimeout(typeNext, 30);
            } else {
                isTyping = false;
            }
        }

        typeNext();
    }

    function showAtOnce(text: string) {
        if (typingTimeout) clearTimeout(typingTimeout);
        displayedText = text;
        isTyping = false;
    }

    // Follows the session. A conversation that has just loaded types its last line; a line added at the end moves the
    // reader on when the reader was at the end; a line taken away (a stopped question, a reset) shows what is now last.
    let seenKey: string | null = null;
    let seenLength = 0;
    function followSession(key: string | null, status: string, length: number) {
        if (status !== "ready") {
            seenKey = null;
            seenLength = 0;
            currentIndex = 0;
            showAtOnce("");
            return;
        }
        if (key !== seenKey) {
            seenKey = key;
            seenLength = length;
            currentIndex = Math.max(length - 1, 0);
            if (dialogue[currentIndex]) startTyping(dialogue[currentIndex].text);
            return;
        }
        if (length > seenLength) {
            const wasAtEnd = currentIndex === seenLength - 1;
            seenLength = length;
            if (wasAtEnd) {
                currentIndex++;
                startTyping(dialogue[currentIndex].text);
            }
        } else if (length < seenLength) {
            seenLength = length;
            currentIndex = Math.max(length - 1, 0);
            showAtOnce(dialogue[currentIndex]?.text ?? "");
        }
    }

    $effect(() => {
        const key = irisSession.key;
        const status = irisSession.status;
        const length = dialogue.length;
        untrack(() => followSession(key, status, length));
    });

    // The host follows the open entry: a character switch shows that character's conversation. Only the entry's bucket
    // key is tracked; the session's own state is read untracked, so the sync never re-triggers itself.
    $effect(() => {
        void irisBucketKey(DBState.db.characters?.[selIdState.selId]);
        untrack(syncIrisEntry);
    });

    // No run, no loaded bucket and no timer outlives the host.
    $effect(() => () => {
        if (typingTimeout) clearTimeout(typingTimeout);
        teardownIris();
    });

    function closeBacklog() {
        showBacklog = false;
    }

    // Back does what the visible close controls do: in the novel view the backlog's close button while the backlog
    // covers the dialogue, the Close button otherwise; in the chat view the Close button. During the fade-out
    // irisStore.open is already false, so a Back then is not handled. The effect reads no reactive state.
    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => irisStore.open,
        snapshot: () => `${irisStore.open}|${irisStore.view}|${showBacklog}|${irisCloseAsking()}`,
        close: () => {
            if (novel && showBacklog) {
                closeBacklog();
            } else {
                void requestCloseIris();
            }
        },
    })));

    function advance() {
        if (showBacklog || atEnd) return;

        if (isTyping) {
            showAtOnce(dialogue[currentIndex].text);
            return;
        }

        if (currentIndex < dialogue.length - 1) {
            currentIndex++;
            startTyping(dialogue[currentIndex].text);
        }
    }

    function submitUserInput() {
        const trimmed = userInput.trim();
        if (!trimmed || isUnsupportedModel || !ready || irisSession.running) return;
        userInput = "";
        void sendIris(trimmed);
    }

    function handleKey(e: KeyboardEvent) {
        if (keyEventBlocked(e)) return;
        if (e.key === "Escape") {
            if (novel && showBacklog) {
                showBacklog = false;
                return;
            }
            void requestCloseIris();
            return;
        }
        if (!novel) return;
        if (e.key === "l" || e.key === "L") {
            showBacklog = !showBacklog;
            return;
        }
        if (showBacklog || atEnd) return;
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            advance();
        }
    }

    function handleInputKey(e: KeyboardEvent) {
        if (e.key === "Enter" && !isImeComposing(e)) {
            e.preventDefault();
            submitUserInput();
        }
        e.stopPropagation();
    }

    function openBacklog() {
        showBacklog = true;
        // scroll to bottom after paint
        setTimeout(
            () =>
                backlogEl?.scrollTo({
                    top: backlogEl.scrollHeight,
                    behavior: "instant",
                }),
            50,
        );
    }

    $effect(() => {
        if (atEnd && userInputEl) userInputEl.focus();
    });

    $effect(() => {
        if (showBacklog && backlogEl) {
            void seenDialogue.length;
            setTimeout(
                () =>
                    backlogEl?.scrollTo({
                        top: backlogEl.scrollHeight,
                        behavior: "smooth",
                    }),
                50,
            );
        }
    });
</script>

<svelte:window onkeydown={handleKey} />

{#if novel}
<div
    class="fixed inset-0 z-[calc(var(--pattern-z-layer)-1)] flex items-end justify-center bg-black/60"
    transition:fade={{ duration: 300 }}
    role="presentation"
    data-part="modal-iris"
>

    <!-- Close button (mobile only) -->
    <button
        onclick={() => { void requestCloseIris(); }}
        class="risu-focus-ring absolute right-4 top-4 flex min-h-11 items-center gap-1.5 rounded-lg border border-darkborderc bg-darkbg px-3 text-sm text-textcolor hover:bg-darkbutton"
        aria-label={language.uiCommon.close}
        data-part="modal-close"
    >
        <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
        {language.uiCommon.close}
    </button>

    <!-- Back to the chat view -->
    <button
        onclick={() => { irisStore.view = "sheet"; }}
        class="risu-focus-ring absolute left-4 top-4 flex min-h-11 items-center gap-1.5 rounded-lg border border-darkborderc bg-darkbg px-3 text-sm text-textcolor hover:bg-darkbutton"
        data-part="modal-action"
    >
        {language.iris.chatView}
    </button>

    <!-- Character sprite -->
    <div
        class="pointer-events-none absolute inset-x-0 top-0 bottom-55 flex items-end justify-center"
        transition:fly={{ y: 20, duration: 400 }}
    >
        <img
            src={IrisImage}
            alt="Iris"
            class="h-120 max-h-full w-auto object-contain drop-shadow-2xl"
        />
    </div>

    <!-- Backlog overlay -->
    {#if showBacklog}
        <div
            class="absolute inset-0 z-10 flex items-center justify-center bg-black/70"
            transition:fade={{ duration: 200 }}
        >
            <div
                class="flex w-full max-w-2xl flex-col rounded-2xl border border-darkborderc bg-darkbg shadow-2xl"
                style="max-height: 70vh;"
                data-part="modal-frame"
                transition:fly={{ y: -20, duration: 250 }}
            >
                <!-- Header -->
                <div
                    class="flex items-center justify-end border-b border-darkborderc px-3 py-1 gap-3"
                    data-part="modal-header"
                >
                    <button
                        class="risu-focus-ring flex h-11 w-11 items-center justify-center rounded-lg text-textcolor2 hover:bg-darkbutton hover:text-textcolor"
                        aria-label={language.reset}
                        data-part="modal-action"
                        onclick={async () => {
                            await resetIris();
                            showBacklog = false;
                        }}
                    >
                        <svg
                            class="h-4 w-4"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            viewBox="0 0 24 24"
                        >
                            <path
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                            />
                        </svg>
                    </button>
                    <button
                        onclick={closeBacklog}
                        class="risu-focus-ring flex h-11 w-11 items-center justify-center rounded-lg text-textcolor2 hover:bg-darkbutton hover:text-textcolor"
                        aria-label={language.iris.closeBacklog}
                        data-part="modal-close"
                    >
                        <svg
                            class="h-4 w-4"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            viewBox="0 0 24 24"
                        >
                            <path
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                d="M6 18L18 6M6 6l12 12"
                            />
                        </svg>
                    </button>
                </div>

                <!-- Scrollable log -->
                <div
                    bind:this={backlogEl}
                    class="flex-1 overflow-y-auto px-6 py-4 space-y-4"
                    data-part="modal-list"
                >
                    {#each seenDialogue as line, i}
                        <div
                            class="flex flex-col gap-0.5 {line.speaker ===
                            'You'
                                ? 'items-end'
                                : 'items-start'}"
                            data-part="modal-row"
                        >
                            <span
                                class="text-xs font-semibold text-textcolor2"
                                data-part="modal-text"
                            >
                                {line.speaker}
                            </span>
                            <div
                                class="max-w-prose rounded-xl px-4 py-2 text-sm leading-relaxed text-textcolor
                {line.speaker === 'You'
                                    ? 'rounded-tr-sm border border-darkborderc bg-selected'
                                    : 'rounded-tl-sm border border-darkborderc bg-bgcolor'}
                {i === currentIndex ? 'ring-2 ring-borderc' : ''}"
                                data-part="modal-text"
                            >
                                {line.text}
                            </div>
                        </div>
                    {/each}
                </div>
            </div>
        </div>
    {/if}

    <!-- Dialogue box -->
    <div
        class="relative mb-6 w-full max-w-4xl px-4"
        transition:fly={{ y: 40, duration: 300 }}
    >
        <div
            class="relative rounded-xl border border-darkborderc bg-darkbg/95 px-5 pb-5 pt-14 shadow-2xl sm:px-8 sm:pb-6"
            data-part="modal-frame"
        >
            <!-- Backlog button -->
            <button
                onclick={openBacklog}
                title={language.iris.viewBacklog}
                data-part="modal-action"
                class="risu-focus-ring absolute right-2 top-2 flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm text-textcolor2 hover:bg-darkbutton hover:text-textcolor"
            >
                <svg
                    class="h-3.5 w-3.5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    viewBox="0 0 24 24"
                >
                    <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        d="M4 6h16M4 10h16M4 14h10"
                    />
                </svg>
                {language.log}
            </button>

            <!-- Speaker name tag -->
            {#if current?.speaker}
                <div
                    class="absolute -top-5 left-6 rounded-md border border-borderc px-4 py-1 text-sm font-semibold tracking-wide shadow-lg
            {current.speaker === 'You'
                        ? 'bg-selected risu-on-selected'
                        : 'bg-bgcolor text-textcolor'}"
                    data-part="modal-title"
                >
                    {current.speaker}
                </div>
            {/if}

            <!-- Dialogue text -->
            <div
                onclick={advance}
                role="button"
                tabindex="0"
                onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); advance(); } }}
                aria-label={isTyping || !current ? language.iris.dialogueLoading : fillLang(language.iris.dialogueAriaLabel, { speaker: current.speaker, text: displayedText })}
                aria-live="polite"
                aria-atomic="true"
                class="min-h-20 cursor-pointer select-none text-base leading-relaxed text-textcolor"
                data-part="modal-body"
            >
                {displayedText}
                {#if isTyping}
                    <span class="animate-pulse" aria-hidden="true">▌</span>
                {:else if current?.tip}
                    <div class="mt-2 rounded-md border border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor2" data-part="modal-text">
                        {current.tip}
                    </div>
                {/if}
                {#if isPluginModelSelected && !isUnsupportedModel}
                    <div class="mt-2 rounded-md border border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor2" data-part="modal-text">
                        {language.iris.pluginModelNoTools}
                    </div>
                {:else if isUnsupportedModel}
                    <div class="mt-2 rounded-md border-s-4 border-s-draculared bg-bgcolor px-3 py-2 text-sm text-textcolor" data-part="modal-text">
                        {isPluginModelSelected ? language.pluginProviderNotFound : language.iris.unsupportedModel}
                    </div>
                {/if}
                {#if irisSession.status === "failed"}
                    <div class="mt-2 rounded-md border-s-4 border-s-draculared bg-bgcolor px-3 py-2 text-sm text-textcolor" data-part="modal-text">
                        {language.iris.loadFailed}
                    </div>
                {/if}
            </div>

            <!-- Waiting-for-reply loading dots -->
            {#if waitingForReply && !irisSession.capped}
                <div
                    class="mt-1 flex items-center gap-2"
                    transition:fade={{ duration: 150 }}
                >
                    <span class="text-xs text-textcolor2">{language.iris.typing}</span
                    >
                    <span class="flex gap-1">
                        <span
                            class="iris-wait-dot h-1.5 w-1.5 animate-bounce rounded-full bg-borderc [animation-delay:0ms]"
                        ></span>
                        <span
                            class="iris-wait-dot h-1.5 w-1.5 animate-bounce rounded-full bg-borderc [animation-delay:150ms]"
                        ></span>
                        <span
                            class="iris-wait-dot h-1.5 w-1.5 animate-bounce rounded-full bg-borderc [animation-delay:300ms]"
                        ></span>
                    </span>
                </div>
            {/if}

            <!-- The tool-round limit: the question stays, and Continue asks again -->
            {#if irisSession.capped}
                <div class="mt-2 flex items-center gap-2 text-sm text-textcolor2">
                    <span class="flex-1" data-part="modal-text">
                        {fillLang(language.errors.toolLoopLimit, { rounds: irisSession.capRounds ?? TOOL_LOOP_MAX_ROUNDS })}
                    </span>
                    <button
                        onclick={() => { void continueIris(); }}
                        class="risu-focus-ring min-h-11 rounded-lg border border-borderc bg-selected px-4 text-sm font-medium risu-on-selected disabled:opacity-40"
                        data-part="modal-action"
                    >
                        {language.iris.continue}
                    </button>
                </div>
            {/if}

            {#if atEnd}
                <div
                    class="mt-4 flex items-center gap-2"
                    data-part="modal-controls"
                    transition:fly={{ y: 8, duration: 200 }}
                >
                    <input
                        bind:this={userInputEl}
                        bind:value={userInput}
                        onkeydown={handleInputKey}
                        type="text"
                        data-part="modal-field"
                        placeholder={waitingForReply
                            ? language.iris.waitingForReply
                            : language.iris.typeMessage}
                        disabled={waitingForReply || !ready}
                        class="risu-focus-ring min-h-11 flex-1 rounded-lg border border-borderc bg-bgcolor px-3 text-sm text-textcolor placeholder:text-textcolor2 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    {#if irisSession.running}
                        <button
                            onclick={stopIris}
                            class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
                            data-part="modal-action"
                        >
                            {language.utility.stop}
                        </button>
                    {:else}
                        <button
                            onclick={submitUserInput}
                            disabled={!userInput.trim() || waitingForReply || isUnsupportedModel || !ready}
                            class="risu-focus-ring min-h-11 rounded-lg border border-borderc bg-selected px-4 text-sm font-medium risu-on-selected disabled:opacity-40"
                            data-part="modal-action"
                        >
                            {language.uiCommon.send}
                        </button>
                    {/if}
                </div>
            {/if}
        </div>
    </div>

    <!-- Click-to-advance overlay -->
    {#if !atEnd && !showBacklog}
        <button
            onclick={advance}
            class="absolute inset-0 -z-10 h-full w-full cursor-pointer bg-transparent"
            aria-label={language.iris.advanceDialogue}
        ></button>
    {/if}
</div>
{:else}
    <IrisSheet />
{/if}

<style>
    @media (prefers-reduced-motion: reduce) { :global(html:not(.rm-off)) .iris-wait-dot { animation: none; } }
    :global(html.rm) .iris-wait-dot, :global(html[data-low-power]) .iris-wait-dot, :global(html.nexus-low-power) .iris-wait-dot { animation: none; }
</style>
