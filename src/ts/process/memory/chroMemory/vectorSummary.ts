import type { ByteStore } from 'src/ts/storage/store/contract'
import { listFolders, unitsPerChunk } from './vectorPersist'

export interface SavedVectorsSummary {
    /** Chats whose saved search vectors a backup would carry (readable folders). */
    chats: number
    /** An upper estimate of their bytes: each chunk is counted at its planned full size. */
    bytes: number
}

/**
 * What a backup would carry of the saved search vectors, known before it starts. It lists the keys and reads each
 * folder's head only, never a chunk: a head names its chunks and its width, and a chunk is planned to a full record, so
 * the size is exact for full chunks and over by at most one partly filled chunk per chat. Damaged and newer-version
 * folders are not counted. A failing store reads as nothing saved.
 */
export async function summarizeSavedVectors(store: ByteStore): Promise<SavedVectorsSummary> {
    try {
        let chats = 0
        let bytes = 0
        for (const folder of await listFolders(store)) {
            if (folder.kind !== 'readable' || folder.head === null) continue
            chats++
            bytes += folder.head.chunks.length * unitsPerChunk(folder.head.dim) * folder.head.dim * 4
        }
        return { chats, bytes }
    } catch {
        return { chats: 0, bytes: 0 }
    }
}
