<script lang="ts">
    import { language } from 'src/lang'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import { readServerList, type McpServerRecord } from 'src/ts/process/mcp/library/mcpServerRecord'
    import {
        enableMcpServer,
        readWorkspaceConfig,
        resolveMcpRefs,
        type ConfigRefusal,
    } from 'src/ts/process/utility/workspace/workspaceConfig'
    import { stdioSpawnRefusal } from 'src/ts/process/mcp/stdioSpawn'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import { libraryOnNodePage } from './mcpServerRows'
    import { createNodeProgramStateView } from './nodeProgramState.svelte'

    interface Props {
        workspaceId: string
        onclose: () => void
    }

    let { workspaceId, onclose }: Props = $props()

    const text = $derived(language.utility.servers.sheet)
    const page = $derived(language.utility.servers.page)
    const workspaceText = $derived(language.utility.servers.workspace)
    const lib = $derived(language.utility.library)
    let notice = $state('')
    const desktop = $derived(stdioSpawnRefusal() === null)
    // A Node page offers its readable program records only while its server runs programs (render only).
    const nodePage = libraryOnNodePage()
    const programState = createNodeProgramStateView()
    const hostRuns = $derived(nodePage && programState.current === 'on')
    const hidePrograms = $derived(nodePage && !hostRuns)

    const stored = $derived(DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === workspaceId))
    const config = $derived(readWorkspaceConfig(stored?.config))
    const list = $derived(readServerList(DBState.db.utilityMcpServers))
    const enabledIds = $derived(new Set(
        resolveMcpRefs(stored?.config, DBState.db.utilityMcpServers)
            .filter((row) => row.ref !== null && !row.shadowed)
            .map((row) => row.ref?.id),
    ))

    function targetOf(record: McpServerRecord): string {
        if (record.kind === 'http') {
            return escapeBidiControls(record.http?.url ?? '')
        }
        const stdio = record.stdio
        return escapeBidiControls(stdio === undefined ? '' : [stdio.command, ...stdio.args].join(' '))
    }

    function refusalText(reason: ConfigRefusal): string {
        if (reason === 'list-unreadable' || reason === 'unreadable-entry' || reason === 'not-admitted') {
            return workspaceText.refusal[reason]
        }
        return lib.skills.refusal[reason]
    }

    function add(id: string) {
        const result = enableMcpServer(workspaceId, id)
        notice = result.ok === false ? refusalText(result.reason) : ''
    }
</script>

<div class="flex flex-col gap-3 rounded-md border border-darkborderc bg-bgcolor p-4" data-testid="server-sheet">
    <h3 class="font-bold">{text.heading}</h3>
    {#if !list.ok}
        <p class="text-sm text-draculared" role="alert" data-testid="server-sheet-unreadable-list">{text.listUnreadable}</p>
    {/if}
    {#if !config.ok}
        <p class="text-sm text-draculared" role="alert" data-testid="server-sheet-config-unreadable">{lib.skills.refusal['config-unreadable']}</p>
    {/if}
    {#if notice}
        <p class="min-w-0 break-words text-sm text-textcolor" role="status" data-testid="server-sheet-notice">{notice}</p>
    {/if}
    {#if list.ok}
        {#if list.entries.length === 0}
            <p class="text-textcolor2" data-testid="server-sheet-empty">{text.empty}</p>
        {:else}
            <ul class="flex flex-col gap-2" data-testid="server-sheet-list">
                {#each list.entries.filter((item) => !(hidePrograms && item.read.ok && item.read.record.kind === 'stdio')) as entry (entry.index)}
                    {#if entry.read.ok && !entry.shared}
                        {@const record = entry.read.record}
                        <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-2" data-testid="server-sheet-row">
                            <div class="flex min-w-0 flex-1 basis-40 flex-col">
                                <span class="min-w-0 break-words font-bold" data-testid="server-sheet-name">{escapeBidiControls(record.name)}</span>
                                <span class="flex flex-wrap gap-2 text-sm text-textcolor2">
                                    <span>{record.kind === 'http' ? page.kindHttp : page.kindStdio}</span>
                                    {#if record.kind === 'stdio' && !desktop && !hostRuns}
                                        <span data-testid="server-sheet-desktop-only">{page.desktopOnly}</span>
                                    {/if}
                                </span>
                                <span class="min-w-0 break-all text-sm text-textcolor2" data-testid="server-sheet-target">{targetOf(record)}</span>
                            </div>
                            {#if enabledIds.has(record.id)}
                                <span class="min-h-11 content-center text-sm font-bold text-textcolor2" data-testid="server-sheet-added">{text.added}</span>
                            {:else}
                                <Button className="min-h-11" disabled={!config.ok} onclick={() => add(record.id)}>{text.add}</Button>
                            {/if}
                        </li>
                    {:else}
                        <li class="min-w-0 break-words rounded-md border border-draculared px-3 py-2 text-sm text-draculared" data-testid={entry.shared ? 'server-sheet-duplicate' : 'server-sheet-needs-newer'}>{entry.shared ? page.duplicate : text.needsNewer}</li>
                    {/if}
                {/each}
            </ul>
        {/if}
    {/if}
    <div>
        <Button className="min-h-11" styled="outlined" onclick={onclose}>{page.close}</Button>
    </div>
</div>
