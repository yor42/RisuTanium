<script lang="ts">
    import { language } from "src/lang";
    import { DBState } from "src/ts/stores.svelte";
    import { alertConfirm } from "src/ts/alert";
    import {
        MAX_CUSTOM_COMMANDS, MAX_DESCRIPTION_LENGTH, MAX_EXPANSION_LENGTH, MAX_NAME_LENGTH,
        addCustom, editCustom, readCustoms, removeCustom, renameUnreadable, validate,
        type CustomBadge, type CustomView, type FieldIssue, type WriteResult,
    } from "src/ts/process/customCommands";

    type Mode = "closed" | "add" | "edit" | "rename";
    type Field = "name" | "expansion" | "description";

    const NAME_ISSUES: readonly FieldIssue[] = ["nameFormat", "nameBuiltin", "nameTaken"];
    const EXPANSION_ISSUES: readonly FieldIssue[] = ["expansionEmpty", "expansionLong", "expansionSlotInName", "expansionEmptySegment"];
    const DESCRIPTION_ISSUES: readonly FieldIssue[] = ["descriptionLong"];

    let mode: Mode = $state("closed");
    // The live element being edited, compared by identity when the writer runs; never a copy.
    let editEntry: unknown = $state.raw(null);
    let name = $state("");
    let expansion = $state("");
    let description = $state("");
    let touched = $state({ name: false, expansion: false, description: false });
    let notice = $state("");
    let formEl: HTMLElement | undefined = $state();

    const stored = $derived(DBState.db.slashCommands as unknown);
    // A defined value that is not an array is kept as stored: the page reads it and never writes it.
    const containerReadOnly = $derived(stored !== undefined && !Array.isArray(stored));
    const views = $derived(readCustoms(stored));
    const atLimit = $derived(Array.isArray(stored) && stored.length >= MAX_CUSTOM_COMMANDS);

    function isObject(value: unknown): value is Record<string, unknown> {
        return typeof value === "object" && value !== null && !Array.isArray(value);
    }

    function storedNameOf(view: CustomView): string | null {
        if (view.name !== null) {
            return view.name;
        }
        return isObject(view.raw) && typeof view.raw.name === "string" ? view.raw.name : null;
    }

    // Alphabetical by name, case-insensitive; entries without a string name follow in stored order.
    const rows = $derived.by(() => {
        const named: { view: CustomView, key: string }[] = [];
        const unnamed: CustomView[] = [];
        for (const view of views) {
            const own = storedNameOf(view);
            if (own === null) {
                unnamed.push(view);
            } else {
                named.push({ view, key: own.toLowerCase() });
            }
        }
        named.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.view.index - b.view.index));
        return [...named.map((item) => item.view), ...unnamed];
    });

    const issues = $derived.by((): FieldIssue[] => {
        if (mode === "closed") {
            return [];
        }
        if (mode === "rename") {
            return validate({ name, expansion: "x", description: "" }, stored, editEntry)
                .filter((issue) => NAME_ISSUES.includes(issue));
        }
        return validate({ name, expansion, description }, stored, mode === "edit" ? editEntry : null);
    });
    const invalid = $derived(issues.length > 0);

    function issueText(issue: FieldIssue): string {
        switch (issue) {
            case "nameFormat": return language.slashCustomErrNameFormat;
            case "nameBuiltin": return language.slashCustomErrNameBuiltin(name);
            case "nameTaken": return language.slashCustomErrNameTaken(name);
            case "expansionEmpty": return language.slashCustomErrExpansionEmpty;
            case "expansionLong": return language.slashCustomErrExpansionLong;
            case "expansionSlotInName": return language.slashCustomErrSlotInName;
            case "expansionEmptySegment": return language.slashCustomErrEmptySegment;
            case "descriptionLong": return language.slashCustomErrDescriptionLong;
        }
    }

    // The first issue of a field is shown once the field has been left.
    function messageOf(field: Field): string {
        if (!touched[field]) {
            return "";
        }
        const own = field === "name" ? NAME_ISSUES : field === "expansion" ? EXPANSION_ISSUES : DESCRIPTION_ISSUES;
        const found = issues.find((issue) => own.includes(issue));
        return found === undefined ? "" : issueText(found);
    }

    function badgeText(badge: CustomBadge): string {
        switch (badge) {
            case "unreadable": return language.slashCustomBadgeUnreadable;
            case "invalid": return language.slashCustomBadgeInvalid;
            case "shadowed": return language.slashCustomBadgeShadowed;
            case "duplicate": return language.slashCustomBadgeDuplicate;
            case "utility": return language.slashCustomBadgeUtility;
            default: return "";
        }
    }

    function closeForm() {
        mode = "closed";
        editEntry = null;
        name = "";
        expansion = "";
        description = "";
        touched = { name: false, expansion: false, description: false };
    }

    function reveal() {
        formEl?.scrollIntoView?.({ block: "nearest" });
    }

    function openAdd() {
        notice = "";
        closeForm();
        mode = "add";
        reveal();
    }

    function openEdit(view: CustomView) {
        notice = "";
        closeForm();
        editEntry = view.raw;
        name = view.name ?? "";
        expansion = view.expansion ?? "";
        description = view.description ?? "";
        mode = "edit";
        reveal();
    }

    function openRename(view: CustomView) {
        notice = "";
        closeForm();
        editEntry = view.raw;
        name = storedNameOf(view) ?? "";
        mode = "rename";
        reveal();
    }

    // Every write runs the writer against the live list in one synchronous step and assigns what it returns.
    function apply(result: WriteResult): boolean {
        if (!("reason" in result)) {
            DBState.db.slashCommands = result.list as typeof DBState.db.slashCommands;
            notice = "";
            return true;
        }
        switch (result.reason) {
            case "container":
                notice = language.slashCustomListUnreadable;
                break;
            case "limit":
                notice = language.slashCustomLimitReached;
                break;
            case "invalid":
                touched = { name: true, expansion: true, description: true };
                break;
            default:
                notice = language.slashCustomChanged;
        }
        return false;
    }

    function save() {
        if (invalid || mode === "closed") {
            touched = { name: true, expansion: true, description: true };
            return;
        }
        const fields = { name, expansion, description };
        const live = DBState.db.slashCommands as unknown;
        const result = mode === "add"
            ? addCustom(live, fields)
            : mode === "edit"
                ? editCustom(live, editEntry, fields)
                : renameUnreadable(live, editEntry, name);
        // A refusal that is about the fields keeps the form open for the fix; any other leaves nothing to edit.
        const keepOpen = "reason" in result && (result.reason === "invalid" || result.reason === "limit");
        apply(result);
        if (!keepOpen) {
            closeForm();
        }
    }

    async function remove(view: CustomView) {
        const own = storedNameOf(view);
        const ok = await alertConfirm(own === null ? language.slashCustomDeleteConfirmUnnamed(view.index + 1) : language.slashCustomDeleteConfirm(own));
        if (!ok) {
            return;
        }
        const wasEditing = editEntry === view.raw;
        if (apply(removeCustom(DBState.db.slashCommands as unknown, view.raw)) && wasEditing) {
            closeForm();
        }
    }

    function rowLabel(view: CustomView): string {
        const own = storedNameOf(view);
        return own === null ? `#${view.index + 1}` : `/${own}`;
    }
</script>

<div class="flex flex-col gap-4 w-full min-w-0" data-testid="slash-custom-page">
    <h2 class="text-2xl font-bold mt-2">{language.settingsShellViewSlashCommands}</h2>
    <p class="text-textcolor2 text-sm">{language.slashCustomIntro}</p>
    <p class="text-textcolor2 text-sm">{language.slashCustomSlotsHint}</p>

    {#if containerReadOnly}
        <p class="text-draculared text-sm" role="status" data-testid="slash-custom-readonly">{language.slashCustomListUnreadable}</p>
    {:else}
        <div class="flex flex-col gap-1">
            <button
                type="button"
                class="min-h-11 px-3 rounded-md border border-darkborderc bg-darkbutton text-textcolor hover:text-selected disabled:opacity-50"
                data-testid="slash-custom-add"
                disabled={atLimit || mode === "add"}
                onclick={openAdd}
            >{language.slashCustomAdd}</button>
            {#if atLimit}
                <p class="text-textcolor2 text-sm" data-testid="slash-custom-limit">{language.slashCustomLimitReached}</p>
            {/if}
        </div>
    {/if}

    {#if notice !== ""}
        <p class="text-draculared text-sm" role="status" data-testid="slash-custom-notice">{notice}</p>
    {/if}

    {#if mode !== "closed"}
        <form
            class="flex flex-col gap-3 border border-darkborderc rounded-md p-3 min-w-0"
            data-testid="slash-custom-form"
            bind:this={formEl}
            onsubmit={(e) => { e.preventDefault(); save(); }}
        >
            <div class="flex flex-col gap-1">
                <label class="text-textcolor text-sm" for="slash-custom-name">{language.slashCustomName}</label>
                <input
                    id="slash-custom-name"
                    class="w-full min-h-11 px-2 rounded-md bg-darkbg border border-darkborderc text-textcolor"
                    data-testid="slash-custom-name"
                    autocomplete="off"
                    autocapitalize="off"
                    spellcheck="false"
                    bind:value={name}
                    onblur={() => { touched.name = true; }}
                />
                <div class="flex justify-between gap-2 text-xs">
                    <span class="text-draculared" data-testid="slash-custom-error-name">{messageOf("name")}</span>
                    <span class="text-textcolor2 shrink-0" data-testid="slash-custom-counter-name">{name.length}/{MAX_NAME_LENGTH}</span>
                </div>
            </div>
            {#if mode !== "rename"}
                <div class="flex flex-col gap-1">
                    <label class="text-textcolor text-sm" for="slash-custom-expansion">{language.slashCustomExpansion}</label>
                    <textarea
                        id="slash-custom-expansion"
                        class="w-full min-h-24 px-2 py-2 rounded-md bg-darkbg border border-darkborderc text-textcolor"
                        data-testid="slash-custom-expansion"
                        rows="4"
                        spellcheck="false"
                        bind:value={expansion}
                        onblur={() => { touched.expansion = true; }}
                    ></textarea>
                    <div class="flex justify-between gap-2 text-xs">
                        <span class="text-draculared" data-testid="slash-custom-error-expansion">{messageOf("expansion")}</span>
                        <span class="text-textcolor2 shrink-0" data-testid="slash-custom-counter-expansion">{expansion.length}/{MAX_EXPANSION_LENGTH}</span>
                    </div>
                </div>
                <div class="flex flex-col gap-1">
                    <label class="text-textcolor text-sm" for="slash-custom-description">{language.slashCustomDescription}</label>
                    <input
                        id="slash-custom-description"
                        class="w-full min-h-11 px-2 rounded-md bg-darkbg border border-darkborderc text-textcolor"
                        data-testid="slash-custom-description"
                        bind:value={description}
                        onblur={() => { touched.description = true; }}
                    />
                    <div class="flex justify-between gap-2 text-xs">
                        <span class="text-draculared" data-testid="slash-custom-error-description">{messageOf("description")}</span>
                        <span class="text-textcolor2 shrink-0" data-testid="slash-custom-counter-description">{description.length}/{MAX_DESCRIPTION_LENGTH}</span>
                    </div>
                </div>
            {/if}
            <div class="flex flex-wrap gap-2">
                <button
                    type="submit"
                    class="min-h-11 px-3 rounded-md border border-darkborderc bg-darkbutton text-textcolor hover:text-selected disabled:opacity-50"
                    data-testid="slash-custom-save"
                    disabled={invalid}
                >{language.slashCustomSave}</button>
                <button
                    type="button"
                    class="min-h-11 px-3 rounded-md border border-darkborderc text-textcolor2 hover:text-textcolor"
                    data-testid="slash-custom-cancel"
                    onclick={closeForm}
                >{language.cancel}</button>
            </div>
        </form>
    {/if}

    <ul class="flex flex-col min-w-0">
        {#each rows as view (view.index)}
            {@const label = rowLabel(view)}
            <li class="flex flex-col gap-1 py-2 border-b border-darkborderc min-w-0" data-testid="slash-custom-row" data-name={storedNameOf(view) ?? ""}>
                <div class="flex flex-wrap items-center gap-2 min-w-0">
                    <span id={"slash-custom-label-" + view.index} class="text-textcolor font-semibold break-all" data-testid="slash-custom-label">{label}</span>
                    {#if view.badge !== null}
                        <span class="text-xs rounded-md border border-draculared text-draculared px-1" data-testid="slash-custom-badge" data-badge={view.badge}>{badgeText(view.badge)}</span>
                    {/if}
                    {#if view.kind !== null}
                        <span class="text-xs text-textcolor2" data-testid="slash-custom-kind">{view.kind === "command" ? language.slashCustomKindCommand : language.slashCustomKindText}</span>
                    {/if}
                </div>
                {#if view.description !== null && view.description !== ""}
                    <p class="text-sm text-textcolor2 break-words" data-testid="slash-custom-description-text">{view.description}</p>
                {/if}
                {#if !containerReadOnly}
                    <div class="flex flex-wrap gap-2">
                        {#if view.readable}
                            <button type="button" class="min-h-11 px-3 rounded-md border border-darkborderc text-textcolor hover:text-selected" data-testid="slash-custom-edit" aria-describedby={"slash-custom-label-" + view.index} onclick={() => openEdit(view)}>{language.slashCustomEdit}</button>
                        {:else if isObject(view.raw)}
                            <button type="button" class="min-h-11 px-3 rounded-md border border-darkborderc text-textcolor hover:text-selected" data-testid="slash-custom-rename" aria-describedby={"slash-custom-label-" + view.index} onclick={() => openRename(view)}>{language.slashCustomRename}</button>
                        {/if}
                        <button type="button" class="min-h-11 px-3 rounded-md border border-darkborderc text-draculared hover:text-textcolor" data-testid="slash-custom-delete" aria-describedby={"slash-custom-label-" + view.index} onclick={() => remove(view)}>{language.slashCustomDelete}</button>
                    </div>
                {/if}
            </li>
        {/each}
    </ul>
</div>
