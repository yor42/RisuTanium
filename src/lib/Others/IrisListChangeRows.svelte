<script lang="ts">
    import { language } from "src/lang";
    import { fillLang } from "src/lang/fill";
    import { escapeForApproval } from "src/ts/process/mcp/risuaccess/writeApproval";
    import type { IrisListOp, IrisListPosition, IrisListProposal } from "src/ts/iris/irisListKind";

    // Same threshold as the field card: a value whose escaped text is longer opens collapsed and keeps its size line.
    const COLLAPSE_OVER = 400;

    let { proposal }: { proposal: IrisListProposal } = $props();

    let expanded = $state<Record<string, boolean>>({});

    function shown(value: string, singleLine: boolean): string {
        return escapeForApproval(value, { singleLine });
    }

    function body(text: string, id: string): string {
        return text.length > COLLAPSE_OVER && !expanded[id] ? `${text.slice(0, COLLAPSE_OVER)}…` : text;
    }

    function opWord(op: IrisListOp, folder: boolean): string {
        switch (op) {
            case "add": return folder ? language.iris.listOpAddFolder : language.iris.listOpAdd;
            case "change": return folder ? language.iris.listOpRenameFolder : language.iris.listOpChange;
            case "delete": return folder ? language.iris.listOpDeleteFolder : language.iris.listOpDelete;
            case "move": return folder ? language.iris.listOpMoveFolder : language.iris.listOpMove;
        }
    }

    // Regex and greeting rows keep the one-line "Position n of total" form.
    function position(place: IrisListPosition): string {
        return fillLang(language.iris.listPosition, { n: place.n, total: place.total });
    }

    function places(from: IrisListPosition | null, to: IrisListPosition | null): string {
        return [from, to].filter((place): place is IrisListPosition => place !== null).map(position).join(" → ");
    }

    // The container a lorebook position sits in: the top level, an unnamed folder, or the escaped folder name.
    function container(place: IrisListPosition): string {
        if (place.top || place.folder === null) return language.iris.listTopLevel;
        return place.folder === "" ? language.sidebarUi.unnamedFolder : shown(place.folder, true);
    }

    function siblingName(before: { name: string, folder: boolean }): string {
        if (before.name !== "") return shown(before.name, true);
        return before.folder ? language.sidebarUi.unnamedFolder : language.sidebarUi.unnamedLore;
    }

    function lorePlace(place: IrisListPosition, target: boolean): string {
        const folder = container(place);
        if (!target) return fillLang(language.iris.listPlaceAt, { folder, nth: language.iris.listOrdinal(place.n) });
        return place.before === null
            ? fillLang(language.iris.listPlaceLast, { folder })
            : fillLang(language.iris.listPlaceBefore, { folder, name: siblingName(place.before) });
    }

    // From, then To, on separate lines; an add or a created folder has only the To line.
    function loreLines(from: IrisListPosition | null, to: IrisListPosition | null): string[] {
        const lines: string[] = [];
        if (from !== null) lines.push(fillLang(language.iris.listFrom, { place: lorePlace(from, false) }));
        if (to !== null) lines.push(fillLang(language.iris.listTo, { place: lorePlace(to, true) }));
        return lines;
    }
</script>

{#each proposal.changes as change, index (index)}
    {@const row = change.row}
    <div class="flex flex-col gap-1" data-part="iris-proposal-row" data-op={row.op}>
        <div class="font-semibold break-words text-textcolor2" data-part="iris-proposal-text">
            {fillLang(language.iris.listRow, { op: opWord(row.op, row.folder === true), name: shown(row.header, true) })}
        </div>
        {#if row.op === "delete"}
            <div class="break-words rounded-md border-s-4 border-s-draculared bg-bgcolor px-2 py-1 text-xs text-textcolor" data-part="iris-proposal-text">
                {row.folder === true ? language.iris.listDeleteFolderNote : language.iris.listDeleteNote}
            </div>
        {/if}
        {#if proposal.list === "globalLore"}
            {#each loreLines(row.from, row.to) as line, lineIndex (lineIndex)}
                <div class="text-xs text-textcolor2" data-part="iris-proposal-text">{line}</div>
            {/each}
        {:else if row.from !== null || row.to !== null}
            <div class="text-xs text-textcolor2" data-part="iris-proposal-text">{places(row.from, row.to)}</div>
        {/if}
        {#each row.settings as setting, settingIndex (settingIndex)}
            {@const beforeText = setting.before === null ? null : shown(setting.before, false)}
            {@const afterText = setting.after === null ? null : shown(setting.after, false)}
            {@const sides = [
                { id: `${index}-${settingIndex}-before`, title: language.iris.proposalBefore, text: beforeText, full: false },
                { id: `${index}-${settingIndex}-after`, title: language.iris.proposalAfter, text: afterText, full: setting.afterFull },
            ]}
            <div class="text-xs font-semibold text-textcolor2" data-part="iris-proposal-text">{shown(setting.title, true)}</div>
            {#if sides.some((side) => side.full || (side.text !== null && side.text.length > COLLAPSE_OVER))}
                <div class="text-xs text-textcolor2" data-part="iris-proposal-text">
                    {fillLang(language.iris.proposalSize, {
                        before: setting.beforeSize.chars,
                        beforeLines: setting.beforeSize.lines,
                        after: setting.afterSize.chars,
                        afterLines: setting.afterSize.lines,
                    })}
                </div>
            {/if}
            {#each sides as side, sideIndex (side.id)}
                {#if side.text !== null}
                    {@const collapsible = !side.full && side.text.length > COLLAPSE_OVER}
                    <div class="text-xs font-semibold text-textcolor2" data-part="iris-proposal-text">{side.title}</div>
                    <div class="max-w-full whitespace-pre-wrap break-words {sideIndex === 0 ? 'border-s-2 border-dashed border-textcolor2 py-1 ps-2 text-textcolor2' : 'rounded-e-md border-s-4 border-borderc bg-bgcolor px-2 py-1 text-textcolor'} text-sm" data-part="iris-proposal-text">{side.text === "" ? language.iris.proposalEmpty : collapsible ? body(side.text, side.id) : side.text}</div>
                    {#if collapsible}
                        <button
                            class="risu-focus-ring min-h-11 self-start rounded-lg px-2 text-xs text-textcolor2 underline"
                            data-part="iris-proposal-toggle"
                            onclick={() => { expanded[side.id] = !expanded[side.id]; }}
                        >
                            {expanded[side.id] ? language.othersUi.showLess : language.othersUi.showMore}
                        </button>
                    {/if}
                {/if}
            {/each}
        {/each}
    </div>
{/each}
