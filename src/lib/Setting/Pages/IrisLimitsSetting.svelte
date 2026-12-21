<script lang="ts">
    import { language } from 'src/lang'
    import {
        IRIS_CARD_LIMIT_DEFAULT,
        IRIS_CARD_LIMIT_MAX,
        IRIS_CARD_LIMIT_MIN,
        IRIS_TOOL_ROUNDS_DEFAULT,
        IRIS_TOOL_ROUNDS_MAX,
        IRIS_TOOL_ROUNDS_MIN,
        irisHigherLimitsOn,
        readIrisCardLimit,
        readIrisToolRounds,
    } from 'src/ts/iris/irisLimits'
    import { setIrisCardLimit, setIrisToolRounds, type SetIrisLimitRefusal, type SetIrisLimitResult } from 'src/ts/iris/irisLimitsSet'
    import { DBState } from 'src/ts/stores.svelte'

    const text = $derived(language.iris.limits)
    const rounds = $derived(readIrisToolRounds(DBState.db))
    const cards = $derived(readIrisCardLimit(DBState.db))
    const higher = $derived(irisHigherLimitsOn(DBState.db))
    let roundsRefusal = $state<SetIrisLimitRefusal | undefined>(undefined)
    let cardsRefusal = $state<SetIrisLimitRefusal | undefined>(undefined)

    function refusalText(reason: SetIrisLimitRefusal, min: number, max: number, fallback: number): string {
        switch (reason) {
            case 'out-of-range': return text.outOfRange(min, max)
            case 'needs-opt-in': return text.needsOptIn(fallback)
            case 'restoring': return text.restoring
            case 'read-only': return text.readOnly
        }
    }

    function entered(input: HTMLInputElement): number {
        return input.value.trim() === '' ? Number.NaN : Number(input.value)
    }

    function changeRounds(input: HTMLInputElement) {
        const result: SetIrisLimitResult = setIrisToolRounds(entered(input))
        if ('reason' in result) {
            roundsRefusal = result.reason
            input.value = String(rounds)
        } else {
            roundsRefusal = undefined
        }
    }

    function changeCards(input: HTMLInputElement) {
        const result: SetIrisLimitResult = setIrisCardLimit(entered(input))
        if ('reason' in result) {
            cardsRefusal = result.reason
            input.value = String(cards)
        } else {
            cardsRefusal = undefined
        }
    }
</script>

<section class="flex flex-col gap-3 rounded-md border border-darkborderc p-3" data-testid="iris-limits">
    <div class="flex flex-wrap items-center gap-2">
        <label class="min-w-48 text-textcolor2" for="iris-tool-rounds">{language.settingsShellInputIrisToolRounds}</label>
        <input
            id="iris-tool-rounds"
            type="number"
            inputmode="numeric"
            min={IRIS_TOOL_ROUNDS_MIN}
            max={higher ? IRIS_TOOL_ROUNDS_MAX : IRIS_TOOL_ROUNDS_DEFAULT}
            class="min-h-11 w-40 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            value={rounds}
            data-testid="iris-tool-rounds-input"
            onchange={(event) => changeRounds(event.currentTarget)}
        />
        {#if roundsRefusal !== undefined}
            <span class="text-sm text-draculared" role="alert" data-testid="iris-tool-rounds-refusal">{refusalText(roundsRefusal, IRIS_TOOL_ROUNDS_MIN, IRIS_TOOL_ROUNDS_MAX, IRIS_TOOL_ROUNDS_DEFAULT)}</span>
        {/if}
    </div>
    <div class="flex flex-wrap items-center gap-2">
        <label class="min-w-48 text-textcolor2" for="iris-card-limit">{language.settingsShellInputIrisCardLimit}</label>
        <input
            id="iris-card-limit"
            type="number"
            inputmode="numeric"
            min={IRIS_CARD_LIMIT_MIN}
            max={higher ? IRIS_CARD_LIMIT_MAX : IRIS_CARD_LIMIT_DEFAULT}
            class="min-h-11 w-40 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            value={cards}
            data-testid="iris-card-limit-input"
            onchange={(event) => changeCards(event.currentTarget)}
        />
        {#if cardsRefusal !== undefined}
            <span class="text-sm text-draculared" role="alert" data-testid="iris-card-limit-refusal">{refusalText(cardsRefusal, IRIS_CARD_LIMIT_MIN, IRIS_CARD_LIMIT_MAX, IRIS_CARD_LIMIT_DEFAULT)}</span>
        {/if}
    </div>
</section>
