/**
 * The answer to a model that reads a picture, shared by the folder tools and the workspace tools: what the file is, and the
 * picture itself when the request shows pictures. The stored or coded text of a picture is never part of the answer.
 */
import { DBState } from "src/ts/stores.svelte";
import { attachResultImages } from "../request/toolResultImages";
import { PICTURE_FAILURE_TEXT, pictureMaxPixels, readPicture, type PictureType } from "../dynamicutils/pictureFile";
import { tagStepResult } from "../request/toolLoop";
import type { RPCToolCallContent } from "./mcplib";

/** Said with every picture: it is not part of what is remembered, so it is true in the reply and in every later one. */
export const PICTURE_ONCE_NOTE = 'Pictures are attached only in the reply that opened them; read the file again to see them.';
export const NO_SIGHT_TEXT = 'This model is not marked as able to see images (hasImageInput).';

function asContent(result: Record<string, unknown>): RPCToolCallContent[] {
    return [{ type: 'text', text: JSON.stringify(result) }];
}

export function stoppedRefusal(text: string, code: string): RPCToolCallContent[] {
    return tagStepResult(asContent({ error: text, code }), { outcome: 'stopped' });
}

export async function pictureResult(path: string, size: number, bytes: Uint8Array, type: PictureType, showsImages: boolean, signal?: AbortSignal): Promise<RPCToolCallContent[]> {
    if (!showsImages) {
        return asContent({ path, type, size, note: `${NO_SIGHT_TEXT} The picture cannot be shown.` });
    }
    const { decodePicture } = await import('../dynamicutils/pictureCodec');
    const read = await readPicture(bytes, type, { maxPixels: pictureMaxPixels(DBState.db?.attachedImageSize), decode: decodePicture, signal });
    if (read.ok === false) {
        return read.code === 'image-stopped' ? stoppedRefusal(PICTURE_FAILURE_TEXT[read.code], read.code) : asContent({ error: PICTURE_FAILURE_TEXT[read.code], code: read.code });
    }
    return attachResultImages(
        asContent({ path, type, size, width: read.width, height: read.height, note: PICTURE_ONCE_NOTE }),
        [{ label: path, mimeType: read.mimeType, data: read.data }],
    );
}
