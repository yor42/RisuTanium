import * as composerDrafts from '../composerDrafts.svelte'
import { beginChatFileUpload, trackChatFileAttachment, type createComposerSurface } from '../composerSurface.svelte'
import type { OriginHint } from '../chatOrigin'
import { postChatFile } from './multisend'
import { attachPlanned, filesOfTransfer, isFileDrag, planFiles, reportSkipped, type AttachableFile, type SkippedFile } from './attachFiles'

export type ComposerBatchSurface = Pick<ReturnType<typeof createComposerSurface>, 'resolveDraftKeyForWrite' | 'writeDraftAt'>

export function fileDragOver(event: DragEvent, locked: boolean): void {
    if (!isFileDrag(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    if (event.dataTransfer) event.dataTransfer.dropEffect = locked ? 'none' : 'copy'
}

// A drop over a composer is always an attach: stopping it here keeps the window's import handler from seeing it.
export function fileDrop(event: DragEvent, locked: boolean, attach: (accepted: AttachableFile[], skipped: SkippedFile[]) => void): void {
    if (!isFileDrag(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    if (locked) return
    const { accepted, skipped } = planFiles(filesOfTransfer(event.dataTransfer))
    if (accepted.length === 0 && skipped.length === 0) return
    attach(accepted, skipped)
}

function appendResults(surface: ComposerBatchSurface, results: Awaited<ReturnType<typeof postChatFile>>, key: composerDrafts.ComposerDraftKey | null): void {
    if (!results) return
    surface.writeDraftAt(key, (record) => {
        for (const result of results) {
            if (result?.type === 'asset') record.fileInput.push(result.data)
            if (result?.type === 'text') record.messageInput += `{{file::${result.name}::${result.data}}}`
        }
    })
}

// The key, hint and search text are read once, when the drop or paste lands, so every file of the batch goes to the chat it began in.
export async function attachComposerBatch(surface: ComposerBatchSurface, hint: () => OriginHint | null, accepted: AttachableFile[], skipped: SkippedFile[]): Promise<void> {
    let all = skipped
    if (accepted.length > 0) {
        const key = surface.resolveDraftKeyForWrite()
        const origin = hint()
        const queryText = composerDrafts.peek(key).messageInput
        const settle = beginChatFileUpload()
        try {
            all = await attachPlanned(accepted, skipped, async (item, onRefused) => {
                appendResults(surface, await trackChatFileAttachment(key, (report) => postChatFile({ name: item.name, data: item.file }, key, origin, report, { queryText, onRefused })), key)
            })
        } finally {
            settle()
        }
    }
    reportSkipped(all)
}
