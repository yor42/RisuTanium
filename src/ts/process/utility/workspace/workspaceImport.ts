/**
 * What the bytes of an imported file become in a workspace (the picked-file import and the zip import). A PDF is told by its
 * first bytes and kept as its text only; a picture is told the same way and kept coded as text (`workspacePictures`).
 * The skill library reads zips as text only and does not use the picture or PDF handling.
 */
import { pdfHeaderAt, sniffPicture } from '../../dynamicutils/pictureFile'
import { decodeWorkspaceBytes, utf8ByteLength } from './textGuard'
import { encodePicture } from './workspacePictures'
import type { ZipEntryRefusal } from './workspaceZip'

/** The largest PDF that is opened at all; the workspace limit counts its text, not the PDF. */
export const PDF_SOURCE_LIMIT = 16 * 1024 * 1024

/** What `pdfHeaderAt` and `sniffPicture` need of a file to tell what it is. */
export const FILE_HEAD_BYTES = 16

export type ImportContent =
    | { ok: true, text: string }
    | { ok: false, reason: ZipEntryRefusal, detail: string }

export function isPdfFile(head: Uint8Array): boolean {
    return pdfHeaderAt(head) === 0
}

/** The reason for a file past the per-file limit, which says more for a picture. */
export function tooLargeReason(head: Uint8Array): 'too-large' | 'picture-too-large' {
    return sniffPicture(head) === null ? 'too-large' : 'picture-too-large'
}

/**
 * The text a file that is not a PDF is kept as. With `pictures`, a picture is kept coded and the limit counts the coded
 * text; without it only UTF-8 text is accepted.
 */
export function importContent(bytes: Uint8Array, fileLimit: number, pictures: boolean): ImportContent {
    if (pictures && sniffPicture(bytes) !== null) {
        const coded = bytes.length > fileLimit ? null : encodePicture(bytes)
        return coded !== null && coded.length <= fileLimit
            ? { ok: true, text: coded }
            : { ok: false, reason: 'picture-too-large', detail: `The picture takes more than ${fileLimit} bytes once coded as text.` }
    }
    if (bytes.length > fileLimit) {
        return { ok: false, reason: 'too-large', detail: `The file holds ${bytes.length} bytes; a file holds at most ${fileLimit}.` }
    }
    const decoded = decodeWorkspaceBytes(bytes)
    return decoded.ok === false ? { ok: false, reason: 'binary', detail: 'Only text files are accepted.' } : { ok: true, text: decoded.text }
}

export type PdfImportRefusal = 'pdf-no-text' | 'pdf-locked' | 'pdf-broken' | 'pdf-timeout' | 'pdf-cut' | 'pdf-too-large'

export type PdfImport =
    | { ok: true, text: string }
    | { ok: false, reason: PdfImportRefusal }

/** Reads the text of one PDF for keeping. A text that is not whole is refused, never kept in part. */
export async function readPdfImport(bytes: Uint8Array): Promise<PdfImport> {
    if (bytes.length > PDF_SOURCE_LIMIT) {
        return { ok: false, reason: 'pdf-too-large' }
    }
    const { readPdfText } = await import('../../dynamicutils/pdfText')
    const read = await readPdfText(bytes)
    if (read.ok === false) {
        return { ok: false, reason: read.code === 'pdf-stopped' ? 'pdf-broken' : read.code }
    }
    return read.cut ? { ok: false, reason: 'pdf-cut' } : { ok: true, text: read.text }
}

/** The text of a read PDF against the per-file limit. */
export function pdfContent(read: PdfImport, fileLimit: number): ImportContent {
    if (read.ok === false) {
        return { ok: false, reason: read.reason, detail: 'The PDF could not be kept as text.' }
    }
    const size = utf8ByteLength(read.text)
    return size > fileLimit
        ? { ok: false, reason: 'too-large', detail: `The text of the PDF holds ${size} bytes; a file holds at most ${fileLimit}.` }
        : { ok: true, text: read.text }
}
