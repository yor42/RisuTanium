<script lang="ts">
    import { onDestroy, onMount, untrack } from "svelte";
    import { language } from "src/lang";
    import { backCloseHandler, registerBackHandler } from "src/ts/backHandlers";
    import { MEMO_MAX } from "src/ts/characterMeta";
    import { createMemoController } from "src/ts/characterMetaMemo";
    import { announceCharMetaUnreadable } from "src/ts/characterMetaNotice";
    import CharacterMetaImportOffer from "./CharacterMetaImportOffer.svelte";
    import { isTopmostShell, makeInert, registerShell, returnFocus, trapTab, watchFocus } from "src/lib/Nexus/pattern/patternFocus";

    interface Props {
        // The character the memo belongs to; the controller writes by this id, never by a slot index.
        chaId: string;
        name: string;
        // The memo stored when the dialog opened.
        initial: string;
        // The stored meta is in a format this build cannot edit: the text shows read-only and the notice is announced once.
        unreadable?: boolean;
        onclose: () => void;
    }

    let { chaId, name, initial, unreadable = false, onclose }: Props = $props();

    const uid = $props.id();
    // The controller owns the commit rules; the dialog only feeds it edits and ends it on close.
    const controller = createMemoController({ chaId: untrack(() => chaId) });
    let value = $state(untrack(() => initial));
    let layer: HTMLElement | undefined = $state();
    let panel: HTMLElement | undefined = $state();
    let field: HTMLTextAreaElement | undefined = $state();
    let closeButton: HTMLButtonElement | undefined = $state();
    let closeRequested = false;

    const shellToken = {};
    // The control that opened the dialog; focus returns to it on close.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    onMount(() => {
        if (untrack(() => unreadable)) {
            announceCharMetaUnreadable();
        }
    });
    onDestroy(() => controller.dispose());

    function close() {
        if (closeRequested) {
            return;
        }
        closeRequested = true;
        controller.dispose();
        onclose();
    }

    // Back does what Close does: the text is committed, then the dialog closes.
    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => !closeRequested,
        snapshot: () => closeRequested,
        close,
    })));

    /** Every sibling along the path from `node` up to the enclosing `<main>` (or the body). */
    function backgroundOf(node: HTMLElement): HTMLElement[] {
        const held: HTMLElement[] = [];
        let current = node;
        for (let parent = current.parentElement; parent && parent !== document.body; parent = current.parentElement) {
            for (const sibling of Array.from(parent.children)) {
                if (sibling !== current && sibling instanceof HTMLElement) held.push(sibling);
            }
            if (parent.tagName === "MAIN") break;
            current = parent;
        }
        return held;
    }

    // While open: the page behind goes inert, focus starts in the text (the close button when read-only), Tab stays in the
    // panel and Escape closes through Close. Teardown undoes all of it in reverse and returns focus last.
    $effect(() => {
        const shell = panel;
        const area = layer;
        const initialFocus = unreadable ? closeButton : field;
        if (!shell || !area || !initialFocus) return;
        const unregisterShell = registerShell(shellToken, shell);
        const restoreInert = makeInert(backgroundOf(area));
        initialFocus.focus();
        const stopWatching = watchFocus(shell, initialFocus, () => isTopmostShell(shellToken));

        const onKeyDown = (event: KeyboardEvent) => {
            if (!isTopmostShell(shellToken)) return;
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat && !event.isComposing) close();
                return;
            }
            trapTab(event, shell);
        };
        window.addEventListener("keydown", onKeyDown, true);

        return () => {
            window.removeEventListener("keydown", onKeyDown, true);
            stopWatching();
            unregisterShell();
            restoreInert();
            untrack(() => returnFocus(opener));
        };
    });
</script>

<div bind:this={layer} class="fixed inset-0 z-[calc(var(--pattern-z-layer)-1)] flex items-end justify-center bg-darkbg/70 sm:items-center sm:p-4">
    <div
        bind:this={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="{uid}-title"
        tabindex="-1"
        class="flex max-h-full w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-t-xl border border-darkborderc bg-bgcolor p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-textcolor outline-hidden sm:rounded-xl"
       
    >
        <h2 id="{uid}-title" class="break-words text-base font-semibold">{language.charMemoTitle(name)}</h2>
        <p class="text-sm text-textcolor2">{language.charMemoHelp}</p>
        <textarea
            bind:this={field}
            bind:value
            oninput={(event) => controller.edit(event.currentTarget.value)}
            onblur={() => controller.blur()}
            onkeydown={(event) => { if (event.key === "Escape") return; event.stopPropagation(); }}
            maxlength={MEMO_MAX}
            readonly={unreadable}
            rows="8"
            placeholder={language.charMemoPlaceholder}
            aria-label={language.charMemoMenu}
           
            class="risu-focus-ring min-h-40 w-full resize-y rounded-lg border border-borderc bg-darkbg px-3 py-2 text-sm text-textcolor placeholder:text-textcolor2"
        ></textarea>
        {#if !unreadable}
            <CharacterMetaImportOffer {chaId} commitTyped={() => controller.blur()} onMemo={(text) => { value = text; }} />
        {/if}
        <div class="flex items-center gap-3">
            <span class="flex-1 text-xs text-textcolor2" aria-live="off">{language.charMemoCounter(value.length, MEMO_MAX)}</span>
            <button
                bind:this={closeButton}
                class="risu-focus-ring min-h-11 min-w-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton"
               
                onclick={close}
            >
                {language.charMemoClose}
            </button>
        </div>
    </div>
</div>
