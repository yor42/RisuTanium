<script module lang="ts">
    // Per-row JSON is cut so one huge row cannot stall the page.
    export const ROW_JSON_LIMIT = 2000

    /** A text cut to the limit without ending on half of a surrogate pair. */
    export function clipText(text: string, limit: number): string {
        if (text.length <= limit) return text
        let end = limit
        const last = text.charCodeAt(end - 1)
        if (last >= 0xd800 && last <= 0xdbff) end -= 1
        return text.slice(0, end)
    }

    /** The JSON text of a value, cut to the limit without ending on half of a surrogate pair; empty when it has no JSON form. */
    export function clippedJson(value: unknown): { shown: string, cut: boolean } {
        let text: string | undefined
        try {
            text = JSON.stringify(value)
        } catch {
            text = undefined
        }
        if (text === undefined) return { shown: '', cut: false }
        if (text.length <= ROW_JSON_LIMIT) return { shown: text, cut: false }
        let end = ROW_JSON_LIMIT
        const last = text.charCodeAt(end - 1)
        if (last >= 0xd800 && last <= 0xdbff) end -= 1
        return { shown: text.slice(0, end), cut: true }
    }
</script>

<script lang="ts">
    import { language } from '../../lang'
    import { isEditorReadable, isSeamHoldable } from '../../ts/studio/scriptMode'

    // The rows of a trigger list as text only: an editor-readable row by its name, any other row as an inert marked row
    // with its clipped JSON. Nothing here is a menu or an editor, and no value becomes markup. `start` skips the rows
    // before it (the V2 header row is never listed).
    interface Props {
        rows: readonly unknown[]
        start?: number
    }

    let { rows, start = 0 }: Props = $props()

    function nameOf(row: unknown): string {
        const comment = isSeamHoldable(row) ? row.comment : undefined
        return typeof comment === 'string' && comment !== '' ? comment : language.sidebarUi.unnamedTrigger
    }
</script>

<ul class="flex flex-col gap-1">
    {#each rows as row, index}
        {#if index >= start}
            {#if isEditorReadable(row)}
                <li class="break-words rounded-md border border-darkborderc p-2">{nameOf(row)}</li>
            {:else}
                {@const json = clippedJson(row)}
                <li data-part="studio-scripts-unreadable-row" class="flex flex-col gap-1 rounded-md border border-darkborderc p-2">
                    <p class="text-sm text-textcolor2">{language.studioScriptsUnreadableRow}</p>
                    <pre class="whitespace-pre-wrap break-words font-sans text-sm">{json.shown}</pre>
                    {#if json.cut}
                        <p class="text-sm text-textcolor2">{language.studioTruncated(ROW_JSON_LIMIT)}</p>
                    {/if}
                </li>
            {/if}
        {/if}
    {/each}
</ul>
