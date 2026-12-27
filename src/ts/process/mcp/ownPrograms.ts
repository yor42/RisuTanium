/**
 * The programs a local MCP server may start besides the built-in ones, as the user typed them. Kept only in one
 * device-local byte-store key: never in the database, a `.bin` or a `.rtb`, so a restore, an import, a card or a module
 * cannot add to it. Being listed only lets the program be asked about; every consent question stays.
 *
 * The entry rules are the same table as `check_program` in `src-tauri/src/own_programs.rs`; the shared cases are in
 * `tests/ownProgramVectors.json`. The native side reads the same file and judges it again before it lets a program start.
 */
import { type as osType } from '@tauri-apps/plugin-os'

/** The byte store is loaded on first use, so importing this module runs no platform detection. */
async function getAppStore() {
    const { getAppStore: select } = await import('../../storage/store/appStore')
    return await select()
}

export const OWN_PROGRAMS_KEY = 'consent/mcp-own-programs.json'

/** The programs the desktop's shell capability and the Node server grant without a list. */
export const BUILTIN_PROGRAMS: readonly string[] = ['node', 'npm', 'npx', 'uvx', 'docker']

export const OWN_PROGRAM_LIMIT = 100

const FORMAT_VERSION = 1
const MAX_FILE_BYTES = 256 * 1024
const MAX_LENGTH = 256

export type OwnProgramRefusal = 'empty' | 'too-long' | 'character' | 'arguments' | 'script' | 'path' | 'builtin'

export type OwnProgramCheck = { ok: true, program: string } | { ok: false, reason: OwnProgramRefusal }

// Control, bidi and zero-width characters, line separators and lone surrogates, then `"<>|?*`.
const BAD_CHARACTER = /[\p{Cc}\p{Cs}\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\uFEFF"<>|?*]/u

export function isBuiltinProgram(command: string): boolean {
    return BUILTIN_PROGRAMS.includes(command)
}

/** A path on Windows: `X:\...` or `\\server\share\...`, ending in `.exe`, with no `..` part. */
function windowsPathRefusal(text: string): OwnProgramRefusal | null {
    const drive = /^[A-Za-z]:\\/.test(text)
    const share = /^\\\\(?!\.\\)[^\\/]+\\[^\\/]+\\/.test(text)
    const parts = text.split(/[\\/]/)
    if ((!drive && !share) || parts.includes('..')) {
        return 'path'
    }
    const last = parts[parts.length - 1]
    if (/\.exe$/i.test(last)) {
        return null
    }
    return last.includes('.') ? 'script' : 'path'
}

/** Whether `text`, trimmed, is one program: a bare name, or a full path. It never holds arguments. */
export function checkOwnProgram(text: string, windows: boolean): OwnProgramCheck {
    const program = text.trim()
    const refuse = (reason: OwnProgramRefusal): OwnProgramCheck => ({ ok: false, reason })
    if (program === '') {
        return refuse('empty')
    }
    if ([...program].length > MAX_LENGTH) {
        return refuse('too-long')
    }
    if (BAD_CHARACTER.test(program) || program.startsWith('-') || program.startsWith('$')) {
        return refuse('character')
    }
    if (program === '.' || program === '..') {
        return refuse('path')
    }
    if (program.endsWith('.') || program.endsWith(' ')) {
        return refuse('character')
    }
    if (/[\\/:]/.test(program)) {
        if (windows) {
            const reason = windowsPathRefusal(program)
            return reason === null ? { ok: true, program } : refuse(reason)
        }
        const valid = program.startsWith('/') && !program.endsWith('/') && !program.split('/').includes('..')
        return valid ? { ok: true, program } : refuse('path')
    }
    if (/\s/.test(program)) {
        return refuse('arguments')
    }
    // A `.cmd` or `.bat` file would run through the command interpreter.
    if (windows && program.includes('.') && !/\.exe$/i.test(program)) {
        return refuse('script')
    }
    return isBuiltinProgram(program) ? refuse('builtin') : { ok: true, program }
}

function runsOnWindows(): boolean {
    try {
        return osType() === 'windows'
    } catch {
        return false
    }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The entries of a stored file that follow the rules, or null for a file this build cannot read. */
function decode(bytes: Uint8Array, windows: boolean): string[] | null {
    if (bytes.length > MAX_FILE_BYTES) {
        return null
    }
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return null
    }
    if (!isPlainRecord(data) || data.v !== FORMAT_VERSION || !Array.isArray(data.programs)) {
        return null
    }
    const programs: string[] = []
    for (const entry of data.programs as unknown[]) {
        if (typeof entry !== 'string' || programs.includes(entry)) {
            continue
        }
        const checked = checkOwnProgram(entry, windows)
        if (checked.ok && checked.program === entry) {
            programs.push(entry)
        }
    }
    return programs
}

export type OwnProgramList = { state: 'loaded', programs: string[] } | { state: 'unreadable' }

/** The user's list, read from the store on every call. Never throws. */
export async function listOwnPrograms(): Promise<OwnProgramList> {
    try {
        const store = await getAppStore()
        const { bytes } = await store.read(OWN_PROGRAMS_KEY)
        if (bytes === null) {
            return { state: 'loaded', programs: [] }
        }
        const programs = decode(bytes, runsOnWindows())
        if (programs !== null) {
            return { state: 'loaded', programs }
        }
    } catch (error) {
        console.error('MCP: Failed to read the program list:', error)
    }
    return { state: 'unreadable' }
}

let writeChain: Promise<void> = Promise.resolve()

/** Runs `change` after every earlier change settled, so two changes made back to back both survive. */
function serialized<T>(change: () => Promise<T>): Promise<T> {
    const result = writeChain.then(change)
    writeChain = result.then(() => {}, () => {})
    return result
}

async function save(programs: string[]): Promise<boolean> {
    try {
        const store = await getAppStore()
        await store.write(OWN_PROGRAMS_KEY, new TextEncoder().encode(JSON.stringify({ v: FORMAT_VERSION, programs })), 'unconditional')
        return true
    } catch (error) {
        console.error('MCP: Failed to save the program list:', error)
        return false
    }
}

export type AddOwnProgramResult =
    | { ok: true, program: string }
    | { ok: false, reason: OwnProgramRefusal | 'duplicate' | 'full' | 'unreadable' | 'not-saved' }

/** The entry and the list it would join, or why `program` cannot be added to it. */
function judgeAdd(program: string, list: OwnProgramList): { programs: string[] } | { reason: 'unreadable' | 'duplicate' | 'full' } {
    if (list.state === 'unreadable') {
        return { reason: 'unreadable' }
    }
    if (list.programs.includes(program)) {
        return { reason: 'duplicate' }
    }
    if (list.programs.length >= OWN_PROGRAM_LIMIT) {
        return { reason: 'full' }
    }
    return { programs: list.programs }
}

/** What `addOwnProgram` would answer, without saving anything. */
export async function checkNewOwnProgram(text: string): Promise<AddOwnProgramResult> {
    const checked = checkOwnProgram(text, runsOnWindows())
    if (checked.ok === false) {
        return checked
    }
    const judged = judgeAdd(checked.program, await listOwnPrograms())
    return 'reason' in judged ? { ok: false, reason: judged.reason } : checked
}

/** Adds one program. A change that cannot be stored is refused and reported; nothing is held in memory for it. */
export async function addOwnProgram(text: string): Promise<AddOwnProgramResult> {
    const checked = checkOwnProgram(text, runsOnWindows())
    if (checked.ok === false) {
        return checked
    }
    const { program } = checked
    return await serialized<AddOwnProgramResult>(async () => {
        const judged = judgeAdd(program, await listOwnPrograms())
        if ('reason' in judged) {
            return { ok: false, reason: judged.reason }
        }
        return await save([...judged.programs, program]) ? { ok: true, program } : { ok: false, reason: 'not-saved' }
    })
}

export type RemoveOwnProgramResult = { ok: true } | { ok: false, reason: 'unreadable' | 'not-saved' }

export async function removeOwnProgram(program: string): Promise<RemoveOwnProgramResult> {
    return await serialized<RemoveOwnProgramResult>(async () => {
        const list = await listOwnPrograms()
        if (list.state === 'unreadable') {
            return { ok: false, reason: 'unreadable' }
        }
        if (!list.programs.includes(program)) {
            return { ok: true }
        }
        return await save(list.programs.filter((entry) => entry !== program)) ? { ok: true } : { ok: false, reason: 'not-saved' }
    })
}

/** Whether `command`, exactly as written, may be asked about: a built-in name, or a byte-equal entry of the list. */
export async function programListed(command: string): Promise<boolean> {
    if (isBuiltinProgram(command)) {
        return true
    }
    const list = await listOwnPrograms()
    return list.state === 'loaded' && list.programs.includes(command)
}

export function resetOwnProgramsForTests(): void {
    writeChain = Promise.resolve()
}
