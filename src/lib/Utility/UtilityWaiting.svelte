<script module lang="ts">
    import { language } from '../../lang'

    /** The accessible name of a host button that carries the badge: its own label plus how many questions wait. */
    export function waitingLabel(base: string, count: number): string {
        return count > 0 ? language.utility.waitingCount(base, count) : base
    }
</script>

<script lang="ts">
    import { parkedCount } from '../../ts/process/utility/utilityParkedQuestions.svelte'

    interface Props {
        kind: 'pill' | 'badge'
    }

    let { kind }: Props = $props()
    let count = $derived(parkedCount())

    // Loaded at the tap so chat chrome that embeds the pill does not statically reach the Home entry graph.
    function openWaiting(): void {
        void import('./hybridEntry').then((entry) => entry.openWaitingQuestions())
    }
</script>

{#if count > 0}
    {#if kind === 'pill'}
        <button type="button" data-part="utility-waiting-pill" class="utility-waiting-pill" onclick={openWaiting}>{language.utility.waitingPill}</button>
    {:else}
        <span data-part="utility-waiting-badge" class="utility-waiting-badge" aria-hidden="true">{count}</span>
    {/if}
{/if}

<style>
    .utility-waiting-pill { flex: none; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.8125rem; line-height: 1.25rem; background: var(--color-selected); color: var(--color-textcolor); cursor: pointer; }
    .utility-waiting-badge { position: absolute; top: 0; right: 0; display: inline-flex; align-items: center; justify-content: center; min-width: 1.125rem; height: 1.125rem; padding: 0 0.25rem; border-radius: 9999px; font-size: 0.6875rem; line-height: 1; background: var(--color-draculared); color: var(--color-textcolor); pointer-events: none; }
</style>
