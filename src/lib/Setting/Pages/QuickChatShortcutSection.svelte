<script lang="ts">
    import { language } from "src/lang";
    import { accelCaps, captureInputOf, readAccelerator, type CaptureRefusal } from "src/ts/quickChat/chordCapture";
    import { quickChatShortcut, type QuickChatController } from "src/ts/quickChat/shortcutController.svelte";
    import type { ShortcutFailure } from "src/ts/quickChat/shortcutNative";

    let { controller = quickChatShortcut }: { controller?: QuickChatController } = $props();

    const view = $derived(controller.view);

    let recording = $state(false);
    let held = $state({ ctrl: false, alt: false, shift: false });
    let refusal: CaptureRefusal | null = $state(null);
    // A Space press that committed or refused a chord must not also press the chord button on keyup.
    let swallowSpaceUp = false;

    function refusedText(reason: string): string {
        switch (reason) {
            case "superKey": return language.settingsShellHkSuper;
            case "key": return language.quickChatShortcutReasonKey;
            case "needsCtrlOrAlt": return language.quickChatShortcutReasonNeedsCtrlOrAlt;
            case "altGr": return language.quickChatShortcutReasonAltGr;
            case "needsSecondModifier": return language.quickChatShortcutReasonNeedsSecondModifier;
            case "reserved": return language.quickChatShortcutReasonReserved;
            default: return language.quickChatShortcutFailed;
        }
    }

    function failureText(failure: ShortcutFailure, chord: string): string {
        switch (failure.kind) {
            case "refused": return refusedText(failure.reason);
            case "invalid": return language.quickChatShortcutInvalid;
            case "register": return language.quickChatShortcutRegister(accelCaps(chord).join("+"));
            case "unregister": return language.quickChatShortcutUnregister;
            case "unavailable": return language.quickChatShortcutUnavailable;
            case "ipc": return language.quickChatShortcutFailed;
        }
    }

    // An enabled setting with nothing registered always reads "Not active", whichever action failed last.
    const statusText = $derived.by(() => {
        const error = view.error;
        if (!error) {
            return "";
        }
        const text = failureText(error.failure, error.chord);
        return view.enabled && view.active === null ? language.quickChatShortcutNotActive(text) : text;
    });

    function heldText(): string {
        const parts: string[] = [];
        if (held.ctrl) parts.push("Ctrl");
        if (held.alt) parts.push("Alt");
        if (held.shift) parts.push("Shift");
        return parts.length > 0 ? parts.join("+") + "+…" : "";
    }

    // A bare AltGr press is refused here; the native altGr reason explains the Ctrl+Alt rule instead.
    function captureRefusalText(reason: CaptureRefusal): string {
        return reason === "altGr" ? language.settingsShellHkAltGr : refusedText(reason);
    }

    const recordingLine = $derived(
        refusal ? captureRefusalText(refusal) : (heldText() || language.settingsShellHkRecPrompt)
    );

    function stopRecording() {
        recording = false;
        refusal = null;
        held = { ctrl: false, alt: false, shift: false };
    }

    function onChordClick() {
        if (recording) {
            stopRecording();
            return;
        }
        recording = true;
    }

    function onChordKeydown(e: KeyboardEvent) {
        if (!recording) {
            return;
        }
        const read = readAccelerator(captureInputOf(e));
        if (read.kind === "ignore") {
            return;
        }
        if (read.kind === "leave") {
            stopRecording();
            return;
        }
        // The key belongs to recording: neither the global shortcuts nor Settings' Escape may see it.
        e.preventDefault();
        e.stopPropagation();
        if (e.key === " ") {
            swallowSpaceUp = true;
        }
        switch (read.kind) {
            case "cancel":
                stopRecording();
                break;
            case "modifiers":
                refusal = null;
                held = { ctrl: read.ctrl, alt: read.alt, shift: read.shift };
                break;
            case "refused":
                held = { ctrl: false, alt: false, shift: false };
                refusal = read.reason;
                break;
            case "accelerator":
                stopRecording();
                void controller.setChord(read.text);
                break;
        }
    }

    function onChordKeyup(e: KeyboardEvent) {
        if (e.key === " " && swallowSpaceUp) {
            swallowSpaceUp = false;
            e.preventDefault();
        }
    }

    function onToggle(e: Event & { currentTarget: HTMLInputElement }) {
        const input = e.currentTarget;
        void controller.setEnabled(input.checked).then(() => {
            // A refused change leaves the stored value; the box shows it again.
            input.checked = view.enabled;
        });
    }
</script>

<section class="flex flex-col gap-1" data-part="settings-quickchat-shortcut">
    <h3 class="text-textcolor font-semibold">{language.quickChatShortcutTitle}</h3>
    <label class="flex items-center gap-2 text-textcolor">
        <input
            type="checkbox"
            class="accent-selected"
            data-quickchat-toggle
            checked={view.enabled}
            disabled={view.busy}
            onchange={onToggle}
        />
        <span>{language.quickChatShortcutToggle}</span>
    </label>
    <div class="flex items-center gap-2">
        <button
            class="flex gap-1 items-center rounded-md px-1 py-0.5 border {recording ? 'border-selected' : 'border-transparent'}"
            data-quickchat-chord
            aria-pressed={recording}
            aria-label={language.quickChatShortcutAria(accelCaps(view.accelerator).join(" "))}
            disabled={view.busy}
            onclick={onChordClick}
            onkeydown={onChordKeydown}
            onkeyup={onChordKeyup}
            onblur={stopRecording}
        >
            {#each accelCaps(view.accelerator) as cap}<kbd class="rounded border border-darkborderc bg-darkbg px-1.5 text-sm text-textcolor">{cap}</kbd>{/each}
        </button>
    </div>
    {#if recording}
        <p class="text-sm text-textcolor2" data-quickchat-recording>{recordingLine}</p>
        <p class="text-xs text-textcolor2">{language.quickChatShortcutRecHint}</p>
    {/if}
    <p class="text-xs text-textcolor2">{language.quickChatShortcutHelp}</p>
    <p role="status" class="text-sm text-draculared" data-quickchat-status>{statusText}</p>
</section>
