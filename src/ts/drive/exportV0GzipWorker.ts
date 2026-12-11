import { gzipV0Block } from '../storage/risuSaveV0'

/**
 * The gzip worker of the V0 compat `.bin` database entry (`drive/exportV0GzipClient.ts` is its page side). It imports
 * only the V0 writer module (fflate), and gzips each block with `gzipV0Block`, the call the main thread uses, so the
 * bytes are identical either way.
 */

export interface V0GzipRequest {
    id: number
    raws: Uint8Array[]
}

export type V0GzipReply = { id: number, pieces: Uint8Array[] } | { id: number, error: string }

/** Answers one request; any throw becomes an error reply, so the page falls back to the main thread. */
export function handleV0GzipRequest(data: unknown): V0GzipReply {
    const candidate = (typeof data === 'object' && data !== null ? data : {}) as { id?: unknown, raws?: unknown }
    const id = typeof candidate.id === 'number' ? candidate.id : -1
    const raws = candidate.raws
    if (!Array.isArray(raws) || !raws.every((raw) => raw instanceof Uint8Array)) {
        return { id, error: 'malformed gzip request' }
    }
    try {
        return { id, pieces: (raws as Uint8Array[]).map(gzipV0Block) }
    } catch (error) {
        return { id, error: error instanceof Error ? error.message : 'the database could not be compressed' }
    }
}

// Wires the handler only inside a worker; a page or a test that imports this module is untouched.
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    self.onmessage = (event: MessageEvent<unknown>) => {
        const reply = handleV0GzipRequest(event.data)
        const transfer = 'pieces' in reply ? reply.pieces.map((piece) => piece.buffer as ArrayBuffer) : []
        self.postMessage(reply, { transfer })
    }
}
