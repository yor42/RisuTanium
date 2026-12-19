<script lang="ts">
    import MemoryDialogHost from '../memory/MemoryDialogHost.svelte'

    /**
     * Test harness: the dialog host inside a `{#key}` block, as the manager's keyed views put it. Changing `generation`
     * remounts the host, which creates the new instance before the old one is destroyed.
     */
    interface Props {
        generation: number
    }

    let { generation }: Props = $props()
</script>

{#key generation}
    <MemoryDialogHost background={[]} />
{/key}
