<script lang="ts">
    import { language } from 'src/lang'
    import { readToolRounds, setToolRounds, TOOL_ROUNDS_MAX, TOOL_ROUNDS_MIN, type SetToolRoundsRefusal } from 'src/ts/process/utility/toolRounds'
    import { DBState } from 'src/ts/stores.svelte'

    const text = $derived(language.utility.toolRounds)
    const rounds = $derived(readToolRounds(DBState.db))
    let refusal = $state<SetToolRoundsRefusal | undefined>(undefined)

    function refusalText(reason: SetToolRoundsRefusal): string {
        switch (reason) {
            case 'out-of-range': return text.outOfRange(TOOL_ROUNDS_MIN, TOOL_ROUNDS_MAX)
            case 'restoring': return text.restoring
            case 'read-only': return text.readOnly
        }
    }

    function change(input: HTMLInputElement) {
        const value = input.value.trim() === '' ? Number.NaN : Number(input.value)
        const result = setToolRounds(value)
        if ('reason' in result) {
            refusal = result.reason
            input.value = String(rounds)
        } else {
            refusal = undefined
        }
    }
</script>

<section class="flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-testid="tool-rounds">
    <div class="flex flex-wrap items-center gap-2">
        <label class="min-w-48 text-textcolor2" for="utility-tool-rounds">{text.label}</label>
        <input
            id="utility-tool-rounds"
            type="number"
            inputmode="numeric"
            class="min-h-11 w-40 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            value={rounds}
            data-testid="tool-rounds-input"
            onchange={(event) => change(event.currentTarget)}
        />
        {#if refusal !== undefined}
            <span class="text-sm text-draculared" role="alert" data-testid="tool-rounds-refusal">{refusalText(refusal)}</span>
        {/if}
    </div>
    <p class="text-sm text-textcolor2">{text.help}</p>
</section>
