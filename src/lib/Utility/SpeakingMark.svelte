<script lang="ts">
    import { imagesStill } from './assistantImagePlayback.svelte'
    import { readAloudUi } from './readAloudState.svelte'

    interface Props {
        /** The assistant on screen; the mark shows only while this one's voice can be heard. */
        assistantId: string | null
        /** Sits in the corner of the picture it is placed in; otherwise it takes its own place beside the title. */
        overlay?: boolean
    }

    let { assistantId, overlay = false }: Props = $props()

    const speaking = $derived(readAloudUi.speaking !== null && readAloudUi.speaking.assistantId === assistantId ? readAloudUi.speaking : null)
    const moves = $derived(speaking !== null && speaking.moving && !imagesStill())
</script>

{#if speaking !== null}
    <!-- Hidden from assistive technology: the reading bar announces the state. -->
    <span class="pointer-events-none flex h-5 w-5 shrink-0 items-end justify-center gap-0.5 rounded-full border border-darkborderc bg-darkbg p-1 {overlay ? 'absolute right-0 bottom-0' : ''}" aria-hidden="true" data-testid="speaking-mark" data-moving={moves}>
        {#each [0, 1, 2] as bar (bar)}
            <span class="bar w-0.5 rounded-full bg-textcolor" class:moving={moves}></span>
        {/each}
    </span>
{:else if !overlay && readAloudUi.phase !== 'idle'}
    <!-- Keeps the mark's place during a reading, so the header does not shift between two sentences. -->
    <span class="h-5 w-5 shrink-0" aria-hidden="true" data-testid="speaking-mark-place"></span>
{/if}

<style>
    .bar {
        height: 60%;
        transform-origin: bottom;
    }
    .bar:nth-child(2) {
        height: 100%;
    }
    .bar.moving {
        animation: speaking-bar 0.8s ease-in-out infinite alternate;
    }
    .bar.moving:nth-child(2) {
        animation-delay: -0.5s;
    }
    .bar.moving:nth-child(3) {
        animation-delay: -0.25s;
    }
    @keyframes speaking-bar {
        from {
            transform: scaleY(0.35);
        }
        to {
            transform: scaleY(1);
        }
    }
</style>
