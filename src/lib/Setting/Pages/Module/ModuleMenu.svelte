<script lang="ts">
    import { language } from "src/lang";
    import { downloadNotice } from "src/ts/exportNotice";
    import TextInput from "src/lib/UI/GUI/TextInput.svelte";
    import type { loreBook } from "src/ts/storage/database.svelte";
    import LoreBookList from "src/lib/SideBars/LoreBook/LoreBookList.svelte";
    import { parseLorebookImport } from "src/ts/process/lorebook.svelte";
    import { NoLorebookInPng, lorebookExportBytes } from "src/ts/process/lorebookFile";
    import type { RisuModule } from "src/ts/process/modules";
    import { beginBusy } from "src/ts/process/memory/busyActions";
    import { DownloadIcon, FileMusicIcon, FolderPlusIcon, HardDriveUploadIcon, PlusIcon, TrashIcon } from "@lucide/svelte";
    import { assetListElement, assetListUse, createWholeReadBudget, rowAssetUrl, storeRowAssetUrl, type RowAssetUrl } from "src/ts/storage/assetUrlGate";
    import RegexList from "src/lib/SideBars/Scripts/RegexList.svelte";
    import TriggerList from "src/lib/SideBars/Scripts/TriggerList.svelte";
    import Check from "src/lib/UI/GUI/CheckInput.svelte";
    import Help from "src/lib/Others/Help.svelte";
    import ModuleIcon from "src/lib/Setting/Pages/Module/ModuleIcon.svelte";
    import { shownModuleIcon } from "src/ts/process/moduleIcon";
    import StudioToggleLink from "src/lib/Studio/StudioToggleLink.svelte";
    import TextAreaInput from "src/lib/UI/GUI/TextAreaInput.svelte";
    import { getFileSrc, saveAssetFromBlob, downloadFile, pickedAssetLimitBytes } from "src/ts/globalApi.svelte";
    import { reportRefusedAssets, splitByAssetLimit, warnRefusedAssets } from "src/ts/storage/pickedAssetLimit";
    import { alertNormal, alertError } from "src/ts/alert";
    import { exportRegex, importRegex } from "src/ts/process/scripts";
    import { selectMultipleFile, selectMultipleFileObjects, selectSingleFileObject } from "src/ts/util";
    
    import { DBState } from 'src/ts/stores.svelte';
    import { AssetList, toAssetList, toPlainAssetArray, type AssetTuple } from "src/ts/storage/assetList";
    import { onDestroy, untrack } from "svelte";
    import { isModuleStub } from "src/ts/storage/moduleStub";
  import { v4 } from "uuid";

    const uid = $props.id()
    let submenu = $state(0)
    interface Props {
        currentModule: RisuModule;
    }

    let { currentModule = $bindable() }: Props = $props();
    let assetFileExtensions:string[] = $state([])
    let assetUrls:(RowAssetUrl|undefined)[] = $state([])

    // The previews depend on the asset paths and extensions only, so a rename
    // (which replaces the list but keeps every path) does not reload them.
    const assetPreviewKey = $derived.by(() => {
        if(!DBState.db.useAdditionalAssetsPreview || !currentModule?.assets){
            return null
        }
        return currentModule.assets.map((asset) => `${asset[1]}\u0000${asset[2] ?? ''}`).join('\u0001')
    })

    // Not reactive: it only numbers the runs of the effect below, so a run that was superseded cannot store a URL.
    let assetRunId = 0

    $effect.pre(() => {
        const runId = ++assetRunId
        if(assetPreviewKey === null){
            return
        }
        // One budget per run: the whole reads of the list's images together stay within the Android heap.
        const budget = createWholeReadBudget()
        untrack(() => {
            if(currentModule?.assets){
                for(let i = 0; i < currentModule.assets.length; i++){
                    if(currentModule.assets[i].length > 2 && currentModule.assets[i][2]) {
                        assetFileExtensions[i] = currentModule.assets[i][2]
                    } else
                        assetFileExtensions[i] = currentModule.assets[i][1].split('.').pop()
                    // An icon row shows a name box and needs no URL.
                    const use = assetListUse(assetListElement(assetFileExtensions[i]))
                    if(use !== null){
                        const path = currentModule.assets[i][1]
                        const urlPromise = use === 'whole' ? getFileSrc(path, use, budget) : getFileSrc(path, use)
                        urlPromise.then((url) => {
                            if(runId !== assetRunId){
                                return
                            }
                            // Read when the URL settles: the row may name another asset by now.
                            const nowPath = currentModule?.assets?.[i]?.[1]
                            const nowUse = assetListUse(assetListElement(assetFileExtensions[i]))
                            storeRowAssetUrl(assetUrls, i, { path, use, url }, nowPath, nowUse)
                        })
                    }
                }
            }
        })
    });

    // A module's asset list is replaced, never edited in place: an installed
    // `AssetList` is not reactive, so only an assignment re-renders and schedules
    // a save.
    function currentAssetTuples(): AssetTuple[] {
        const list = currentModule.assets ?? []
        return list instanceof AssetList ? toPlainAssetArray(list) : $state.snapshot(list)
    }

    function commitAssets(next: AssetTuple[]){
        currentModule.assets = toAssetList(next)
    }

    function renameAsset(index: number, name: string){
        const next = currentAssetTuples()
        if(!next[index]){
            return
        }
        const row = [...next[index]] as AssetTuple
        row[0] = name
        next[index] = row
        commitAssets(next)
    }

    function removeAsset(index: number){
        const next = currentAssetTuples()
        next.splice(index, 1)
        commitAssets(next)
    }

    const iconText = language.utility.manager.images
    const shownIcon = $derived(shownModuleIcon(currentModule))
    let pickingIcon = $state(false)
    let destroyed = false
    onDestroy(() => {
        destroyed = true
    })

    // The replaced picture is not deleted here: another owner may use the same file, and the asset cleanup removes it
    // once nothing names it.
    async function pickIcon(){
        const target = currentModule
        // Nothing is busy while the chooser is open: a cancelled chooser never resolves on every platform, and it gives
        // the focus back to the button, which a disabled button cannot take.
        const picked = await selectSingleFileObject(['png', 'webp', 'gif', 'jpg', 'jpeg'])
        if(!picked || pickingIcon){
            return
        }
        pickingIcon = true
        try {
            const limit = await pickedAssetLimitBytes()
            if(picked.size > limit){
                reportRefusedAssets([picked], limit)
                return
            }
            const busy = beginBusy('imageAdd')
            try {
                const saved = await saveAssetFromBlob(picked)
                // An editor that closed gave its module back, and the list may hold a stub in its place by now.
                if(destroyed || currentModule !== target){
                    return
                }
                currentModule.icon = saved
            } finally {
                busy.end()
            }
        } catch (error) {
            alertError(`${error}`)
        } finally {
            pickingIcon = false
        }
    }

    function addLorebook(){
        if(Array.isArray(currentModule.lorebook)){
            currentModule.lorebook.push({
                key: '',
                comment: `New Lore`,
                content: '',
                mode: 'normal',
                insertorder: 100,
                alwaysActive: false,
                secondkey: "",
                selective: false
            })

            currentModule.lorebook = currentModule.lorebook
        }
    }

    function addLorebookFolder(){
        if(Array.isArray(currentModule.lorebook)){
            const id = v4()
            currentModule.lorebook.push({
                key: '\uf000folder:' + id,
                comment: `New Folder`,
                content: '',
                mode: 'folder',
                insertorder: 100,
                alwaysActive: false,
                secondkey: "",
                selective: false,
            })

            currentModule.lorebook = currentModule.lorebook
        }
    }

    async function exportLoreBook(){
        try {
            const lore = currentModule.lorebook        
            const stringl = lorebookExportBytes(lore)

            const saved = await downloadFile(`lorebook_export.json`, stringl)
            if(!saved){
                return
            }

            alertNormal(downloadNotice(language.successExport))
        } catch (error) {
            alertError(`${error}`)
        }
    }

    async function importLoreBook(){
        let lore = currentModule.lorebook
        const lorebook = (await selectMultipleFile(['json', 'lorebook', 'png']))
        if(!lorebook){
            return
        }
        try {
            for(const f of lorebook){
                for(const data of parseLorebookImport(f.data)){
                    lore.push(data as loreBook)
                }
            }
        } catch (error) {
            alertError(error instanceof NoLorebookInPng ? language.errors.noData : `${error}`)
        }
    }

    function addRegex(){
        if(Array.isArray(currentModule.regex)){
            currentModule.regex.push({
                comment: "",
                in: "",
                out: "",
                type: "editinput"
            })

            currentModule.regex = currentModule.regex
        }
    }

    function addTrigger(){
        if(Array.isArray(currentModule.trigger)){
            currentModule.trigger.push({
                conditions: [],
                type: 'start',
                comment: '',
                effect: []
            })

            currentModule.trigger = currentModule.trigger
        }
    }
</script>

<!-- A module stub has no body arrays; the tabs would create them on the stub. -->
{#if !isModuleStub(currentModule)}
<div class="flex w-full rounded-md border border-darkborderc mb-4 overflow-x-auto h-16 min-h-16 overflow-y-clip">
    <button onclick={() => {
        submenu = 0
    }} class="p-2 flex-1 border-r border-darkborderc" class:bg-darkbutton={submenu === 0}>
        <span>{language.basicInfo}</span>
    </button>
    <button onclick={() => {
        currentModule.lorebook ??= []
        submenu = 1
    }} class="p2 flex-1 border-r border-darkborderc" class:bg-darkbutton={submenu === 1}>
        <span>{language.loreBook}</span>
    </button>
    <button onclick={() => {
        currentModule.regex ??= []
        submenu = 2
    }} class="p-2 flex-1 border-r border-darkborderc" class:bg-darkbutton={submenu === 2}>
        <span>{language.regexScript}</span>
    </button>
    <button onclick={() => {
        currentModule.trigger ??= [{
            comment: "",
            type: "manual",
            conditions: [],
            effect: [{
                type: "v2Header",
                code: "",
                indent: 0
            }]
        }, {
            comment: "New Event",
            type: 'manual',
            conditions: [],
            effect: []
        }]
        submenu = 3
    }} class="p-2 flex-1 border-r border-darkborderc" class:bg-darkbutton={submenu === 3}>
        <span>{language.triggerScript}</span>
    </button>
    <button onclick={() => {
        if(!currentModule.assets){
            commitAssets([])
        }
        submenu = 5
    }} class="p-2 flex-1" class:bg-darkbutton={submenu === 5}>
        <span>{language.additionalAssets}</span>
    </button>
</div>

{#if submenu === 0}
    <span id="{uid}-name">{language.name}</span>
    <TextInput labelId="{uid}-name" bind:value={currentModule.name} className="mt-1"/>
    <span id="{uid}-description" class="mt-4">{language.description}</span>
    <TextInput labelId="{uid}-description" bind:value={currentModule.description} className="mt-1" size="sm"/>
    <span id="{uid}-icon" class="mt-4">{language.icon}</span>
    <div role="group" aria-labelledby="{uid}-icon" class="mt-1 flex flex-wrap items-center gap-2">
        {#if shownIcon}
            <ModuleIcon icon={shownIcon} size={48} />
        {/if}
        <button type="button" data-testid="module-icon-pick" class="min-h-11 rounded-md border border-darkborderc px-3 enabled:hover:bg-selected enabled:cursor-pointer disabled:text-textcolor2" disabled={pickingIcon} onclick={pickIcon}>{shownIcon ? iconText.changeIcon : iconText.chooseIcon}</button>
        {#if shownIcon}
            <button type="button" data-testid="module-icon-remove" class="min-h-11 rounded-md px-3 text-textcolor2 enabled:hover:text-textcolor enabled:cursor-pointer" disabled={pickingIcon} onclick={() => { currentModule.icon = '' }}>{iconText.removeIcon}</button>
        {/if}
    </div>
    <span class="mt-4"><span id="{uid}-namespace">{language.namespace}</span> <Help key="namespace" /></span>
    <TextInput labelId="{uid}-namespace" bind:value={currentModule.namespace} className="mt-1" size="sm"/>
    <div class="flex items-center mt-4">
        <Check bind:check={() => currentModule.hideIcon ?? false, (v) => currentModule.hideIcon = v} name={language.hideChatIcon}/>
    </div>
    <span class="mt-4"><span id="{uid}-toggle">{language.customPromptTemplateToggle}</span> <Help key='customPromptTemplateToggle' /></span>
    <StudioToggleLink owner={{ type: 'module', moduleId: currentModule.id }} />
    <TextAreaInput labelId="{uid}-toggle" bind:value={currentModule.customModuleToggle}/>
{/if}
{#if submenu === 1 && (Array.isArray(currentModule.lorebook))}
    <LoreBookList externalLoreBooks={currentModule.lorebook} />
    <div class="text-textcolor2 mt-2 flex">
        <button onclick={() => {addLorebook()}} class="hover:text-textcolor cursor-pointer ml-1" aria-label={language.add}>
            <PlusIcon aria-hidden="true" />
        </button>
        <button onclick={() => {exportLoreBook()}} class="hover:text-textcolor cursor-pointer ml-2" aria-label={language.export}>
            <DownloadIcon aria-hidden="true" />
        </button>
        <button onclick={() => {
            addLorebookFolder()
        }} class="hover:text-textcolor ml-2  cursor-pointer" aria-label={language.chatShellNewFolder}>
            <FolderPlusIcon aria-hidden="true" />
        </button>
        <button onclick={() => {importLoreBook()}} class="hover:text-textcolor cursor-pointer ml-2" aria-label={language.import}>
            <HardDriveUploadIcon aria-hidden="true" />
        </button>
    </div>
{/if}

{#if submenu === 2 && (Array.isArray(currentModule.regex))}
    <TextAreaInput bind:value={currentModule.backgroundEmbedding} className="mt-2" placeholder={language.backgroundHTML} label={language.backgroundHTML} size="sm"/>
    <RegexList bind:value={currentModule.regex}/>
    <div class="text-textcolor2 mt-2 flex gap-2">
        <button class="font-medium cursor-pointer hover:text-textcolor" aria-label={language.add} onclick={() => {
            addRegex()
        }}><PlusIcon aria-hidden="true" /></button>
        <button class="font-medium cursor-pointer hover:text-textcolor" aria-label={language.export} onclick={() => {
            exportRegex(currentModule.regex)
        }}><DownloadIcon aria-hidden="true" /></button>
        <button class="font-medium cursor-pointer hover:text-textcolor" aria-label={language.import} onclick={async () => {
            currentModule.regex = await importRegex(currentModule.regex)
        }}><HardDriveUploadIcon aria-hidden="true" /></button>
    </div>
{/if}

{#if submenu === 5 && (Array.isArray(currentModule.assets))}
    <div class="w-full max-w-full border border-selected rounded-md p-2">
        <table class="contain w-full max-w-full tabler mt-2">
            <tbody>
            <tr>
                <th class="font-medium">{language.value}</th>
                <th class="font-medium cursor-pointer w-10">
                    <button class="hover:text-textcolor" aria-label={language.add} onclick={async () => {
                        const da = await selectMultipleFileObjects(['png', 'webp', 'mp4', 'mp3', 'gif', 'jpeg', 'jpg', 'ttf', 'otf', 'css', 'webm', 'woff', 'woff2', 'svg', 'avif'], { nativeSource: true })
                        if(!da){
                            return
                        }
                        const limit = await pickedAssetLimitBytes()
                        const { within, refused } = splitByAssetLimit(da, limit)
                        if(within.length === 0){
                            reportRefusedAssets(refused, limit)
                            return
                        }
                        const busy = beginBusy('assetAdd')
                        try {
                            for(const f of within){
                                const name = f.name
                                const extension = name.split('.').pop().toLowerCase()
                                const imgp = await saveAssetFromBlob(f, extension)
                                // The list is read again after the await, so an asset
                                // added while this one was uploading is kept.
                                commitAssets([...currentAssetTuples(), [name, imgp, extension]])
                            }
                        } catch (error) {
                            warnRefusedAssets(refused, limit)
                            throw error
                        } finally {
                            busy.end()
                        }
                        reportRefusedAssets(refused, limit)
                    }}>
                        <PlusIcon aria-hidden="true" />
                    </button>
                </th>
            </tr>
            {#if (!currentModule.assets) || currentModule.assets.length === 0}
                <tr>
                    <td colspan="3">{language.noData}</td>
                </tr>
            {:else}
                {#each currentModule.assets as assets, i}
                    <tr>
                        <td class="font-medium truncate">
                            {#if DBState.db.useAdditionalAssetsPreview}
                                {@const element = assetListElement(assetFileExtensions[i])}
                                {@const url = rowAssetUrl(assetUrls[i], assets[1], assetListUse(element))}
                                <!-- A URL still being made, or made for another asset or use, is undefined and shows nothing; '' is a URL that was withheld or could not be made, and shows the name box. -->
                                {#if element === 'icon' || url === ''}
                                    <div data-part="asset-name-box" class='w-16 h-16 m-1 rounded-md bg-darkbutton flex flex-col justify-center items-center'>
                                        <FileMusicIcon aria-hidden="true"/>
                                        <div class='w-16 px-1 text-ellipsis whitespace-nowrap overflow-hidden'>{assets[0]}</div>
                                    </div>
                                {:else if url}
                                    {#if element === 'video'}
                                    <!-- svelte-ignore a11y_media_has_caption -->
                                        <video controls class="mt-2 px-2 w-full m-1 rounded-md"><source src={url} type="video/mp4"></video>
                                    {:else if element === 'audio'}
                                        <audio controls class="mt-2 px-2 w-full h-16 m-1 rounded-md" loop><source src={url} type="audio/mpeg"></audio>
                                    {:else}
                                        <img src={url} class="w-16 h-16 m-1 rounded-md" alt={assets[0]}/>
                                    {/if}
                                {/if}
                            {/if}
                            <TextInput label={language.name} fullwidth size="sm" marginBottom bind:value={() => assets[0], (name) => renameAsset(i, name)} placeholder="..." />
                        </td>
                        
                        <th class="font-medium cursor-pointer w-10">
                            <button class="hover:text-draculared" aria-label={language.remove} onclick={() => {
                                removeAsset(i)
                            }}>
                                <TrashIcon aria-hidden="true" />
                            </button>
                        </th>
                    </tr>
                {/each}
            {/if}
            </tbody>
        </table>
    </div>
{/if}

{#if submenu === 3 && (Array.isArray(currentModule.trigger))}
    <TriggerList bind:value={currentModule.trigger} lowLevelAble={currentModule.lowLevelAccess} />

    <div class="flex items-center mt-4">
        <Check bind:check={() => currentModule.lowLevelAccess ?? false, (v) => currentModule.lowLevelAccess = v} name={language.lowLevelAccess}/>
        <span> <Help key="lowLevelAccess" name={language.lowLevelAccess}/></span>
    </div>
{/if}
{/if}