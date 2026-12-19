<script lang="ts">
    import { AccessibilityIcon, ActivityIcon, PackageIcon, BotIcon, CodeIcon, ContactIcon, LanguagesIcon, MonitorIcon, Sailboat, CircleXIcon, KeyboardIcon, SquareSlashIcon, SparkleIcon, ChartColumnIcon, KeyRoundIcon, SaveIcon, BellIcon } from "@lucide/svelte";
    import { language } from "src/lang";
    import DisplaySettings from "./Pages/DisplaySettings.svelte";
    import UserSettings from "./Pages/UserSettings.svelte";
    import BotSettings from "./Pages/BotSettings.svelte";
    import OtherBotSettings from "./Pages/OtherBotSettings.svelte";
    import PluginSettings from "./Pages/PluginSettings.svelte";
    import AdvancedSettings from "./Pages/AdvancedSettings.svelte";
    import { additionalSettingsMenu, easyPanelStore, SettingsMenuIndex, settingsOpen } from "src/ts/stores.svelte";
    import { DBState } from "src/ts/stores.svelte";
    import LanguageSettings from "./Pages/LanguageSettings.svelte";
    import AccessibilitySettings from "./Pages/AccessibilitySettings.svelte";
    import PersonaSettings from "./Pages/PersonaSettings.svelte";
    import PromptSettings from "./Pages/PromptSettings.svelte";
    import ModuleSettings from "./Pages/Module/ModuleSettings.svelte";
  import { isLite } from "src/ts/lite";
    import HotkeySettings from "./Pages/HotkeySettings.svelte";
    import SlashCommandsSettings from "./Pages/SlashCommandsSettings.svelte";
    import UsageStatisticsPage from "./Pages/UsageStatisticsPage.svelte";
    import RemindersSettings from "./Pages/RemindersSettings.svelte";
    import ConnectionsShellPage from "../SettingsShell/ConnectionsShellPage.svelte";
    import PluginDefinedIcon from "../Others/PluginDefinedIcon.svelte";
    import SettingsLegalLinks from "./SettingsLegalLinks.svelte";
    import { get } from "svelte/store";
    import { backCloseHandler, registerBackHandler } from "src/ts/backHandlers";
    import { settingsBackClose } from "./settingsBack";
    import { onDestroy } from "svelte";
    import { afterFlush } from "src/ts/afterFlush";
    import { restoreOpenerFocus } from "src/ts/settingsShell/settingsOrigin";

    // After the close has flushed, focus goes back to what opened Settings; the helper decides where.
    // The Settings shell does the same for its own screen, and only one of the two is mounted per open.
    onDestroy(() => {
        if(get(settingsOpen)){
            return
        }
        void afterFlush().then(() => {
            if(!get(settingsOpen)){
                restoreOpenerFocus()
            }
        })
    })

    // Only an open overlay answers Back, so nothing registers while settingsOpen is false.
    // The effect reads only the gate.
    $effect(() => {
        if(!$settingsOpen){
            return
        }
        return registerBackHandler(backCloseHandler({
            isOpen: () => get(settingsOpen),
            snapshot: () => `${get(settingsOpen)}|${get(SettingsMenuIndex)}`,
            close: settingsBackClose,
        }))
    })

    // Lite hides the Chat bot page this would select, so Lite opens on the menu.
    if(window.innerWidth >= 900 && $SettingsMenuIndex === -1 && !$isLite){
        $SettingsMenuIndex = 1
    }

</script>
<div class="h-full w-full flex justify-center rs-setting-cont setting-bg">
    <div class="h-full max-w-(--breakpoint-lg) w-full flex relative rs-setting-cont-2">
        {#if window.innerWidth >= 700 || $SettingsMenuIndex === -1}
            <div class="flex h-full flex-col p-4 pt-8 gap-2 overflow-y-auto relative rs-setting-cont-3 shrink-0 bg-darkbg"
                class:w-full={window.innerWidth < 700}
            >
                
                {#if !$isLite}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 1 || $SettingsMenuIndex === 13}
                        class:text-textcolor2={$SettingsMenuIndex !== 1 && $SettingsMenuIndex !== 13}
                        onclick={() => {
                            $SettingsMenuIndex = 1
                            
                    }}>
                        <BotIcon aria-hidden="true" />
                        <span>{language.chatBot}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 18 || $SettingsMenuIndex === 19}
                        class:text-textcolor2={$SettingsMenuIndex !== 18 && $SettingsMenuIndex !== 19}
                        onclick={() => {
                            $SettingsMenuIndex = 18
                    }}>
                        <KeyRoundIcon aria-hidden="true" />
                        <span>{language.settingsShellPageConnections}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 12}
                        class:text-textcolor2={$SettingsMenuIndex !== 12}
                        onclick={() => {
                            $SettingsMenuIndex = 12
                    }}>
                        <ContactIcon aria-hidden="true" />
                        <span>{language.persona}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 2}
                        class:text-textcolor2={$SettingsMenuIndex !== 2}
                        onclick={() => {
                            $SettingsMenuIndex = 2
                    }}>
                        <Sailboat aria-hidden="true" />
                        <span>{language.otherBots}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        data-part="settings-index-display"
                        data-part-critical
                        class:text-textcolor={$SettingsMenuIndex === 3}
                        class:text-textcolor2={$SettingsMenuIndex !== 3}
                        onclick={() => {
                            $SettingsMenuIndex = 3
                    }}>
                        <MonitorIcon aria-hidden="true" />
                        <span>{language.display}</span>
                    </button>
                {/if}
                <button class="flex gap-2 items-center hover:text-textcolor"
                    class:text-textcolor={$SettingsMenuIndex === 10}
                    class:text-textcolor2={$SettingsMenuIndex !== 10}
                    onclick={() => {
                        $SettingsMenuIndex = 10
                }}>
                    <LanguagesIcon aria-hidden="true" />
                    <span>{language.language}</span>
                </button>
                {#if !$isLite}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 11}
                        class:text-textcolor2={$SettingsMenuIndex !== 11}
                        onclick={() => {
                            $SettingsMenuIndex = 11
                    }}>
                        <AccessibilityIcon aria-hidden="true" />
                        <span>{language.accessibility}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 14}
                        class:text-textcolor2={$SettingsMenuIndex !== 14}
                        onclick={() => {
                            $SettingsMenuIndex = 14
                    }}>
                        <PackageIcon aria-hidden="true" />
                        <span>{language.modules}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 4}
                        class:text-textcolor2={$SettingsMenuIndex !== 4}
                        onclick={() => {
                        $SettingsMenuIndex = 4
                    }}>
                        <CodeIcon aria-hidden="true" />
                        <span>{language.plugin}</span>
                    </button>
                {/if}
                <button class="flex gap-2 items-center hover:text-textcolor"
                    class:text-textcolor={$SettingsMenuIndex === 0}
                    class:text-textcolor2={$SettingsMenuIndex !== 0}
                    onclick={() => {
                        $SettingsMenuIndex = 0
                }}>
                    <SaveIcon aria-hidden="true" />
                    <span>{language.backupAndFiles}</span>
                </button>
                <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 20}
                        class:text-textcolor2={$SettingsMenuIndex !== 20}
                        onclick={() => {
                        $SettingsMenuIndex = 20
                    }}>
                        <SquareSlashIcon aria-hidden="true" />
                        <span>{language.settingsShellViewSlashCommands}</span>
                    </button>
                <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 15}
                        class:text-textcolor2={$SettingsMenuIndex !== 15}
                        onclick={() => {
                        $SettingsMenuIndex = 15
                    }}>
                        <KeyboardIcon aria-hidden="true" />
                        <span>{language.hotkey}</span>
                    </button>
                {#if !$isLite}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 17}
                        class:text-textcolor2={$SettingsMenuIndex !== 17}
                        onclick={() => {
                        $SettingsMenuIndex = 17
                    }}>
                        <ChartColumnIcon aria-hidden="true" />
                        <span>{language.settingsShellPageStatistics}</span>
                    </button>
                {/if}
                <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 21}
                        class:text-textcolor2={$SettingsMenuIndex !== 21}
                        onclick={() => {
                        $SettingsMenuIndex = 21
                    }}>
                        <BellIcon aria-hidden="true" />
                        <span>{language.settingsShellPageReminders}</span>
                    </button>
                {#if !$isLite}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 6}
                        class:text-textcolor2={$SettingsMenuIndex !== 6}
                        onclick={() => {
                        $SettingsMenuIndex = 6
                    }}>
                        <ActivityIcon aria-hidden="true" />
                        <span>{language.advancedSettings}</span>
                    </button>
                    {#each additionalSettingsMenu as menu}
                        <button class="flex gap-2 items-center hover:text-textcolor text-textcolor2"
                            onclick={() => {
                                menu.callback()
                        }}>
                            <PluginDefinedIcon ico={menu} />
                            <span>{menu.name}</span>
                        </button>
                    {/each}

                    {#if DBState.db.enableRisuaiProTools}
                        <button class="flex gap-2 items-center hover:text-textcolor"
                            class:text-textcolor={$SettingsMenuIndex === 16}
                            class:text-textcolor2={$SettingsMenuIndex !== 16}
                            onclick={() => {
                            easyPanelStore.open = true
                        }}>
                            <!-- From Lucide Icons, licensed under MIT/ISC License, modified to fit the design. see license from bundled lucide icons. -->
                            <svg width={24} height={24} aria-hidden="true">
                                <defs>
                                    <linearGradient id={`grad1`} x1='0' y1='0' x2='1' y2='0'>
                                    <stop offset='0%' style="stop-color:#587bff"/>
                                    <stop offset='100%' style="stop-color:#00a1ad"/>
                                    </linearGradient>
                                </defs>
                                    <SparkleIcon color="url(#grad1)" aria-hidden="true" />
                            </svg>
                            <span>{language.easyPanel}</span>
                        </button>
                    {/if}
                {/if}
                <SettingsLegalLinks />
                {#if window.innerWidth < 700}
                    <button class="absolute top-2 right-2 hover:text-textcolor2 text-textcolor" aria-label={language.uiCommon.close} onclick={settingsBackClose}> <CircleXIcon size={DBState.db.settingsCloseButtonSize} aria-hidden="true" /> </button>
                {/if}
            </div>
        {/if}
        {#if window.innerWidth >= 700 || $SettingsMenuIndex !== -1}
            {#key $SettingsMenuIndex}
                <div class="grow py-6 px-4 bg-bgcolor flex flex-col text-textcolor overflow-y-auto relative rs-setting-cont-4 min-w-0">
                    {#if $SettingsMenuIndex === 0}
                        <UserSettings />
                    {:else if $SettingsMenuIndex === 1}
                        <BotSettings goPromptTemplate={() => {
                            $SettingsMenuIndex = 13
                        }} />
                    {:else if $SettingsMenuIndex === 2}
                        <OtherBotSettings />
                    {:else if $SettingsMenuIndex === 3}
                        <DisplaySettings />
                    {:else if $SettingsMenuIndex === 4}
                        <PluginSettings />
                    {:else if $SettingsMenuIndex === 6}
                        <AdvancedSettings />
                    {:else if $SettingsMenuIndex === 10}
                        <LanguageSettings/>
                    {:else if $SettingsMenuIndex === 11}
                        <AccessibilitySettings/>
                    {:else if $SettingsMenuIndex === 12}
                        <PersonaSettings/>
                    {:else if $SettingsMenuIndex === 14}
                        <ModuleSettings/>
                    {:else if $SettingsMenuIndex === 13}
                        <PromptSettings onGoBack={() => {
                            $SettingsMenuIndex = 1
                        }}/>
                    {:else if $SettingsMenuIndex === 15 && window.innerWidth >= 768}
                        <HotkeySettings/>
                    {:else if $SettingsMenuIndex === 20}
                        <SlashCommandsSettings/>
                    {:else if $SettingsMenuIndex === 17 && !$isLite}
                        <UsageStatisticsPage/>
                    {:else if $SettingsMenuIndex === 21}
                        <RemindersSettings/>
                    {:else if ($SettingsMenuIndex === 18 || $SettingsMenuIndex === 19) && !$isLite}
                        <ConnectionsShellPage/>
                    {/if}
            </div>
            {/key}
            <button class="absolute top-2 right-2 hover:text-textcolor2 text-textcolor" aria-label={language.uiCommon.close} onclick={settingsBackClose}>
                <CircleXIcon size={DBState.db.settingsCloseButtonSize} aria-hidden="true" />
            </button>
        {/if}
    </div>
</div>
<style>
    .setting-bg{
        background: linear-gradient(to right, var(--risu-theme-darkbg) 50%, var(--risu-theme-bgcolor) 50%);

    }
</style>