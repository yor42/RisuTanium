<script lang="ts">
    import { onDestroy, tick, untrack } from 'svelte'
    import { LayoutGridIcon, ToolboxIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import MainMenu from '../MainMenu.svelte'
    import HomeEmptyHero from './HomeEmptyHero.svelte'
    import HomeGreeting from './HomeGreeting.svelte'
    import HomeJumpRow from './HomeJumpRow.svelte'
    import HomeLibrary from './HomeLibrary.svelte'
    import { MEASURE } from 'src/ts/process/memory/measureFlag'
    import { bootMark } from 'src/ts/bootMarks'
    import { DBState, OpenRealmStore, PlaygroundStore, selectedCharID } from 'src/ts/stores.svelte'
    import HomeStoryShelf from './HomeStoryShelf.svelte'
    import ActivityGrid from '../Usage/ActivityGrid.svelte'
    import { hasLibraryContent, liveCharacterCount } from './homeEmpties'
    import type { HomeBand } from './homeLayout'
    import { freezeStories, resolveFrozen } from './homeStories'
    import { jumpToSection, revealInScrollContainer, scrollContainerOf } from './homeJump'
    import { engageHomeLibrary, homeView, openHomeLibrary, takeHomeReturnFocus } from './homeView.svelte'
    import { reducedMotionActive } from 'src/ts/chatShell/motionPrefs.svelte'

    interface Props {
        band: HomeBand
        /** Returns true once per Home creation: the one reveal owed after a Home-opened Studio visit. */
        takeResume: () => boolean
    }

    let { band, takeResume }: Props = $props()

    // The Roleplay Home's own state (the story freeze, the deferred library) lives and dies with this component:
    // a mode switch away destroys it and a switch back starts it fresh, like a new arrival at Home.
    // svelte-ignore state_referenced_locally
    const resumedLibrary = takeResume()

    // The story shelf's order, chat labels and last lines are taken once per Roleplay Home, here and not in the
    // shelf: the shelf unmounts when the Realm view opens, and a freeze there would re-sort on every
    // close. Removals, names, pictures, times and the archived state stay live through `resolveFrozen`.
    const frozenStories = untrack(() => freezeStories(DBState.db.characters ?? [], language.settingsPage.unnamed))
    const stories = $derived(resolveFrozen(frozenStories, DBState.db.characters ?? []))

    // The library section exists while any slot would be listed, the Trash included, so the Trash stays
    // reachable. With none, the Create/Import hero is the only content and there is no library to enter.
    const libraryShown = $derived(hasLibraryContent(DBState.db.characters))

    // The same entry contract as the drawer's Playground row and the sidebar rail.
    function openPlayground(): void {
        selectedCharID.set(-1)
        PlaygroundStore.set(1)
    }
    const uid = $props.id()
    const libraryHeadingId = `${uid}-home-library`
    const activityHeadingId = `${uid}-home-activity`

    // The embedded library mounts after the landing has painted, so its mount cost is not part of the first
    // frames: until then the section holds a placeholder of the same height. Once true it stays true for this
    // Roleplay Home's life (a mode switch away destroys it; the Realm view unmounts the landing body, not this
    // component), so a return to the landing mounts the library at once.
    let libraryMounted = $state(false)
    let landingBody: HTMLElement | null = $state(null)
    let placeholder: HTMLElement | null = $state(null)

    // Triggers, each torn down when the library mounts and when this component is destroyed: idle time, armed
    // only after a double animation frame so the first paint is never delayed; and a scroll that brings the
    // placeholder within half a screen. The nearness is never checked at arm time: a fresh scroller emits no
    // scroll event, so a placeholder that starts in view waits for idle.
    $effect(() => {
        if (libraryMounted || !libraryShown || $OpenRealmStore || !landingBody) return
        const scroller = landingBody.firstElementChild
        let firstFrame = 0
        let secondFrame = 0
        let idleHandle = 0
        let timer: ReturnType<typeof setTimeout> | undefined
        const mountLibrary = () => {
            if (MEASURE) bootMark('home-library-mount')
            libraryMounted = true
        }
        const onScroll = () => {
            if (!placeholder || !scroller) return
            const reach = scroller.getBoundingClientRect().bottom + 0.5 * scroller.clientHeight
            if (placeholder.getBoundingClientRect().top < reach) mountLibrary()
        }
        firstFrame = requestAnimationFrame(() => {
            secondFrame = requestAnimationFrame(() => {
                scroller?.addEventListener('scroll', onScroll, { passive: true })
                if (typeof requestIdleCallback === 'function') {
                    idleHandle = requestIdleCallback(mountLibrary, { timeout: 2000 })
                } else {
                    timer = setTimeout(mountLibrary, 0)
                }
            })
        })
        return () => {
            cancelAnimationFrame(firstFrame)
            cancelAnimationFrame(secondFrame)
            if (idleHandle && typeof cancelIdleCallback === 'function') cancelIdleCallback(idleHandle)
            if (timer !== undefined) clearTimeout(timer)
            scroller?.removeEventListener('scroll', onScroll)
        }
    })

    // The re-aim of the latest jump (jumpToSection): a new reveal and this component's destruction both end it.
    let reaim: AbortController | null = null
    onDestroy(() => reaim?.abort())

    // Brings the library into view: mounts it first when it is still deferred (the mount must be in the DOM before
    // anything is scrolled or focused), then scrolls to and focuses the target. The library section wins whenever
    // it exists, the Trash-only case included: the focus goes to the character's Studio control when a Studio
    // visit ended on it and the control is drawn, else to the library heading. With no library content the header
    // hero is the only content and takes both. Resolved inside this landing only.
    async function revealLibrary(focusChaId: string | null): Promise<void> {
        reaim?.abort()
        reaim = new AbortController()
        const { signal } = reaim
        if (!libraryMounted) {
            libraryMounted = true
            await tick()
        }
        const root = landingBody
        if (!root) return
        const scroller = landingBody?.firstElementChild instanceof HTMLElement ? landingBody.firstElementChild : null
        const reduced = reducedMotionActive()
        const section = root.querySelector<HTMLElement>('[data-part="home-library"]')
        if (section) {
            const control = focusChaId === null ? undefined : Array.from(section.querySelectorAll<HTMLElement>('[data-part="library-studio"]'))
                .find((candidate) => candidate.getAttribute('data-cha-id') === focusChaId)
            // The focus never scrolls, so a Studio control deep in the library's own list is brought into view there,
            // right after the focus and again whenever the layout changes while the jump settles; the list is observed
            // too, because the section's height cap keeps the section from resizing when only the list shrinks.
            const inner = control ? scrollContainerOf(control, section) : null
            jumpToSection({
                scroller,
                target: section,
                focus: control ?? section.querySelector<HTMLElement>('[data-jump-target="library"]'),
                reduced,
                signal,
                onLayout: control ? () => revealInScrollContainer(control, section) : undefined,
                observe: inner ? [inner] : [],
            })
            return
        }
        const hero = root.querySelector<HTMLElement>('section[data-part="home-empty-hero"]')
        if (hero) {
            jumpToSection({ scroller, target: hero, focus: hero.querySelector<HTMLElement>('[data-jump-target="home-hero"]'), reduced, signal })
        }
    }

    // The jump row's RisuRealm entry: the same mechanism as the library reveal, on the panel's heading. Resolved
    // inside this landing only; the panel is absent while the Realm view is open, and then nothing happens.
    function jumpToRealm(): void {
        reaim?.abort()
        reaim = new AbortController()
        const root = landingBody
        if (!root) return
        const scroller = landingBody?.firstElementChild instanceof HTMLElement ? landingBody.firstElementChild : null
        jumpToSection({
            scroller,
            target: root.querySelector<HTMLElement>('[data-jump-target="realm"]'),
            reduced: reducedMotionActive(),
            signal: reaim.signal,
        })
    }

    // Each explicit request (`openHomeLibrary`, `requestHomeLibrary`) reveals the library. The counter value read
    // at creation is not a request: a Roleplay Home created after the Studio visit's window starts at the top. One
    // created by that visit's end reveals once instead (`resumedLibrary`).
    let seenRequest = untrack(() => homeView.libraryRequest)
    $effect(() => {
        const request = homeView.libraryRequest
        if (request === seenRequest) return
        seenRequest = request
        untrack(() => {
            void revealLibrary(takeHomeReturnFocus())
        })
    })

    $effect(() => {
        if (!resumedLibrary) return
        untrack(() => {
            void revealLibrary(takeHomeReturnFocus())
        })
    })
</script>

{#snippet homeHeader()}
    <HomeGreeting />
    <HomeJumpRow {band} realmShown={!DBState.db.hideRealm} {libraryShown} liveCount={liveCharacterCount(DBState.db.characters)} onjumprealm={jumpToRealm} />
    <!-- On the phone the drawer carries the Characters and Playground entries. With no library content the
         hero is the only content, so there is no Characters button; the drawer keeps its entry (MC-2931). -->
    {#if band !== 'phone'}
        <div class="mt-2 flex flex-wrap gap-2">
            {#if libraryShown}
                <button
                    type="button"
                    class="flex items-center gap-2 rounded-md border border-borderc/10 bg-darkbg px-4 py-2 text-textcolor hover:bg-selected/50"
                    onclick={openHomeLibrary}
                >
                    <LayoutGridIcon size={18} />
                    {language.character}
                </button>
            {/if}
            <button
                type="button"
                class="flex items-center gap-2 rounded-md border border-borderc/10 bg-darkbg px-4 py-2 text-textcolor hover:bg-selected/50"
                onclick={openPlayground}
            >
                <ToolboxIcon size={18} />
                {language.playground.playground}
            </button>
        </div>
    {/if}
    <!-- The compact token grid: shown with the library, since a Home with only the Create/Import hero has no usage yet. -->
    {#if libraryShown}
        <section data-part="home-activity" aria-labelledby={activityHeadingId} class="mt-4">
            <h2 id={activityHeadingId} data-part="home-heading" class="mb-[var(--home-space-4)] text-[length:var(--home-text-sm)] font-bold text-[color:var(--home-ink-2)]">{language.usageStats.activityTitle}</h2>
            <ActivityGrid variant="compact" />
        </section>
    {/if}
    <HomeEmptyHero />
{/snippet}

{#snippet homeStage()}
    {#if stories.length > 0}
        <HomeStoryShelf {stories} {band} />
    {/if}
    {#if libraryShown}
        <!--
          The library is a bounded section: one scroller-height tall at most (the MainMenu scroller is a size
          container), its list scrolling inside. Any touch inside, in the capture phase so a control that stops
          propagation cannot hide it, marks the library as used this visit and so cancels a pending restore.
        -->
        <section
            data-part="home-library"
            aria-labelledby={libraryHeadingId}
            class="flex max-h-[100cqh] min-h-0 flex-col"
            onpointerdowncapture={engageHomeLibrary}
            onkeydowncapture={engageHomeLibrary}
            onfocusin={engageHomeLibrary}
        >
            <h2
                id={libraryHeadingId}
                tabindex="-1"
                data-jump-target="library"
                data-part="home-heading"
                class="mb-[var(--home-space-8)] border-b-[length:var(--home-hairline)] border-[color:var(--nexus-edge)] pb-[var(--home-space-6)] text-[length:var(--home-text-lg)] font-bold tracking-[var(--home-tracking-h1)]"
            >{language.homeLibraryHeading}</h2>
            <div class="flex min-h-0 flex-1 flex-col">
                {#if libraryMounted}
                    <HomeLibrary />
                {:else}
                    <div bind:this={placeholder} data-part="home-library-placeholder" class="h-[100cqh]" aria-hidden="true"></div>
                {/if}
            </div>
        </section>
    {/if}
{/snippet}

<div bind:this={landingBody} class="min-h-0 flex-1">
    <MainMenu header={homeHeader} stage={stories.length > 0 || libraryShown ? homeStage : undefined} />
</div>
