/**
 * The folder commands at the invoke wire, for suites that run the real consent, backend and gate code. Installs the
 * Tauri wire fake for an operating system and answers `folder_*` itself, in the native shapes: a raw reply as the plain
 * object the native side returns, a failure as a rejected code string, `folder_read_many` as the binary frame the native
 * producer writes. Every other command still reaches the wire fake. Synthetic data only.
 */
import { createHash } from 'node:crypto'
import { installTauriWire, type TauriWire, type WireOs } from '../../../../storage/tests/tauriWireFake'

type Invoke = (cmd: string, args?: unknown, options?: unknown) => Promise<unknown>
type Internals = { invoke: Invoke }

/** Make a folder command reject with this value (a native code string such as `root-missing`). */
export class RejectWith {
    constructor(readonly value: unknown) {}
}

export type FolderCall = { cmd: string, args: unknown }

/** What a fake answers a folder command with: a reply, a `RejectWith`, or a promise of either (a held step). */
export type FolderAnswer = unknown

export interface FolderWire {
    readonly wire: TauriWire
    /** Every `folder_*` command in order, with its arguments. */
    readonly calls: FolderCall[]
    callsOf(cmd: string): FolderCall[]
    /** The command names only, in order. */
    names(): string[]
    /** The answer to a folder command; replace it per test (the default is `defaultFolderReply`). */
    reply: (cmd: string, args: unknown, options?: unknown) => FolderAnswer
    uninstall(): void
}

/** The replies of the commands that have a fixed native shape; a test overrides `reply` for the rest. */
export function defaultFolderReply(cmd: string): FolderAnswer {
    switch (cmd) {
        case 'folder_retain':
        case 'folder_forget':
            return { roots: 0, kept: true }
        case 'folder_forget_all':
        case 'folder_check_root':
            return { ok: true }
        case 'folder_list':
            return { entries: [], truncated: false }
        case 'folder_walk':
            return { files: [], truncated: false }
        case 'folder_read_many':
            return readManyFrame([])
        case 'folder_grants_clear_delete_always':
            return { kept: true }
        default:
            return {}
    }
}

export function installFolderWire(os: WireOs = 'windows'): FolderWire {
    const wire = installTauriWire({ os })
    const calls: FolderCall[] = []
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__
    const original = internals.invoke
    const folderWire: FolderWire = {
        wire,
        calls,
        callsOf: (cmd) => calls.filter((call) => call.cmd === cmd),
        names: () => calls.map((call) => call.cmd),
        reply: (cmd) => defaultFolderReply(cmd),
        uninstall: () => wire.uninstall(),
    }
    internals.invoke = async (cmd, args, options) => {
        if (!cmd.startsWith('folder_')) {
            return await original(cmd, args, options)
        }
        calls.push({ cmd, args })
        const answer = await folderWire.reply(cmd, args, options)
        if (answer instanceof RejectWith) {
            throw answer.value
        }
        return answer
    }
    return folderWire
}

export type FrameFile =
    | { rel: string, bytes: Uint8Array }
    | { rel: string, code: string }

/**
 * A `folder_read_many` reply as the native producer writes it: `[u32 LE header length][UTF-8 JSON header][byte
 * section]`, the header `{v:1, files:[{rel, size, sha256, offset, len} | {rel, code}], truncated}`, the byte section
 * the concatenated contents at their offsets.
 */
export function readManyFrame(files: FrameFile[], truncated = false): ArrayBuffer {
    const sections: Uint8Array[] = []
    let offset = 0
    const entries = files.map((file) => {
        if ('code' in file) {
            return { rel: file.rel, code: file.code }
        }
        const entry = {
            rel: file.rel,
            size: file.bytes.length,
            sha256: createHash('sha256').update(file.bytes).digest('hex'),
            offset,
            len: file.bytes.length,
        }
        sections.push(file.bytes)
        offset += file.bytes.length
        return entry
    })
    const header = new TextEncoder().encode(JSON.stringify({ v: 1, files: entries, truncated }))
    const out = new Uint8Array(4 + header.length + offset)
    new DataView(out.buffer).setUint32(0, header.length, true)
    out.set(header, 4)
    let at = 4 + header.length
    for (const section of sections) {
        out.set(section, at)
        at += section.length
    }
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer
}
