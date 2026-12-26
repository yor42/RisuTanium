<script lang="ts">
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import { revokeServerLanConsent } from 'src/ts/network/mcpServerNetworkConsent'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import { copyStarter, removeServerRecord } from 'src/ts/process/mcp/library/mcpServerModel.svelte'
    import { readServerList, vaultCarriers, type McpServerRecord, type ServerListEntry } from 'src/ts/process/mcp/library/mcpServerRecord'
    import { MCP_STARTERS } from 'src/ts/process/mcp/library/mcpStarters'
    import { stdioSpawnRefusal } from 'src/ts/process/mcp/stdioSpawn'
    import { connectionHasKey } from 'src/ts/connections/keyAccess'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import TextInput from '../UI/GUI/TextInput.svelte'
    import McpServerEditor from './McpServerEditor.svelte'
    import { libraryOnNodePage, refusalText, rowRunState } from './mcpServerRows'
    import { createNodeProgramStateView } from './nodeProgramState.svelte'

    interface Props {
        onclose: () => void
    }

    let { onclose }: Props = $props()

    const text = $derived(language.utility.servers.page)

    // The editor shows in place of the list: `null` is the list, `{ id: null }` a new server, `{ id }` the server's page.
    let editing = $state<{ id: string | null } | null>(null)
    let notice = $state('')
    let folder = $state('')
    let folderNotice = $state('')

    const list = $derived(readServerList(DBState.db.utilityMcpServers))
    const desktop = $derived(stdioSpawnRefusal() === null)
    // A Node page runs programs only while its server has them on. Otherwise its readable program records and program
    // starters are not shown (render only, nothing is written).
    const nodePage = libraryOnNodePage()
    const programState = createNodeProgramStateView()
    const hostRuns = $derived(nodePage && programState.current === 'on')
    const hidePrograms = $derived(nodePage && !hostRuns)
    const starters = $derived(MCP_STARTERS.filter((starter) => !(hidePrograms && starter.kind === 'stdio')))
    // On a Node page whether a private address works is the server's own setting; unknown (null) shows no label yet.
    let serverLan = $state<boolean | null>(null)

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

    /** Whether a Node page's row waits for the server's operator to allow its private address. */
    function needsServerLan(record: McpServerRecord): boolean {
        return nodePage && serverLan === false
            && rowRunState(record, { desktop: true, lanAllowed: false, hasKey: () => true, onNodePage: true }) === 'needsServerLan'
    }

    function hiddenOnNode(entry: ServerListEntry): boolean {
        return hidePrograms && entry.read.ok && entry.read.record.kind === 'stdio'
    }

    function rawIdOf(raw: unknown): string | null {
        if (typeof raw !== 'object' || raw === null) {
            return null
        }
        const id = (raw as { id?: unknown }).id
        return typeof id === 'string' ? id : null
    }

    /** The sign-in badge of a readable record: only the refresh slot decides; user secrets and the address are not judged here. */
    function badgeOf(record: McpServerRecord): 'signedIn' | 'needsSignIn' | null {
        const state = rowRunState(record, {
            desktop: true,
            lanAllowed: true,
            hasKey: (slot) => {
                if (slot.use !== 'oauth-refresh') {
                    return true
                }
                const carrier = vaultCarriers(DBState.db).find((candidate) => candidate.id === slot.id)
                return carrier !== undefined && connectionHasKey(carrier)
            },
        })
        return state === 'signedIn' || state === 'needsSignIn' ? state : null
    }

    function targetOf(record: McpServerRecord): string {
        if (record.kind === 'http') {
            return escapeBidiControls(record.http?.url ?? '')
        }
        const stdio = record.stdio
        return escapeBidiControls(stdio === undefined ? '' : [stdio.command, ...stdio.args].join(' '))
    }

    async function remove(entry: ServerListEntry) {
        notice = ''
        const id = rawIdOf(entry.raw)
        const result = await removeServerRecord(entry.raw, (info) => alertConfirm(
            entry.read.ok
                ? text.removeConfirm(
                    escapeBidiControls(entry.read.record.name),
                    info.referencing.map((workspace) => escapeBidiControls(workspace.name === '' ? workspace.id : workspace.name)).join('\n'),
                )
                : text.removeConfirmUnreadable,
        ))
        if (result.ok === false) {
            if (result.reason !== 'declined') {
                notice = refusalText(result.reason) ?? ''
            }
            return
        }
        // Consent is dropped only when no remaining entry holds the id, because a revoke deletes every grant of the id.
        // The server is already gone, so a revoke that fails leaves only an unreachable grant; it is not reported.
        const fresh = readServerList(DBState.db.utilityMcpServers)
        if (id !== null && fresh.ok && !fresh.entries.some((other) => rawIdOf(other.raw) === id)) {
            await revokeServerLanConsent(id)
        }
        notice = text.removed
    }

    function addStarter(starterId: string, name: string, options?: { folder: string }) {
        notice = ''
        folderNotice = ''
        const result = copyStarter(starterId, options)
        if (result.ok === false) {
            notice = refusalText(result.reason) ?? ''
            return
        }
        notice = text.starterAdded(escapeBidiControls(name))
    }

    function addFilesystem(name: string) {
        notice = ''
        const typed = folder.trim()
        if (typed === '') {
            folderNotice = text.folderRequired
            return
        }
        // The folder is the last argument of the program, so a leading dash would be read as an option.
        if (typed.startsWith('-')) {
            folderNotice = text.folderDash
            return
        }
        addStarter('filesystem', name, { folder: typed })
    }
</script>

{#if editing !== null}
    <McpServerEditor entryId={editing.id} onclose={() => { editing = null }} />
{:else}
    <div class="flex flex-col gap-3 rounded-md border border-darkborderc bg-bgcolor p-4" data-testid="server-library">
        <h3 class="text-lg font-bold">{text.heading}</h3>
        <p class="text-sm text-textcolor2">{text.intro}</p>
        {#if nodePage && programState.current === 'off'}
            <p class="min-w-0 break-words text-sm text-textcolor2" data-testid="server-programs-off">{text.programsOff}</p>
        {/if}

        <div class="flex flex-wrap gap-2">
            {#if list.ok}
                <Button className="min-h-11" onclick={() => { notice = ''; editing = { id: null } }}>{text.add}</Button>
            {/if}
            <Button className="min-h-11" styled="outlined" onclick={onclose}>{text.close}</Button>
        </div>

        {#if notice}
            <p class="min-w-0 break-words text-sm text-textcolor" role="status" data-testid="server-notice">{notice}</p>
        {/if}

        {#if !list.ok}
            <p class="text-sm text-draculared" role="alert" data-testid="server-list-unreadable">{text.listUnreadable}</p>
        {:else}
            {#if list.entries.length === 0}
                <p class="text-textcolor2" data-testid="server-empty">{text.none}</p>
            {:else}
                <ul class="flex flex-col gap-2" data-testid="server-entries">
                    {#each list.entries.filter((item) => !hiddenOnNode(item)) as entry (entry.index)}
                        <li class="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 {entry.read.ok && !entry.shared ? 'border-darkborderc' : 'border-draculared'}" data-testid="server-entry">
                            <div class="flex min-w-0 flex-1 basis-40 flex-col">
                                {#if entry.read.ok}
                                    {@const record = entry.read.record}
                                    {@const badge = badgeOf(record)}
                                    <span class="min-w-0 break-words font-bold" data-testid="server-name">{escapeBidiControls(record.name)}</span>
                                    <span class="min-w-0 break-all text-sm text-textcolor2" data-testid="server-target">{targetOf(record)}</span>
                                    <span class="flex flex-wrap gap-2 text-sm text-textcolor2">
                                        <span data-testid="server-kind">{record.kind === 'http' ? text.kindHttp : text.kindStdio}</span>
                                        {#if record.kind === 'stdio' && !desktop && !hostRuns}
                                            <span data-testid="server-desktop-only">{text.desktopOnly}</span>
                                        {/if}
                                        {#if needsServerLan(record)}
                                            <span data-testid="server-needs-server-lan">{text.needsServerLan}</span>
                                        {/if}
                                        {#if badge !== null}
                                            <span data-testid="server-signin-badge">{badge === 'signedIn' ? text.signedIn : text.needsSignIn}</span>
                                        {/if}
                                    </span>
                                    {#if entry.shared}
                                        <span class="min-w-0 break-words text-sm text-draculared" data-testid="server-duplicate">{text.duplicate}</span>
                                    {/if}
                                {:else}
                                    <span class="min-w-0 break-words text-sm text-draculared" data-testid={entry.shared ? 'server-duplicate' : 'server-unreadable'}>{entry.shared ? text.duplicate : text.unreadable}</span>
                                {/if}
                            </div>
                            {#if entry.read.ok && !entry.shared}
                                {@const editId = entry.read.record.id}
                                <Button className="min-h-11" styled="outlined" onclick={() => { notice = ''; editing = { id: editId } }}>{text.edit}</Button>
                            {/if}
                            <Button className="min-h-11" styled="danger" onclick={() => remove(entry)}>{text.remove}</Button>
                        </li>
                    {/each}
                </ul>
            {/if}

            <h4 class="font-bold">{text.starters}</h4>
            <ul class="flex flex-col gap-2" data-testid="server-starters">
                {#each starters as starter (starter.id)}
                    <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-2" data-testid="server-starter">
                        <div class="flex min-w-0 flex-1 basis-40 flex-col">
                            <span class="min-w-0 break-words font-bold">{starter.name}</span>
                            {#if starter.desktopOnly && !hostRuns}
                                <span class="text-sm text-textcolor2" data-testid="server-starter-desktop-only">{text.desktopOnly}</span>
                            {/if}
                            {#if starter.id === 'filesystem'}
                                <span id="server-starter-folder-label" class="mt-1 text-sm text-textcolor2">{hostRuns ? text.folderLabelHost : text.folderLabel}</span>
                                <TextInput id="server-starter-folder" labelId="server-starter-folder-label" className="min-h-11 min-w-0" fullwidth bind:value={folder} />
                                <span class="min-w-0 break-words text-sm text-textcolor2" data-testid="server-starter-folder-rights">{hostRuns ? text.folderRightsNoteHost : text.folderRightsNote}</span>
                                {#if folderNotice}
                                    <span class="min-w-0 break-words text-sm text-draculared" role="alert" data-testid="server-folder-notice">{folderNotice}</span>
                                {/if}
                            {/if}
                        </div>
                        <Button
                            className="min-h-11"
                            styled="outlined"
                            onclick={() => starter.id === 'filesystem' ? addFilesystem(starter.name) : addStarter(starter.id, starter.name)}
                        >{text.starterAdd}</Button>
                    </li>
                {/each}
            </ul>
        {/if}
    </div>
{/if}
