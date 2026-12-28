<script lang="ts">
    import { language } from 'src/lang'
    import { sha256Hex } from 'src/ts/assetHash'
    import { readRunnerPlugins, runnerPluginChanges, type RunnerPluginsRead } from 'src/ts/plugins/apiV3/runnerPluginConsent.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'

    /** Whether the plugin that answers a run's model is allowed on the server, and the press that allows it. */
    interface Props {
        /** The model id of the preset the run uses. */
        modelId: string
    }

    let { modelId }: Props = $props()

    type State =
        | { kind: 'missing' }
        | { kind: 'unreadable' }
        | { kind: 'ready', name: string, displayName: string, script: string, allowed: boolean }

    let found = $state<State | null>(null)
    let error = $state('')
    let busy = $state(false)
    let reads = 0

    async function read(id: string): Promise<void> {
        const mine = ++reads
        let next: State | null = null
        try {
            const owner = (await import('src/ts/plugins/apiV3/v3.svelte')).pluginOfModel(id)
            if (owner === null) {
                next = { kind: 'missing' }
            } else {
                const hash = await sha256Hex(new TextEncoder().encode(owner.script))
                const list: RunnerPluginsRead = await readRunnerPlugins()
                if (list.kind === 'ok' || list.kind === 'absent') {
                    const installed = DBState.db.plugins?.find((plugin) => plugin.name === owner.name)
                    next = {
                        kind: 'ready', name: owner.name, displayName: installed?.displayName || owner.name, script: owner.script,
                        allowed: list.plugins.get(hash)?.permissions.includes('provider') === true,
                    }
                } else if (list.kind !== 'refused') {
                    next = { kind: 'unreadable' }
                }
            }
        } catch (caught) {
            console.error('Server plugins: The card could not read the plugin:', caught)
        }
        if (mine === reads) {
            found = next
        }
    }

    $effect(() => {
        const id = modelId
        void runnerPluginChanges()
        void read(id)
    })

    async function allow(plugin: { name: string, displayName: string, script: string }): Promise<void> {
        if (busy) {
            return
        }
        busy = true
        error = ''
        try {
            const result = await (await import('src/ts/plugins/apiV3/v3.svelte')).allowPluginOnServer({ name: plugin.name, displayName: plugin.displayName, script: plugin.script, needsProvider: true })
            if (result === 'unreadable') {
                error = language.scheduledRuns.pluginsUnreadable
            } else if (result === 'failed' || result === 'refused') {
                error = language.scheduledRuns.pluginSaveFailed
            }
        } catch (caught) {
            console.error('Server plugins: The plugin could not be allowed:', caught)
            error = language.scheduledRuns.pluginSaveFailed
        } finally {
            busy = false
        }
    }
</script>

{#if found !== null}
    <div class="flex flex-col gap-1" data-testid="schedule-run-plugin">
        {#if found.kind === 'missing'}
            <p class="text-sm text-draculared" data-testid="schedule-run-plugin-status">{language.scheduledRuns.cardPluginMissing}</p>
        {:else if found.kind === 'unreadable'}
            <p class="text-sm text-draculared" role="alert" data-testid="schedule-run-plugin-status">{language.scheduledRuns.pluginsUnreadable}</p>
        {:else}
            {@const plugin = found}
            <p class="text-sm {plugin.allowed ? 'text-textcolor2' : 'text-draculared'}" data-testid="schedule-run-plugin-status">{plugin.allowed ? language.scheduledRuns.cardPluginAllowed(plugin.displayName) : language.scheduledRuns.cardPluginNotAllowed(plugin.displayName)}</p>
            {#if !plugin.allowed}
                <span class="text-sm text-textcolor2">{language.scheduledRuns.pluginsLimits}</span>
                <div>
                    <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { void allow(plugin) }}>{language.scheduledRuns.pluginAllow}</Button>
                </div>
            {/if}
        {/if}
        {#if error !== ''}
            <p class="text-sm text-draculared" role="alert" data-testid="schedule-run-plugin-error">{error}</p>
        {/if}
    </div>
{/if}
