<script lang="ts">
    import { fade } from 'svelte/transition'
    import { getFileSrc } from 'src/ts/globalApi.svelte'
    import { claimLive, imagesStill, type PlaybackClaim, type PlaybackTier } from './assistantImagePlayback.svelte'
    import { drawStillFrame } from './assistantImageStill'

    /**
     * One assistant image in a fixed square box. `live` animates only while it holds the one live claim of `tier`,
     * `preview` animates only while `active` (claims tier 3), `still` never animates. An animated image that does not
     * animate is drawn as a canvas still frame, so a still view never runs it. A `.jpg` key cannot be animated and is
     * always a plain image. Nothing is rendered, and `available` is false, when the key has no readable source, the image
     * fails to load, or its still frame cannot be drawn.
     */
    interface Props {
        imageKey: string | null
        mode: 'live' | 'preview' | 'still'
        /** Preview only: whether the preview is hovered or focused. */
        active?: boolean
        /** Live only: the claim's tier. */
        tier?: PlaybackTier
        /** The box side in CSS pixels. */
        size: number
        /** The accessible name of the box; empty makes the image decorative. */
        alt: string
        /** Fade a changed image in (150 ms); the outgoing image is removed at once. */
        fade?: boolean
        available?: boolean
    }

    let { imageKey, mode, active = false, tier = 1, size, alt, fade: fadeIn = false, available = $bindable(true) }: Props = $props()

    const FADE_MS = 150

    let src = $state('')
    let resolvedKey = $state<string | null>(null)
    let failed = $state(false)
    let claim = $state.raw<PlaybackClaim | null>(null)
    let canvas = $state.raw<HTMLCanvasElement | null>(null)
    let sequence = 0

    const still = $derived(imagesStill())
    const plain = $derived(resolvedKey !== null && resolvedKey.toLowerCase().endsWith('.jpg'))
    const animate = $derived(mode !== 'still' && !still && claim !== null && claim.live)
    const showImage = $derived(src !== '' && !failed && (plain || animate))
    const showCanvas = $derived(src !== '' && !failed && !plain && !animate)

    // Only the newest request applies; an older answer arriving late is dropped.
    $effect(() => {
        const key = imageKey
        const mine = ++sequence
        if (key === null) {
            src = ''
            resolvedKey = null
            available = false
            return
        }
        void getFileSrc(key).then((url) => {
            if (mine !== sequence) {
                return
            }
            failed = false
            if (url === '') {
                src = ''
                resolvedKey = null
                available = false
                return
            }
            src = url
            resolvedKey = key
            available = true
        }, () => {
            if (mine === sequence) {
                src = ''
                resolvedKey = null
                available = false
            }
        })
    })

    $effect(() => {
        if (mode === 'still' || (mode === 'preview' && !active)) {
            return
        }
        const mine = claimLive(mode === 'live' ? tier : 3)
        claim = mine
        return () => {
            mine.release()
            claim = null
        }
    })

    $effect(() => {
        const target = canvas
        const url = src
        if (!showCanvas || target === null) {
            return
        }
        const controller = new AbortController()
        void drawStillFrame(url, target, size, controller.signal).then((drawn) => {
            if (!drawn && !controller.signal.aborted) {
                available = false
            }
        })
        return () => controller.abort()
    })

    function onError() {
        failed = true
        available = false
    }
</script>

{#if src !== '' && !failed}
    <div
        class="relative shrink-0"
        style:width="{size}px"
        style:height="{size}px"
        role={alt !== '' ? 'img' : undefined}
        aria-label={alt !== '' ? alt : undefined}
        aria-hidden={alt === '' ? 'true' : undefined}
    >
        {#key resolvedKey}
            <div class="absolute inset-0" in:fade={{ duration: fadeIn && !still ? FADE_MS : 0 }}>
                {#if showImage}
                    <img {src} alt="" decoding="async" draggable="false" class="h-full w-full object-contain" onerror={onError} />
                {:else}
                    <canvas bind:this={canvas} aria-hidden="true" class="h-full w-full object-contain"></canvas>
                {/if}
            </div>
        {/key}
    </div>
{/if}
