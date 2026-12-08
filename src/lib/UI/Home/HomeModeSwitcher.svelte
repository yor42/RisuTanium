<script lang="ts">
    import { language } from 'src/lang'
    import { DBState } from 'src/ts/stores.svelte'
    import type { HomeMode } from 'src/ts/storage/homeModes'
    import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
    import { dismissToast, postToast, type ToastId } from 'src/ts/toast/toastHost.svelte'
    import { utilityVisible } from '../../Utility/utilityGate'
    import { openUtilityEntry } from '../../Utility/hybridEntry'
    import { switcherEntries, type SwitcherEntry } from './homeSwitcher'
    import { activationOf, nextFocusIndex, parseCssTime } from './homeSwitcherPill'

    // Read-only: the entries follow the stored mode fields through `shownModes` and nothing here
    // writes them. The thumb rests on the current mode (Roleplay while it is the only built one);
    // Hybrid and Utility open the Utility screen in that mode while Utility is available, and a held
    // mode answers with a silent toast instead. The thumb never follows an activation.
    const entries = $derived(switcherEntries({
        visibleModes: DBState.db.visibleModes,
        hideUnusedModes: DBState.db.hideUnusedModes,
    }, undefined, utilityVisible($pageStorageModeStore) ? ['hybrid', 'utility'] : []))

    // Two switchers can be mounted together, so the description ids carry the instance id.
    const uid = $props.id()

    const modeNames: Record<HomeMode, () => string> = {
        rp: () => language.settingsShellModesNameRp,
        hybrid: () => language.settingsShellModesNameHybrid,
        utility: () => language.settingsShellModesNameUtility,
    }

    const SETTLE_FALLBACK_MS = 400
    const FOCUS_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End']

    let track: HTMLDivElement | undefined = $state()

    const currentIndex = $derived(entries.findIndex((entry) => entry.current))

    // Roving tab stop: the focused option while focus is inside, otherwise the current one.
    let focusedMode = $state<HomeMode | null>(null)
    const tabStopMode = $derived(focusedMode ?? entries[Math.max(currentIndex, 0)]?.mode)

    // Horizontal thumb offset in px while a drag moves it; undefined at rest.
    let dragOffset = $state<number | undefined>(undefined)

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
    >
        {#if currentIndex >= 0}
            <span
                aria-hidden="true"
                data-part="home-mode-thumb"
                data-dragging={dragOffset === undefined ? undefined : ''}
                class="border border-selected bg-selected/30"
            ></span>
        {/if}
        {#each entries as entry (entry.mode)}
            <button
                type="button"
                role="radio"
                data-part="home-mode-option"
                data-mode={entry.mode}
                data-testid="home-mode-{entry.mode}"
                aria-checked={entry.current}
                aria-label={modeNames[entry.mode]()}
                aria-disabled={entry.held ? 'true' : undefined}
                aria-describedby={entry.held ? `${uid}-${entry.mode}-held` : undefined}
                tabindex={entry.mode === tabStopMode ? 0 : -1}
                class="risu-focus-ring relative flex min-h-11 items-center justify-center px-2 max-[767.98px]:px-1 py-2 text-center cursor-pointer {entry.current
                    ? 'font-bold text-textcolor'
                    : 'text-textcolor2 hover:text-textcolor'} {entry.held ? 'opacity-60' : ''}"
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
