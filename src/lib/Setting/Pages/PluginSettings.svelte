<script lang="ts">
    import { PlusIcon, TrashIcon, LinkIcon, CodeXmlIcon, PowerIcon, PowerOffIcon, DownloadIcon, Settings2Icon } from "@lucide/svelte";
    import { language } from "src/lang";
    import { alertConfirm, alertError, alertMd, alertNormal, alertSelect } from "src/ts/alert";
    import { TriangleAlert } from '@lucide/svelte';

    import { DBState, hotReloading } from "src/ts/stores.svelte";
    import { checkPluginUpdate, createBlankPlugin, importPlugin, loadPlugins, togglePluginEnabled, updatePlugin } from "src/ts/plugins/plugins.svelte";
    import TextInput from "src/lib/UI/GUI/TextInput.svelte";
    import NumberInput from "src/lib/UI/GUI/NumberInput.svelte";
    import SelectInput from "src/lib/UI/GUI/SelectInput.svelte";
    import OptionInput from "src/lib/UI/GUI/OptionInput.svelte";
    import CheckInput from "src/lib/UI/GUI/CheckInput.svelte";
    import TextAreaInput from "src/lib/UI/GUI/TextAreaInput.svelte";
    import { hotReloadPluginFiles } from "src/ts/plugins/apiV3/developMode";
    import { pluginExportFile } from "src/ts/plugins/pluginExport";
    import { openPluginSettingsMenu } from "src/ts/plugins/pluginSettingsFile";
    import { downloadPluginStarter } from "src/ts/setting/pluginStarterDownload";

    import { pluginAliasIndex, pluginLabel } from "src/ts/plugins/pluginMeta";
    import { isPluginStopped } from "src/ts/plugins/pluginSessionStop";
    import PluginKeepAnswer from "src/lib/Setting/PluginKeepAnswer.svelte";
    import PluginRequestEdits from "src/lib/Setting/PluginRequestEdits.svelte";

    let showParams = $state([])
    // The list shows the display name; the real name is not repeated on this page and prompts keep their own wording.
    const aliasIndex = $derived(pluginAliasIndex(DBState.db))
    const uid = $props.id()
</script>

<h2 class="mb-2 text-2xl font-bold mt-2">{language.plugin}</h2>

<span class="text-draculared text-xs mb-4">{language.pluginWarn}</span>

<CheckInput
    check={DBState.db.pluginSlowNotice === true}
    onChange={(check) => { DBState.db.pluginSlowNotice = check }}
    name={language.pluginsPage.slowNotice}
    className="my-2"
/>

<div class="border-solid border-darkborderc p-2 flex flex-col border-1">
    {#if !DBState.db.plugins || DBState.db.plugins?.length === 0}
        <span class="text-textcolor2">{language.noPlugins}</span>
    {/if}
    {#each DBState.db.plugins as plugin, i}
        {#if i!==0}
        <div
            class="border-darkborderc mt-2 mb-2 w-full border-solid border-b-1 seperator"
        ></div>
        {/if}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div class="flex gap-2" aria-labelledby="show-params" role='button' tabindex="0" onclick={() => {
            if(showParams.includes(i)){
                showParams.splice(showParams.indexOf(i),1)
            }
            else{
                showParams.push(i)
            }
        }}>
            <div class="font-bold grow">
                <span>
                    {pluginLabel(plugin, aliasIndex)}
                </span>
                {#if hotReloading.includes(plugin.name)}
                    <span class="text-sm rounded-sm bg-darkbutton ml-2 px-2 py-1 text-textcolor">
                        {language.settingsPage.hotBadge}
                    </span>
                {/if}
            </div>
            {#if plugin.version === 2}
                <button aria-label={language.settingsPage.warning} class="text-draculared hover:text-textcolor cursor-pointer" onclick={() => {
                    alertMd(language.pluginV2Warning);
                }} >
                    <TriangleAlert aria-hidden="true" />
                </button>
            {/if}

            {#if plugin.customLink}
                {#each plugin.customLink as link}
                    {#if typeof link.link === "string" && (link.link.startsWith("http://") || link.link.startsWith("https://"))}
                        <a
                            href={link.link}
                            target="_blank"
                            rel="nofollow noopener noreferrer"
                            class="text-textcolor2 hover:text-textcolor cursor-pointer"
                            title={link.hoverText}
                            aria-label={link.hoverText || link.link}
                        >
                            <LinkIcon aria-hidden="true"></LinkIcon>
                        </a>
                    {/if}
                {/each}
            {/if}

            {#if plugin.updateURL}
                {#await checkPluginUpdate(plugin) then updateInfo}
                    {#if updateInfo}
                        <button
                            aria-label={language.pluginInstallUpdate}
                            class="text-textcolor hover:text-textcolor2 cursor-pointer"
                            onclick={async () => {
                                const v = await alertConfirm(
                                    language.pluginUpdateFoundInstallIt
                                );
                                if (v) {
                                    updatePlugin(plugin)
                                }
                            }}
                        >
                            <PlusIcon aria-hidden="true" />
                        </button>
                    {/if}
                {/await}
            {/if}

            <button
                class="text-textcolor2 hover:text-textcolor cursor-pointer"
                aria-label={language.export}
                title={language.export}
                onclick={async () => {
                    const file = pluginExportFile(plugin)
                    const { downloadFile } = await import("src/ts/globalApi.svelte")
                    await downloadFile(file.fileName, file.content)
                }}
            >
                <DownloadIcon aria-hidden="true" />
            </button>

            {#if plugin.version !== 1 && plugin.version !== '2.1' && Object.keys(plugin.arguments ?? {}).some((k) => !k.startsWith('hidden_'))}
                <button
                    class="text-textcolor2 hover:text-textcolor cursor-pointer"
                    aria-label={language.pluginSettingsFile.button}
                    title={language.pluginSettingsFile.button}
                    onclick={async () => {
                        // The list is unkeyed: after an await `plugin` can be another row's plugin, so only the name is kept.
                        const name = plugin.name
                        await openPluginSettingsMenu(name, {
                            plugins: () => DBState.db.plugins,
                            select: (items, options) => alertSelect(items, undefined, options),
                            confirm: alertConfirm,
                            notify: alertNormal,
                            fail: alertError,
                            pickFile: async () => (await import("src/ts/util")).selectSingleFile(['json']),
                            download: async (fileName, content) => {
                                const { downloadFile } = await import("src/ts/globalApi.svelte")
                                await downloadFile(fileName, content)
                            },
                            reload: loadPlugins,
                        })
                    }}
                >
                    <Settings2Icon aria-hidden="true" />
                </button>
            {/if}

            <button
                class="text-textcolor2 hover:text-textcolor cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                aria-label={language.enable}
                aria-pressed={!!plugin.enabled}
                disabled={plugin.version === '2.1'}
                onclick={async (e) => {
                    if (plugin.version === '2.1') {
                        return
                    }
                    togglePluginEnabled(plugin)
                    DBState.db.plugins[i] = plugin
                    e.preventDefault()
                }}
            >
                {#if plugin.enabled}
                    <PowerIcon aria-hidden="true" />
                {:else}
                    <PowerOffIcon aria-hidden="true" />
                {/if}
            </button>

            <!--Also, remove button.-->
            <button
                class="text-textcolor2 hover:text-textcolor cursor-pointer"
                aria-label={language.remove}
                onclick={async () => {
                    const target = plugin;
                    const v = await alertConfirm(
                        language.removeConfirm +
                            pluginLabel(target, aliasIndex),
                    );
                    if (v) {
                        let plugins = DBState.db.plugins ?? [];
                        const at = plugins.indexOf(target);
                        if (at === -1) {
                            return;
                        }
                        if (DBState.db.currentPluginProvider === target.name) {
                            DBState.db.currentPluginProvider = "";
                        }
                        plugins.splice(at, 1);
                        DBState.db.plugins = plugins;
                        loadPlugins()
                    }
                }}
            >
                <TrashIcon aria-hidden="true" />
            </button>
        </div>
        {#if plugin.enabled && isPluginStopped(plugin)}
            <span class="text-textcolor2 text-xs">{language.pluginsPage.stoppedRow}</span>
        {/if}
        {#if plugin.version === '3.0'}
            <PluginKeepAnswer name={pluginLabel(plugin, aliasIndex)} script={plugin.script} />
            <PluginRequestEdits name={pluginLabel(plugin, aliasIndex)} script={plugin.script} />
        {/if}
        {#if plugin.version === 1 || plugin.version === '2.1'}
            <span class="text-draculared text-xs">
                {language.pluginVersionWarn
                    .replace("{{plugin_version}}", plugin.version === 1 ? "API V1" : "API V2.1")
                    .replace("{{required_version}}", "API V3")}
            </span>
            <!--List up args-->
        {:else if Object.keys(plugin.arguments).filter((i) => !i.startsWith("hidden_")).length > 0 && showParams.includes(i)}
            <div class="flex flex-col mt-2 bg-dark-900/50 p-3">
                {#each Object.keys(plugin.arguments) as arg, argIndex}
                    {#if !arg.startsWith("hidden_")}
                        {#if typeof(plugin?.argMeta?.[arg]?.divider) === 'string'}
                            {#if plugin?.argMeta?.[arg]?.divider}
                                <div class="flex items-center mt-6">
                                    <div aria-hidden="true" class="w-full border-t border-darkborderc"></div>
                                    <div class="relative flex justify-center">
                                        <span class="px-2 text-sm text-textarea text-nowrap">{plugin?.argMeta?.[arg]?.divider}</span>
                                    </div>
                                    <div aria-hidden="true" class="w-full border-t border-darkborderc"></div>
                                </div>
                            {:else}
                                <div aria-hidden="true" class="w-full border-t border-darkborderc mt-6"></div>
                            {/if}
                        {/if}
                        <span class="mb-2 mt-6" id="{uid}-arg-{i}-{argIndex}">{plugin?.argMeta?.[arg]?.name || arg}</span>
                        {#if plugin?.argMeta?.[arg]?.description}
                            <span class="mb-2 text-sm text-textcolor2">{plugin?.argMeta?.[arg]?.description}</span>
                        {/if}
                        {#if Array.isArray(plugin.arguments[arg])}
                            <SelectInput
                                labelId="{uid}-arg-{i}-{argIndex}" className="mt-2 mb-4"
                                bind:value={
                                    DBState.db.plugins[i].realArg[arg] as string
                                }
                            >
                                {#each plugin.arguments[arg] as a}
                                    <OptionInput value={a}>{a}</OptionInput>
                                {/each}
                            </SelectInput>
                        {:else if plugin.arguments[arg] === "string"}

                            {#if plugin?.argMeta?.[arg]?.textarea}
                                <TextAreaInput
                                    labelId="{uid}-arg-{i}-{argIndex}"
                                    bind:value={
                                        DBState.db.plugins[i].realArg[arg] as string
                                    }
                                    placeholder={plugin?.argMeta?.[arg]?.placeholder}
                                />
                            {:else if plugin?.argMeta?.[arg]?.radio}
                                {#each plugin?.argMeta?.[arg]?.radio?.split(",") as radioOption}
                                    <CheckInput
                                        check={DBState.db.plugins[i].realArg[arg] === (radioOption.split('|').at(-1))}
                                        onChange={(e) => {
                                            if(e){
                                                DBState.db.plugins[i].realArg[arg] = (radioOption.split('|').at(-1))
                                            }
                                        }}
                                        margin={false}
                                        name={radioOption.split('|').at(0)}
                                    />
                                {/each}
                            {:else}
                                <TextInput
                                    labelId="{uid}-arg-{i}-{argIndex}"
                                    bind:value={
                                        DBState.db.plugins[i].realArg[arg] as string
                                    }
                                    placeholder={plugin?.argMeta?.[arg]?.placeholder}
                                />
                            {/if}
                        {:else if plugin.arguments[arg] === "int"}
                            {#if plugin?.argMeta?.[arg]?.checkbox}
                                <CheckInput
                                    check={DBState.db.plugins[i].realArg[arg] === '1'}
                                    onChange={(e) => {
                                        DBState.db.plugins[i].realArg[arg] = e ? '1' : '0'
                                    }}
                                    margin={false}
                                    name={
                                        plugin?.argMeta?.[arg]?.checkbox === '1' ? language.enable : plugin?.argMeta?.[arg]?.checkbox
                                    }
                                />
                            {:else if plugin?.argMeta?.[arg]?.radio}
                                {#each plugin?.argMeta?.[arg]?.radio?.split(",") as radioOption}
                                    <CheckInput
                                        check={DBState.db.plugins[i].realArg[arg] === parseInt(radioOption.split('|').at(-1))}
                                        onChange={(e) => {
                                            if(e){
                                                DBState.db.plugins[i].realArg[arg] = parseInt(radioOption.split('|').at(-1))
                                            }
                                        }}
                                        margin={false}
                                        name={radioOption.split('|').at(0)}
                                    />
                                {/each}
                            {:else}
                                <NumberInput
                                    labelId="{uid}-arg-{i}-{argIndex}"
                                    bind:value={
                                        DBState.db.plugins[i].realArg[arg] as number
                                    }
                                    placeholder={plugin?.argMeta?.[arg]?.placeholder}
                                />
                            {/if}
                        {/if}
                    {/if}
                {/each}
            </div>
        {/if}
    {/each}
</div>
<div class="text-textcolor2 mt-2 flex gap-2">
    <button
        onclick={() => {
            importPlugin()
        }}
        aria-label={language.pluginsPage.add}
        class="hover:text-textcolor cursor-pointer"
    >
        <PlusIcon aria-hidden="true" />
    </button>

    <button
        onclick={async () => {
            const v = parseInt(await alertSelect([
                language.alerts.importPluginHotReload,
                language.alerts.downloadPluginTemplate,
                language.cancel
            ], undefined, { cancel: '2' }))
            switch(v){
                case 0:
                    await hotReloadPluginFiles()
                    break;
                case 1:
                    await downloadPluginStarter({
                        fetcher: (url) => fetch(url),
                        download: async (fileName, data) => {
                            const { downloadFile } = await import("src/ts/globalApi.svelte")
                            return downloadFile(fileName, data)
                        },
                        fail: () => alertError(language.pluginsPage.starterFailed),
                    })
                    break;
            }
        }}
        aria-label={language.pluginsPage.devTools}
        class="hover:text-textcolor cursor-pointer"
    >
        <CodeXmlIcon aria-hidden="true" />
    </button>
</div>
