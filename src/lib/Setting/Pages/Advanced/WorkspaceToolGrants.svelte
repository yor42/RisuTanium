<script lang="ts">
    import { onMount } from "svelte";
    import { language } from "src/lang";
    import { listToolGrants, revokeAllToolGrants, revokeToolGrant, type ToolGrantRow } from "src/ts/process/mcp/toolGrants";
    import { alertConfirm } from "src/ts/alert";
    import { DBState } from "src/ts/stores.svelte";
    import { isWorkspaceServerUrl, parseWorkspaceServerUrl } from "src/ts/process/mcp/workspaceServerUrl";
    import { readServerList } from "src/ts/process/mcp/library/mcpServerRecord";
    import { defHash } from "src/ts/process/mcp/library/mcpServerHash";
    import Button from "src/lib/UI/GUI/Button.svelte";
    import CheckInput from "src/lib/UI/GUI/CheckInput.svelte";
    import { FOLDER_CHANGE_LIMIT_MAX, FOLDER_CHANGE_LIMIT_MIN, FOLDER_DELETE_KEY, FOLDER_TIER_KEY, FOLDER_TIER_URL, readFolderChangeLimit, writeFolderChangeLimit } from "src/ts/process/mcp/folder/folderTier";
    import { readFolderDeleteSwitch, setFolderDeleteSwitch } from "src/ts/process/mcp/folder/folderDeleteSwitch";
    import { parseNodeWorkspaceScope } from "src/ts/process/utility/nodeWorkspace/nodeWorkspaceAddress";
    import { LOOSE_SCOPE } from "src/ts/process/utility/library/looseRun";
    import { findAssistant } from "src/ts/process/utility/assistants/assistantModel";

    const text = $derived(language.utility.toolGrants);

    let rows = $state<ToolGrantRow[]>([]);
    let failed = $state(false);
    // The root key of each workspace's folder now, so a saved file-changes row given for another folder reads "No longer applies".
    let folderRoots = $state<Record<string, string | null>>({});
    // The epoch of the turn-on of each assistant folder that is on now; null when the server could not be asked. A saved file-changes row of an assistant folder is in effect only under its folder's epoch.
    let nodeEpochs = $state<Record<string, string> | null>(null);
    let changeLimit = $state<number>(20);
    let deleteSwitch = $state(false);
    // The epoch the stored switch reads now; a saved delete row given under another epoch covers nothing.
    let deleteEpoch = $state<string | null>(null);
    let switchRequest = 0;
    let deleteSwitchFailed = $state(false);

    function isTierRow(row: ToolGrantRow): boolean {
        return row.url === FOLDER_TIER_URL && (row.tool === FOLDER_TIER_KEY || row.tool === FOLDER_DELETE_KEY);
    }

    function isDeleteTierRow(row: ToolGrantRow): boolean {
        return row.url === FOLDER_TIER_URL && row.tool === FOLDER_DELETE_KEY;
    }

    function tierClassText(row: ToolGrantRow): string {
        return isDeleteTierRow(row) ? text.classFolderDeletes : text.classFolderChanges;
    }

    function assistantIdOf(workspaceId: string): string | null {
        return parseNodeWorkspaceScope(workspaceId);
    }

    // `status` only says an assistant file-changes row is well-formed; it is in effect only under the epoch the server reports now (a failed read counts as another epoch).
    function assistantRowDead(row: ToolGrantRow): boolean {
        const id = assistantIdOf(row.workspaceId);
        return id !== null && row.tool === FOLDER_TIER_KEY && (row.epoch === undefined || nodeEpochs === null || row.epoch !== nodeEpochs[id]);
    }

    function tierNoLongerApplies(row: ToolGrantRow): boolean {
        return isTierRow(row) && (row.root === undefined || row.root !== folderRoots[row.workspaceId])
            || (isDeleteTierRow(row) && deleteEpoch !== null && row.epoch !== deleteEpoch)
            || (isTierRow(row) && assistantRowDead(row));
    }

    const groups = $derived.by(() => {
        const byWorkspace = new Map<string, ToolGrantRow[]>();
        for (const row of rows) {
            const list = byWorkspace.get(row.workspaceId) ?? [];
            list.push(row);
            byWorkspace.set(row.workspaceId, list);
        }
        return [...byWorkspace].map(([workspaceId, tools]) => {
            const assistantId = assistantIdOf(workspaceId);
            const assistantName = assistantId === null ? null : findAssistant(assistantId)?.name ?? null;
            return {
                workspaceId,
                assistant: assistantId !== null,
                name: assistantId !== null
                    ? (assistantName !== null && assistantName !== "" ? text.assistantFolderName(assistantName) : null)
                    : workspaceId === LOOSE_SCOPE ? language.utility.looseTools.scopeName
                    : DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === workspaceId)?.name ?? null,
                tools,
            };
        });
    });

    async function refresh() {
        const listed = await listToolGrants();
        const roots: Record<string, string | null> = {};
        const tierWorkspaces = [...new Set(listed.filter(isTierRow).map((row) => row.workspaceId))];
        if (tierWorkspaces.length > 0) {
            const [{ getFolderConsent }, { folderRootKey }] = await Promise.all([
                import("src/ts/process/mcp/folder/folderConsent"),
                import("src/ts/process/mcp/folder/folderUndo"),
            ]);
            for (const workspaceId of tierWorkspaces) {
                const canon = await getFolderConsent(workspaceId);
                roots[workspaceId] = canon === null ? null : await folderRootKey(canon);
            }
        }
        let epochs: Record<string, string> | null = null;
        if (tierWorkspaces.some((workspaceId) => assistantIdOf(workspaceId) !== null)) {
            try {
                epochs = await (await import("src/ts/process/utility/nodeWorkspace/nodeWorkspace")).readNodeWorkspaceEpochs();
            } catch {
                epochs = null;
            }
        }
        nodeEpochs = epochs;
        folderRoots = roots;
        rows = listed;
    }

    async function loadLimit() {
        changeLimit = await readFolderChangeLimit();
    }

    async function loadSwitch() {
        deleteEpoch = await readFolderDeleteSwitch();
        deleteSwitch = deleteEpoch !== null;
    }

    async function changeSwitch(next: boolean) {
        const request = ++switchRequest;
        const saved = await setFolderDeleteSwitch(next);
        // Only the latest call shows its outcome, and the display is what the store reads after it, not what was asked.
        if (request === switchRequest) {
            deleteSwitchFailed = !saved;
            await loadSwitch();
        }
        await refresh();
    }

    async function saveLimit(event: Event) {
        const input = event.currentTarget as HTMLInputElement;
        const value = Number(input.value);
        if (!Number.isFinite(value)) {
            input.value = String(changeLimit);
            return;
        }
        const next = Math.min(FOLDER_CHANGE_LIMIT_MAX, Math.max(FOLDER_CHANGE_LIMIT_MIN, Math.trunc(value)));
        // A limit that could not be saved leaves the field showing the value that still applies.
        if (await writeFolderChangeLimit(next)) {
            changeLimit = next;
        }
        input.value = String(changeLimit);
    }

    async function revoke(row: ToolGrantRow) {
        failed = !(await revokeToolGrant(row.workspaceId, row.url, row.tool));
        await refresh();
    }

    async function revokeAll() {
        if (!(await alertConfirm(text.revokeAllConfirm))) {
            return;
        }
        failed = !(await revokeAllToolGrants());
        await refresh();
    }

    type ServerRowInfo = { name: string | null, removed: boolean, noLongerApplies: boolean };

    /**
     * What a workspace-server row says about its server: the record's name (a record text, rendered as text only), "Removed
     * server" when the record is gone, and "No longer applies" when the grant's definition hash is no longer the record's
     * (edited), the record is gone, unreadable or shared. Rendering only: a stale row is kept until the user revokes it.
     */
    function serverInfo(url: string): ServerRowInfo | null {
        if (!isWorkspaceServerUrl(url)) {
            return null;
        }
        const ref = parseWorkspaceServerUrl(url);
        const list = readServerList(DBState.db.utilityMcpServers);
        if (ref === null || list.ok === false) {
            return { name: null, removed: false, noLongerApplies: true };
        }
        const holders = list.entries.filter((entry) => typeof entry.raw === "object" && entry.raw !== null && (entry.raw as { id?: unknown }).id === ref.id);
        if (holders.length === 0) {
            return { name: null, removed: true, noLongerApplies: true };
        }
        const holder = holders[0];
        if (holders.length !== 1 || holder.shared || holder.read.ok === false) {
            return { name: null, removed: false, noLongerApplies: true };
        }
        return { name: holder.read.record.name, removed: false, noLongerApplies: defHash(holder.read.record) !== ref.hash };
    }

    function classText(cap: string | null): string | null {
        switch (cap) {
            case "workspace-write": return text.classWorkspaceWrite;
            case "workspace-delete": return text.classWorkspaceDelete;
            case "network-mcp": return text.classNetworkServer;
            case "stdio-call": return text.classServerProgram;
            case "folder-write": return text.classFolderChanges;
            default: return null;
        }
    }

    function dateOf(at: number): string {
        return at > 0 ? new Date(at).toLocaleDateString() : "";
    }

    onMount(() => {
        void loadLimit();
        void loadSwitch();
        void refresh();
    });
</script>

<div class="mb-4 flex flex-col gap-2 text-textcolor" data-testid="tool-grants">
    <h2 class="text-xl font-bold">{text.heading}</h2>
    <span class="text-sm text-textcolor2">{text.help}</span>
    {#if failed}
        <span class="text-sm text-draculared" role="alert" data-testid="tool-grants-failed">{text.revokeFailed}</span>
    {/if}
    <div class="flex flex-col gap-1" data-testid="tool-grants-change-limit">
        <label class="text-sm font-bold" for="tool-grants-change-limit-input">{text.changeLimitLabel}</label>
        <input
            id="tool-grants-change-limit-input"
            type="number"
            inputmode="numeric"
            min={FOLDER_CHANGE_LIMIT_MIN}
            max={FOLDER_CHANGE_LIMIT_MAX}
            step="1"
            class="min-h-11 w-28 rounded-md border border-darkborderc bg-darkbg px-3 text-textcolor risu-focus-ring"
            value={changeLimit}
            aria-describedby="tool-grants-change-limit-help"
            data-testid="tool-grants-change-limit-input"
            onchange={saveLimit}
        />
        <span id="tool-grants-change-limit-help" class="text-sm text-textcolor2">{text.changeLimitHelp}</span>
    </div>
    <div class="flex flex-col gap-1" data-testid="tool-grants-delete-switch">
        <CheckInput bind:check={deleteSwitch} name={text.deleteSwitchLabel} onChange={changeSwitch} />
        <span class="text-sm text-textcolor2" data-testid="tool-grants-delete-switch-help">{text.deleteSwitchHelp}</span>
        {#if deleteSwitchFailed}
            <span class="text-sm text-draculared" role="alert" data-testid="tool-grants-delete-switch-failed">{text.deleteSwitchNotSaved}</span>
        {/if}
    </div>
    {#if groups.length === 0}
        <span class="text-textcolor2" data-testid="tool-grants-empty">{text.empty}</span>
    {:else}
        {#each groups as group (group.workspaceId)}
            <div class="flex flex-col gap-2 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="tool-grants-workspace">
                <div class="min-w-0 break-words font-bold" data-testid="tool-grants-workspace-name">
                    {group.name ?? (group.assistant ? text.unknownAssistant : text.deletedWorkspace)}
                    {#if group.name === null}
                        <span class="break-all text-sm font-normal text-textcolor2" data-testid="tool-grants-workspace-id">{group.workspaceId}</span>
                    {/if}
                </div>
                <ul class="flex flex-col gap-2">
                    {#each group.tools as row (`${row.url}|${row.tool}`)}
                        {@const info = serverInfo(row.url)}
                        <li class="flex flex-wrap items-center gap-2" data-testid="tool-grants-row">
                            <div class="flex min-w-0 flex-1 flex-col">
                                {#if isTierRow(row)}
                                    <span class="break-words" data-testid="tool-grants-tool">{tierClassText(row)}</span>
                                    <span class="text-sm text-textcolor2" data-testid="tool-grants-folder-scope">{assistantIdOf(row.workspaceId) !== null ? text.assistantFolderScope : text.folderScope}</span>
                                    {#if tierNoLongerApplies(row)}
                                        <span class="text-sm text-draculared" data-testid="tool-grants-no-longer">{text.noLongerApplies}</span>
                                    {:else if isDeleteTierRow(row) && !deleteSwitch}
                                        <span class="text-sm text-textcolor2" data-testid="tool-grants-deletes-off">{text.deletesOff}</span>
                                    {/if}
                                {:else}
                                    <bdi class="break-all" data-testid="tool-grants-tool">{row.tool}</bdi>
                                {/if}
                                {#if row.cap !== null && !isTierRow(row)}
                                    <span class="text-sm text-textcolor2" data-testid="tool-grants-class">
                                        {#if classText(row.cap) !== null}{classText(row.cap)}{:else}<bdi class="break-all">{row.cap}</bdi>{/if}
                                    </span>
                                {/if}
                                {#if info !== null}
                                    {#if info.removed}
                                        <span class="text-sm text-textcolor2" data-testid="tool-grants-server">{text.removedServer}</span>
                                    {:else if info.name !== null}
                                        <bdi class="break-all text-sm text-textcolor2" data-testid="tool-grants-server">{info.name}</bdi>
                                    {/if}
                                    {#if info.noLongerApplies}
                                        <span class="text-sm text-draculared" data-testid="tool-grants-no-longer">{text.noLongerApplies}</span>
                                    {/if}
                                {/if}
                                {#if row.status === "stale" && !(info?.noLongerApplies ?? false) && !tierNoLongerApplies(row)}
                                    <span class="text-sm text-draculared" data-testid="tool-grants-stale">{text.stale}</span>
                                {/if}
                                {#if row.exp !== null}
                                    <span class="text-sm text-textcolor2" data-testid="tool-grants-expires">{text.expiresOn(dateOf(row.exp))}</span>
                                {/if}
                                {#if dateOf(row.at) !== ""}
                                    <span class="text-sm text-textcolor2" data-testid="tool-grants-date">{text.grantedOn(dateOf(row.at))}</span>
                                {/if}
                            </div>
                            <Button className="min-h-11 min-w-11" styled="danger" onclick={() => revoke(row)}>
                                <span aria-hidden="true">{text.revoke}</span>
                                <span class="sr-only">{text.revokeLabel(isTierRow(row) ? tierClassText(row) : row.tool, group.name ?? (group.assistant ? text.unknownAssistant : text.deletedWorkspace))}</span>
                            </Button>
                        </li>
                    {/each}
                </ul>
            </div>
        {/each}
        <Button className="min-h-11 min-w-11 self-start" styled="danger" onclick={revokeAll}>
            <span data-testid="tool-grants-revoke-all">{text.revokeAll}</span>
        </Button>
    {/if}
</div>
