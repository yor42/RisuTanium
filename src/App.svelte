<script lang="ts">
    import { tick, untrack } from 'svelte';
    import { DynamicGUI, settingsOpen, sideBarStore, ShowRealmFrameStore, openPresetList, openPersonaList, CustomGUISettingMenuStore, loadedStore, alertStore, LoadingStatusState, bookmarkListOpen, popupStore, easyPanelStore, popUpEditorStore, loadoutModalStore, customSideBarConfigDialogStore } from './ts/stores.svelte';
    import Sidebar from './lib/SideBars/Sidebar.svelte';
    import { DBState } from './ts/stores.svelte';
    import ChatScreen from './lib/ChatScreens/ChatScreen.svelte';
    import AlertComp from './lib/Others/AlertComp.svelte';
    import AlertInertScope from './lib/UI/GUI/AlertInertScope.svelte';
    import BootPackEscape from './lib/Others/BootPackEscape.svelte';
    import GridChars from './lib/Others/GridCatalog.svelte';
    import { loadWelcomeFlow as loadWelcomeFlowOnce } from './lib/Others/loadWelcomeFlow';
    import { language } from './lang';
    import { installSettingsOrigin } from './ts/settingsShell/settingsOrigin';
    import { releaseSystemBarsAfterPaint } from './ts/gui/systemBars';
    import { studioOpen } from './ts/studio/studioOpen';
    import { managerOpen } from './ts/manager/managerOpen';
    import { pageStorageModeStore } from './ts/storage/pageStorageMode';
    import { utilityVisible } from './lib/Utility/utilityGate';
    import ManagerCover from './lib/Manager/ManagerCover.svelte';
    import { charGridOpen } from './ts/charGridOpen';
    import { leaveStudio } from './ts/studio/studioBack.svelte';
    import { backCloseHandler, registerBackHandler } from './ts/backHandlers';
    import { registerChatLeaveBack } from './ts/chatLeaveBack';
    import { get } from 'svelte/store';
    import { showRealmInfoStore } from './ts/characterCards';
    import { getDatabase, setDatabase } from './ts/storage/database.svelte';
    import { importDroppedFile } from './ts/dropImport';
    import SavePopupIconComp from './lib/Others/SavePopupIcon.svelte';
    import { ArrowUpIcon, GlobeIcon, PlusIcon } from '@lucide/svelte';
    import { hypaV3ModalOpen, hypaV3ProgressStore } from "./ts/stores.svelte";
    import PopupList from './lib/UI/PopupList.svelte';
    import { createKeepAliveAudio } from './ts/keepAliveAudio';
    import { RISU_APP_INTERNAL_DRAG_TYPE } from './ts/dragTypes';
    import { isAndroidTransport } from './ts/storage/tauriByteTransport';
    import BootScreen from './lib/Others/BootScreen.svelte';
    import { getBootScreen } from './ts/storage/store2/ui/bootScreen.svelte';
    import { chatSurface, installChatSurface } from './lib/ChatScreens/chatSurface.svelte';
    import { installThemePackGate, screenMasked } from './ts/themePack/surfaceGate.svelte';
    import { setSettingsOwnColours } from './ts/gui/colorschemeCore';
    import { installChatOnScreen } from './ts/process/chatOnScreen.svelte';
    import { installReplyNotifications } from './ts/android/replyNotifications.svelte';
    import { startVisibleChatWatcher } from './ts/process/mcp/serverChatGrants.svelte';
    import { installRunNotices } from './ts/process/utility/schedules/runNotices';
    import { installUtilityReplyNotices } from './ts/process/utility/utilityReplyNotice';
    import { setReplyNoticeChatOpener } from './ts/process/replyNotice';
    import { closeHeldRuns, heldRuns } from './ts/process/utility/schedules/heldRunChanges.svelte';
    import { closeHeldServices, heldServices } from './ts/process/utility/schedules/heldRunServices.svelte';
    import { closeOnboardingModal, onboardingModalStore } from './ts/onboardingModal.svelte';
    import ToastHost from './lib/Nexus/pattern/ToastHost.svelte';
    import './styles/overlay-roles.css';
    import './styles/overlay-pack-base.css';
    import TaskHost from './lib/Nexus/pattern/TaskHost.svelte';
    import { returnFocus } from './lib/Nexus/pattern/patternFocus';
    import { hostState as syncHostState } from './ts/syncFolder/hostState.svelte';
    import { coversPage } from './ts/alertEscape';
    import { installAlertFocusReturn } from './ts/alertFocusReturn';
    import { quickChatCompact } from './ts/quickChat/compactController.svelte';
    import { hideSideChatLayer, sideChatLayer } from './lib/SideChat/sideChatLayerState.svelte';
    import NexusBootScreen from './lib/Nexus/boot/NexusBootScreen.svelte';
    import { createLegacyBootTracker } from './lib/Nexus/boot/bootProgress';

    installChatSurface()
    installChatOnScreen()
    installSettingsOrigin()
    installReplyNotifications()
    installRunNotices()
    installUtilityReplyNotices()
    // Loaded on the click: the launch module carries the chat pick.
    setReplyNoticeChatOpener(async (chaId, chatId) => {
        const { openNoticeChat } = await import('./ts/android/launchTarget')
        openNoticeChat(chaId, chatId)
    })
    startVisibleChatWatcher()

    // The tracker lives as long as App, so the step survives a boot question covering the screen.
    const bootTracker = createLegacyBootTracker()
    const bootProgress = $derived(bootTracker.read(LoadingStatusState.text))
    const bootLowPower = isAndroidTransport()


  
    let didFirstSetup: boolean  = $derived(DBState.db?.didFirstSetup)
    // The grid flag outlives App, so each mount starts with the grid closed.
    charGridOpen.set(false)
    // The manager is shown only where this page offers Utility; a flag left set elsewhere covers nothing.
    const managerShown = $derived($managerOpen && utilityVisible($pageStorageModeStore))
    // Settings, Studio and the manager each replace the sidebar and grid and hide the still-mounted chat surface.
    const covered = $derived($settingsOpen || $studioOpen || managerShown)
    // A theme pack's screen sheet is on only while its screen is declared and its own mask is off: chat sits under Settings,
    // Studio and the manager, Studio shows only while it is open.
    const screenState = $derived({ settingsOpen: $settingsOpen, studioOpen: $studioOpen, managerOpen: managerShown })
    installThemePackGate((area) => screenMasked(area, screenState))
    // Settings paints the own scheme at the root in the flush that mounts it. The store is the only tracked read.
    $effect.pre(() => {
        const open = $settingsOpen
        setSettingsOwnColours(open)
    })
    let aprilFools = $state(new Date().getMonth() === 3 && new Date().getDate() === 1)
    let aprilFoolsPage = $state(0)
    let keepingSessionAlive = $state(false)
    let keepAliveAudio: HTMLAudioElement | null = null

    const getMainDropEffect = (e:DragEvent): DataTransfer['dropEffect'] => {
        const types = Array.from(e.dataTransfer?.types ?? [])
        if(types.includes(RISU_APP_INTERNAL_DRAG_TYPE)){
            return 'none'
        }
        return types.includes('Files') ? 'copy' : 'none'
    }

    const markAppInternalDrag = (e:DragEvent) => {
        e.dataTransfer?.setData(RISU_APP_INTERNAL_DRAG_TYPE, 'true')
    }

    // A chunk that cannot load (offline, rotated after a deploy) must not leave Studio open with the chat
    // hidden and no screen: the visit is closed and the failure reported. The handler uses only App's static
    // flag: the subscription installed when the visit opened resets the visit state once the flag goes false, so
    // no lazy import of the Studio state module is made here. That module is a static dependency of App through
    // the Studio Back module, which is why such an import could not fail on its own; no test pins this. If that
    // static import is dropped, for example by reverting the Back bridge below to a flag-only close, the rule is
    // exposed again with no guard, and the throwing-mock test of the failure path must come back. A stale
    // rejection only closes a visit whose chunk is also failing, because it is the same URL with the same outcome.
    const loadStudioScreen = async () => {
        try {
            return await import('./lib/Studio/StudioScreen.svelte')
        } catch (error) {
            studioOpen.set(false)
            const { alertError } = await import('./ts/alert')
            alertError(error instanceof Error ? error : String(error))
            throw error
        }
    }

    // Surfaces Home does not need load on first open. A chunk that cannot load (offline, rotated after a deploy)
    // must not leave the surface open over a blank screen: `close` shuts it, the failure is reported, and the
    // chat or Home underneath stays usable. The one-time first-open chunk load is accepted (MC-9726).
    const lazySurface = <M,>(load: () => Promise<M>, close: () => void) => async (): Promise<M> => {
        try {
            return await load()
        } catch (error) {
            close()
            const { alertError } = await import('./ts/alert')
            alertError(error instanceof Error ? error : String(error))
            throw error
        }
    }
    const loadWelcomeFlow = () => loadWelcomeFlowOnce(() => import('./lib/Others/WelcomeRisu.svelte'))
    const loadSettings = lazySurface(() => import('./lib/SettingsShell/SettingsSurface.svelte'), () => settingsOpen.set(false))
    const loadCustomGUISettingMenu = lazySurface(() => import('./lib/Setting/Pages/CustomGUISettingMenu.svelte'), () => CustomGUISettingMenuStore.set(false))
    // The compact layer pulls in the Utility engine, so it loads on the first Quick Chat press. A chunk that cannot load
    // restores the window without minimizing it, so the load error shown next is visible.
    const loadQuickChatCompact = lazySurface(() => import('./lib/QuickChat/QuickChatCompact.svelte'), () => { void quickChatCompact.restore() })
    // The side-chat layer pulls in the Utility engine, so it loads on the first side-chat entry. A chunk that cannot load hides the layer.
    const loadSideChatLayer = lazySurface(() => import('./lib/SideChat/SideChatLayer.svelte'), hideSideChatLayer)
    const loadRealmPopUp = lazySurface(() => import('./lib/UI/Realm/RealmPopUp.svelte'), () => showRealmInfoStore.set(null))
    const loadRealmFrame = lazySurface(() => import('./lib/UI/Realm/RealmFrame.svelte'), () => ShowRealmFrameStore.set(''))
    const loadBotpreset = lazySurface(() => import('./lib/Setting/botpreset.svelte'), () => openPresetList.set(false))
    const loadListedPersona = lazySurface(() => import('./lib/Setting/listedPersona.svelte'), () => openPersonaList.set(false))
    const loadBookmarkList = lazySurface(() => import('./lib/Others/BookmarkList.svelte'), () => bookmarkListOpen.set(false))
    const loadMemoryModalHost = lazySurface(() => import('./lib/Others/MemoryModalHost.svelte'), () => hypaV3ModalOpen.set(false))
    const loadHypaV3Progress = lazySurface(() => import('./lib/Others/HypaV3Progress.svelte'), () => hypaV3ProgressStore.update((v) => ({ ...v, open: false })))
    const loadEasyPanel = lazySurface(() => import('./lib/Others/ProTools/EasyPanel.svelte'), () => { easyPanelStore.open = false })
    const loadPopupEditor = lazySurface(() => import('./lib/Others/PopupEditor.svelte'), () => { popUpEditorStore.open = false })
    const loadLoadoutModal = lazySurface(() => import('./lib/Others/LoadoutModal.svelte'), () => { loadoutModalStore.open = false })
    // The row of the Data page loads this chunk before a press starts, so no screen of a Sync waits for it.
    const loadSyncHost = lazySurface(() => import('./lib/SyncFolder/SyncHost.svelte'), () => {})
    const loadOnboardingModal = lazySurface(() => import('./lib/Others/OnboardingModal.svelte'), closeOnboardingModal)
    const loadCustomSidebarConfig = lazySurface(() => import('./lib/Others/CustomSidebarConfig.svelte'), () => { customSideBarConfigDialogStore.open = false })
    const loadHeldRunsDialog = lazySurface(() => import('./lib/Utility/ScheduledRunsUndoDialog.svelte'), closeHeldRuns)
    // The dialog is given no trigger: focus returns to the notice's Review button here, once, after the dialog is gone. When the
    // last run ended on close the notice is gone too, `returnFocus` answers false and focus stays where it is.
    let heldOpener: HTMLElement | null = null
    let heldWasOpen = false
    $effect(() => {
        if (heldRuns.open) {
            heldOpener = untrack(() => heldRuns.trigger)
            heldWasOpen = true
            return
        }
        if (!heldWasOpen) return
        heldWasOpen = false
        const target = heldOpener
        heldOpener = null
        void tick().then(() => returnFocus(target))
    })
    const loadHeldServicesDialog = lazySurface(() => import('./lib/Utility/ScheduledServicesDialog.svelte'), closeHeldServices)
    let servicesOpener: HTMLElement | null = null
    let servicesWasOpen = false
    $effect(() => {
        if (heldServices.open) {
            servicesOpener = untrack(() => heldServices.trigger)
            servicesWasOpen = true
            return
        }
        if (!servicesWasOpen) return
        servicesWasOpen = false
        const target = servicesOpener
        servicesOpener = null
        void tick().then(() => returnFocus(target))
    })
    // The legal notice has no surface to fall back to; the report is the usable result, and a reload retries.
    const loadLegal = lazySurface(() => import('./lib/Others/Legal.svelte'), () => {})

    // Script-level on purpose: it must register before any child, so every surface sits above it.
    registerChatLeaveBack()

    // While the flag is set the visit can be left with Back before the lazy chunk has mounted and registered
    // Studio's own layers. The bridge ends the visit as Studio's top layer does. It registers when the flag
    // rises, so it sits above every handler registered before the open and below Studio's layers, which register
    // later, and it is released whenever the flag falls. The handler reads the store at press time.
    $effect(() => {
        if (!$studioOpen) return
        return registerBackHandler(backCloseHandler({
            isOpen: () => get(studioOpen),
            snapshot: () => get(studioOpen),
            close: leaveStudio,
        }))
    })

    // A covering alert hands focus back to the control that was focused when it opened, once it is gone.
    $effect(() => installAlertFocusReturn())

    // The bars keep the boot canvas colour until the app has replaced the boot screen.
    $effect(() => {
        if ($loadedStore) releaseSystemBarsAfterPaint()
    })

</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<main class="flex bg-bg w-full h-full max-w-100vw text-textcolor" ondragover={(e) => {
    const dropEffect = getMainDropEffect(e)
    e.preventDefault()
    e.dataTransfer.dropEffect = dropEffect
}} ondragstart={markAppInternalDrag} ondrop={async (e) => {
    const types = Array.from(e.dataTransfer.types ?? [])
    if (types.includes(RISU_APP_INTERNAL_DRAG_TYPE)) {
        e.preventDefault()
        return
    }
    const file = e.dataTransfer.files[0]
    if (!file) {
        e.preventDefault()
        return
    }
    e.preventDefault()
    await importDroppedFile(file)
}} onclick={() => {
    if(keepingSessionAlive){
        return
    }

    // The Android app keeps the page alive with its foreground service
    // while work is in flight, so the tone would only add a media notification.
    if(isAndroidTransport()){
        return
    }

    const aliveMode = DBState?.db?.keepSessionAlive
    switch(aliveMode){
        case 'sound':{
            console.log("Starting inaudible audio to keep session alive")
            if(!keepAliveAudio){
                keepAliveAudio = createKeepAliveAudio()
                // Paused by the OS or by another app taking audio focus; restart on the next click
                keepAliveAudio.addEventListener('pause', () => {
                    keepingSessionAlive = false
                })
            }
            keepingSessionAlive = true
            keepAliveAudio.play().catch(() => {
                keepingSessionAlive = false
            })
            if('mediaSession' in navigator){
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: 'RisuTanium'
                })
            }
            break
        }
    }

}}>
    <AlertInertScope>
    <!-- The screen chain goes inert while the Quick Chat compact layer or the side-chat layer is shown, so nothing underneath takes a key or focus. -->
    <div style="display: contents" inert={quickChatCompact.view.shown || sideChatLayer.shown}>
    {#if !import.meta.env.VITE_RISU_LEGAL_CONFIGURED}
        {#await loadLegal() then m}
            <m.default />
        {:catch}{/await}
    {:else if getBootScreen() !== null && !$loadedStore}
        <BootScreen />
    {:else if aprilFools}

        <div class="bg-[#212121] w-full h-screen min-h-screen text-black flex relative">
            <div class="w-full max-w-3xl mx-auto py-8 px-4 flex justify-center items-center">
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div class="flex flex-col w-full items-center text-[#bbbbbb]">
                    {#if aprilFoolsPage === 0}
                        <h1 class="text-3xl text-white font-bold mb-6">What can I help you?</h1>
                        <div class="resize-none relative w-full bg-[#303030] rounded-3xl h-[110px] mb-6 text-[#bbbbbb]" placeholder="Ask me" onkeydown={(e) => {
                            if(e.key === 'Enter'){
                                aprilFoolsPage = 1
                            }
                        }}>
                            <textarea class="absolute top-0 left-0 w-full placeholder-[#bbbbbb] rounded-3xl h-full p-4 bg-transparent resize-none" placeholder="Ask me"></textarea>
                            <div class="absolute bottom-2 left-4 flex gap-1.5">
                                <button class="p-2 rounded-full border border-[#bbbbbb30]">
                                    <PlusIcon size={18} color="#bbbbbb" />
                                </button>
                                <button class="p-2 rounded-full border border-[#bbbbbb30]">
                                    <GlobeIcon size={18} color="#bbbbbb" />
                                </button>
                                
                            </div>
                            <div class="absolute bottom-2 right-4 flex">
                                <button class="p-2 rounded-full bg-[#bbbbbb]">
                                    <ArrowUpIcon size={18} color="#00000080" />
                                </button>
                            </div>
                        </div>
                        <!-- svelte-ignore a11y_click_events_have_key_events -->
                        <div class="flex gap-1.5" onclick={() => {
                            aprilFoolsPage = 1
                        }}>
                            <button class="rounded-full border border-[#bbbbbb15] px-4 py-2">
                                <span class="text-[#bbbbbb]">🔍</span>
                                Search
                            </button>
                            <button class="rounded-full border border-[#bbbbbb15] px-4 py-2">
                                <span class="text-[#bbbbbb]">🎮</span>
                                Games
                            </button>
                            <button class="rounded-full border border-[#bbbbbb15] px-4 py-2">
                                <span class="text-[#bbbbbb]">🎨</span>
                                Roleplay
                            </button>
                            <button class="rounded-full border border-[#bbbbbb15] px-4 py-2">
                                More
                            </button>
                        </div>
                    {:else}
                    <h1 class="text-3xl text-white font-bold mb-6">
                        We do not have search results.
                    </h1>
                    <p class="text-[#bbbbbb] mb-6">
                        <!-- svelte-ignore a11y_missing_attribute -->
                        <!-- svelte-ignore a11y_click_events_have_key_events -->
                        <a class="text-blue-500 cursor-pointer" onclick={() => {
                            aprilFoolsPage = 0
                            aprilFools = false
                        }}>
                            Go to RisuTanium  
                        </a>
                    </p>

                    {/if}
                </div>
            </div>
            <span class="absolute top-4 left-4 font-bold text-[#bbbbbb] text-md md:text-lg">RisyGTP 9+ Mytho Ultra Free</span>
        </div>
    {:else if !$loadedStore}
        <NexusBootScreen progress={bootProgress} lowPower={bootLowPower} />
    {:else if $CustomGUISettingMenuStore}
        {#await loadCustomGUISettingMenu() then m}
            <m.default />
        {:catch}{/await}
    {:else if !didFirstSetup}
        {#await loadWelcomeFlow() then Welcome}
            <Welcome />
        {:catch}
            <!-- The failure is reported by loadWelcomeFlow; a reload is the retry, since a failed chunk URL may stay cached as failed. -->
            <div class="flex h-full w-full items-center justify-center bg-bgcolor">
                <button class="bg-darkbutton text-textcolor rounded-md px-4 py-2 hover:bg-selected" onclick={() => location.reload()}>{language.chatShellRetry}</button>
            </div>
        {/await}
    {:else}
        {#if $settingsOpen}
            {#await loadSettings() then m}
                <m.default />
            {:catch}{/await}
        {:else if $studioOpen}
            {#await loadStudioScreen() then studioModule}
                <studioModule.default />
            {:catch}
                <!-- loadStudioScreen has already closed Studio and reported the failure. -->
            {/await}
        {/if}
        <!-- Its own block, not an else branch of the one above: Settings or Studio opened over the manager must not unmount it. -->
        <ManagerCover />
        {#if $charGridOpen}
            {#if !covered}
                <GridChars endGrid={() => {charGridOpen.set(false)}} />
            {/if}
        {:else}
            {#if !covered}
                {#if (!$DynamicGUI)}
                    <Sidebar openGrid={() => {charGridOpen.set(true)}} hidden={!$sideBarStore} />
                {:else}
                    <div class="top-0 w-full h-full left-0 z-30 flex flex-row items-center" class:fixed={$sideBarStore} class:hidden={!$sideBarStore} >
                        <!-- svelte-ignore a11y_click_events_have_key_events -->
                        <Sidebar openGrid={() => {charGridOpen.set(true)}}  hidden={false} />



                    </div>
                {/if}
            {/if}
            <!-- The chat stays mounted while Settings, Studio or the manager is open; display:contents keeps its layout as a direct flex child of main. -->
            <div data-chat-surface style:display={covered ? 'none' : 'contents'} inert={covered}>
                {#key chatSurface.remountEpoch}
                    <ChatScreen />
                {/key}
            </div>
        {/if}
    {/if}
    </div>
    {#if quickChatCompact.view.shown}
        {#await loadQuickChatCompact() then compactModule}
            <compactModule.default onclose={() => { void quickChatCompact.dismiss() }} onopenfull={() => { void quickChatCompact.openFull() }} />
        {:catch}{/await}
    {/if}
    {#if sideChatLayer.shown}
        {#await loadSideChatLayer() then sideChatModule}
            <sideChatModule.default />
        {:catch}{/await}
    {/if}
    </AlertInertScope>
    <!-- Outside every inert scope and the screen chain, so the escape is live over the boot screen and over boot alerts. -->
    <BootPackEscape />
    <!-- display:contents keeps layout unchanged; the host only carries the overlay roles (overlay-roles.css) to every overlay below it. -->
    <div class="overlay-host" style="display: contents">
    {#if $alertStore.type !== 'none'}
        <AlertComp />
    {/if}
    <TaskHost yielded={coversPage($alertStore.type)} />
    <!-- Outside every inert scope: it is what the covered page shows. -->
    {#if syncHostState.screen !== null}
        {#await loadSyncHost() then m}
            <m.default yielded={coversPage($alertStore.type)} />
        {:catch}{/await}
    {/if}
    <AlertInertScope>
    {#if $showRealmInfoStore}
        {#await loadRealmPopUp() then m}
            <m.default bind:openedData={$showRealmInfoStore} />
        {:catch}{/await}
    {/if}
    {#if $ShowRealmFrameStore}
        {#await loadRealmFrame() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    {#if $openPresetList}
        {#await loadBotpreset() then m}
            <m.default close={() => {$openPresetList = false}} />
        {:catch}{/await}
    {/if}
    {#if $openPersonaList}
        {#await loadListedPersona() then m}
            <m.default close={() => {$openPersonaList = false}} />
        {:catch}{/await}
    {/if}
    {#if $bookmarkListOpen}
        {#await loadBookmarkList() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    {#if $hypaV3ModalOpen}
        {#await loadMemoryModalHost() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    <SavePopupIconComp />
    {#if $hypaV3ProgressStore.open}
        {#await loadHypaV3Progress() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    {#if popupStore.children}
        <PopupList />
    {/if}
    {#if easyPanelStore.open}
        {#await loadEasyPanel() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    {#if popUpEditorStore.open}
        {#await loadPopupEditor() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    {#if loadoutModalStore.open}
        {#await loadLoadoutModal() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    {#if onboardingModalStore.open}
        {#await loadOnboardingModal() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    {#if customSideBarConfigDialogStore.open}
        {#await loadCustomSidebarConfig() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    {#if heldRuns.open}
        {#await loadHeldRunsDialog() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    {#if heldServices.open}
        {#await loadHeldServicesDialog() then m}
            <m.default />
        {:catch}{/await}
    {/if}
    </AlertInertScope>
    <ToastHost covered={coversPage($alertStore.type)} />
    </div>
</main>
