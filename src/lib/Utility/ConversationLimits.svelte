<script lang="ts">
    import { language } from 'src/lang'
    import {
        LIMIT_DEFAULTS,
        LIMIT_KEYS,
        LIMIT_MAX,
        LIMIT_MIN,
        readUtilityLimits,
        writeUtilityLimit,
        type LimitKey,
    } from 'src/ts/process/utility/conversations/conversationLimits'
    import { DBState } from 'src/ts/stores.svelte'

    const text = $derived(language.utility.limits)
    const KIB = 1024
    const limits = $derived(readUtilityLimits(DBState.db))
    let refusal = $state<Partial<Record<LimitKey, string>>>({})

    /** The count is shown as it is; every size is shown in KiB and stored in bytes. */
    function unit(key: LimitKey): number {
        return key === 'count' ? 1 : KIB
    }

    function shown(key: LimitKey): number {
        return limits[key] / unit(key)
    }

    function rangeText(key: LimitKey): string {
        const min = Math.ceil(LIMIT_MIN[key] / unit(key))
        return LIMIT_MAX[key] === Number.MAX_SAFE_INTEGER
            ? text.outOfRangeMin(min)
            : text.outOfRange(min, Math.floor(LIMIT_MAX[key] / unit(key)))
    }

    function apply(key: LimitKey, bytes: number): boolean {
        const result = writeUtilityLimit(key, bytes)
        refusal = { ...refusal, [key]: result.ok ? undefined : rangeText(key) }
        return result.ok
    }

    function toggleOff(key: LimitKey, off: boolean) {
        apply(key, off ? 0 : LIMIT_DEFAULTS[key])
    }

    function change(key: LimitKey, input: HTMLInputElement) {
        const value = input.value.trim() === '' ? Number.NaN : Number(input.value)
        if (!apply(key, value * unit(key))) {
            input.value = String(shown(key))
        }
    }
</script>

<section class="flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-testid="conversation-limits">
    <h2 class="text-lg font-bold">{text.heading}</h2>
    <p class="text-sm text-textcolor2">{text.note}</p>
    {#each LIMIT_KEYS as key (key)}
        <div class="flex flex-wrap items-center gap-2" data-testid={`limit-${key}`}>
            <label class="min-w-48 text-textcolor2" for={`utility-limit-${key}`}>{text[key]}</label>
            <input
                id={`utility-limit-${key}`}
                type="number"
                inputmode="numeric"
                class="min-h-11 w-40 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring disabled:opacity-50"
                disabled={limits[key] === 0}
                value={limits[key] === 0 ? '' : shown(key)}
                data-testid={`limit-input-${key}`}
                onchange={(event) => change(key, event.currentTarget)}
            />
            <label class="flex min-h-11 items-center gap-2 text-textcolor2">
                <input
                    type="checkbox"
                    checked={limits[key] === 0}
                    data-testid={`limit-off-${key}`}
                    onchange={(event) => toggleOff(key, event.currentTarget.checked)}
                />
                {text.off}
            </label>
            {#if refusal[key]}
                <span class="text-sm text-draculared" role="alert" data-testid={`limit-refusal-${key}`}>{refusal[key]}</span>
            {/if}
        </div>
    {/each}
</section>
