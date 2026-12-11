/**
 * Canvas encodes that avoid `canvas.toBlob`, which on the Android WebView costs a fixed ~4 s on the main thread for
 * png and jpeg whatever the image size, while `toDataURL` takes milliseconds. Both go through the browser's own
 * encoder with the same default quality, so the encoded format is unchanged.
 */

export interface DataUrlCanvas {
    toDataURL(type?: string, quality?: number): string
}

/** Base64 payload of the canvas encoded as `type`; `null` when the browser returned another format or no data. */
export function canvasToBase64(canvas: DataUrlCanvas, type: 'image/png' | 'image/jpeg', quality?: number): string | null {
    // `quality` is passed only when given, so callers without one keep the single-argument call.
    const url = quality === undefined ? canvas.toDataURL(type) : canvas.toDataURL(type, quality)
    const prefix = `data:${type};base64,`
    // An unsupported type makes toDataURL fall back to png, and a zero-sized canvas yields "data:,".
    if(!url.startsWith(prefix) || url.length === prefix.length){
        return null
    }
    return url.slice(prefix.length)
}

/** The canvas encoded as `type`, as bytes; `null` when the encode produced nothing usable. */
export function canvasToBytes(canvas: DataUrlCanvas, type: 'image/png' | 'image/jpeg', quality?: number): Uint8Array | null {
    const base64 = canvasToBase64(canvas, type, quality)
    if(base64 === null){
        return null
    }
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for(let i = 0; i < binary.length; i++){
        bytes[i] = binary.charCodeAt(i)
    }
    return bytes
}
