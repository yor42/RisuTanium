<script lang="ts">
    import { onDestroy } from 'svelte'
    import { createWindowHost, type WindowHost } from '../../../ts/windowing/windowHost.svelte'
    import WindowedSegment from './WindowedSegment.svelte'

    // Test harness for a segment that is re-created under a host that outlives it: the host is
    // made once, the root and the segment sit inside `{#key rekey.n}`, so every bump of `rekey.n`
    // creates the new segment while the old one is destroyed.
    interface Props {
        rekey: { n: number }
        keys: string[]
        fallback?: number
        onHost?: (host: WindowHost) => void
    }

    let { rekey, keys, fallback = 50, onHost }: Props = $props()

    let root = $state<HTMLElement | null>(null)
    const host = createWindowHost({ root: () => root })
    onHost?.(host)
    onDestroy(() => host.dispose())
</script>

{#key rekey.n}
    <div bind:this={root} data-testid="root">
        <WindowedSegment {host} {keys} height={{ fallback }} data-testid="segment" style="display: flex; flex-direction: column">
            {#snippet item(key)}
                <span data-testid="row-{key}">{key}</span>
            {/snippet}
        </WindowedSegment>
    </div>
{/key}
