<script lang="ts">
    import { untrack } from "svelte";
    import { language } from "src/lang";
    import { isTauri } from "src/ts/platform";
    import { detach } from "src/ts/process/abortRace";
    import {
        isNodeProgramsPage, nodeAddOwnProgram, nodeCheckOwnProgram, nodeListOwnPrograms, nodeRemoveOwnProgram, type NodeOwnList,
    } from "src/ts/process/mcp/nodePrograms";
    import {
        addOwnProgram, checkNewOwnProgram, listOwnPrograms, removeOwnProgram, type AddOwnProgramResult,
    } from "src/ts/process/mcp/ownPrograms";
    import { createNodeProgramStateView } from "src/lib/Utility/nodeProgramState.svelte";
    import { isDesktopTransport } from "src/ts/storage/tauriByteTransport";
    import Button from "src/lib/UI/GUI/Button.svelte";
    import TextInput from "src/lib/UI/GUI/TextInput.svelte";

    const desktop = isTauri && isDesktopTransport();
    // On a Node server page the list is the server's, shared by every device that uses it.
    const host = isNodeProgramsPage();
    const nodeView = createNodeProgramStateView();
    const shown = $derived(desktop || nodeView.current === "on");
    const text = $derived(language.utility.ownPrograms);

    let listing = $state<NodeOwnList | { state: "loading" } | { state: "failed" }>({ state: "loading" });
    let entry = $state("");
    let message = $state("");
    let busy = $state(false);

    async function refresh() {
        try {
            listing = host ? await nodeListOwnPrograms() : await listOwnPrograms();
        }
        catch {
            console.error("Own programs: the list could not be read.");
            listing = { state: "failed" };
        }
    }

    function refusalText(reason: Extract<AddOwnProgramResult, { ok: false }>["reason"]): string {
        const texts = {
            "empty": text.refusedEmpty,
            "too-long": text.refusedTooLong,
            "character": text.refusedCharacter,
            "arguments": text.refusedArguments,
            "script": text.refusedScript,
            "path": text.refusedPath,
            "builtin": text.refusedBuiltin,
            "duplicate": text.refusedDuplicate,
            "full": text.refusedFull,
            "unreadable": text.unreadable,
            "not-saved": text.notSaved,
        };
        return texts[reason];
    }

    async function add() {
        if (busy) {
            return;
        }
        busy = true;
        message = "";
        try {
            const checked = host ? await nodeCheckOwnProgram(entry) : await checkNewOwnProgram(entry);
            if (checked.ok === false) {
                message = refusalText(checked.reason);
                return;
            }
            const { program } = checked;
            // Loaded when asked: the alert module pulls in the app's stores.
            const { alertConfirm } = await import("src/ts/alert");
            const labels = { yes: text.add, no: language.cancel };
            if (!await alertConfirm(host ? text.warningHost(program) : text.warning(program), { labels })) {
                return;
            }
            const added = host ? await nodeAddOwnProgram(program) : await addOwnProgram(program);
            if (added.ok === false) {
                message = refusalText(added.reason);
                return;
            }
            entry = "";
            await refresh();
        }
        finally {
            busy = false;
        }
    }

    async function remove(program: string) {
        message = "";
        const removed = host ? await nodeRemoveOwnProgram(program) : await removeOwnProgram(program);
        if (removed.ok === false) {
            message = refusalText(removed.reason);
        }
        await refresh();
    }

    // The server's answer about the setting arrives after mount.
    $effect(() => {
        if (shown) {
            untrack(() => detach("Own programs: the list could not be shown", refresh));
        }
    });
</script>

{#if shown}
    <div class="mb-4 flex flex-col gap-2 text-textcolor" data-testid="own-programs">
        <h2 class="text-xl font-bold">{text.heading}</h2>
        <span class="text-sm text-textcolor2">{host ? text.helpHost : text.help}</span>
        {#if message !== ""}
            <span class="text-sm text-draculared" role="alert" data-testid="own-programs-message">{message}</span>
        {/if}
        {#if listing.state === "loading"}
            <span class="text-textcolor2" data-testid="own-programs-loading">{text.loading}</span>
        {:else if listing.state === "failed"}
            <span class="text-sm text-draculared" role="alert" data-testid="own-programs-failed">{text.listFailed}</span>
        {:else if listing.state === "unavailable"}
            <span class="text-textcolor2" data-testid="own-programs-unavailable">{text.unavailable}</span>
        {:else if listing.state === "unreadable"}
            <span class="text-textcolor2" data-testid="own-programs-unreadable">{text.unreadable}</span>
        {:else}
            {#if listing.programs.length === 0}
                <span class="text-textcolor2" data-testid="own-programs-empty">{text.empty}</span>
            {:else}
                <ul class="flex flex-col gap-2">
                    {#each listing.programs as program (program)}
                        <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="own-programs-row">
                            <bdi class="min-w-0 flex-1 break-all" data-testid="own-programs-name">{program}</bdi>
                            <Button className="min-h-11 min-w-11" styled="danger" onclick={() => detach("Own programs: a program could not be removed", () => remove(program))}>
                                <span aria-hidden="true">{text.remove}</span>
                                <span class="sr-only">{text.removeLabel(program)}</span>
                            </Button>
                        </li>
                    {/each}
                </ul>
            {/if}
            <form class="flex flex-wrap items-center gap-2" data-testid="own-programs-form" onsubmit={(event) => { event.preventDefault(); detach("Own programs: a program could not be added", add); }}>
                <div class="min-w-0 flex-1">
                    <TextInput bind:value={entry} label={text.inputLabel} placeholder={text.inputLabel} fullwidth className="min-h-11" />
                </div>
                <Button className="min-h-11 min-w-11" disabled={busy}>{text.add}</Button>
            </form>
        {/if}
    </div>
{/if}
