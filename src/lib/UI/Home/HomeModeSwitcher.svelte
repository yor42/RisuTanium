<script lang="ts">
    import { language } from 'src/lang'
    import { DBState } from 'src/ts/stores.svelte'
    import type { HomeMode } from 'src/ts/storage/homeModes'
    import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
    import { dismissToast, postToast, type ToastId } from 'src/ts/toast/toastHost.svelte'
    import { utilityVisible } from '../../Utility/utilityGate'
    import { openUtilityEntry } from '../../Utility/hybridEntry'
    import { BUILT_HOME_MODES, availableHomeModes, switcherEntries, type SwitcherEntry } from './homeSwitcher'
    import { homeMode, switchHomeMode } from './homeMode.svelte'
    import {
        activationOf,
        clampCentre,
        createPillGesture,
        nearestIndex,
        nextFocusIndex,
        parseCssPx,
        parseCssTime,
        type PillGesture,
    } from './homeSwitcherPill'

    // The entries follow the stored mode fields through `shownModes`; nothing here writes them, and a
    // switch stores only the remembered mode, through `switchHomeMode`. The thumb rests on the mode
    // Home shows and follows a switch to a built mode (Hybrid and Utility switch while Utility is available).
    // It never follows an open (a navigable mode that is not built as Home content opens its screen) or a held
    // response (a silent toast).
    const utilityAvailable = $derived(utilityVisible($pageStorageModeStore))
    const entries = $derived(switcherEntries({
        visibleModes: DBState.db.visibleModes,
        hideUnusedModes: DBState.db.hideUnusedModes,
    }, availableHomeModes(BUILT_HOME_MODES, utilityAvailable), utilityAvailable ? ['hybrid', 'utility'] : [], homeMode.selected))

    // Two switchers can be mounted together, so the description ids carry the instance id.
    const uid = $props.id()

    const modeNames: Record<HomeMode, () => string> = {
        rp: () => language.settingsShellModesNameRp,
        hybrid: () => language.settingsShellModesNameHybrid,
        utility: () => language.settingsShellModesNameUtility,
    }

    const SETTLE_FALLBACK_MS = 400
    const FOCUS_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
    const SLOP_FALLBACK_PX = 10
    const SWALLOW_CLEAR_MS = 100
    // A session that has seen no event for this long is treated as one whose pointer is already up.
    const STALE_SESSION_MS = 1000

    let track: HTMLDivElement | undefined = $state()

    const currentIndex = $derived(entries.findIndex((entry) => entry.current))

    // Roving tab stop: the focused option while focus is inside, otherwise the current one.
    let focusedMode = $state<HomeMode | null>(null)
    const tabStopMode = $derived(focusedMode ?? entries[Math.max(currentIndex, 0)]?.mode)

    // Horizontal thumb offset in px while a drag moves it; undefined at rest.
    let dragOffset = $state<number | undefined>(undefined)
    // Option nearest the finger while dragging; it takes the text colour only.
    let nearIndex = $state<number | undefined>(undefined)

    // Touch drag session. The gesture exists only between an accepted pointerdown and its end or abort;
    // window listeners exist only while it does. No pointer capture is taken: the pressed option keeps
    // receiving the session's events through implicit touch capture and they bubble to the track.
    let gesture: PillGesture | null = null
    let sessionId = -1
    let lastSeenAt = 0
    let centres: number[] = []
    // After a drag, the click the browser still sends to the pressed option is consumed once.
    let swallowClick = false
    let swallowTimer: ReturnType<typeof setTimeout> | undefined

    let lastActivationAt = Number.NEGATIVE_INFINITY
    let pending = false
    let lastHeldToastId: ToastId | undefined

    function settleMs(): number {
        if (!track) {
            return SETTLE_FALLBACK_MS
        }
        return parseCssTime(getComputedStyle(track).getPropertyValue('--home-mode-settle'), SETTLE_FALLBACK_MS)
    }

    // The current option is a no-op that never touches the settle window; an ignored activation does not
    // extend it either, so the window covers every origin (pointer, key, assistive tech) of navigable and held alike.
    function activate(entry: SwitcherEntry): void {
        const action = activationOf(entry)
        if (action === 'none') {
            return
        }
        const now = Date.now()
        if (now - lastActivationAt < settleMs()) {
            return
        }
        lastActivationAt = now
        if (action === 'switch') {
            switchHomeMode(entry.mode)
            return
        }
        if (action === 'open') {
            if (pending) {
                return
            }
            pending = true
            void Promise.resolve(openUtilityEntry(entry.mode === 'utility' ? 'utility' : 'hybrid')).finally(() => {
                pending = false
            })
            return
        }
        if (lastHeldToastId !== undefined) {
            dismissToast(lastHeldToastId)
        }
        lastHeldToastId = postToast({
            kind: 'info',
            cue: null,
            text: language.homeModeHeldToast(modeNames[entry.mode]()),
        })
    }

    function optionOf(target: EventTarget | null): HTMLElement | null {
        return target instanceof HTMLElement ? target.closest<HTMLElement>('[data-part="home-mode-option"]') : null
    }

    function clearSwallow(): void {
        swallowClick = false
        if (swallowTimer !== undefined) {
            clearTimeout(swallowTimer)
            swallowTimer = undefined
        }
    }

    function onWindowBlur(): void {
        abortSession()
    }

    function onVisibilityChange(): void {
        if (document.visibilityState === 'hidden') {
            abortSession()
        }
    }

    // Ends the session without activating anything; the swallow state is left to the caller.
    function endSession(): void {
        gesture?.cancel()
        gesture = null
        sessionId = -1
        centres = []
        dragOffset = undefined
        nearIndex = undefined
        window.removeEventListener('blur', onWindowBlur)
        document.removeEventListener('visibilitychange', onVisibilityChange)
    }

    // No click follows an aborted gesture, so nothing is left to swallow.
    function abortSession(): void {
        endSession()
        clearSwallow()
    }

    function pointerdownIsStale(event: PointerEvent): boolean {
        return gesture !== null && event.pointerId !== sessionId && Date.now() - lastSeenAt > STALE_SESSION_MS
    }

    // The swallow clears on every pointerdown of any pointer type, including ones the gesture rejects.
    // A leftover session whose pointer is gone (no event for STALE_SESSION_MS) is reset before a new one starts.
    function onpointerdown(event: PointerEvent): void {
        clearSwallow()
        if (event.pointerType !== 'touch' || !track) {
            return
        }
        if (gesture !== null) {
            if (!pointerdownIsStale(event)) {
                return
            }
            endSession()
        }
        const slop = parseCssPx(getComputedStyle(track).getPropertyValue('--home-tap-slop'), SLOP_FALLBACK_PX)
        const next = createPillGesture({ slop })
        if (!next.down(event.pointerId, event.pointerType, event.clientX, event.clientY)) {
            return
        }
        gesture = next
        sessionId = event.pointerId
        lastSeenAt = Date.now()
        window.addEventListener('blur', onWindowBlur)
        document.addEventListener('visibilitychange', onVisibilityChange)
    }

    function onpointermove(event: PointerEvent): void {
        if (!gesture || event.pointerId !== sessionId || !track) {
            return
        }
        lastSeenAt = Date.now()
        const result = gesture.move(event.pointerId, event.clientX, event.clientY)
        if (result === null) {
            return
        }
        if (result === 'dragStart') {
            centres = Array.from(track.querySelectorAll<HTMLElement>('[data-part="home-mode-option"]')).map((option) => {
                const rect = option.getBoundingClientRect()
                return rect.left + rect.width / 2
            })
            clearSwallow()
            swallowClick = true
        }
        const origin = centres[currentIndex]
        dragOffset = origin === undefined ? 0 : clampCentre(event.clientX, centres) - origin
        const near = nearestIndex(event.clientX, centres)
        nearIndex = near < 0 ? undefined : near
    }

    function onpointerup(event: PointerEvent): void {
        if (!gesture || event.pointerId !== sessionId) {
            return
        }
        const result = gesture.up(event.pointerId, event.clientX)
        const index = result?.kind === 'release' ? nearestIndex(result.x, centres) : -1
        endSession()
        if (result?.kind !== 'release') {
            return
        }
        // A second finger's pointerdown may have cleared the swallow mid-drag, so it is re-armed here.
        clearSwallow()
        swallowClick = true
        swallowTimer = setTimeout(clearSwallow, SWALLOW_CLEAR_MS)
        const entry = entries[index]
        if (entry) {
            activate(entry)
        }
    }

    function onpointercancel(event: PointerEvent): void {
        if (gesture && event.pointerId === sessionId) {
            abortSession()
        }
    }

    function onclickcapture(event: MouseEvent): void {
        if (swallowClick) {
            event.stopPropagation()
            clearSwallow()
        }
    }

    $effect(() => abortSession)

    function onfocusin(event: FocusEvent): void {
        const mode = optionOf(event.target)?.dataset.mode
        if (mode === 'rp' || mode === 'hybrid' || mode === 'utility') {
            focusedMode = mode
        }
    }

    function onfocusout(event: FocusEvent): void {
        const next = event.relatedTarget
        if (!(next instanceof Node && track?.contains(next))) {
            focusedMode = null
        }
    }

    // Arrow keys move focus only, over every option including held ones; activation stays on Enter and Space.
    function onkeydown(event: KeyboardEvent): void {
        if (!FOCUS_KEYS.includes(event.key)) {
            return
        }
        const option = optionOf(event.target)
        if (!option || !track) {
            return
        }
        const options = Array.from(track.querySelectorAll<HTMLElement>('[data-part="home-mode-option"]'))
        const to = nextFocusIndex(options.length, options.indexOf(option), event.key)
        event.preventDefault()
        options[to]?.focus()
    }
</script>

{#if entries.length > 0}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_interactive_supports_focus -->
    <div
        bind:this={track}
        role="radiogroup"
        aria-label={language.homeModeSwitcherLabel}
        data-part="home-mode-switch"
        class="relative min-w-0 select-none border border-borderc/10 bg-darkbg"
        style:--pill-n={entries.length}
        style:--pill-i={Math.max(currentIndex, 0)}
        style:--pill-drag={dragOffset === undefined ? undefined : `${dragOffset}px`}
        {onfocusin}
        {onfocusout}
        {onkeydown}
        {onpointerdown}
        {onpointermove}
        {onpointerup}
        {onpointercancel}
        {onclickcapture}
    >
        {#if currentIndex >= 0}
            <span
                aria-hidden="true"
                data-part="home-mode-thumb"
                data-dragging={dragOffset === undefined ? undefined : ''}
                class="border border-selected bg-selected/30"
            ></span>
        {/if}
        {#each entries as entry, index (entry.mode)}
            <button
                type="button"
                role="radio"
                data-part="home-mode-option"
                data-mode={entry.mode}
                data-near={index === nearIndex ? '' : undefined}
                data-testid="home-mode-{entry.mode}"
                aria-checked={entry.current}
                aria-label={modeNames[entry.mode]()}
                aria-disabled={entry.held ? 'true' : undefined}
                aria-describedby={entry.held ? `${uid}-${entry.mode}-held` : undefined}
                tabindex={entry.mode === tabStopMode ? 0 : -1}
                class="risu-focus-ring relative flex min-h-11 items-center justify-center px-2 max-[767.98px]:px-1 py-2 text-center cursor-pointer {entry.current
                    ? 'font-bold text-textcolor'
                    : index === nearIndex ? 'text-textcolor' : 'text-textcolor2 hover:text-textcolor'} {entry.held ? 'opacity-60' : ''}"
                onclick={() => activate(entry)}
            >{modeNames[entry.mode]()}{#if entry.held}<span id="{uid}-{entry.mode}-held" class="sr-only">{language.homeModeComingLater}</span>{/if}</button>
        {/each}
    </div>
{/if}

<style>
    [data-part="home-mode-switch"] {
        display: grid;
        grid-template-columns: repeat(var(--pill-n), minmax(var(--home-mode-option-min), 1fr));
        gap: var(--home-mode-gap);
        padding: var(--home-mode-pad);
        border-radius: var(--home-mode-radius);
        touch-action: pan-y;
        -webkit-touch-callout: none;
    }
    [data-part="home-mode-option"] { border-radius: var(--home-mode-option-radius); }
    [data-part="home-mode-thumb"] {
        position: absolute;
        left: var(--home-mode-pad);
        top: var(--home-mode-pad);
        bottom: var(--home-mode-pad);
        width: calc((100% - 2 * var(--home-mode-pad) - (var(--pill-n) - 1) * var(--home-mode-gap)) / var(--pill-n));
        box-sizing: border-box;
        border-radius: var(--home-mode-option-radius);
        box-shadow: inset 0 calc(-1 * var(--home-hairline)) 0 var(--home-select-bar);
        transform: translateX(calc(var(--pill-i) * (100% + var(--home-mode-gap)) + var(--pill-drag, 0px)));
        transition: transform var(--home-dur-mode-bar) var(--nexus-ease);
        pointer-events: none;
    }
    [data-part="home-mode-thumb"][data-dragging] { transition: none; }
    @media (max-width: 767.98px) {
        [data-part="home-mode-switch"] {
            grid-template-columns: repeat(var(--pill-n), minmax(0, 1fr));
            width: 100%;
        }
    }
    @media (prefers-reduced-motion: reduce) { :global(html:not(.rm-off)) [data-part="home-mode-thumb"] { transition: none; } }
    :global(html.rm) [data-part="home-mode-thumb"], :global(html[data-low-power]) [data-part="home-mode-thumb"], :global(html.nexus-low-power) [data-part="home-mode-thumb"] { transition: none; }
</style>
