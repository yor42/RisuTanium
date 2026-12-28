<script lang="ts">
    import { onMount } from "svelte";
    import { language } from "src/lang";
    import { alertConfirm } from "src/ts/alert";
    import { DBState } from "src/ts/stores.svelte";
    import { auditClearAllowed, clearAudit, listAudit, type AuditEntry } from "src/ts/process/mcp/toolAudit";
    import Button from "src/lib/UI/GUI/Button.svelte";

    const text = $derived(language.utility.toolAudit);

    const ALL = "";

    let entries = $state<AuditEntry[]>([]);
    let filter = $state(ALL);
    let clearAllowed = $state(true);
    let failed = $state(false);

    function workspaceName(id: string): string {
        return DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === id)?.name ?? `${text.deletedWorkspace} (${id.slice(0, 8)})`;
    }

    const workspaceIds = $derived([...new Set(entries.flatMap((entry) => typeof entry.ws === "string" ? [entry.ws] : []))]);
    const shown = $derived(filter === ALL ? entries : entries.filter((entry) => entry.ws === filter));

    async function refresh() {
        entries = await listAudit();
    }

    async function openPanel() {
        clearAllowed = await auditClearAllowed();
        await refresh();
    }

    async function clear() {
        if (!(await alertConfirm(text.clearConfirm))) {
            return;
        }
        failed = !(await clearAudit());
        // A file another page made unreadable or newer shows as the disabled state, with its reason.
        clearAllowed = await auditClearAllowed();
        await refresh();
    }

    function decisionText(dec: string): string {
        switch (dec) {
            case "once": return text.decision.once;
            case "session": return text.decision.session;
            case "always": return text.decision.always;
            case "run": return text.decision.run;
            case "server": return text.decision.server;
            case "deny": return text.decision.deny;
            case "refused": return text.decision.refused;
            case "stopped": return text.decision.stopped;
            case "covered": return text.decision.covered;
            case "expired": return text.decision.expired;
            case "revoked": return text.decision.revoked;
            case "auto": return text.decision.auto;
            case "auto-create": return text.decision.autoCreate;
            case "restore": return text.decision.restore;
            case "restore-stopped": return text.decision.restoreStopped;
            case "undone": return text.decision.undone;
            case "unanswered": return text.decision.unanswered;
            default: return "";
        }
    }

    function whyText(why: string | null): string {
        switch (why) {
            case "no-server": return text.why.noServer;
            case "unadvertised": return text.why.unadvertised;
            case "no-workspace": return text.why.noWorkspace;
            case "no-folder": return text.why.noFolder;
            case "deny-list": return text.why.denyList;
            case "hook": return text.why.hook;
            case "floor": return text.why.floor;
            case "folder-missing": return text.why.folderMissing;
            case "folder-changed": return text.why.folderChanged;
            case "audit-unwritable": return text.why.auditUnwritable;
            default: return "";
        }
    }

    function sourceText(src: string | null): string {
        switch (src) {
            case "dialog": return text.source.dialog;
            case "grant": return text.source.grant;
            case "run": return text.source.run;
            case "server": return text.source.server;
            case "restore": return text.source.restore;
            case "settings": return text.source.settings;
            case "slot": return text.source.slot;
            case "undo": return text.source.undo;
            default: return "";
        }
    }

    function words(entry: AuditEntry): string {
        // The source word is left out when it only repeats the decision.
        const repeatsDecision = (entry.dec === "expired" && entry.src === "grant")
            || ((entry.dec === "restore" || entry.dec === "restore-stopped") && entry.src === "restore")
            || (entry.dec === "undone" && entry.src === "undo");
        const extra = [repeatsDecision ? "" : sourceText(entry.src), whyText(entry.why)].filter((word) => word !== "");
        return extra.length > 0 ? `${decisionText(entry.dec)} (${extra.join(", ")})` : decisionText(entry.dec);
    }

    onMount(openPanel);
</script>

<div class="mb-4 flex flex-col gap-2 text-textcolor" data-testid="tool-audit">
    <h2 class="text-xl font-bold">{text.heading}</h2>
    <span class="text-sm text-textcolor2">{text.help}</span>
    {#if failed}
        <span class="text-sm text-draculared" role="alert" data-testid="tool-audit-failed">{text.clearFailed}</span>
    {/if}
    {#if workspaceIds.length > 0}
        <label class="flex flex-col gap-1 text-sm text-textcolor2">
            {text.filterLabel}
            <select class="min-h-11 rounded-md border border-darkborderc bg-darkbg p-2 text-textcolor" bind:value={filter} data-testid="tool-audit-filter">
                <option value={ALL}>{text.filterAll}</option>
                {#each workspaceIds as id (id)}
                    <option value={id}>{workspaceName(id)}</option>
                {/each}
            </select>
        </label>
    {/if}
    {#if shown.length === 0}
        <span class="text-textcolor2" data-testid="tool-audit-empty">{text.empty}</span>
    {:else}
        <ul class="flex flex-col gap-1" data-testid="tool-audit-list">
            {#each shown as entry (`${entry.launch}#${entry.seq}`)}
                <li class="flex min-w-0 flex-col rounded-md border border-darkborderc bg-darkbg px-2 py-1 text-sm" data-testid="tool-audit-row">
                    <span class="text-textcolor2" data-testid="tool-audit-time">{new Date(entry.t).toLocaleString()}</span>
                    <span class="min-w-0 break-words">
                        <bdi class="break-all" data-testid="tool-audit-tool">{entry.tool ?? text.unnamedTool}</bdi>
                        <span data-testid="tool-audit-decision">{words(entry)}</span>
                    </span>
                    {#if entry.tgt}
                        <bdi class="break-words [overflow-wrap:anywhere] text-textcolor2" data-testid="tool-audit-target">{entry.tgt}</bdi>
                    {/if}
                </li>
            {/each}
        </ul>
    {/if}
    {#if !clearAllowed}
        <span class="text-sm text-textcolor2" data-testid="tool-audit-blocked">{text.clearBlocked}</span>
    {/if}
    <Button className="min-h-11 min-w-11 self-start" styled="danger" disabled={!clearAllowed} onclick={clear}>
        <span data-testid="tool-audit-clear">{text.clear}</span>
    </Button>
</div>
