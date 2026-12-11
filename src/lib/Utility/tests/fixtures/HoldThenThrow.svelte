<script lang="ts">
    import { holdUtilityQuestions } from '../../utilityQuestions.svelte'

    interface Props {
        confirm: (message: string) => Promise<boolean>
    }

    let { confirm }: Props = $props()

    holdUtilityQuestions(confirm)
    throw new Error('init failed after the hold')
</script>

<p>unreachable</p>
