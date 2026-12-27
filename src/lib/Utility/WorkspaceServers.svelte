<script lang="ts">
    import { language } from 'src/lang'
    import { connectionHasKey } from 'src/ts/connections/keyAccess'
    import { getAllowPrivate } from 'src/ts/network/privateNetworkConsent'
    import { hasServerLanConsent } from 'src/ts/network/mcpServerNetworkConsent'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import {
        admitServerUrl, readServerList, vaultCarriers, type McpServerRecord,
    } from 'src/ts/process/mcp/library/mcpServerRecord'
    import { resetWorkspaceStdioDecline, workspaceStdioDeclined } from 'src/ts/process/mcp/stdioApproval'
    import { stdioSpawnRefusal } from 'src/ts/process/mcp/stdioSpawn'
    import {
        acceptMcpChange,
        readWorkspaceConfig,
        removeMcpServer,
        resolveMcpRefs,
        type ConfigRefusal,
        type ResolvedMcpRef,
    } from 'src/ts/process/utility/workspace/workspaceConfig'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import { libraryOnNodePage, rowRunState } from './mcpServerRows'
    import { createNodeProgramStateView } from './nodeProgramState.svelte'

    interface Props {
        workspaceId: string
        workspaceName: string
    }

    let { workspaceId, workspaceName }: Props = $props()

    const text = $derived(language.utility.servers.workspace)
    const lib = $derived(language.utility.library)
    let notice = $state('')
    // The decline set is a plain map, so a reset bumps this to make the rows read it again.
    let declineTick = $state(0)
    // Whether the page's LAN permission or the server's own consent covers a stored URL, keyed by id and URL. Unknown reads as allowed.
    let lanKnown = $state<Record<string, boolean>>({})
    // On a Node page the server's own `privateProxy` decides, not the page's permission or consent; null is unknown and reads as allowed.
    const nodePage = libraryOnNodePage()
    const programState = createNodeProgramStateView()
    const hostRuns = $derived(nodePage && programState.current === 'on')
    const hidePrograms = $derived(nodePage && !hostRuns)
    let serverLan = $state<boolean | null>(null)

    const stored = $derived(DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === workspaceId))
    const config = $derived(readWorkspaceConfig(stored?.config))
    const resolved = $derived(config.ok ? resolveMcpRefs(stored?.config, DBState.db.utilityMcpServers) : [])
    const desktop = $derived(stdioSpawnRefusal() === null)
    const runsPrograms = $derived(desktop || hostRuns)

    function recordOf(row: ResolvedMcpRef): McpServerRecord | null {
        if (row.ref === null || (row.state !== 'ok' && row.state !== 'changed')) {
            return null
        }
        const list = readServerList(DBState.db.utilityMcpServers)
        if (list.ok === false) {
            return null
        }
        const id = row.ref.id
        const entry = list.entries.find((item) => typeof item.raw === 'object' && item.raw !== null && (item.raw as { id?: unknown }).id === id)
        return entry !== undefined && entry.read.ok && !entry.shared ? entry.read.record : null
    }

    function needsLanCheck(record: McpServerRecord | null): record is McpServerRecord & { http: { url: string } } {
        if (record === null || record.kind !== 'http' || record.http === undefined) {
            return false
        }
        const admission = admitServerUrl(record.http.url, false)
        return admission.ok === false && admission.reason === 'needs-lan'
    }

    /** Whether the record's http host name works only after the user confirmed it, whatever this page's local network access is. */
    function needsConsentCheck(record: McpServerRecord | null): record is McpServerRecord & { http: { url: string } } {
        if (record === null || record.kind !== 'http' || record.http === undefined) {
            return false
        }
        const admission = admitServerUrl(record.http.url, false)
        return admission.ok === false && admission.reason === 'needs-consent'
    }

    async function checkConsent(id: string, url: string) {
        lanKnown[lanKey(id, url)] = await hasServerLanConsent(id, url)
    }

    const lanKey = (id: string, url: string): string => `${id}\n${url}`

    async function checkLan(id: string, url: string) {
        const allowed = (await getAllowPrivate()) || (await hasServerLanConsent(id, url))
        lanKnown[lanKey(id, url)] = allowed
    }

    $effect(() => {
        if (!nodePage) {
            return
        }
        let live = true
        void import('src/ts/storage/nodeStorage')
            .then(({ nodeCaps }) => nodeCaps())
            .then((caps) => { if (live) { serverLan = caps.privateProxy } })
            .catch(() => { if (live) { serverLan = false } })
        return () => { live = false }
    })

    $effect(() => {
        for (const row of resolved) {
            const record = recordOf(row)
            if (needsConsentCheck(record)) {
                void checkConsent(record.id, record.http.url)
            }
        }
    })

    $effect(() => {
        if (nodePage) {
            return
        }
        for (const row of resolved) {
            const record = recordOf(row)
            if (needsLanCheck(record)) {
                void checkLan(record.id, record.http.url)
            }
        }
    })

    function hasKey(slot: { id: string }): boolean {
        const carrier = vaultCarriers(DBState.db).find((candidate) => candidate.id === slot.id)
        return carrier !== undefined && connectionHasKey(carrier)
    }

    function runLabelOf(record: McpServerRecord | null): string {
        if (record === null) {
            return ''
        }
        const state = rowRunState(record, {
            desktop: runsPrograms,
            lanAllowed: !needsLanCheck(record) || (nodePage ? (serverLan ?? true) : (lanKnown[lanKey(record.id, record.http.url)] ?? true)),
            confirmed: !needsConsentCheck(record) || (lanKnown[lanKey(record.id, record.http.url)] ?? true),
            hasKey,
            onNodePage: nodePage,
        })
        return state === 'desktopOnly' || state === 'needsSecret' || state === 'needsLan' || state === 'needsServerLan' || state === 'needsConsent' || state === 'needsSignIn' ? text.run[state] : ''
    }

    function changedNoteOf(record: McpServerRecord | null): string {
        if (record === null) {
            return ''
        }
        if (record.kind === 'http') {
            return text.changedUrl(escapeBidiControls(record.http?.url ?? ''))
        }
        const stdio = record.stdio
        return text.changedCommand(escapeBidiControls(stdio === undefined ? '' : [stdio.command, ...stdio.args].join(' ')))
    }

    interface ServerRow {
        row: ResolvedMcpRef
        name: string
        record: McpServerRecord | null
        runLabel: string
        changedTarget: string
        canAskAgain: boolean
    }

    const rows = $derived.by((): ServerRow[] => {
        void declineTick
        // On a Node page whose server runs no programs, a row whose live record is a program is not shown (render only; the config is untouched).
        return resolved.filter((row) => !(hidePrograms && recordOf(row)?.kind === 'stdio')).map((row): ServerRow => {
            const record = recordOf(row)
            const ref = row.ref
            return {
                row,
                name: row.name === undefined ? lib.skills.unnamed : escapeBidiControls(row.name),
                record,
                runLabel: row.shadowed ? '' : runLabelOf(record),
                changedTarget: row.state === 'changed' ? changedNoteOf(record) : '',
                canAskAgain: runsPrograms && !row.shadowed && ref !== null && record !== null && record.kind === 'stdio'
                    && workspaceStdioDeclined({ workspaceId, entryId: ref.id }),
            }
        })
    })

    function refusalText(reason: ConfigRefusal): string {
        if (reason === 'list-unreadable' || reason === 'unreadable-entry' || reason === 'not-admitted') {
            return text.refusal[reason]
        }
        return lib.skills.refusal[reason]
    }

    function show(result: { ok: true } | { ok: false, reason: ConfigRefusal }) {
        notice = result.ok === false ? refusalText(result.reason) : ''
    }

    function accept(view: ServerRow) {
        if (view.row.ref !== null) {
            show(acceptMcpChange(workspaceId, view.row.ref.id))
        }
    }

    function remove(view: ServerRow) {
        show(removeMcpServer(workspaceId, view.row.index, view.row.raw))
    }

    function askAgain(view: ServerRow) {
        const ref = view.row.ref
        if (ref === null) {
            return
        }
        resetWorkspaceStdioDecline({ workspaceId, entryId: ref.id })
        declineTick += 1
        notice = text.askedAgain(view.name)
    }
</script>

<h3 class="font-bold">{text.heading}</h3>
<p class="text-sm text-textcolor2">{text.intro}</p>
{#if !config.ok}
    <p class="rounded-md border border-draculared p-2 text-sm text-draculared" role="alert" data-testid="workspace-servers-config-unreadable">{lib.skills.configUnreadable(escapeBidiControls(workspaceName))}</p>
{:else}
    {#if notice}
        <p class="min-w-0 break-words text-sm text-textcolor" role="status" data-testid="workspace-servers-notice">{notice}</p>
    {/if}
    {#if rows.length === 0}
        <p class="text-textcolor2" data-testid="workspace-servers-none">{text.none}</p>
    {:else}
        <ul class="flex flex-col gap-2" data-testid="workspace-servers">
            {#each rows as view (view.row.index)}
                <li class="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 {view.row.state === 'ok' ? 'border-darkborderc' : 'border-draculared'}" data-testid="workspace-server">
                    <div class="flex min-w-0 flex-1 basis-40 flex-col">
                        <span class="min-w-0 break-words font-bold" data-testid="workspace-server-name">{view.name}</span>
                        <span class="text-sm font-bold {view.row.state === 'ok' ? 'text-textcolor2' : 'text-draculared'}" data-testid="workspace-server-state">{text.state[view.row.state]}</span>
                        {#if view.runLabel !== ''}
                            <span class="min-w-0 break-words text-sm text-textcolor2" data-testid="workspace-server-run">{view.runLabel}</span>
                        {/if}
                        {#if view.row.state === 'changed'}
                            <span class="min-w-0 break-words text-sm text-textcolor2">{text.changedNote}</span>
                            {#if view.changedTarget !== ''}
                                <span class="min-w-0 break-all text-sm text-textcolor2" data-testid="workspace-server-changed-target">{view.changedTarget}</span>
                            {/if}
                        {:else if view.row.state === 'missing'}
                            <span class="min-w-0 break-words text-sm text-draculared">{text.missingNote}</span>
                        {:else if view.row.state === 'unreadable'}
                            <span class="min-w-0 break-words text-sm text-draculared">{text.unreadableNote}</span>
                        {/if}
                        {#if view.row.shadowed}
                            <span class="min-w-0 break-words text-sm text-draculared" data-testid="workspace-server-shadowed">{text.shadowed}</span>
                        {/if}
                    </div>
                    {#if view.row.state === 'changed' && !view.row.shadowed}
                        <Button className="min-h-11" onclick={() => accept(view)}>{text.acceptChange}</Button>
                    {/if}
                    {#if view.canAskAgain}
                        <Button className="min-h-11" styled="outlined" onclick={() => askAgain(view)}>{text.askAgain}</Button>
                    {/if}
                    <Button className="min-h-11" styled="danger" onclick={() => remove(view)}>{text.remove}</Button>
                </li>
            {/each}
        </ul>
    {/if}
{/if}
