<script lang="ts">
    import { onMount } from "svelte";
    import { language } from "src/lang";
    import { getShellPrefs, setShellPrefs, type DesktopShellPrefs } from "src/ts/desktopShell/desktopShellNative";

    let {
        read = getShellPrefs,
        write = setShellPrefs,
    }: {
        read?: () => Promise<DesktopShellPrefs>;
        write?: (closeToTray: boolean) => Promise<DesktopShellPrefs>;
    } = $props();

    // The stored choice and whether a tray exists now come from Rust; nothing here is kept in the database.
    let prefs: DesktopShellPrefs | null = $state(null);
    let busy = $state(false);
    let failed = $state(false);

    onMount(() => {
        void read().then((value) => { prefs = value; }).catch((error) => {
            console.error(error);
        });
    });

    function onToggle(e: Event & { currentTarget: HTMLInputElement }) {
        const input = e.currentTarget;
        busy = true;
        failed = false;
        void write(input.checked)
            .then((value) => { prefs = value; })
            .catch((error) => {
                console.error(error);
                failed = true;
            })
            .finally(() => {
                busy = false;
                // A refused change leaves the stored value; the box shows it again.
                input.checked = prefs?.closeToTray ?? false;
            });
    }
</script>

{#if prefs}
    <section class="flex flex-col gap-1" data-part="settings-desktop-shell">
        <h3 class="text-textcolor font-semibold">{language.desktopShellTitle}</h3>
        <label class="flex items-center gap-2 text-textcolor">
            <input
                type="checkbox"
                class="accent-selected"
                data-desktop-shell-toggle
                checked={prefs.closeToTray}
                disabled={busy}
                onchange={onToggle}
            />
            <span>{language.desktopShellCloseToTray}</span>
        </label>
        <p class="text-xs text-textcolor2">{language.desktopShellDeviceOnly}</p>
        {#if prefs.closeToTray && !prefs.trayPresent}
            <p role="status" class="text-sm text-draculared" data-desktop-shell-unavailable>{language.desktopShellTrayUnavailable}</p>
        {/if}
        {#if failed}
            <p role="status" class="text-sm text-draculared" data-desktop-shell-failed>{language.desktopShellFailed}</p>
        {/if}
    </section>
{/if}
