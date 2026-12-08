import { convertFileSrc } from '@tauri-apps/api/core'
import { join } from '@tauri-apps/api/path'
import { BaseDirectory, readDir, readFile } from '@tauri-apps/plugin-fs'
import { appDataDirectory, appFsExists, appFsMkdirAll, appFsRemove } from '../appFs'
import { ATOMIC_TEMP_NAME_PATTERN, writeFileAtomic } from '../tauriAtomicWrite'
import { CHUNK_MAX, createChunkedWriter, MISSING_FILE_ERROR, readRanged, transportKind } from '../tauriByteTransport'
import { COMMIT_KEY, FENCE_KEY } from '../store2/format/keys'
import { durableKeyRefusal, isDurableKey, writeFileDurable } from '../tauriDurableWrite'
import { registerPageGeneration, removeTopKeys, writeTopKey } from '../tauriGateTransport'
import { readStore2UnitBatch, writeStore2UnitBatch } from '../tauriStore2Batch'
import type { ByteStore, DeleteEntry, PieceWriter, ReadResult, StoreCondition, UnitBatchEntry, UnitBatchOutcome, WriteResult } from './contract'
import { StoreDeleteManyError, StoreInvalidKeyError, type DeleteReportEntry } from './errors'
import { checkBytes, checkCondition, checkNoDuplicateKeys, ownBytes } from './guards'
import { inlayBodyKeyViolation, tauriAddressableViolation, tauriCreatableViolation, type FilePlatform } from './keyRules'

/**
 * The commit key, which every save pass reads, and the fence, another small top-level store2 key that other
 * readers (boot, collection, session) read. Only these take the text read while the page is hidden; other keys
 * can be megabytes and keep `read_range`. A save pass's other reads (the `loadStub` retry in the planner and
 * `has()` through `readDir`) still use the Raw path or a directory listing and fall back to the S2-A hold.
 */
function isFrozenSafeKey(key: string): boolean {
    return key === COMMIT_KEY || key === FENCE_KEY
}

/**
 * The byte store on the Tauri app's AppData directory (desktop and Android): one file per key, at
 * the path the key names.
 *
 * Existence, directory creation and removal take the bare key through
 * `appFs.ts`, which uses the app's own async commands on Android and desktop
 * (the plugin's synchronous variants can deadlock the Android page load).
 * Every path handed to the plugin (`readDir`, `readFile`) is `./` plus the key. The plugin parses a
 * path string as a URL first, and an absolute path that comes out of a `file:`
 * URL replaces the base directory, so a bare key such as `file:/home/u/x` would
 * leave AppData. With the `./` prefix no key parses as a URL.
 *
 * On Android and desktop a read goes through `readRanged` and a write above
 * the platform's single-call size through the chunked commands
 * (`tauriByteTransport.ts`), because one call that moves a whole large file
 * exhausts the web view's memory; a file of one piece or less still costs one
 * call, and the missing-file rule below applies to their errors too.
 *
 * Writes go through `writeFileAtomic`, so a failed write keeps the old file.
 * The keys `isDurableKey` names (numbered backups, cold-storage units and the
 * pre-store2 block and pre-blocks keys) go through `writeFileDurable` instead, which also flushes the bytes to the file
 * system before it resolves and reports in `WriteResult.flushed` whether the
 * directory flush after the rename succeeded. The granted file system surface has no `stat` and no exclusive rename, so
 * this store cannot enforce `ifVersion` and reports `conditionalWrites: false`.
 *
 * It offers `urlFor`: the web view loads a file from the asset protocol by its
 * absolute path, so the URL comes from the key alone and no byte is read (the
 * Node store offers one too, for the keys its asset route serves). It is one of
 * two stores that offer `openWriter` (the Node store is the other), a write that
 * arrives in pieces over the chunk commands, so the caller never holds the whole file.
 * `writeBlob` is built on that writer: it reads the Blob one slice at a time for an
 * inlay body key or a key under `assets/`, and keeps no Blob.
 *
 * It also offers `pageGate` (`tauriGateTransport.ts`): registration with the native
 * page-generation gate and the generation-checked write and removal of the store2
 * top-level keys, which the ungated commands refuse.
 */

const APP_DATA = { baseDir: BaseDirectory.AppData }

export interface TauriFilesStoreOptions {
    /** The platform decides which characters separate path segments and which keys are addressable. */
    platform: FilePlatform
}

function pluginPath(key: string): string {
    return `./${key}`
}

function parentDirectory(key: string): string {
    const slash = key.lastIndexOf('/')
    return slash < 0 ? '' : key.slice(0, slash)
}

// A progress callback never ends or alters a write: an error it throws is dropped
// here, so it cannot reach the slice loop's abort. Its return value is not awaited.
function reportProgress(onProgress: ((doneBytes: number, totalBytes: number) => void) | undefined, doneBytes: number, totalBytes: number): void {
    if (onProgress === undefined) {
        return
    }
    try {
        onProgress(doneBytes, totalBytes)
    } catch {
        // Ignored by design.
    }
}

function errorText(error: unknown): string {
    return String((error as { message?: unknown } | null | undefined)?.message ?? error)
}

/**
 * A key is absent only when the file call says so AND `exists` agrees. `exists`
 * is false for any error that stops the metadata lookup, so it alone cannot
 * tell an absent file from a denied one, and the error code alone would turn a
 * mislabelled failure into "no value". Any other error is a failure. Exported so a caller that has its own file
 * call's error (a size stat) applies the store's rule and not a weaker one.
 */
export async function confirmedAbsent(error: unknown, key: string): Promise<boolean> {
    if (!MISSING_FILE_ERROR.test(errorText(error))) {
        return false
    }
    try {
        return !(await appFsExists(key))
    } catch {
        return false
    }
}

export function createTauriFilesStore(options: TauriFilesStoreOptions): ByteStore {
    const { platform } = options

    function checkAddressable(key: string): void {
        const reason = tauriAddressableViolation(key, platform)
        if (reason !== null) {
            throw new StoreInvalidKeyError(key, reason)
        }
    }

    function checkCreatable(key: string): void {
        const reason = tauriAddressableViolation(key, platform) ?? tauriCreatableViolation(key)
        if (reason !== null) {
            throw new StoreInvalidKeyError(key, reason)
        }
    }

    /** Removes one file; an absent file counts as removed. */
    async function removeFile(key: string): Promise<void> {
        try {
            await appFsRemove(key)
        } catch (error) {
            if (!(await confirmedAbsent(error, key))) {
                throw error
            }
        }
    }

    let appDataPath: string | undefined
    const urls = new Map<string, string>()

    /**
     * Appends the keys under `directory` whose first name starts with `namePrefix`;
     * deeper names are not filtered. A symbolic link is a key only while it
     * resolves (`exists` follows links), and is never entered: the plugin
     * reports it as neither a file nor a directory, and a link to a directory
     * must not pull in files that live outside the key space.
     */
    async function collect(directory: string, namePrefix: string, keys: string[]): Promise<void> {
        const path = directory === '' ? '.' : pluginPath(directory)
        let entries: Awaited<ReturnType<typeof readDir>>
        try {
            entries = await readDir(path, APP_DATA)
        } catch (error) {
            if (await confirmedAbsent(error, directory)) {
                return
            }
            throw error
        }
        for (const entry of entries) {
            if (!entry.name.startsWith(namePrefix)) {
                continue
            }
            const key = directory === '' ? entry.name : `${directory}/${entry.name}`
            if (entry.isDirectory) {
                await collect(key, '', keys)
            } else if (ATOMIC_TEMP_NAME_PATTERN.test(entry.name)) {
                continue
            } else if (entry.isFile) {
                keys.push(key)
            } else if (entry.isSymlink && await appFsExists(key)) {
                keys.push(key)
            }
        }
    }

    return {
        capabilities: { conditionalWrites: false },

        async read(key: string): Promise<ReadResult> {
            checkAddressable(key)
            const path = pluginPath(key)
            try {
                // Android and desktop read in bounded pieces through the app's own command, which takes the bare key.
                const bytes = transportKind() === 'other' ? await readFile(path, APP_DATA) : await readRanged(key, undefined, { frozenSafe: isFrozenSafeKey(key) })
                return { bytes: ownBytes(bytes), version: null }
            } catch (error) {
                if (await confirmedAbsent(error, key)) {
                    return { bytes: null, version: null }
                }
                throw error
            }
        },

        async write(key: string, bytes: Uint8Array, condition: StoreCondition): Promise<WriteResult> {
            checkCreatable(key)
            checkCondition(condition, false)
            checkBytes(bytes)
            if (isDurableKey(key)) {
                // The command creates the directories itself.
                const flushed = await writeFileDurable(key, bytes)
                return flushed === undefined ? { version: null } : { version: null, flushed }
            }
            const directory = parentDirectory(key)
            if (directory !== '') {
                await appFsMkdirAll(directory)
            }
            await writeFileAtomic(pluginPath(key), bytes)
            return { version: null }
        },

        async delete(key: string, condition: StoreCondition): Promise<void> {
            checkAddressable(key)
            checkCondition(condition, false)
            await removeFile(key)
        },

        async deleteMany(entries: readonly DeleteEntry[]): Promise<void> {
            for (const entry of entries) {
                checkAddressable(entry.key)
                checkCondition(entry.condition, false)
            }
            checkNoDuplicateKeys(entries)
            const report: DeleteReportEntry[] = []
            for (const entry of entries) {
                try {
                    await removeFile(entry.key)
                    report.push({ key: entry.key, outcome: 'removed' })
                } catch (error) {
                    report.push({ key: entry.key, outcome: 'failed', error })
                }
            }
            if (report.some((entry) => entry.outcome !== 'removed')) {
                throw new StoreDeleteManyError(report)
            }
        },

        async list(prefix: string): Promise<string[]> {
            const reason = tauriAddressableViolation(prefix, platform, true)
            if (reason !== null) {
                throw new StoreInvalidKeyError(prefix, reason)
            }
            const slash = prefix.lastIndexOf('/')
            const keys: string[] = []
            await collect(slash < 0 ? '' : prefix.slice(0, slash), prefix.slice(slash + 1), keys)
            return keys
        },

        openWriter(key: string): PieceWriter {
            checkCreatable(key)
            return createChunkedWriter(key, { durable: isDurableKey(key) })
        },

        async writeBlob(key: string, blob: Blob, condition: StoreCondition, onProgress?: (doneBytes: number, totalBytes: number) => void): Promise<WriteResult> {
            checkCreatable(key)
            if (!key.startsWith('assets/') && inlayBodyKeyViolation(key) !== null) {
                throw new StoreInvalidKeyError(key, 'a Blob is written only to an inlay body key or a key under assets/')
            }
            checkCondition(condition, false)
            if (transportKind() === 'other') {
                // No chunk commands on this page: the value is written in one call, as `write` does.
                return await this.write(key, new Uint8Array(await blob.arrayBuffer()), condition)
            }
            // Each slice is read in full before it is handed to the writer, so a read
            // error (a changed or vanished backup file) reaches the caller as it is,
            // ends the write and is never sent again.
            const writer = createChunkedWriter(key, { durable: isDurableKey(key) })
            try {
                for (let start = 0; start < blob.size; start += CHUNK_MAX) {
                    const slice = new Uint8Array(await blob.slice(start, start + CHUNK_MAX).arrayBuffer())
                    await writer.write(slice)
                    reportProgress(onProgress, start + slice.length, blob.size)
                }
                await writer.finish()
            } catch (error) {
                await writer.abort()
                throw error
            }
            return writer.flushed === undefined ? { version: null } : { version: null, flushed: writer.flushed }
        },

        async readUnitBatch(keys: readonly string[]): Promise<Map<string, Uint8Array> | null> {
            try {
                return await readStore2UnitBatch(keys, checkAddressable)
            } catch {
                // Whatever went wrong, no key is answered: every key is read per key.
                return new Map<string, Uint8Array>()
            }
        },

        async writeUnitBatch(units: readonly UnitBatchEntry[]): Promise<UnitBatchOutcome[]> {
            // No catch: unlike the read batch, a failed call may have written a prefix, so the caller must see the rejection.
            return await writeStore2UnitBatch(units, (key) => {
                checkCreatable(key)
                const reason = durableKeyRefusal(key)
                if (reason !== null) {
                    throw new StoreInvalidKeyError(key, reason)
                }
            })
        },

        pageGate: {
            registerPage: registerPageGeneration,

            async writeTop(generation: number, key: string, bytes: Uint8Array): Promise<WriteResult> {
                checkCreatable(key)
                checkBytes(bytes)
                return { version: null, flushed: await writeTopKey(generation, key, bytes) }
            },

            async removeTop(generation: number, keys: readonly string[]): Promise<void> {
                for (const key of keys) {
                    checkAddressable(key)
                }
                checkNoDuplicateKeys(keys.map((key): DeleteEntry => ({ key, condition: 'unconditional' })))
                await removeTopKeys(generation, keys)
            },
        },

        async has(key: string): Promise<boolean> {
            checkAddressable(key)
            if (!(await appFsExists(key))) {
                return false
            }
            // `exists` is also true for a directory, which holds no value. Only
            // a directory can be listed.
            try {
                await readDir(pluginPath(key), APP_DATA)
                return false
            } catch {
                return true
            }
        },

        async urlFor(key: string): Promise<string> {
            checkAddressable(key)
            const known = urls.get(key)
            if (known !== undefined) {
                return known
            }
            appDataPath ??= await appDataDirectory()
            const url = convertFileSrc(await join(appDataPath, key))
            urls.set(key, url)
            return url
        },
    }
}
