<script lang="ts">
    import { onMount } from "svelte";
    import { language } from "src/lang";
    import {
        getLoginLaunch,
        getShellPrefs,
        setLoginLaunch,
        setShellPrefs,
        type DesktopShellPrefs,
        type LoginLaunchState,
    } from "src/ts/desktopShell/desktopShellNative";

    let {
        read = getShellPrefs,
        write = setShellPrefs,
        readLogin = getLoginLaunch,
        writeLogin = setLoginLaunch,
    }: {
        read?: () => Promise<DesktopShellPrefs>;
        write?: (closeToTray: boolean) => Promise<DesktopShellPrefs>;
        readLogin?: () => Promise<LoginLaunchState>;
        writeLogin?: (enabled: boolean) => Promise<LoginLaunchState>;
    } = $props();

    // The stored choice and whether a tray exists now come from Rust; nothing here is kept in the database.
    let prefs: DesktopShellPrefs | null = $state(null);
    let busy = $state(false);
    let failed = $state(false);
    // The launch-at-login state is read from the operating system; the row shows only where it is supported.
    let login: LoginLaunchState | null = $state(null);
    let loginBusy = $state(false);
    let loginFailed = $state(false);

    onMount(() => {
        void read().then((value) => { prefs = value; }).catch((error) => {
            console.error(error);
        });
        void readLogin().then((value) => { login = value; }).catch((error) => {
            console.error(error);
        });
    });

    function onLoginToggle(e: Event & { currentTarget: HTMLInputElement }) {
        const input = e.currentTarget;
        const wanted = input.checked;
        loginBusy = true;
        loginFailed = false;
        void writeLogin(wanted)
            .then((value) => {
                login = value;
                // The write can succeed yet read back unchanged; the box then shows what the system holds.
                if (value.enabled !== wanted) {
                    loginFailed = true;
                }
            })
            .catch(async (error) => {
                console.error(error);
                loginFailed = true;
                try {
                    login = await readLogin();
                } catch (readError) {
                    // The last known value stays.
                    console.error(readError);
                }
            })
            .finally(() => {
                loginBusy = false;
                input.checked = login?.enabled ?? false;
            });
    }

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
        {#if login?.supported}
            <label class="flex items-center gap-2 text-textcolor">
                <input
                    type="checkbox"
                    class="accent-selected"
                    data-desktop-login-toggle
                    checked={login.enabled}
                    disabled={loginBusy}
                    onchange={onLoginToggle}
                />
                <span>{language.desktopShellLaunchAtLogin}</span>
            </label>
        {/if}
        <p class="text-xs text-textcolor2">{language.desktopShellDeviceOnly}</p>
        {#if prefs.closeToTray && !prefs.trayPresent}
            <p role="status" class="text-sm text-draculared" data-desktop-shell-unavailable>{language.desktopShellTrayUnavailable}</p>
        {/if}
        {#if failed}
            <p role="status" class="text-sm text-draculared" data-desktop-shell-failed>{language.desktopShellFailed}</p>
        {/if}
        {#if loginFailed}
            <p role="status" class="text-sm text-draculared" data-desktop-login-failed>{language.desktopShellFailed}</p>
        {/if}
    </section>
{/if}
