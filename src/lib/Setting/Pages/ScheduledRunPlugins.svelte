<script lang="ts">
    import { language } from 'src/lang'
    import { sha256Hex } from 'src/ts/assetHash'
    import { readRunnerPlugins, removeRunnerPlugin, runnerPluginChanges, type RunnerPluginWrite } from 'src/ts/plugins/apiV3/runnerPluginConsent.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from 'src/lib/UI/GUI/Button.svelte'

    /** The plugins allowed on the server, each with Remove, and the other enabled API 3.0 plugins with Allow. */
    type Row = { hash: string, name: string, script: string | null, displayName: string, status: 'allowed' | 'outdated' | 'not-allowed' }

    let rows = $state<Row[] | null>(null)
    let unreadable = $state(false)
    let error = $state('')
    let busy = $state(false)
    let reads = 0

    async function read(installed: { name: string, displayName: string, script: string, listed: boolean }[]): Promise<void> {
        const mine = ++reads
        try {
            const hashed = await Promise.all(installed.map(async (plugin) => ({ ...plugin, hash: await sha256Hex(new TextEncoder().encode(plugin.script)) })))
            const list = await readRunnerPlugins()
            if (mine !== reads) {
                return
            }
            if (list.kind !== 'ok' && list.kind !== 'absent') {
                unreadable = list.kind !== 'refused'
                rows = null
                return
            }
            unreadable = false
            const next: Row[] = []
            for (const [hash, entry] of list.plugins) {
                const plugin = hashed.find((candidate) => candidate.hash === hash)
                next.push({ hash, name: entry.name, script: null, displayName: plugin?.displayName ?? entry.name, status: plugin === undefined ? 'outdated' : 'allowed' })
            }
            for (const plugin of hashed) {
                if (plugin.listed && !list.plugins.has(plugin.hash)) {
                    next.push({ hash: plugin.hash, name: plugin.name, script: plugin.script, displayName: plugin.displayName, status: 'not-allowed' })
                }
            }
            rows = next
        } catch (caught) {
            console.error('Server plugins: The list could not be shown:', caught)
        }
    }

    $effect(() => {
        const installed = (DBState.db.plugins ?? []).filter((plugin) => plugin.version === '3.0').map((plugin) => ({
            name: plugin.name, displayName: plugin.displayName || plugin.name, script: plugin.script, listed: plugin.enabled === true,
        }))
        void runnerPluginChanges()
        void read(installed)
    })

    async function press(action: () => Promise<RunnerPluginWrite | 'denied' | 'cancelled'>): Promise<void> {
        if (busy) {
            return
        }
        busy = true
        error = ''
        try {
            const result = await action()
            if (result === 'unreadable') {
                error = language.scheduledRuns.pluginsUnreadable
            } else if (result === 'failed' || result === 'refused') {
                error = language.scheduledRuns.pluginSaveFailed
            }
        } catch (caught) {
            console.error('Server plugins: The change failed:', caught)
            error = language.scheduledRuns.pluginSaveFailed
        } finally {
            busy = false
        }
    }

    async function allow(row: Row): Promise<RunnerPluginWrite | 'denied' | 'cancelled'> {
        const { allowPluginOnServer } = await import('src/ts/plugins/apiV3/v3.svelte')
        return await allowPluginOnServer({ name: row.name, displayName: row.displayName, script: row.script ?? '' })
    }

    function statusText(row: Row): string {
        switch (row.status) {
            case 'allowed': return language.scheduledRuns.pluginAllowed
            case 'outdated': return language.scheduledRuns.pluginOutdated
            case 'not-allowed': return language.scheduledRuns.pluginNotAllowed
        }
    }
</script>

{#if rows !== null || unreadable}
    <div class="mb-6 flex flex-col gap-2" data-testid="scheduled-runs-plugins">
        <h4 class="font-semibold">{language.scheduledRuns.pluginsTitle}</h4>
        <span class="text-sm text-textcolor2">{language.scheduledRuns.pluginsHelp}</span>
        <span class="text-sm text-textcolor2">{language.scheduledRuns.pluginsLimits}</span>
        {#if unreadable}
            <p class="text-sm text-draculared" role="alert" data-testid="scheduled-runs-plugins-unreadable">{language.scheduledRuns.pluginsUnreadable}</p>
        {:else if rows !== null}
            {#if rows.length === 0}
                <span class="text-sm text-textcolor2" data-testid="scheduled-runs-plugins-empty">{language.scheduledRuns.pluginsEmpty}</span>
            {:else}
                <ul class="flex flex-col gap-2">
                    {#each rows as row (`${row.status}:${row.hash}:${row.name}`)}
                        <li class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-darkborderc p-3" data-testid="scheduled-runs-plugin">
                            <div class="flex min-w-0 flex-col">
                                <span class="break-words text-textcolor" data-testid="scheduled-runs-plugin-name">{row.displayName}</span>
                                <span class="text-sm text-textcolor2" data-testid="scheduled-runs-plugin-status">{statusText(row)}</span>
                            </div>
                            {#if row.status === 'not-allowed'}
                                <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { void press(() => allow(row)) }}>{language.scheduledRuns.pluginAllow}</Button>
                            {:else}
                                <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { void press(() => removeRunnerPlugin(row.hash)) }}>{language.scheduledRuns.pluginRemove}</Button>
                            {/if}
                        </li>
                    {/each}
                </ul>
            {/if}
        {/if}
        {#if error !== ''}
            <p class="text-sm text-draculared" role="alert" data-testid="scheduled-runs-plugins-error">{error}</p>
        {/if}
    </div>
{/if}
