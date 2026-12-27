<script lang="ts">
    
    import { DBState } from 'src/ts/stores.svelte';
    import { language } from "../../../lang";
    import { DownloadIcon, HardDriveUploadIcon, PlusIcon, SunIcon, LinkIcon, FolderPlusIcon } from "@lucide/svelte";
    import { addLorebook, addLorebookFolder, exportLoreBook, importLoreBook } from "../../../ts/process/lorebook.svelte";
    import Check from "../../UI/GUI/CheckInput.svelte";
    import NumberInput from "../../UI/GUI/NumberInput.svelte";
    import LoreBookList from "./LoreBookList.svelte";
    import Help from "src/lib/Others/Help.svelte";
    import { selectedCharID } from "src/ts/stores.svelte";
    import { clampLorePicks, LORE_PICKS_DEFAULT, LORE_PICKS_RANGE } from "src/ts/process/memory/chroMemory/lorePicks";
    import { loreProviderNotice, loreStatusOf, loreStatusText, ownerLoreTrace } from "src/ts/process/memory/chroMemory/loreStatus";
    import { LORE_REMOTE_DENSE } from "src/ts/process/memory/chroMemory/loreDense";
    import { loreHasKey } from "src/ts/process/memory/chroMemory/loreSettingsGate";
    import { customLoreFloorOf } from "src/ts/process/memory/chroMemory/settings";
    import { chroLoreTrace } from "src/ts/process/memory/chroMemory/traceStore";
    import { DEFAULT_HYPA_MODEL } from "src/ts/process/memory/embeddingModels";
    import { localModelsBlocked } from "src/ts/process/memory/chroMemory/localModelsOnPhone.svelte";

    let submenu = $state(0)
    const uid = $props.id()

    // The typed cap is clamped on change, so the page never shows a value the recall does not apply; a cleared field
    // removes the key and the default applies.
    function settlePicks(event: Event & { currentTarget: HTMLInputElement }) {
        const owner = DBState.db.characters[$selectedCharID]
        const value = clampLorePicks(owner.loreMaxPicks)
        if(value === null){
            delete owner.loreMaxPicks
        }
        else{
            owner.loreMaxPicks = value
        }
        event.currentTarget.value = value === null ? '' : String(value)
    }

    const loreDenseSettings = $derived({
        model: DBState.db.hypaModel || DEFAULT_HYPA_MODEL,
        mobile: localModelsBlocked(),
        remoteEnabled: LORE_REMOTE_DENSE,
        hasKey: loreHasKey(DBState.db.hypaModel || DEFAULT_HYPA_MODEL, DBState.db),
        customFloor: customLoreFloorOf(DBState.db.ltmSettings),
        customUrl: DBState.db.hypaCustomSettings?.url,
    })
    const loreStatus = $derived(loreStatusText(loreStatusOf({
        ...loreDenseSettings,
        trace: ownerLoreTrace($chroLoreTrace, DBState.db.characters[$selectedCharID]?.chaId),
    })))
    const providerLine = $derived.by(() => {
        const notice = loreProviderNotice(loreDenseSettings)
        return notice === null ? null : loreStatusText(notice)
    })

    // An upstream card export writes `loreExt` as the card extensions, so the stored copy follows the option.
    function syncLoreExtFlag(name: 'risu_fullWordAsciiBoundary' | 'risu_cjkWordStart', on: boolean) {
        const char = DBState.db.characters[$selectedCharID]
        if(char.type === 'group'){
            return
        }
        if(on){
            char.loreExt = { ...char.loreExt, [name]: true }
        }
        else if(char.loreExt){
            delete char.loreExt[name]
        }
    }

    function isAllCharacterLoreAlwaysActive() {
        const globalLore = DBState.db.characters[$selectedCharID].globalLore;
        return globalLore && globalLore.every((book) => book.alwaysActive);
    }

    function isAllChatLoreAlwaysActive() {
        const localLore = DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].localLore;
        return localLore && localLore.every((book) => book.alwaysActive);
    }

    function toggleCharacterLoreAlwaysActive() {
        const globalLore = DBState.db.characters[$selectedCharID].globalLore;

        if (!globalLore) return;
        
        const allActive = globalLore.every((book) => book.alwaysActive);
        
        globalLore.forEach((book) => {
            book.alwaysActive = !allActive;
        });
    }

    function toggleChatLoreAlwaysActive() {
        const localLore = DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].localLore;

        if (!localLore) return;

        const allActive = localLore.every((book) => book.alwaysActive);

        localLore.forEach((book) => {
            book.alwaysActive = !allActive;
        });
    }
</script>

<div class="flex w-full rounded-md border border-selected">
    <button onclick={() => {
        submenu = 0
    }} class="p-2 flex-1" class:bg-selected={submenu === 0}>
        <span>{DBState.db.characters[$selectedCharID].type === 'group' ? language.group : language.character}</span>
    </button>
    <button onclick={() => {
        submenu = 1
    }} class="p2 flex-1 border-r border-l border-selected" class:bg-selected={submenu === 1}>
        <span>{language.Chat}</span>
    </button>
    <button onclick={() => {
        submenu = 2
    }} class="p-2 flex-1" class:bg-selected={submenu === 2}>
        <span>{language.settings}</span>
    </button>
</div>
{#if submenu !== 2}
    <span class="text-textcolor2 mt-2 mb-6 text-sm">{submenu === 0 ? DBState.db.characters[$selectedCharID].type === 'group' ? language.groupLoreInfo : language.globalLoreInfo : language.localLoreInfo}</span>
    <LoreBookList submenu={submenu} />
{:else}
    {#if DBState.db.characters[$selectedCharID].loreSettings}
        <div class="flex items-center mt-4">
            <Check check={false} onChange={() => {
                DBState.db.characters[$selectedCharID].loreSettings = undefined
            }}
            name={language.useGlobalSettings}
            />
        </div>
        <div class="flex items-center mt-4">
            <Check bind:check={DBState.db.characters[$selectedCharID].loreSettings.recursiveScanning} name={language.recursiveScanning}/>
        </div>
        <div class="flex items-center mt-4">
            <Check bind:check={DBState.db.characters[$selectedCharID].loreSettings.fullWordMatching} name={language.fullWordMatching}/>
        </div>
        <div class="flex items-center mt-4">
            <Check bind:check={DBState.db.characters[$selectedCharID].loreSettings.fullWordAsciiBoundary} onChange={(on) => {
                syncLoreExtFlag('risu_fullWordAsciiBoundary', on)
            }} name={language.fullWordAsciiBoundary}><Help key="fullWordAsciiBoundary"/></Check>
        </div>
        <div class="flex items-center mt-4">
            <Check bind:check={DBState.db.characters[$selectedCharID].loreSettings.cjkWordStart} onChange={(on) => {
                syncLoreExtFlag('risu_cjkWordStart', on)
            }} name={language.cjkWordStart}><Help key="cjkWordStart"/></Check>
        </div>
        <span id="{uid}-scan-depth" class="text-textcolor mt-4 mb-2">{language.loreBookDepth}</span>
        <NumberInput size="sm" min={0} labelId="{uid}-scan-depth" bind:value={DBState.db.characters[$selectedCharID].loreSettings.scanDepth} />
        <span id="{uid}-token-budget" class="text-textcolor">{language.loreBookToken}</span>
        <NumberInput size="sm" min={0} labelId="{uid}-token-budget" bind:value={DBState.db.characters[$selectedCharID].loreSettings.tokenBudget} />
    {:else}
        <div class="flex items-center mt-4">
            <Check check={true} onChange={() => {
                DBState.db.characters[$selectedCharID].loreSettings = {
                    tokenBudget: DBState.db.loreBookToken,
                    scanDepth:DBState.db.loreBookDepth,
                    recursiveScanning: false
                }
            }}
            name={language.useGlobalSettings}
            />
        </div>
    {/if}
    <div class="flex items-center mt-4">
        {#if DBState.db.useExperimental}
            <Check bind:check={DBState.db.characters[$selectedCharID].lorePlus}
                name={language.lorePlus}
            ><Help key="lorePlus"></Help><Help key="experimental"></Help></Check>
        {/if}

    </div>
    {#if DBState.db.useExperimental && DBState.db.characters[$selectedCharID].lorePlus === true}
        <span id="{uid}-lore-picks" class="text-textcolor mt-4 mb-2">{language.lorePlusMaxPicks}</span>
        <NumberInput size="sm" min={LORE_PICKS_RANGE.min} max={LORE_PICKS_RANGE.max} placeholder={String(LORE_PICKS_DEFAULT)} labelId="{uid}-lore-picks" bind:value={DBState.db.characters[$selectedCharID].loreMaxPicks} onChange={settlePicks} />
        <span class="text-textcolor2 text-sm">{loreStatus}</span>
        {#if providerLine !== null}
            <span class="text-textcolor2 text-sm">{providerLine}</span>
        {/if}
    {/if}
{/if}
{#if submenu !== 2}

<div class="text-textcolor2 mt-2 flex">
    <button onclick={() => {addLorebook(submenu)}} aria-label={language.add} class="hover:text-textcolor cursor-pointer">
        <PlusIcon aria-hidden="true" />
    </button>
    <button onclick={() => {
        exportLoreBook(submenu === 0 ? 'global' : 'local')
    }} aria-label={language.export} class="hover:text-textcolor ml-1  cursor-pointer">
        <DownloadIcon aria-hidden="true" />
    </button>
    <button onclick={() => {
        addLorebookFolder(submenu)
    }} aria-label={language.chatShellNewFolder} class="hover:text-textcolor ml-2  cursor-pointer">
        <FolderPlusIcon aria-hidden="true" />
    </button>
    <button onclick={() => {
        importLoreBook(submenu === 0 ? 'global' : 'local')
    }} aria-label={language.import} class="hover:text-textcolor ml-2  cursor-pointer">
        <HardDriveUploadIcon aria-hidden="true" />
    </button>
    {#if DBState.db.bulkEnabling}
        <button onclick={() => {
            toggleCharacterLoreAlwaysActive()
        }} class="hover:text-textcolor ml-2 cursor-pointer flex items-center gap-1">
            {#if isAllCharacterLoreAlwaysActive()}
                <SunIcon aria-hidden="true" />
            {:else}
                <LinkIcon aria-hidden="true" />
            {/if}
            <span class="text-xs">{language.sidebarUi.loreScopeChar}</span>
        </button>
        <button onclick={() => {
            toggleChatLoreAlwaysActive()
        }} class="hover:text-textcolor ml-2 cursor-pointer flex items-center gap-1">
            {#if isAllChatLoreAlwaysActive()}
                <SunIcon aria-hidden="true" />
            {:else}
                <LinkIcon aria-hidden="true" />
            {/if}
            <span class="text-xs">{language.sidebarUi.loreScopeChat}</span>
        </button>
    {/if}
</div>
{/if}