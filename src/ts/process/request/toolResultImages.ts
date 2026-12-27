/**
 * The pictures a tool result carries beside its text. They are held by the identity of the result array and nowhere else:
 * a remembered call, the step list and every stored record keep the text alone, so a picture is sent only while the reply
 * that opened it is being written. A client attaches them only for a request that says it can show pictures.
 */
import { LLMFlags, type LLMModel } from 'src/ts/model/types'
import type { RPCToolCallContent } from '../mcp/mcplib'

export interface ResultImage {
    /** What the model reads to tell pictures apart, e.g. a path, or a path and a page. */
    readonly label: string
    readonly mimeType: string
    /** Base64. */
    readonly data: string
}

const images = new WeakMap<RPCToolCallContent[], readonly ResultImage[]>()

/** Returns the same array. Without pictures nothing is attached. */
export function attachResultImages(result: RPCToolCallContent[], attached: readonly ResultImage[]): RPCToolCallContent[] {
    if (attached.length > 0) {
        images.set(result, attached)
    }
    return result
}

export function resultImagesOf(result: RPCToolCallContent[] | null | undefined): readonly ResultImage[] {
    return (result ? images.get(result) : undefined) ?? []
}

/** Keeps the pictures of `from` with `to`, for a step that answers with a new array. Returns `to`. */
export function carryResultImages(from: RPCToolCallContent[], to: RPCToolCallContent[]): RPCToolCallContent[] {
    return to === from ? to : attachResultImages(to, resultImagesOf(from))
}

/** What a builder adds to the context of its tool calls: that it shows pictures, when its model takes them. */
export function imageCallContext(modelInfo: LLMModel | undefined): { showsImages?: true } {
    return modelInfo?.flags?.includes(LLMFlags.hasImageInput) ? { showsImages: true } : {}
}

export function imageDataUrl(image: ResultImage): string {
    return `data:${image.mimeType};base64,${image.data}`
}

/** The line that goes in front of the pictures of a round in a format that sends them apart from the tool results. */
export function imagesCaption(attached: readonly ResultImage[]): string {
    return `Pictures from the tool results above, in order: ${attached.map((image) => image.label).join(', ')}`
}
