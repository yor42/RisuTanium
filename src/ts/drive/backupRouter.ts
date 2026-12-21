import { alertError } from '../alert'
import { language } from 'src/lang'
import { refuseBackupLoadWhileBusy } from './backupWorkGuard'
import { backupPickerAccept, LoadLocalBackup, LoadOpenedLocalBackup, LoadPickedLocalBackup, loadPickedBackupAtBoot, type OpenedBin } from './backuplocal'
import type { ImportSource } from '../importSource'
import type { BootImportEnd, BootImportTarget } from '../storage/store2/legacy/bootImport'
import type { OperationOutcome } from './operationEnd'
import type { RtbRunOptions } from './rtbRestoreEntry'
import { classifyPrefix } from './rtb/sniff'
import type { NativeSource } from './nativeImport'
import { importPickArm, importPickTake } from '../android/hostBridge'
import { isTauri } from '../platform'
import { transportKind } from '../storage/tauriByteTransport'

/**
 * The one backup entry in front of both restores (CHORE-128 S12c). It reads the first bytes of the picked file and routes by
 * content, never by extension or MIME:
 * - a RisuTanium `.rtb` (a plain or sealed `RTBX` file) goes to the `.rtb` restore;
 * - a file whose first entry header is a well-formed `.bin` entry goes to the `.bin` restore;
 * - anything else is turned away with a notice, and nothing is read further or written.
 * A file another app opened is routed the same way from its open source, after the caller's own confirmation.
 * The Welcome picker passes `firstRun` and `onPicked`; the routing rules are the same.
 * The start-up picker routes through `routeBootPickedBackup` to the boot's installer; the rules are the same.
 *
 * Invariants:
 * - The `.bin` restore is reached only when `backupKindOf` says `bin`. A failed read, a short read, a rejection or an
 *   unknown result never falls through to it.
 * - The router writes nothing and opens no busy entry. Each restore opens its own. So two picker attempts can both be
 *   reading their file at once (a late return of a dismissed picker, then a second pick); each restore's own busy checks
 *   let at most one proceed, possibly neither, and nothing is replaced twice.
 * - On the DOM route the picker opens in the caller's own turn: nothing is awaited before `click()`. The desktop dialog
 *   route awaits the dialog first and never uses injected `RouterDeps`.
 * - Every promise returned here resolves; a rejection of a routed restore is reported as `failed`. That is honest only
 *   because the `.bin` restore never rejects and the `.rtb` restore rejects only before it replaces anything.
 * - At start-up the same holds with a stronger premise: `loadPickedBackupAtBoot` and `runRtbBootRestore` never reject, so
 *   the `catch` of `routeBootPickedBackup`, which maps to `cancelled`, is reached only by a failed dynamic import, before
 *   anything was read or written.
 */

/** The longest first entry name a `.bin` may have to be routed to the `.bin` restore. */
export const BIN_FIRST_NAME_MAX_BYTES = 4096
/** Bytes the router reads: the longest `.bin` first header; it also covers the `.rtb` sniff. */
export const BACKUP_PROBE_BYTES = 4 + BIN_FIRST_NAME_MAX_BYTES + 4

/** The two u32 fields of an entry header, the least a `.bin` entry can hold (an empty name and empty data). */
const BIN_HEADER_FLOOR_BYTES = 8

/** `empty`: the file reads as 0 bytes, which says nothing about the file itself, so it is not called a non-backup. */
export type BackupKind = 'rtb' | 'bin' | 'not-a-backup' | 'empty'

/** The restores the router calls; tests replace them to observe what is routed where. */
export interface RouterDeps {
    loadBin(file: File): Promise<{ outcome: OperationOutcome }>
    loadRtb(file: File): Promise<{ outcome: OperationOutcome }>
}

/** How a picked file is routed. */
export interface PickedRoute {
    /** The Welcome restore: the `.bin` restore completes first setup; the `.rtb` restore skips the newer-data question. */
    firstRun?: boolean
    /** The restore shows its running phases on the task card, with Cancel offered until its first write. */
    card?: true
    /**
     * The content link the host captured for this pick: a link when one was captured, null when the pick was armed and
     * nothing was captured, undefined when no capture was armed. The `.bin` restore and the `.rtb` restore read it; a
     * first-run `.rtb` restore ignores it.
     */
    native?: NativeSource | null
}

/** The picker's route: also told when a file has been picked. */
export interface PickerRoute extends PickedRoute {
    /** Called once when the picker returns a file, before the file is read; never on a cancel or an empty pick. */
    onPicked?: () => void
}

/**
 * The route reaches only these real restores; an injected dep replaces the real one and never sees it. With no route the
 * calls are the plain Settings calls, with no extra argument.
 */
function realRouterDeps(route: PickedRoute): RouterDeps {
    return {
        loadBin: (file) => {
            const restore = route.firstRun === true ? { completeFirstSetup: true as const } : undefined
            if (route.card === true) {
                return route.native === undefined
                    ? LoadPickedLocalBackup(file, restore, { card: true })
                    : LoadPickedLocalBackup(file, restore, { card: true, native: route.native })
            }
            return restore === undefined ? LoadPickedLocalBackup(file) : LoadPickedLocalBackup(file, restore)
        },
        loadRtb: async (file) => {
            const { runRtbRestore, pickedRtbOf } = await import('./rtbRestoreEntry')
            if (route.firstRun === true || route.card === true) {
                // `runRtbRestore` reads `card` once the `.rtb` restore shows its own card; until then the field is ignored.
                const run: RtbRunOptions = {}
                if (route.firstRun === true) {
                    run.firstRun = true
                }
                if (route.card === true) {
                    run.card = true
                }
                // The Welcome first-run restore carries no link: it stays on the in-page copy.
                return runRtbRestore(pickedRtbOf(file, route.firstRun === true ? undefined : route.native), {}, run)
            }
            return runRtbRestore(pickedRtbOf(file, route.native))
        },
    }
}

/**
 * Classifies a file from its first bytes. `prefix` is the first `min(size, BACKUP_PROBE_BYTES)` bytes and `size` the whole
 * file's length. The `.rtb` identification runs first, so a RisuTanium file never reaches the `.bin` rules.
 */
export function backupKindOf(prefix: Uint8Array, size: number): BackupKind {
    if (size === 0) {
        return 'empty'
    }
    if (classifyPrefix(prefix).kind !== 'not-an-rtb') {
        return 'rtb'
    }
    if (size < BIN_HEADER_FLOOR_BYTES || prefix.length < BIN_HEADER_FLOOR_BYTES) {
        return 'not-a-backup'
    }
    const view = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength)
    const nameLength = view.getUint32(0, true)
    // Bounds the name to the probe and puts the name and the data-length field inside the file.
    if (BIN_HEADER_FLOOR_BYTES + nameLength > prefix.length) {
        return 'not-a-backup'
    }
    try {
        new TextDecoder('utf-8', { fatal: true }).decode(prefix.subarray(4, 4 + nameLength))
    } catch {
        return 'not-a-backup'
    }
    const dataLength = view.getUint32(4 + nameLength, true)
    if (BIN_HEADER_FLOOR_BYTES + nameLength + dataLength > size) {
        return 'not-a-backup'
    }
    return 'bin'
}

/** Reads the probe prefix of `file` and classifies it; a failed or short read is `could-not-read`. Never rejects. */
export async function readBackupKind(file: Blob): Promise<BackupKind | 'could-not-read'> {
    try {
        const wanted = Math.min(file.size, BACKUP_PROBE_BYTES)
        const prefix = new Uint8Array(await file.slice(0, wanted).arrayBuffer())
        if (prefix.length !== wanted) {
            return 'could-not-read'
        }
        return backupKindOf(prefix, file.size)
    } catch (error) {
        console.error(error)
        return 'could-not-read'
    }
}

/** Reads the kind of an already picked file and runs its restore, with no picker. Never rejects. */
export async function routePickedBackup(file: File, deps: Partial<RouterDeps> = {}, route: PickedRoute = {}): Promise<{ outcome: OperationOutcome }> {
    const calls: RouterDeps = { ...realRouterDeps(route), ...deps }
    const kind = await readBackupKind(file)
    try {
        switch (kind) {
            case 'bin':
                return await calls.loadBin(file)
            case 'rtb':
                return await calls.loadRtb(file)
            case 'not-a-backup':
                alertError(language.backupFileNotRecognized)
                return { outcome: 'nothing-replaced' }
            case 'empty':
                alertError(language.backupFileReadsEmpty)
                return { outcome: 'nothing-replaced' }
            case 'could-not-read':
                alertError(language.backupFileUnreadable)
                return { outcome: 'nothing-replaced' }
        }
    } catch (error) {
        // Only a rejection that cannot follow a restore write reaches here: the `.bin` restore never rejects and the
        // `.rtb` restore rejects only before it replaces anything.
        console.error(error)
        alertError(language.backupRestoreFailed)
        return { outcome: 'failed' }
    }
}

/** The restores a picked file is routed to at start-up; tests replace them to observe what is routed where. */
export interface BootRouterDeps {
    loadBin(file: File, target: BootImportTarget): Promise<BootImportEnd>
    loadRtb(file: File, target: BootImportTarget): Promise<BootImportEnd>
}

function realBootRouterDeps(): BootRouterDeps {
    return {
        loadBin: (file, target) => loadPickedBackupAtBoot(file, target),
        loadRtb: async (file, target) => {
            const { runRtbBootRestore } = await import('./rtbBootRestore')
            const { pickedRtbOf } = await import('./rtbRestoreEntry')
            return runRtbBootRestore(pickedRtbOf(file), target)
        },
    }
}

/**
 * The start-up counterpart of `routePickedBackup`: the same classification and the same rule that only `bin` reaches the
 * `.bin` flow. A file that is not a backup, or cannot be read, ends `cancelled` after its notice: nothing was written and the
 * boot asks again. Never rejects.
 */
export async function routeBootPickedBackup(file: File, target: BootImportTarget, deps: Partial<BootRouterDeps> = {}): Promise<BootImportEnd> {
    const calls: BootRouterDeps = { ...realBootRouterDeps(), ...deps }
    try {
        const kind = await readBackupKind(file)
        switch (kind) {
            case 'bin':
                return await calls.loadBin(file, target)
            case 'rtb':
                return await calls.loadRtb(file, target)
            case 'not-a-backup':
                alertError(language.backupFileNotRecognized)
                return { kind: 'cancelled' }
            case 'empty':
                alertError(language.backupFileReadsEmpty)
                return { kind: 'cancelled' }
            case 'could-not-read':
                alertError(language.backupFileUnreadable)
                return { kind: 'cancelled' }
        }
    } catch (error) {
        // Only a failed dynamic import can reach here: the routed restores never reject, and nothing was read or written.
        console.error(error)
        alertError(language.backupRestoreFailed)
        return { kind: 'cancelled' }
    }
}

/** Reads the probe prefix of an opened source and classifies it; a failed, short or thrown read is `could-not-read`. Never rejects. */
export async function readBackupKindOfSource(source: Pick<ImportSource, 'size' | 'read'>): Promise<BackupKind | 'could-not-read'> {
    try {
        const wanted = Math.min(source.size, BACKUP_PROBE_BYTES)
        const prefix = await source.read(0, wanted)
        if (prefix.length !== wanted) {
            return 'could-not-read'
        }
        return backupKindOf(prefix, source.size)
    } catch (error) {
        console.error(error)
        return 'could-not-read'
    }
}

/** The restores an opened file is routed to; tests replace them to observe what is routed where. */
export interface OpenedRouterDeps {
    loadBin(opened: OpenedBin): Promise<{ outcome: OperationOutcome }>
    loadRtb(opened: OpenedBin): Promise<{ outcome: OperationOutcome }>
}

/**
 * How an opened file is routed: with `card` each restore shows its running phases on the task card. `firstRun` and `picked`
 * are set only by `routePickedSource`: a file the person picked in the desktop dialog is the Welcome restore's file, while a
 * file another app opened is never a first-run restore.
 */
export interface OpenedRoute {
    card?: true
    firstRun?: boolean
    picked?: true
}

/** With no route the calls are today's plain calls, with no extra argument. */
function realOpenedRouterDeps(route: OpenedRoute): OpenedRouterDeps {
    return {
        loadBin: (opened) => {
            if (route.picked === true) {
                return LoadOpenedLocalBackup(opened, {
                    ...(route.card === true ? { card: true as const } : {}),
                    ...(route.firstRun === true ? { restore: { completeFirstSetup: true as const } } : {}),
                    pickedSource: true,
                })
            }
            return route.card === true ? LoadOpenedLocalBackup(opened, { card: true }) : LoadLocalBackup(undefined, opened)
        },
        loadRtb: async (opened) => {
            const { runRtbRestore, pickedRtbOfSource } = await import('./rtbRestoreEntry')
            if (route.firstRun === true || route.card === true) {
                const run: RtbRunOptions = {}
                if (route.firstRun === true) {
                    run.firstRun = true
                }
                if (route.card === true) {
                    run.card = true
                }
                return runRtbRestore(pickedRtbOfSource(route.firstRun === true ? { ...opened, native: undefined } : opened), {}, run)
            }
            return runRtbRestore(pickedRtbOfSource(opened))
        },
    }
}

/**
 * Reads the kind of a file another app opened and runs its restore over the caller's open source. It opens no busy entry
 * (each restore opens its own, and a held one would refuse it), never closes the source, and never rejects: the caller
 * closes the source after the restore returned.
 */
export async function routeOpenedBackup(opened: OpenedBin, deps: Partial<OpenedRouterDeps> = {}, route: OpenedRoute = {}): Promise<{ outcome: OperationOutcome }> {
    const calls: OpenedRouterDeps = { ...realOpenedRouterDeps(route), ...deps }
    const kind = await readBackupKindOfSource(opened.source)
    try {
        switch (kind) {
            case 'bin':
                return await calls.loadBin(opened)
            case 'rtb':
                return await calls.loadRtb(opened)
            case 'not-a-backup':
                alertError(language.backupFileNotRecognized)
                return { outcome: 'nothing-replaced' }
            case 'empty':
                alertError(language.backupFileReadsEmpty)
                return { outcome: 'nothing-replaced' }
            case 'could-not-read':
                alertError(language.backupFileUnreadable)
                return { outcome: 'nothing-replaced' }
        }
    } catch (error) {
        // As for a picked file: only a rejection that cannot follow a restore write reaches here.
        console.error(error)
        alertError(language.backupRestoreFailed)
        return { outcome: 'failed' }
    }
}

/**
 * Routes a file the person picked in the desktop dialog and the page opened by its path: as `routeOpenedBackup`, with the
 * Welcome restore's `firstRun` and the task card. Only this entry marks the route as picked, so the `.bin` restore may
 * complete first setup. Never rejects; the caller closes the source.
 */
export function routePickedSource(opened: OpenedBin, route: Pick<PickedRoute, 'firstRun' | 'card'> = {}): Promise<{ outcome: OperationOutcome }> {
    const picked: OpenedRoute = { picked: true }
    if (route.firstRun === true) {
        picked.firstRun = true
    }
    if (route.card === true) {
        picked.card = true
    }
    return routeOpenedBackup(opened, {}, picked)
}

/**
 * Arms the host's capture of the next chooser launch with a fresh 128-bit token (32 lowercase hex characters) and returns
 * the token, or null when the host cannot capture. Synchronous: the picker opens in the caller's own turn after it.
 */
function armImportPickToken(): string | null {
    const draw = new Uint8Array(16)
    globalThis.crypto.getRandomValues(draw)
    const token = Array.from(draw, (byte) => byte.toString(16).padStart(2, '0')).join('')
    return importPickArm(token) ? token : null
}

/**
 * Opens the picker and routes the picked file. Resolves once the restore ends, or at once when the person cancels. The
 * picker opens in this call's own turn, after the busy refusal; Android shows every file because its picker may grey out
 * the `.rtb` extension, and the content check makes any picked file safe.
 */
export function loadBackupFromPicker(deps: Partial<RouterDeps> = {}, route: PickerRoute = {}): Promise<{ outcome: OperationOutcome }> {
    let resolveEnd: (end: { outcome: OperationOutcome }) => void = () => { }
    const pending = new Promise<{ outcome: OperationOutcome }>((resolve) => { resolveEnd = resolve })
    const settle = (outcome: OperationOutcome): void => resolveEnd({ outcome })
    if (refuseBackupLoadWhileBusy()) {
        settle('nothing-replaced')
        return pending
    }
    if (isTauri && transportKind() === 'desktop') {
        void pickOnDesktop(route).then((outcome) => {
            if (outcome === 'dom') {
                openDomPicker(deps, route, settle)
            } else {
                settle(outcome)
            }
        })
        return pending
    }
    openDomPicker(deps, route, settle)
    return pending
}

/**
 * The desktop dialog route: the person picks a path, the page opens it as an `ImportSource` and routes it with the path as
 * the native copy's source. Answers `dom` only when the dialog itself failed, so the DOM picker follows; a cancel is
 * `canceled`. The source is closed on every exit before the outcome is returned. Never rejects.
 */
async function pickOnDesktop(route: PickerRoute): Promise<OperationOutcome | 'dom'> {
    let source: ImportSource | null = null
    try {
        let picked: string | string[] | null
        try {
            // Imported here, not at the top, so router tests that mock the byte transport without CHUNK_MAX never evaluate importSource.
            const { open } = await import('@tauri-apps/plugin-dialog')
            picked = await open({ multiple: false, directory: false, filters: [{ name: 'bin, rtb', extensions: ['bin', 'rtb'] }] })
        } catch (error) {
            console.error(error)
            return 'dom'
        }
        if (picked === null || Array.isArray(picked)) {
            return 'canceled'
        }
        try {
            route.onPicked?.()
        } catch (error) {
            console.error(error)
        }
        try {
            const { openDesktopImportSource } = await import('../importSource')
            source = await openDesktopImportSource(picked)
        } catch (error) {
            console.error(error)
            alertError(language.backupFileUnreadable)
            return 'nothing-replaced'
        }
        let lastModified = 0
        try {
            lastModified = (await source.stat()).modified ?? 0
        } catch (error) {
            console.error(error)
        }
        const end = await routePickedSource(
            { source, name: source.name, lastModified, native: { kind: 'path', path: picked } },
            { firstRun: route.firstRun, card: route.card },
        )
        return end.outcome
    } catch (error) {
        console.error(error)
        alertError(language.backupRestoreFailed)
        return 'failed'
    } finally {
        if (source !== null) {
            await source.close()
        }
    }
}

/** The page's own file input: the picker opens in the caller's own turn, and the handler routes the picked file. */
function openDomPicker(deps: Partial<RouterDeps>, route: PickerRoute, settle: (outcome: OperationOutcome) => void): void {
    try {
        const input = document.createElement('input')
        input.type = 'file'
        const accept = backupPickerAccept()
        if (accept !== null) {
            input.accept = accept
        }
        // Armed before the click in this same turn and never awaited: the host binds the chooser the click opens to this
        // token, and only the page that holds the token can take the link it captured. Null off Android and where the host
        // cannot capture; the restore then runs the JS route.
        const pickToken = isTauri && transportKind() === 'android' ? armImportPickToken() : null
        // The handler awaits the whole route, so a caller that awaits `onchange` sees the restore finish.
        input.onchange = async () => {
            const file = input.files?.[0]
            input.remove()
            if (file === undefined) {
                settle('canceled')
                return
            }
            try {
                route.onPicked?.()
            } catch (error) {
                console.error(error)
            }
            let native: NativeSource | null | undefined
            if (pickToken !== null) {
                const uri = await importPickTake(pickToken)
                native = uri === null ? null : { kind: 'contentUri', uri }
            }
            const end = await routePickedBackup(file, deps, { firstRun: route.firstRun, card: route.card, native })
            settle(end.outcome)
        }
        input.addEventListener('cancel', () => {
            input.remove()
            settle('canceled')
        })
        input.click()
    } catch (error) {
        console.error(error)
        alertError(language.backupRestoreFailed)
        settle('failed')
    }
}
