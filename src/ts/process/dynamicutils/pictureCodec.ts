/**
 * The only part of picture reading that needs the page: decoding and encoding on a canvas. Nothing here keeps a bitmap or a
 * canvas after `release`.
 */

const JPEG_QUALITY = 0.85

export interface DecodedPicture {
    readonly width: number
    readonly height: number
    /** The picture scaled to `width` x `height` on white, as a JPEG, or null when it cannot be encoded. */
    toJpeg(width: number, height: number): Promise<Uint8Array | null>
    release(): void
}

/** Null when the bytes cannot be decoded. */
export type PictureDecoder = (bytes: Uint8Array, mimeType: string) => Promise<DecodedPicture | null>

export interface PageSurface {
    readonly context: CanvasRenderingContext2D
    toJpeg(): Promise<Uint8Array | null>
    release(): void
}

export type PageSurfaceMaker = (width: number, height: number) => PageSurface | null

export const makePageSurface: PageSurfaceMaker = (width, height) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    const release = () => {
        canvas.width = 0
        canvas.height = 0
    }
    if (context === null) {
        release()
        return null
    }
    return {
        context,
        release,
        toJpeg: async () => {
            const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
            return blob === null || blob.size === 0 ? null : new Uint8Array(await blob.arrayBuffer())
        },
    }
}

export const decodePicture: PictureDecoder = async (bytes, mimeType) => {
    let bitmap: ImageBitmap
    try {
        bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mimeType }))
    } catch {
        return null
    }
    return {
        width: bitmap.width,
        height: bitmap.height,
        toJpeg: async (width, height) => {
            const surface = makePageSurface(width, height)
            if (surface === null) {
                return null
            }
            try {
                surface.context.fillStyle = '#ffffff'
                surface.context.fillRect(0, 0, width, height)
                surface.context.drawImage(bitmap, 0, 0, width, height)
                return await surface.toJpeg()
            } finally {
                surface.release()
            }
        },
        release: () => bitmap.close(),
    }
}
