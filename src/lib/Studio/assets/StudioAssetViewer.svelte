<script lang="ts" module>
    /** One file the viewer can show: the list's row as far as the viewer needs it. */
    export interface ViewerRow {
        key: string
        name: string
        path: string
        ext: string
        shown: AssetShown
    }
</script>

<script lang="ts">
    import { ChevronLeftIcon, ChevronRightIcon, FileIcon, FileMusicIcon, XIcon } from '@lucide/svelte'
    import { untrack } from 'svelte'
    import { language } from '../../../lang'
    import { assetTagOf, type AssetShown } from '../../../ts/studio/assets/assetPresentation'
    import { registerStudioBackLayer } from '../../../ts/studio/studioBack.svelte'
    import StudioAssetMedia from './StudioAssetMedia.svelte'

    // The full-screen view of one file of the list, with next and previous over the rows the list shows (its filter and
    // open folders apply). It is mounted only while open and writes nothing: it asks the list for a file's URL, and
    // reports the file the person moved to, the tag to copy and that it closed.
    interface Props {
        rows: readonly ViewerRow[]
        currentKey: string
        isOpen: () => boolean
        // The URL of the file, '' when it cannot be shown; image files are asked as `whole`, audio and video as `media`.
        loadUrl: (row: ViewerRow) => Promise<string>
        // Whether the tag copied; the viewer shows the answer.
        oncopy: (row: ViewerRow) => Promise<boolean>
        onnavigate: (key: string) => void
        onclose: () => void
    }

    let { rows, currentKey, isOpen, loadUrl, oncopy, onnavigate, onclose }: Props = $props()

    registerStudioBackLayer({ isOpen: () => isOpen(), close: () => onclose() })

    const titleId = $props.id()
    const index = $derived(rows.findIndex((row) => row.key === currentKey))
    const row = $derived(index === -1 ? undefined : rows[index])
    const tag = $derived(row ? assetTagOf(row.name, row.shown) : null)

    let dialog = $state<HTMLDivElement | undefined>()
    let closeButton = $state<HTMLButtonElement | undefined>()
    // The URL of the file shown; a late answer for a file the person already left is dropped.
    let url = $state<string | undefined>(undefined)
    let imageFailed = $state(false)
    let copyAnswer = $state<boolean | null>(null)

    $effect(() => {
        // Only the file's identity restarts the load: the list's rows are rebuilt on any change (a size arriving, a filter edit).
        const key = row?.key
        const path = row?.path
        const wanted = untrack(() => row)
        void key
        void path
        url = undefined
        imageFailed = false
        copyAnswer = null
        if (!wanted || wanted.shown === 'tile') return
        let current = true
        void loadUrl(wanted).catch(() => '').then((made) => {
            if (current) url = made
        })
        return () => { current = false }
    })

    $effect(() => {
        closeButton?.focus()
    })

    function move(step: number): void {
        const next = rows[index + step]
        if (next) onnavigate(next.key)
    }

    async function copy(): Promise<void> {
        const target = row
        if (!target || tag === null) return
        const answer = await oncopy(target)
        if (row === target) copyAnswer = answer
    }

    function onKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onclose()
            return
        }
        // Arrow keys on the media player's own controls belong to the player (seeking, volume).
        const onMedia = event.target instanceof HTMLMediaElement
        if (!onMedia && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
            event.preventDefault()
            move(event.key === 'ArrowLeft' ? -1 : 1)
            return
        }
        if (event.key !== 'Tab' || !dialog) return
        // The viewer is modal: Tab cycles inside it.
        const focusable = [...dialog.querySelectorAll<HTMLElement>('button, audio[controls], video[controls]')].filter((element) => !element.hasAttribute('disabled'))
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
        }
    }

    const barButton = 'flex h-11 min-w-11 items-center justify-center gap-2 rounded-md px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-40'
</script>

<div data-part="studio-asset-viewer-backdrop" class="fixed inset-0 z-50 bg-bgcolor">
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
        bind:this={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabindex="-1"
        data-part="studio-asset-viewer"
        class="flex h-full w-full flex-col outline-none"
        onkeydown={onKeydown}
    >
        <div class="flex items-center gap-2 border-b border-darkborderc p-2">
            <h2 id={titleId} data-part="studio-asset-viewer-name" class="min-w-0 flex-1 truncate font-bold text-textcolor">{row?.name ?? ''}</h2>
            <span data-part="studio-asset-viewer-position" class="shrink-0 text-sm text-textcolor2">{language.studioAssetViewerPosition(index + 1, rows.length)}</span>
            <button bind:this={closeButton} type="button" data-part="studio-asset-viewer-close" class={barButton} aria-label={language.studioAssetViewerClose} onclick={() => onclose()}><XIcon size={20} /></button>
        </div>
        <div data-part="studio-asset-viewer-stage" class="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-darkbg p-2">
            {#if row === undefined}
                <!-- The row left the list; the list closes the viewer. -->
            {:else if row.shown === 'tile'}
                <div data-part="studio-asset-viewer-tile" class="flex flex-col items-center gap-2 text-textcolor2">
                    <FileIcon size={48} />
                    <span>{row.ext}</span>
                    <p>{language.studioAssetViewerNoPreview}</p>
                </div>
            {:else if url === undefined}
                <p data-part="studio-asset-viewer-loading" class="text-textcolor2">{language.loading}</p>
            {:else if url === '' || (row.shown === 'thumb' && imageFailed)}
                <p role="status" data-part="studio-asset-viewer-failed" class="text-textcolor2">{language.studioAssetViewerFailed}</p>
            {:else if row.shown === 'thumb'}
                <img data-part="studio-asset-viewer-image" src={url} alt={row.name} class="max-h-full max-w-full object-contain" onerror={() => { imageFailed = true }} />
            {:else}
                <div class="flex w-full max-w-2xl flex-col items-center gap-3">
                    {#if row.shown === 'audio'}<FileMusicIcon size={48} class="text-textcolor2" />{/if}
                    <StudioAssetMedia kind={row.shown === 'video' ? 'video' : 'audio'} {url} />
                </div>
            {/if}
        </div>
        <div class="flex items-center justify-between gap-2 border-t border-darkborderc p-2">
            <button type="button" data-part="studio-asset-viewer-prev" class={barButton} aria-label={language.studioAssetViewerPrevious} disabled={index <= 0} onclick={() => move(-1)}><ChevronLeftIcon size={20} /></button>
            <div class="flex min-w-0 flex-col items-center gap-1">
                {#if tag !== null}
                    <button type="button" data-part="studio-asset-viewer-copy" class="{barButton} border border-darkborderc" onclick={copy}>{language.studioAssetCopyTag}</button>
                {/if}
                {#if copyAnswer !== null}
                    <p role="status" data-part="studio-asset-viewer-copy-answer" class="text-sm text-textcolor2">{copyAnswer ? language.studioAssetTagCopied : language.studioAssetTagCopyFailed}</p>
                {/if}
            </div>
            <button type="button" data-part="studio-asset-viewer-next" class={barButton} aria-label={language.studioAssetViewerNext} disabled={index === -1 || index >= rows.length - 1} onclick={() => move(1)}><ChevronRightIcon size={20} /></button>
        </div>
    </div>
</div>
