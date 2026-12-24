import { language } from 'src/lang'
import { limitInMegabytes } from 'src/lang/formatByteLimit'
import { RISU_APP_INTERNAL_DRAG_TYPE } from '../../dragTypes'
import { postToast } from '../../toast/toastHost.svelte'

/** Extensions the picker offers and `postChatFile` dispatches on, lower case. Every one of them is also what a drop or paste may attach. */
export const chatFileExts = [
    'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif',
    'wav', 'mp3', 'ogg', 'flac',
    'mp4', 'webm', 'mkv',
    'po', 'txt'
]

export type SkippedFile =
    | { name: string, reason: 'type' }
    | { name: string, reason: 'size', limitBytes: number }
    | { name: string, reason: 'failed', detail?: string }

/** A file `postChatFile` can take: `name` carries an extension it dispatches on. */
export type AttachableFile = { file: File, name: string }

// A pasted screenshot can arrive with no usable extension; its type says what it is.
const imageExtOfMime: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif'
}

const unnamed = 'unnamed file'

function extOf(name: string): string {
    const dot = name.lastIndexOf('.')
    return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** True for a drag carrying files from outside the app; an in-app element drag is never a file attach. */
export function isFileDrag(transfer: Pick<DataTransfer, 'types'> | null | undefined): boolean {
    const types = Array.from(transfer?.types ?? [])
    return types.includes('Files') && !types.includes(RISU_APP_INTERNAL_DRAG_TYPE)
}

function filesOfItems(items: DataTransferItemList | undefined, files: FileList | undefined): File[] {
    const found: File[] = []
    for (const item of Array.from(items ?? [])) {
        if (item.kind !== 'file') continue
        const file = item.getAsFile()
        if (file) found.push(file)
    }
    return found.length > 0 ? found : Array.from(files ?? [])
}

/** Every file of a drop, in drop order. */
export function filesOfTransfer(transfer: DataTransfer | null | undefined): File[] {
    if (!transfer) return []
    const listed = Array.from(transfer.files ?? [])
    return listed.length > 0 ? listed : filesOfItems(transfer.items, undefined)
}

/** Every file of a paste, in clipboard order. Read synchronously: the items are gone once the event returns. */
export function filesOfClipboard(transfer: DataTransfer | null | undefined): File[] {
    if (!transfer) return []
    return filesOfItems(transfer.items, transfer.files)
}

/** Splits files into the ones the picker's types cover and the ones to name in the summary. */
export function planFiles(files: File[]): { accepted: AttachableFile[], skipped: SkippedFile[] } {
    const accepted: AttachableFile[] = []
    const skipped: SkippedFile[] = []
    for (const file of files) {
        const shown = file.name === '' ? unnamed : file.name
        if (chatFileExts.includes(extOf(file.name))) {
            accepted.push({ file, name: file.name })
            continue
        }
        const imageExt = imageExtOfMime[file.type]
        if (imageExt && extOf(file.name) === '') {
            accepted.push({ file, name: `${file.name === '' ? 'pasted' : file.name}.${imageExt}` })
            continue
        }
        skipped.push({ name: shown, reason: 'type' })
    }
    return { accepted, skipped }
}

/**
 * Attaches the files one after another. A file that cannot be attached is added to the returned list and the
 * rest still go through; `attachOne` calls `onRefused` for an over-limit file instead of showing a dialog.
 */
export async function attachPlanned(
    accepted: AttachableFile[],
    skipped: SkippedFile[],
    attachOne: (item: AttachableFile, onRefused: (name: string, limitBytes: number) => void) => Promise<void>
): Promise<SkippedFile[]> {
    const all = [...skipped]
    for (const item of accepted) {
        try {
            await attachOne(item, (name, limitBytes) => { all.push({ name, reason: 'size', limitBytes }) })
        } catch (error) {
            all.push({ name: item.name, reason: 'failed', detail: error instanceof Error ? error.message : undefined })
        }
    }
    return all
}

function reasonText(entry: SkippedFile): string {
    if (entry.reason === 'type') return language.chatShellAttachReasonType
    if (entry.reason === 'size') return language.chatShellAttachReasonSize(limitInMegabytes(entry.limitBytes).toString())
    return entry.detail ?? language.chatShellAttachReasonFailed
}

/** The one summary naming every skipped file and why; the supported types follow only when a type was refused. */
export function skippedSummary(skipped: SkippedFile[]): string | null {
    if (skipped.length === 0) return null
    const items = skipped.map((entry) => `${entry.name} (${reasonText(entry)})`).join(', ')
    const text = language.chatShellAttachSkipped(items)
    if (!skipped.some((entry) => entry.reason === 'type')) return text
    return `${text} ${language.chatShellAttachSupported(chatFileExts.map((ext) => ext.toUpperCase()).join(', '))}`
}

export function reportSkipped(skipped: SkippedFile[]): void {
    const text = skippedSummary(skipped)
    if (text !== null) postToast({ kind: 'warning', text })
}
