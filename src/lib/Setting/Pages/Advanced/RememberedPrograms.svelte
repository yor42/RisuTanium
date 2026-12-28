<script lang="ts">
    import { onMount } from "svelte";
    import { language } from "src/lang";
    import { isNodeProgramsPage } from "src/ts/process/mcp/nodePrograms";
    import { revokeStdioApproval } from "src/ts/process/mcp/stdioApproval";
    import { listRememberedPrograms, type RememberedGroup, type RememberedListing, type RememberedRow } from "src/ts/process/mcp/stdioApprovalList";
    import Button from "src/lib/UI/GUI/Button.svelte";

    const text = $derived(language.utility.rememberedPrograms);
    // On a Node server page the list is the server's, shared by every device that uses it.
    const help = $derived(isNodeProgramsPage() ? text.helpHost : text.help);

    let listing = $state<RememberedListing | null>(null);
    let loading = $state(true);
    let listFailed = $state(false);
    let revokeFailed = $state(false);

    // Listed on mount and after a revoke only: the listing reads the database and, for some workspace rows, the vault, so
    // a tracked call would re-run on every database change.
    async function refresh() {
        try {
            listing = await listRememberedPrograms();
            listFailed = false;
        }
        catch {
            console.error("Remembered programs: the list could not be read.");
            listing = null;
            listFailed = true;
        }
        finally {
            loading = false;
        }
    }

    async function revoke(row: RememberedRow) {
        const result = await revokeStdioApproval(row.ownerKey, row.hash, { url: row.auditUrl });
        revokeFailed = result.ok === false && result.reason === "failed";
        await refresh();
    }

    function kindLabel(group: RememberedGroup): string {
        switch (group.kind) {
            case "workspace": return text.kindWorkspace;
            case "schedule": return text.kindSchedule;
            case "module": return text.kindModule;
        }
    }

    function ownerLabel(group: RememberedGroup): string {
        if (group.ownerName !== null) {
            return group.ownerName;
        }
        switch (group.kind) {
            case "workspace": return text.unknownWorkspace;
            case "schedule": return text.unknownSchedule;
            case "module": return text.unknownModule;
        }
    }

    function ownerId(group: RememberedGroup): string {
        switch (group.kind) {
            case "workspace": return group.ownerKey.slice("ws:".length);
            case "schedule": return group.ownerKey.slice("run:".length);
            case "module": return group.ownerKey;
        }
    }

    function dateOf(at: number): string {
        return at > 0 ? new Date(at).toLocaleDateString() : "";
    }

    onMount(refresh);
</script>

<div class="mb-4 flex flex-col gap-2 text-textcolor" data-testid="remembered-programs">
    <h2 class="text-xl font-bold">{text.heading}</h2>
    <span class="text-sm text-textcolor2">{help}</span>
    {#if revokeFailed}
        <span class="text-sm text-draculared" role="alert" data-testid="remembered-programs-revoke-failed">{text.revokeFailed}</span>
    {/if}
    {#if loading}
        <span class="text-textcolor2" data-testid="remembered-programs-loading">{text.loading}</span>
    {:else if listFailed}
        <span class="text-sm text-draculared" role="alert" data-testid="remembered-programs-failed">{text.listFailed}</span>
    {:else if listing?.mode === "unwritable"}
        <span class="text-textcolor2" data-testid="remembered-programs-unreadable">{text.unreadable}</span>
    {:else if listing === null || listing.groups.length === 0}
        <span class="text-textcolor2" data-testid="remembered-programs-empty">{text.empty}</span>
    {:else}
        {#each listing.groups as group (group.ownerKey)}
            <div class="flex flex-col gap-2 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="remembered-programs-owner">
                <div class="min-w-0 break-words font-bold" data-testid="remembered-programs-owner-name">
                    <span class="text-sm font-normal text-textcolor2" data-testid="remembered-programs-kind">{kindLabel(group)}</span>
                    <bdi>{ownerLabel(group)}</bdi>
                    {#if group.ownerName === null}
                        <span class="break-all text-sm font-normal text-textcolor2" data-testid="remembered-programs-owner-id">{ownerId(group)}</span>
                    {/if}
                </div>
                <ul class="flex flex-col gap-2">
                    {#each group.rows as row (row.hash)}
                        <li class="flex flex-wrap items-center gap-2" data-testid="remembered-programs-row">
                            <div class="flex min-w-0 flex-1 flex-col">
                                {#if row.serverName !== null}
                                    <bdi class="break-all" data-testid="remembered-programs-server">{row.serverName}</bdi>
                                {/if}
                                {#each row.lines as line, index (index)}
                                    <div class="text-sm text-textcolor2"><bdi class="break-all" data-testid="remembered-programs-line">{line}</bdi></div>
                                {/each}
                                {#if row.status === "notSetUp"}
                                    <span class="text-sm text-draculared" data-testid="remembered-programs-status">{text.noLongerSetUp}</span>
                                {:else if row.status === "unidentified"}
                                    <span class="text-sm text-draculared" data-testid="remembered-programs-status">{text.unidentified}</span>
                                {:else if row.status === "notLoaded"}
                                    <span class="text-sm text-draculared" data-testid="remembered-programs-status">{text.notLoaded}</span>
                                {/if}
                                {#if dateOf(row.at) !== ""}
                                    <span class="text-sm text-textcolor2" data-testid="remembered-programs-date">{text.rememberedOn(dateOf(row.at))}</span>
                                {/if}
                            </div>
                            <Button className="min-h-11 min-w-11" styled="danger" onclick={() => revoke(row)}>
                                <span aria-hidden="true">{text.revoke}</span>
                                <span class="sr-only">{text.revokeLabel(row.program ?? text.unnamedProgram, ownerLabel(group))}</span>
                            </Button>
                        </li>
                    {/each}
                </ul>
            </div>
        {/each}
    {/if}
</div>
