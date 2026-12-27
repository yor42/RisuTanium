<script lang="ts">
    import { language } from 'src/lang'
    import { MCP_LIMIT_KEYS, MCP_LIMIT_MAX, MCP_LIMIT_MIN, readMcpLimits, setMcpLimit, type McpLimitKey, type McpLimits } from 'src/ts/process/mcp/mcpLimits'

    const text = $derived(language.utility.mcpLimits)
    let limits = $state<McpLimits | null>(null)
    let problem = $state<Partial<Record<McpLimitKey, string>>>({})

    $effect(() => {
        let live = true
        void readMcpLimits().then((read) => { if (live) { limits = read } })
        return () => { live = false }
    })

    async function change(key: McpLimitKey, input: HTMLInputElement) {
        const value = input.value.trim() === '' ? Number.NaN : Number(input.value)
        const result = await setMcpLimit(key, value)
        // The stored values alone decide what is shown, also after a refusal.
        const now = await readMcpLimits()
        limits = now
        input.value = String(now[key])
        problem = {
            ...problem,
            [key]: result.ok === false ? text.outOfRange(MCP_LIMIT_MIN[key], MCP_LIMIT_MAX[key]) : result.persisted ? undefined : text.notSaved,
        }
    }
</script>

<section class="flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-testid="mcp-limits">
    <h2 class="text-lg font-bold">{text.heading}</h2>
    {#if limits !== null}
        {#each MCP_LIMIT_KEYS as key (key)}
            <div class="flex flex-wrap items-center gap-2" data-testid={`mcp-limit-${key}`}>
                <label class="min-w-48 text-textcolor2" for={`mcp-limit-input-${key}`}>{text[key]}</label>
                <input
                    id={`mcp-limit-input-${key}`}
                    type="number"
                    inputmode="numeric"
                    class="min-h-11 w-40 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                    value={limits[key]}
                    data-testid={`mcp-limit-input-${key}`}
                    onchange={(event) => { void change(key, event.currentTarget) }}
                />
                {#if problem[key] !== undefined}
                    <span class="text-sm text-draculared" role="alert" data-testid={`mcp-limit-problem-${key}`}>{problem[key]}</span>
                {/if}
            </div>
        {/each}
    {/if}
    <p class="text-sm text-textcolor2">{text.help}</p>
</section>
