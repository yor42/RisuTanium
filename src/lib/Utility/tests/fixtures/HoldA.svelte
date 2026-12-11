<script lang="ts">
    import { holdUtilityQuestions } from '../../utilityQuestions.svelte'

    interface Props {
        confirm: (message: string) => Promise<boolean>
        // Called when the component is destroyed, so a test can see what holds at that instant.
        onTeardown?: () => void
    }

    let { confirm, onTeardown }: Props = $props()

    holdUtilityQuestions(confirm)
    $effect.pre(() => () => onTeardown?.())
</script>

<p data-testid="hold-a">A</p>
