<script lang="ts">
    // Test fixture of `lorebookSnapshotCache.svelte.test.ts`. The outer instance renders an `{#if}` branch with a
    // global out transition; the inner instance, created inside that branch, owns a `$derived` that nothing reads
    // until the test calls the getter `expose` received. Once `show` turns false and the outro is held, that
    // derived's parent effect is inert, and its first evaluation runs `run` under it.
    import Self from './LoreScanOutroFixture.svelte'

    let { show = true, inner = false, run, expose, held }: {
        show?: boolean
        inner?: boolean
        run: () => unknown
        expose: (read: () => unknown) => string
        held: (node: Element) => { delay?: number, duration?: number, css?: (t: number, u: number) => string }
    } = $props()

    const started = $derived.by(() => run())
</script>

{#if inner}
    <span data-exposed={expose(() => started)}></span>
{:else if show}
    <div out:held|global>
        <Self inner {run} {expose} {held} />
    </div>
{/if}
