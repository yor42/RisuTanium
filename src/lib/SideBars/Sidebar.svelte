<script lang="ts">
    import {
    CharEmotion,
    DynamicGUI,
    botMakerMode,
    selectedCharID,
    settingsOpen,
    sideBarClosing,
    sideBarStore,
    OpenRealmStore,
    PlaygroundStore,

    QuickSettings,

    additionalHamburgerMenu


  } from "../../ts/stores.svelte";
    import { setDatabase } from "../../ts/storage/database.svelte";
    import { DBState } from 'src/ts/stores.svelte';
    import BarIcon from "./BarIcon.svelte";
    import UtilityWaiting, { waitingLabel } from "../Utility/UtilityWaiting.svelte";
    import { parkedCount } from "../../ts/process/utility/utilityParkedQuestions.svelte";
    import {
    ToolboxIcon,
    Settings,
    ListIcon,
    LayoutGridIcon,
    HomeIcon,
    WrenchIcon,
    User2Icon,
    XIcon,
    ArrowLeft,
  } from "@lucide/svelte";
    import { language } from "../../lang";
    import SidebarRail from "./SidebarRail.svelte";
  import { sideBarSize } from "src/ts/gui/guisize";
    import SideChatList from "./SideChatList.svelte";
    import PluginDefinedIcon from "../Others/PluginDefinedIcon.svelte";
    import { panelFollowView, panelGestureAttachment } from "./panelGestureBinding";
    import { followPanelWidth, WIDE_LAYOUT_MIN_PX } from "./panelGesture";
    import { shellEligible } from "../../ts/chatShell/shellSwitch.svelte";
    import { takeOverlayReturnFocus } from "../../ts/chatShell/overlayFocus";
    import { hasOpenShell, onShellOpen } from "../Nexus/pattern/patternFocus";
    import { holdModalLayer } from "../Nexus/pattern/modalLayers.svelte";
    import { loadSidebarPanel } from "./loadSidebarPanel";
    import { showHomeLanding } from "../UI/Home/homeView.svelte";
    import { closePlainChat } from "../../ts/plainChat";
    import { plainChatTarget } from "../../ts/chatOpeningState.svelte";
    import PlainChatList from "../ChatScreens/PlainChatList.svelte";
    import { ownScheme } from "../UI/ownScheme.svelte";
    import { homeChrome } from "../UI/Home/homeChrome.svelte";
  let sideBarMode = $state(0);
  let editMode = $state(false);
  let menuMode = $state(0);
  let devTool = $state(false)

  // Panels the Home look and the chat list do not need load on first use. A chunk that cannot load falls back to the
  // chat list (or, for the shell, closes the sidebar) and is reported, so the sidebar never stays empty.
  const loadQuickSettings = () => loadSidebarPanel(() => import("../Others/QuickSettingsGUI.svelte"), () => { QuickSettings.open = false })
  const loadCharConfig = () => loadSidebarPanel(() => import("./CharConfig.svelte"), () => { botMakerMode.set(false) })
  const loadDevTool = () => loadSidebarPanel(() => import("./DevTool.svelte"), () => { devTool = false })
  // Sidebar stays mounted while closed; the shell chunk is requested at the first open, so a load failure cannot close
  // a panel nobody has opened and leave it stuck closing.
  let shellRequested = $state(false)
  $effect(() => { if ($sideBarStore) shellRequested = true })
  const loadShellSidebar = () => loadSidebarPanel(() => import("../ChatShell/sidebar/ShellSidebar.svelte"), () => { $sideBarClosing = true })

  function reseter() {
    menuMode = 0;
    sideBarMode = 0;
    editMode = false;
    settingsOpen.set(false);
    CharEmotion.set({});
  }

  interface Props {
    openGrid?: any;
    hidden?: boolean;
  }

  let { openGrid = () => {}, hidden = false }: Props = $props();

  sideBarClosing.set(false)

  // The chat shown as plain text, where the panel shows its character's chats in place of the welcome text. An
  // archived character holds no chats to list.
  const plainList = $derived.by(() => {
    if ($selectedCharID >= 0 || $settingsOpen) {
      return null;
    }
    const target = plainChatTarget();
    if (!target) {
      return null;
    }
    const owner = DBState.db.characters.find((cha) => cha?.chaId === target.chaId);
    return owner && !owner.coldstorage ? target : null;
  });

  // Shell mode: the new chat shell is the active surface, so the panel holds the shell sidebar and
  // there is no rail. Its overlay layouts (the window flag) are modal; the docked layout is not.
  // With the shell not eligible none of this applies and the sidebar is the old one.
  const WIDE_OVERLAY_PX = 360;
  const DOCKED_PX = 280;
  // Follow-the-finger overlay: only in the narrow overlay layout while the new chat shell is the
  // active surface. Everywhere else the panel keeps its width keyframes and the old behaviour.
  const FOLLOW_EASE = 'cubic-bezier(0.2, 0, 0, 1)';
  let viewportWidth = $state(window.innerWidth);
  let panelEl: HTMLDivElement | undefined = $state();
  const shellMode = $derived(shellEligible());
  // The legacy sidebar is rail-only for the Home shell's lifetime, including Realm.
  const homeLook = $derived(homeChrome.landing && !shellMode);
  const railHidden = $derived(hidden && !homeLook);
  const shellOverlay = $derived(shellMode && $DynamicGUI);
  const shellDocked = $derived(shellMode && !$DynamicGUI);
  const followMode = $derived(shellOverlay && viewportWidth < WIDE_LAYOUT_MIN_PX);
  const overlayModal = $derived(shellOverlay && $sideBarStore && !hidden);

  // A resize that mounts this overlay while a sheet or panel is open must not open the sidebar
  // over it: a second modal would take focus from the sheet and inert its host. It mounts closed.
  // The layout at mount is exactly what decides this, so the one-time read is intended.
  // svelte-ignore state_referenced_locally
  if (shellOverlay && $sideBarStore && hasOpenShell()) {
    sideBarStore.set(false);
  }
  const followDriven = $derived(followMode && $panelFollowView.phase !== 'idle');
  const followEnter = $derived(followMode && !$sideBarClosing && !followDriven && !$panelFollowView.entered);
  const followExit = $derived(followMode && $sideBarClosing && !followDriven);
  const followWidth = $derived(followPanelWidth(viewportWidth));

  function followTransform(): string {
    const sign = document.documentElement.dir === 'rtl' ? 1 : -1;
    return `transform: translateX(${sign * (1 - $panelFollowView.progress) * followWidth}px);`;
  }

  function followTransition(): string {
    return $panelFollowView.phase === 'settling'
      ? `transition: transform ${$panelFollowView.durationMs}ms ${FOLLOW_EASE};`
      : 'transition: none;';
  }

  const railStyle = $derived(followDriven ? `${followTransform()} ${followTransition()} animation: none;` : undefined);
  const panelStyle = $derived(
    followMode
      ? `width: ${followWidth}px; min-width: 0;` +
          (followDriven ? ` ${followTransform()} ${followTransition()} animation: none;` : '')
      : shellOverlay
        ? `--sidebar-size: ${WIDE_OVERLAY_PX}px; width: ${WIDE_OVERLAY_PX}px; min-width: 0;`
        : shellDocked
          ? `--sidebar-size: ${DOCKED_PX}px; width: ${DOCKED_PX}px; min-width: ${DOCKED_PX}px;`
          : undefined,
  );
  const backdropStyle = $derived(
    followMode
      ? followDriven
        ? `background-color: rgb(0 0 0); opacity: ${0.5 * $panelFollowView.progress}; ${
            $panelFollowView.phase === 'settling'
              ? `transition: opacity ${$panelFollowView.durationMs}ms ${FOLLOW_EASE};`
              : 'transition: none;'
          } animation: none;`
        : 'background-color: rgb(0 0 0); opacity: 0.5;'
      : undefined,
  );

  function finishPanelClose() {
    sideBarClosing.set(false);
    sideBarStore.set(false);
  }

  // Home removes the panel, so neither an in-flight close nor a rail overlay close can wait for its animation.
  $effect.pre(() => {
    if (homeLook && $sideBarClosing) {
      finishPanelClose();
    }
  });

  function closeFollowPanel() {
    if ($sideBarClosing || $panelFollowView.phase !== 'idle') {
      return;
    }
    $sideBarClosing = true;
  }

  function onWindowKeydown(e: KeyboardEvent) {
    if (overlayModal && e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      closeFollowPanel();
    }
  }

  function onWindowMouseup(e: MouseEvent) {
    // The mouse's back button (button 3) closes the modal panel like Esc.
    if (overlayModal && e.button === 3) {
      e.preventDefault();
      closeFollowPanel();
    }
  }

  // Sheet wins: while a shell is open the overlay does not open, whoever asks. This runs before the
  // inert effect below, so the page is never made inert for an overlay that is already refused.
  $effect.pre(() => {
    if (overlayModal && hasOpenShell()) {
      sideBarStore.set(false);
    }
  });

  // Set when a shell opened outside the panel closed the overlay: focus then belongs to that shell, so
  // the teardown below must not return it to the opener.
  let yieldedToShell = false;

  // A shell that opens outside the panel while the overlay is open lives in the page this overlay made
  // inert, so the overlay closes. A shell hosted inside the panel (a row menu, a delete confirmation)
  // leaves it open.
  $effect(() => {
    if (!overlayModal || !panelEl) {
      return;
    }
    const panel = panelEl;
    return onShellOpen((element) => {
      if (element && !panel.contains(element)) {
        yieldedToShell = true;
        sideBarStore.set(false);
      }
    });
  });

  // While the panel is a modal overlay the rest of the page is inert, focus moves into the
  // panel, and it returns when the modal ends: to the element a keyboard switch named, else the opener.
  $effect(() => {
    if (!overlayModal || !panelEl) {
      return;
    }
    yieldedToShell = false;
    // The inert page is a modal layer: the toast timers pause until this overlay ends.
    const releaseLayer = holdModalLayer();
    // A name left from an earlier overlay does not apply to this one.
    takeOverlayReturnFocus();
    const panel = panelEl;
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    const container = panel.parentElement;
    const inerted: Element[] = [];
    for (const sibling of Array.from(container?.parentElement?.children ?? [])) {
      if (sibling !== container && !sibling.hasAttribute('inert')) {
        sibling.setAttribute('inert', '');
        inerted.push(sibling);
      }
    }
    panel.focus();
    return () => {
      releaseLayer();
      for (const element of inerted) {
        element.removeAttribute('inert');
      }
      const named = takeOverlayReturnFocus()?.() ?? null;
      if (yieldedToShell) {
        return;
      }
      if (named?.isConnected && !named.closest('[inert]')) {
        named.focus();
        if (document.activeElement === named) {
          return;
        }
      }
      if (opener?.isConnected) {
        opener.focus();
      }
    };
  });
</script>
<svelte:window bind:innerWidth={viewportWidth} onkeydown={onWindowKeydown} onmouseup={onWindowMouseup} />
{#if shellMode}
<!-- No rail in shell mode: the panel below holds the shell sidebar. -->
{:else if DBState.db.menuSideBar}
<div
  data-rail-root
  class="h-full w-20 min-w-20 flex-col items-center bg-bgcolor text-textcolor shadow-lg relative rs-sidebar"
  class:editMode
  class:risu-sub-sidebar={$sideBarClosing && !followMode}
  class:risu-sub-sidebar-close={$sideBarClosing && !followMode}
  class:follow-in={followEnter}
  class:follow-out={followExit}
  style={railStyle}
  class:hidden={railHidden}
  class:flex={!railHidden}
  class:home-landing-rail={homeLook}
>
<button
  class="flex items-center justify-center py-2 flex-col gap-1 w-full mt-4"
  class:relative={parkedCount() > 0}
  aria-label={parkedCount() > 0 ? waitingLabel(language.home, parkedCount()) : undefined}
  class:text-textcolor2={!(
    $selectedCharID < 0 &&
    $PlaygroundStore === 0 &&
    !$settingsOpen
  )}
  onclick={() => {
    reseter();
    selectedCharID.set(-1)
    PlaygroundStore.set(0)
    OpenRealmStore.set(false)
    // With Home's stores already at rest these writes notify nobody, so the plain view of a chat ends here.
    closePlainChat()
    showHomeLanding()
  }}
>
  <HomeIcon aria-hidden="true" />
  <span class="text-xs">{language.home}</span>
  <UtilityWaiting kind="badge" />
</button>
<button
  data-part="rail-settings"
  data-part-critical
  use:ownScheme={'escape'}
  class="flex items-center justify-center py-2 flex-col gap-1 w-full"
  class:text-textcolor2={!$settingsOpen}
  onclick={() => {
    if ($settingsOpen) {
      reseter();
      settingsOpen.set(false);
    } else {
      reseter();
      settingsOpen.set(true);
    }
  }}
>
  <Settings aria-hidden="true" />
  <span class="text-xs">{language.settings}</span>
</button>
<button
  class="flex items-center justify-center py-2 flex-col gap-1 w-full"
  class:text-textcolor2={!(
    $selectedCharID >= 0
  )}
  onclick={() => {
    reseter();
    openGrid();

  }}
>
  <User2Icon aria-hidden="true" />
  <span class="text-xs">{language.character}</span>
</button>
<button
  class="flex items-center justify-center py-2 flex-col gap-1 w-full"
  class:text-textcolor2={!(
    $selectedCharID < 0 &&
    $PlaygroundStore !== 0
  )}
  onclick={() => {
    reseter();
    selectedCharID.set(-1)
    PlaygroundStore.set(1)
  }}
>
  <ToolboxIcon aria-hidden="true" />
  <span class="text-xs">{language.playground.playground}</span>
</button>
</div>
{:else}
<div
  data-rail-root
  class="h-full w-20 min-w-20 flex-col items-center bg-bgcolor text-textcolor shadow-lg relative rs-sidebar"
  class:editMode
  class:risu-sub-sidebar={$sideBarClosing && !followMode}
  class:risu-sub-sidebar-close={$sideBarClosing && !followMode}
  class:follow-in={followEnter}
  class:follow-out={followExit}
  style={railStyle}
  class:hidden={railHidden}
  class:flex={!railHidden}
  class:home-landing-rail={homeLook}
>
  {#if !DBState.db.hamburgerButtonBottom}
  <button
    data-risu-hover-on-borderc
    class="flex h-8 min-h-8 w-14 min-w-14 cursor-pointer text-white mt-2 items-center justify-center rounded-md bg-textcolor2 transition-colors hover:bg-borderc"
    class:relative={parkedCount() > 0}
    aria-label={menuMode === 0 ? waitingLabel(language.menu, parkedCount()) : language.menu}
    aria-expanded={menuMode === 1}
    onclick={() => {
      menuMode = 1 - menuMode;
    }}><ListIcon aria-hidden="true" />{#if menuMode === 0}<UtilityWaiting kind="badge" />{/if}
  </button>
  <div data-rail-menu-wrap class="mt-2 border-b border-b-selected w-full relative text-white ">
    {#if menuMode === 1}
      <div data-rail-menu class="absolute w-20 min-w-20 flex border-b-selected border-b bg-bgcolor flex-col items-center pt-2 rounded-b-md z-20 pb-2">
        <div data-part="rail-settings" class="contents">
          <BarIcon
          label={language.settings}
          onClick={() => {
            if ($settingsOpen) {
              reseter();
              settingsOpen.set(false);
            } else {
              reseter();
              settingsOpen.set(true);
            }
          }}><Settings aria-hidden="true" /></BarIcon
          >
        </div>
      <div class="mt-2"></div>
      <BarIcon
        label={waitingLabel(language.home, parkedCount())}
        onClick={() => {
          reseter();
          selectedCharID.set(-1)
          PlaygroundStore.set(0)
          OpenRealmStore.set(false)
          closePlainChat()
          showHomeLanding()
        }}><HomeIcon aria-hidden="true" /></BarIcon>
      <div class="mt-2"></div>
      <BarIcon
        label={language.playground.playground}
        onClick={() => {
          reseter()
          if($selectedCharID === -1 && $PlaygroundStore !== 0){
            PlaygroundStore.set(0)
            return
          }
          selectedCharID.set(-1)
          PlaygroundStore.set(1)
        }}
      ><ToolboxIcon aria-hidden="true" /></BarIcon>
      {#each additionalHamburgerMenu as menu}
        <div class="mt-2"></div>
        <BarIcon
          label={menu.name}
          onClick={() => {
            reseter();
            menu.callback();
          }}>
            <PluginDefinedIcon ico={menu} />
          </BarIcon
        >
      {/each}
      <div class="mt-2"></div>
      <BarIcon
        label={language.character}
        onClick={() => {
          reseter();
          openGrid();
        }}><LayoutGridIcon aria-hidden="true" /></BarIcon
      >
    </div>
    {/if}
  </div>
  {/if}
  <SidebarRail {reseter} {sideBarMode} />
  {#if DBState.db.hamburgerButtonBottom}
  <div data-rail-menu-wrap class="border-t border-t-selected w-full relative text-white ">
    {#if menuMode === 1}
      <div data-rail-menu class="absolute bottom-full w-20 min-w-20 flex border-t-selected border-t bg-bgcolor flex-col items-center pt-2 rounded-t-md z-20 pb-2">
        <div data-part="rail-settings" class="contents">
          <BarIcon
          label={language.settings}
          onClick={() => {
            if ($settingsOpen) {
              reseter();
              settingsOpen.set(false);
            } else {
              reseter();
              settingsOpen.set(true);
            }
          }}><Settings aria-hidden="true" /></BarIcon
          >
        </div>
      <div class="mt-2"></div>
      <BarIcon
        label={waitingLabel(language.home, parkedCount())}
        onClick={() => {
          reseter();
          selectedCharID.set(-1)
          PlaygroundStore.set(0)
          OpenRealmStore.set(false)
          closePlainChat()
          showHomeLanding()
        }}><HomeIcon aria-hidden="true" /></BarIcon>
      <div class="mt-2"></div>
      <BarIcon
        label={language.playground.playground}
        onClick={() => {
          reseter()
          if($selectedCharID === -1 && $PlaygroundStore !== 0){
            PlaygroundStore.set(0)
            return
          }
          selectedCharID.set(-1)
          PlaygroundStore.set(1)
        }}
      ><ToolboxIcon aria-hidden="true" /></BarIcon>
      {#each additionalHamburgerMenu as menu}
        <div class="mt-2"></div>
        <BarIcon
          label={menu.name}
          onClick={() => {
            reseter();
            menu.callback();
          }}>
            <PluginDefinedIcon ico={menu} />
          </BarIcon
        >
      {/each}
      <div class="mt-2"></div>
      <BarIcon
        label={language.character}
        onClick={() => {
          reseter();
          openGrid();
        }}><LayoutGridIcon aria-hidden="true" /></BarIcon
      >
    </div>
    {/if}
  </div>
  <button
    data-risu-hover-on-borderc
    class="flex h-8 min-h-8 w-14 min-w-14 cursor-pointer text-white mb-2 mt-2 items-center justify-center rounded-md bg-textcolor2 transition-colors hover:bg-borderc"
    class:relative={parkedCount() > 0}
    aria-label={menuMode === 0 ? waitingLabel(language.menu, parkedCount()) : language.menu}
    aria-expanded={menuMode === 1}
    onclick={() => {
      menuMode = 1 - menuMode;
    }}><ListIcon aria-hidden="true" />{#if menuMode === 0}<UtilityWaiting kind="badge" />{/if}
  </button>
  {/if}
</div>
{/if}
{#if !homeLook}
<!-- tabindex is -1 only while the panel is a modal dialog, so focus can move into it. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  data-panel-surface
  bind:this={panelEl}
  role={overlayModal ? 'dialog' : undefined}
  aria-label={overlayModal ? language.chatShellSidebar : undefined}
  tabindex={overlayModal ? -1 : undefined}
  style={panelStyle}
  class="setting-area h-full flex-col overflow-y-auto overflow-x-hidden bg-darkbg py-6 text-textcolor max-h-full"
  class:follow-in={followEnter}
  class:follow-out={followExit}
  class:risu-sidebar={!$sideBarClosing && !followMode}
  class:w-96={!shellMode && $sideBarSize === 0}
  class:w-110={!shellMode && $sideBarSize === 1}
  class:w-124={!shellMode && $sideBarSize === 2}
  class:w-138={!shellMode && $sideBarSize === 3}
  class:risu-sidebar-close={$sideBarClosing && !followMode}
  class:min-w-96={!shellMode && !$DynamicGUI && $sideBarSize === 0}
  class:min-w-110={!shellMode && !$DynamicGUI && $sideBarSize === 1}
  class:min-w-124={!shellMode && !$DynamicGUI && $sideBarSize === 2}
  class:min-w-138={!shellMode && !$DynamicGUI && $sideBarSize === 3}
  class:px-2={$DynamicGUI}
  class:px-4={!$DynamicGUI}
  class:dynamic-sidebar={$DynamicGUI}
  class:hidden={hidden}
  class:flex={!hidden}
  onanimationend={() => {
    if ($sideBarClosing) {
      finishPanelClose();
    }
  }}
>
  {#if !shellDocked}
  <!-- Where SideBarArrow draws its close handle (wide desktop), the X is hidden but keeps its space so the layout below does not move. -->
  <button
    class="relative z-10 flex self-end text-textcolor hover:text-textcolor2"
    class:invisible={!$DynamicGUI}
    aria-label={language.closeSidebar}
    title={language.closeSidebar}
    onclick={async () => {
      if($sideBarClosing){
        return
      }
      $sideBarClosing = true;
    }}
  >
    <XIcon size={18} aria-hidden="true" />
  </button>
  {/if}
  {#if shellMode}
    {#if shellRequested}
      {#await loadShellSidebar() then ShellSidebar}
        <ShellSidebar {openGrid} {reseter} />
      {:catch}
        <!-- loadSidebarPanel already closed the sidebar and reported the failure -->
      {/await}
    {/if}
  {:else if sideBarMode === 0}
    {#if plainList}
      <PlainChatList chaId={plainList.chaId} chatId={plainList.chatId} />
    {:else if $selectedCharID < 0 || $settingsOpen}
      <div>
        <h1 class="text-xl">{language.sidebarWelcome}</h1>
        <span class="text-xs text-textcolor2">{language.sidebarWelcomeHint}</span>
      </div>
    {:else if DBState.db.characters[$selectedCharID]?.chaId === '§playground'}
      <SideChatList bind:chara={ DBState.db.characters[$selectedCharID]} />
    {:else}
      <div class="w-full h-8 min-h-8 border-l border-b border-r border-selected relative bottom-6 rounded-b-md flex">
        <button onclick={() => {
          devTool = false
          botMakerMode.set(false)
        }} class="grow border-r border-r-selected rounded-bl-md" class:text-textcolor2={$botMakerMode || devTool}>{language.Chat}</button>
        <button onclick={() => {
          devTool = false
          botMakerMode.set(true)
        }} class="grow rounded-br-md" class:text-textcolor2={!$botMakerMode || devTool}>{language.character}</button>
        {#if DBState.db.enableDevTools}
          <button onclick={() => {
            devTool = true
          }} class="border-l border-l-selected rounded-br-md px-1" class:text-textcolor2={!devTool} aria-label={language.chatShellDevTool} aria-pressed={devTool}>
            <WrenchIcon size={18} aria-hidden="true" />
          </button>
        {/if}
      </div>
      {#if QuickSettings.open}
        {#await loadQuickSettings() then QuickSettingsGui}
          <QuickSettingsGui />
        {:catch}
          <!-- loadSidebarPanel already closed the panel and reported the failure -->
        {/await}
      {:else if devTool}
        {#await loadDevTool() then DevTool}
          <DevTool />
        {:catch}
          <!-- loadSidebarPanel already closed the panel and reported the failure -->
        {/await}
      {:else if $botMakerMode}
        {#await loadCharConfig() then CharConfig}
          <CharConfig />
        {:catch}
          <!-- loadSidebarPanel already closed the panel and reported the failure -->
        {/await}
      {:else}
        <SideChatList bind:chara={ DBState.db.characters[$selectedCharID]} />
      {/if}
    {/if}
  {/if}
</div>
{/if}

{#if $DynamicGUI}
    <div role="button" tabindex="0" aria-label={language.closeSidebar} data-panel-surface {@attach panelGestureAttachment} class="grow h-full min-w-12 relative" class:hidden={hidden} onclick={() => {
      if($sideBarClosing){
        return
      }
      $sideBarClosing = true;
    }}
      onkeydown={(e)=>{
        if(e.target !== e.currentTarget){
            return
        }
        if(e.key === 'Enter' || e.key === ' '){
            e.preventDefault()
            e.currentTarget.click()
        }
      }}
      style={backdropStyle}
      class:sidebar-dark-animation={!$sideBarClosing && !followMode}
      class:sidebar-dark-close-animation={$sideBarClosing && !followMode}
      class:follow-dark-in={followEnter}
      class:follow-dark-out={followExit}>
      <!-- Closing arrow for the overlay: the strip starts at the panel's right edge, so the arrow never sits under the rail or over the panel. A click falls through to the backdrop's own close. -->
      <span data-part="overlay-close-arrow" aria-hidden="true" class="absolute top-3 left-0 h-12 w-12 border-r border-b border-t border-borderc rounded-r-md bg-darkbg flex items-center justify-center text-textcolor opacity-50 hover:opacity-90">
        <ArrowLeft aria-hidden="true" />
      </span>
    </div>

{/if}

<style>
  .editMode {
    min-width: 6rem;
  }
  @keyframes sidebar-transition {
    from {
      width: 0rem;
    }
    to {
      width: var(--sidebar-size);
    }
  }
  @keyframes sidebar-transition-close {
    from {
      width: var(--sidebar-size);
      right:0rem;
    }
    to {
      width: 0rem;
      right: 10rem;
    }
  }
  @keyframes sidebar-transition-non-dynamic {
    from {
      width: 0rem;
      min-width: 0rem;
    }
    to {
      width: var(--sidebar-size);
      min-width: var(--sidebar-size);
    }
  }
  @keyframes sidebar-transition-close-non-dynamic {
    from {
      width: var(--sidebar-size);
      min-width: var(--sidebar-size);
      right:0rem;
    }
    to {
      width: 0rem;
      min-width: 0rem;
      right:3rem;
    }
  }
  @keyframes sub-sidebar-transition {
    from {
      width: 0rem;
      min-width: 0rem;
    }
    to {
      width: 5rem;
      min-width: 5rem;
    }
  }
  @keyframes sub-sidebar-transition-close {
    from {
      width: 5rem;
      min-width: 5rem;
      max-width: 5rem;
      right:0rem;

    }
    to {
      width: 0rem;
      min-width: 0rem;
      max-width: 0rem;
      right: 10rem;
    }
  }
  @keyframes sidebar-dark-animation{
    from {
      background-color: rgba(0,0,0,0);
    }
    to {
      background-color: rgba(0,0,0,0.5);
    }
  }
  @keyframes sidebar-dark-closing-animation{
    from {
      background-color: rgba(0,0,0,0.5);
    }
    to {
      background-color: rgba(0,0,0,0);
    }
  }

  .risu-sidebar:not(.dynamic-sidebar) {
    animation-name: sidebar-transition-non-dynamic;
    animation-duration: var(--risu-animation-speed);
  }
  .risu-sidebar-close:not(.dynamic-sidebar) {
    animation-name: sidebar-transition-close-non-dynamic;
    animation-duration: var(--risu-animation-speed);
    position: relative;
  }
  .risu-sidebar.dynamic-sidebar {
    animation-name: sidebar-transition;
    animation-duration: var(--risu-animation-speed);
  }
  .risu-sidebar-close.dynamic-sidebar {
    animation-name: sidebar-transition-close;
    animation-duration: var(--risu-animation-speed);
    position: relative;
    right: 3rem;
  }


  .risu-sub-sidebar {
    animation-name: sub-sidebar-transition;
    animation-duration: var(--risu-animation-speed);
  }
  .risu-sub-sidebar-close {
    animation-name: sub-sidebar-transition-close;
    animation-duration: var(--risu-animation-speed);
    position: relative;
  }
  .sidebar-dark-animation{
    animation-name: sidebar-dark-animation;
    animation-duration: var(--risu-animation-speed);
    background-color: rgba(0,0,0,0.5)
  }
  .sidebar-dark-close-animation{
    animation-name: sidebar-dark-closing-animation;
    animation-duration: var(--risu-animation-speed);
    background-color: rgba(0,0,0,0)
  }

  /* Follow mode: transform and opacity only, no width keyframes. */
  @keyframes follow-slide-in {
    from { transform: translateX(calc(-1 * min(85vw, 360px))); }
    to { transform: translateX(0); }
  }
  @keyframes follow-slide-out {
    from { transform: translateX(0); }
    to { transform: translateX(calc(-1 * min(85vw, 360px))); }
  }
  @keyframes follow-slide-in-rtl {
    from { transform: translateX(min(85vw, 360px)); }
    to { transform: translateX(0); }
  }
  @keyframes follow-slide-out-rtl {
    from { transform: translateX(0); }
    to { transform: translateX(min(85vw, 360px)); }
  }
  @keyframes follow-dark-in {
    from { opacity: 0; }
    to { opacity: 0.5; }
  }
  @keyframes follow-dark-out {
    from { opacity: 0.5; }
    to { opacity: 0; }
  }
  .follow-in {
    animation: follow-slide-in var(--chat-dur-base, 200ms) var(--chat-ease-out, cubic-bezier(0.2, 0, 0, 1)) backwards;
  }
  .follow-out {
    animation: follow-slide-out var(--chat-dur-base, 200ms) var(--chat-ease-out, cubic-bezier(0.2, 0, 0, 1)) both;
  }
  :global([dir='rtl']) .follow-in {
    animation-name: follow-slide-in-rtl;
  }
  :global([dir='rtl']) .follow-out {
    animation-name: follow-slide-out-rtl;
  }
  .follow-dark-in {
    animation: follow-dark-in var(--chat-dur-base, 200ms) var(--chat-ease-out, cubic-bezier(0.2, 0, 0, 1)) backwards;
  }
  .follow-dark-out {
    animation: follow-dark-out var(--chat-dur-base, 200ms) var(--chat-ease-out, cubic-bezier(0.2, 0, 0, 1)) both;
  }
  @media (prefers-reduced-motion: reduce) {
    .follow-in, .follow-out, .follow-dark-in, .follow-dark-out {
      animation-duration: 120ms;
    }
  }

  /* Home look: a flush darkbg rail with hairline edges. Every rule descends from a Home-only root class,
     and colours are scheme names only; the geometry reads the Home tokens. */
  /* Keep the rail rule in :where() so a user's custom CSS on `.rs-sidebar` still wins. */
  :where(.home-landing-rail) {
    background-color: var(--risu-theme-darkbg);
    box-shadow: none;
    border-inline-end: var(--home-hairline) solid var(--risu-theme-darkborderc);
  }
  .home-landing-rail button[aria-expanded] {
    background-color: var(--risu-theme-darkbutton);
    color: var(--risu-theme-textcolor);
    border-radius: var(--home-control-radius);
  }
  .home-landing-rail button[aria-expanded]:hover {
    background-color: var(--risu-theme-selected);
  }
  .home-landing-rail > button:not([aria-expanded]) {
    border-radius: var(--home-control-radius);
    margin-inline: var(--home-space-2);
    width: calc(100% - 2 * var(--home-space-2));
  }
  .home-landing-rail > button:not([aria-expanded]):hover {
    background-color: var(--risu-theme-darkbutton);
  }
  .home-landing-rail [data-rail-menu-wrap] {
    border-color: var(--risu-theme-darkborderc);
    color: var(--risu-theme-textcolor);
  }
  .home-landing-rail [data-rail-menu] {
    background-color: var(--risu-theme-darkbg);
    border-style: solid;
    border-color: var(--risu-theme-darkborderc);
    border-width: 0;
    border-inline-width: var(--home-hairline);
    border-block-end-width: var(--home-hairline);
    border-start-start-radius: 0;
    border-start-end-radius: 0;
    border-end-start-radius: var(--home-radius-4);
    border-end-end-radius: var(--home-radius-4);
    padding: var(--home-space-4);
  }
  .home-landing-rail [data-rail-menu].border-t {
    border-block-end-width: 0;
    border-block-start-width: var(--home-hairline);
    border-start-start-radius: var(--home-radius-4);
    border-start-end-radius: var(--home-radius-4);
    border-end-start-radius: 0;
    border-end-end-radius: 0;
  }
  .home-landing-rail [data-rail-menu] :global(.ico) {
    background-color: var(--risu-theme-darkbutton);
    border-radius: var(--home-control-radius);
    box-shadow: none;
  }
  .home-landing-rail [data-rail-menu] :global(.ico:hover) {
    background-color: var(--risu-theme-selected);
  }
  .home-landing-rail button:focus-visible,
  .home-landing-rail [data-rail-menu] :global(.ico:focus-visible) {
    outline: 2px solid var(--risu-theme-textcolor);
    outline-offset: 0;
  }
  :global(html.rm) .home-landing-rail button[aria-expanded],
  :global(html.rm) .home-landing-rail [data-rail-menu] :global(.ico),
  :global(html[data-low-power]) .home-landing-rail button[aria-expanded],
  :global(html[data-low-power]) .home-landing-rail [data-rail-menu] :global(.ico),
  :global(html.nexus-low-power) .home-landing-rail button[aria-expanded],
  :global(html.nexus-low-power) .home-landing-rail [data-rail-menu] :global(.ico) {
    transition: none;
  }
</style>
