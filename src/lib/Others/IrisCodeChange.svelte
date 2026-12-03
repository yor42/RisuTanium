<script lang="ts">
    import { language } from "src/lang";
    import { fillLang } from "src/lang/fill";
    import { escapeForApproval } from "src/ts/process/mcp/risuaccess/writeApproval";
    import type { IrisScriptChange, IrisScriptProposal } from "src/ts/iris/irisScriptKind";
    import { markFullOpened, scriptChangeOpened } from "src/ts/iris/irisScriptReview.svelte";

    let {
        proposal,
        change,
    }: {
        proposal: IrisScriptProposal;
        change: IrisScriptChange;
    } = $props();

    let more = $state(false);
    const opened = $derived(scriptChangeOpened(proposal, change.id));
    let full = $state(false);

    const view = $derived(change.view);
    const cut = $derived(view.shown < view.items.length || view.firstClip !== null);
    const items = $derived(more ? view.items : view.items.slice(0, view.shown));
    // What "Show full code" opens: the new code, or the removed row for a delete.
    const fullText = $derived(full ? shown(change.op === "delete" ? change.beforeText : change.afterText) : "");
    // The label is worded here from the frozen position and name, so it follows the language and the name is escaped.
    const label = $derived.by(() => {
        if (change.op === "lua") {
            return language.iris.scriptLua;
        }
        const name = change.name === "" ? language.iris.scriptUnnamed : escapeForApproval(change.name, { singleLine: true });
        const text = change.op === "add" ? language.iris.scriptAdd : change.op === "delete" ? language.iris.scriptDelete : language.iris.scriptEdit;
        return fillLang(text, { position: change.position, name });
    });

    function shown(text: string): string {
        return escapeForApproval(text, { singleLine: false });
    }

    function lineText(text: string, index: number): string {
        const escaped = shown(text);
        return !more && index === 0 && view.firstClip !== null ? `${escaped.slice(0, view.firstClip)}…` : escaped;
    }

    function toggleFull() {
        full = !full;
        if (full) {
            markFullOpened(proposal, change.id);
        }
    }
</script>

<div class="flex flex-col gap-1" data-part="iris-code-change">
    <div class="font-semibold break-words text-textcolor2" data-part="iris-code-label">{label}</div>
    <div class="text-xs text-textcolor2" data-part="iris-code-size">
        {fillLang(language.iris.proposalSize, {
            before: change.beforeSize.chars,
            beforeLines: change.beforeSize.lines,
            after: change.afterSize.chars,
            afterLines: change.afterSize.lines,
        })}
    </div>

    <div class="max-h-[50vh] max-w-full overflow-y-auto overscroll-contain font-mono text-xs" data-part="iris-code-diff">
        {#each items as item, index (index)}
            {#if item.kind === "gap"}
                <div class="px-2 py-0.5 text-textcolor2" data-part="iris-code-gap">{fillLang(language.iris.codeUnchanged, { count: item.count })}</div>
            {:else}
                <div
                    class="flex max-w-full gap-1 px-2 {item.kind === 'del' ? 'border-s-2 border-dashed border-textcolor2 text-textcolor2' : item.kind === 'add' ? 'border-s-4 border-borderc bg-bgcolor text-textcolor' : 'text-textcolor2'}"
                    data-part="iris-code-line"
                >
                    <span class="shrink-0 select-none" aria-hidden="true">{item.kind === "del" ? "-" : item.kind === "add" ? "+" : " "}</span>
                    {#if item.kind !== "keep"}
                        <span class="sr-only">{item.kind === "del" ? language.iris.codeRemoved : language.iris.codeAdded}</span>
                    {/if}
                    <span class="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{lineText(item.text, index)}</span>
                </div>
            {/if}
        {/each}
    </div>
    {#if cut}
        <button
            class="risu-focus-ring min-h-11 self-start rounded-lg px-2 text-xs text-textcolor2 underline"
            data-part="iris-code-more"
            onclick={() => { more = !more; }}
        >
            {more ? language.othersUi.showLess : language.othersUi.showMore}
        </button>
    {/if}

    <button
        class="risu-focus-ring min-h-11 self-start rounded-lg border border-darkborderc px-3 text-xs text-textcolor hover:bg-darkbutton"
        data-part="iris-code-full-toggle"
        data-opened={opened ? "true" : "false"}
        aria-expanded={full}
        onclick={toggleFull}
    >
        {full ? language.iris.codeHideFull : language.iris.codeShowFull}
    </button>
    {#if full}
        <div
            class="max-h-[50vh] max-w-full overflow-y-auto overscroll-contain rounded-e-md border-s-4 border-borderc bg-bgcolor px-2 py-1 font-mono text-xs whitespace-pre-wrap text-textcolor [overflow-wrap:anywhere]"
            data-part="iris-code-full"
        >{fullText === "" ? language.iris.proposalEmpty : fullText}</div>
    {/if}
</div>
