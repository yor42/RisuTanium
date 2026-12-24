<script lang="ts">
    import { language } from "src/lang";
    import { classifyBackground, type MarkupClass } from "src/ts/iris/irisMarkup";

    // The proposed background text is only classified here; the list shows language strings, never the text, so nothing
    // in the text can reach the page through this component. It changes no review state.
    let {
        text,
        kind,
    }: {
        text: string;
        kind: "character" | "module";
    } = $props();

    const classes = $derived(classifyBackground(text));

    function label(item: MarkupClass): string {
        switch (item) {
            case "script": return language.iris.markupScript;
            case "embed": return language.iris.markupEmbed;
            case "form": return language.iris.markupForm;
            case "style": return language.iris.markupStyle;
            case "address": return language.iris.markupAddress;
            case "encodedStyle": return language.iris.markupEncodedStyle;
            case "cbs": return language.iris.markupCbs;
        }
    }
</script>

<div class="flex flex-col gap-1 rounded-md border-s-4 border-s-borderc bg-bgcolor px-2 py-1.5 text-sm text-textcolor" data-part="iris-background-markup">
    {#if classes.length > 0}
        <div class="font-semibold">{language.iris.markupFound}</div>
        <ul class="flex list-disc flex-col gap-0.5 ps-5">
            {#each classes as item (item)}
                <li class="break-words" data-part="iris-background-markup-item" data-class={item}>{label(item)}</li>
            {/each}
        </ul>
    {:else}
        <div class="break-words" data-part="iris-background-markup-none">{language.iris.markupNone}</div>
    {/if}
    <div class="text-xs text-textcolor2" data-part="iris-background-markup-note">{language.iris.markupShownNote}</div>
    {#if kind === "module"}
        <div class="text-xs text-textcolor2" data-part="iris-background-markup-joined">{language.iris.markupModuleJoined}</div>
    {/if}
</div>
