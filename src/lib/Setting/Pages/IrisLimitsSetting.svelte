<script lang="ts">
    import { language } from 'src/lang'
    import {
        IRIS_CARD_LIMIT_DEFAULT,
        IRIS_CARD_LIMIT_MAX,
        IRIS_CARD_LIMIT_MIN,
        IRIS_PENDING_LIMIT_DEFAULT,
        IRIS_PENDING_LIMIT_MAX,
        IRIS_PENDING_LIMIT_MIN,
        IRIS_TOOL_ROUNDS_DEFAULT,
        IRIS_TOOL_ROUNDS_MAX,
        IRIS_TOOL_ROUNDS_MIN,
        irisHigherLimitsOn,
        readIrisCardLimit,
        readIrisPendingCreateLimit,
        readIrisPendingDeleteLimit,
        readIrisToolRounds,
    } from 'src/ts/iris/irisLimits'
    import { setIrisCardLimit, setIrisPendingCreateLimit, setIrisPendingDeleteLimit, setIrisToolRounds, type SetIrisLimitRefusal, type SetIrisLimitResult } from 'src/ts/iris/irisLimitsSet'
    import { DBState } from 'src/ts/stores.svelte'

    const text = $derived(language.iris.limits)
    const rounds = $derived(readIrisToolRounds(DBState.db))
    const cards = $derived(readIrisCardLimit(DBState.db))
    const deletes = $derived(readIrisPendingDeleteLimit(DBState.db))
    const creates = $derived(readIrisPendingCreateLimit(DBState.db))
    const higher = $derived(irisHigherLimitsOn(DBState.db))
    let roundsRefusal = $state<SetIrisLimitRefusal | undefined>(undefined)
    let cardsRefusal = $state<SetIrisLimitRefusal | undefined>(undefined)
    let deletesRefusal = $state<SetIrisLimitRefusal | undefined>(undefined)
    let createsRefusal = $state<SetIrisLimitRefusal | undefined>(undefined)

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
    function changeDeletes(input: HTMLInputElement) {
        const result: SetIrisLimitResult = setIrisPendingDeleteLimit(entered(input))
        if ('reason' in result) {
            deletesRefusal = result.reason
            input.value = String(deletes)
        } else {
            deletesRefusal = undefined
        }
    }

    function changeCreates(input: HTMLInputElement) {
        const result: SetIrisLimitResult = setIrisPendingCreateLimit(entered(input))
        if ('reason' in result) {
            createsRefusal = result.reason
            input.value = String(creates)
        } else {
            createsRefusal = undefined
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
            class="min-h-11 w-24 rounded-md border border-darkborderc bg-transparent px-4 py-2 tabular-nums text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            value={rounds}
            aria-invalid={roundsRefusal !== undefined}
            aria-describedby={roundsRefusal !== undefined ? "iris-tool-rounds-refusal" : undefined}
            data-testid="iris-tool-rounds-input"
            onchange={(event) => changeRounds(event.currentTarget)}
        />
        {#if roundsRefusal !== undefined}
            <span class="text-sm text-draculared" id="iris-tool-rounds-refusal" role="alert" data-testid="iris-tool-rounds-refusal">{refusalText(roundsRefusal, IRIS_TOOL_ROUNDS_MIN, IRIS_TOOL_ROUNDS_MAX, IRIS_TOOL_ROUNDS_DEFAULT)}</span>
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
            class="min-h-11 w-24 rounded-md border border-darkborderc bg-transparent px-4 py-2 tabular-nums text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            value={cards}
            aria-invalid={cardsRefusal !== undefined}
            aria-describedby={cardsRefusal !== undefined ? "iris-card-limit-refusal" : undefined}
            data-testid="iris-card-limit-input"
            onchange={(event) => changeCards(event.currentTarget)}
        />
        {#if cardsRefusal !== undefined}
            <span class="text-sm text-draculared" id="iris-card-limit-refusal" role="alert" data-testid="iris-card-limit-refusal">{refusalText(cardsRefusal, IRIS_CARD_LIMIT_MIN, IRIS_CARD_LIMIT_MAX, IRIS_CARD_LIMIT_DEFAULT)}</span>
        {/if}
    </div>
    <div class="flex flex-wrap items-center gap-2">
        <label class="min-w-48 text-textcolor2" for="iris-delete-limit">{language.settingsShellInputIrisDeleteLimit}</label>
        <input
            id="iris-delete-limit"
            type="number"
            inputmode="numeric"
            min={IRIS_PENDING_LIMIT_MIN}
            max={higher ? IRIS_PENDING_LIMIT_MAX : IRIS_PENDING_LIMIT_DEFAULT}
            class="min-h-11 w-24 rounded-md border border-darkborderc bg-transparent px-4 py-2 tabular-nums text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            value={deletes}
            aria-invalid={deletesRefusal !== undefined}
            aria-describedby={deletesRefusal !== undefined ? "iris-delete-limit-refusal" : undefined}
            data-testid="iris-delete-limit-input"
            onchange={(event) => changeDeletes(event.currentTarget)}
        />
        {#if deletesRefusal !== undefined}
            <span class="text-sm text-draculared" id="iris-delete-limit-refusal" role="alert" data-testid="iris-delete-limit-refusal">{refusalText(deletesRefusal, IRIS_PENDING_LIMIT_MIN, IRIS_PENDING_LIMIT_MAX, IRIS_PENDING_LIMIT_DEFAULT)}</span>
        {/if}
    </div>
    <div class="flex flex-wrap items-center gap-2">
        <label class="min-w-48 text-textcolor2" for="iris-create-limit">{language.settingsShellInputIrisCreateLimit}</label>
        <input
            id="iris-create-limit"
            type="number"
            inputmode="numeric"
            min={IRIS_PENDING_LIMIT_MIN}
            max={higher ? IRIS_PENDING_LIMIT_MAX : IRIS_PENDING_LIMIT_DEFAULT}
            class="min-h-11 w-24 rounded-md border border-darkborderc bg-transparent px-4 py-2 tabular-nums text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            value={creates}
            aria-invalid={createsRefusal !== undefined}
            aria-describedby={createsRefusal !== undefined ? "iris-create-limit-refusal" : undefined}
            data-testid="iris-create-limit-input"
            onchange={(event) => changeCreates(event.currentTarget)}
        />
        {#if createsRefusal !== undefined}
            <span class="text-sm text-draculared" id="iris-create-limit-refusal" role="alert" data-testid="iris-create-limit-refusal">{refusalText(createsRefusal, IRIS_PENDING_LIMIT_MIN, IRIS_PENDING_LIMIT_MAX, IRIS_PENDING_LIMIT_DEFAULT)}</span>
        {/if}
    </div>
</section>
