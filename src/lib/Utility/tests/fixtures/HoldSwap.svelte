<script lang="ts">
    import HoldA from './HoldA.svelte'
    import HoldB from './HoldB.svelte'

    interface Props {
        showA: boolean
        confirmA: (message: string) => Promise<boolean>
        confirmB: (message: string) => Promise<boolean>
        onTeardownA?: () => void
        onTeardownB?: () => void
    }

    let { showA, confirmA, confirmB, onTeardownA, onTeardownB }: Props = $props()
</script>

{#if showA}
    <HoldA confirm={confirmA} onTeardown={onTeardownA} />
{:else}
    <HoldB confirm={confirmB} onTeardown={onTeardownB} />
{/if}
