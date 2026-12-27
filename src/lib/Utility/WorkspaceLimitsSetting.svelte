<script lang="ts">
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import {
        readWorkspaceLimits,
        readWorkspaceLimitState,
        setWorkspaceLimit,
        WORKSPACE_LIMIT_KEYS,
        WORKSPACE_LIMIT_MIN,
        type WorkspaceLimitKey,
        type WorkspaceLimitState,
    } from 'src/ts/process/utility/workspace/workspaceLimits'
    import type { WorkspaceLimits } from 'src/ts/process/utility/workspace/workspaceModel.svelte'

    interface Props {
        /** Called with the limits in force after a change. */
        onchange?: (limits: WorkspaceLimits) => void
    }

    let { onchange }: Props = $props()

    /** A total above this takes noticeably longer to load at start, so raising past it asks once. */
    const WARN_ABOVE_MIB = 100

    const text = $derived(language.utility.workspaces.limits)
    let current = $state<WorkspaceLimitState | null>(null)
    let refused = $state<Partial<Record<WorkspaceLimitKey, boolean>>>({})

    $effect(() => {
        let live = true
        void readWorkspaceLimitState().then((read) => { if (live) { current = read } })
        return () => { live = false }
    })

    async function change(key: WorkspaceLimitKey, input: HTMLInputElement) {
        const value = input.value.trim() === '' ? Number.NaN : Number(input.value)
        const before = await readWorkspaceLimitState()
        const raisesPastWarning = key === 'totalMiB' && before.values.totalMiB <= WARN_ABOVE_MIB
            && Number.isSafeInteger(value) && value > WARN_ABOVE_MIB && value <= before.max.totalMiB
        if (raisesPastWarning && !await alertConfirm(text.warning(value))) {
            input.value = String(before.values[key])
            return
        }
        const result = await setWorkspaceLimit(key, value)
        // The limits in force alone decide what is shown, also after a refusal.
        const now = await readWorkspaceLimitState()
        current = now
        input.value = String(now.values[key])
        refused = { ...refused, [key]: result.ok === false }
        onchange?.(await readWorkspaceLimits())
    }
</script>

<section class="flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-testid="workspace-limits">
    <h3 class="font-bold">{text.heading}</h3>
    {#if current !== null}
        {#each WORKSPACE_LIMIT_KEYS as key (key)}
            <div class="flex flex-wrap items-center gap-2" data-testid={`workspace-limit-${key}`}>
                <label class="min-w-48 text-textcolor2" for={`workspace-limit-input-${key}`}>{text[key]}</label>
                <input
                    id={`workspace-limit-input-${key}`}
                    type="number"
                    inputmode="numeric"
                    class="min-h-11 w-40 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                    value={current.values[key]}
                    data-testid={`workspace-limit-input-${key}`}
                    onchange={(event) => { void change(key, event.currentTarget) }}
                />
                {#if refused[key]}
                    <span class="text-sm text-draculared" role="alert" data-testid={`workspace-limit-problem-${key}`}>{text.outOfRange(WORKSPACE_LIMIT_MIN, current.max[key])}</span>
                {:else if current.held.includes(key)}
                    <span class="text-sm text-draculared" role="alert" data-testid={`workspace-limit-problem-${key}`}>{text.notSaved}</span>
                {/if}
            </div>
        {/each}
    {/if}
    <p class="text-sm text-textcolor2">{text.help}</p>
</section>
