<script lang="ts">
    import HomeRoleplay from './HomeRoleplay.svelte'
    import '../../../styles/home-tokens.css'
    import '../../../styles/home-roles.css'
    import '../../../styles/home-pack-base.css'
    import '../../../styles/home-light-base.css'
    import NexusNetworkBackground from '../../Nexus/network/NexusNetworkBackground.svelte'
    import { chatSurface } from '../../ChatScreens/chatSurface.svelte'
    import { coversPage } from 'src/ts/alertEscape'
    import { DBState, OpenRealmStore, alertStore, sideBarStore } from 'src/ts/stores.svelte'
    import HomeDrawer from './HomeDrawer.svelte'
    import HomeTopBar from './HomeTopBar.svelte'
    import { holdHomeChrome } from './homeChrome.svelte'
    import { homeBand } from './homeLayout'
    import { BUILT_HOME_MODES, resolveHomeMode } from './homeSwitcher'
    import { beginHomeMode, homeMode } from './homeMode.svelte'
    import { startHomeView } from './homeView.svelte'
    import { ColorSchemeTypeStore } from 'src/ts/gui/surfaceTone'
    import { modalLayerOpen } from 'src/lib/Nexus/pattern/modalLayers.svelte'
    import { declareSurface } from '../../../ts/themePack/surfaceGate.svelte'

    // Every creation starts at the top of the landing: a selection change, the language remount and a return
    // to Home all create a fresh shell. Covers (Settings, Studio) keep it mounted. The one exception is the
    // return from a Home-opened Studio visit, which reveals the library once (`resumedLibrary`).
    const resumedLibrary = startHomeView()

    // Every creation reads the remembered mode afresh; the read never writes the stored value back.
    beginHomeMode()

    // One-shot: the Roleplay Home that exists when the Studio visit ends takes the reveal, and a Roleplay Home
    // created later by a mode switch never repeats it.
    let resumePending = resumedLibrary
    function takeResume(): boolean {
        const pending = resumePending
        resumePending = false
        return pending
    }

    // The mode Home shows: the requested mode clamped live to the modes that are shown and built, so hiding the
    // shown mode falls back at once. The fallback is never stored.
    const mode = $derived(resolveHomeMode(
        homeMode.selected,
        { visibleModes: DBState.db.visibleModes, hideUnusedModes: DBState.db.hideUnusedModes },
        BUILT_HOME_MODES,
    ))

    // Home's width band is read here and nowhere else; the chat shell keeps its own bands.
    let viewportWidth = $state(window.innerWidth)
    const band = $derived(homeBand(viewportWidth))

    // The phone landing: the Realm view is closed and the band is phone. Only here are the menu button and
    // the drawer offered.
    const phoneLanding = $derived(!$OpenRealmStore && band === 'phone')
    let drawerOpen = $state(false)
    let menuButton: HTMLElement | null = $state(null)
    const uid = $props.id()
    const drawerId = `${uid}-home-drawer`

    // Runs before the first render and on every change, so the sidebar arrow never shows for a
    // frame on the phone landing. The shell holds the flag only while the phone landing shows; leaving
    // the landing and unmounting release it, and a release never clears the hold of a shell built
    // before this one was destroyed. The release-then-rehold on a re-run is intended: do not turn it
    // into a write-only-on-change. Arriving on the phone landing closes a legacy sidebar overlay that
    // was already open: it is not modal here, and the arrow that reopens it is gone. `sideBarStore` is
    // read only here, at that point.
    $effect.pre(() => {
        if (!phoneLanding) return
        sideBarStore.set(false)
        return holdHomeChrome('phoneDrawer')
    })

    // The sidebar's Home look holds for the shell's whole life, Realm view included. It reads nothing,
    // so it runs once before the first render and releases on destroy.
    $effect.pre(() => holdHomeChrome('landing'))

    // A themed Home sheet is on only while this shell is mounted and no cover hides it.
    $effect(() => declareSurface('home'))

    // The drawer goes with the phone landing: a resize out of the band and the Realm view both end it, so it
    // never comes back by itself.
    $effect(() => {
        if (!phoneLanding) {
            drawerOpen = false
        }
    })

    let landingRoot: HTMLElement | null = $state(null)

    // The network lattice exists from two animation frames after the shell's creation on, so its cost is not
    // part of the first frames. Once armed it stays armed for the shell's life.
    let latticeArmed = $state(false)
    $effect(() => {
        let second = 0
        const first = requestAnimationFrame(() => {
            second = requestAnimationFrame(() => {
                latticeArmed = true
            })
        })
        return () => {
            cancelAnimationFrame(first)
            cancelAnimationFrame(second)
        }
    })

    // Only the wide band animates; the phone and mid bands show one coarse still frame. A covered page (a
    // hidden chat surface, a page-covering alert, any open modal layer) runs no field. A user background image
    // replaces the lattice.
    const latticeStill = $derived(band !== 'wide')
    const latticePaused = $derived(chatSurface.hidden || coversPage($alertStore.type) || modalLayerOpen())
    const latticeShown = $derived(latticeArmed && !DBState.db.customBackground)
    // A custom background image (or the waifu theme wallpaper) sits behind the transparent landing;
    // a scheme-matched scrim keeps Home text at WCAG AA without overriding scheme or pack text colours.
    const hasBackdrop = $derived((DBState.db.customBackground?.length ?? 0) >= 2 || DBState.db.theme === 'waifu')
    // A light scheme and the Lite preset draw the lattice fainter: a light page has less headroom before the
    // links compete with text.
    const latticeSoft = $derived($ColorSchemeTypeStore === 'light' || DBState.db.colorSchemeName === 'lite')

    // A background press may raise a wave; presses on interactive elements and on every named block do not.
    const WAVE_BLOCKERS = 'button, a, input, select, textarea, label, summary, details, [role="button"], [role="tab"], [role="link"], [role="menuitem"], [contenteditable], [data-part]:not([data-part="home-landing"]):not([data-part="home-body"])'
    function canWave(event: PointerEvent): boolean {
        const target = event.target
        if (!(target instanceof Element) || !landingRoot?.contains(target)) return false
        return target.closest(WAVE_BLOCKERS) === null
    }
</script>

<svelte:window bind:innerWidth={viewportWidth} />

{#if latticeShown}
    <!-- A previous sibling of the landing in a positioned parent: it paints first and all Home content paints over
         it with no z-index. The part's opacity cannot exceed the inner alpha. -->
    <div data-part="home-network" aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden text-[color:var(--nexus-edge-strong)] forced-colors:hidden">
        <div class="absolute inset-0 {latticeSoft ? 'opacity-[var(--home-network-alpha-soft)]' : 'opacity-[var(--home-network-alpha)]'}">
            <NexusNetworkBackground still={latticeStill} lowPower={latticeStill} paused={latticePaused} tint="inherit" {canWave} />
        </div>
    </div>
{/if}

<div bind:this={landingRoot} data-part="home-landing" data-layout={band} data-backdrop={hasBackdrop ? '' : undefined} class="home-root relative flex h-full w-full flex-col {hasBackdrop ? 'bg-bgcolor/90' : ''}">
    {#if !$OpenRealmStore}
        <HomeTopBar
            {band}
            {mode}
            bind:menuButton
            {drawerOpen}
            {drawerId}
            onmenu={() => {
                drawerOpen = true
            }}
        />
    {/if}
    {#if mode === 'rp'}
        <HomeRoleplay {band} {takeResume} />
    {/if}
    {#if drawerOpen && phoneLanding}
        <HomeDrawer
            id={drawerId}
            trigger={menuButton}
            onclose={() => {
                drawerOpen = false
            }}
        />
    {/if}
</div>
