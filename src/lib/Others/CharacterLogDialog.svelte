<script lang="ts">
    import { untrack } from "svelte";
    import { language } from "src/lang";
    import { appDateFormat } from "src/ts/appIntl.svelte";
    import { backCloseHandler, registerBackHandler } from "src/ts/backHandlers";
    import type { LogRowView } from "src/ts/characterMetaLog";
    import { isTopmostShell, makeInert, registerShell, returnFocus, trapTab, watchFocus } from "src/lib/Nexus/pattern/patternFocus";

    interface Props {
        name: string;
        // Newest first, as `logRows` returns them; an empty list (also an unreadable meta) shows the empty text.
        rows: LogRowView[];
        onclose: () => void;
    }

    let { name, rows, onclose }: Props = $props();

    const uid = $props.id();
    let layer: HTMLElement | undefined = $state();
    let panel: HTMLElement | undefined = $state();
    let closeButton: HTMLButtonElement | undefined = $state();
    let closeRequested = false;

    const shellToken = {};
    // The control that opened the dialog; focus returns to it on close.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const labels: Record<LogRowView["kind"], () => string> = {
        import: () => language.charLogImport,
        new: () => language.charLogNew,
        dup: () => language.charLogDup,
        update: () => language.charLogUpdate,
        avatar: () => language.charLogAvatar,
        trash: () => language.charLogTrash,
        restore: () => language.charLogRestore,
        other: () => language.charLogOther,
    };

    function whenOf(time: number): string {
        try {
            return appDateFormat({ dateStyle: "medium", timeStyle: "short" }).format(time);
        } catch {
            return "";
        }
    }

    function close() {
        if (closeRequested) {
            return;
        }
        closeRequested = true;
        onclose();
    }

    // Back does what Close does.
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

    // While open: the page behind goes inert, focus starts on Close, Tab stays in the panel and Escape closes. Teardown
    // undoes all of it in reverse and returns focus last.
    $effect(() => {
        const shell = panel;
        const area = layer;
        const initialFocus = closeButton;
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
        class="flex max-h-full w-full max-w-lg flex-col gap-3 overflow-hidden rounded-t-xl border border-darkborderc bg-bgcolor p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-textcolor outline-hidden sm:rounded-xl"
    >
        <h2 id="{uid}-title" class="break-words text-base font-semibold">{language.charLogTitle(name)}</h2>
        {#if rows.length === 0}
            <p class="py-4 text-sm text-textcolor2">{language.charLogEmpty}</p>
        {:else}
            <ol class="ml-1.5 flex max-h-[60vh] min-h-0 flex-col overflow-y-auto border-l border-borderc">
                {#each rows as row}
                    <li class="relative flex min-h-11 flex-col justify-center py-1 pl-5">
                        <span class="absolute -left-[5px] top-1/2 h-2 w-2 -translate-y-1/2 rounded-full border border-borderc bg-darkbg" aria-hidden="true"></span>
                        <span class="text-xs text-textcolor2">{whenOf(row.time)}</span>
                        <span class="break-words text-sm text-textcolor">
                            {labels[row.kind]()}{#if row.count !== undefined}<span class="text-textcolor2"> · {language.charLogCount(row.count)}</span>{/if}
                        </span>
                    </li>
                {/each}
            </ol>
        {/if}
        <div class="flex justify-end">
            <button
                bind:this={closeButton}
                class="risu-focus-ring min-h-11 min-w-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton"
                onclick={close}
            >
                {language.uiCommon.close}
            </button>
        </div>
    </div>
</div>
