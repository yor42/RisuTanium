<script lang="ts">
    import { onMount } from "svelte";
    import { language } from "src/lang";
    import { listToolGrants, revokeAllToolGrants, revokeToolGrant, type ToolGrantRow } from "src/ts/process/mcp/toolGrants";
    import { alertConfirm } from "src/ts/alert";
    import { DBState } from "src/ts/stores.svelte";
    import Button from "src/lib/UI/GUI/Button.svelte";

    const text = $derived(language.utility.toolGrants);

    let rows = $state<ToolGrantRow[]>([]);
    let failed = $state(false);

    const groups = $derived.by(() => {
        const byWorkspace = new Map<string, ToolGrantRow[]>();
        for (const row of rows) {
            const list = byWorkspace.get(row.workspaceId) ?? [];
            list.push(row);
            byWorkspace.set(row.workspaceId, list);
        }
        return [...byWorkspace].map(([workspaceId, tools]) => ({
            workspaceId,
            name: DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === workspaceId)?.name ?? null,
            tools,
        }));
    });

    async function refresh() {
        rows = await listToolGrants();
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

    function classText(cap: string | null): string | null {
        switch (cap) {
            case "workspace-write": return text.classWorkspaceWrite;
            case "workspace-delete": return text.classWorkspaceDelete;
            default: return null;
        }
    }

    function dateOf(at: number): string {
        return at > 0 ? new Date(at).toLocaleDateString() : "";
    }

    onMount(refresh);
</script>

<div class="mb-4 flex flex-col gap-2 text-textcolor" data-testid="tool-grants">
    <h2 class="text-xl font-bold">{text.heading}</h2>
    <span class="text-sm text-textcolor2">{text.help}</span>
    {#if failed}
        <span class="text-sm text-draculared" role="alert" data-testid="tool-grants-failed">{text.revokeFailed}</span>
    {/if}
    {#if groups.length === 0}
        <span class="text-textcolor2" data-testid="tool-grants-empty">{text.empty}</span>
    {:else}
        {#each groups as group (group.workspaceId)}
            <div class="flex flex-col gap-2 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="tool-grants-workspace">
                <div class="min-w-0 break-words font-bold" data-testid="tool-grants-workspace-name">
                    {group.name ?? text.deletedWorkspace}
                    {#if group.name === null}
                        <span class="break-all text-sm font-normal text-textcolor2" data-testid="tool-grants-workspace-id">{group.workspaceId}</span>
                    {/if}
                </div>
                <ul class="flex flex-col gap-2">
                    {#each group.tools as row (`${row.url}|${row.tool}`)}
                        <li class="flex flex-wrap items-center gap-2" data-testid="tool-grants-row">
                            <div class="flex min-w-0 flex-1 flex-col">
                                <bdi class="break-all" data-testid="tool-grants-tool">{row.tool}</bdi>
                                {#if row.cap !== null}
                                    <span class="text-sm text-textcolor2" data-testid="tool-grants-class">
                                        {#if classText(row.cap) !== null}{classText(row.cap)}{:else}<bdi class="break-all">{row.cap}</bdi>{/if}
                                    </span>
                                {/if}
                                {#if row.status === "stale"}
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
                                <span class="sr-only">{text.revokeLabel(row.tool, group.name ?? text.deletedWorkspace)}</span>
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
