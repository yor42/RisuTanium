/**
 * A picture kept in a workspace: the whole text of the file is exactly `data:<type>;base64,<canonical base64>`, and the type
 * is the one its decoded first bytes say. Nothing here looks at a file name. A text that only contains or starts like this is
 * an ordinary text file.
 */
import { Buffer } from 'buffer'
import { base64Of, sniffPicture, type PictureType } from '../../dynamicutils/pictureFile'

export interface WorkspacePicture {
    type: PictureType
    bytes: Uint8Array
}

/** The text a picture is kept as, or null when the bytes are no PNG, JPEG, WebP or GIF. */
export function encodePicture(bytes: Uint8Array): string | null {
    const type = sniffPicture(bytes)
    return type === null ? null : `data:${type};base64,${base64Of(bytes)}`
}

const HEADER = /^data:(image\/(?:png|jpeg|webp|gif));base64,/

/** Enough base64 characters for `sniffPicture`, a multiple of 4. */
const SNIFF_CHARS = 64

/**
 * The type of the picture a file's text holds, or null when the text is not exactly a kept picture. Only the ends of the
 * text are decoded, so asking for every file of a large workspace stays cheap.
 */
export function pictureTypeOf(text: string): PictureType | null {
    const header = text.startsWith('data:image/') ? HEADER.exec(text) : null
    if (header === null) {
        return null
    }
    const start = header[0].length
    const last = text.slice(-4)
    // Canonical base64: whole groups, padding only at the end, and a last group that encodes back to itself.
    if (text.length === start || (text.length - start) % 4 !== 0 || Buffer.from(last, 'base64').toString('base64') !== last
        || /[^A-Za-z0-9+/]/.test(text.slice(start, -4))) {
        return null
    }
    const type = sniffPicture(new Uint8Array(Buffer.from(text.slice(start, start + SNIFF_CHARS), 'base64')))
    return type === header[1] ? type : null
}

/** The picture a file's text holds, or null when the text is not exactly a kept picture. */
export function pictureOf(text: string): WorkspacePicture | null {
    const type = pictureTypeOf(text)
    return type === null ? null : { type, bytes: new Uint8Array(Buffer.from(text.slice(text.indexOf(',') + 1), 'base64')) }
}
